import { NextResponse } from "next/server";
import {
  normalizeSessionId,
  recordVisitorHeartbeat,
} from "@/lib/stats-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let sessionId: string | null = null;
  let isNewVisitor = false;

  try {
    const body = (await request.json()) as {
      sessionId?: unknown;
      isNewVisitor?: unknown;
    };
    sessionId = normalizeSessionId(body?.sessionId);
    isNewVisitor = body?.isNewVisitor === true;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const stats = await recordVisitorHeartbeat(sessionId, isNewVisitor);
  return NextResponse.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
