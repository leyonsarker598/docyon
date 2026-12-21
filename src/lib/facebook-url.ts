const ALLOWED_FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
  "fb.com",
  "www.fb.com",
  "fb.watch",
]);

const ALLOWED_META_CDN_SUFFIXES = [
  ".fbcdn.net",
  ".fbsbx.com",
  ".facebook.com",
];

export type ParsedFacebookUrl =
  | {
      valid: true;
      normalizedUrl: string;
      graphObjectId: string | null;
      kind: "post" | "photo" | "share" | "unknown";
      errorHint?: string;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Validates and parses a Facebook post/photo URL safely without making external requests.
 */
export function parseFacebookPostUrl(rawInput: string): ParsedFacebookUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: "Please paste a public Facebook post URL.",
    };
  }

  let parsed: URL;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    parsed = new URL(withProtocol);
  } catch {
    return {
      valid: false,
      error: "That does not look like a valid URL. Example: https://www.facebook.com/page/posts/123456789",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      error: "Only HTTP/HTTPS Facebook URLs are supported.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_FACEBOOK_HOSTS.has(host)) {
    return {
      valid: false,
      error: "Please enter a valid Facebook URL (facebook.com).",
    };
  }

  const pathname = parsed.pathname.replace(/\/+$/, "");
  const search = parsed.searchParams;

  // Share links cannot be mapped to Graph API object IDs directly
  if (pathname.startsWith("/share/")) {
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      graphObjectId: null,
      kind: "share",
      errorHint:
        "Facebook share links (/share/...) do not expose a Graph API post ID directly. Please open the post and copy its full permalink URL, or upload the images manually.",
    };
  }

  // /permalink.php?story_fbid=...&id=... OR /story.php?story_fbid=...&id=...
  if (pathname === "/permalink.php" || pathname === "/story.php") {
    const storyFbid = search.get("story_fbid");
    const pageId = search.get("id");
    if (storyFbid && pageId && /^\d+$/.test(storyFbid) && /^\d+$/.test(pageId)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: `${pageId}_${storyFbid}`,
        kind: "post",
      };
    }
    if (storyFbid && /^\d+$/.test(storyFbid)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: storyFbid,
        kind: "post",
      };
    }
  }

  // /photo/?fbid=... OR /photo.php?fbid=...
  if (pathname === "/photo" || pathname === "/photo.php") {
    const fbid = search.get("fbid");
    if (fbid && /^\d+$/.test(fbid)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: fbid,
        kind: "photo",
      };
    }
  }

  // /{page}/posts/{numeric_id}
  const postsMatch = pathname.match(/^\/([^/]+)\/posts\/([^/?#]+)/i);
  if (postsMatch) {
    const pageSegment = postsMatch[1];
    const postSegment = postsMatch[2];
    if (/^\d+$/.test(pageSegment) && /^\d+$/.test(postSegment)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: `${pageSegment}_${postSegment}`,
        kind: "post",
      };
    }
    if (/^\d+$/.test(postSegment)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: postSegment,
        kind: "post",
      };
    }
    // Modern pfbid... links cannot be directly queried via Graph API without lookup
    if (/^pfbid/i.test(postSegment)) {
      return {
        valid: true,
        normalizedUrl: parsed.toString(),
        graphObjectId: null,
        kind: "post",
        errorHint:
          "This post uses a pfbid link format that Meta's Graph API cannot resolve directly into a numeric post ID. You can download the images and upload them manually below.",
      };
    }
  }

  // /{page}/photos/{album_id}/{photo_id}
  const photosMatch = pathname.match(/^\/[^/]+\/photos\/[^/]+\/(\d+)/i);
  if (photosMatch) {
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      graphObjectId: photosMatch[1],
      kind: "photo",
    };
  }

  // /groups/{group_id}/posts/{post_id}
  const groupMatch = pathname.match(/^\/groups\/(\d+)\/posts\/(\d+)/i);
  if (groupMatch) {
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      graphObjectId: `${groupMatch[1]}_${groupMatch[2]}`,
      kind: "post",
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    graphObjectId: null,
    kind: "unknown",
    errorHint:
      "We could not extract a supported numeric post ID from that Facebook URL. Please use a direct post or photo link, or upload the images manually.",
  };
}

/**
 * Verifies that a remote image URL belongs strictly to an official Meta CDN host
 * over HTTPS to prevent SSRF attacks in the image proxy route.
 */
export function isAllowedMetaCdnUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    if (parsed.port && parsed.port !== "443") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_META_CDN_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix)
    );
  } catch {
    return false;
  }
}
