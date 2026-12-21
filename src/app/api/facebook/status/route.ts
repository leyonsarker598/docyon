import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Safely reports whether the server has Meta Graph API credentials configured,
 * without ever exposing tokens or secrets.
 */
export async function GET() {
  const configured = Boolean(process.env.FACEBOOK_ACCESS_TOKEN?.trim());
  return NextResponse.json({
    configured,
    apiVersion: process.env.FACEBOOK_GRAPH_API_VERSION?.trim() || "v21.0",
  });
}
