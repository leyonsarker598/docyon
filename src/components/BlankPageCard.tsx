"use client";

import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import {
  BLANK_PAGE_COLORS,
  DEFAULT_BLANK_PAGE_COLOR,
} from "@/types/image";
import { cn } from "@/lib/utils";

interface BlankPageCardProps {
  disabled?: boolean;
  onAddBlankPage: (bgColor: string, orientation: "portrait" | "landscape") => void;
}

export function BlankPageCard({
  disabled = false,
  onAddBlankPage,
}: BlankPageCardProps) {
  const [bgColor, setBgColor] = useState<string>(DEFAULT_BLANK_PAGE_COLOR);
  const [orientation, setOrientation] = useState<"portrait" | "landscape">(
    "landscape"
  );

  const isDark = bgColor.toLowerCase() === "#18181b";

  return (
    <section
      aria-labelledby="blank-page-card-heading"
      className="group/card relative flex flex-col overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-7 shadow-sm shadow-zinc-900/[0.03] backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-zinc-300/90 hover:bg-white hover:shadow-md hover:shadow-zinc-900/[0.05]"
    >
      {/* Very subtle corner tint */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-14 -top-14 h-36 w-36 rounded-full bg-emerald-400/[0.05] blur-2xl"
      />

      <div className="relative mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-700 to-teal-700 text-white shadow-xs">
            <FilePlus2 className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </div>
          <div>
            <h2
              id="blank-page-card-heading"
              className="text-[17px] font-semibold tracking-tight text-zinc-900"
            >
              Blank Page
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              Start with a clean page to draw, write, or present.
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-zinc-200/90 bg-zinc-50 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
          Canvas
        </span>
      </div>

      {/* Interactive miniature page preview + quick controls */}
      <div className="flex flex-1 flex-col justify-between gap-3">
        <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-zinc-200/90 bg-zinc-50/60 px-4 py-4">
          <div
            style={{ backgroundColor: bgColor }}
            className={cn(
              "flex items-center justify-center rounded-lg border border-zinc-300/70 shadow-xs transition-all duration-200",
              orientation === "landscape" ? "h-16 w-28" : "h-20 w-14"
            )}
          >
            <span
              className={cn(
                "text-[10px] font-medium tracking-wide",
                isDark ? "text-white/75" : "text-zinc-500/80"
              )}
            >
              {orientation === "landscape" ? "16:9" : "A4"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Page color swatches */}
          <div
            className="flex items-center gap-1.5"
            role="group"
            aria-label="Blank page color"
          >
            {BLANK_PAGE_COLORS.slice(0, 6).map((c) => (
              <button
                key={c.value}
                type="button"
                disabled={disabled}
                title={c.label}
                aria-label={`Blank page color ${c.label}`}
                aria-pressed={bgColor.toLowerCase() === c.value.toLowerCase()}
                onClick={() => setBgColor(c.value)}
                style={{ backgroundColor: c.value }}
                className={cn(
                  "h-4.5 w-4.5 cursor-pointer rounded-full border border-zinc-300 transition-transform disabled:opacity-50",
                  bgColor.toLowerCase() === c.value.toLowerCase()
                    ? "scale-110 ring-2 ring-emerald-700 ring-offset-1"
                    : "hover:scale-105"
                )}
              />
            ))}
            <label
              title="Custom page color"
              className="relative flex h-4.5 w-4.5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-zinc-300 bg-gradient-to-tr from-rose-400 via-amber-300 to-sky-400"
            >
              <input
                type="color"
                value={bgColor}
                disabled={disabled}
                onChange={(e) => setBgColor(e.target.value)}
                aria-label="Pick custom blank page color"
                className="h-6 w-6 cursor-pointer opacity-0"
              />
            </label>
          </div>

          {/* Orientation pill */}
          <div
            className="flex rounded-lg border border-zinc-200/90 bg-zinc-50 p-0.5"
            role="group"
            aria-label="Blank page orientation"
          >
            {(["landscape", "portrait"] as const).map((orient) => (
              <button
                key={orient}
                type="button"
                disabled={disabled}
                aria-pressed={orientation === orient}
                onClick={() => setOrientation(orient)}
                className={cn(
                  "cursor-pointer rounded-md px-2 py-0.5 text-[10px] font-medium capitalize transition-colors",
                  orientation === orient
                    ? "bg-emerald-700 text-white shadow-2xs"
                    : "text-zinc-600 hover:text-zinc-900"
                )}
              >
                {orient}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onAddBlankPage(bgColor, orientation)}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-all hover:from-emerald-800 hover:to-teal-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <FilePlus2 className="h-4 w-4" aria-hidden="true" />
        <span>Start with Blank Page</span>
      </button>
    </section>
  );
}
