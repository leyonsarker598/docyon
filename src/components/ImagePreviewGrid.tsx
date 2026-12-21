"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  defaultDropAnimationSideEffects,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import {
  ChevronDown,
  ChevronUp,
  Eraser,
  FilePlus2,
  Loader2,
  Trash2,
  Undo2,
} from "lucide-react";
import type { CaptionStyle, SelectedImage } from "@/types/image";
import { SortableImageItem } from "./SortableImageItem";
import { formatImageFormat } from "@/lib/utils";

interface ImagePreviewGridProps {
  images: SelectedImage[];
  disabled?: boolean;
  grayscale?: boolean;
  globalImageScale: number;
  captionStyle: CaptionStyle;
  isBatchRemovingBg: boolean;
  batchBgProgressText: string | null;
  onReorder: (nextImages: SelectedImage[]) => void;
  onRemove: (id: string) => void;
  onRotate: (id: string) => void;
  onScaleChange: (id: string, scale: number) => void;
  onCaptionChange: (id: string, caption: string) => void;
  onPageBgColorChange: (id: string, color: string) => void;
  onPageOrientationChange: (id: string, orientation: "portrait" | "landscape") => void;
  onAddBlankPage: () => void;
  onToggleBgRemoved: (id: string) => void;
  onToggleBgRemovedAll: () => void;
  onClearAll: () => void;
}

const dropAnimationConfig: DropAnimation = {
  duration: 180,
  easing: "cubic-bezier(0.25, 1, 0.5, 1)",
  sideEffects: defaultDropAnimationSideEffects({
    styles: {
      active: {
        opacity: "0.35",
      },
    },
  }),
};

export function ImagePreviewGrid({
  images,
  disabled = false,
  grayscale = false,
  globalImageScale,
  captionStyle,
  isBatchRemovingBg,
  batchBgProgressText,
  onReorder,
  onRemove,
  onRotate,
  onScaleChange,
  onCaptionChange,
  onPageBgColorChange,
  onPageOrientationChange,
  onAddBlankPage,
  onToggleBgRemoved,
  onToggleBgRemovedAll,
  onClearAll,
}: ImagePreviewGridProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [rowColumns, setRowColumns] = useState(5);

  useEffect(() => {
    setMounted(true);

    const updateCols = () => {
      const w = window.innerWidth;
      if (w >= 1024) setRowColumns(5);
      else if (w >= 768) setRowColumns(4);
      else if (w >= 640) setRowColumns(3);
      else setRowColumns(2);
    };

    updateCols();
    window.addEventListener("resize", updateCols);
    return () => window.removeEventListener("resize", updateCols);
  }, []);

  // Automatically collapse when page count fits within a single row
  useEffect(() => {
    if (images.length <= rowColumns && isExpanded) {
      setIsExpanded(false);
    }
  }, [images.length, isExpanded, rowColumns]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 120, tolerance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);

    if (!over || active.id === over.id) return;

    const oldIndex = images.findIndex((item) => item.id === active.id);
    const newIndex = images.findIndex((item) => item.id === over.id);

    if (oldIndex !== -1 && newIndex !== -1) {
      onReorder(arrayMove(images, oldIndex, newIndex));
    }
  };

  const handleDragCancel = () => {
    setActiveId(null);
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (
      toIndex < 0 ||
      toIndex >= images.length ||
      fromIndex === toIndex ||
      disabled
    ) {
      return;
    }
    onReorder(arrayMove(images, fromIndex, toIndex));
  };

  const handleClearClick = () => {
    if (!confirmClear && images.length > 1) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    setConfirmClear(false);
    onClearAll();
  };

  const activeImage = activeId
    ? images.find((img) => img.id === activeId) ?? null
    : null;
  const activeIndex = activeImage
    ? images.findIndex((img) => img.id === activeImage.id)
    : -1;
  const photoImages = images.filter((img) => img.itemType !== "blank");
  const allBgRemoved =
    photoImages.length > 0 &&
    photoImages.every((img) => Boolean(img.useBgRemoved && img.bgRemovedObjectUrl));
  const hasOverflow = images.length > rowColumns;
  const visibleImages =
    isExpanded || !hasOverflow ? images : images.slice(0, rowColumns);
  const hiddenCount = Math.max(0, images.length - visibleImages.length);

  if (images.length === 0) return null;

  const dragOverlayContent = (
    <DragOverlay adjustScale={false} dropAnimation={dropAnimationConfig}>
      {activeImage ? (
        <div className="flex w-full cursor-grabbing flex-col overflow-hidden rounded-xl border border-zinc-900/25 bg-white shadow-2xl ring-2 ring-zinc-900/15 scale-[1.03]">
          <div
            className={`relative aspect-[4/5] w-full overflow-hidden ${
              activeImage.itemType === "blank"
                ? ""
                : activeImage.useBgRemoved && activeImage.bgRemovedObjectUrl
                ? "bg-checkerboard"
                : "bg-zinc-100"
            }`}
            style={
              activeImage.itemType === "blank"
                ? { backgroundColor: activeImage.pageBgColor || "#ffffff" }
                : undefined
            }
          >
            {activeImage.itemType === "blank" ? (
              <div className="flex h-full w-full items-center justify-center">
                <span className="rounded-md bg-black/5 px-2 py-1 text-[11px] font-medium text-zinc-500">
                  Blank Page
                </span>
              </div>
            ) : (
              <img
                src={
                  activeImage.useBgRemoved && activeImage.bgRemovedObjectUrl
                    ? activeImage.bgRemovedObjectUrl
                    : activeImage.objectUrl
                }
                alt={activeImage.name}
                draggable={false}
                style={{
                  transform: [
                    activeImage.rotation ? `rotate(${activeImage.rotation}deg)` : "",
                    (activeImage.scale ?? globalImageScale) !== 100
                      ? `scale(${(activeImage.scale ?? globalImageScale) / 100})`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined,
                }}
                className={`pointer-events-none h-full w-full object-contain p-1.5 select-none${
                  grayscale ? " grayscale" : ""
                }`}
              />
            )}
            <span className="absolute left-2 top-2 inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-zinc-900 px-1.5 text-[11px] font-semibold tabular-nums text-white shadow-xs">
              {activeIndex + 1}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-zinc-100 px-2.5 py-2">
            <p className="min-w-0 truncate text-[11px] font-medium text-zinc-800">
              {activeImage.name}
            </p>
            <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600">
              {activeImage.source === "facebook"
                ? "FB"
                : formatImageFormat(activeImage.mimeType)}
            </span>
          </div>
        </div>
      ) : null}
    </DragOverlay>
  );

  return (
    <section
      aria-labelledby="selected-images-heading"
      className="animate-fade-in-up mt-8 rounded-3xl border border-emerald-200/60 bg-white/80 p-5 sm:p-7 shadow-[0_14px_38px_-14px_rgba(16,185,129,0.16),0_2px_8px_rgba(15,23,42,0.04)] ring-1 ring-white/90 backdrop-blur-md"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2
              id="selected-images-heading"
              className="text-base font-semibold text-zinc-900"
            >
              Selected Pages
            </h2>
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-emerald-700 ring-1 ring-emerald-200/70">
              {images.length} {images.length === 1 ? "page" : "pages"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-zinc-500">
            Drag any card or use arrow buttons to reorder. Page 1 starts with the first image.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onAddBlankPage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add blank page</span>
          </button>

          {photoImages.length > 0 && (
            <button
              type="button"
              disabled={disabled || isBatchRemovingBg}
              onClick={onToggleBgRemovedAll}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                allBgRemoved
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/70"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
              }`}
            >
              {isBatchRemovingBg ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>{batchBgProgressText || "Removing BG…"}</span>
                </>
              ) : allBgRemoved ? (
                <>
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Restore all BGs</span>
                </>
              ) : (
                <>
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove BG (all)</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={disabled || isBatchRemovingBg}
            onClick={handleClearClick}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{confirmClear ? "Confirm clear all?" : "Clear all"}</span>
          </button>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        autoScroll={{ threshold: { x: 0.15, y: 0.15 } }}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SortableContext
          items={visibleImages.map((item) => item.id)}
          strategy={rectSortingStrategy}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
            {visibleImages.map((image, index) => (
              <SortableImageItem
                key={image.id}
                image={image}
                index={index}
                total={images.length}
                disabled={disabled}
                grayscale={grayscale}
                globalImageScale={globalImageScale}
                captionStyle={captionStyle}
                onRemove={onRemove}
                onMove={handleMove}
                onRotate={onRotate}
                onScaleChange={onScaleChange}
                onCaptionChange={onCaptionChange}
                onPageBgColorChange={onPageBgColorChange}
                onPageOrientationChange={onPageOrientationChange}
                onToggleBgRemoved={onToggleBgRemoved}
              />
            ))}
          </div>
        </SortableContext>

        {mounted ? createPortal(dragOverlayContent, document.body) : null}
      </DndContext>

      {hasOverflow && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900"
          >
            {isExpanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show less</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Show all ({hiddenCount} more)</span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
