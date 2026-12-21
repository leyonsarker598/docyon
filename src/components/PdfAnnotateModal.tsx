"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Bold,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Circle,
  Eraser,
  FilePlus2,
  GripHorizontal,
  Hand,
  Highlighter,
  Italic,
  Maximize2,
  Minimize2,
  Minus,
  MoveUpRight,
  PenTool,
  Radio,
  Redo2,
  RotateCcw,
  Shapes,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  BLANK_PAGE_COLORS,
  CAPTION_FONT_OPTIONS,
  PAGE_RATIO_PRESETS,
  type PdfEditSettings,
  type SelectedImage,
} from "@/types/image";
import {
  calculatePageFit,
  resolveFixedPageDimensions,
} from "@/lib/pdf-generator";
import {
  PRESET_ANNOTATION_COLORS,
  SYMBOL_OPTIONS,
  type AnnotationTool,
  type AnnotationsByImageId,
  type EraserMode,
  type NormalizedPoint,
  type PageAnnotation,
  type PenStyle,
  type SymbolKind,
} from "@/types/annotations";
import {
  hitTestAnnotation,
  renderAnnotationsToCanvas,
} from "@/lib/annotation-renderer";
import { cn, createId } from "@/lib/utils";

interface PdfAnnotateModalProps {
  open: boolean;
  images: SelectedImage[];
  editSettings: PdfEditSettings;
  annotationsByImageId: AnnotationsByImageId;
  onChangeAnnotations: (imageId: string, next: PageAnnotation[]) => void;
  onAddBlankPage: (afterIndex?: number, bgColor?: string) => string;
  onPageBgColorChange: (id: string, color: string) => void;
  onPageOrientationChange: (id: string, orientation: "portrait" | "landscape") => void;
  onEditSettingsChange: (patch: Partial<PdfEditSettings>) => void;
  onClose: () => void;
}

const PEN_STYLES: Array<{ value: PenStyle; label: string }> = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
  { value: "marker", label: "Marker" },
];

export function PdfAnnotateModal({
  open,
  images,
  editSettings,
  annotationsByImageId,
  onChangeAnnotations,
  onAddBlankPage,
  onPageBgColorChange,
  onPageOrientationChange,
  onEditSettingsChange,
  onClose,
}: PdfAnnotateModalProps) {
  const [mounted, setMounted] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageJumpValue, setPageJumpValue] = useState("1");

  useEffect(() => {
    setPageJumpValue(String(pageIndex + 1));
  }, [pageIndex]);

  const commitPageJump = (raw: string) => {
    const parsed = parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed) || images.length === 0) {
      setPageJumpValue(String(pageIndex + 1));
      return;
    }
    const clamped = Math.min(images.length, Math.max(1, parsed));
    setPendingText(null);
    setPageIndex(clamped - 1);
    setPageJumpValue(String(clamped));
  };

  // Active tool & style state
  const [tool, setTool] = useState<AnnotationTool>("pen");
  const [color, setColor] = useState<string>("#dc2626");
  const [penSize, setPenSize] = useState<number>(3);
  const [textSize, setTextSize] = useState<number>(18);
  const [symbolSize, setSymbolSize] = useState<number>(28);
  const [penStyle, setPenStyle] = useState<PenStyle>("solid");
  const [shapeFilled, setShapeFilled] = useState<boolean>(false);
  const [textBold, setTextBold] = useState<boolean>(true);
  const [textItalic, setTextItalic] = useState<boolean>(false);
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolKind>("check");
  const [eraserMode, setEraserMode] = useState<EraserMode>("magnetic");
  const [eraserSize, setEraserSize] = useState<number>(18);
  const eraserCursorElRef = useRef<HTMLDivElement | null>(null);
  const draftBrushRef = useRef<{
    id: string;
    points: NormalizedPoint[];
    size: number;
  } | null>(null);

  // Live drawing state
  const [draftAnnotation, setDraftAnnotation] = useState<PageAnnotation | null>(
    null
  );
  const [pendingText, setPendingText] = useState<{
    position: NormalizedPoint;
    value: string;
  } | null>(null);
  const [redoStacks, setRedoStacks] = useState<Record<string, PageAnnotation[]>>(
    {}
  );

  // Natural image dimensions cache (for images without probed width/height yet)
  const [measuredDims, setMeasuredDims] = useState<
    Record<string, { w: number; h: number }>
  >({});

  // Zoom & pan state
  const [zoom, setZoom] = useState<number>(1);
  const [isSpacePressed, setIsSpacePressed] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const pendingScrollAnchorRef = useRef<{
    ratioX: number;
    ratioY: number;
    clientOffsetX: number;
    clientOffsetY: number;
  } | null>(null);

  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 4;

  // Full-screen mode & draggable floating toolbar state
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isBarCollapsed, setIsBarCollapsed] = useState<boolean>(false);
  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number }>({
    x: 24,
    y: 20,
  });
  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const floatingBarRef = useRef<HTMLDivElement | null>(null);
  const barDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasHighlightedOnceRef = useRef(false);
  const hasLaseredOnceRef = useRef(false);

  // Ephemeral laser pointer trail & glowing dot (never saved to PDF!)
  const laserCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const laserStrokesRef = useRef<
    Array<{
      color: string;
      size: number;
      points: Array<{ x: number; y: number; t: number }>;
    }>
  >([]);
  const activeLaserStrokeRef = useRef<{
    color: string;
    size: number;
    points: Array<{ x: number; y: number; t: number }>;
  } | null>(null);
  const laserCursorRef = useRef<NormalizedPoint | null>(null);
  const laserRafRef = useRef<number | null>(null);
  const laserColorRef = useRef<string>("#ff1e1e");
  const laserToolActiveRef = useRef<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({
    w: 720,
    h: 560,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Clamp page index if images change while open
  useEffect(() => {
    if (pageIndex >= images.length && images.length > 0) {
      setPageIndex(images.length - 1);
    }
  }, [images.length, pageIndex]);

  // Body scroll lock, Escape handler, and Spacebar hold-to-pan
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingText) {
          setPendingText(null);
        } else if (isFullscreen) {
          setIsFullscreen(false);
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          }
        } else {
          onClose();
        }
        return;
      }
      if (e.code === "Space" && !pendingText) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.isContentEditable;
        if (!isTyping) {
          e.preventDefault();
          setIsSpacePressed(true);
        }
      }
      // Slide presentation arrow key navigation in Full-Screen Mode
      if (isFullscreen && !pendingText && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.isContentEditable;
        if (!isTyping) {
          e.preventDefault();
          setPageIndex((curr) =>
            e.key === "ArrowRight"
              ? Math.min(images.length - 1, curr + 1)
              : Math.max(0, curr - 1)
          );
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setIsSpacePressed(false);
        panStartRef.current = null;
        setIsPanning(false);
      }
    };

    const handleBlur = () => {
      setIsSpacePressed(false);
      panStartRef.current = null;
      setIsPanning(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [onClose, open, pendingText]);

  // Ctrl/Cmd + mouse wheel zoom (non-passive so browser page zoom is prevented)
  useEffect(() => {
    if (!open) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();

      const pageEl = pageContainerRef.current;
      if (pageEl) {
        const stageRect = stageEl.getBoundingClientRect();
        const pageRect = pageEl.getBoundingClientRect();
        if (pageRect.width > 0 && pageRect.height > 0) {
          pendingScrollAnchorRef.current = {
            ratioX: Math.min(1, Math.max(0, (e.clientX - pageRect.left) / pageRect.width)),
            ratioY: Math.min(1, Math.max(0, (e.clientY - pageRect.top) / pageRect.height)),
            clientOffsetX: e.clientX - stageRect.left,
            clientOffsetY: e.clientY - stageRect.top,
          };
        }
      }

      const delta = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      setZoom((prev) => {
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev * delta));
        return Math.round(next * 100) / 100;
      });
    };

    stageEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stageEl.removeEventListener("wheel", handleWheel);
    };
  }, [open]);

  // Keep zoomed point anchored cleanly under the cursor
  useEffect(() => {
    const anchor = pendingScrollAnchorRef.current;
    const stageEl = stageRef.current;
    const pageEl = pageContainerRef.current;
    if (!anchor || !stageEl || !pageEl) return;
    pendingScrollAnchorRef.current = null;

    const raf = window.requestAnimationFrame(() => {
      const targetX = pageEl.offsetLeft + pageEl.offsetWidth * anchor.ratioX;
      const targetY = pageEl.offsetTop + pageEl.offsetHeight * anchor.ratioY;
      stageEl.scrollLeft = Math.max(0, targetX - anchor.clientOffsetX);
      stageEl.scrollTop = Math.max(0, targetY - anchor.clientOffsetY);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [zoom]);

  // Track available stage size for pixel-accurate page scaling
  useEffect(() => {
    if (!open || !stageRef.current) return;
    const updateSize = () => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setStageSize({
        w: Math.max(240, rect.width - 32),
        h: Math.max(240, rect.height - 32),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, [open]);

  const currentImage = images[pageIndex] ?? null;
  const currentAnnotations = useMemo(() => {
    if (!currentImage) return [];
    return annotationsByImageId[currentImage.id] ?? [];
  }, [annotationsByImageId, currentImage]);

  const currentSrc = currentImage
    ? currentImage.useBgRemoved && currentImage.bgRemovedObjectUrl
      ? currentImage.bgRemovedObjectUrl
      : currentImage.objectUrl
    : "";

  // Measure natural dimensions if missing
  useEffect(() => {
    if (!open || !currentImage || !currentSrc) return;
    const key = `${currentImage.id}:${currentSrc}`;
    if (measuredDims[key]) return;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        setMeasuredDims((prev) => ({
          ...prev,
          [key]: { w: img.naturalWidth, h: img.naturalHeight },
        }));
      }
    };
    img.src = currentSrc;
  }, [currentImage, currentSrc, measuredDims, open]);

  // Sync state with browser Fullscreen API exits (e.g. pressing Esc in OS fullscreen)
  useEffect(() => {
    const handleFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  // Clamp floating toolbar inside viewport on window resize
  useEffect(() => {
    if (!isFullscreen) return;
    const clamp = () => {
      const bar = floatingBarRef.current;
      const bw = bar?.offsetWidth ?? 360;
      const bh = bar?.offsetHeight ?? 64;
      setFloatingPos((prev) => ({
        x: Math.max(8, Math.min(window.innerWidth - bw - 8, prev.x)),
        y: Math.max(8, Math.min(window.innerHeight - bh - 8, prev.y)),
      }));
    };
    window.addEventListener("resize", clamp);
    return () => window.removeEventListener("resize", clamp);
  }, [isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      setIsBarCollapsed(false);
      // Center floating toolbar nicely along the top edge
      const defaultX = Math.max(16, Math.round((window.innerWidth - 780) / 2));
      setFloatingPos({ x: defaultX, y: 16 });
      try {
        if (modalRootRef.current?.requestFullscreen && !document.fullscreenElement) {
          await modalRootRef.current.requestFullscreen();
        }
      } catch {
        // Fallback to CSS full-viewport fullscreen cleanly
      }
    } else {
      setIsFullscreen(false);
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore exit failures
      }
    }
  }, [isFullscreen]);

  const handleBarDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    barDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: floatingPos.x,
      origY: floatingPos.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleBarDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = barDragRef.current;
    if (!drag) return;
    const bar = floatingBarRef.current;
    const bw = bar?.offsetWidth ?? 360;
    const bh = bar?.offsetHeight ?? 64;
    const nextX = drag.origX + (e.clientX - drag.startX);
    const nextY = drag.origY + (e.clientY - drag.startY);
    setFloatingPos({
      x: Math.max(8, Math.min(window.innerWidth - bw - 8, nextX)),
      y: Math.max(8, Math.min(window.innerHeight - bh - 8, nextY)),
    });
  };

  const handleBarDragEnd = () => {
    barDragRef.current = null;
  };

  // Compute exact page geometry matching pdf-generator.ts
  const layout = useMemo(() => {
    if (!currentImage) return null;

    if (currentImage.itemType === "blank") {
      const blankOrient = currentImage.pageOrientation
        ? currentImage.pageOrientation
        : editSettings.pageSize === "ratio" &&
          editSettings.orientation === "auto"
        ? undefined
        : editSettings.orientation === "landscape"
        ? "landscape"
        : "portrait";
      const { pageWidth, pageHeight } = resolveFixedPageDimensions(
        editSettings,
        blankOrient
      );
      const fitDisplayScale = Math.min(
        stageSize.w / pageWidth,
        stageSize.h / pageHeight
      );
      const displayScale = fitDisplayScale * zoom;

      return {
        fit: {
          pageWidth,
          pageHeight,
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        },
        rot: 0 as const,
        displayScale,
        displayW: Math.max(120, Math.round(pageWidth * displayScale)),
        displayH: Math.max(120, Math.round(pageHeight * displayScale)),
        captionReserve: { top: 0, bottom: 0 },
      };
    }

    const key = `${currentImage.id}:${currentSrc}`;
    const rawW =
      measuredDims[key]?.w ?? currentImage.width ?? 1000;
    const rawH =
      measuredDims[key]?.h ?? currentImage.height ?? 1400;
    const rot = currentImage.rotation ?? 0;
    const swaps = rot === 90 || rot === 270;
    const visualW = swaps ? rawH : rawW;
    const visualH = swaps ? rawW : rawH;
    const itemScale =
      typeof currentImage.scale === "number"
        ? currentImage.scale
        : editSettings.imageScale;

    const hasCaption = Boolean(currentImage.caption?.trim());
    const captionLineH = editSettings.captionStyle.fontSize * 1.3;
    const approxCaptionReserve = hasCaption
      ? captionLineH + 10
      : 0;
    const captionReserve =
      hasCaption && editSettings.captionStyle.position === "top"
        ? { top: approxCaptionReserve, bottom: 0 }
        : hasCaption
        ? { top: 0, bottom: approxCaptionReserve }
        : { top: 0, bottom: 0 };

    const fit = calculatePageFit(
      visualW,
      visualH,
      editSettings,
      captionReserve,
      itemScale
    );

    const fitDisplayScale = Math.min(
      stageSize.w / fit.pageWidth,
      stageSize.h / fit.pageHeight
    );
    const displayScale = fitDisplayScale * zoom;

    return {
      fit,
      rot,
      displayScale,
      displayW: Math.max(120, Math.round(fit.pageWidth * displayScale)),
      displayH: Math.max(120, Math.round(fit.pageHeight * displayScale)),
      captionReserve,
    };
  }, [currentImage, currentSrc, editSettings, measuredDims, stageSize, zoom]);

  // Redraw overlay canvas whenever annotations, draft, or page dimensions change
  useEffect(() => {
    if (!open || !layout || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(layout.displayW * dpr);
    const targetH = Math.round(layout.displayH * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, targetW, targetH);

    const combined = draftAnnotation
      ? [...currentAnnotations, draftAnnotation]
      : currentAnnotations;

    renderAnnotationsToCanvas(
      ctx,
      targetW,
      targetH,
      layout.fit.pageWidth,
      combined
    );
  }, [currentAnnotations, draftAnnotation, layout, open]);

  // Keep laser refs synced for animation loop
  useEffect(() => {
    laserColorRef.current = color;
    laserToolActiveRef.current = tool === "laser";
  }, [color, tool]);

  // Smooth fade-out animation loop for vanishing laser pointer ink (~2s total life)
  const ensureLaserLoop = useCallback(() => {
    if (laserRafRef.current !== null) return;

    const HOLD_MS = 1000;
    const FADE_MS = 900;
    const TOTAL_MS = HOLD_MS + FADE_MS;

    const tick = () => {
      const canvas = laserCanvasRef.current;
      const now = performance.now();

      if (canvas && layout) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const tw = Math.round(layout.displayW * dpr);
        const th = Math.round(layout.displayH * dpr);
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, tw, th);

          // Drop expired points/strokes
          laserStrokesRef.current = laserStrokesRef.current
            .map((stroke) => ({
              ...stroke,
              points: stroke.points.filter((p) => now - p.t < TOTAL_MS),
            }))
            .filter((stroke) => stroke.points.length > 0);

          const allStrokes = activeLaserStrokeRef.current
            ? [...laserStrokesRef.current, activeLaserStrokeRef.current]
            : laserStrokesRef.current;

          const scaleFactor = tw / Math.max(1, layout.fit.pageWidth);

          for (const stroke of allStrokes) {
            const pts = stroke.points;
            if (pts.length === 0) continue;

            for (let i = 1; i < pts.length; i++) {
              const p0 = pts[i - 1];
              const p1 = pts[i];
              const age = now - p1.t;
              const alpha =
                age <= HOLD_MS ? 1 : Math.max(0, 1 - (age - HOLD_MS) / FADE_MS);
              if (alpha <= 0.01) continue;

              const lw = Math.max(2, stroke.size * scaleFactor * 1.1);
              ctx.save();
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              ctx.strokeStyle = stroke.color;
              ctx.shadowColor = stroke.color;
              ctx.shadowBlur = lw * 2.8;
              ctx.globalAlpha = alpha * 0.85;
              ctx.lineWidth = lw;
              ctx.beginPath();
              ctx.moveTo(p0.x * tw, p0.y * th);
              ctx.lineTo(p1.x * tw, p1.y * th);
              ctx.stroke();

              // Crisp bright inner core
              ctx.shadowBlur = 0;
              ctx.strokeStyle = "#ffffff";
              ctx.globalAlpha = alpha * 0.7;
              ctx.lineWidth = Math.max(1, lw * 0.36);
              ctx.beginPath();
              ctx.moveTo(p0.x * tw, p0.y * th);
              ctx.lineTo(p1.x * tw, p1.y * th);
              ctx.stroke();
              ctx.restore();
            }
          }

          // Glowing laser dot under cursor while Laser tool is active
          const cursor = laserCursorRef.current;
          if (laserToolActiveRef.current && cursor) {
            const cx = cursor.x * tw;
            const cy = cursor.y * th;
            const r = Math.max(5, 6.5 * dpr);
            ctx.save();
            ctx.shadowColor = laserColorRef.current;
            ctx.shadowBlur = r * 3.5;
            ctx.fillStyle = laserColorRef.current;
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();

            ctx.shadowBlur = 0;
            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      const hasMoreWork =
        laserStrokesRef.current.length > 0 ||
        Boolean(activeLaserStrokeRef.current) ||
        (laserToolActiveRef.current && Boolean(laserCursorRef.current));

      if (hasMoreWork) {
        laserRafRef.current = window.requestAnimationFrame(tick);
      } else {
        laserRafRef.current = null;
      }
    };

    laserRafRef.current = window.requestAnimationFrame(tick);
  }, [layout]);

  useEffect(() => {
    if (!open) return;
    if (tool === "laser") {
      ensureLaserLoop();
    }
    return () => {
      if (laserRafRef.current !== null) {
        window.cancelAnimationFrame(laserRafRef.current);
        laserRafRef.current = null;
      }
    };
  }, [ensureLaserLoop, open, tool]);

  // Clear laser trails cleanly when switching pages
  useEffect(() => {
    laserStrokesRef.current = [];
    activeLaserStrokeRef.current = null;
  }, [pageIndex]);

  // Focus text box automatically when placing new text
  useEffect(() => {
    if (pendingText) {
      setTimeout(() => textInputRef.current?.focus(), 0);
    }
  }, [pendingText]);

  const selectTool = (nextTool: AnnotationTool) => {
    setPendingText(null);
    setDraftAnnotation(null);
    setTool(nextTool);
    if (nextTool === "highlighter" && !hasHighlightedOnceRef.current) {
      hasHighlightedOnceRef.current = true;
      if (color === "#18181b" || color === "#dc2626") {
        setColor("#facc15");
      }
    }
    if (nextTool === "laser" && !hasLaseredOnceRef.current) {
      hasLaseredOnceRef.current = true;
      setColor("#ff1e1e");
    }
  };

  const commitAnnotation = useCallback(
    (ann: PageAnnotation) => {
      if (!currentImage) return;
      const next = [...currentAnnotations, ann];
      onChangeAnnotations(currentImage.id, next);
      setRedoStacks((prev) => ({ ...prev, [currentImage.id]: [] }));
    },
    [currentAnnotations, currentImage, onChangeAnnotations]
  );

  const eraseAtPoint = useCallback(
    (pt: NormalizedPoint) => {
      if (!currentImage || currentAnnotations.length === 0) return;
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const tolerance = Math.max(0.012, eraserSize / 2 / pageW);
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(currentAnnotations[i], pt, tolerance)) {
          const removed = currentAnnotations[i];
          const next = currentAnnotations.filter((_, idx) => idx !== i);
          onChangeAnnotations(currentImage.id, next);
          setRedoStacks((prev) => ({
            ...prev,
            [currentImage.id]: [...(prev[currentImage.id] ?? []), removed],
          }));
          return;
        }
      }
    },
    [currentAnnotations, currentImage, eraserSize, layout, onChangeAnnotations]
  );

  const getNormalizedPoint = (
    e: ReactPointerEvent<HTMLCanvasElement>
  ): NormalizedPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const shouldPan = tool === "pan" || isSpacePressed || e.button === 1;
    if (!shouldPan) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    e.preventDefault();
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      scrollLeft: stageEl.scrollLeft,
      scrollTop: stageEl.scrollTop,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const pan = panStartRef.current;
    const stageEl = stageRef.current;
    if (!pan || !stageEl) return;

    stageEl.scrollLeft = pan.scrollLeft - (e.clientX - pan.clientX);
    stageEl.scrollTop = pan.scrollTop - (e.clientY - pan.clientY);
  };

  const handleStagePointerUp = () => {
    if (!panStartRef.current) return;
    panStartRef.current = null;
    setIsPanning(false);
  };

  const moveEraserCursorEl = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const el = eraserCursorElRef.current;
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
    el.style.opacity = "1";
  };

  const hideEraserCursorEl = () => {
    const el = eraserCursorElRef.current;
    if (!el) return;
    el.style.opacity = "0";
  };

  const paintBrushEraseSegment = (
    fromPt: NormalizedPoint,
    toPt: NormalizedPoint,
    sizePt: number
  ) => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const scaleFactor = canvas.width / Math.max(1, layout.fit.pageWidth);
    const lineWidth = Math.max(2, sizePt * scaleFactor);

    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
    ctx.fillStyle = "rgba(0,0,0,1)";
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (fromPt.x === toPt.x && fromPt.y === toPt.y) {
      ctx.beginPath();
      ctx.arc(
        toPt.x * canvas.width,
        toPt.y * canvas.height,
        lineWidth / 2,
        0,
        Math.PI * 2
      );
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(fromPt.x * canvas.width, fromPt.y * canvas.height);
      ctx.lineTo(toPt.x * canvas.width, toPt.y * canvas.height);
      ctx.stroke();
    }
    ctx.restore();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!currentImage || !layout) return;
    // Allow Hand tool, Space+drag, or middle-mouse drag to bubble to stage panning
    if (tool === "pan" || isSpacePressed || e.button === 1) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const pt = getNormalizedPoint(e);

    if (tool === "laser") {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      laserCursorRef.current = pt;
      activeLaserStrokeRef.current = {
        color,
        size: Math.max(2, penSize),
        points: [{ x: pt.x, y: pt.y, t: performance.now() }],
      };
      ensureLaserLoop();
      return;
    }

    if (tool === "text") {
      if (pendingText?.value.trim()) {
        commitAnnotation({
          id: createId("txt"),
          kind: "text",
          position: pendingText.position,
          text: pendingText.value,
          color,
          size: textSize,
          bold: textBold,
          italic: textItalic,
        });
      }
      setPendingText({ position: pt, value: "" });
      return;
    }

    if (tool === "symbol") {
      commitAnnotation({
        id: createId("sym"),
        kind: "symbol",
        symbol: selectedSymbol,
        position: pt,
        color,
        size: symbolSize,
      });
      return;
    }

    if (tool === "eraser") {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      moveEraserCursorEl(e);
      if (eraserMode === "brush") {
        draftBrushRef.current = {
          id: createId("ers"),
          points: [pt],
          size: eraserSize,
        };
        paintBrushEraseSegment(pt, pt, eraserSize);
      } else {
        eraseAtPoint(pt);
      }
      return;
    }

    isDrawingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === "pen" || tool === "highlighter") {
      setDraftAnnotation({
        id: createId("str"),
        kind: tool,
        points: [pt],
        color,
        size: penSize,
        penStyle: tool === "highlighter" ? "solid" : penStyle,
      });
    } else {
      setDraftAnnotation({
        id: createId("shp"),
        kind: tool,
        start: pt,
        end: pt,
        color,
        size: penSize,
        penStyle,
        filled: shapeFilled,
      });
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);

    if (tool === "laser") {
      laserCursorRef.current = pt;
      if (isDrawingRef.current && activeLaserStrokeRef.current) {
        const pts = activeLaserStrokeRef.current.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.002) {
          pts.push({ x: pt.x, y: pt.y, t: performance.now() });
        }
      }
      ensureLaserLoop();
      return;
    }

    if (tool === "eraser") {
      moveEraserCursorEl(e);
    }

    if (!isDrawingRef.current) return;

    if (tool === "eraser") {
      if (eraserMode === "brush") {
        const active = draftBrushRef.current;
        if (!active) return;
        const last = active.points[active.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.0015) {
          active.points.push(pt);
          paintBrushEraseSegment(last ?? pt, pt, active.size);
        }
      } else {
        eraseAtPoint(pt);
      }
      return;
    }

    setDraftAnnotation((prev) => {
      if (!prev) return null;
      if (prev.kind === "pen" || prev.kind === "highlighter") {
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) {
          return prev;
        }
        return { ...prev, points: [...prev.points, pt] };
      }
      if (
        prev.kind === "rect" ||
        prev.kind === "ellipse" ||
        prev.kind === "line" ||
        prev.kind === "arrow"
      ) {
        return { ...prev, end: pt };
      }
      return prev;
    });
  };

  const handlePointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (tool === "laser") {
      if (activeLaserStrokeRef.current) {
        laserStrokesRef.current.push(activeLaserStrokeRef.current);
        activeLaserStrokeRef.current = null;
        ensureLaserLoop();
      }
      return;
    }
    if (tool === "eraser" && draftBrushRef.current) {
      const brush = draftBrushRef.current;
      draftBrushRef.current = null;
      commitAnnotation({
        id: brush.id,
        kind: "erase_mask",
        points: brush.points,
        size: brush.size,
      });
      return;
    }
    if (draftAnnotation) {
      commitAnnotation(draftAnnotation);
      setDraftAnnotation(null);
    }
  };

  const commitPendingText = () => {
    if (pendingText?.value.trim()) {
      commitAnnotation({
        id: createId("txt"),
        kind: "text",
        position: pendingText.position,
        text: pendingText.value,
        color,
        size: textSize,
        bold: textBold,
        italic: textItalic,
      });
    }
    setPendingText(null);
  };

  const handleUndo = () => {
    if (!currentImage || currentAnnotations.length === 0) return;
    const last = currentAnnotations[currentAnnotations.length - 1];
    onChangeAnnotations(currentImage.id, currentAnnotations.slice(0, -1));
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), last],
    }));
  };

  const handleRedo = () => {
    if (!currentImage) return;
    const stack = redoStacks[currentImage.id] ?? [];
    if (stack.length === 0) return;
    const nextItem = stack[stack.length - 1];
    onChangeAnnotations(currentImage.id, [...currentAnnotations, nextItem]);
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: stack.slice(0, -1),
    }));
  };

  const handleClearPage = () => {
    if (!currentImage || currentAnnotations.length === 0) return;
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), ...currentAnnotations],
    }));
    onChangeAnnotations(currentImage.id, []);
  };

  const handleClose = () => {
    if (pendingText?.value.trim()) {
      commitPendingText();
    } else {
      setPendingText(null);
    }
    setIsFullscreen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  };

  const handleInsertBlankPage = () => {
    setPendingText(null);
    onAddBlankPage(pageIndex, "#ffffff");
    setPageIndex(pageIndex + 1);
  };

  if (!mounted || !open || !currentImage || !layout) return null;

  const canRedo = (redoStacks[currentImage.id]?.length ?? 0) > 0;
  const isPanMode = tool === "pan" || isSpacePressed;
  const isShapeTool =
    tool === "rect" || tool === "ellipse" || tool === "line" || tool === "arrow";
  const showPenStyles = tool === "pen" || isShapeTool;
  const activeSize =
    tool === "text" ? textSize : tool === "symbol" ? symbolSize : penSize;
  const zoomPercent = Math.round(zoom * 100);
  const adjustZoom = (next: number) => {
    setZoom(Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) * 100) / 100);
  };

  const captionFontCss =
    CAPTION_FONT_OPTIONS.find(
      (f) => f.value === editSettings.captionStyle.fontFamily
    )?.cssFamily ?? CAPTION_FONT_OPTIONS[0].cssFamily;

  const { fit, displayScale, rot } = layout;
  const footerReserve = editSettings.pageNumbers
    ? Math.max(18, editSettings.marginPt < 16 ? 20 : 0)
    : 0;
  const imgBoxLeft = fit.x * displayScale;
  const imgBoxTop = (fit.pageHeight - (fit.y + fit.height)) * displayScale;
  const imgBoxW = fit.width * displayScale;
  const imgBoxH = fit.height * displayScale;
  const swaps = rot === 90 || rot === 270;

  const isBlankPage = currentImage.itemType === "blank";
  const blankBgColor = currentImage.pageBgColor || "#ffffff";

  const toolbarControls = (
    <>
      {/* Tool picker */}
      <div
        className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-200 bg-white p-1"
        role="group"
        aria-label="Drawing tools"
      >
        {(
          [
            { id: "pan", label: "Move", Icon: Hand },
            { id: "laser", label: "Laser", Icon: Radio },
            { id: "pen", label: "Pen", Icon: PenTool },
            { id: "highlighter", label: "Highlight", Icon: Highlighter },
            { id: "text", label: "Text", Icon: Type },
            { id: "rect", label: "Rectangle", Icon: Square },
            { id: "ellipse", label: "Circle", Icon: Circle },
            { id: "line", label: "Line", Icon: Minus },
            { id: "arrow", label: "Arrow", Icon: MoveUpRight },
            { id: "symbol", label: "Symbols", Icon: Shapes },
            { id: "eraser", label: "Eraser", Icon: Eraser },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => selectTool(id)}
            title={label}
            aria-label={label}
            aria-pressed={tool === id}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
              tool === id
                ? "bg-zinc-900 text-white shadow-2xs"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {!isFullscreen && <span className="hidden xl:inline">{label}</span>}
          </button>
        ))}
      </div>

      {/* Color palette + custom picker */}
      {tool !== "eraser" && tool !== "pan" && (
        <div className="flex items-center gap-1.5">
          {PRESET_ANNOTATION_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              title={c.label}
              aria-label={`Color ${c.label}`}
              aria-pressed={color.toLowerCase() === c.value.toLowerCase()}
              onClick={() => setColor(c.value)}
              style={{ backgroundColor: c.value }}
              className={cn(
                "h-5 w-5 rounded-full border border-black/15 transition-transform",
                color.toLowerCase() === c.value.toLowerCase()
                  ? "scale-115 ring-2 ring-zinc-900 ring-offset-1"
                  : "hover:scale-110"
              )}
            />
          ))}
          <label
            title="Custom color"
            className="relative flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-zinc-300 bg-gradient-to-tr from-rose-500 via-amber-400 to-sky-500"
          >
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              aria-label="Pick custom color"
              className="h-8 w-8 cursor-pointer opacity-0"
            />
          </label>
        </div>
      )}

      {/* Size slider */}
      {tool !== "eraser" && tool !== "pan" && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-zinc-500">
            {tool === "text" ? "Font" : tool === "symbol" ? "Size" : "Pen"}
          </span>
          <input
            type="range"
            min={tool === "text" ? 10 : tool === "symbol" ? 12 : 1}
            max={tool === "text" ? 64 : tool === "symbol" ? 72 : 24}
            step={1}
            value={activeSize}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (tool === "text") setTextSize(v);
              else if (tool === "symbol") setSymbolSize(v);
              else setPenSize(v);
            }}
            aria-label="Tool size"
            className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-zinc-300 accent-zinc-900"
          />
          <span className="w-8 text-[11px] font-medium tabular-nums text-zinc-700">
            {activeSize}pt
          </span>
        </div>
      )}

      {/* Eraser mode (Magnetic / Brush) + adjustable size */}
      {tool === "eraser" && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
            role="group"
            aria-label="Eraser mode"
          >
            {(
              [
                { value: "magnetic", label: "Magnetic" },
                { value: "brush", label: "Brush" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={eraserMode === opt.value}
                onClick={() => setEraserMode(opt.value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors",
                  eraserMode === opt.value
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:text-zinc-900"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-500">Size</span>
            <input
              type="range"
              min={4}
              max={64}
              step={2}
              value={eraserSize}
              onChange={(e) => setEraserSize(Number(e.target.value))}
              aria-label="Eraser size"
              className="h-1 w-24 cursor-pointer appearance-none rounded-full bg-zinc-300 accent-zinc-900"
            />
            <span className="w-8 text-[11px] font-medium tabular-nums text-zinc-700">
              {eraserSize}pt
            </span>
          </div>
        </div>
      )}

      {/* Pen / line style selector */}
      {showPenStyles && (
        <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
          {PEN_STYLES.filter((ps) =>
            isShapeTool ? ps.value !== "marker" : true
          ).map((ps) => (
            <button
              key={ps.value}
              type="button"
              onClick={() => setPenStyle(ps.value)}
              className={cn(
                "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                penStyle === ps.value
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-600 hover:text-zinc-900"
              )}
            >
              {ps.label}
            </button>
          ))}
        </div>
      )}

      {/* Shape fill toggle */}
      {(tool === "rect" || tool === "ellipse") && (
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700">
          <input
            type="checkbox"
            checked={shapeFilled}
            onChange={(e) => setShapeFilled(e.target.checked)}
            className="h-3 w-3 accent-zinc-900"
          />
          <span>Fill</span>
        </label>
      )}

      {/* Text formatting */}
      {tool === "text" && (
        <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
          <button
            type="button"
            aria-pressed={textBold}
            onClick={() => setTextBold((b) => !b)}
            title="Bold text"
            className={cn(
              "inline-flex h-6 w-7 items-center justify-center rounded-md",
              textBold
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-100"
            )}
          >
            <Bold className="h-3 w-3" />
          </button>
          <button
            type="button"
            aria-pressed={textItalic}
            onClick={() => setTextItalic((i) => !i)}
            title="Italic text"
            className={cn(
              "inline-flex h-6 w-7 items-center justify-center rounded-md",
              textItalic
                ? "bg-zinc-900 text-white"
                : "text-zinc-600 hover:bg-zinc-100"
            )}
          >
            <Italic className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Symbol picker */}
      {tool === "symbol" && (
        <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
          {SYMBOL_OPTIONS.map((sym) => (
            <button
              key={sym.value}
              type="button"
              title={sym.label}
              aria-label={sym.label}
              aria-pressed={selectedSymbol === sym.value}
              onClick={() => setSelectedSymbol(sym.value)}
              className={cn(
                "inline-flex h-7 w-7 items-center justify-center rounded-md text-sm font-semibold transition-colors",
                selectedSymbol === sym.value
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-700 hover:bg-zinc-100"
              )}
            >
              {sym.glyph}
            </button>
          ))}
        </div>
      )}

      {/* Blank page background color & orientation controls */}
      {isBlankPage && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 py-1">
            <span className="text-[11px] font-medium text-zinc-500">Page BG</span>
            {BLANK_PAGE_COLORS.slice(0, 6).map((c) => (
              <button
                key={c.value}
                type="button"
                title={`Page background: ${c.label}`}
                aria-label={`Set blank page color to ${c.label}`}
                onClick={() => onPageBgColorChange(currentImage.id, c.value)}
                style={{ backgroundColor: c.value }}
                className={cn(
                  "h-4 w-4 rounded-full border border-zinc-300 transition-transform",
                  blankBgColor.toLowerCase() === c.value.toLowerCase()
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
                value={blankBgColor}
                onChange={(e) =>
                  onPageBgColorChange(currentImage.id, e.target.value)
                }
                aria-label="Pick custom blank page color"
                className="h-6 w-6 cursor-pointer opacity-0"
              />
            </label>
          </div>

          <div
            className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
            role="group"
            aria-label="Blank page orientation"
          >
            {(["portrait", "landscape"] as const).map((orient) => {
              const activeOrient = currentImage.pageOrientation
                ? currentImage.pageOrientation
                : editSettings.orientation === "landscape"
                ? "landscape"
                : "portrait";
              return (
                <button
                  key={orient}
                  type="button"
                  aria-pressed={activeOrient === orient}
                  onClick={() =>
                    onPageOrientationChange(currentImage.id, orient)
                  }
                  className={cn(
                    "rounded-md px-2 py-1 text-[11px] font-medium capitalize transition-colors",
                    activeOrient === orient
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:text-zinc-900"
                  )}
                >
                  {orient}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Page Ratio / Size selector (works for all pages, including 16:4 etc.) */}
      <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 py-1">
        <label htmlFor="annotate-page-ratio" className="text-[11px] font-medium text-zinc-500">
          Page
        </label>
        <select
          id="annotate-page-ratio"
          value={
            editSettings.pageSize === "ratio"
              ? PAGE_RATIO_PRESETS.some(
                  (p) =>
                    p.width === editSettings.customRatio.width &&
                    p.height === editSettings.customRatio.height
                )
                ? `ratio:${editSettings.customRatio.width}:${editSettings.customRatio.height}`
                : "ratio:custom"
              : editSettings.pageSize
          }
          onChange={(e) => {
            const val = e.target.value;
            if (val === "a4" || val === "letter" || val === "fit") {
              onEditSettingsChange({ pageSize: val });
            } else if (val.startsWith("ratio:") && val !== "ratio:custom") {
              const [, wStr, hStr] = val.split(":");
              const w = Number(wStr);
              const h = Number(hStr);
              if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
                onEditSettingsChange({
                  pageSize: "ratio",
                  orientation: "auto",
                  customRatio: { width: w, height: h },
                });
              }
            } else {
              onEditSettingsChange({ pageSize: "ratio", orientation: "auto" });
            }
          }}
          className="cursor-pointer rounded bg-zinc-50 px-1.5 py-0.5 text-[11px] font-medium text-zinc-800 focus:outline-none"
        >
          <option value="a4">A4</option>
          <option value="letter">Letter</option>
          <option value="fit">Fit image</option>
          {PAGE_RATIO_PRESETS.map((p) => (
            <option key={p.label} value={`ratio:${p.width}:${p.height}`}>
              {p.label}
            </option>
          ))}
          <option value="ratio:custom">Custom ratio…</option>
        </select>
        {editSettings.pageSize === "ratio" && (
          <div className="flex items-center gap-1 border-l border-zinc-200 pl-1.5">
            <input
              type="number"
              min={0.5}
              max={100}
              step="any"
              value={editSettings.customRatio.width}
              aria-label="Custom page ratio width"
              onChange={(e) => {
                const w = Number(e.target.value);
                if (Number.isFinite(w) && w > 0) {
                  onEditSettingsChange({
                    pageSize: "ratio",
                    customRatio: { ...editSettings.customRatio, width: w },
                  });
                }
              }}
              className="w-10 rounded border border-zinc-200 bg-zinc-50 px-1 py-0.5 text-center text-[11px] tabular-nums text-zinc-900 focus:border-zinc-400 focus:outline-none"
            />
            <span className="text-[10px] font-semibold text-zinc-400">:</span>
            <input
              type="number"
              min={0.5}
              max={100}
              step="any"
              value={editSettings.customRatio.height}
              aria-label="Custom page ratio height"
              onChange={(e) => {
                const h = Number(e.target.value);
                if (Number.isFinite(h) && h > 0) {
                  onEditSettingsChange({
                    pageSize: "ratio",
                    customRatio: { ...editSettings.customRatio, height: h },
                  });
                }
              }}
              className="w-10 rounded border border-zinc-200 bg-zinc-50 px-1 py-0.5 text-center text-[11px] tabular-nums text-zinc-900 focus:border-zinc-400 focus:outline-none"
            />
          </div>
        )}
      </div>
    </>
  );

  return createPortal(
    <div
      ref={modalRootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="annotate-pdf-title"
      className={cn(
        "fixed inset-0 z-50 flex flex-col",
        isFullscreen ? "bg-zinc-900" : "bg-zinc-950/75 backdrop-blur-xs"
      )}
    >
      {/* Top Bar (hidden in full-screen mode) */}
      {!isFullscreen && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 py-2.5 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-white">
              <PenTool className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="annotate-pdf-title"
                className="text-sm font-semibold text-zinc-900"
              >
                Draw &amp; Annotate PDF
              </h2>
              <p className="text-[11px] text-zinc-500 truncate max-w-[200px] sm:max-w-xs">
                {currentImage.name}
              </p>
            </div>
          </div>

          {/* Page navigation + Add Blank Page */}
          <div className="flex items-center gap-2">
            {images.length > 1 && (
              <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 p-0.5">
                <button
                  type="button"
                  disabled={pageIndex === 0}
                  onClick={() => {
                    setPendingText(null);
                    setPageIndex((i) => Math.max(0, i - 1));
                  }}
                  aria-label="Previous page"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <label className="flex items-center gap-1 px-1 text-xs font-medium tabular-nums text-zinc-700">
                  <span className="text-zinc-500">Page</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={pageJumpValue}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) =>
                      setPageJumpValue(e.target.value.replace(/[^\d]/g, ""))
                    }
                    onBlur={() => commitPageJump(pageJumpValue)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitPageJump(pageJumpValue);
                        e.currentTarget.blur();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setPageJumpValue(String(pageIndex + 1));
                        e.currentTarget.blur();
                      }
                    }}
                    aria-label="Jump to page number"
                    title="Type a page number and press Enter"
                    className="w-9 rounded border border-zinc-200 bg-white px-1 py-0.5 text-center text-xs font-semibold tabular-nums text-zinc-900 focus:border-zinc-500 focus:outline-none"
                  />
                  <span className="text-zinc-500">/ {images.length}</span>
                </label>
                <button
                  type="button"
                  disabled={pageIndex >= images.length - 1}
                  onClick={() => {
                    setPendingText(null);
                    setPageIndex((i) => Math.min(images.length - 1, i + 1));
                  }}
                  aria-label="Next page"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleInsertBlankPage}
              title="Insert blank page after current page"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Blank page</span>
            </button>
          </div>

          {/* History, Fullscreen & Done */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentAnnotations.length === 0}
              onClick={handleUndo}
              title="Undo"
              aria-label="Undo last annotation"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Redo"
              aria-label="Redo annotation"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={currentAnnotations.length === 0}
              onClick={handleClearPage}
              title="Clear annotations on this page"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Full screen mode with floating toolbar"
              aria-label="Enter full screen mode"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Present</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-medium text-white hover:bg-zinc-800"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Done</span>
            </button>
          </div>
        </header>
      )}

      {/* Docked toolbar in normal mode */}
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-zinc-200 bg-zinc-50 px-3 py-2">
          {toolbarControls}
        </div>
      )}

      {/* Draggable floating toolbar in Full-Screen Mode */}
      {isFullscreen && (
        <div
          ref={floatingBarRef}
          style={{ left: floatingPos.x, top: floatingPos.y }}
          className="fixed z-40 max-w-[calc(100vw-16px)] rounded-2xl border border-zinc-200/90 bg-white/95 shadow-2xl backdrop-blur-md"
        >
          {/* Drag Handle + Quick Controls Row */}
          <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-2.5 py-1.5">
            <div
              onPointerDown={handleBarDragStart}
              onPointerMove={handleBarDragMove}
              onPointerUp={handleBarDragEnd}
              onPointerCancel={handleBarDragEnd}
              title="Drag to move toolbar"
              className="flex flex-1 cursor-grab items-center gap-2 py-0.5 text-zinc-500 active:cursor-grabbing select-none"
            >
              <GripHorizontal className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="flex items-center gap-1 text-[11px] font-semibold text-zinc-700"
              >
                <span className="text-zinc-500 font-medium">Page</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={pageJumpValue}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) =>
                    setPageJumpValue(e.target.value.replace(/[^\d]/g, ""))
                  }
                  onBlur={() => commitPageJump(pageJumpValue)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitPageJump(pageJumpValue);
                      e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setPageJumpValue(String(pageIndex + 1));
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="Jump to page number"
                  title="Type a page number and press Enter"
                  className="w-8 rounded border border-zinc-200 bg-zinc-50 px-1 py-0.5 text-center text-[11px] font-semibold tabular-nums text-zinc-900 focus:border-zinc-500 focus:bg-white focus:outline-none"
                />
                <span className="text-zinc-500 font-medium">/{images.length}</span>
              </div>
              <span className="hidden sm:inline text-[10px] text-zinc-400">
                Drag bar
              </span>
            </div>

            <div className="flex items-center gap-1">
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={pageIndex === 0}
                    onClick={() => {
                      setPendingText(null);
                      setPageIndex((i) => Math.max(0, i - 1));
                    }}
                    aria-label="Previous page"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pageIndex >= images.length - 1}
                    onClick={() => {
                      setPendingText(null);
                      setPageIndex((i) => Math.min(images.length - 1, i + 1));
                    }}
                    aria-label="Next page"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleInsertBlankPage}
                title="Add blank page"
                aria-label="Add blank page"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={currentAnnotations.length === 0}
                onClick={handleUndo}
                title="Undo"
                aria-label="Undo"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Redo"
                aria-label="Redo"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
              <div className="mx-0.5 flex items-center gap-0.5 rounded-md border border-zinc-200 bg-zinc-50 px-1 py-0.5">
                <button
                  type="button"
                  disabled={zoom <= MIN_ZOOM}
                  onClick={() => adjustZoom(zoom - 0.25)}
                  aria-label="Zoom out"
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-zinc-600 hover:bg-white disabled:opacity-35"
                >
                  <ZoomOut className="h-3 w-3" />
                </button>
                <span className="w-8 text-center text-[10px] font-medium tabular-nums text-zinc-700">
                  {zoomPercent}%
                </span>
                <button
                  type="button"
                  disabled={zoom >= MAX_ZOOM}
                  onClick={() => adjustZoom(zoom + 0.25)}
                  aria-label="Zoom in"
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-zinc-600 hover:bg-white disabled:opacity-35"
                >
                  <ZoomIn className="h-3 w-3" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setIsBarCollapsed((c) => !c)}
                title={isBarCollapsed ? "Expand tools" : "Collapse tools"}
                aria-label={isBarCollapsed ? "Expand toolbar" : "Collapse toolbar"}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100"
              >
                {isBarCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                title="Exit full screen"
                aria-label="Exit full screen mode"
                className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <Minimize2 className="h-3 w-3" />
                <span className="hidden sm:inline">Exit</span>
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-zinc-900 px-2 text-[10px] font-medium text-white hover:bg-zinc-800"
              >
                <Check className="h-3 w-3" />
                <span>Done</span>
              </button>
            </div>
          </div>

          {/* Expandable tools area */}
          {!isBarCollapsed && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 p-2.5">
              {toolbarControls}
            </div>
          )}
        </div>
      )}

      {/* Main interactive PDF page stage (scrollable + Ctrl+wheel zoom + drag-to-pan) */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        className={cn(
          "relative flex flex-1 overflow-auto bg-zinc-200/90",
          isPanning
            ? "cursor-grabbing select-none"
            : isPanMode
            ? "cursor-grab"
            : ""
        )}
      >
        <div className={cn("m-auto", isFullscreen ? "p-3" : "p-6")}>
          <div
            ref={pageContainerRef}
            style={{
              width: layout.displayW,
              height: layout.displayH,
              backgroundColor: isBlankPage ? blankBgColor : "#ffffff",
            }}
            className="relative shrink-0 overflow-hidden rounded-sm shadow-2xl ring-1 ring-black/15"
          >
          {/* Underlying PDF image preview matching pdf-generator.ts (skipped on blank pages) */}
          {!isBlankPage && (
            <div
              style={{
                position: "absolute",
                left: imgBoxLeft,
                top: imgBoxTop,
                width: imgBoxW,
                height: imgBoxH,
                overflow:
                  editSettings.fitMode === "cover" &&
                  editSettings.pageSize !== "fit"
                    ? "hidden"
                    : "visible",
              }}
              className="pointer-events-none flex items-center justify-center"
            >
              <img
                src={currentSrc}
                alt={currentImage.name}
                draggable={false}
                style={{
                  width: swaps ? imgBoxH : imgBoxW,
                  height: swaps ? imgBoxW : imgBoxH,
                  transform: rot ? `rotate(${rot}deg)` : undefined,
                  maxWidth: "none",
                  maxHeight: "none",
                }}
                className={cn(
                  "pointer-events-none select-none object-fill",
                  editSettings.grayscale && "grayscale"
                )}
              />
            </div>
          )}

          {/* Caption preview */}
          {currentImage.caption?.trim() && (
            <div
              style={{
                position: "absolute",
                left: editSettings.marginPt * displayScale,
                right: editSettings.marginPt * displayScale,
                ...(isBlankPage
                  ? editSettings.captionStyle.position === "top"
                    ? { top: editSettings.marginPt * displayScale }
                    : {
                        bottom:
                          (editSettings.marginPt + footerReserve) * displayScale,
                      }
                  : editSettings.captionStyle.position === "top"
                  ? {
                      bottom: (fit.y + fit.height + 8) * displayScale,
                    }
                  : {
                      top: (fit.pageHeight - fit.y + 8) * displayScale,
                    }),
                fontFamily: captionFontCss,
                fontSize: Math.max(
                  6,
                  editSettings.captionStyle.fontSize * displayScale
                ),
                fontWeight: editSettings.captionStyle.bold ? 700 : 400,
                fontStyle: editSettings.captionStyle.italic
                  ? "italic"
                  : "normal",
                textAlign: editSettings.captionStyle.align,
                lineHeight: 1.3,
              }}
              className="pointer-events-none whitespace-pre-wrap break-words text-zinc-900 select-none"
            >
              {currentImage.caption.trim()}
            </div>
          )}

          {/* Page number preview */}
          {editSettings.pageNumbers && (
            <div
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom:
                  Math.max(7, Math.min(12, fit.pageHeight * 0.02)) *
                  displayScale,
                fontSize: Math.max(6, 9.5 * displayScale),
                lineHeight: 1,
              }}
              className="pointer-events-none text-center text-zinc-500 select-none"
            >
              {pageIndex + 1} / {images.length}
            </div>
          )}

          {/* Keep footer reserve reference active */}
          <span className="sr-only">{footerReserve}</span>

          {/* Interactive annotation canvas */}
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              laserCursorRef.current = null;
              hideEraserCursorEl();
              if (tool === "laser") ensureLaserLoop();
            }}
            className={cn(
              "absolute inset-0 z-10 h-full w-full touch-none",
              isPanning
                ? "cursor-grabbing"
                : isPanMode
                ? "cursor-grab"
                : tool === "laser" || tool === "eraser"
                ? "cursor-none"
                : tool === "text"
                ? "cursor-text"
                : tool === "symbol"
                ? "cursor-copy"
                : "cursor-crosshair"
            )}
          />

          {/* GPU-composited zero-lag eraser size ring cursor */}
          {tool === "eraser" && (
            <div
              ref={eraserCursorElRef}
              aria-hidden="true"
              style={{
                left: 0,
                top: 0,
                opacity: 0,
                willChange: "transform",
                width: Math.max(8, eraserSize * displayScale),
                height: Math.max(8, eraserSize * displayScale),
              }}
              className={cn(
                "pointer-events-none absolute z-[16] rounded-full border-2",
                eraserMode === "brush"
                  ? "border-zinc-900/75 bg-white/35"
                  : "border-dashed border-rose-500 bg-rose-500/10"
              )}
            />
          )}

          {/* Ephemeral vanishing laser pointer overlay (never exported to PDF) */}
          <canvas
            ref={laserCanvasRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[15] h-full w-full"
          />

          {/* Floating inline text editor when placing text */}
          {pendingText && (
            <div
              style={{
                left: `${pendingText.position.x * 100}%`,
                top: `${pendingText.position.y * 100}%`,
              }}
              className="absolute z-20 flex flex-col gap-1"
            >
              <textarea
                ref={textInputRef}
                value={pendingText.value}
                rows={1}
                placeholder="Type text…"
                onChange={(e) =>
                  setPendingText({ ...pendingText, value: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commitPendingText();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    setPendingText(null);
                  }
                }}
                style={{
                  color,
                  fontSize: Math.max(10, textSize * displayScale),
                  fontWeight: textBold ? 700 : 500,
                  fontStyle: textItalic ? "italic" : "normal",
                }}
                className="min-w-[140px] max-w-[300px] resize rounded-md border border-zinc-400 bg-white/95 px-2 py-1 shadow-md focus:border-zinc-900 focus:outline-none"
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={commitPendingText}
                  className="inline-flex h-6 items-center gap-1 rounded bg-zinc-900 px-2 text-[10px] font-medium text-white shadow-xs hover:bg-zinc-800"
                >
                  <Check className="h-3 w-3" /> Place
                </button>
                <button
                  type="button"
                  onClick={() => setPendingText(null)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded border border-zinc-200 bg-white text-zinc-600 shadow-xs hover:bg-zinc-100"
                  aria-label="Cancel text"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Footer with Zoom bar & contextual hint (hidden in full-screen mode) */}
      {!isFullscreen && (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-white px-4 py-2 text-[11px] text-zinc-500">
        <span className="hidden md:inline">
          {isPanMode
            ? "Drag anywhere to move around the page · Release Space or pick a tool to draw"
            : tool === "laser"
            ? "Laser pointer · Drawings glow and fade away automatically after ~2 seconds (never saved to PDF)"
            : tool === "text"
            ? "Click anywhere to place text · Enter to confirm · Shift+Enter new line"
            : tool === "eraser"
            ? eraserMode === "brush"
              ? "Brush eraser · Drag to erase parts of drawings (leaves your photo untouched)"
              : "Magnetic eraser · Click or drag across an annotation to remove the whole item"
            : tool === "symbol"
            ? "Click anywhere to stamp symbol · Hold Space + drag to pan"
            : "Ctrl + scroll to zoom · Hold Space + drag (or Move tool) to pan"}
        </span>

        <div
          className="mx-auto flex items-center gap-2 md:mx-0"
          role="group"
          aria-label="Zoom controls"
        >
          <button
            type="button"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => adjustZoom(zoom - 0.25)}
            aria-label="Zoom out"
            title="Zoom out"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <input
            type="range"
            min={50}
            max={400}
            step={5}
            value={zoomPercent}
            onChange={(e) => adjustZoom(Number(e.target.value) / 100)}
            aria-label="Zoom level"
            className="h-1.5 w-28 sm:w-36 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-zinc-900"
          />

          <button
            type="button"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => adjustZoom(zoom + 0.25)}
            aria-label="Zoom in"
            title="Zoom in"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <span className="w-10 text-center text-xs font-medium tabular-nums text-zinc-800">
            {zoomPercent}%
          </span>

          {zoom !== 1 && (
            <button
              type="button"
              onClick={() => adjustZoom(1)}
              title="Reset zoom to fit"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Fit</span>
            </button>
          )}
        </div>
      </footer>
      )}
    </div>,
    document.body
  );
}
