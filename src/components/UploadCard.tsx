"use client";

import {
  useRef,
  useState,
  type DragEvent,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { ImagePlus, Loader2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { MAX_IMAGE_FILE_SIZE_MB } from "@/lib/image-validation";

interface UploadCardProps {
  disabled?: boolean;
  isImporting?: boolean;
  importProgressText?: string | null;
  onFilesSelected: (files: FileList | File[]) => void;
  sectionRef?: React.RefObject<HTMLElement | null>;
}

export function UploadCard({
  disabled = false,
  isImporting = false,
  importProgressText = null,
  onFilesSelected,
  sectionRef,
}: UploadCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const isBusy = disabled || isImporting;

  const openFilePicker = () => {
    if (isBusy) return;
    inputRef.current?.click();
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onFilesSelected(e.target.files);
      e.target.value = "";
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isBusy) return;
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isBusy) return;
    e.dataTransfer.dropEffect = "copy";
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (isBusy) return;

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      onFilesSelected(files);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openFilePicker();
    }
  };

  return (
    <section
      ref={sectionRef}
      aria-labelledby="upload-card-heading"
      className="group/card relative flex flex-col overflow-hidden rounded-3xl border border-emerald-200/60 bg-white/80 p-6 sm:p-7 shadow-[0_14px_38px_-14px_rgba(16,185,129,0.2),0_2px_8px_rgba(15,23,42,0.04)] ring-1 ring-white/90 backdrop-blur-md transition-all duration-200 hover:-translate-y-1 hover:border-emerald-300/80 hover:bg-white/95 hover:shadow-[0_22px_50px_-16px_rgba(16,185,129,0.3)]"
    >
      {/* Subtle corner glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-gradient-to-br from-emerald-400/20 via-green-300/20 to-lime-300/15 blur-2xl transition-transform duration-300 group-hover/card:scale-125"
      />

      <div className="relative mb-5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-green-500 text-white shadow-md shadow-emerald-500/25 ring-2 ring-white">
            <Upload className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </div>
          <div>
            <h2
              id="upload-card-heading"
              className="text-[17px] font-semibold tracking-tight text-zinc-900"
            >
              Upload Files
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              Select or drop images, PDFs, or PPTX presentations.
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
          Files
        </span>
      </div>

      <input
        ref={inputRef}
        id="image-file-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,.jpg,.jpeg,.png,.webp,.pdf,.pptx"
        multiple
        disabled={isBusy}
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose images, PDF, or PPTX files to upload"
      />

      <div
        role="button"
        tabIndex={isBusy ? -1 : 0}
        aria-label="Drag and drop images, PDFs, or PPTX files here, paste images with Ctrl+V, or press Enter to choose files"
        onClick={openFilePicker}
        onKeyDown={handleKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "group flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-all",
          isDragging
            ? "border-emerald-500 bg-emerald-50/90 ring-2 ring-emerald-500/20"
            : "border-emerald-200 bg-gradient-to-br from-emerald-50/50 via-white to-lime-50/35 hover:border-emerald-400 hover:from-emerald-50/80 hover:to-teal-50/50",
          isBusy && "cursor-not-allowed opacity-70"
        )}
      >
        <div
          className={cn(
            "mb-2.5 flex h-10 w-10 items-center justify-center rounded-full border border-emerald-200/80 bg-white text-emerald-600 shadow-2xs transition-transform",
            isDragging
              ? "scale-110 border-emerald-600 bg-emerald-600 text-white"
              : "group-hover:scale-105 group-hover:text-teal-600"
          )}
        >
          {isImporting ? (
            <Loader2 className="h-4 w-4 animate-spin text-zinc-900" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
          )}
        </div>
        <p className="text-sm font-medium text-zinc-800">
          {isImporting
            ? importProgressText || "Importing pages…"
            : isDragging
            ? "Drop files to add them"
            : "Drop JPG, PNG, WEBP, PDF, or PPTX here"}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Images up to {MAX_IMAGE_FILE_SIZE_MB} MB · PDF &amp; PPTX imported locally · Ctrl+V
        </p>
      </div>

      <button
        type="button"
        onClick={openFilePicker}
        disabled={isBusy}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm shadow-emerald-500/20 transition-all hover:from-emerald-700 hover:to-green-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isImporting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Importing…</span>
          </>
        ) : (
          <span>Choose Files</span>
        )}
      </button>
    </section>
  );
}
