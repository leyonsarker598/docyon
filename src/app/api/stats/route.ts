import { NextResponse } from "next/server";
import { getStatsSnapshot } from "@/lib/stats-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const stats = await getStatsSnapshot();
  return NextResponse.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
