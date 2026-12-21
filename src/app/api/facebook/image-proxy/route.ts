import { NextResponse } from "next/server";
import { isAllowedMetaCdnUrl } from "@/lib/facebook-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PROXY_BYTES = 25 * 1024 * 1024; // 25 MB
const ALLOWED_RESPONSE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

/**
 * Proxies high-resolution images strictly from allowlisted Meta CDN domains
 * so the client-side PDF engine can read image bytes without CORS failures.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get("url") || "";

  if (!isAllowedMetaCdnUrl(targetUrl)) {
    return NextResponse.json(
      { error: "Only official HTTPS Meta CDN image URLs are allowed." },
      { status: 400 }
    );
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    const upstream = await fetch(targetUrl, {
      method: "GET",
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
    });

    clearTimeout(timeoutId);

    if (!upstream.ok) {
      return NextResponse.json(
        { error: "Unable to retrieve image from Meta CDN." },
        { status: upstream.status }
      );
    }

    const rawType = (upstream.headers.get("content-type") || "")
      .split(";")[0]
      .trim()
      .toLowerCase();

    if (!ALLOWED_RESPONSE_TYPES.has(rawType)) {
      return NextResponse.json(
        { error: "Remote resource is not a supported image format." },
        { status: 415 }
      );
    }

    const contentLengthHeader = upstream.headers.get("content-length");
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > MAX_PROXY_BYTES) {
        return NextResponse.json(
          { error: "Image exceeds the maximum allowed size of 25 MB." },
          { status: 413 }
        );
      }
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_PROXY_BYTES) {
      return NextResponse.json(
        { error: "Image exceeds the maximum allowed size of 25 MB." },
        { status: 413 }
      );
    }

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": rawType === "image/jpg" ? "image/jpeg" : rawType,
        "Content-Length": String(arrayBuffer.byteLength),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch image from Meta CDN." },
      { status: 502 }
    );
  }
}
