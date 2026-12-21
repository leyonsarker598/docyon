import { NextResponse } from "next/server";
import { incrementPdfGeneratedCount } from "@/lib/stats-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const stats = await incrementPdfGeneratedCount();
  return NextResponse.json(stats, {
    headers: { "Cache-Control": "no-store" },
  });
}
