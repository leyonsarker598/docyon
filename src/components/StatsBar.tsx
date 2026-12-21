"use client";

import { FileCheck2, Users } from "lucide-react";

export interface StatsData {
  currentVisitors: number;
  totalVisitors: number;
  totalPdfsGenerated: number;
}

interface StatsBarProps {
  stats: StatsData | null;
}

const numberFormat = new Intl.NumberFormat("en-US");

export function StatsBar({ stats }: StatsBarProps) {
  return (
    <div
      aria-label="Application usage statistics"
      className="mb-8 flex justify-center"
    >
      <div className="inline-flex flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-2xl border border-white/80 bg-white/85 px-4 py-2 text-xs text-zinc-600 shadow-sm shadow-emerald-500/5 ring-1 ring-emerald-100/90 backdrop-blur-sm">
        {/* Current Visitors */}
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </span>
          <span className="tabular-nums font-semibold text-emerald-700">
            {stats ? numberFormat.format(stats.currentVisitors) : "—"}
          </span>
          <span className="text-zinc-500">online</span>
        </div>

        <span
          aria-hidden="true"
          className="hidden h-3.5 w-px bg-zinc-200 sm:inline-block"
        />

        {/* Total Visitors */}
        <div className="flex items-center gap-1.5">
          <Users
            className="h-3.5 w-3.5 text-teal-600"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="tabular-nums font-semibold text-teal-700">
            {stats ? numberFormat.format(stats.totalVisitors) : "—"}
          </span>
          <span className="text-zinc-500">
            {stats?.totalVisitors === 1 ? "total visitor" : "total visitors"}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="hidden h-3.5 w-px bg-zinc-200 sm:inline-block"
        />

        {/* Total PDFs Generated */}
        <div className="flex items-center gap-1.5">
          <FileCheck2
            className="h-3.5 w-3.5 text-green-600"
            strokeWidth={2}
            aria-hidden="true"
          />
          <span className="tabular-nums font-semibold text-green-700">
            {stats ? numberFormat.format(stats.totalPdfsGenerated) : "—"}
          </span>
          <span className="text-zinc-500">
            {stats?.totalPdfsGenerated === 1 ? "PDF generated" : "PDFs generated"}
          </span>
        </div>
      </div>
    </div>
  );
}
