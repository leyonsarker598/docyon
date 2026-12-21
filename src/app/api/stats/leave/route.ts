import { NextResponse } from "next/server";
import { normalizeSessionId, recordVisitorLeave } from "@/lib/stats-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let sessionId: string | null = null;

  try {
    const text = await request.text();
    if (text) {
      const parsed = JSON.parse(text) as { sessionId?: unknown };
      sessionId = normalizeSessionId(parsed?.sessionId);
    }
  } catch {
    // Ignore malformed beacon payloads cleanly
  }

  const stats = await recordVisitorLeave(sessionId);
  return NextResponse.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
