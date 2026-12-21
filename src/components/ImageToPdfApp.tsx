"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_PDF_EDIT_SETTINGS,
  type CaptionStyle,
  type FacebookFetchErrorResponse,
  type FacebookFetchResponse,
  type ImageRotation,
  type PdfEditSettings,
  type PdfGenerationProgress,
  type PdfGenerationResult,
  type SelectedImage,
  type ToastMessage,
} from "@/types/image";
import { Header } from "./Header";
import { StatsBar, type StatsData } from "./StatsBar";
import { FacebookCard } from "./FacebookCard";
import { UploadCard } from "./UploadCard";
import { ImagePreviewGrid } from "./ImagePreviewGrid";
import type {
  AnnotationsByImageId,
  PageAnnotation,
} from "@/types/annotations";
import { PdfExportCard } from "./PdfExportCard";
import { PdfPreviewModal } from "./PdfPreviewModal";
import { PdfAnnotateModal } from "./PdfAnnotateModal";
import { ToastContainer } from "./Toast";
import {
  RECOMMENDED_MAX_IMAGES,
  probeImageMetadata,
  validateImageFile,
} from "@/lib/image-validation";
import { getDefaultPdfFilename, normalizePdfFilename } from "@/lib/filename";
import { generatePdfFromImages } from "@/lib/pdf-generator";
import { removeImageBackground } from "@/lib/background-removal";
import {
  importDocxAsImages,
  importPdfAsImages,
  importPptxAsImages,
  isDocxFile,
  isPdfFile,
  isPptxFile,
} from "@/lib/document-importer";
import { createId } from "@/lib/utils";

function triggerDownload(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function ImageToPdfApp({ appVersion = "1.0.0" }: { appVersion?: string }) {
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [filename, setFilename] = useState<string>("");
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);
  const [isFetchingFb, setIsFetchingFb] = useState(false);
  const [fbError, setFbError] = useState<Omit<
    FacebookFetchErrorResponse,
    "success"
  > | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<PdfGenerationProgress | null>(
    null
  );
  const [lastResult, setLastResult] = useState<PdfGenerationResult | null>(
    null
  );
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isAnnotateOpen, setIsAnnotateOpen] = useState(false);
  const [annotationsByImageId, setAnnotationsByImageId] =
    useState<AnnotationsByImageId>({});
  const [isBatchRemovingBg, setIsBatchRemovingBg] = useState(false);
  const [batchBgProgressText, setBatchBgProgressText] = useState<string | null>(
    null
  );
  const [isImportingDocs, setIsImportingDocs] = useState(false);
  const [importProgressText, setImportProgressText] = useState<string | null>(
    null
  );
  const [editSettings, setEditSettings] = useState<PdfEditSettings>(
    DEFAULT_PDF_EDIT_SETTINGS
  );
  const [stats, setStats] = useState<StatsData | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const uploadSectionRef = useRef<HTMLElement | null>(null);
  const imagesRef = useRef<SelectedImage[]>([]);
  const lastResultUrlRef = useRef<string | null>(null);
  const countedResultUrlRef = useRef<string | null>(null);
  const blankPageCountRef = useRef(0);
  const lastBlankColorRef = useRef("#f6fdf9");
  const lastBlankOrientationRef = useRef<"portrait" | "landscape">("landscape");
  const pastedCountRef = useRef(0);
  const hasRegisteredVisitorRef = useRef(false);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  // Keep refs synchronized for cleanup on unmount
  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  useEffect(() => {
    lastResultUrlRef.current = lastResult?.url ?? null;
  }, [lastResult]);

  // Initialize default filename client-side to avoid SSR timezone hydration mismatch
  useEffect(() => {
    setFilename(getDefaultPdfFilename());
  }, []);

  // Check whether official Meta Graph API credentials exist on server
  useEffect(() => {
    let active = true;
    fetch("/api/facebook/status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.configured === "boolean") {
          setApiConfigured(data.configured);
        }
      })
      .catch(() => {
        if (active) setApiConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  // Track active visitors, total visitors, and keep stats fresh via lightweight heartbeat
  useEffect(() => {
    let active = true;
    const SESSION_KEY = "img2pdf_session_id";
    const VISITOR_KEY = "img2pdf_visitor_counted";

    let sessionId: string;
    try {
      const existing = window.sessionStorage.getItem(SESSION_KEY);
      if (existing) {
        sessionId = existing;
      } else {
        sessionId = createId("sess");
        window.sessionStorage.setItem(SESSION_KEY, sessionId);
      }
    } catch {
      sessionId = createId("sess");
    }

    let isNewVisitor = false;
    if (!hasRegisteredVisitorRef.current) {
      hasRegisteredVisitorRef.current = true;
      try {
        if (!window.localStorage.getItem(VISITOR_KEY)) {
          window.localStorage.setItem(VISITOR_KEY, "1");
          isNewVisitor = true;
        }
      } catch {
        isNewVisitor = false;
      }
    }

    const sendHeartbeat = async (markNew: boolean) => {
      try {
        const res = await fetch("/api/stats/heartbeat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, isNewVisitor: markNew }),
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as StatsData;
        if (active && typeof data.currentVisitors === "number") {
          setStats(data);
        }
      } catch {
        // Non-fatal stats error
      }
    };

    const handleLeave = () => {
      try {
        const payload = JSON.stringify({ sessionId });
        if (typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon(
            "/api/stats/leave",
            new Blob([payload], { type: "text/plain" })
          );
        }
      } catch {
        // Ignore beacon failures
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void sendHeartbeat(false);
      }
    };

    void sendHeartbeat(isNewVisitor);

    const intervalId = window.setInterval(() => {
      void sendHeartbeat(false);
    }, 20_000);

    window.addEventListener("pagehide", handleLeave);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("pagehide", handleLeave);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // Revoke all object URLs and clear toast timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const img of imagesRef.current) {
        URL.revokeObjectURL(img.objectUrl);
        if (img.bgRemovedObjectUrl) {
          URL.revokeObjectURL(img.bgRemovedObjectUrl);
        }
      }
      if (lastResultUrlRef.current) {
        URL.revokeObjectURL(lastResultUrlRef.current);
      }
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, "id">, durationMs = 4500) => {
      const id = createId("toast");
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  // Clear stale generated PDF download state whenever the image list changes
  const invalidateLastResult = useCallback(() => {
    setIsPreviewOpen(false);
    countedResultUrlRef.current = null;
    setLastResult((prev) => {
      if (prev?.url) {
        URL.revokeObjectURL(prev.url);
      }
      return null;
    });
  }, []);

  const handleFilesSelected = useCallback(
    async (fileInput: FileList | File[]) => {
      const files = Array.from(fileInput);
      if (files.length === 0) return;

      const accepted: SelectedImage[] = [];
      const rejectedReasons: string[] = [];

      const hasDocs = files.some(
        (f) => isPdfFile(f) || isPptxFile(f) || isDocxFile(f)
      );
      if (hasDocs) {
        setIsImportingDocs(true);
        setImportProgressText("Preparing document…");
      }

      try {
        for (const file of files) {
          if (isPdfFile(file)) {
            try {
              const renderedPages = await importPdfAsImages(file, ({ label }) => {
                setImportProgressText(label);
              });
              for (const pageFile of renderedPages) {
                const objectUrl = URL.createObjectURL(pageFile);
                accepted.push({
                  id: createId("pdfpg"),
                  file: pageFile,
                  objectUrl,
                  name: pageFile.name,
                  mimeType: "image/png",
                  size: pageFile.size,
                  source: "upload",
                });
              }
            } catch (err) {
              rejectedReasons.push(
                err instanceof Error
                  ? `Could not import "${file.name}": ${err.message}`
                  : `Could not import PDF "${file.name}".`
              );
            }
            continue;
          }

          if (isPptxFile(file)) {
            try {
              const renderedSlides = await importPptxAsImages(
                file,
                ({ label }) => {
                  setImportProgressText(label);
                }
              );
              for (const slideFile of renderedSlides) {
                const objectUrl = URL.createObjectURL(slideFile);
                accepted.push({
                  id: createId("slide"),
                  file: slideFile,
                  objectUrl,
                  name: slideFile.name,
                  mimeType: "image/png",
                  size: slideFile.size,
                  source: "upload",
                });
              }
            } catch (err) {
              rejectedReasons.push(
                err instanceof Error
                  ? `Could not import "${file.name}": ${err.message}`
                  : `Could not import PPTX "${file.name}".`
              );
            }
            continue;
          }

          if (isDocxFile(file)) {
            try {
              const renderedPages = await importDocxAsImages(
                file,
                ({ label }) => {
                  setImportProgressText(label);
                }
              );
              for (const pageFile of renderedPages) {
                const objectUrl = URL.createObjectURL(pageFile);
                accepted.push({
                  id: createId("docxpg"),
                  file: pageFile,
                  objectUrl,
                  name: pageFile.name,
                  mimeType: "image/png",
                  size: pageFile.size,
                  source: "upload",
                });
              }
            } catch (err) {
              rejectedReasons.push(
                err instanceof Error
                  ? `Could not import "${file.name}": ${err.message}`
                  : `Could not import DOCX "${file.name}".`
              );
            }
            continue;
          }

          const validation = validateImageFile(file);
          if (!validation.valid || !validation.mimeType) {
            rejectedReasons.push(
              validation.reason || `"${file.name}" is invalid.`
            );
            continue;
          }

          const objectUrl = URL.createObjectURL(file);
          accepted.push({
            id: createId("img"),
            file,
            objectUrl,
            name: file.name,
            mimeType: validation.mimeType,
            size: file.size,
            source: "upload",
          });
        }
      } finally {
        if (hasDocs) {
          setIsImportingDocs(false);
          setImportProgressText(null);
        }
      }

      if (accepted.length > 0) {
        invalidateLastResult();
        setImages((prev) => {
          const next = [...prev, ...accepted];
          if (
            prev.length < RECOMMENDED_MAX_IMAGES &&
            next.length >= RECOMMENDED_MAX_IMAGES
          ) {
            pushToast({
              type: "info",
              title: "Large page collection",
              description: `${next.length} pages selected. PDF generation may take a moment depending on device memory.`,
            });
          }
          return next;
        });

        pushToast({
          type: "success",
          title:
            accepted.length === 1
              ? "Added 1 page"
              : `Added ${accepted.length} pages`,
        });

        // Probe metadata (dimensions & EXIF orientation) asynchronously in background
        for (const item of accepted) {
          probeImageMetadata(item.file)
            .then((meta) => {
              setImages((prev) =>
                prev.map((current) =>
                  current.id === item.id
                    ? {
                        ...current,
                        width: meta.width,
                        height: meta.height,
                        orientation: meta.orientation,
                      }
                    : current
                )
              );
            })
            .catch(() => {
              // Non-fatal metadata read failure
            });
        }
      }

      if (rejectedReasons.length > 0) {
        pushToast(
          {
            type: "warning",
            title:
              rejectedReasons.length === 1
                ? "1 file skipped"
                : `${rejectedReasons.length} files skipped`,
            description:
              rejectedReasons.length === 1
                ? rejectedReasons[0]
                : `${rejectedReasons[0]} (and ${rejectedReasons.length - 1} more)`,
          },
          6000
        );
      }
    },
    [invalidateLastResult, pushToast]
  );

  // Support pasting copied images directly with Ctrl+V / Cmd+V
  useEffect(() => {
    const extensionForMime = (mimeType: string): string => {
      switch (mimeType.toLowerCase()) {
        case "image/jpeg":
        case "image/jpg":
          return ".jpg";
        case "image/webp":
          return ".webp";
        case "image/png":
        default:
          return ".png";
      }
    };

    const handlePaste = (event: ClipboardEvent) => {
      if (isGenerating) return;
      const clipboardData = event.clipboardData;
      if (!clipboardData) return;

      const pastedFiles: File[] = [];
      const items = clipboardData.items;

      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) pastedFiles.push(file);
          }
        }
      } else if (clipboardData.files && clipboardData.files.length > 0) {
        for (let i = 0; i < clipboardData.files.length; i++) {
          const file = clipboardData.files[i];
          if (file.type.startsWith("image/")) {
            pastedFiles.push(file);
          }
        }
      }

      // Let normal text pastes (e.g. URLs or filenames) behave untouched
      if (pastedFiles.length === 0) return;

      event.preventDefault();

      const namedFiles = pastedFiles.map((file) => {
        const isGenericName =
          !file.name || /^image(\.\w+)?$/i.test(file.name.trim());
        if (!isGenericName) return file;

        pastedCountRef.current += 1;
        const ext = extensionForMime(file.type);
        return new File([file], `Pasted_Image_${pastedCountRef.current}${ext}`, {
          type: file.type || "image/png",
          lastModified: Date.now(),
        });
      });

      void handleFilesSelected(namedFiles);
    };

    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("paste", handlePaste);
    };
  }, [handleFilesSelected, isGenerating]);

  const handleFetchFacebook = useCallback(
    async (rawUrl: string) => {
      if (isFetchingFb) return;
      setFbError(null);

      const trimmed = rawUrl.trim();
      if (!trimmed) {
        setFbError({
          code: "INVALID_URL",
          error: "Please paste a public Facebook post URL.",
          suggestion:
            "Example: https://www.facebook.com/page/posts/1234567890",
        });
        return;
      }

      setIsFetchingFb(true);
      try {
        const response = await fetch("/api/facebook/fetch-images", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
        });

        const data = (await response.json()) as FacebookFetchResponse;

        if (!response.ok || !data.success) {
          const errData = data as FacebookFetchErrorResponse;
          setFbError({
            code: errData.code || "API_ERROR",
            error:
              errData.error ||
              "Could not extract images from that Facebook post.",
            suggestion:
              errData.suggestion ||
              "Please save the images manually and upload them below.",
          });
          return;
        }

        const downloaded: SelectedImage[] = [];
        let failedCount = 0;

        for (const remoteImg of data.images) {
          try {
            const imgRes = await fetch(remoteImg.proxyUrl);
            if (!imgRes.ok) {
              failedCount += 1;
              continue;
            }
            const blob = await imgRes.blob();
            const contentType = blob.type || "image/jpeg";
            const file = new File([blob], remoteImg.filename, {
              type: contentType,
            });
            const validation = validateImageFile(file);
            if (!validation.valid || !validation.mimeType) {
              failedCount += 1;
              continue;
            }

            const objectUrl = URL.createObjectURL(file);
            downloaded.push({
              id: createId("fb"),
              file,
              objectUrl,
              name: remoteImg.filename,
              mimeType: validation.mimeType,
              size: file.size,
              width: remoteImg.width,
              height: remoteImg.height,
              source: "facebook",
              originUrl: remoteImg.proxyUrl,
            });
          } catch {
            failedCount += 1;
          }
        }

        if (downloaded.length === 0) {
          setFbError({
            code: "NO_IMAGES",
            error:
              "Facebook returned image links, but none could be downloaded safely.",
            suggestion:
              "Save the images to your device and use Upload Images instead.",
          });
          return;
        }

        invalidateLastResult();
        setImages((prev) => [...prev, ...downloaded]);
        pushToast({
          type: failedCount > 0 ? "warning" : "success",
          title: `Extracted ${downloaded.length} ${
            downloaded.length === 1 ? "image" : "images"
          } from Facebook`,
          description:
            failedCount > 0
              ? `${failedCount} image(s) could not be loaded.`
              : undefined,
        });
      } catch {
        setFbError({
          code: "API_ERROR",
          error: "Network error while contacting the server.",
          suggestion:
            "Check your connection and try again, or upload images manually below.",
        });
      } finally {
        setIsFetchingFb(false);
      }
    },
    [invalidateLastResult, isFetchingFb, pushToast]
  );

  const handleRemoveImage = useCallback(
    (id: string) => {
      invalidateLastResult();
      setImages((prev) => {
        const target = prev.find((img) => img.id === id);
        if (target) {
          URL.revokeObjectURL(target.objectUrl);
          if (target.bgRemovedObjectUrl) {
            URL.revokeObjectURL(target.bgRemovedObjectUrl);
          }
        }
        return prev.filter((img) => img.id !== id);
      });
      setAnnotationsByImageId((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    },
    [invalidateLastResult]
  );

  const handleReorderImages = useCallback(
    (nextImages: SelectedImage[]) => {
      invalidateLastResult();
      setImages(nextImages);
    },
    [invalidateLastResult]
  );

  const handleRotateImage = useCallback(
    (id: string) => {
      invalidateLastResult();
      setImages((prev) =>
        prev.map((img) => {
          if (img.id !== id) return img;
          const nextRotation = (((img.rotation ?? 0) + 90) % 360) as ImageRotation;
          return { ...img, rotation: nextRotation };
        })
      );
    },
    [invalidateLastResult]
  );

  const handleRotateAll = useCallback(() => {
    invalidateLastResult();
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        rotation: (((img.rotation ?? 0) + 90) % 360) as ImageRotation,
      }))
    );
  }, [invalidateLastResult]);

  const handleEditSettingsChange = useCallback(
    (patch: Partial<PdfEditSettings>) => {
      invalidateLastResult();
      setEditSettings((prev) => ({ ...prev, ...patch }));
    },
    [invalidateLastResult]
  );

  const handleImageScaleChange = useCallback(
    (id: string, scale: number) => {
      invalidateLastResult();
      const clamped = Math.min(100, Math.max(25, Math.round(scale)));
      setImages((prev) =>
        prev.map((img) => (img.id === id ? { ...img, scale: clamped } : img))
      );
    },
    [invalidateLastResult]
  );

  const handleCaptionChange = useCallback(
    (id: string, caption: string) => {
      invalidateLastResult();
      setImages((prev) =>
        prev.map((img) => (img.id === id ? { ...img, caption } : img))
      );
    },
    [invalidateLastResult]
  );

  const handleCaptionStyleChange = useCallback(
    (patch: Partial<CaptionStyle>) => {
      invalidateLastResult();
      setEditSettings((prev) => ({
        ...prev,
        captionStyle: {
          ...prev.captionStyle,
          ...patch,
        },
      }));
    },
    [invalidateLastResult]
  );

  const handleResetEdits = useCallback(() => {
    invalidateLastResult();
    setEditSettings(DEFAULT_PDF_EDIT_SETTINGS);
    setImages((prev) =>
      prev.map((img) => ({ ...img, rotation: 0, scale: undefined }))
    );
  }, [invalidateLastResult]);

  const handleToggleBgRemoved = useCallback(
    async (id: string) => {
      const target = imagesRef.current.find((img) => img.id === id);
      if (!target || target.itemType === "blank" || target.isRemovingBg) return;

      // Instant toggle when cutout is already cached
      if (target.bgRemovedFile && target.bgRemovedObjectUrl) {
        invalidateLastResult();
        setImages((prev) =>
          prev.map((img) =>
            img.id === id ? { ...img, useBgRemoved: !img.useBgRemoved } : img
          )
        );
        return;
      }

      // First run: execute AI background removal in browser
      setImages((prev) =>
        prev.map((img) =>
          img.id === id
            ? { ...img, isRemovingBg: true, bgRemovalProgress: "Starting…" }
            : img
        )
      );

      try {
        const bgRemovedFile = await removeImageBackground(
          target.file,
          ({ label, percent }) => {
            setImages((prev) =>
              prev.map((img) =>
                img.id === id
                  ? { ...img, bgRemovalProgress: `${label} ${percent}%` }
                  : img
              )
            );
          }
        );

        // Guard in case image was removed while processing
        const stillExists = imagesRef.current.some((img) => img.id === id);
        if (!stillExists) return;

        const bgRemovedObjectUrl = URL.createObjectURL(bgRemovedFile);
        invalidateLastResult();
        setImages((prev) =>
          prev.map((img) => {
            if (img.id !== id) return img;
            if (img.bgRemovedObjectUrl) {
              URL.revokeObjectURL(img.bgRemovedObjectUrl);
            }
            return {
              ...img,
              bgRemovedFile,
              bgRemovedObjectUrl,
              useBgRemoved: true,
              isRemovingBg: false,
              bgRemovalProgress: undefined,
            };
          })
        );
      } catch (error) {
        setImages((prev) =>
          prev.map((img) =>
            img.id === id
              ? { ...img, isRemovingBg: false, bgRemovalProgress: undefined }
              : img
          )
        );
        pushToast(
          {
            type: "error",
            title: "Background removal failed",
            description:
              error instanceof Error
                ? error.message
                : `Could not remove background for "${target.name}".`,
          },
          6000
        );
      }
    },
    [invalidateLastResult, pushToast]
  );

  const handleAddBlankPage = useCallback(
    (
      afterIndex?: number,
      bgColor?: string,
      orientation?: "portrait" | "landscape"
    ): string => {
      const isStartingBlankOnly = imagesRef.current.length === 0;
      const chosenColor = bgColor || lastBlankColorRef.current || "#f6fdf9";
      const chosenOrientation: "portrait" | "landscape" = isStartingBlankOnly
        ? "landscape"
        : orientation || lastBlankOrientationRef.current || "landscape";

      lastBlankColorRef.current = chosenColor;
      lastBlankOrientationRef.current = chosenOrientation;

      // Starting with a blank page only defaults the deck ratio to 16:9 (landscape)
      if (isStartingBlankOnly) {
        setEditSettings((prev) => ({
          ...prev,
          pageSize: "ratio",
          orientation: "landscape",
          customRatio: { width: 16, height: 9 },
        }));
      }

      blankPageCountRef.current += 1;
      const id = createId("blank");
      const name = `Blank Page ${blankPageCountRef.current}`;
      const newPage: SelectedImage = {
        id,
        file: new File([], `${name}.png`, { type: "image/png" }),
        objectUrl: "",
        name,
        mimeType: "image/png",
        size: 0,
        itemType: "blank",
        pageBgColor: chosenColor,
        pageOrientation: chosenOrientation,
        source: "blank",
      };

      invalidateLastResult();
      setImages((prev) => {
        if (
          typeof afterIndex === "number" &&
          afterIndex >= 0 &&
          afterIndex < prev.length
        ) {
          const next = [...prev];
          next.splice(afterIndex + 1, 0, newPage);
          return next;
        }
        return [...prev, newPage];
      });
      pushToast({
        type: "success",
        title: `Added ${name}`,
      });
      return id;
    },
    [invalidateLastResult, pushToast]
  );

  const handlePageBgColorChange = useCallback(
    (id: string, color: string) => {
      lastBlankColorRef.current = color;
      invalidateLastResult();
      setImages((prev) =>
        prev.map((img) =>
          img.id === id ? { ...img, pageBgColor: color } : img
        )
      );
    },
    [invalidateLastResult]
  );

  const handlePageOrientationChange = useCallback(
    (id: string, orientation: "portrait" | "landscape") => {
      lastBlankOrientationRef.current = orientation;
      invalidateLastResult();
      setImages((prev) =>
        prev.map((img) =>
          img.id === id ? { ...img, pageOrientation: orientation } : img
        )
      );
    },
    [invalidateLastResult]
  );

  const handleToggleBgRemovedAll = useCallback(async () => {
    const snapshot = imagesRef.current.filter((img) => img.itemType !== "blank");
    if (snapshot.length === 0 || isBatchRemovingBg) return;

    const allCurrentlyRemoved = snapshot.every((img) =>
      Boolean(img.useBgRemoved && img.bgRemovedObjectUrl)
    );

    // If all are already BG-removed, restore originals instantaneously (keeps cache!)
    if (allCurrentlyRemoved) {
      invalidateLastResult();
      setImages((prev) => prev.map((img) => ({ ...img, useBgRemoved: false })));
      pushToast({
        type: "info",
        title: "Restored original backgrounds",
      });
      return;
    }

    // First immediately enable any already-cached cutouts
    const needProcessing = snapshot.filter(
      (img) => !img.bgRemovedFile || !img.bgRemovedObjectUrl
    );

    if (needProcessing.length === 0) {
      invalidateLastResult();
      setImages((prev) => prev.map((img) => ({ ...img, useBgRemoved: true })));
      pushToast({
        type: "success",
        title: "Removed backgrounds for all photos",
      });
      return;
    }

    setIsBatchRemovingBg(true);
    let succeeded = 0;
    let failed = 0;

    try {
      for (let i = 0; i < needProcessing.length; i++) {
        const target = needProcessing[i];
        if (!imagesRef.current.some((img) => img.id === target.id)) continue;

        setBatchBgProgressText(
          `Removing BG ${i + 1}/${needProcessing.length}…`
        );
        setImages((prev) =>
          prev.map((img) =>
            img.id === target.id
              ? { ...img, isRemovingBg: true, bgRemovalProgress: "Starting…" }
              : img
          )
        );

        try {
          const bgRemovedFile = await removeImageBackground(
            target.file,
            ({ label, percent }) => {
              setImages((prev) =>
                prev.map((img) =>
                  img.id === target.id
                    ? { ...img, bgRemovalProgress: `${label} ${percent}%` }
                    : img
                )
              );
            }
          );

          if (!imagesRef.current.some((img) => img.id === target.id)) continue;
          const bgRemovedObjectUrl = URL.createObjectURL(bgRemovedFile);
          invalidateLastResult();
          setImages((prev) =>
            prev.map((img) => {
              if (img.id !== target.id) return img;
              if (img.bgRemovedObjectUrl) {
                URL.revokeObjectURL(img.bgRemovedObjectUrl);
              }
              return {
                ...img,
                bgRemovedFile,
                bgRemovedObjectUrl,
                useBgRemoved: true,
                isRemovingBg: false,
                bgRemovalProgress: undefined,
              };
            })
          );
          succeeded += 1;
        } catch {
          failed += 1;
          setImages((prev) =>
            prev.map((img) =>
              img.id === target.id
                ? { ...img, isRemovingBg: false, bgRemovalProgress: undefined }
                : img
            )
          );
        }
      }

      // Also turn on any images that already had cached cutouts
      setImages((prev) =>
        prev.map((img) =>
          img.bgRemovedFile && img.bgRemovedObjectUrl
            ? { ...img, useBgRemoved: true }
            : img
        )
      );

      if (failed > 0) {
        pushToast(
          {
            type: "warning",
            title: `Removed BG on ${succeeded} photo(s)`,
            description: `${failed} photo(s) failed to process.`,
          },
          6000
        );
      } else {
        pushToast({
          type: "success",
          title: `Removed backgrounds for all ${needProcessing.length} photo(s)`,
        });
      }
    } finally {
      setIsBatchRemovingBg(false);
      setBatchBgProgressText(null);
    }
  }, [invalidateLastResult, isBatchRemovingBg, pushToast]);

  const handleClearAll = useCallback(() => {
    invalidateLastResult();
    setAnnotationsByImageId({});
    setImages((prev) => {
      for (const img of prev) {
        if (img.objectUrl) URL.revokeObjectURL(img.objectUrl);
        if (img.bgRemovedObjectUrl) {
          URL.revokeObjectURL(img.bgRemovedObjectUrl);
        }
      }
      return [];
    });
    pushToast({
      type: "info",
      title: "Cleared all selected images",
    });
  }, [invalidateLastResult, pushToast]);

  const handleFocusUpload = useCallback(() => {
    uploadSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    const inputEl = document.getElementById("image-file-input");
    if (inputEl instanceof HTMLInputElement) {
      setTimeout(() => inputEl.focus(), 300);
    }
  }, []);

  const recordPdfGeneratedOnce = useCallback((resultUrl: string) => {
    if (countedResultUrlRef.current === resultUrl) return;
    countedResultUrlRef.current = resultUrl;
    fetch("/api/stats/pdf", { method: "POST", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.totalPdfsGenerated === "number") {
          setStats(data as StatsData);
        }
      })
      .catch(() => {
        // Non-fatal stats update failure
      });
  }, []);

  const handleChangeAnnotations = useCallback(
    (imageId: string, next: PageAnnotation[]) => {
      invalidateLastResult();
      setAnnotationsByImageId((prev) => ({
        ...prev,
        [imageId]: next,
      }));
    },
    [invalidateLastResult]
  );

  const totalAnnotationCount = Object.values(annotationsByImageId).reduce(
    (sum, list) => sum + list.length,
    0
  );

  const buildCurrentPdf = useCallback(async (): Promise<PdfGenerationResult | null> => {
    if (images.length === 0 || isGenerating) return null;

    const targetFilename = normalizePdfFilename(filename);
    setIsGenerating(true);
    setPdfProgress({
      current: 0,
      total: images.length,
      percent: 2,
      currentFileName: images[0].name,
      stage: "preparing",
    });

    try {
      invalidateLastResult();

      const result = await generatePdfFromImages({
        images,
        filename: targetFilename,
        settings: editSettings,
        annotationsByImageId,
        onProgress: setPdfProgress,
      });

      setLastResult(result);

      if (result.skippedFiles.length > 0) {
        pushToast(
          {
            type: "warning",
            title: "PDF generated with warnings",
            description: `Created ${result.filename} (${result.pageCount} pages). Skipped ${result.skippedFiles.length} unreadable image(s).`,
          },
          6000
        );
      }

      return result;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "An unexpected error occurred while creating your PDF.";
      pushToast(
        {
          type: "error",
          title: "PDF generation failed",
          description: message,
        },
        6000
      );
      return null;
    } finally {
      setIsGenerating(false);
      setPdfProgress(null);
    }
  }, [
    annotationsByImageId,
    editSettings,
    filename,
    images,
    invalidateLastResult,
    isGenerating,
    pushToast,
  ]);

  const handlePreviewPdf = useCallback(async () => {
    if (images.length === 0 || isGenerating) return;
    if (lastResult) {
      setIsPreviewOpen(true);
      return;
    }
    const result = await buildCurrentPdf();
    if (result) {
      setIsPreviewOpen(true);
    }
  }, [buildCurrentPdf, images.length, isGenerating, lastResult]);

  const handleGeneratePdf = useCallback(async () => {
    if (images.length === 0 || isGenerating) return;

    const targetFilename = normalizePdfFilename(filename);
    if (lastResult) {
      triggerDownload(lastResult.url, targetFilename);
      recordPdfGeneratedOnce(lastResult.url);
      pushToast({
        type: "success",
        title: "PDF downloaded",
        description: `${targetFilename} (${lastResult.pageCount} ${
          lastResult.pageCount === 1 ? "page" : "pages"
        })`,
      });
      return;
    }

    const result = await buildCurrentPdf();
    if (result) {
      triggerDownload(result.url, result.filename);
      recordPdfGeneratedOnce(result.url);
      if (result.skippedFiles.length === 0) {
        pushToast({
          type: "success",
          title: "PDF generated successfully",
          description: `${result.filename} (${result.pageCount} ${
            result.pageCount === 1 ? "page" : "pages"
          })`,
        });
      }
    }
  }, [
    buildCurrentPdf,
    filename,
    images.length,
    isGenerating,
    lastResult,
    pushToast,
    recordPdfGeneratedOnce,
  ]);

  const handleDownloadLast = useCallback(() => {
    if (!lastResult) return;
    const latestName = normalizePdfFilename(filename);
    triggerDownload(lastResult.url, latestName);
    recordPdfGeneratedOnce(lastResult.url);
  }, [filename, lastResult, recordPdfGeneratedOnce]);

  return (
    <div className="flex min-h-screen flex-col">
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <Header />
        <StatsBar stats={stats} />

        {/* Primary two-column input area */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
          <FacebookCard
            apiConfigured={apiConfigured}
            isFetching={isFetchingFb}
            error={fbError}
            onFetch={handleFetchFacebook}
            onClearError={() => setFbError(null)}
            onFocusUpload={handleFocusUpload}
          />
          <UploadCard
            disabled={isGenerating}
            isImporting={isImportingDocs}
            importProgressText={importProgressText}
            onFilesSelected={handleFilesSelected}
            sectionRef={uploadSectionRef}
          />
        </div>

        {/* Selected Images preview & drag-and-drop reordering */}
        {images.length === 0 && (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => handleAddBlankPage()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200/90 bg-white/90 px-4 py-2 text-xs font-medium text-zinc-700 shadow-2xs backdrop-blur-xs transition-all hover:border-emerald-300/80 hover:bg-emerald-50/40 hover:text-emerald-900"
            >
              <span>+ Start with a blank page</span>
            </button>
          </div>
        )}

        <ImagePreviewGrid
          images={images}
          disabled={isGenerating}
          grayscale={editSettings.grayscale}
          globalImageScale={editSettings.imageScale}
          captionStyle={editSettings.captionStyle}
          isBatchRemovingBg={isBatchRemovingBg}
          batchBgProgressText={batchBgProgressText}
          onReorder={handleReorderImages}
          onRemove={handleRemoveImage}
          onRotate={handleRotateImage}
          onScaleChange={handleImageScaleChange}
          onCaptionChange={handleCaptionChange}
          onPageBgColorChange={handlePageBgColorChange}
          onPageOrientationChange={handlePageOrientationChange}
          onAddBlankPage={() => handleAddBlankPage()}
          onToggleBgRemoved={handleToggleBgRemoved}
          onToggleBgRemovedAll={handleToggleBgRemovedAll}
          onClearAll={handleClearAll}
        />

        {/* Filename customization & PDF export */}
        <PdfExportCard
          imageCount={images.length}
          filename={filename}
          editSettings={editSettings}
          hasRotatedImages={images.some((img) => (img.rotation ?? 0) !== 0)}
          hasResizedImages={images.some((img) => typeof img.scale === "number")}
          captionCount={images.filter((img) => Boolean(img.caption?.trim())).length}
          annotationCount={totalAnnotationCount}
          isGenerating={isGenerating}
          progress={pdfProgress}
          lastResult={lastResult}
          onFilenameChange={setFilename}
          onEditSettingsChange={handleEditSettingsChange}
          onCaptionStyleChange={handleCaptionStyleChange}
          onRotateAll={handleRotateAll}
          onResetEdits={handleResetEdits}
          onAnnotate={() => setIsAnnotateOpen(true)}
          onPreview={handlePreviewPdf}
          onGenerate={handleGeneratePdf}
          onDownloadLast={handleDownloadLast}
        />
      </main>

      <footer className="mt-auto px-4 py-6 text-center text-xs text-zinc-500">
        <p className="text-[11px] text-zinc-400">
          Files are processed locally in your browser — uploads never leave your device.
        </p>
        <p className="mt-1.5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
          <span className="font-medium text-zinc-700">DocYon</span>
          <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-600">
            v{appVersion}
          </span>
          <span aria-hidden="true" className="text-zinc-300">
            &middot;
          </span>
          <span>
            &copy; 2026; Created and All Rights Are Reserved By{" "}
            <a
              href="https://sites.google.com/view/leyonsarker"
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-emerald-700 underline decoration-emerald-300/80 underline-offset-2 transition-colors hover:text-teal-700 hover:decoration-teal-400"
            >
              Leyon Sarker
            </a>
          </span>
        </p>
      </footer>

      <PdfAnnotateModal
        open={isAnnotateOpen}
        images={images}
        editSettings={editSettings}
        annotationsByImageId={annotationsByImageId}
        onChangeAnnotations={handleChangeAnnotations}
        onAddBlankPage={handleAddBlankPage}
        onDeletePage={handleRemoveImage}
        onPageBgColorChange={handlePageBgColorChange}
        onPageOrientationChange={handlePageOrientationChange}
        onEditSettingsChange={handleEditSettingsChange}
        onClose={() => setIsAnnotateOpen(false)}
      />

      <PdfPreviewModal
        open={isPreviewOpen}
        result={lastResult}
        filename={filename}
        onClose={() => setIsPreviewOpen(false)}
        onDownload={handleDownloadLast}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
