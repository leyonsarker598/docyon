"use client";

import { useMemo, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  ChevronDown,
  Download,
  Eye,
  FileDown,
  Italic,
  Loader2,
  PenTool,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from "lucide-react";
import {
  CAPTION_FONT_OPTIONS,
  DEFAULT_CAPTION_STYLE,
  DEFAULT_PDF_EDIT_SETTINGS,
  PAGE_RATIO_PRESETS,
  type CaptionAlignment,
  type CaptionFontFamily,
  type CaptionPosition,
  type CaptionStyle,
  type PdfEditSettings,
  type PdfGenerationProgress,
  type PdfGenerationResult,
  type PdfImageFit,
  type PdfOrientation,
  type PdfPageSize,
} from "@/types/image";
import { normalizePdfFilename } from "@/lib/filename";
import { cn, formatFileSize } from "@/lib/utils";

interface PdfExportCardProps {
  imageCount: number;
  filename: string;
  editSettings: PdfEditSettings;
  hasRotatedImages: boolean;
  hasResizedImages: boolean;
  captionCount: number;
  annotationCount: number;
  isGenerating: boolean;
  progress: PdfGenerationProgress | null;
  lastResult: PdfGenerationResult | null;
  onFilenameChange: (value: string) => void;
  onEditSettingsChange: (patch: Partial<PdfEditSettings>) => void;
  onCaptionStyleChange: (patch: Partial<CaptionStyle>) => void;
  onRotateAll: () => void;
  onResetEdits: () => void;
  onAnnotate: () => void;
  onPreview: () => Promise<void>;
  onGenerate: () => Promise<void>;
  onDownloadLast: () => void;
}

const PAGE_SIZE_OPTIONS: Array<{ value: PdfPageSize; label: string }> = [
  { value: "a4", label: "A4" },
  { value: "letter", label: "Letter" },
  { value: "fit", label: "Fit" },
  { value: "ratio", label: "Ratio" },
];

const ORIENTATION_OPTIONS: Array<{ value: PdfOrientation; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "portrait", label: "Portrait" },
  { value: "landscape", label: "Landscape" },
];

const MARGIN_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: "None" },
  { value: 12, label: "Small" },
  { value: 24, label: "Normal" },
  { value: 48, label: "Large" },
];

const FIT_OPTIONS: Array<{ value: PdfImageFit; label: string }> = [
  { value: "contain", label: "Contain" },
  { value: "cover", label: "Cover" },
];

const ALIGN_OPTIONS: Array<{ value: CaptionAlignment; label: string }> = [
  { value: "left", label: "Align left" },
  { value: "center", label: "Align center" },
  { value: "right", label: "Align right" },
];

const POSITION_OPTIONS: Array<{ value: CaptionPosition; label: string }> = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
];

export function PdfExportCard({
  imageCount,
  filename,
  editSettings,
  hasRotatedImages,
  hasResizedImages,
  captionCount,
  annotationCount,
  isGenerating,
  progress,
  lastResult,
  onFilenameChange,
  onEditSettingsChange,
  onCaptionStyleChange,
  onRotateAll,
  onResetEdits,
  onAnnotate,
  onPreview,
  onGenerate,
  onDownloadLast,
}: PdfExportCardProps) {
  const [showOptions, setShowOptions] = useState(false);
  const captionStyle = editSettings.captionStyle;

  const normalizedPreview = useMemo(
    () => normalizePdfFilename(filename),
    [filename]
  );

  const hasCustomSettings = useMemo(() => {
    const cs = editSettings.captionStyle;
    const captionCustomized =
      cs.fontFamily !== DEFAULT_CAPTION_STYLE.fontFamily ||
      cs.fontSize !== DEFAULT_CAPTION_STYLE.fontSize ||
      cs.bold !== DEFAULT_CAPTION_STYLE.bold ||
      cs.italic !== DEFAULT_CAPTION_STYLE.italic ||
      cs.align !== DEFAULT_CAPTION_STYLE.align ||
      cs.position !== DEFAULT_CAPTION_STYLE.position;

    return (
      hasRotatedImages ||
      hasResizedImages ||
      captionCustomized ||
      editSettings.pageSize !== DEFAULT_PDF_EDIT_SETTINGS.pageSize ||
      editSettings.orientation !== DEFAULT_PDF_EDIT_SETTINGS.orientation ||
      editSettings.customRatio.width !== DEFAULT_PDF_EDIT_SETTINGS.customRatio.width ||
      editSettings.customRatio.height !== DEFAULT_PDF_EDIT_SETTINGS.customRatio.height ||
      editSettings.marginPt !== DEFAULT_PDF_EDIT_SETTINGS.marginPt ||
      editSettings.fitMode !== DEFAULT_PDF_EDIT_SETTINGS.fitMode ||
      editSettings.imageScale !== DEFAULT_PDF_EDIT_SETTINGS.imageScale ||
      editSettings.pageNumbers !== DEFAULT_PDF_EDIT_SETTINGS.pageNumbers ||
      editSettings.grayscale !== DEFAULT_PDF_EDIT_SETTINGS.grayscale
    );
  }, [editSettings, hasResizedImages, hasRotatedImages]);

  const summaryLabel = useMemo(() => {
    const size =
      editSettings.pageSize === "a4"
        ? "A4"
        : editSettings.pageSize === "letter"
        ? "Letter"
        : editSettings.pageSize === "ratio"
        ? `${editSettings.customRatio.width}:${editSettings.customRatio.height}`
        : "Fit image";
    const parts = [size];
    if (editSettings.pageSize !== "fit") {
      parts.push(
        editSettings.orientation === "auto"
          ? "Auto"
          : editSettings.orientation === "portrait"
          ? "Portrait"
          : "Landscape"
      );
    }
    if (editSettings.imageScale !== 100) {
      parts.push(`${editSettings.imageScale}% size`);
    }
    if (captionCount > 0) {
      parts.push(`${captionCount} ${captionCount === 1 ? "caption" : "captions"}`);
    }
    if (editSettings.grayscale) parts.push("Grayscale");
    if (editSettings.pageNumbers) parts.push("Page #");
    return parts.join(" · ");
  }, [captionCount, editSettings]);

  if (imageCount === 0) return null;

  return (
    <section
      aria-labelledby="pdf-export-heading"
      className="animate-fade-in-up mt-6 rounded-3xl border border-emerald-200/60 bg-white/80 p-5 sm:p-7 shadow-[0_14px_38px_-14px_rgba(16,185,129,0.16),0_2px_8px_rgba(15,23,42,0.04)] ring-1 ring-white/90 backdrop-blur-md"
    >
      {/* Collapsible Edit PDF Layout header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-4">
        <button
          type="button"
          onClick={() => setShowOptions((prev) => !prev)}
          aria-expanded={showOptions}
          aria-controls="pdf-edit-panel"
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/80 px-3 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-100"
        >
          <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-600" aria-hidden="true" />
          <span>Edit PDF Layout</span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 text-zinc-500 transition-transform duration-150",
              showOptions && "rotate-180"
            )}
            aria-hidden="true"
          />
        </button>

        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <span>{summaryLabel}</span>
          {hasCustomSettings && !isGenerating && (
            <button
              type="button"
              onClick={onResetEdits}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible editing controls */}
      {showOptions && (
        <div
          id="pdf-edit-panel"
          className="mb-5 grid grid-cols-1 gap-4 rounded-xl border border-zinc-100 bg-zinc-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Page Size */}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Page size
            </p>
            <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onEditSettingsChange({ pageSize: opt.value })}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                    editSettings.pageSize === opt.value
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Page Ratio presets + W:H inputs (shown when pageSize === "ratio") */}
          {editSettings.pageSize === "ratio" && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200/80 bg-white px-3 py-2.5 sm:col-span-2 lg:col-span-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Page ratio
                </span>
                {PAGE_RATIO_PRESETS.map((preset) => {
                  const isActive =
                    editSettings.customRatio.width === preset.width &&
                    editSettings.customRatio.height === preset.height;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={isGenerating}
                      onClick={() =>
                        onEditSettingsChange({
                          pageSize: "ratio",
                          orientation: "auto",
                          customRatio: {
                            width: preset.width,
                            height: preset.height,
                          },
                        })
                      }
                      className={cn(
                        "rounded-md border px-2 py-1 text-xs font-medium tabular-nums transition-colors",
                        isActive
                          ? "border-zinc-900 bg-zinc-900 text-white"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 hover:bg-zinc-100"
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <label htmlFor="ratio-width" className="text-[11px] text-zinc-500">
                  Custom
                </label>
                <input
                  id="ratio-width"
                  type="number"
                  min={0.5}
                  max={100}
                  step="any"
                  value={editSettings.customRatio.width}
                  disabled={isGenerating}
                  aria-label="Page ratio width"
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      onEditSettingsChange({
                        pageSize: "ratio",
                        customRatio: {
                          ...editSettings.customRatio,
                          width: val,
                        },
                      });
                    }
                  }}
                  className="w-14 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-center text-xs tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none"
                />
                <span className="text-xs font-semibold text-zinc-400">:</span>
                <input
                  id="ratio-height"
                  type="number"
                  min={0.5}
                  max={100}
                  step="any"
                  value={editSettings.customRatio.height}
                  disabled={isGenerating}
                  aria-label="Page ratio height"
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      onEditSettingsChange({
                        pageSize: "ratio",
                        customRatio: {
                          ...editSettings.customRatio,
                          height: val,
                        },
                      });
                    }
                  }}
                  className="w-14 rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-center text-xs tabular-nums text-zinc-900 focus:border-zinc-400 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Orientation */}
          <div className={cn(editSettings.pageSize === "fit" && "opacity-50")}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Orientation
            </p>
            <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
              {ORIENTATION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating || editSettings.pageSize === "fit"}
                  onClick={() => onEditSettingsChange({ orientation: opt.value })}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed",
                    editSettings.orientation === opt.value
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Margins */}
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Margins
            </p>
            <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
              {MARGIN_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating}
                  onClick={() => onEditSettingsChange({ marginPt: opt.value })}
                  className={cn(
                    "flex-1 rounded-md px-1.5 py-1.5 text-xs font-medium transition-colors",
                    editSettings.marginPt === opt.value
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Image Fit */}
          <div className={cn(editSettings.pageSize === "fit" && "opacity-50")}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Image fit
            </p>
            <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
              {FIT_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isGenerating || editSettings.pageSize === "fit"}
                  onClick={() => onEditSettingsChange({ fitMode: opt.value })}
                  className={cn(
                    "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed",
                    editSettings.fitMode === opt.value
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick switches & rotate-all */}
          <div className="flex flex-wrap items-center gap-2 pt-1 sm:col-span-2 lg:col-span-4">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300">
              <input
                type="checkbox"
                checked={editSettings.pageNumbers}
                disabled={isGenerating}
                onChange={(e) =>
                  onEditSettingsChange({ pageNumbers: e.target.checked })
                }
                className="h-3.5 w-3.5 accent-zinc-900"
              />
              <span>Add page numbers</span>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300">
              <input
                type="checkbox"
                checked={editSettings.grayscale}
                disabled={isGenerating}
                onChange={(e) =>
                  onEditSettingsChange({ grayscale: e.target.checked })
                }
                className="h-3.5 w-3.5 accent-zinc-900"
              />
              <span>Black &amp; white (grayscale)</span>
            </label>

            <button
              type="button"
              disabled={isGenerating}
              onClick={onRotateAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCw className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
              <span>Rotate all 90°</span>
            </button>
          </div>

          {/* Photo Size (keeps aspect ratio) */}
          <div className="border-t border-zinc-200/70 pt-4 sm:col-span-2 lg:col-span-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="global-photo-scale"
                className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500"
              >
                Photo Size (ratio locked)
              </label>
              <span className="text-xs font-semibold tabular-nums text-zinc-800">
                {editSettings.imageScale}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                id="global-photo-scale"
                type="range"
                min={25}
                max={100}
                step={5}
                value={editSettings.imageScale}
                disabled={isGenerating}
                onChange={(e) =>
                  onEditSettingsChange({ imageScale: Number(e.target.value) })
                }
                className="h-1.5 min-w-[160px] flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
                {[50, 75, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => onEditSettingsChange({ imageScale: preset })}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors",
                      editSettings.imageScale === preset
                        ? "bg-zinc-900 text-white shadow-2xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              Applies to all photos without individual overrides. Adjust a card&apos;s slider to resize just that photo.
            </p>
          </div>

          {/* Caption Formatting */}
          <div className="border-t border-zinc-200/70 pt-4 sm:col-span-2 lg:col-span-4">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Caption Style
              </p>
              <label className="sr-only" htmlFor="caption-font-family">
                Caption font style
              </label>
              <select
                id="caption-font-family"
                value={captionStyle.fontFamily}
                disabled={isGenerating}
                onChange={(e) =>
                  onCaptionStyleChange({
                    fontFamily: e.target.value as CaptionFontFamily,
                  })
                }
                style={{
                  fontFamily:
                    CAPTION_FONT_OPTIONS.find(
                      (f) => f.value === captionStyle.fontFamily
                    )?.cssFamily ?? CAPTION_FONT_OPTIONS[0].cssFamily,
                }}
                className="cursor-pointer rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 shadow-2xs transition-colors hover:border-zinc-300 focus:border-zinc-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {CAPTION_FONT_OPTIONS.map((font) => (
                  <option
                    key={font.value}
                    value={font.value}
                    style={{ fontFamily: font.cssFamily }}
                  >
                    {font.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Font size (pt) */}
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="caption-font-size"
                  className="text-xs font-medium text-zinc-600"
                >
                  Size
                </label>
                <div className="flex items-center overflow-hidden rounded-lg border border-zinc-200 bg-white">
                  <input
                    id="caption-font-size"
                    type="number"
                    min={6}
                    max={48}
                    step={1}
                    value={captionStyle.fontSize}
                    disabled={isGenerating}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        onCaptionStyleChange({
                          fontSize: Math.min(48, Math.max(6, Math.round(val))),
                        });
                      }
                    }}
                    className="w-14 px-2 py-1.5 text-center text-xs tabular-nums text-zinc-900 focus:outline-none"
                  />
                  <span className="border-l border-zinc-200 bg-zinc-50 px-2 py-1.5 text-[11px] font-medium text-zinc-500 select-none">
                    pt
                  </span>
                </div>
              </div>

              {/* Bold / Italic toggles */}
              <div
                className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
                role="group"
                aria-label="Caption emphasis"
              >
                <button
                  type="button"
                  disabled={isGenerating}
                  aria-pressed={captionStyle.bold}
                  aria-label="Toggle bold caption"
                  title="Bold"
                  onClick={() =>
                    onCaptionStyleChange({ bold: !captionStyle.bold })
                  }
                  className={cn(
                    "inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors",
                    captionStyle.bold
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  )}
                >
                  <Bold className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={isGenerating}
                  aria-pressed={captionStyle.italic}
                  aria-label="Toggle italic caption"
                  title="Italic"
                  onClick={() =>
                    onCaptionStyleChange({ italic: !captionStyle.italic })
                  }
                  className={cn(
                    "inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors",
                    captionStyle.italic
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  )}
                >
                  <Italic className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* Alignment */}
              <div
                className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
                role="group"
                aria-label="Caption alignment"
              >
                {ALIGN_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isGenerating}
                    aria-pressed={captionStyle.align === opt.value}
                    aria-label={opt.label}
                    title={opt.label}
                    onClick={() => onCaptionStyleChange({ align: opt.value })}
                    className={cn(
                      "inline-flex h-7 w-8 items-center justify-center rounded-md transition-colors",
                      captionStyle.align === opt.value
                        ? "bg-zinc-900 text-white shadow-2xs"
                        : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    )}
                  >
                    {opt.value === "left" && (
                      <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {opt.value === "center" && (
                      <AlignCenter className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {opt.value === "right" && (
                      <AlignRight className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>

              {/* Position (Top / Bottom) */}
              <div
                className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
                role="group"
                aria-label="Caption position"
              >
                {POSITION_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={isGenerating}
                    aria-pressed={captionStyle.position === opt.value}
                    onClick={() =>
                      onCaptionStyleChange({ position: opt.value })
                    }
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      captionStyle.position === opt.value
                        ? "bg-zinc-900 text-white shadow-2xs"
                        : "text-zinc-600 hover:text-zinc-900"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Filename & actions */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex-1 max-w-xl">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <label
              htmlFor="pdf-filename-input"
              id="pdf-export-heading"
              className="text-sm font-semibold text-zinc-900"
            >
              PDF Filename
            </label>
            <span className="text-xs tabular-nums text-zinc-500">
              {imageCount} {imageCount === 1 ? "page" : "pages"}
            </span>
          </div>

          <div className="flex overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/70 transition-colors focus-within:border-zinc-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-zinc-200">
            <input
              id="pdf-filename-input"
              type="text"
              value={filename}
              disabled={isGenerating}
              onChange={(e) => onFilenameChange(e.target.value)}
              placeholder="docyon_YYYY-MM-DD"
              aria-describedby="filename-preview-hint"
              className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            {!filename.trim().toLowerCase().endsWith(".pdf") && (
              <span
                aria-hidden="true"
                className="flex items-center border-l border-zinc-200 bg-zinc-100/80 px-3 text-xs font-medium text-zinc-500 select-none"
              >
                .pdf
              </span>
            )}
          </div>

          <p
            id="filename-preview-hint"
            className="mt-1.5 truncate text-xs text-zinc-500"
          >
            Saves as{" "}
            <span className="font-medium text-zinc-700">{normalizedPreview}</span>
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            disabled={imageCount === 0 || isGenerating}
            onClick={onAnnotate}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 shadow-2xs transition-all hover:border-zinc-300 hover:bg-zinc-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PenTool className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>Draw &amp; Annotate</span>
            {annotationCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 px-1.5 text-[10px] font-semibold tabular-nums text-white">
                {annotationCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={imageCount === 0 || isGenerating}
            onClick={onPreview}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 shadow-2xs transition-all hover:border-zinc-300 hover:bg-zinc-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            <span>Preview PDF</span>
          </button>

          <button
            type="button"
            disabled={imageCount === 0 || isGenerating}
            onClick={onGenerate}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 via-green-600 to-teal-600 px-6 py-2.5 text-sm font-medium text-white shadow-sm shadow-emerald-500/25 transition-all hover:from-emerald-700 hover:via-green-700 hover:to-teal-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:from-zinc-300 disabled:to-zinc-300 disabled:text-zinc-500 disabled:shadow-none"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <FileDown className="h-4 w-4" aria-hidden="true" />
                <span>{lastResult ? "Download PDF" : "Generate & Download PDF"}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Progress Indicator */}
      {isGenerating && progress && (
        <div
          className="mt-5 rounded-xl border border-zinc-100 bg-zinc-50/80 p-3.5"
          role="status"
          aria-live="polite"
        >
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium text-zinc-700">
              {progress.stage === "saving"
                ? "Finalizing PDF document..."
                : progress.stage === "preparing"
                ? "Preparing images..."
                : `Processing image ${progress.current} of ${progress.total}: ${progress.currentFileName}`}
            </span>
            <span className="shrink-0 tabular-nums font-semibold text-zinc-900">
              {progress.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
            <div
              className="h-full rounded-full bg-zinc-900 transition-all duration-200 ease-out"
              style={{ width: `${Math.max(4, progress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {/* Post-generation success summary */}
      {!isGenerating && lastResult && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-950">
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
              aria-hidden="true"
            />
            <div>
              <p className="font-medium leading-snug">
                {lastResult.filename} is ready
              </p>
              <p className="mt-0.5 text-xs text-emerald-800/90 tabular-nums">
                {lastResult.pageCount}{" "}
                {lastResult.pageCount === 1 ? "page" : "pages"} ·{" "}
                {formatFileSize(lastResult.sizeBytes)}
                {lastResult.skippedFiles.length > 0
                  ? ` · ${lastResult.skippedFiles.length} skipped`
                  : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onPreview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100/70"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={onDownloadLast}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Again</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
