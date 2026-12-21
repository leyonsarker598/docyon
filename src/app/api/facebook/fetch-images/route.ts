import { NextResponse } from "next/server";
import { parseFacebookPostUrl } from "@/lib/facebook-url";
import type {
  FacebookExtractedImage,
  FacebookFetchErrorResponse,
  FacebookFetchSuccessResponse,
} from "@/types/image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface GraphMediaImage {
  src?: string;
  width?: number;
  height?: number;
}

interface GraphAttachment {
  type?: string;
  description?: string;
  title?: string;
  media?: {
    image?: GraphMediaImage;
  };
  target?: {
    id?: string;
  };
  subattachments?: {
    data?: GraphAttachment[];
  };
}

interface GraphPhotoImageVariant {
  source?: string;
  width?: number;
  height?: number;
}

interface GraphApiResponse {
  id?: string;
  message?: string;
  name?: string;
  full_picture?: string;
  images?: GraphPhotoImageVariant[];
  attachments?: {
    data?: GraphAttachment[];
  };
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
  };
}

function errorResponse(
  status: number,
  body: Omit<FacebookFetchErrorResponse, "success">
) {
  return NextResponse.json<FacebookFetchErrorResponse>(
    { success: false, ...body },
    { status }
  );
}

function pickHighestResVariant(
  variants: GraphPhotoImageVariant[] | undefined
): GraphPhotoImageVariant | null {
  if (!variants?.length) return null;
  return [...variants]
    .filter((v) => typeof v.source === "string" && v.source.startsWith("https://"))
    .sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0] ?? null;
}

function collectImagesFromGraphResponse(
  data: GraphApiResponse,
  kind: "post" | "photo" | "share" | "unknown"
): FacebookExtractedImage[] {
  const results: FacebookExtractedImage[] = [];
  const seenUrls = new Set<string>();

  const pushImage = (
    rawUrl: string | undefined,
    id: string,
    width?: number,
    height?: number,
    alt?: string
  ) => {
    if (!rawUrl || !rawUrl.startsWith("https://")) return;
    if (seenUrls.has(rawUrl)) return;
    seenUrls.add(rawUrl);

    const index = results.length + 1;
    results.push({
      id,
      proxyUrl: `/api/facebook/image-proxy?url=${encodeURIComponent(rawUrl)}`,
      width,
      height,
      alt: alt || `Facebook image ${index}`,
      filename: `facebook-image-${index}.jpg`,
    });
  };

  // Direct photo object response
  if (kind === "photo" || data.images?.length) {
    const best = pickHighestResVariant(data.images);
    if (best?.source) {
      pushImage(
        best.source,
        data.id || `fb_photo_1`,
        best.width,
        best.height,
        data.name || "Facebook photo"
      );
    }
  }

  // Post attachments & subattachments (carousels / albums)
  const attachments = data.attachments?.data ?? [];
  for (let i = 0; i < attachments.length; i++) {
    const att = attachments[i];
    const subData = att.subattachments?.data;

    if (subData?.length) {
      for (let j = 0; j < subData.length; j++) {
        const sub = subData[j];
        const img = sub.media?.image;
        if (img?.src) {
          pushImage(
            img.src,
            sub.target?.id || `fb_sub_${i}_${j}`,
            img.width,
            img.height,
            sub.description || sub.title || data.message || `Facebook image ${results.length + 1}`
          );
        }
      }
      continue;
    }

    const img = att.media?.image;
    if (img?.src) {
      pushImage(
        img.src,
        att.target?.id || `fb_att_${i}`,
        img.width,
        img.height,
        att.description || att.title || data.message || `Facebook image ${results.length + 1}`
      );
    }
  }

  // Fallback to full_picture when no attachment image was returned
  if (results.length === 0 && data.full_picture) {
    pushImage(
      data.full_picture,
      data.id || "fb_full_picture",
      undefined,
      undefined,
      data.message || "Facebook post image"
    );
  }

  return results;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorResponse(400, {
      code: "INVALID_URL",
      error: "Invalid request body.",
      suggestion: "Please enter a valid Facebook post URL and try again.",
    });
  }

  const rawUrl =
    payload && typeof payload === "object" && "url" in payload && typeof payload.url === "string"
      ? payload.url
      : "";

  const parsed = parseFacebookPostUrl(rawUrl);
  if (!parsed.valid) {
    return errorResponse(400, {
      code: "INVALID_URL",
      error: parsed.error,
      suggestion: "Paste a direct link from facebook.com or upload images manually below.",
    });
  }

  const accessToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim();
  const apiVersion = process.env.FACEBOOK_GRAPH_API_VERSION?.trim() || "v21.0";

  if (!accessToken) {
    return errorResponse(503, {
      code: "NOT_CONFIGURED",
      error:
        "Automatic Facebook extraction is not configured on this server because no official Meta Graph API access token is set.",
      suggestion:
        "To comply with Facebook platform policies, this app never bypasses access controls or scrapes private pages. Save the post images to your device and use the Upload Images card instead — or configure FACEBOOK_ACCESS_TOKEN on the server.",
    });
  }

  if (!parsed.graphObjectId) {
    return errorResponse(422, {
      code: "UNSUPPORTED_URL",
      error:
        parsed.errorHint ||
        "This Facebook link format cannot be resolved directly via the official Graph API.",
      suggestion:
        "Open the post directly to copy a numeric permalink URL, or save the images and upload them using the Upload Images card.",
    });
  }

  const fields =
    parsed.kind === "photo"
      ? "id,name,images,width,height"
      : "id,message,full_picture,attachments{type,description,title,target,media{image{src,width,height}},subattachments{type,description,title,target,media{image{src,width,height}}}}";

  const graphUrl = new URL(
    `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(parsed.graphObjectId)}`
  );
  graphUrl.searchParams.set("fields", fields);
  graphUrl.searchParams.set("access_token", accessToken);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const response = await fetch(graphUrl.toString(), {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });

    clearTimeout(timeoutId);

    const data = (await response.json()) as GraphApiResponse;

    if (!response.ok || data.error) {
      const code = data.error?.code;
      const msg = data.error?.message || "Meta Graph API returned an error.";

      if (code === 190) {
        return errorResponse(401, {
          code: "TOKEN_EXPIRED",
          error: "The configured Meta Graph API access token has expired or is invalid.",
          suggestion:
            "Renew the server's FACEBOOK_ACCESS_TOKEN, or upload the images manually below.",
        });
      }

      if (code === 10 || code === 200 || code === 283) {
        return errorResponse(403, {
          code: "PERMISSION_DENIED",
          error:
            "Facebook restricted access to this post. It may be private, age/region-restricted, or require additional Graph API permissions.",
          suggestion:
            "Only authorized posts accessible to your Meta app can be extracted automatically. Please download the images and use Upload Images instead.",
        });
      }

      if (code === 100 || code === 803 || response.status === 404) {
        return errorResponse(404, {
          code: "POST_NOT_FOUND",
          error:
            "This Facebook post could not be accessed via the Graph API. It may be deleted, private, or not accessible with the current token.",
          suggestion:
            "Double-check the post link, or save the images and upload them manually below.",
        });
      }

      return errorResponse(response.status >= 400 ? response.status : 502, {
        code: "API_ERROR",
        error: `Facebook Graph API could not fetch this post: ${msg}`,
        suggestion:
          "Please try again later or save the images and use the Upload Images option.",
      });
    }

    const images = collectImagesFromGraphResponse(data, parsed.kind);

    if (images.length === 0) {
      return errorResponse(404, {
        code: "NO_IMAGES",
        error: "No accessible images were found on this Facebook post.",
        suggestion:
          "Make sure the post contains photos (not just text or video), or upload your images manually below.",
      });
    }

    return NextResponse.json<FacebookFetchSuccessResponse>({
      success: true,
      postId: data.id || parsed.graphObjectId,
      images,
    });
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return errorResponse(isAbort ? 504 : 502, {
      code: "API_ERROR",
      error: isAbort
        ? "Timed out waiting for Facebook Graph API to respond."
        : "Unable to reach the Facebook Graph API right now.",
      suggestion:
        "Check your connection and try again, or upload the images manually below.",
    });
  }
}
