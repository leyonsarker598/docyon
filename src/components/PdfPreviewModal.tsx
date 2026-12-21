"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import type { PdfGenerationResult } from "@/types/image";
import { normalizePdfFilename } from "@/lib/filename";
import { formatFileSize } from "@/lib/utils";

interface PdfPreviewModalProps {
  open: boolean;
  result: PdfGenerationResult | null;
  filename: string;
  onClose: () => void;
  onDownload: () => void;
}

export function PdfPreviewModal({
  open,
  result,
  filename,
  onClose,
  onDownload,
}: PdfPreviewModalProps) {
  const [mounted, setMounted] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!mounted || !open || !result) return null;

  const displayFilename = normalizePdfFilename(filename);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-3 sm:p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-2xl shadow-zinc-950/15"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top toolbar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-teal-700 text-white shadow-xs">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="pdf-preview-title"
                className="truncate text-sm font-semibold text-zinc-900"
                title={displayFilename}
              >
                {displayFilename}
              </h2>
              <p className="text-xs tabular-nums text-zinc-500">
                {result.pageCount} {result.pageCount === 1 ? "page" : "pages"} ·{" "}
                {formatFileSize(result.sizeBytes)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50"
            >
              <ExternalLink className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
              <span className="hidden sm:inline">Open in tab</span>
            </a>

            <button
              type="button"
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 px-4 py-1.5 text-xs font-medium text-white shadow-xs transition-all hover:from-emerald-800 hover:to-teal-800 active:scale-[0.98]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </button>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-transparent text-zinc-500 transition-colors hover:bg-zinc-200/70 hover:text-zinc-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Native browser PDF viewer */}
        <div className="relative flex-1 bg-zinc-100/80">
          <iframe
            src={`${result.url}#view=FitH`}
            title={`PDF preview for ${displayFilename}`}
            className="h-full w-full border-0"
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
