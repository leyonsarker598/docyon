"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  GripVertical,
  ImageOff,
  Loader2,
  RotateCw,
  Undo2,
  X,
} from "lucide-react";
import {
  BLANK_PAGE_COLORS,
  CAPTION_FONT_OPTIONS,
  type CaptionStyle,
  type SelectedImage,
} from "@/types/image";
import { cn, formatImageFormat } from "@/lib/utils";

interface SortableImageItemProps {
  image: SelectedImage;
  index: number;
  total: number;
  disabled?: boolean;
  grayscale?: boolean;
  globalImageScale: number;
  captionStyle: CaptionStyle;
  onRemove: (id: string) => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onRotate: (id: string) => void;
  onScaleChange: (id: string, scale: number) => void;
  onCaptionChange: (id: string, caption: string) => void;
  onPageBgColorChange: (id: string, color: string) => void;
  onPageOrientationChange: (id: string, orientation: "portrait" | "landscape") => void;
  onToggleBgRemoved: (id: string) => void;
}

export function SortableImageItem({
  image,
  index,
  total,
  disabled = false,
  grayscale = false,
  globalImageScale,
  captionStyle,
  onRemove,
  onMove,
  onRotate,
  onScaleChange,
  onCaptionChange,
  onPageBgColorChange,
  onPageOrientationChange,
  onToggleBgRemoved,
}: SortableImageItemProps) {
  const isBlank = image.itemType === "blank";
  const blankColor = image.pageBgColor || "#ffffff";
  const blankOrientation = image.pageOrientation ?? "portrait";
  const rotation = image.rotation ?? 0;
  const effectiveScale =
    typeof image.scale === "number" ? image.scale : globalImageScale;
  const showingBgRemoved = Boolean(image.useBgRemoved && image.bgRemovedObjectUrl);
  const previewSrc = showingBgRemoved
    ? image.bgRemovedObjectUrl!
    : image.objectUrl;
  const [hasLoadError, setHasLoadError] = useState(false);

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: image.id,
    disabled,
    transition: {
      duration: 180,
      easing: "cubic-bezier(0.25, 1, 0.5, 1)",
    },
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  const stopDragPropagation = (e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
  };

  const stopKeyboardDragPropagation = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.stopPropagation();
    }
  };

  const isFirst = index === 0;
  const isLast = index === total - 1;

  return (
    <article
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      aria-label={`Page ${index + 1}: ${image.name}. Drag or use arrow buttons to reorder.`}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-2xl border bg-white/95 select-none touch-none",
        disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        isDragging
          ? "border-dashed border-emerald-400 bg-emerald-50/40 opacity-35 shadow-none"
          : "border-emerald-100/90 shadow-xs shadow-emerald-900/5 transition-[border-color,box-shadow] duration-150 hover:border-emerald-300/90 hover:shadow-md hover:shadow-emerald-500/12"
      )}
    >
      {/* Thumbnail container */}
      <div
        className={cn(
          "relative aspect-[4/5] w-full overflow-hidden",
          !isBlank && (showingBgRemoved ? "bg-checkerboard" : "bg-zinc-100")
        )}
        style={isBlank ? { backgroundColor: blankColor } : undefined}
      >
        {isBlank ? (
          <div className="flex h-full w-full items-center justify-center p-3 text-center">
            <span
              className={cn(
                "rounded-md px-2 py-1 text-[11px] font-medium",
                blankColor.toLowerCase() === "#18181b"
                  ? "bg-white/15 text-white/85"
                  : "bg-black/5 text-zinc-500"
              )}
            >
              Blank Page
            </span>
          </div>
        ) : hasLoadError ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-2 text-center text-zinc-400">
            <ImageOff className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-medium">Preview unavailable</span>
          </div>
        ) : (
          <img
            src={previewSrc}
            alt={`Page ${index + 1}: ${image.name}${showingBgRemoved ? " (background removed)" : ""}`}
            draggable={false}
            loading="lazy"
            onError={() => setHasLoadError(true)}
            style={{
              transform: [
                rotation ? `rotate(${rotation}deg)` : "",
                effectiveScale !== 100 ? `scale(${effectiveScale / 100})` : "",
              ]
                .filter(Boolean)
                .join(" ") || undefined,
            }}
            className={cn(
              "pointer-events-none h-full w-full object-contain p-1.5 select-none transition-[transform,filter] duration-150",
              grayscale && "grayscale"
            )}
          />
        )}

        {/* Page number badge + rotation/scale indicators */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2 top-2 z-10 inline-flex items-center gap-1"
        >
          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-zinc-900/85 px-1.5 text-[11px] font-semibold tabular-nums text-white backdrop-blur-xs">
            {index + 1}
          </span>
          {!isBlank && rotation !== 0 && (
            <span className="inline-flex h-6 items-center justify-center rounded-md bg-white/90 px-1.5 text-[10px] font-semibold tabular-nums text-zinc-700 shadow-xs backdrop-blur-xs">
              {rotation}°
            </span>
          )}
          {!isBlank && effectiveScale !== 100 && (
            <span className="inline-flex h-6 items-center justify-center rounded-md bg-white/90 px-1.5 text-[10px] font-semibold tabular-nums text-zinc-700 shadow-xs backdrop-blur-xs">
              {effectiveScale}%
            </span>
          )}
        </span>

        {/* Per-photo background removal overlay */}
        {image.isRemovingBg && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-white/85 px-2 text-center backdrop-blur-xs"
          >
            <Loader2 className="h-5 w-5 animate-spin text-zinc-900" aria-hidden="true" />
            <span className="text-[11px] font-medium leading-tight text-zinc-800">
              {image.bgRemovalProgress || "Removing BG…"}
            </span>
          </div>
        )}

        {/* Remove button */}
        <button
          type="button"
          disabled={disabled}
          onPointerDown={stopDragPropagation}
          onKeyDown={stopKeyboardDragPropagation}
          onClick={(e) => {
            e.stopPropagation();
            onRemove(image.id);
          }}
          aria-label={`Remove ${image.name}`}
          className="absolute right-2 top-2 z-20 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/95 text-zinc-700 shadow-xs ring-1 ring-zinc-900/10 backdrop-blur-xs transition-colors hover:bg-rose-600 hover:text-white hover:ring-rose-600 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 disabled:pointer-events-none disabled:opacity-40"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden="true" />
        </button>

        {/* Subtle drag grip indicator */}
        {!disabled && !isDragging && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 left-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-zinc-500 opacity-0 shadow-xs backdrop-blur-xs transition-opacity group-hover:opacity-100"
          >
            <GripVertical className="h-3.5 w-3.5" />
          </span>
        )}

        {/* Quick 1-click rotate & reorder buttons */}
        {!disabled && !isDragging && (
          <div className="absolute bottom-2 right-2 z-20 flex items-center gap-1 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
            {!isBlank && (
              <button
                type="button"
                onPointerDown={stopDragPropagation}
                onKeyDown={stopKeyboardDragPropagation}
                onClick={(e) => {
                  e.stopPropagation();
                  onRotate(image.id);
                }}
                aria-label={`Rotate ${image.name} 90 degrees clockwise`}
                title="Rotate 90°"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/95 text-zinc-700 shadow-xs ring-1 ring-zinc-900/10 backdrop-blur-xs transition-colors hover:bg-zinc-900 hover:text-white"
              >
                <RotateCw className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
            {total > 1 && (
              <>
                <button
                  type="button"
                  disabled={isFirst}
                  onPointerDown={stopDragPropagation}
                  onKeyDown={stopKeyboardDragPropagation}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMove(index, index - 1);
                  }}
                  aria-label={`Move ${image.name} earlier (to page ${index})`}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/95 text-zinc-700 shadow-xs ring-1 ring-zinc-900/10 backdrop-blur-xs transition-colors hover:bg-zinc-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-white/95 disabled:hover:text-zinc-700"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={isLast}
                  onPointerDown={stopDragPropagation}
                  onKeyDown={stopKeyboardDragPropagation}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMove(index, index + 1);
                  }}
                  aria-label={`Move ${image.name} later (to page ${index + 2})`}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md bg-white/95 text-zinc-700 shadow-xs ring-1 ring-zinc-900/10 backdrop-blur-xs transition-colors hover:bg-zinc-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-white/95 disabled:hover:text-zinc-700"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Minimal footer metadata + inline caption */}
      <div className="flex flex-col gap-1.5 border-t border-zinc-100 px-2.5 py-2">
        <div className="flex items-center justify-between gap-2">
          <p
            className="min-w-0 truncate text-[11px] font-medium text-zinc-700"
            title={image.name}
          >
            {image.name}
          </p>
          <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-zinc-600">
            {isBlank
              ? blankOrientation === "landscape"
                ? "LAND"
                : "PORT"
              : image.source === "facebook"
              ? "FB"
              : formatImageFormat(image.mimeType)}
          </span>
        </div>

        <input
          type="text"
          value={image.caption ?? ""}
          disabled={disabled}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => onCaptionChange(image.id, e.target.value)}
          placeholder="Add caption..."
          aria-label={`Caption for page ${index + 1} (${image.name})`}
          style={{
            fontFamily:
              CAPTION_FONT_OPTIONS.find((f) => f.value === captionStyle.fontFamily)
                ?.cssFamily ?? CAPTION_FONT_OPTIONS[0].cssFamily,
            fontWeight: captionStyle.bold ? 700 : 400,
            fontStyle: captionStyle.italic ? "italic" : "normal",
            textAlign: captionStyle.align,
          }}
          className="w-full cursor-text rounded-md border border-zinc-200/80 bg-zinc-50/70 px-2 py-1 text-xs text-zinc-800 placeholder:font-sans placeholder:not-italic placeholder:font-normal placeholder:text-left placeholder:text-zinc-400 transition-colors focus:border-zinc-400 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />

        {isBlank ? (
          <div
            className="flex flex-col gap-1.5 pt-0.5"
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-medium text-zinc-500">
                Page Color
              </span>
              <span className="text-[10px] font-mono text-zinc-500 uppercase">
                {blankColor}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {BLANK_PAGE_COLORS.slice(0, 6).map((c) => (
                <button
                  key={c.value}
                  type="button"
                  disabled={disabled}
                  title={c.label}
                  aria-label={`Set blank page color to ${c.label}`}
                  onClick={() => onPageBgColorChange(image.id, c.value)}
                  style={{ backgroundColor: c.value }}
                  className={cn(
                    "h-4 w-4 rounded-full border border-zinc-300 transition-transform",
                    blankColor.toLowerCase() === c.value.toLowerCase()
                      ? "ring-2 ring-zinc-900 ring-offset-1 scale-105"
                      : "hover:scale-110"
                  )}
                />
              ))}
              <label
                title="Custom page color"
                className="relative flex h-4 w-4 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-zinc-300 bg-gradient-to-tr from-rose-400 via-amber-300 to-sky-400"
              >
                <input
                  type="color"
                  value={blankColor}
                  disabled={disabled}
                  onChange={(e) => onPageBgColorChange(image.id, e.target.value)}
                  aria-label="Pick custom blank page color"
                  className="h-6 w-6 cursor-pointer opacity-0"
                />
              </label>
            </div>

            {/* Blank page orientation toggle */}
            <div className="flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5">
              {(["portrait", "landscape"] as const).map((orient) => (
                <button
                  key={orient}
                  type="button"
                  disabled={disabled}
                  aria-pressed={blankOrientation === orient}
                  onClick={() => onPageOrientationChange(image.id, orient)}
                  className={cn(
                    "flex-1 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium capitalize transition-colors",
                    blankOrientation === orient
                      ? "bg-zinc-900 text-white shadow-2xs"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {orient}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Per-photo size slider (locked aspect ratio) */}
            <div
              className="flex items-center gap-2 pt-0.5"
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="shrink-0 text-[10px] font-medium text-zinc-500">
                Size
              </span>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                value={effectiveScale}
                disabled={disabled}
                onChange={(e) => onScaleChange(image.id, Number(e.target.value))}
                aria-label={`Photo size for page ${index + 1} (${image.name}), keeps aspect ratio`}
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-zinc-900 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="w-7 shrink-0 text-right text-[10px] font-medium tabular-nums text-zinc-600">
                {effectiveScale}%
              </span>
            </div>

            {/* Per-photo background removal toggle */}
            <button
              type="button"
              disabled={disabled || Boolean(image.isRemovingBg)}
              onPointerDown={stopDragPropagation}
              onKeyDown={stopKeyboardDragPropagation}
              onClick={(e) => {
                e.stopPropagation();
                onToggleBgRemoved(image.id);
              }}
              aria-pressed={showingBgRemoved}
              className={cn(
                "mt-0.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                showingBgRemoved
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70"
                  : "border-zinc-200/90 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
              )}
            >
              {image.isRemovingBg ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Processing…</span>
                </>
              ) : showingBgRemoved ? (
                <>
                  <Undo2 className="h-3 w-3" aria-hidden="true" />
                  <span>Restore BG</span>
                </>
              ) : (
                <>
                  <Eraser className="h-3 w-3" aria-hidden="true" />
                  <span>Remove BG</span>
                </>
              )}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
