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
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Circle,
  Copy,
  Crop,
  Eraser,
  FileMinus2,
  FilePlus2,
  FlipHorizontal2,
  FlipVertical2,
  GripHorizontal,
  Hand,
  Highlighter,
  ImagePlus,
  Italic,
  Lasso,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  MoveUpRight,
  PenTool,
  Pencil,
  Plus,
  Radio,
  Redo2,
  RotateCcw,
  RotateCw,
  Shapes,
  Sigma,
  SlidersHorizontal,
  Square,
  SquareDashed,
  Table2,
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
  TEXT_BG_OPTIONS,
  TEXT_FONT_OPTIONS,
  type AnnotationTool,
  type AnnotationsByImageId,
  type EraserMode,
  type ImageAnnotation,
  type ImageCropRect,
  type MaskEraseAnnotation,
  type NormalizedPoint,
  type Object3DAnnotation,
  type PageAnnotation,
  type PenStyle,
  type SelectMode,
  type ShapeAnnotation,
  type Stem3DKind,
  type SymbolAnnotation,
  type SymbolKind,
  type TableAnnotation,
  type TextAlign,
  type TextAnnotation,
  type TextFontFamily,
} from "@/types/annotations";
import {
  annotationMatchesLasso,
  boxesIntersect,
  getCombinedAnnotationsBox,
  getShapeAnnotationBox,
  getSymbolAnnotationBox,
  getTextFontCss,
  hitTestAnnotation,
  measureTextAnnotationBox,
  renderAnnotationsToCanvas,
  transformAnnotationFromGroup,
  type NormalizedBox,
} from "@/lib/annotation-renderer";
import { removeImageBackground } from "@/lib/background-removal";
import {
  LATEX_SNIPPETS,
  renderLatexToSvgDataUrl,
} from "@/lib/latex-renderer";
import { STEM_3D_OPTIONS } from "@/lib/stem-3d-renderer";
import { Stem3DRotateModal } from "./Stem3DRotateModal";
import { cn, createId } from "@/lib/utils";

interface PdfAnnotateModalProps {
  open: boolean;
  images: SelectedImage[];
  editSettings: PdfEditSettings;
  annotationsByImageId: AnnotationsByImageId;
  onChangeAnnotations: (imageId: string, next: PageAnnotation[]) => void;
  onAddBlankPage: (
    afterIndex?: number,
    bgColor?: string,
    orientation?: "portrait" | "landscape"
  ) => string;
  onDeletePage: (id: string) => void;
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
  onDeletePage,
  onPageBgColorChange,
  onPageOrientationChange,
  onEditSettingsChange,
  onClose,
}: PdfAnnotateModalProps) {
  const [mounted, setMounted] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageJumpValue, setPageJumpValue] = useState("1");
  const [confirmDeletePage, setConfirmDeletePage] = useState(false);

  useEffect(() => {
    setPageJumpValue(String(pageIndex + 1));
    setConfirmDeletePage(false);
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
  const [textAlign, setTextAlign] = useState<TextAlign>("left");
  const [textFontFamily, setTextFontFamily] = useState<TextFontFamily>("sans");
  const [textBgColor, setTextBgColor] = useState<string>("");
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [selectedSymbolId, setSelectedSymbolId] = useState<string | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [selectedObject3DId, setSelectedObject3DId] = useState<string | null>(null);
  const [selectMode, setSelectMode] = useState<SelectMode>("box");
  const [multiSelectedIds, setMultiSelectedIds] = useState<string[]>([]);
  const [selectionDragBox, setSelectionDragBox] = useState<NormalizedBox | null>(null);
  const [selectionLassoPts, setSelectionLassoPts] = useState<NormalizedPoint[]>([]);
  const [rotatingObject3DId, setRotatingObject3DId] = useState<string | null>(null);
  const [editingTableId, setEditingTableId] = useState<string | null>(null);
  const [tableRowsInput, setTableRowsInput] = useState<number>(3);
  const [tableColsInput, setTableColsInput] = useState<number>(3);
  const [showAllSymbols, setShowAllSymbols] = useState<boolean>(false);
  const [equationModal, setEquationModal] = useState<{
    editingId?: string;
    latex: string;
    color: string;
    previewUrl: string | null;
    previewW: number;
    previewH: number;
    error: string | null;
    isRendering: boolean;
  } | null>(null);
  const [objectEraseTargetId, setObjectEraseTargetId] = useState<string | null>(null);
  const [objectEraseSize, setObjectEraseSize] = useState<number>(18);
  const [showImageAdjust, setShowImageAdjust] = useState<boolean>(false);
  const [bgRemovingImageId, setBgRemovingImageId] = useState<string | null>(null);
  const [cropState, setCropState] = useState<{
    id: string;
    src: string;
    rect: ImageCropRect;
    naturalWidth: number;
    naturalHeight: number;
  } | null>(null);
  const cropDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    startClientX: number;
    startClientY: number;
    origRect: ImageCropRect;
    boxW: number;
    boxH: number;
  } | null>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const [imageRenderTick, setImageRenderTick] = useState<number>(0);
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
    editingId?: string;
  } | null>(null);
  const textDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "ne" | "sw" | "se";
    id: string;
    startClientX: number;
    startClientY: number;
    origPos: NormalizedPoint;
    origSize: number;
    origBox: { x: number; y: number; w: number; h: number };
    pageDisplayW: number;
    pageDisplayH: number;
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
  const shortcutActionsRef = useRef<{
    undo: () => void;
    redo: () => void;
    selectTool: (nextTool: AnnotationTool) => void;
    toggleFullscreen: () => void;
    adjustZoom: (next: number) => void;
    getZoom: () => number;
  } | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const attachImageInputRef = useRef<HTMLInputElement | null>(null);
  const imageDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    id: string;
    startClientX: number;
    startClientY: number;
    origPos: NormalizedPoint;
    origW: number;
    origH: number;
    natRatio: number;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
  const shapeDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    id: string;
    startClientX: number;
    startClientY: number;
    origStart: NormalizedPoint;
    origEnd: NormalizedPoint;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
  const symbolDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "ne" | "sw" | "se";
    id: string;
    startClientX: number;
    startClientY: number;
    origPos: NormalizedPoint;
    origSize: number;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
  const objectEraseStrokeRef = useRef<{
    targetId: string;
    mask: MaskEraseAnnotation;
  } | null>(null);
  const tableDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    id: string;
    startClientX: number;
    startClientY: number;
    origPos: NormalizedPoint;
    origW: number;
    origH: number;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
  const object3DDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    id: string;
    startClientX: number;
    startClientY: number;
    origPos: NormalizedPoint;
    origW: number;
    origH: number;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
  const marqueeStartRef = useRef<NormalizedPoint | null>(null);
  const lassoPtsRef = useRef<NormalizedPoint[]>([]);
  const groupDragRef = useRef<{
    mode: "move" | "resize";
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    startClientX: number;
    startClientY: number;
    origBox: NormalizedBox;
    origAnns: PageAnnotation[];
    selectedSet: Set<string>;
    pageDisplayW: number;
    pageDisplayH: number;
  } | null>(null);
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
        if (cropState) {
          setCropState(null);
        } else if (rotatingObject3DId) {
          setRotatingObject3DId(null);
        } else if (equationModal) {
          setEquationModal(null);
        } else if (editingTableId) {
          setEditingTableId(null);
        } else if (showAllSymbols) {
          setShowAllSymbols(false);
        } else if (objectEraseTargetId) {
          setObjectEraseTargetId(null);
        } else if (pendingText) {
          setPendingText(null);
        } else if (selectedTextId) {
          setSelectedTextId(null);
        } else if (selectedImageId) {
          setSelectedImageId(null);
        } else if (selectedShapeId) {
          setSelectedShapeId(null);
        } else if (selectedSymbolId) {
          setSelectedSymbolId(null);
        } else if (selectedTableId) {
          setSelectedTableId(null);
        } else if (selectedObject3DId) {
          setSelectedObject3DId(null);
        } else if (multiSelectedIds.length > 0) {
          setMultiSelectedIds([]);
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
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        (selectedTextId ||
          selectedImageId ||
          selectedShapeId ||
          selectedSymbolId ||
          selectedTableId ||
          selectedObject3DId ||
          multiSelectedIds.length > 0) &&
        !pendingText &&
        !equationModal &&
        !editingTableId &&
        !rotatingObject3DId
      ) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target?.tagName === "INPUT" ||
          target?.tagName === "TEXTAREA" ||
          target?.isContentEditable;
        const currImg = images[pageIndex] ?? null;
        if (!isTyping && currImg) {
          e.preventDefault();
          const currAnns = annotationsByImageId[currImg.id] ?? [];
          if (multiSelectedIds.length > 0) {
            const idSet = new Set(multiSelectedIds);
            const removed = currAnns.filter((a) => idSet.has(a.id));
            if (removed.length > 0) {
              onChangeAnnotations(
                currImg.id,
                currAnns.filter((a) => !idSet.has(a.id))
              );
              setRedoStacks((prev) => ({
                ...prev,
                [currImg.id]: [...(prev[currImg.id] ?? []), ...removed],
              }));
            }
            setMultiSelectedIds([]);
            return;
          }
          const activeDeleteId =
            selectedTextId ??
            selectedImageId ??
            selectedShapeId ??
            selectedSymbolId ??
            selectedTableId ??
            selectedObject3DId;
          if (activeDeleteId) {
            const removed = currAnns.find((a) => a.id === activeDeleteId);
            if (removed) {
              onChangeAnnotations(
                currImg.id,
                currAnns.filter((a) => a.id !== activeDeleteId)
              );
              setRedoStacks((prev) => ({
                ...prev,
                [currImg.id]: [...(prev[currImg.id] ?? []), removed],
              }));
            }
            setSelectedTextId(null);
            setSelectedImageId(null);
            setSelectedShapeId(null);
            setSelectedSymbolId(null);
            setSelectedTableId(null);
            setSelectedObject3DId(null);
            setObjectEraseTargetId(null);
            return;
          }
        }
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
      // Undo / Redo & single-key tool/navigation shortcuts (skip when typing)
      const target = e.target as HTMLElement | null;
      const isTypingNow =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (!isTypingNow && !cropState && !equationModal && !editingTableId && !rotatingObject3DId && shortcutActionsRef.current) {
        const mod = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();

        // Undo / Redo
        if (mod && key === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            shortcutActionsRef.current.redo();
          } else {
            shortcutActionsRef.current.undo();
          }
          return;
        }
        if (mod && key === "y") {
          e.preventDefault();
          shortcutActionsRef.current.redo();
          return;
        }

        if (mod && key === "a" && tool === "select") {
          e.preventDefault();
          const currImg = images[pageIndex] ?? null;
          if (currImg) {
            const currAnns = annotationsByImageId[currImg.id] ?? [];
            setMultiSelectedIds(
              currAnns.filter((a) => a.kind !== "erase_mask").map((a) => a.id)
            );
          }
          return;
        }

        // Single-key shortcuts (only when no Ctrl/Cmd/Alt modifier)
        if (!mod && !e.altKey && !pendingText) {
          const toolShortcutMap: Record<string, AnnotationTool> = {
            q: "select",
            v: "pan",
            h: "pan",
            l: "laser",
            p: "pen",
            b: "pen",
            m: "highlighter",
            t: "text",
            i: "image",
            g: "table",
            d: "object3d",
            r: "rect",
            o: "ellipse",
            c: "ellipse",
            n: "line",
            a: "arrow",
            s: "symbol",
            e: "eraser",
          };
          if (key in toolShortcutMap) {
            e.preventDefault();
            shortcutActionsRef.current.selectTool(toolShortcutMap[key]);
            return;
          }
          if (key === "f") {
            e.preventDefault();
            shortcutActionsRef.current.toggleFullscreen();
            return;
          }
          if (key === "+" || key === "=") {
            e.preventDefault();
            shortcutActionsRef.current.adjustZoom(
              shortcutActionsRef.current.getZoom() + 0.25
            );
            return;
          }
          if (key === "-") {
            e.preventDefault();
            shortcutActionsRef.current.adjustZoom(
              shortcutActionsRef.current.getZoom() - 0.25
            );
            return;
          }
          if (key === "0") {
            e.preventDefault();
            shortcutActionsRef.current.adjustZoom(1);
            return;
          }
          if (key === "[") {
            e.preventDefault();
            setPageIndex((curr) => Math.max(0, curr - 1));
            return;
          }
          if (key === "]") {
            e.preventDefault();
            setPageIndex((curr) => Math.min(images.length - 1, curr + 1));
            return;
          }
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
  }, [
    annotationsByImageId,
    cropState,
    editingTableId,
    equationModal,
    images,
    isFullscreen,
    multiSelectedIds,
    objectEraseTargetId,
    onChangeAnnotations,
    onClose,
    open,
    pageIndex,
    pendingText,
    rotatingObject3DId,
    selectedImageId,
    selectedObject3DId,
    selectedShapeId,
    selectedSymbolId,
    selectedTableId,
    selectedTextId,
    showAllSymbols,
    tool,
  ]);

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

  // Compute generous surrounding workspace bleed so dragged/extended items remain fully visible outside page edges while editing
  const getCanvasBleed = (l: { displayW: number; displayH: number }) => ({
    x: Math.min(560, Math.max(320, Math.round(l.displayW * 0.55))),
    y: Math.min(420, Math.max(240, Math.round(l.displayH * 0.45))),
  });

  const isBoxOutsidePage = (x: number, y: number, w: number, h: number) =>
    x + w <= 0 || x >= 1 || y + h <= 0 || y >= 1;

  const removeAnnotationIfOutsidePage = (id: string) => {
    if (!currentImage || !layout) return;
    const ann = currentAnnotations.find((a) => a.id === id);
    if (!ann) return;

    let box: { x: number; y: number; w: number; h: number } | null = null;
    if (ann.kind === "image" || ann.kind === "table" || ann.kind === "object3d") {
      box = { x: ann.position.x, y: ann.position.y, w: ann.width, h: ann.height };
    } else if (ann.kind === "text") {
      box = measureTextAnnotationBox(ann, layout.fit.pageWidth, layout.fit.pageHeight);
    } else if (
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "line" ||
      ann.kind === "arrow"
    ) {
      box = getShapeAnnotationBox(ann);
    } else if (ann.kind === "symbol") {
      box = getSymbolAnnotationBox(ann, layout.fit.pageWidth, layout.fit.pageHeight);
    }

    if (box && isBoxOutsidePage(box.x, box.y, box.w, box.h)) {
      onChangeAnnotations(
        currentImage.id,
        currentAnnotations.filter((a) => a.id !== id)
      );
      setRedoStacks((prev) => ({
        ...prev,
        [currentImage.id]: [...(prev[currentImage.id] ?? []), ann],
      }));
      if (selectedImageId === id) {
        setSelectedImageId(null);
        setShowImageAdjust(false);
      }
      if (selectedTextId === id) setSelectedTextId(null);
      if (selectedTableId === id) setSelectedTableId(null);
      if (selectedObject3DId === id) {
        setSelectedObject3DId(null);
        setRotatingObject3DId(null);
      }
      if (selectedShapeId === id) setSelectedShapeId(null);
      if (selectedSymbolId === id) setSelectedSymbolId(null);
      setObjectEraseTargetId((curr) => (curr === id ? null : curr));
    }
  };

  // Redraw overlay canvas whenever annotations, draft, or page dimensions change
  // Uses a generous workspace bleed around the page so items dragged partially outside
  // remain fully visible during editing while PDF export strictly clips to [0..1].
  useEffect(() => {
    if (!open || !layout || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bleed = getCanvasBleed(layout);
    const pageW = Math.round(layout.displayW * dpr);
    const pageH = Math.round(layout.displayH * dpr);
    const offX = Math.round(bleed.x * dpr);
    const offY = Math.round(bleed.y * dpr);
    const targetW = pageW + offX * 2;
    const targetH = pageH + offY * 2;

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.setTransform(1, 0, 0, 1, offX, offY);

    const baseAnnotations = pendingText?.editingId
      ? currentAnnotations.filter((a) => a.id !== pendingText.editingId)
      : currentAnnotations;

    const combined = draftAnnotation
      ? [...baseAnnotations, draftAnnotation]
      : baseAnnotations;

    renderAnnotationsToCanvas(
      ctx,
      pageW,
      pageH,
      layout.fit.pageWidth,
      combined,
      () => setImageRenderTick((t) => t + 1)
    );
  }, [currentAnnotations, draftAnnotation, imageRenderTick, layout, open, pendingText?.editingId]);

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

  // Clear laser trails and selections cleanly when switching pages
  useEffect(() => {
    laserStrokesRef.current = [];
    activeLaserStrokeRef.current = null;
    setSelectedTextId(null);
    setSelectedImageId(null);
    setSelectedShapeId(null);
    setSelectedSymbolId(null);
    setSelectedTableId(null);
    setSelectedObject3DId(null);
    setMultiSelectedIds([]);
    setSelectionDragBox(null);
    setSelectionLassoPts([]);
    setRotatingObject3DId(null);
    setEditingTableId(null);
    setObjectEraseTargetId(null);
    setShowAllSymbols(false);
  }, [pageIndex]);

  // Live LaTeX SVG preview while editing inside the Equation modal
  const eqLatex = equationModal?.latex ?? "";
  const eqColor = equationModal?.color ?? "#18181b";
  const eqOpen = Boolean(equationModal);
  useEffect(() => {
    if (!eqOpen) return;
    if (!eqLatex.trim()) {
      setEquationModal((prev) =>
        prev
          ? { ...prev, previewUrl: null, error: null, isRendering: false }
          : null
      );
      return;
    }

    let cancelled = false;
    setEquationModal((prev) => (prev ? { ...prev, isRendering: true, error: null } : null));
    const timer = setTimeout(() => {
      void renderLatexToSvgDataUrl(eqLatex, eqColor, true)
        .then((res) => {
          if (cancelled) return;
          setEquationModal((prev) =>
            prev
              ? {
                  ...prev,
                  previewUrl: res.dataUrl,
                  previewW: res.width,
                  previewH: res.height,
                  error: null,
                  isRendering: false,
                }
              : null
          );
        })
        .catch((err) => {
          if (cancelled) return;
          setEquationModal((prev) =>
            prev
              ? {
                  ...prev,
                  previewUrl: null,
                  error:
                    err instanceof Error
                      ? err.message
                      : "Invalid LaTeX equation.",
                  isRendering: false,
                }
              : null
          );
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [eqColor, eqLatex, eqOpen]);

  // Focus text box automatically when placing or editing text
  useEffect(() => {
    if (pendingText) {
      setTimeout(() => textInputRef.current?.focus(), 0);
    }
  }, [pendingText?.editingId, pendingText?.position.x, pendingText?.position.y]);

  const updateAnnotationById = useCallback(
    (id: string, updater: (ann: PageAnnotation) => PageAnnotation) => {
      if (!currentImage) return;
      onChangeAnnotations(
        currentImage.id,
        currentAnnotations.map((a) => (a.id === id ? updater(a) : a))
      );
    },
    [currentAnnotations, currentImage, onChangeAnnotations]
  );

  const selectedTextAnn = useMemo<TextAnnotation | null>(() => {
    if (!selectedTextId) return null;
    const found = currentAnnotations.find(
      (a): a is TextAnnotation => a.id === selectedTextId && a.kind === "text"
    );
    return found ?? null;
  }, [currentAnnotations, selectedTextId]);

  const updateSelectedText = useCallback(
    (patch: Partial<TextAnnotation>) => {
      if (!selectedTextId) return;
      updateAnnotationById(selectedTextId, (ann) =>
        ann.kind === "text" ? { ...ann, ...patch } : ann
      );
    },
    [selectedTextId, updateAnnotationById]
  );

  const syncToolbarFromText = useCallback((ann: TextAnnotation) => {
    setColor(ann.color);
    setTextSize(Math.round(ann.size));
    setTextBold(Boolean(ann.bold));
    setTextItalic(Boolean(ann.italic));
    setTextAlign(ann.align ?? "left");
    setTextFontFamily(ann.fontFamily ?? "sans");
    setTextBgColor(ann.bgColor ?? "");
  }, []);

  const selectedImageAnn = useMemo<ImageAnnotation | null>(() => {
    if (!selectedImageId) return null;
    const found = currentAnnotations.find(
      (a): a is ImageAnnotation => a.id === selectedImageId && a.kind === "image"
    );
    return found ?? null;
  }, [currentAnnotations, selectedImageId]);

  const updateSelectedImage = useCallback(
    (patch: Partial<ImageAnnotation>) => {
      if (!selectedImageId) return;
      updateAnnotationById(selectedImageId, (ann) =>
        ann.kind === "image" ? { ...ann, ...patch } : ann
      );
    },
    [selectedImageId, updateAnnotationById]
  );

  const attachImageFiles = useCallback(
    async (files: File[]) => {
      const imgFile = files.filter((f) => f.type.startsWith("image/"));
      if (imgFile.length === 0 || !currentImage || !layout) return;

      const pageW = Math.max(1, layout.fit.pageWidth);
      const pageH = Math.max(1, layout.fit.pageHeight);
      const newAnns: ImageAnnotation[] = [];

      for (let idx = 0; idx < imgFile.length; idx++) {
        const file = imgFile[idx];
        const src = URL.createObjectURL(file);
        const dims = await new Promise<{ w: number; h: number }>((resolve) => {
          const probe = new window.Image();
          probe.onload = () =>
            resolve({
              w: Math.max(1, probe.naturalWidth),
              h: Math.max(1, probe.naturalHeight),
            });
          probe.onerror = () => resolve({ w: 400, h: 300 });
          probe.src = src;
        });

        const natRatio = dims.w / dims.h;
        // Start comfortably at ~36% of page width (capped at 60% of page height)
        let normW = 0.36;
        let normH = (normW * pageW) / natRatio / pageH;
        if (normH > 0.6) {
          normH = 0.6;
          normW = (normH * pageH * natRatio) / pageW;
        }
        normW = Math.max(0.08, Math.min(0.9, normW));
        normH = Math.max(0.08, Math.min(0.9, normH));

        const offset = idx * 0.03;
        newAnns.push({
          id: createId("img"),
          kind: "image",
          position: {
            x: Math.max(0, Math.min(1 - normW, (1 - normW) / 2 + offset)),
            y: Math.max(0, Math.min(1 - normH, (1 - normH) / 2 + offset)),
          },
          width: normW,
          height: normH,
          src,
          naturalWidth: dims.w,
          naturalHeight: dims.h,
          name: file.name || "Attached image",
          opacity: 1,
        });
      }

      if (newAnns.length > 0) {
        setPendingText(null);
        setSelectedTextId(null);
        setTool("image");
        onChangeAnnotations(currentImage.id, [...currentAnnotations, ...newAnns]);
        setRedoStacks((prev) => ({ ...prev, [currentImage.id]: [] }));
        setSelectedImageId(newAnns[newAnns.length - 1].id);
      }
    },
    [currentAnnotations, currentImage, layout, onChangeAnnotations]
  );

  // Universal Ctrl+V / Cmd+V paste: automatically pastes copied images OR text
  // onto the current page regardless of which tool is active
  // (uses capture phase so the main app does NOT also add pasted images as new PDF pages)
  useEffect(() => {
    if (!open) return;

    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (isTyping || cropState) return;

      const clipboardData = e.clipboardData;
      if (!clipboardData) return;

      const pastedImages: File[] = [];
      const items = clipboardData.items;
      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.kind === "file" && item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) pastedImages.push(file);
          }
        }
      } else if (clipboardData.files && clipboardData.files.length > 0) {
        for (let i = 0; i < clipboardData.files.length; i++) {
          const file = clipboardData.files[i];
          if (file.type.startsWith("image/")) {
            pastedImages.push(file);
          }
        }
      }

      if (pastedImages.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        void attachImageFiles(pastedImages);
        return;
      }

      // Also paste plain text directly onto the current page without selecting Text tool
      const pastedText = clipboardData.getData("text/plain");
      if (pastedText && pastedText.trim().length > 0 && currentImage && layout) {
        e.preventDefault();
        e.stopPropagation();

        const newId = createId("txt");
        const cleanText = pastedText.replace(/\r\n/g, "\n");
        const textAnn: TextAnnotation = {
          id: newId,
          kind: "text",
          position: { x: 0.12, y: 0.12 },
          text: cleanText,
          color,
          size: textSize,
          bold: textBold,
          italic: textItalic,
          align: textAlign,
          fontFamily: textFontFamily,
          bgColor: textBgColor || undefined,
        };
        const box = measureTextAnnotationBox(
          textAnn,
          layout.fit.pageWidth,
          layout.fit.pageHeight
        );
        textAnn.position = {
          x: Math.max(0.02, Math.min(0.95 - Math.min(0.85, box.w), (1 - box.w) / 2)),
          y: Math.max(0.02, Math.min(0.95 - Math.min(0.85, box.h), (1 - box.h) / 2)),
        };

        setPendingText(null);
        setSelectedImageId(null);
        setShowImageAdjust(false);
        setTool("text");
        onChangeAnnotations(currentImage.id, [...currentAnnotations, textAnn]);
        setRedoStacks((prev) => ({ ...prev, [currentImage.id]: [] }));
        setSelectedTextId(newId);
      }
    };

    window.addEventListener("paste", handlePaste, true);
    return () => window.removeEventListener("paste", handlePaste, true);
  }, [
    attachImageFiles,
    color,
    cropState,
    currentAnnotations,
    currentImage,
    layout,
    onChangeAnnotations,
    open,
    textAlign,
    textBgColor,
    textBold,
    textFontFamily,
    textItalic,
    textSize,
  ]);

  const handleDuplicateSelectedImage = () => {
    if (!selectedImageAnn || !currentImage) return;
    const newId = createId("img");
    const dup: ImageAnnotation = {
      ...selectedImageAnn,
      id: newId,
      position: {
        x: Math.min(Math.max(0, 1 - selectedImageAnn.width), selectedImageAnn.position.x + 0.03),
        y: Math.min(Math.max(0, 1 - selectedImageAnn.height), selectedImageAnn.position.y + 0.03),
      },
    };
    commitAnnotation(dup);
    setSelectedImageId(newId);
  };

  const handleDeleteSelectedImage = () => {
    if (!selectedImageAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedImageAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedImageAnn],
    }));
    setSelectedImageId(null);
    setShowImageAdjust(false);
  };

  const handleRotateSelectedImage = () => {
    if (!selectedImageAnn || !layout) return;
    const prevRot = selectedImageAnn.rotation ?? 0;
    const nextRot = ((prevRot + 90) % 360) as 0 | 90 | 180 | 270;
    const pageW = Math.max(1, layout.fit.pageWidth);
    const pageH = Math.max(1, layout.fit.pageHeight);
    // Swap visual width & height in PDF points around the same center
    const curWPt = selectedImageAnn.width * pageW;
    const curHPt = selectedImageAnn.height * pageH;
    const cx = selectedImageAnn.position.x + selectedImageAnn.width / 2;
    const cy = selectedImageAnn.position.y + selectedImageAnn.height / 2;
    let nextW = Math.max(0.03, Math.min(0.98, curHPt / pageW));
    let nextH = Math.max(0.03, Math.min(0.98, curWPt / pageH));
    // Scale down proportionally if exceeding page bounds
    const scale = Math.min(1, 0.96 / nextW, 0.96 / nextH);
    nextW *= scale;
    nextH *= scale;
    const nextX = Math.max(0, Math.min(1 - nextW, cx - nextW / 2));
    const nextY = Math.max(0, Math.min(1 - nextH, cy - nextH / 2));
    updateSelectedImage({
      rotation: nextRot,
      position: { x: nextX, y: nextY },
      width: nextW,
      height: nextH,
    });
  };

  const handleResetSelectedImageEdits = () => {
    if (!selectedImageAnn) return;
    updateSelectedImage({
      opacity: 1,
      brightness: 100,
      contrast: 100,
      grayscale: false,
      borderRadius: 0,
      borderWidth: 0,
      borderColor: "#18181b",
      shadow: false,
      flipX: false,
      flipY: false,
    });
  };

  const handleResetSelectedImageRatio = () => {
    if (!selectedImageAnn || !layout) return;
    const natW = selectedImageAnn.naturalWidth;
    const natH = selectedImageAnn.naturalHeight;
    if (!natW || !natH) return;
    const pageW = Math.max(1, layout.fit.pageWidth);
    const pageH = Math.max(1, layout.fit.pageHeight);
    const crop = selectedImageAnn.crop;
    const effW = crop ? natW * crop.w : natW;
    const effH = crop ? natH * crop.h : natH;
    const isSwapped =
      selectedImageAnn.rotation === 90 || selectedImageAnn.rotation === 270;
    const natRatio = isSwapped ? effH / effW : effW / effH;
    const nextH = Math.max(
      0.03,
      Math.min(1 - selectedImageAnn.position.y, (selectedImageAnn.width * pageW) / natRatio / pageH)
    );
    updateSelectedImage({ height: nextH });
  };

  const handleToggleSelectedImageBgRemoved = async () => {
    if (!selectedImageAnn || bgRemovingImageId) return;

    // Instant restore to original
    if (selectedImageAnn.bgRemoved && selectedImageAnn.originalSrc) {
      updateSelectedImage({
        src: selectedImageAnn.originalSrc,
        bgRemoved: false,
      });
      return;
    }

    // Instant re-apply if cached
    if (selectedImageAnn.bgRemovedSrc) {
      updateSelectedImage({
        originalSrc: selectedImageAnn.originalSrc ?? selectedImageAnn.src,
        src: selectedImageAnn.bgRemovedSrc,
        bgRemoved: true,
      });
      return;
    }

    const targetId = selectedImageAnn.id;
    const originalSrc = selectedImageAnn.originalSrc ?? selectedImageAnn.src;
    setBgRemovingImageId(targetId);
    try {
      const response = await fetch(originalSrc);
      const blob = await response.blob();
      const inputFile = new File(
        [blob],
        selectedImageAnn.name || "attached-image.png",
        { type: blob.type || "image/png" }
      );
      const resultFile = await removeImageBackground(inputFile);
      const bgRemovedSrc = URL.createObjectURL(resultFile);
      updateAnnotationById(targetId, (ann) =>
        ann.kind === "image"
          ? {
              ...ann,
              originalSrc,
              bgRemovedSrc,
              src: bgRemovedSrc,
              bgRemoved: true,
            }
          : ann
      );
      setImageRenderTick((t) => t + 1);
    } catch {
      // Fail gracefully without crashing the annotator
    } finally {
      setBgRemovingImageId((curr) => (curr === targetId ? null : curr));
    }
  };

  const handleOpenCropModal = () => {
    if (!selectedImageAnn) return;
    setCropState({
      id: selectedImageAnn.id,
      src: selectedImageAnn.src,
      rect: selectedImageAnn.crop
        ? { ...selectedImageAnn.crop }
        : { x: 0, y: 0, w: 1, h: 1 },
      naturalWidth: selectedImageAnn.naturalWidth ?? 800,
      naturalHeight: selectedImageAnn.naturalHeight ?? 600,
    });
  };

  const handleCropDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!cropState || !cropStageRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const bounds = cropStageRef.current.getBoundingClientRect();
    cropDragRef.current = {
      mode,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origRect: { ...cropState.rect },
      boxW: Math.max(1, bounds.width),
      boxH: Math.max(1, bounds.height),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCropDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.boxW;
    const dy = (e.clientY - drag.startClientY) / drag.boxH;
    const MIN = 0.08;

    let { x, y, w, h } = drag.origRect;
    if (drag.mode === "move") {
      x = Math.max(0, Math.min(1 - w, x + dx));
      y = Math.max(0, Math.min(1 - h, y + dy));
    } else {
      const handle = drag.handle ?? "se";
      if (handle.includes("e")) w = Math.max(MIN, Math.min(1 - x, drag.origRect.w + dx));
      if (handle.includes("w")) {
        const right = drag.origRect.x + drag.origRect.w;
        x = Math.max(0, Math.min(right - MIN, drag.origRect.x + dx));
        w = right - x;
      }
      if (handle.includes("s")) h = Math.max(MIN, Math.min(1 - y, drag.origRect.h + dy));
      if (handle.includes("n")) {
        const bottom = drag.origRect.y + drag.origRect.h;
        y = Math.max(0, Math.min(bottom - MIN, drag.origRect.y + dy));
        h = bottom - y;
      }
    }
    setCropState((prev) => (prev ? { ...prev, rect: { x, y, w, h } } : null));
  };

  const handleCropDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    if (!cropDragRef.current) return;
    e.stopPropagation();
    cropDragRef.current = null;
  };

  const handleApplyCrop = () => {
    if (!cropState || !layout) return;
    const isFull =
      cropState.rect.x <= 0.005 &&
      cropState.rect.y <= 0.005 &&
      cropState.rect.w >= 0.99 &&
      cropState.rect.h >= 0.99;

    const targetAnn = currentAnnotations.find(
      (a): a is ImageAnnotation => a.id === cropState.id && a.kind === "image"
    );
    if (targetAnn) {
      const pageW = Math.max(1, layout.fit.pageWidth);
      const pageH = Math.max(1, layout.fit.pageHeight);
      const effW = cropState.naturalWidth * cropState.rect.w;
      const effH = cropState.naturalHeight * cropState.rect.h;
      const isSwapped = targetAnn.rotation === 90 || targetAnn.rotation === 270;
      const ratio = isSwapped ? effH / effW : effW / effH;
      const nextH = Math.max(
        0.04,
        Math.min(1 - targetAnn.position.y, (targetAnn.width * pageW) / ratio / pageH)
      );
      updateAnnotationById(cropState.id, (ann) =>
        ann.kind === "image"
          ? {
              ...ann,
              crop: isFull ? undefined : cropState.rect,
              height: nextH,
            }
          : ann
      );
    }
    setCropState(null);
  };

  const handleImageDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!selectedImageAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    const natRatio =
      selectedImageAnn.naturalWidth && selectedImageAnn.naturalHeight
        ? selectedImageAnn.naturalWidth / selectedImageAnn.naturalHeight
        : (selectedImageAnn.width * layout.fit.pageWidth) /
          Math.max(1, selectedImageAnn.height * layout.fit.pageHeight);

    imageDragRef.current = {
      mode,
      handle,
      id: selectedImageAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPos: { ...selectedImageAnn.position },
      origW: selectedImageAnn.width,
      origH: selectedImageAnn.height,
      natRatio,
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleImageDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = imageDragRef.current;
    if (!drag || !layout) return;
    e.stopPropagation();
    const dxNorm = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dyNorm = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      const nextX = drag.origPos.x + dxNorm;
      const nextY = drag.origPos.y + dyNorm;
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "image" ? { ...ann, position: { x: nextX, y: nextY } } : ann
      );
      return;
    }

    const handle = drag.handle ?? "se";
    const MIN_DIM = 0.03;
    let x = drag.origPos.x;
    let y = drag.origPos.y;
    let w = drag.origW;
    let h = drag.origH;

    if (handle.includes("e")) {
      w = Math.max(MIN_DIM, Math.min(1 - x, drag.origW + dxNorm));
    }
    if (handle.includes("w")) {
      const right = drag.origPos.x + drag.origW;
      const newX = Math.max(0, Math.min(right - MIN_DIM, drag.origPos.x + dxNorm));
      x = newX;
      w = right - newX;
    }
    if (handle.includes("s")) {
      h = Math.max(MIN_DIM, Math.min(1 - y, drag.origH + dyNorm));
    }
    if (handle.includes("n")) {
      const bottom = drag.origPos.y + drag.origH;
      const newY = Math.max(0, Math.min(bottom - MIN_DIM, drag.origPos.y + dyNorm));
      y = newY;
      h = bottom - newY;
    }

    // Hold Shift on corner handles to lock natural aspect ratio
    const isCorner = handle.length === 2;
    if (e.shiftKey && isCorner) {
      const pageW = Math.max(1, layout.fit.pageWidth);
      const pageH = Math.max(1, layout.fit.pageHeight);
      const targetH = Math.max(MIN_DIM, (w * pageW) / drag.natRatio / pageH);
      if (handle.includes("n")) {
        const bottom = drag.origPos.y + drag.origH;
        y = Math.max(0, bottom - targetH);
        h = bottom - y;
      } else {
        h = Math.min(1 - y, targetH);
      }
    }

    updateAnnotationById(drag.id, (ann) =>
      ann.kind === "image"
        ? { ...ann, position: { x, y }, width: w, height: h }
        : ann
    );
  };

  const handleImageDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = imageDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    imageDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
  };

  const selectedShapeAnn = useMemo<ShapeAnnotation | null>(() => {
    if (!selectedShapeId) return null;
    const found = currentAnnotations.find(
      (a): a is ShapeAnnotation =>
        a.id === selectedShapeId &&
        (a.kind === "rect" ||
          a.kind === "ellipse" ||
          a.kind === "line" ||
          a.kind === "arrow")
    );
    return found ?? null;
  }, [currentAnnotations, selectedShapeId]);

  const selectedSymbolAnn = useMemo<SymbolAnnotation | null>(() => {
    if (!selectedSymbolId) return null;
    const found = currentAnnotations.find(
      (a): a is SymbolAnnotation => a.id === selectedSymbolId && a.kind === "symbol"
    );
    return found ?? null;
  }, [currentAnnotations, selectedSymbolId]);

  const updateSelectedShape = useCallback(
    (patch: Partial<ShapeAnnotation>) => {
      if (!selectedShapeId) return;
      updateAnnotationById(selectedShapeId, (ann) =>
        ann.kind === "rect" ||
        ann.kind === "ellipse" ||
        ann.kind === "line" ||
        ann.kind === "arrow"
          ? { ...ann, ...patch }
          : ann
      );
    },
    [selectedShapeId, updateAnnotationById]
  );

  const updateSelectedSymbol = useCallback(
    (patch: Partial<SymbolAnnotation>) => {
      if (!selectedSymbolId) return;
      updateAnnotationById(selectedSymbolId, (ann) =>
        ann.kind === "symbol" ? { ...ann, ...patch } : ann
      );
    },
    [selectedSymbolId, updateAnnotationById]
  );

  const handleClearObjectEraseMasks = (id: string) => {
    updateAnnotationById(id, (ann) => {
      if (
        ann.kind === "image" ||
        ann.kind === "table" ||
        ann.kind === "object3d" ||
        ann.kind === "rect" ||
        ann.kind === "ellipse" ||
        ann.kind === "line" ||
        ann.kind === "arrow" ||
        ann.kind === "symbol"
      ) {
        return { ...ann, eraseMasks: undefined };
      }
      return ann;
    });
  };

  const selectedObject3DAnn = useMemo<Object3DAnnotation | null>(() => {
    if (!selectedObject3DId) return null;
    const found = currentAnnotations.find(
      (a): a is Object3DAnnotation =>
        a.id === selectedObject3DId && a.kind === "object3d"
    );
    return found ?? null;
  }, [currentAnnotations, selectedObject3DId]);

  const rotatingObject3DAnn = useMemo<Object3DAnnotation | null>(() => {
    if (!rotatingObject3DId) return null;
    const found = currentAnnotations.find(
      (a): a is Object3DAnnotation =>
        a.id === rotatingObject3DId && a.kind === "object3d"
    );
    return found ?? null;
  }, [currentAnnotations, rotatingObject3DId]);

  const updateSelectedObject3D = useCallback(
    (patch: Partial<Object3DAnnotation>) => {
      if (!selectedObject3DId) return;
      updateAnnotationById(selectedObject3DId, (ann) =>
        ann.kind === "object3d" ? { ...ann, ...patch } : ann
      );
    },
    [selectedObject3DId, updateAnnotationById]
  );

  const handleInsertObject3D = (shape: Stem3DKind) => {
    if (!currentImage || !layout) return;
    const pageW = Math.max(1, layout.fit.pageWidth);
    const pageH = Math.max(1, layout.fit.pageHeight);
    // Keep inserted 3D models comfortably square on the page
    const sizePt = Math.min(pageW, pageH) * 0.34;
    const normW = Math.min(0.55, sizePt / pageW);
    const normH = Math.min(0.55, sizePt / pageH);
    const newId = createId("3d");
    const obj: Object3DAnnotation = {
      id: newId,
      kind: "object3d",
      shape,
      position: {
        x: Math.max(0.05, (1 - normW) / 2),
        y: Math.max(0.05, (1 - normH) / 2),
      },
      width: normW,
      height: normH,
      rotX: shape === "axes" ? 20 : 22,
      rotY: shape === "axes" ? -35 : -32,
      rotZ: 0,
      color: "#0f766e",
      wireframe: false,
      showHiddenEdges: true,
      opacity: 1,
    };
    commitAnnotation(obj);
    setSelectedObject3DId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDuplicateSelectedObject3D = () => {
    if (!selectedObject3DAnn || !currentImage) return;
    const newId = createId("3d");
    const dup: Object3DAnnotation = {
      ...selectedObject3DAnn,
      id: newId,
      position: {
        x: Math.min(
          Math.max(0, 1 - selectedObject3DAnn.width),
          selectedObject3DAnn.position.x + 0.03
        ),
        y: Math.min(
          Math.max(0, 1 - selectedObject3DAnn.height),
          selectedObject3DAnn.position.y + 0.03
        ),
      },
    };
    commitAnnotation(dup);
    setSelectedObject3DId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDeleteSelectedObject3D = () => {
    if (!selectedObject3DAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedObject3DAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedObject3DAnn],
    }));
    setSelectedObject3DId(null);
    setMultiSelectedIds([]);
    setSelectionDragBox(null);
    setSelectionLassoPts([]);
    setRotatingObject3DId(null);
    setObjectEraseTargetId(null);
  };

  const handleObject3DDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!selectedObject3DAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    object3DDragRef.current = {
      mode,
      handle,
      id: selectedObject3DAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPos: { ...selectedObject3DAnn.position },
      origW: selectedObject3DAnn.width,
      origH: selectedObject3DAnn.height,
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleObject3DDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = object3DDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dy = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      const nextX = drag.origPos.x + dx;
      const nextY = drag.origPos.y + dy;
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "object3d" ? { ...ann, position: { x: nextX, y: nextY } } : ann
      );
      return;
    }

    const handle = drag.handle ?? "se";
    const MIN = 0.05;
    let x = drag.origPos.x;
    let y = drag.origPos.y;
    let w = drag.origW;
    let h = drag.origH;
    if (handle.includes("e")) w = Math.max(MIN, Math.min(1 - x, drag.origW + dx));
    if (handle.includes("w")) {
      const right = drag.origPos.x + drag.origW;
      x = Math.max(0, Math.min(right - MIN, drag.origPos.x + dx));
      w = right - x;
    }
    if (handle.includes("s")) h = Math.max(MIN, Math.min(1 - y, drag.origH + dy));
    if (handle.includes("n")) {
      const bottom = drag.origPos.y + drag.origH;
      y = Math.max(0, Math.min(bottom - MIN, drag.origPos.y + dy));
      h = bottom - y;
    }
    updateAnnotationById(drag.id, (ann) =>
      ann.kind === "object3d"
        ? { ...ann, position: { x, y }, width: w, height: h }
        : ann
    );
  };

  const handleObject3DDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = object3DDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    object3DDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
  };

  const selectedTableAnn = useMemo<TableAnnotation | null>(() => {
    if (!selectedTableId) return null;
    const found = currentAnnotations.find(
      (a): a is TableAnnotation => a.id === selectedTableId && a.kind === "table"
    );
    return found ?? null;
  }, [currentAnnotations, selectedTableId]);

  const editingTableAnn = useMemo<TableAnnotation | null>(() => {
    if (!editingTableId) return null;
    const found = currentAnnotations.find(
      (a): a is TableAnnotation => a.id === editingTableId && a.kind === "table"
    );
    return found ?? null;
  }, [currentAnnotations, editingTableId]);

  const updateSelectedTable = useCallback(
    (patch: Partial<TableAnnotation>) => {
      if (!selectedTableId) return;
      updateAnnotationById(selectedTableId, (ann) =>
        ann.kind === "table" ? { ...ann, ...patch } : ann
      );
    },
    [selectedTableId, updateAnnotationById]
  );

  const handleInsertTable = () => {
    if (!currentImage) return;
    const rows = Math.max(1, Math.min(12, Math.round(tableRowsInput || 3)));
    const cols = Math.max(1, Math.min(8, Math.round(tableColsInput || 3)));
    const cells = Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) =>
        r === 0 ? `Header ${c + 1}` : ""
      )
    );
    const width = Math.min(0.84, Math.max(0.32, cols * 0.16));
    const height = Math.min(0.72, Math.max(0.14, rows * 0.065));
    const newId = createId("tbl");
    const tbl: TableAnnotation = {
      id: newId,
      kind: "table",
      position: {
        x: Math.max(0.05, (1 - width) / 2),
        y: Math.max(0.05, (1 - height) / 2),
      },
      width,
      height,
      rows,
      cols,
      cells,
      headerRow: true,
      color: "#0f766e",
      textColor: "#18181b",
      fontSize: 11,
      borderWidth: 1,
    };
    commitAnnotation(tbl);
    setSelectedTableId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDuplicateSelectedTable = () => {
    if (!selectedTableAnn || !currentImage) return;
    const newId = createId("tbl");
    const dup: TableAnnotation = {
      ...selectedTableAnn,
      id: newId,
      position: {
        x: Math.min(Math.max(0, 1 - selectedTableAnn.width), selectedTableAnn.position.x + 0.03),
        y: Math.min(Math.max(0, 1 - selectedTableAnn.height), selectedTableAnn.position.y + 0.03),
      },
      cells: selectedTableAnn.cells.map((row) => [...row]),
    };
    commitAnnotation(dup);
    setSelectedTableId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDeleteSelectedTable = () => {
    if (!selectedTableAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedTableAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedTableAnn],
    }));
    setSelectedTableId(null);
    setSelectedObject3DId(null);
    setMultiSelectedIds([]);
    setSelectionDragBox(null);
    setSelectionLassoPts([]);
    setRotatingObject3DId(null);
    setEditingTableId(null);
    setObjectEraseTargetId(null);
  };

  const handleModifyTableSize = (
    tableId: string,
    dRows: number,
    dCols: number
  ) => {
    updateAnnotationById(tableId, (ann) => {
      if (ann.kind !== "table") return ann;
      const nextRows = Math.max(1, Math.min(12, ann.rows + dRows));
      const nextCols = Math.max(1, Math.min(8, ann.cols + dCols));
      const nextCells = Array.from({ length: nextRows }, (_, r) =>
        Array.from({ length: nextCols }, (_, c) => ann.cells[r]?.[c] ?? "")
      );
      return { ...ann, rows: nextRows, cols: nextCols, cells: nextCells };
    });
  };

  const handleUpdateTableCell = (
    tableId: string,
    r: number,
    c: number,
    value: string
  ) => {
    updateAnnotationById(tableId, (ann) => {
      if (ann.kind !== "table") return ann;
      const nextCells = ann.cells.map((row, ri) =>
        ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row
      );
      return { ...ann, cells: nextCells };
    });
  };

  const handleTableDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!selectedTableAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    tableDragRef.current = {
      mode,
      handle,
      id: selectedTableAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPos: { ...selectedTableAnn.position },
      origW: selectedTableAnn.width,
      origH: selectedTableAnn.height,
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTableDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = tableDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dy = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      const nextX = drag.origPos.x + dx;
      const nextY = drag.origPos.y + dy;
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "table" ? { ...ann, position: { x: nextX, y: nextY } } : ann
      );
      return;
    }

    const handle = drag.handle ?? "se";
    const MIN_W = 0.08;
    const MIN_H = 0.06;
    let x = drag.origPos.x;
    let y = drag.origPos.y;
    let w = drag.origW;
    let h = drag.origH;

    if (handle.includes("e")) w = Math.max(MIN_W, Math.min(1 - x, drag.origW + dx));
    if (handle.includes("w")) {
      const right = drag.origPos.x + drag.origW;
      x = Math.max(0, Math.min(right - MIN_W, drag.origPos.x + dx));
      w = right - x;
    }
    if (handle.includes("s")) h = Math.max(MIN_H, Math.min(1 - y, drag.origH + dy));
    if (handle.includes("n")) {
      const bottom = drag.origPos.y + drag.origH;
      y = Math.max(0, Math.min(bottom - MIN_H, drag.origPos.y + dy));
      h = bottom - y;
    }

    updateAnnotationById(drag.id, (ann) =>
      ann.kind === "table"
        ? { ...ann, position: { x, y }, width: w, height: h }
        : ann
    );
  };

  const handleTableDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = tableDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    tableDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
  };

  const handleOpenEquationModal = (existing?: ImageAnnotation) => {
    setEquationModal({
      editingId: existing?.id,
      latex: existing?.latex ?? "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
      color: existing?.latexColor ?? color,
      previewUrl: existing?.src ?? null,
      previewW: existing?.naturalWidth ?? 320,
      previewH: existing?.naturalHeight ?? 90,
      error: null,
      isRendering: false,
    });
  };

  const handleSaveEquation = async () => {
    if (!equationModal || !currentImage || !layout) return;
    const raw = equationModal.latex.trim();
    if (!raw) return;

    try {
      const rendered = await renderLatexToSvgDataUrl(raw, equationModal.color, true);
      const pageW = Math.max(1, layout.fit.pageWidth);
      const pageH = Math.max(1, layout.fit.pageHeight);

      if (equationModal.editingId) {
        const editId = equationModal.editingId;
        updateAnnotationById(editId, (ann) => {
          if (ann.kind !== "image") return ann;
          const nextRatio = rendered.width / Math.max(1, rendered.height);
          const nextH = Math.max(
            0.03,
            Math.min(0.8, (ann.width * pageW) / nextRatio / pageH)
          );
          return {
            ...ann,
            src: rendered.dataUrl,
            originalSrc: rendered.dataUrl,
            bgRemovedSrc: undefined,
            bgRemoved: false,
            naturalWidth: rendered.width,
            naturalHeight: rendered.height,
            latex: raw,
            latexColor: equationModal.color,
            height: nextH,
          };
        });
        setTool("image");
        setSelectedImageId(editId);
      } else {
        const natRatio = rendered.width / Math.max(1, rendered.height);
        let normW = Math.min(0.6, Math.max(0.18, rendered.width / pageW * 0.9));
        let normH = (normW * pageW) / natRatio / pageH;
        if (normH > 0.35) {
          normH = 0.35;
          normW = Math.min(0.85, (normH * pageH * natRatio) / pageW);
        }
        const newId = createId("eq");
        commitAnnotation({
          id: newId,
          kind: "image",
          position: {
            x: Math.max(0.04, (1 - normW) / 2),
            y: Math.max(0.04, (1 - normH) / 2),
          },
          width: normW,
          height: normH,
          src: rendered.dataUrl,
          naturalWidth: rendered.width,
          naturalHeight: rendered.height,
          name: "LaTeX Equation",
          opacity: 1,
          latex: raw,
          latexColor: equationModal.color,
        });
        setTool("image");
        setSelectedTextId(null);
        setSelectedImageId(newId);
      }
      setImageRenderTick((t) => t + 1);
      setEquationModal(null);
    } catch (err) {
      setEquationModal((prev) =>
        prev
          ? {
              ...prev,
              error:
                err instanceof Error ? err.message : "Could not render equation.",
            }
          : null
      );
    }
  };

  const handleDuplicateSelectedShape = () => {
    if (!selectedShapeAnn || !currentImage) return;
    const newId = createId("shp");
    const dup: ShapeAnnotation = {
      ...selectedShapeAnn,
      id: newId,
      start: {
        x: Math.min(0.95, selectedShapeAnn.start.x + 0.03),
        y: Math.min(0.95, selectedShapeAnn.start.y + 0.03),
      },
      end: {
        x: Math.min(0.98, selectedShapeAnn.end.x + 0.03),
        y: Math.min(0.98, selectedShapeAnn.end.y + 0.03),
      },
      eraseMasks: selectedShapeAnn.eraseMasks?.map((m) => ({
        ...m,
        id: createId("ers"),
        points: m.points.map((p) => ({
          x: Math.min(1, p.x + 0.03),
          y: Math.min(1, p.y + 0.03),
        })),
      })),
    };
    commitAnnotation(dup);
    setSelectedShapeId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDeleteSelectedShape = () => {
    if (!selectedShapeAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedShapeAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedShapeAnn],
    }));
    setSelectedShapeId(null);
    setObjectEraseTargetId(null);
  };

  const handleDuplicateSelectedSymbol = () => {
    if (!selectedSymbolAnn || !currentImage) return;
    const newId = createId("sym");
    const dup: SymbolAnnotation = {
      ...selectedSymbolAnn,
      id: newId,
      position: {
        x: Math.min(0.95, selectedSymbolAnn.position.x + 0.03),
        y: Math.min(0.95, selectedSymbolAnn.position.y + 0.03),
      },
    };
    commitAnnotation(dup);
    setSelectedSymbolId(newId);
    setObjectEraseTargetId(null);
  };

  const handleDeleteSelectedSymbol = () => {
    if (!selectedSymbolAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedSymbolAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedSymbolAnn],
    }));
    setSelectedSymbolId(null);
    setObjectEraseTargetId(null);
  };

  const handleShapeDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!selectedShapeAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    shapeDragRef.current = {
      mode,
      handle,
      id: selectedShapeAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: { ...selectedShapeAnn.start },
      origEnd: { ...selectedShapeAnn.end },
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleShapeDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = shapeDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dy = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "rect" ||
        ann.kind === "ellipse" ||
        ann.kind === "line" ||
        ann.kind === "arrow"
          ? {
              ...ann,
              start: { x: drag.origStart.x + dx, y: drag.origStart.y + dy },
              end: { x: drag.origEnd.x + dx, y: drag.origEnd.y + dy },
            }
          : ann
      );
      return;
    }

    const handle = drag.handle ?? "se";
    const startLeft = drag.origStart.x <= drag.origEnd.x;
    const startTop = drag.origStart.y <= drag.origEnd.y;
    const minX = Math.min(drag.origStart.x, drag.origEnd.x);
    const maxX = Math.max(drag.origStart.x, drag.origEnd.x);
    const minY = Math.min(drag.origStart.y, drag.origEnd.y);
    const maxY = Math.max(drag.origStart.y, drag.origEnd.y);
    const MIN = 0.02;

    let newMinX = minX;
    let newMaxX = maxX;
    let newMinY = minY;
    let newMaxY = maxY;

    if (handle.includes("e")) newMaxX = Math.max(minX + MIN, Math.min(1, maxX + dx));
    if (handle.includes("w")) newMinX = Math.max(0, Math.min(maxX - MIN, minX + dx));
    if (handle.includes("s")) newMaxY = Math.max(minY + MIN, Math.min(1, maxY + dy));
    if (handle.includes("n")) newMinY = Math.max(0, Math.min(maxY - MIN, minY + dy));

    updateAnnotationById(drag.id, (ann) =>
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "line" ||
      ann.kind === "arrow"
        ? {
            ...ann,
            start: {
              x: startLeft ? newMinX : newMaxX,
              y: startTop ? newMinY : newMaxY,
            },
            end: {
              x: startLeft ? newMaxX : newMinX,
              y: startTop ? newMaxY : newMinY,
            },
          }
        : ann
    );
  };

  const handleShapeDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = shapeDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    shapeDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
  };

  const handleSymbolDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "ne" | "sw" | "se"
  ) => {
    if (!selectedSymbolAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    symbolDragRef.current = {
      mode,
      handle,
      id: selectedSymbolAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPos: { ...selectedSymbolAnn.position },
      origSize: selectedSymbolAnn.size,
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSymbolDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = symbolDragRef.current;
    if (!drag || !layout) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dy = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "symbol"
          ? {
              ...ann,
              position: {
                x: drag.origPos.x + dx,
                y: drag.origPos.y + dy,
              },
            }
          : ann
      );
      return;
    }

    const handle = drag.handle ?? "se";
    const pxDelta =
      ((handle.includes("e") ? dx : -dx) * drag.pageDisplayW +
        (handle.includes("s") ? dy : -dy) * drag.pageDisplayH) /
      2;
    const ptDelta = pxDelta / Math.max(0.1, layout.displayScale);
    const nextSize = Math.max(12, Math.min(180, Math.round(drag.origSize + ptDelta * 2)));
    setSymbolSize(Math.min(72, nextSize));
    updateAnnotationById(drag.id, (ann) =>
      ann.kind === "symbol" ? { ...ann, size: nextSize } : ann
    );
  };

  const handleSymbolDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = symbolDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    symbolDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
  };

  const selectTool = (nextTool: AnnotationTool) => {
    setPendingText(null);
    setDraftAnnotation(null);
    setObjectEraseTargetId(null);
    const nextIsShape =
      nextTool === "rect" ||
      nextTool === "ellipse" ||
      nextTool === "line" ||
      nextTool === "arrow";
    if (nextTool !== "text") {
      setSelectedTextId(null);
    }
    if (nextTool !== "image") {
      setSelectedImageId(null);
      setShowImageAdjust(false);
    }
    if (!nextIsShape) {
      setSelectedShapeId(null);
    }
    if (nextTool !== "symbol") {
      setSelectedSymbolId(null);
      setShowAllSymbols(false);
    }
    if (nextTool !== "table") {
      setSelectedTableId(null);
    }
    if (nextTool !== "object3d") {
      setSelectedObject3DId(null);
      setRotatingObject3DId(null);
    }
    if (nextTool !== "select") {
      setMultiSelectedIds([]);
      setSelectionDragBox(null);
      setSelectionLassoPts([]);
      marqueeStartRef.current = null;
      lassoPtsRef.current = [];
    }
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

  // Global magnetic eraser ONLY erases pen strokes, highlighter strokes, and symbols.
  // Images, shapes, and text can only be deleted with their Delete button (or Delete key).
  const eraseAtPoint = useCallback(
    (pt: NormalizedPoint) => {
      if (!currentImage || currentAnnotations.length === 0) return;
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      const tolerance = Math.max(0.012, eraserSize / 2 / pageW);
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const candidate = currentAnnotations[i];
        if (
          candidate.kind !== "pen" &&
          candidate.kind !== "highlighter" &&
          candidate.kind !== "symbol"
        ) {
          continue;
        }
        if (hitTestAnnotation(candidate, pt, tolerance, pageW, pageH)) {
          const next = currentAnnotations.filter((_, idx) => idx !== i);
          onChangeAnnotations(currentImage.id, next);
          setRedoStacks((prev) => ({
            ...prev,
            [currentImage.id]: [...(prev[currentImage.id] ?? []), candidate],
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
    const pageRect =
      pageContainerRef.current?.getBoundingClientRect() ??
      e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - pageRect.left) / Math.max(1, pageRect.width);
    const y = (e.clientY - pageRect.top) / Math.max(1, pageRect.height);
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
    const rect =
      pageContainerRef.current?.getBoundingClientRect() ??
      e.currentTarget.getBoundingClientRect();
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

  const paintBrushErasePreview = (activeMask: MaskEraseAnnotation) => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bleed = getCanvasBleed(layout);
    const pageW = Math.round(layout.displayW * dpr);
    const pageH = Math.round(layout.displayH * dpr);
    const offX = Math.round(bleed.x * dpr);
    const offY = Math.round(bleed.y * dpr);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, offX, offY);
    renderAnnotationsToCanvas(
      ctx,
      pageW,
      pageH,
      layout.fit.pageWidth,
      [...currentAnnotations, activeMask],
      () => setImageRenderTick((t) => t + 1)
    );
  };

  const selectedGroupAnns = useMemo<PageAnnotation[]>(() => {
    if (multiSelectedIds.length === 0) return [];
    const idSet = new Set(multiSelectedIds);
    return currentAnnotations.filter((a) => idSet.has(a.id));
  }, [currentAnnotations, multiSelectedIds]);

  const selectedGroupBox = useMemo<NormalizedBox | null>(() => {
    if (selectedGroupAnns.length === 0 || !layout) return null;
    return getCombinedAnnotationsBox(
      selectedGroupAnns,
      layout.fit.pageWidth,
      layout.fit.pageHeight
    );
  }, [layout, selectedGroupAnns]);

  const handleDuplicateGroup = () => {
    if (!currentImage || selectedGroupAnns.length === 0) return;
    const newIds: string[] = [];
    const dups: PageAnnotation[] = selectedGroupAnns.map((ann) => {
      const id = createId(ann.kind);
      newIds.push(id);
      if (ann.kind === "pen" || ann.kind === "highlighter") {
        return {
          ...ann,
          id,
          points: ann.points.map((p) => ({ x: p.x + 0.03, y: p.y + 0.03 })),
        };
      }
      if (
        ann.kind === "rect" ||
        ann.kind === "ellipse" ||
        ann.kind === "line" ||
        ann.kind === "arrow"
      ) {
        return {
          ...ann,
          id,
          start: { x: ann.start.x + 0.03, y: ann.start.y + 0.03 },
          end: { x: ann.end.x + 0.03, y: ann.end.y + 0.03 },
        };
      }
      if (ann.kind === "text" || ann.kind === "symbol") {
        return {
          ...ann,
          id,
          position: { x: ann.position.x + 0.03, y: ann.position.y + 0.03 },
        };
      }
      if (ann.kind === "image" || ann.kind === "table" || ann.kind === "object3d") {
        return {
          ...ann,
          id,
          position: { x: ann.position.x + 0.03, y: ann.position.y + 0.03 },
        };
      }
      return ann;
    });
    onChangeAnnotations(currentImage.id, [...currentAnnotations, ...dups]);
    setRedoStacks((prev) => ({ ...prev, [currentImage.id]: [] }));
    setMultiSelectedIds(newIds);
  };

  const handleDeleteGroup = () => {
    if (!currentImage || multiSelectedIds.length === 0) return;
    const idSet = new Set(multiSelectedIds);
    const removed = currentAnnotations.filter((a) => idSet.has(a.id));
    if (removed.length > 0) {
      onChangeAnnotations(
        currentImage.id,
        currentAnnotations.filter((a) => !idSet.has(a.id))
      );
      setRedoStacks((prev) => ({
        ...prev,
        [currentImage.id]: [...(prev[currentImage.id] ?? []), ...removed],
      }));
    }
    setMultiSelectedIds([]);
  };

  const handleGroupDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
  ) => {
    if (!selectedGroupBox || !layout || selectedGroupAnns.length === 0) return;
    e.stopPropagation();
    e.preventDefault();
    groupDragRef.current = {
      mode,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origBox: { ...selectedGroupBox },
      origAnns: currentAnnotations,
      selectedSet: new Set(multiSelectedIds),
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleGroupDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = groupDragRef.current;
    if (!drag || !currentImage) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dy = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    let nextBox: NormalizedBox;
    if (drag.mode === "move") {
      nextBox = {
        x: drag.origBox.x + dx,
        y: drag.origBox.y + dy,
        w: drag.origBox.w,
        h: drag.origBox.h,
      };
    } else {
      const handle = drag.handle ?? "se";
      const MIN = 0.025;
      let { x, y, w, h } = drag.origBox;
      if (handle.includes("e")) w = Math.max(MIN, drag.origBox.w + dx);
      if (handle.includes("w")) {
        const right = drag.origBox.x + drag.origBox.w;
        x = Math.min(right - MIN, drag.origBox.x + dx);
        w = right - x;
      }
      if (handle.includes("s")) h = Math.max(MIN, drag.origBox.h + dy);
      if (handle.includes("n")) {
        const bottom = drag.origBox.y + drag.origBox.h;
        y = Math.min(bottom - MIN, drag.origBox.y + dy);
        h = bottom - y;
      }
      nextBox = { x, y, w, h };
    }

    const updated = drag.origAnns.map((ann) =>
      drag.selectedSet.has(ann.id)
        ? transformAnnotationFromGroup(ann, drag.origBox, nextBox)
        : ann
    );
    onChangeAnnotations(currentImage.id, updated);
  };

  const handleGroupDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = groupDragRef.current;
    if (!drag || !currentImage || !layout) return;
    e.stopPropagation();
    groupDragRef.current = null;

    if (drag.mode === "move") {
      const groupAnnsNow = currentAnnotations.filter((a) =>
        drag.selectedSet.has(a.id)
      );
      const nowBox = getCombinedAnnotationsBox(
        groupAnnsNow,
        layout.fit.pageWidth,
        layout.fit.pageHeight
      );
      if (nowBox && isBoxOutsidePage(nowBox.x, nowBox.y, nowBox.w, nowBox.h)) {
        onChangeAnnotations(
          currentImage.id,
          currentAnnotations.filter((a) => !drag.selectedSet.has(a.id))
        );
        setRedoStacks((prev) => ({
          ...prev,
          [currentImage.id]: [...(prev[currentImage.id] ?? []), ...groupAnnsNow],
        }));
        setMultiSelectedIds([]);
      }
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!currentImage || !layout) return;
    // Allow Hand tool, Space+drag, or middle-mouse drag to bubble to stage panning
    if (tool === "pan" || isSpacePressed || e.button === 1) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;

    const pt = getNormalizedPoint(e);

    if (tool === "select") {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (selectMode === "box") {
        marqueeStartRef.current = pt;
        setSelectionDragBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
      } else {
        lassoPtsRef.current = [pt];
        setSelectionLassoPts([pt]);
      }
      return;
    }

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
      if (pendingText) {
        if (pendingText.value.trim()) {
          commitPendingText();
        } else {
          setPendingText(null);
        }
        return;
      }

      // Check if clicking on an existing text annotation to select it
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          ann.kind === "text" &&
          hitTestAnnotation(ann, pt, 0.01, pageW, pageH)
        ) {
          setSelectedTextId(ann.id);
          syncToolbarFromText(ann);
          return;
        }
      }

      setSelectedTextId(null);
      setPendingText({ position: pt, value: "" });
      return;
    }

    if (tool === "image") {
      // Clicking an existing attached image selects it for moving/free resizing
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          ann.kind === "image" &&
          hitTestAnnotation(ann, pt, 0.01, pageW, pageH)
        ) {
          setSelectedImageId(ann.id);
          return;
        }
      }
      setSelectedImageId(null);
      return;
    }

    if (tool === "table") {
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          ann.kind === "table" &&
          hitTestAnnotation(ann, pt, 0.01, pageW, pageH)
        ) {
          setSelectedTableId(ann.id);
          return;
        }
      }
      setSelectedTableId(null);
      return;
    }

    if (tool === "object3d") {
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          ann.kind === "object3d" &&
          hitTestAnnotation(ann, pt, 0.01, pageW, pageH)
        ) {
          setSelectedObject3DId(ann.id);
          return;
        }
      }
      setSelectedObject3DId(null);
      return;
    }

    // Per-object portion-erase mode (paints ONLY into the selected image/shape/symbol)
    if (objectEraseTargetId) {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const mask: MaskEraseAnnotation = {
        id: createId("objers"),
        kind: "erase_mask",
        points: [pt],
        size: objectEraseSize,
      };
      objectEraseStrokeRef.current = { targetId: objectEraseTargetId, mask };
      updateAnnotationById(objectEraseTargetId, (ann) => {
        if (
          ann.kind === "image" ||
          ann.kind === "table" ||
          ann.kind === "object3d" ||
          ann.kind === "rect" ||
          ann.kind === "ellipse" ||
          ann.kind === "line" ||
          ann.kind === "arrow" ||
          ann.kind === "symbol"
        ) {
          return { ...ann, eraseMasks: [...(ann.eraseMasks ?? []), mask] };
        }
        return ann;
      });
      return;
    }

    if (tool === "symbol") {
      // Clicking an existing symbol selects it for move/resize/erase-portion
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          ann.kind === "symbol" &&
          hitTestAnnotation(ann, pt, 0.015, pageW, pageH)
        ) {
          setSelectedSymbolId(ann.id);
          setColor(ann.color);
          setSymbolSize(Math.min(72, Math.round(ann.size)));
          return;
        }
      }
      const newSymId = createId("sym");
      commitAnnotation({
        id: newSymId,
        kind: "symbol",
        symbol: selectedSymbol,
        position: pt,
        color,
        size: symbolSize,
      });
      setSelectedSymbolId(newSymId);
      return;
    }

    if (tool === "eraser") {
      isDrawingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      moveEraserCursorEl(e);
      if (eraserMode === "brush") {
        const brush = {
          id: createId("ers"),
          points: [pt],
          size: eraserSize,
        };
        draftBrushRef.current = brush;
        paintBrushErasePreview({ ...brush, kind: "erase_mask" });
      } else {
        eraseAtPoint(pt);
      }
      return;
    }

    // If using a shape tool and clicking an existing shape, select it for move/resize/erase
    if (
      tool === "rect" ||
      tool === "ellipse" ||
      tool === "line" ||
      tool === "arrow"
    ) {
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      for (let i = currentAnnotations.length - 1; i >= 0; i--) {
        const ann = currentAnnotations[i];
        if (
          (ann.kind === "rect" ||
            ann.kind === "ellipse" ||
            ann.kind === "line" ||
            ann.kind === "arrow") &&
          hitTestAnnotation(ann, pt, 0.012, pageW, pageH)
        ) {
          setSelectedShapeId(ann.id);
          setColor(ann.color);
          setPenSize(Math.round(ann.size));
          setPenStyle(ann.penStyle);
          setShapeFilled(Boolean(ann.filled));
          return;
        }
      }
      setSelectedShapeId(null);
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

    if (tool === "select" && isDrawingRef.current) {
      if (selectMode === "box" && marqueeStartRef.current) {
        const start = marqueeStartRef.current;
        setSelectionDragBox({
          x: Math.min(start.x, pt.x),
          y: Math.min(start.y, pt.y),
          w: Math.abs(pt.x - start.x),
          h: Math.abs(pt.y - start.y),
        });
      } else if (selectMode === "lasso") {
        const pts = lassoPtsRef.current;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.004) {
          pts.push(pt);
          setSelectionLassoPts([...pts]);
        }
      }
      return;
    }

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

    if (tool === "eraser" || objectEraseTargetId) {
      moveEraserCursorEl(e);
    }

    if (!isDrawingRef.current) return;

    if (objectEraseTargetId && objectEraseStrokeRef.current) {
      const stroke = objectEraseStrokeRef.current;
      const last = stroke.mask.points[stroke.mask.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.002) {
        stroke.mask.points.push(pt);
        const maskId = stroke.mask.id;
        const nextPts = [...stroke.mask.points];
        updateAnnotationById(stroke.targetId, (ann) => {
          if (
            ann.kind === "image" ||
            ann.kind === "table" ||
            ann.kind === "object3d" ||
            ann.kind === "rect" ||
            ann.kind === "ellipse" ||
            ann.kind === "line" ||
            ann.kind === "arrow" ||
            ann.kind === "symbol"
          ) {
            return {
              ...ann,
              eraseMasks: (ann.eraseMasks ?? []).map((m) =>
                m.id === maskId ? { ...m, points: nextPts } : m
              ),
            };
          }
          return ann;
        });
      }
      return;
    }

    if (tool === "eraser") {
      if (eraserMode === "brush") {
        const active = draftBrushRef.current;
        if (!active) return;
        const last = active.points[active.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.002) {
          active.points.push(pt);
          paintBrushErasePreview({ ...active, kind: "erase_mask" });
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
    if (tool === "select") {
      const pageW = layout?.fit.pageWidth ?? 595.28;
      const pageH = layout?.fit.pageHeight ?? 841.89;
      if (selectMode === "box" && marqueeStartRef.current) {
        const start = marqueeStartRef.current;
        const endBox = selectionDragBox;
        marqueeStartRef.current = null;
        setSelectionDragBox(null);

        // Small drag treated as a direct click on ANY item under the pointer
        if (!endBox || (endBox.w < 0.01 && endBox.h < 0.01)) {
          for (let i = currentAnnotations.length - 1; i >= 0; i--) {
            const ann = currentAnnotations[i];
            if (
              ann.kind !== "erase_mask" &&
              hitTestAnnotation(ann, start, 0.018, pageW, pageH)
            ) {
              setMultiSelectedIds([ann.id]);
              return;
            }
          }
          setMultiSelectedIds([]);
          return;
        }

        const matched = currentAnnotations
          .filter((ann) => {
            if (ann.kind === "erase_mask") return false;
            const b = getCombinedAnnotationsBox([ann], pageW, pageH);
            return b ? boxesIntersect(b, endBox) : false;
          })
          .map((a) => a.id);
        setMultiSelectedIds(matched);
      } else if (selectMode === "lasso") {
        const pts = lassoPtsRef.current;
        lassoPtsRef.current = [];
        setSelectionLassoPts([]);

        // Tiny lasso treated as a direct click on ANY item
        if (pts.length < 4) {
          const clickPt = pts[0];
          if (clickPt) {
            for (let i = currentAnnotations.length - 1; i >= 0; i--) {
              const ann = currentAnnotations[i];
              if (
                ann.kind !== "erase_mask" &&
                hitTestAnnotation(ann, clickPt, 0.018, pageW, pageH)
              ) {
                setMultiSelectedIds([ann.id]);
                return;
              }
            }
          }
          setMultiSelectedIds([]);
          return;
        }

        const matched = currentAnnotations
          .filter((ann) => annotationMatchesLasso(ann, pts, pageW, pageH))
          .map((a) => a.id);
        setMultiSelectedIds(matched);
      }
      return;
    }
    if (tool === "laser") {
      if (activeLaserStrokeRef.current) {
        laserStrokesRef.current.push(activeLaserStrokeRef.current);
        activeLaserStrokeRef.current = null;
        ensureLaserLoop();
      }
      return;
    }
    if (objectEraseStrokeRef.current) {
      objectEraseStrokeRef.current = null;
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
      if (
        draftAnnotation.kind === "rect" ||
        draftAnnotation.kind === "ellipse" ||
        draftAnnotation.kind === "line" ||
        draftAnnotation.kind === "arrow"
      ) {
        setSelectedShapeId(draftAnnotation.id);
      }
      setDraftAnnotation(null);
    }
  };

  const commitPendingText = () => {
    if (!pendingText) return;
    const trimmed = pendingText.value;
    if (pendingText.editingId) {
      if (trimmed.trim() && currentImage) {
        const editId = pendingText.editingId;
        updateAnnotationById(editId, (ann) =>
          ann.kind === "text"
            ? {
                ...ann,
                position: pendingText.position,
                text: trimmed,
                color,
                size: textSize,
                bold: textBold,
                italic: textItalic,
                align: textAlign,
                fontFamily: textFontFamily,
                bgColor: textBgColor || undefined,
              }
            : ann
        );
        setSelectedTextId(editId);
      } else if (currentImage) {
        const editId = pendingText.editingId;
        onChangeAnnotations(
          currentImage.id,
          currentAnnotations.filter((a) => a.id !== editId)
        );
        setSelectedTextId(null);
      }
    } else if (trimmed.trim()) {
      const newId = createId("txt");
      commitAnnotation({
        id: newId,
        kind: "text",
        position: pendingText.position,
        text: trimmed,
        color,
        size: textSize,
        bold: textBold,
        italic: textItalic,
        align: textAlign,
        fontFamily: textFontFamily,
        bgColor: textBgColor || undefined,
      });
      setSelectedTextId(newId);
    }
    setPendingText(null);
  };

  const handleDuplicateSelectedText = () => {
    if (!selectedTextAnn || !currentImage) return;
    const newId = createId("txt");
    const dup: TextAnnotation = {
      ...selectedTextAnn,
      id: newId,
      position: {
        x: Math.min(0.92, selectedTextAnn.position.x + 0.03),
        y: Math.min(0.92, selectedTextAnn.position.y + 0.03),
      },
    };
    commitAnnotation(dup);
    setSelectedTextId(newId);
  };

  const handleDeleteSelectedText = () => {
    if (!selectedTextAnn || !currentImage) return;
    onChangeAnnotations(
      currentImage.id,
      currentAnnotations.filter((a) => a.id !== selectedTextAnn.id)
    );
    setRedoStacks((prev) => ({
      ...prev,
      [currentImage.id]: [...(prev[currentImage.id] ?? []), selectedTextAnn],
    }));
    setSelectedTextId(null);
  };

  const handleStartEditSelectedText = () => {
    if (!selectedTextAnn) return;
    syncToolbarFromText(selectedTextAnn);
    setPendingText({
      position: selectedTextAnn.position,
      value: selectedTextAnn.text,
      editingId: selectedTextAnn.id,
    });
  };

  const handleTextDragStart = (
    e: ReactPointerEvent<HTMLElement>,
    mode: "move" | "resize",
    handle?: "nw" | "ne" | "sw" | "se"
  ) => {
    if (!selectedTextAnn || !layout) return;
    e.stopPropagation();
    e.preventDefault();
    const box = measureTextAnnotationBox(
      selectedTextAnn,
      layout.fit.pageWidth,
      layout.fit.pageHeight
    );
    textDragRef.current = {
      mode,
      handle,
      id: selectedTextAnn.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origPos: { ...selectedTextAnn.position },
      origSize: selectedTextAnn.size,
      origBox: box,
      pageDisplayW: Math.max(1, layout.displayW),
      pageDisplayH: Math.max(1, layout.displayH),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleTextDragMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = textDragRef.current;
    if (!drag || !layout) return;
    e.stopPropagation();
    const dxNorm = (e.clientX - drag.startClientX) / drag.pageDisplayW;
    const dyNorm = (e.clientY - drag.startClientY) / drag.pageDisplayH;

    if (drag.mode === "move") {
      const nextX = drag.origPos.x + dxNorm;
      const nextY = drag.origPos.y + dyNorm;
      updateAnnotationById(drag.id, (ann) =>
        ann.kind === "text" ? { ...ann, position: { x: nextX, y: nextY } } : ann
      );
      return;
    }

    // Corner drag-to-resize (scales font size cleanly while anchoring the opposite corner)
    const handle = drag.handle ?? "se";
    const origW = Math.max(0.02, drag.origBox.w);
    const origH = Math.max(0.02, drag.origBox.h);
    const deltaW = handle === "ne" || handle === "se" ? dxNorm : -dxNorm;
    const deltaH = handle === "sw" || handle === "se" ? dyNorm : -dyNorm;

    const scaleX = (origW + deltaW) / origW;
    const scaleY = (origH + deltaH) / origH;
    const scale =
      Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
    const nextSize = Math.max(8, Math.min(120, Math.round(drag.origSize * scale)));
    setTextSize(nextSize);

    updateAnnotationById(drag.id, (ann) => {
      if (ann.kind !== "text") return ann;
      const nextAnn: TextAnnotation = { ...ann, size: nextSize };
      if (handle === "se") return nextAnn;

      const nextBox = measureTextAnnotationBox(
        nextAnn,
        layout.fit.pageWidth,
        layout.fit.pageHeight
      );
      const rightAnchor = drag.origBox.x + drag.origBox.w;
      const bottomAnchor = drag.origBox.y + drag.origBox.h;
      const nextX =
        handle === "nw" || handle === "sw"
          ? Math.max(0, rightAnchor - nextBox.w)
          : drag.origBox.x;
      const nextY =
        handle === "nw" || handle === "ne"
          ? Math.max(0, bottomAnchor - nextBox.h)
          : drag.origBox.y;
      return { ...nextAnn, position: { x: nextX, y: nextY } };
    });
  };

  const handleTextDragEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = textDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    textDragRef.current = null;
    if (drag.mode === "move") {
      removeAnnotationIfOutsidePage(drag.id);
    }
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
    setConfirmDeletePage(false);
    // Inherit the current page's color and orientation when on a blank page;
    // otherwise let the app reuse the last used blank page settings
    const inheritColor =
      currentImage?.itemType === "blank" ? currentImage.pageBgColor : undefined;
    const inheritOrientation =
      currentImage?.itemType === "blank"
        ? currentImage.pageOrientation
        : undefined;
    onAddBlankPage(pageIndex, inheritColor, inheritOrientation);
    setPageIndex(pageIndex + 1);
  };

  const handleDeleteCurrentPage = () => {
    if (!currentImage) return;
    if (!confirmDeletePage) {
      setConfirmDeletePage(true);
      setTimeout(() => setConfirmDeletePage(false), 3000);
      return;
    }
    setConfirmDeletePage(false);
    setPendingText(null);
    const idToDelete = currentImage.id;
    const isLastRemaining = images.length <= 1;
    onDeletePage(idToDelete);
    if (isLastRemaining) {
      handleClose();
    } else if (pageIndex >= images.length - 1) {
      setPageIndex(Math.max(0, images.length - 2));
    }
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

  shortcutActionsRef.current = {
    undo: handleUndo,
    redo: handleRedo,
    selectTool,
    toggleFullscreen,
    adjustZoom,
    getZoom: () => zoom,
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
  const blankBgColor = currentImage.pageBgColor || "#f6fdf9";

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
            { id: "select", label: "Select", shortcut: "Q", Icon: MousePointer2 },
            { id: "pan", label: "Move", shortcut: "V", Icon: Hand },
            { id: "laser", label: "Laser", shortcut: "L", Icon: Radio },
            { id: "pen", label: "Pen", shortcut: "P", Icon: PenTool },
            { id: "highlighter", label: "Highlight", shortcut: "M", Icon: Highlighter },
            { id: "text", label: "Text", shortcut: "T", Icon: Type },
            { id: "eraser", label: "Eraser", shortcut: "E", Icon: Eraser },
            { id: "image", label: "Image", shortcut: "I", Icon: ImagePlus },
            { id: "table", label: "Table", shortcut: "G", Icon: Table2 },
            { id: "object3d", label: "3D", shortcut: "D", Icon: Box },
            { id: "rect", label: "Rectangle", shortcut: "R", Icon: Square },
            { id: "ellipse", label: "Circle", shortcut: "O", Icon: Circle },
            { id: "line", label: "Line", shortcut: "N", Icon: Minus },
            { id: "arrow", label: "Arrow", shortcut: "A", Icon: MoveUpRight },
            { id: "symbol", label: "Symbols", shortcut: "S", Icon: Shapes },
          ] as const
        ).map(({ id, label, shortcut, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => selectTool(id)}
            title={`${label} (${shortcut})`}
            aria-label={label}
            aria-pressed={tool === id}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
              tool === id
                ? "bg-emerald-700 text-white shadow-2xs"
                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {!isFullscreen && <span className="hidden xl:inline">{label}</span>}
          </button>
        ))}
      </div>

      {/* Select tool mode toggle (Box / Freeform Lasso) */}
      {tool === "select" && (
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
            role="group"
            aria-label="Selection shape mode"
          >
            <button
              type="button"
              aria-pressed={selectMode === "box"}
              onClick={() => setSelectMode("box")}
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors",
                selectMode === "box"
                  ? "bg-emerald-700 text-white"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              <SquareDashed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Box</span>
            </button>
            <button
              type="button"
              aria-pressed={selectMode === "lasso"}
              onClick={() => setSelectMode("lasso")}
              className={cn(
                "inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors",
                selectMode === "lasso"
                  ? "bg-emerald-700 text-white"
                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              )}
            >
              <Lasso className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Freeform</span>
            </button>
          </div>

          {currentAnnotations.some((a) => a.kind !== "erase_mask") && (
            <button
              type="button"
              onClick={() =>
                setMultiSelectedIds(
                  currentAnnotations
                    .filter((a) => a.kind !== "erase_mask")
                    .map((a) => a.id)
                )
              }
              title="Select all items on this page (Ctrl+A)"
              className="inline-flex h-7 items-center rounded-lg border border-zinc-200 bg-white px-2.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Select all
            </button>
          )}
          {multiSelectedIds.length > 0 && (
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium tabular-nums text-emerald-800">
              {multiSelectedIds.length} selected
            </span>
          )}
        </div>
      )}

      {/* Color palette + custom picker */}
      {tool !== "select" &&
        tool !== "eraser" &&
        tool !== "pan" &&
        tool !== "image" &&
        tool !== "table" &&
        tool !== "object3d" && (
        <div className="flex items-center gap-1.5">
          {PRESET_ANNOTATION_COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              title={c.label}
              aria-label={`Color ${c.label}`}
              aria-pressed={color.toLowerCase() === c.value.toLowerCase()}
              onClick={() => {
                setColor(c.value);
                if (tool === "text" && selectedTextId) {
                  updateSelectedText({ color: c.value });
                } else if (selectedShapeId) {
                  updateSelectedShape({ color: c.value });
                } else if (selectedSymbolId) {
                  updateSelectedSymbol({ color: c.value });
                }
              }}
              style={{ backgroundColor: c.value }}
              className={cn(
                "h-5 w-5 rounded-full border border-black/15 transition-transform",
                color.toLowerCase() === c.value.toLowerCase()
                  ? "scale-115 ring-2 ring-emerald-700 ring-offset-1"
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
              onChange={(e) => {
                setColor(e.target.value);
                if (tool === "text" && selectedTextId) {
                  updateSelectedText({ color: e.target.value });
                } else if (selectedShapeId) {
                  updateSelectedShape({ color: e.target.value });
                } else if (selectedSymbolId) {
                  updateSelectedSymbol({ color: e.target.value });
                }
              }}
              aria-label="Pick custom color"
              className="h-8 w-8 cursor-pointer opacity-0"
            />
          </label>
        </div>
      )}

      {/* Size slider */}
      {tool !== "select" &&
        tool !== "eraser" &&
        tool !== "pan" &&
        tool !== "image" &&
        tool !== "table" &&
        tool !== "object3d" && (
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-zinc-500">
            {tool === "text" ? "Font" : tool === "symbol" ? "Size" : "Pen"}
          </span>
          <input
            type="range"
            min={tool === "text" ? 8 : tool === "symbol" ? 12 : 1}
            max={tool === "text" ? 120 : tool === "symbol" ? 72 : 24}
            step={1}
            value={activeSize}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (tool === "text") {
                setTextSize(v);
                if (selectedTextId) updateSelectedText({ size: v });
              } else if (tool === "symbol") {
                setSymbolSize(v);
                if (selectedSymbolId) updateSelectedSymbol({ size: v });
              } else {
                setPenSize(v);
                if (selectedShapeId) updateSelectedShape({ size: v });
              }
            }}
            aria-label="Tool size"
            className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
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
                    ? "bg-emerald-700 text-white"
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
              className="h-1 w-24 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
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
              onClick={() => {
                setPenStyle(ps.value);
                if (selectedShapeId) updateSelectedShape({ penStyle: ps.value });
              }}
              className={cn(
                "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                penStyle === ps.value
                  ? "bg-emerald-700 text-white"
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
            onChange={(e) => {
              setShapeFilled(e.target.checked);
              if (selectedShapeId) updateSelectedShape({ filled: e.target.checked });
            }}
            className="h-3 w-3 accent-emerald-700"
          />
          <span>Fill</span>
        </label>
      )}

      {/* Text formatting */}
      {tool === "text" && (
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Font family pills */}
          <div
            className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
            role="group"
            aria-label="Text font family"
          >
            {TEXT_FONT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={textFontFamily === opt.value}
                onClick={() => {
                  setTextFontFamily(opt.value);
                  if (selectedTextId) updateSelectedText({ fontFamily: opt.value });
                }}
                style={{ fontFamily: opt.cssFamily }}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                  textFontFamily === opt.value
                    ? "bg-emerald-700 text-white"
                    : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Bold / Italic */}
          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
            <button
              type="button"
              aria-pressed={textBold}
              onClick={() => {
                const next = !textBold;
                setTextBold(next);
                if (selectedTextId) updateSelectedText({ bold: next });
              }}
              title="Bold text"
              className={cn(
                "inline-flex h-6 w-7 items-center justify-center rounded-md",
                textBold
                  ? "bg-emerald-700 text-white"
                  : "text-zinc-600 hover:bg-zinc-100"
              )}
            >
              <Bold className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-pressed={textItalic}
              onClick={() => {
                const next = !textItalic;
                setTextItalic(next);
                if (selectedTextId) updateSelectedText({ italic: next });
              }}
              title="Italic text"
              className={cn(
                "inline-flex h-6 w-7 items-center justify-center rounded-md",
                textItalic
                  ? "bg-emerald-700 text-white"
                  : "text-zinc-600 hover:bg-zinc-100"
              )}
            >
              <Italic className="h-3 w-3" />
            </button>
          </div>

          {/* Text alignment */}
          <div
            className="flex rounded-lg border border-zinc-200 bg-white p-0.5"
            role="group"
            aria-label="Text alignment"
          >
            {(
              [
                { value: "left", label: "Align left", Icon: AlignLeft },
                { value: "center", label: "Align center", Icon: AlignCenter },
                { value: "right", label: "Align right", Icon: AlignRight },
              ] as const
            ).map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={textAlign === value}
                aria-label={label}
                title={label}
                onClick={() => {
                  setTextAlign(value);
                  if (selectedTextId) updateSelectedText({ align: value });
                }}
                className={cn(
                  "inline-flex h-6 w-6 items-center justify-center rounded-md",
                  textAlign === value
                    ? "bg-emerald-700 text-white"
                    : "text-zinc-600 hover:bg-zinc-100"
                )}
              >
                <Icon className="h-3 w-3" />
              </button>
            ))}
          </div>

          {/* Text background box toggle */}
          <div
            className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-1.5 py-0.5"
            role="group"
            aria-label="Text highlight box"
          >
            {TEXT_BG_OPTIONS.map((bg) => (
              <button
                key={bg.label}
                type="button"
                title={bg.label}
                aria-label={bg.label}
                aria-pressed={textBgColor === bg.value}
                onClick={() => {
                  setTextBgColor(bg.value);
                  if (selectedTextId) {
                    updateSelectedText({ bgColor: bg.value || undefined });
                  }
                }}
                style={bg.value ? { backgroundColor: bg.value } : undefined}
                className={cn(
                  "inline-flex h-4 w-4 items-center justify-center rounded-full border text-[9px] font-bold transition-transform",
                  bg.value
                    ? "border-zinc-300"
                    : "border-zinc-300 bg-white text-zinc-400",
                  textBgColor === bg.value
                    ? "scale-110 ring-2 ring-emerald-700 ring-offset-1"
                    : "hover:scale-105"
                )}
              >
                {!bg.value && "×"}
              </button>
            ))}
          </div>

          {/* LaTeX Equation button under Text tool */}
          <button
            type="button"
            onClick={() => handleOpenEquationModal()}
            title="Insert LaTeX math equation"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-700/20 bg-emerald-50/90 px-2.5 text-[11px] font-medium text-emerald-900 transition-colors hover:border-emerald-300 hover:bg-emerald-100/80"
          >
            <Sigma className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            <span>Equation (LaTeX)</span>
          </button>
        </div>
      )}

      {/* Image attachment controls */}
      {tool === "image" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => attachImageInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-emerald-700/20 bg-emerald-700 px-2.5 text-[11px] font-medium text-white shadow-2xs transition-colors hover:bg-emerald-800"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add image</span>
          </button>
          <span className="rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
            or Ctrl+V
          </span>

          {selectedImageAnn && (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={handleRotateSelectedImage}
                  title="Rotate 90° clockwise"
                  aria-label="Rotate attached image 90 degrees"
                  className="inline-flex h-6 w-7 items-center justify-center rounded-md text-zinc-700 hover:bg-zinc-100"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(selectedImageAnn.flipX)}
                  onClick={() =>
                    updateSelectedImage({ flipX: !selectedImageAnn.flipX })
                  }
                  title="Flip horizontal"
                  aria-label="Flip image horizontally"
                  className={cn(
                    "inline-flex h-6 w-7 items-center justify-center rounded-md",
                    selectedImageAnn.flipX
                      ? "bg-emerald-700 text-white"
                      : "text-zinc-700 hover:bg-zinc-100"
                  )}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={Boolean(selectedImageAnn.flipY)}
                  onClick={() =>
                    updateSelectedImage({ flipY: !selectedImageAnn.flipY })
                  }
                  title="Flip vertical"
                  aria-label="Flip image vertically"
                  className={cn(
                    "inline-flex h-6 w-7 items-center justify-center rounded-md",
                    selectedImageAnn.flipY
                      ? "bg-emerald-700 text-white"
                      : "text-zinc-700 hover:bg-zinc-100"
                  )}
                >
                  <FlipVertical2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleOpenCropModal}
                title="Crop image"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <Crop className="h-3 w-3" aria-hidden="true" />
                <span>Crop</span>
              </button>

              <button
                type="button"
                disabled={bgRemovingImageId === selectedImageAnn.id}
                onClick={() => void handleToggleSelectedImageBgRemoved()}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors disabled:opacity-60",
                  selectedImageAnn.bgRemoved
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                )}
              >
                {bgRemovingImageId === selectedImageAnn.id ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>Removing…</span>
                  </>
                ) : selectedImageAnn.bgRemoved ? (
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

              <button
                type="button"
                aria-pressed={Boolean(selectedImageAnn.grayscale)}
                onClick={() =>
                  updateSelectedImage({ grayscale: !selectedImageAnn.grayscale })
                }
                className={cn(
                  "inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-medium transition-colors",
                  selectedImageAnn.grayscale
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                )}
              >
                B&amp;W
              </button>

              <button
                type="button"
                aria-pressed={Boolean(selectedImageAnn.shadow)}
                onClick={() =>
                  updateSelectedImage({ shadow: !selectedImageAnn.shadow })
                }
                className={cn(
                  "inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-medium transition-colors",
                  selectedImageAnn.shadow
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                )}
              >
                Shadow
              </button>

              <div className="flex items-center gap-1.5 pl-1">
                <span className="text-[11px] font-medium text-zinc-500">Opacity</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((selectedImageAnn.opacity ?? 1) * 100)}
                  onChange={(e) =>
                    updateSelectedImage({ opacity: Number(e.target.value) / 100 })
                  }
                  aria-label="Attached image opacity"
                  className="h-1 w-16 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                />
                <span className="w-8 text-[11px] font-medium tabular-nums text-zinc-700">
                  {Math.round((selectedImageAnn.opacity ?? 1) * 100)}%
                </span>
              </div>

              {selectedImageAnn.naturalWidth && selectedImageAnn.naturalHeight && (
                <button
                  type="button"
                  onClick={handleResetSelectedImageRatio}
                  title="Restore original aspect ratio"
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Reset ratio</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Table insertion & editing controls */}
      {tool === "table" && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-0.5 text-[11px]">
            <input
              type="number"
              min={1}
              max={12}
              value={tableRowsInput}
              onChange={(e) =>
                setTableRowsInput(Math.max(1, Math.min(12, Number(e.target.value) || 1)))
              }
              aria-label="Table rows"
              className="w-9 text-center tabular-nums text-zinc-900 focus:outline-none"
            />
            <span className="text-zinc-400">×</span>
            <input
              type="number"
              min={1}
              max={8}
              value={tableColsInput}
              onChange={(e) =>
                setTableColsInput(Math.max(1, Math.min(8, Number(e.target.value) || 1)))
              }
              aria-label="Table columns"
              className="w-9 text-center tabular-nums text-zinc-900 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleInsertTable}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-medium text-white shadow-2xs hover:bg-emerald-800"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Insert table</span>
          </button>

          {selectedTableAnn && (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              <div className="flex items-center rounded-lg border border-zinc-200 bg-white p-0.5 text-[10px] font-medium">
                <button
                  type="button"
                  onClick={() => handleModifyTableSize(selectedTableAnn.id, 1, 0)}
                  className="rounded px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100"
                >
                  +Row
                </button>
                <button
                  type="button"
                  disabled={selectedTableAnn.rows <= 1}
                  onClick={() => handleModifyTableSize(selectedTableAnn.id, -1, 0)}
                  className="rounded px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-35"
                >
                  -Row
                </button>
                <span className="mx-0.5 h-3 w-px bg-zinc-200" />
                <button
                  type="button"
                  onClick={() => handleModifyTableSize(selectedTableAnn.id, 0, 1)}
                  className="rounded px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100"
                >
                  +Col
                </button>
                <button
                  type="button"
                  disabled={selectedTableAnn.cols <= 1}
                  onClick={() => handleModifyTableSize(selectedTableAnn.id, 0, -1)}
                  className="rounded px-1.5 py-0.5 text-zinc-700 hover:bg-zinc-100 disabled:opacity-35"
                >
                  -Col
                </button>
              </div>
              <button
                type="button"
                aria-pressed={selectedTableAnn.headerRow !== false}
                onClick={() =>
                  updateSelectedTable({ headerRow: selectedTableAnn.headerRow === false })
                }
                className={cn(
                  "inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-medium",
                  selectedTableAnn.headerRow !== false
                    ? "border-emerald-700 bg-emerald-700 text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                )}
              >
                Header
              </button>
              <input
                type="color"
                value={selectedTableAnn.color || "#0f766e"}
                onChange={(e) => updateSelectedTable({ color: e.target.value })}
                title="Table border & header color"
                aria-label="Table border color"
                className="h-7 w-7 cursor-pointer rounded-md border border-zinc-200 bg-white p-0.5"
              />
              <button
                type="button"
                onClick={() => setEditingTableId(selectedTableAnn.id)}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>Edit cells</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3D STEM objects picker & controls */}
      {tool === "object3d" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
            {STEM_3D_OPTIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                title={`Insert ${item.label} (${item.topic})`}
                onClick={() => handleInsertObject3D(item.value)}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-emerald-50 hover:text-emerald-900"
              >
                {item.label}
              </button>
            ))}
          </div>

          {selectedObject3DAnn && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRotatingObject3DId(selectedObject3DAnn.id)}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-medium text-white shadow-2xs hover:bg-emerald-800"
              >
                <Box className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rotate 3D</span>
              </button>
              {selectedObject3DAnn.shape !== "axes" && (
                <>
                  <button
                    type="button"
                    aria-pressed={Boolean(selectedObject3DAnn.wireframe)}
                    onClick={() =>
                      updateSelectedObject3D({
                        wireframe: !selectedObject3DAnn.wireframe,
                      })
                    }
                    className={cn(
                      "inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-medium",
                      selectedObject3DAnn.wireframe
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    )}
                  >
                    Wireframe
                  </button>
                  <button
                    type="button"
                    aria-pressed={Boolean(selectedObject3DAnn.showHiddenEdges)}
                    onClick={() =>
                      updateSelectedObject3D({
                        showHiddenEdges: !selectedObject3DAnn.showHiddenEdges,
                      })
                    }
                    className={cn(
                      "inline-flex h-7 items-center rounded-lg border px-2 text-[11px] font-medium",
                      selectedObject3DAnn.showHiddenEdges
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    )}
                  >
                    Back edges
                  </button>
                  <input
                    type="color"
                    value={selectedObject3DAnn.color || "#0f766e"}
                    onChange={(e) =>
                      updateSelectedObject3D({ color: e.target.value })
                    }
                    title="3D model color"
                    aria-label="3D model color"
                    className="h-7 w-7 cursor-pointer rounded-md border border-zinc-200 bg-white p-0.5"
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Symbol picker (8 basic + Show all button for Math, Greek & Science symbols) */}
      {tool === "symbol" && (
        <div className="relative flex items-center gap-1">
          <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
            {SYMBOL_OPTIONS.filter((s) => s.category === "basic").map((sym) => (
              <button
                key={sym.value}
                type="button"
                title={sym.label}
                aria-label={sym.label}
                aria-pressed={selectedSymbol === sym.value}
                onClick={() => {
                  setSelectedSymbol(sym.value);
                  if (selectedSymbolId) updateSelectedSymbol({ symbol: sym.value });
                }}
                className={cn(
                  "inline-flex h-7 w-7 items-center justify-center rounded-md text-sm font-semibold transition-colors",
                  selectedSymbol === sym.value
                    ? "bg-emerald-700 text-white"
                    : "text-zinc-700 hover:bg-zinc-100"
                )}
              >
                {sym.glyph}
              </button>
            ))}
            <button
              type="button"
              aria-expanded={showAllSymbols}
              onClick={() => setShowAllSymbols((prev) => !prev)}
              className={cn(
                "ml-0.5 inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors",
                showAllSymbols
                  ? "border-emerald-700 bg-emerald-700 text-white"
                  : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
              )}
            >
              <span>Show all</span>
              <ChevronDown
                className={cn(
                  "h-3 w-3 transition-transform",
                  showAllSymbols && "rotate-180"
                )}
                aria-hidden="true"
              />
            </button>
          </div>

          {showAllSymbols && (
            <div
              role="dialog"
              aria-label="All mathematical and scientific symbols"
              className="absolute right-0 top-full z-50 mt-2 max-h-[360px] w-[340px] sm:w-[400px] overflow-y-auto rounded-2xl border border-zinc-200/90 bg-white p-3.5 shadow-2xl shadow-zinc-950/15"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-800">
                  Math &amp; Scientific Symbols
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllSymbols(false)}
                  aria-label="Close symbols menu"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {(
                [
                  { id: "math", title: "Math & Logic" },
                  { id: "greek", title: "Greek Letters" },
                  { id: "science", title: "Science & Sets" },
                ] as const
              ).map((group) => (
                <div key={group.id} className="mb-3 last:mb-0">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    {group.title}
                  </p>
                  <div className="grid grid-cols-8 gap-1">
                    {SYMBOL_OPTIONS.filter((s) => s.category === group.id).map((sym) => (
                      <button
                        key={sym.value}
                        type="button"
                        title={sym.label}
                        aria-label={sym.label}
                        aria-pressed={selectedSymbol === sym.value}
                        onClick={() => {
                          setSelectedSymbol(sym.value);
                          if (selectedSymbolId) updateSelectedSymbol({ symbol: sym.value });
                          setShowAllSymbols(false);
                        }}
                        className={cn(
                          "inline-flex h-8 items-center justify-center rounded-md border text-base font-medium transition-colors",
                          selectedSymbol === sym.value
                            ? "border-emerald-700 bg-emerald-700 text-white"
                            : "border-zinc-200/70 bg-zinc-50/70 text-zinc-800 hover:border-emerald-300 hover:bg-emerald-50"
                        )}
                      >
                        {sym.glyph}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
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
                    ? "ring-2 ring-emerald-700 ring-offset-1 scale-105"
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
                      ? "bg-emerald-700 text-white"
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
        isFullscreen ? "bg-zinc-950" : "bg-zinc-950/55 backdrop-blur-sm"
      )}
    >
      {/* Top Bar (hidden in full-screen mode) */}
      {!isFullscreen && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-2.5 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-700 to-teal-700 text-white shadow-xs">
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

            <button
              type="button"
              onClick={handleDeleteCurrentPage}
              title="Delete current page"
              aria-label="Delete current page"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors",
                confirmDeletePage
                  ? "border-rose-500 bg-rose-600 text-white hover:bg-rose-700"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              )}
            >
              <FileMinus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {confirmDeletePage ? "Confirm?" : "Delete page"}
              </span>
            </button>
          </div>

          {/* History, Fullscreen & Done */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentAnnotations.length === 0}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo last annotation"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-35"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Redo (Ctrl+Y)"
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
              className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 px-3.5 text-xs font-medium text-white shadow-xs hover:from-emerald-800 hover:to-teal-800"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Done</span>
            </button>
          </div>
        </header>
      )}

      {/* Docked toolbar in normal mode */}
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b border-zinc-200/80 bg-white px-3 py-2">
          {toolbarControls}
        </div>
      )}

      {/* Draggable floating toolbar in Full-Screen Mode */}
      {isFullscreen && (
        <div
          ref={floatingBarRef}
          style={{ left: floatingPos.x, top: floatingPos.y }}
          className="fixed z-40 max-w-[calc(100vw-16px)] rounded-2xl border border-zinc-200/90 bg-[#f8faf9]/95 shadow-2xl shadow-zinc-950/20 backdrop-blur-md"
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
                onClick={handleDeleteCurrentPage}
                title={confirmDeletePage ? "Click again to delete page" : "Delete current page"}
                aria-label="Delete current page"
                className={cn(
                  "inline-flex h-6 items-center justify-center rounded-md transition-colors",
                  confirmDeletePage
                    ? "bg-rose-600 px-1.5 text-[10px] font-medium text-white hover:bg-rose-700"
                    : "w-6 text-zinc-600 hover:bg-rose-50 hover:text-rose-600"
                )}
              >
                {confirmDeletePage ? (
                  <span>Del?</span>
                ) : (
                  <FileMinus2 className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={currentAnnotations.length === 0}
                onClick={handleUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Redo (Ctrl+Y)"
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
                className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-700 px-2 text-[10px] font-medium text-white hover:bg-emerald-800"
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
          "relative flex flex-1 overflow-auto bg-[#eef1f0]",
          isPanning
            ? "cursor-grabbing select-none"
            : isPanMode
            ? "cursor-grab"
            : ""
        )}
      >
        <div className={cn("m-auto", isFullscreen ? "p-6" : "p-12")}>
          <div
            ref={pageContainerRef}
            style={{
              width: layout.displayW,
              height: layout.displayH,
              backgroundColor: isBlankPage ? blankBgColor : "#ffffff",
            }}
            className="relative shrink-0 rounded-sm shadow-2xl ring-1 ring-black/15"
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

          {/* Interactive annotation canvas (extends into surrounding workspace bleed so objects stay visible beyond page edges) */}
          {(() => {
            const bleed = getCanvasBleed(layout);
            return (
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
                style={{
                  left: -bleed.x,
                  top: -bleed.y,
                  width: layout.displayW + bleed.x * 2,
                  height: layout.displayH + bleed.y * 2,
                }}
                className={cn(
                  "absolute z-10 touch-none",
                  isPanning
                    ? "cursor-grabbing"
                    : isPanMode
                    ? "cursor-grab"
                    : objectEraseTargetId
                    ? "cursor-none"
                    : tool === "laser" || tool === "eraser"
                    ? "cursor-none"
                    : tool === "select"
                    ? "cursor-default"
                    : tool === "text"
                    ? "cursor-text"
                    : tool === "image"
                    ? "cursor-default"
                    : tool === "symbol"
                    ? "cursor-copy"
                    : "cursor-crosshair"
                )}
              />
            );
          })()}

          {/* GPU-composited zero-lag eraser size ring cursor */}
          {(tool === "eraser" || objectEraseTargetId) && (
            <div
              ref={eraserCursorElRef}
              aria-hidden="true"
              style={{
                left: 0,
                top: 0,
                opacity: 0,
                willChange: "transform",
                width: Math.max(
                  8,
                  (objectEraseTargetId ? objectEraseSize : eraserSize) * displayScale
                ),
                height: Math.max(
                  8,
                  (objectEraseTargetId ? objectEraseSize : eraserSize) * displayScale
                ),
              }}
              className={cn(
                "pointer-events-none absolute z-[16] rounded-full border-2",
                objectEraseTargetId || eraserMode === "brush"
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

          {/* Hidden file input for attaching images inside PDFs */}
          <input
            ref={attachImageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="sr-only"
            aria-label="Attach images to current page"
            onChange={(e) => {
              const files = e.target.files ? Array.from(e.target.files) : [];
              if (files.length > 0) {
                void attachImageFiles(files);
              }
              e.target.value = "";
            }}
          />

          {/* Live Box/Square marquee drag preview */}
          {tool === "select" && selectionDragBox && (
            <div
              aria-hidden="true"
              style={{
                left: `${selectionDragBox.x * 100}%`,
                top: `${selectionDragBox.y * 100}%`,
                width: `${selectionDragBox.w * 100}%`,
                height: `${selectionDragBox.h * 100}%`,
              }}
              className="pointer-events-none absolute z-[19] rounded-xs border-[1.5px] border-dashed border-emerald-600 bg-emerald-500/10"
            />
          )}

          {/* Live Free-form Lasso drag preview */}
          {tool === "select" && selectionLassoPts.length > 1 && (
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-[19] h-full w-full overflow-visible"
            >
              <polygon
                points={selectionLassoPts
                  .map((p) => `${p.x * 100},${p.y * 100}`)
                  .join(" ")}
                fill="rgba(16, 185, 129, 0.12)"
                stroke="#059669"
                strokeWidth="0.45"
                strokeDasharray="1.5 1"
                strokeLinejoin="round"
              />
            </svg>
          )}

          {/* Unified 8-handle group/single Selection Frame for the universal Select tool */}
          {tool === "select" && selectedGroupBox && selectedGroupAnns.length > 0 && (() => {
            const isOutside = isBoxOutsidePage(
              selectedGroupBox.x,
              selectedGroupBox.y,
              selectedGroupBox.w,
              selectedGroupBox.h
            );
            const nearTop = selectedGroupBox.y < 0.08;
            const nearRight = selectedGroupBox.x > 0.62;
            const singleAnn =
              selectedGroupAnns.length === 1 ? selectedGroupAnns[0] : null;
            return (
              <div
                style={{
                  left: `${selectedGroupBox.x * 100}%`,
                  top: `${selectedGroupBox.y * 100}%`,
                  width: `${selectedGroupBox.w * 100}%`,
                  height: `${selectedGroupBox.h * 100}%`,
                }}
                onPointerDown={(e) => handleGroupDragStart(e, "move")}
                onPointerMove={handleGroupDragMove}
                onPointerUp={handleGroupDragEnd}
                onPointerCancel={handleGroupDragEnd}
                className={cn(
                  "absolute z-[20] cursor-move select-none border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.04]"
                )}
                title="Drag to move · Drag corners/edges to resize freely · Drag outside page to delete"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                    {singleAnn
                      ? singleAnn.kind === "object3d"
                        ? "3D"
                        : singleAnn.kind
                      : `${selectedGroupAnns.length} items`}
                  </span>
                  {singleAnn &&
                    (singleAnn.kind === "text" ||
                      singleAnn.kind === "table" ||
                      singleAnn.kind === "object3d" ||
                      (singleAnn.kind === "image" && Boolean(singleAnn.latex))) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMultiSelectedIds([]);
                          if (singleAnn.kind === "text") {
                            setTool("text");
                            setSelectedTextId(singleAnn.id);
                            syncToolbarFromText(singleAnn);
                            setPendingText({
                              position: singleAnn.position,
                              value: singleAnn.text,
                              editingId: singleAnn.id,
                            });
                          } else if (singleAnn.kind === "table") {
                            setTool("table");
                            setSelectedTableId(singleAnn.id);
                            setEditingTableId(singleAnn.id);
                          } else if (singleAnn.kind === "object3d") {
                            setTool("object3d");
                            setSelectedObject3DId(singleAnn.id);
                            setRotatingObject3DId(singleAnn.id);
                          } else if (singleAnn.kind === "image" && singleAnn.latex) {
                            setTool("image");
                            setSelectedImageId(singleAnn.id);
                            handleOpenEquationModal(singleAnn);
                          }
                        }}
                        title="Edit selected item"
                        className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={handleDuplicateGroup}
                    title="Duplicate selection"
                    aria-label="Duplicate selected items"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteGroup}
                    title="Delete selection (Delete)"
                    aria-label="Delete selected items"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "e", cls: "-right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "w", cls: "-left-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize selection from ${handle} handle`}
                    onPointerDown={(e) => handleGroupDragStart(e, "resize", handle)}
                    onPointerMove={handleGroupDragMove}
                    onPointerUp={handleGroupDragEnd}
                    onPointerCancel={handleGroupDragEnd}
                    className={cn(
                      "absolute border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-115",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive object-erase floating banner when erasing a portion of a selected image/shape/symbol */}
          {objectEraseTargetId && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="fixed bottom-16 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-zinc-200/90 bg-white/95 px-3.5 py-2 text-xs shadow-xl backdrop-blur-md"
            >
              <Eraser className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span className="font-medium text-zinc-800">
                Erasing portion of selected item
              </span>
              <input
                type="range"
                min={4}
                max={64}
                step={2}
                value={objectEraseSize}
                onChange={(e) => setObjectEraseSize(Number(e.target.value))}
                aria-label="Object eraser brush size"
                className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
              />
              <span className="w-7 text-[11px] tabular-nums text-zinc-600">
                {objectEraseSize}pt
              </span>
              <button
                type="button"
                onClick={() => handleClearObjectEraseMasks(objectEraseTargetId)}
                className="inline-flex h-6 items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
              >
                <Undo2 className="h-3 w-3" aria-hidden="true" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                onClick={() => setObjectEraseTargetId(null)}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-800"
              >
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>Done</span>
              </button>
            </div>
          )}

          {/* Interactive 8-handle selection box for moving & freely resizing attached images */}
          {selectedImageAnn && tool === "image" && objectEraseTargetId !== selectedImageAnn.id && (() => {
            const isOutside = isBoxOutsidePage(
              selectedImageAnn.position.x,
              selectedImageAnn.position.y,
              selectedImageAnn.width,
              selectedImageAnn.height
            );
            const nearTop = selectedImageAnn.position.y < 0.08;
            const nearRight = selectedImageAnn.position.x > 0.62;
            const widthPct = Math.round(selectedImageAnn.width * 100);
            const heightPct = Math.round(selectedImageAnn.height * 100);
            return (
              <div
                style={{
                  left: `${selectedImageAnn.position.x * 100}%`,
                  top: `${selectedImageAnn.position.y * 100}%`,
                  width: `${selectedImageAnn.width * 100}%`,
                  height: `${selectedImageAnn.height * 100}%`,
                }}
                onPointerDown={(e) => handleImageDragStart(e, "move")}
                onPointerMove={handleImageDragMove}
                onPointerUp={handleImageDragEnd}
                onPointerCancel={handleImageDragEnd}
                onDoubleClick={(e) => {
                  if (selectedImageAnn.latex) {
                    e.stopPropagation();
                    handleOpenEquationModal(selectedImageAnn);
                  }
                }}
                className={cn(
                  "absolute z-[18] cursor-move select-none border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.03]"
                )}
                title={
                  selectedImageAnn.latex
                    ? "Drag to move · Drag corners/edges to resize · Double-click to edit LaTeX"
                    : "Drag to move · Drag any corner or edge to resize freely (Shift + corner locks ratio)"
                }
              >
                {/* Floating action pill */}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex flex-col gap-1.5",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0 items-end" : "left-0 items-start"
                  )}
                >
                  <div className="flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs">
                    {selectedImageAnn.latex && (
                      <button
                        type="button"
                        onClick={() => handleOpenEquationModal(selectedImageAnn)}
                        title="Edit LaTeX equation"
                        aria-label="Edit LaTeX equation"
                        className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100"
                      >
                        <Sigma className="h-3 w-3" />
                        <span>LaTeX</span>
                      </button>
                    )}
                    <span className="px-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                      {widthPct}%×{heightPct}%
                    </span>
                    <button
                      type="button"
                      onClick={handleRotateSelectedImage}
                      title="Rotate 90°"
                      aria-label="Rotate image 90 degrees"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(selectedImageAnn.flipX)}
                      onClick={() =>
                        updateSelectedImage({ flipX: !selectedImageAnn.flipX })
                      }
                      title="Flip horizontal"
                      aria-label="Flip image horizontally"
                      className={cn(
                        "inline-flex h-6 w-6 items-center justify-center rounded-md",
                        selectedImageAnn.flipX
                          ? "bg-emerald-700 text-white"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      <FlipHorizontal2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(selectedImageAnn.flipY)}
                      onClick={() =>
                        updateSelectedImage({ flipY: !selectedImageAnn.flipY })
                      }
                      title="Flip vertical"
                      aria-label="Flip image vertically"
                      className={cn(
                        "inline-flex h-6 w-6 items-center justify-center rounded-md",
                        selectedImageAnn.flipY
                          ? "bg-emerald-700 text-white"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      <FlipVertical2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenCropModal}
                      title="Crop image"
                      aria-label="Crop selected image"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <Crop className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={bgRemovingImageId === selectedImageAnn.id}
                      onClick={() => void handleToggleSelectedImageBgRemoved()}
                      title={
                        selectedImageAnn.bgRemoved
                          ? "Restore original background"
                          : "Remove background (AI)"
                      }
                      aria-label={
                        selectedImageAnn.bgRemoved
                          ? "Restore background"
                          : "Remove background"
                      }
                      className={cn(
                        "inline-flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-60",
                        selectedImageAnn.bgRemoved
                          ? "bg-emerald-700 text-white"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      {bgRemovingImageId === selectedImageAnn.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : selectedImageAnn.bgRemoved ? (
                        <Undo2 className="h-3 w-3" />
                      ) : (
                        <Eraser className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowImageAdjust(false);
                        setObjectEraseTargetId(selectedImageAnn.id);
                      }}
                      title="Erase portion of this image"
                      aria-label="Erase portion of selected image"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <Eraser className="h-3 w-3" />
                    </button>
                    {selectedImageAnn.eraseMasks && selectedImageAnn.eraseMasks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleClearObjectEraseMasks(selectedImageAnn.id)}
                        title="Restore erased portions"
                        aria-label="Restore erased portions of image"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                      >
                        <Undo2 className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-expanded={showImageAdjust}
                      onClick={() => setShowImageAdjust((prev) => !prev)}
                      title="Adjust image (brightness, contrast, border, radius)"
                      aria-label="Open image adjustments"
                      className={cn(
                        "inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-medium transition-colors",
                        showImageAdjust
                          ? "bg-emerald-700 text-white"
                          : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                      )}
                    >
                      <SlidersHorizontal className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateSelectedImage}
                      title="Duplicate image"
                      aria-label="Duplicate selected image"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteSelectedImage}
                      title="Delete image (Delete)"
                      aria-label="Delete selected image"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>

                  {showImageAdjust && (
                    <div className="w-[248px] rounded-xl border border-zinc-200/90 bg-white/98 p-3 text-[11px] shadow-xl shadow-zinc-950/15 backdrop-blur-md">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="font-semibold text-zinc-800">
                          Image Adjustments
                        </span>
                        <button
                          type="button"
                          onClick={handleResetSelectedImageEdits}
                          className="text-[10px] font-medium text-emerald-700 hover:underline"
                        >
                          Reset
                        </button>
                      </div>

                      <div className="flex flex-col gap-2">
                        <label className="flex items-center justify-between gap-2">
                          <span className="w-16 text-zinc-500">Brightness</span>
                          <input
                            type="range"
                            min={50}
                            max={150}
                            step={5}
                            value={selectedImageAnn.brightness ?? 100}
                            onChange={(e) =>
                              updateSelectedImage({
                                brightness: Number(e.target.value),
                              })
                            }
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                          />
                          <span className="w-8 text-right tabular-nums text-zinc-700">
                            {selectedImageAnn.brightness ?? 100}%
                          </span>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                          <span className="w-16 text-zinc-500">Contrast</span>
                          <input
                            type="range"
                            min={50}
                            max={150}
                            step={5}
                            value={selectedImageAnn.contrast ?? 100}
                            onChange={(e) =>
                              updateSelectedImage({
                                contrast: Number(e.target.value),
                              })
                            }
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                          />
                          <span className="w-8 text-right tabular-nums text-zinc-700">
                            {selectedImageAnn.contrast ?? 100}%
                          </span>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                          <span className="w-16 text-zinc-500">Opacity</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round((selectedImageAnn.opacity ?? 1) * 100)}
                            onChange={(e) =>
                              updateSelectedImage({
                                opacity: Number(e.target.value) / 100,
                              })
                            }
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                          />
                          <span className="w-8 text-right tabular-nums text-zinc-700">
                            {Math.round((selectedImageAnn.opacity ?? 1) * 100)}%
                          </span>
                        </label>

                        <label className="flex items-center justify-between gap-2">
                          <span className="w-16 text-zinc-500">Corners</span>
                          <input
                            type="range"
                            min={0}
                            max={50}
                            step={2}
                            value={selectedImageAnn.borderRadius ?? 0}
                            onChange={(e) =>
                              updateSelectedImage({
                                borderRadius: Number(e.target.value),
                              })
                            }
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                          />
                          <span className="w-8 text-right tabular-nums text-zinc-700">
                            {selectedImageAnn.borderRadius ?? 0}%
                          </span>
                        </label>

                        <div className="flex items-center justify-between gap-2">
                          <span className="w-16 text-zinc-500">Border</span>
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={1}
                            value={selectedImageAnn.borderWidth ?? 0}
                            onChange={(e) =>
                              updateSelectedImage({
                                borderWidth: Number(e.target.value),
                              })
                            }
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
                          />
                          <input
                            type="color"
                            value={selectedImageAnn.borderColor || "#18181b"}
                            onChange={(e) =>
                              updateSelectedImage({ borderColor: e.target.value })
                            }
                            aria-label="Image border color"
                            className="h-5 w-6 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                          />
                        </div>

                        <div className="flex items-center gap-1.5 border-t border-zinc-100 pt-2">
                          <button
                            type="button"
                            aria-pressed={Boolean(selectedImageAnn.grayscale)}
                            onClick={() =>
                              updateSelectedImage({
                                grayscale: !selectedImageAnn.grayscale,
                              })
                            }
                            className={cn(
                              "flex-1 rounded-md border py-1 text-[10px] font-medium transition-colors",
                              selectedImageAnn.grayscale
                                ? "border-emerald-700 bg-emerald-700 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                            )}
                          >
                            B&amp;W
                          </button>
                          <button
                            type="button"
                            aria-pressed={Boolean(selectedImageAnn.shadow)}
                            onClick={() =>
                              updateSelectedImage({
                                shadow: !selectedImageAnn.shadow,
                              })
                            }
                            className={cn(
                              "flex-1 rounded-md border py-1 text-[10px] font-medium transition-colors",
                              selectedImageAnn.shadow
                                ? "border-emerald-700 bg-emerald-700 text-white"
                                : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                            )}
                          >
                            Shadow
                          </button>
                          {selectedImageAnn.naturalWidth &&
                            selectedImageAnn.naturalHeight && (
                              <button
                                type="button"
                                onClick={handleResetSelectedImageRatio}
                                className="flex-1 rounded-md border border-zinc-200 bg-zinc-50 py-1 text-[10px] font-medium text-zinc-700 hover:bg-zinc-100"
                              >
                                Fit ratio
                              </button>
                            )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 4 corner + 4 edge free-resize handles */}
                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "e", cls: "-right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "w", cls: "-left-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize image from ${handle} handle`}
                    onPointerDown={(e) => handleImageDragStart(e, "resize", handle)}
                    onPointerMove={handleImageDragMove}
                    onPointerUp={handleImageDragEnd}
                    onPointerCancel={handleImageDragEnd}
                    className={cn(
                      "absolute border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-115",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive 8-handle selection box for moving, resizing & orbiting 3D STEM objects */}
          {selectedObject3DAnn && tool === "object3d" && objectEraseTargetId !== selectedObject3DAnn.id && (() => {
            const isOutside = isBoxOutsidePage(
              selectedObject3DAnn.position.x,
              selectedObject3DAnn.position.y,
              selectedObject3DAnn.width,
              selectedObject3DAnn.height
            );
            const nearTop = selectedObject3DAnn.position.y < 0.08;
            const nearRight = selectedObject3DAnn.position.x > 0.6;
            const label =
              STEM_3D_OPTIONS.find((s) => s.value === selectedObject3DAnn.shape)?.label ??
              "3D";
            return (
              <div
                style={{
                  left: `${selectedObject3DAnn.position.x * 100}%`,
                  top: `${selectedObject3DAnn.position.y * 100}%`,
                  width: `${selectedObject3DAnn.width * 100}%`,
                  height: `${selectedObject3DAnn.height * 100}%`,
                }}
                onPointerDown={(e) => handleObject3DDragStart(e, "move")}
                onPointerMove={handleObject3DDragMove}
                onPointerUp={handleObject3DDragEnd}
                onPointerCancel={handleObject3DDragEnd}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setRotatingObject3DId(selectedObject3DAnn.id);
                }}
                className={cn(
                  "absolute z-[18] cursor-move select-none border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.02]"
                )}
                title="Drag to move · Drag corners/edges to resize · Double-click to rotate in 3D"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium text-zinc-500">
                    {label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRotatingObject3DId(selectedObject3DAnn.id)}
                    title="Rotate 3D model (double-click)"
                    aria-label="Rotate 3D model"
                    className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <Box className="h-3 w-3" />
                    <span>3D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setObjectEraseTargetId(selectedObject3DAnn.id)}
                    title="Erase portion of 3D object"
                    aria-label="Erase portion of 3D object"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Eraser className="h-3 w-3" />
                  </button>
                  {selectedObject3DAnn.eraseMasks &&
                    selectedObject3DAnn.eraseMasks.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          handleClearObjectEraseMasks(selectedObject3DAnn.id)
                        }
                        title="Restore erased portions"
                        aria-label="Restore erased portions of 3D object"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                      >
                        <Undo2 className="h-3 w-3" />
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={handleDuplicateSelectedObject3D}
                    title="Duplicate 3D object"
                    aria-label="Duplicate selected 3D object"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedObject3D}
                    title="Delete 3D object (Delete)"
                    aria-label="Delete selected 3D object"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "e", cls: "-right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "w", cls: "-left-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize 3D object from ${handle} handle`}
                    onPointerDown={(e) => handleObject3DDragStart(e, "resize", handle)}
                    onPointerMove={handleObject3DDragMove}
                    onPointerUp={handleObject3DDragEnd}
                    onPointerCancel={handleObject3DDragEnd}
                    className={cn(
                      "absolute border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-115",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive 8-handle selection box for moving & freely resizing tables */}
          {selectedTableAnn && tool === "table" && objectEraseTargetId !== selectedTableAnn.id && (() => {
            const isOutside = isBoxOutsidePage(
              selectedTableAnn.position.x,
              selectedTableAnn.position.y,
              selectedTableAnn.width,
              selectedTableAnn.height
            );
            const nearTop = selectedTableAnn.position.y < 0.08;
            const nearRight = selectedTableAnn.position.x > 0.6;
            return (
              <div
                style={{
                  left: `${selectedTableAnn.position.x * 100}%`,
                  top: `${selectedTableAnn.position.y * 100}%`,
                  width: `${selectedTableAnn.width * 100}%`,
                  height: `${selectedTableAnn.height * 100}%`,
                }}
                onPointerDown={(e) => handleTableDragStart(e, "move")}
                onPointerMove={handleTableDragMove}
                onPointerUp={handleTableDragEnd}
                onPointerCancel={handleTableDragEnd}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setEditingTableId(selectedTableAnn.id);
                }}
                className={cn(
                  "absolute z-[18] cursor-move select-none border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.02]"
                )}
                title="Drag to move · Drag corners/edges to resize freely · Double-click to edit cells"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                    {selectedTableAnn.rows}×{selectedTableAnn.cols}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingTableId(selectedTableAnn.id)}
                    title="Edit cells (double-click)"
                    aria-label="Edit table cells"
                    className="inline-flex h-6 items-center gap-1 rounded-md bg-emerald-50 px-1.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setObjectEraseTargetId(selectedTableAnn.id)}
                    title="Erase portion of table"
                    aria-label="Erase portion of table"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Eraser className="h-3 w-3" />
                  </button>
                  {selectedTableAnn.eraseMasks && selectedTableAnn.eraseMasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearObjectEraseMasks(selectedTableAnn.id)}
                      title="Restore erased portions"
                      aria-label="Restore erased portions of table"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                    >
                      <Undo2 className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDuplicateSelectedTable}
                    title="Duplicate table"
                    aria-label="Duplicate selected table"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedTable}
                    title="Delete table (Delete)"
                    aria-label="Delete selected table"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "e", cls: "-right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "w", cls: "-left-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize table from ${handle} handle`}
                    onPointerDown={(e) => handleTableDragStart(e, "resize", handle)}
                    onPointerMove={handleTableDragMove}
                    onPointerUp={handleTableDragEnd}
                    onPointerCancel={handleTableDragEnd}
                    className={cn(
                      "absolute border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-115",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive 8-handle selection box for moving & freely resizing shapes */}
          {selectedShapeAnn && isShapeTool && objectEraseTargetId !== selectedShapeAnn.id && (() => {
            const box = getShapeAnnotationBox(selectedShapeAnn);
            const isOutside = isBoxOutsidePage(box.x, box.y, box.w, box.h);
            const nearTop = box.y < 0.08;
            const nearRight = box.x > 0.62;
            return (
              <div
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                }}
                onPointerDown={(e) => handleShapeDragStart(e, "move")}
                onPointerMove={handleShapeDragMove}
                onPointerUp={handleShapeDragEnd}
                onPointerCancel={handleShapeDragEnd}
                className={cn(
                  "absolute z-[18] cursor-move select-none border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.03]"
                )}
                title="Drag to move · Drag corners or edges to resize freely"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium capitalize text-zinc-500">
                    {selectedShapeAnn.kind}
                  </span>
                  <button
                    type="button"
                    onClick={() => setObjectEraseTargetId(selectedShapeAnn.id)}
                    title="Erase portion of this shape"
                    aria-label="Erase portion of selected shape"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Eraser className="h-3 w-3" />
                  </button>
                  {selectedShapeAnn.eraseMasks && selectedShapeAnn.eraseMasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearObjectEraseMasks(selectedShapeAnn.id)}
                      title="Restore erased portions"
                      aria-label="Restore erased portions of shape"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                    >
                      <Undo2 className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDuplicateSelectedShape}
                    title="Duplicate shape"
                    aria-label="Duplicate selected shape"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedShape}
                    title="Delete shape (Delete)"
                    aria-label="Delete selected shape"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "e", cls: "-right-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nwse-resize" },
                    { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-5 -translate-x-1/2 rounded-full cursor-ns-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 rounded-full cursor-nesw-resize" },
                    { handle: "w", cls: "-left-1.5 top-1/2 h-5 w-2.5 -translate-y-1/2 rounded-full cursor-ew-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize shape from ${handle} handle`}
                    onPointerDown={(e) => handleShapeDragStart(e, "resize", handle)}
                    onPointerMove={handleShapeDragMove}
                    onPointerUp={handleShapeDragEnd}
                    onPointerCancel={handleShapeDragEnd}
                    className={cn(
                      "absolute border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-115",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive 4-corner selection box for moving & resizing symbols */}
          {selectedSymbolAnn && tool === "symbol" && objectEraseTargetId !== selectedSymbolAnn.id && (() => {
            const box = getSymbolAnnotationBox(selectedSymbolAnn, fit.pageWidth, fit.pageHeight);
            const isOutside = isBoxOutsidePage(box.x, box.y, box.w, box.h);
            const nearTop = box.y < 0.08;
            const nearRight = box.x > 0.65;
            return (
              <div
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                }}
                onPointerDown={(e) => handleSymbolDragStart(e, "move")}
                onPointerMove={handleSymbolDragMove}
                onPointerUp={handleSymbolDragEnd}
                onPointerCancel={handleSymbolDragEnd}
                className={cn(
                  "absolute z-[18] cursor-move select-none rounded-sm border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.04]"
                )}
                title="Drag to move · Drag corners to resize"
              >
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                    {Math.round(selectedSymbolAnn.size)}pt
                  </span>
                  <button
                    type="button"
                    onClick={() => setObjectEraseTargetId(selectedSymbolAnn.id)}
                    title="Erase portion of this symbol"
                    aria-label="Erase portion of selected symbol"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Eraser className="h-3 w-3" />
                  </button>
                  {selectedSymbolAnn.eraseMasks && selectedSymbolAnn.eraseMasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearObjectEraseMasks(selectedSymbolAnn.id)}
                      title="Restore erased portions"
                      aria-label="Restore erased portions of symbol"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                    >
                      <Undo2 className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDuplicateSelectedSymbol}
                    title="Duplicate symbol"
                    aria-label="Duplicate selected symbol"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedSymbol}
                    title="Delete symbol (Delete)"
                    aria-label="Delete selected symbol"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 cursor-nwse-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 cursor-nesw-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 cursor-nesw-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 cursor-nwse-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize symbol from ${handle} corner`}
                    onPointerDown={(e) => handleSymbolDragStart(e, "resize", handle)}
                    onPointerMove={handleSymbolDragMove}
                    onPointerUp={handleSymbolDragEnd}
                    onPointerCancel={handleSymbolDragEnd}
                    className={cn(
                      "absolute h-3 w-3 rounded-full border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-125",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Interactive selection box for moving, resizing, and editing placed text */}
          {selectedTextAnn && !pendingText && tool === "text" && (() => {
            const box = measureTextAnnotationBox(
              selectedTextAnn,
              fit.pageWidth,
              fit.pageHeight
            );
            const isOutside = isBoxOutsidePage(box.x, box.y, box.w, box.h);
            const nearTop = box.y < 0.08;
            const nearRight = box.x > 0.65;
            return (
              <div
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.w * 100}%`,
                  height: `${box.h * 100}%`,
                }}
                onPointerDown={(e) => handleTextDragStart(e, "move")}
                onPointerMove={handleTextDragMove}
                onPointerUp={handleTextDragEnd}
                onPointerCancel={handleTextDragEnd}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleStartEditSelectedText();
                }}
                className={cn(
                  "group/txtsel absolute z-[18] cursor-move select-none rounded-sm border-[1.5px] border-dashed touch-none transition-colors",
                  isOutside
                    ? "border-rose-500 bg-rose-500/10"
                    : "border-emerald-600 bg-emerald-500/[0.04]"
                )}
                title="Drag to move · Double-click to edit · Drag corners to resize"
              >
                {/* Floating action pill */}
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={cn(
                    "absolute z-30 flex items-center gap-0.5 rounded-lg border border-zinc-200/90 bg-white/95 p-0.5 shadow-md backdrop-blur-xs",
                    nearTop ? "top-full mt-2" : "bottom-full mb-2",
                    nearRight ? "right-0" : "left-0"
                  )}
                >
                  <span className="px-1.5 text-[10px] font-medium tabular-nums text-zinc-500">
                    {Math.round(selectedTextAnn.size)}pt
                  </span>
                  <button
                    type="button"
                    onClick={handleStartEditSelectedText}
                    title="Edit text (double-click)"
                    aria-label="Edit selected text"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Pencil className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDuplicateSelectedText}
                    title="Duplicate text"
                    aria-label="Duplicate selected text"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelectedText}
                    title="Delete text (Delete)"
                    aria-label="Delete selected text"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>

                {/* 4 corner resize handles */}
                {(
                  [
                    { handle: "nw", cls: "-left-1.5 -top-1.5 cursor-nwse-resize" },
                    { handle: "ne", cls: "-right-1.5 -top-1.5 cursor-nesw-resize" },
                    { handle: "sw", cls: "-left-1.5 -bottom-1.5 cursor-nesw-resize" },
                    { handle: "se", cls: "-right-1.5 -bottom-1.5 cursor-nwse-resize" },
                  ] as const
                ).map(({ handle, cls }) => (
                  <button
                    key={handle}
                    type="button"
                    aria-label={`Resize text from ${handle} corner`}
                    onPointerDown={(e) => handleTextDragStart(e, "resize", handle)}
                    onPointerMove={handleTextDragMove}
                    onPointerUp={handleTextDragEnd}
                    onPointerCancel={handleTextDragEnd}
                    className={cn(
                      "absolute h-3 w-3 rounded-full border-2 border-emerald-700 bg-white shadow-xs transition-transform hover:scale-125",
                      cls
                    )}
                  />
                ))}
              </div>
            );
          })()}

          {/* Floating inline text editor when placing or editing text */}
          {pendingText && (
            <div
              style={{
                left: `${pendingText.position.x * 100}%`,
                top: `${pendingText.position.y * 100}%`,
                transform:
                  pendingText.position.x > 0.7 ? "translateX(-100%)" : undefined,
              }}
              className="absolute z-30 flex flex-col gap-1"
            >
              <textarea
                ref={textInputRef}
                value={pendingText.value}
                rows={Math.max(1, pendingText.value.split("\n").length)}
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
                  fontFamily: getTextFontCss(textFontFamily),
                  textAlign,
                  backgroundColor: textBgColor || "rgba(255,255,255,0.92)",
                }}
                className="min-w-[140px] max-w-[360px] resize rounded-md border border-emerald-500/80 px-2 py-1 shadow-md focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={commitPendingText}
                  className="inline-flex h-6 items-center gap-1 rounded bg-emerald-700 px-2 text-[10px] font-medium text-white shadow-xs hover:bg-emerald-800"
                >
                  <Check className="h-3 w-3" />{" "}
                  {pendingText.editingId ? "Update" : "Place"}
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
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 bg-[#f8faf9] px-4 py-2 text-[11px] text-zinc-500">
        <span className="hidden md:inline">
          {isPanMode
            ? "Drag anywhere to move around the page · Release Space or pick a tool to draw"
            : tool === "select"
            ? selectMode === "lasso"
              ? "Freeform select · Click any item or draw a loop around items to move & resize them together"
              : "Box select · Click any item or drag a square around items to move & resize them together · Ctrl+A selects all"
            : tool === "laser"
            ? "Laser pointer · Drawings glow and fade away automatically after ~2 seconds (never saved to PDF)"
            : tool === "text"
            ? "Click empty area to add text · Click text to select, drag to move, drag corners to resize · Double-click to edit"
            : tool === "image"
            ? "Click Add image or press Ctrl+V anywhere to attach an image · Drag corners/edges to resize freely (Shift + corner locks ratio)"
            : tool === "eraser"
            ? eraserMode === "brush"
              ? "Brush eraser · Erases pen, highlighter & symbols only (images & shapes use Delete button)"
              : "Magnetic eraser · Removes pen, highlighter & symbols only (images & shapes use Delete button)"
            : tool === "symbol"
            ? "Click anywhere to stamp symbol · Hold Space + drag to pan"
            : "Shortcuts: Ctrl+Z/Y undo/redo · P pen · T text · I image · E eraser · L laser · V move · F present · Ctrl+V paste"}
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
            className="h-1.5 w-28 sm:w-36 cursor-pointer appearance-none rounded-full bg-zinc-200 accent-emerald-700"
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

      {/* Interactive 3D Object Rotation Modal */}
      {rotatingObject3DAnn && (
        <Stem3DRotateModal
          object={rotatingObject3DAnn}
          onUpdate={(patch) =>
            updateAnnotationById(rotatingObject3DAnn.id, (ann) =>
              ann.kind === "object3d" ? { ...ann, ...patch } : ann
            )
          }
          onClose={() => setRotatingObject3DId(null)}
        />
      )}

      {/* LaTeX Equation Editor Modal */}
      {equationModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="LaTeX Equation Editor"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-zinc-950/65 p-4 backdrop-blur-xs"
          onClick={() => setEquationModal(null)}
        >
          <div
            className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-700 text-white">
                  <Sigma className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900">
                    LaTeX Equation Editor
                  </h3>
                  <p className="text-[11px] text-zinc-500">
                    Rendered as crisp vector SVG — movable &amp; resizable on the page
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEquationModal(null)}
                aria-label="Close equation editor"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col gap-3 p-4">
              {/* Quick LaTeX snippet chips */}
              <div className="flex flex-wrap gap-1.5">
                {LATEX_SNIPPETS.map((snip) => (
                  <button
                    key={snip.label}
                    type="button"
                    onClick={() =>
                      setEquationModal((prev) =>
                        prev
                          ? {
                              ...prev,
                              latex: prev.latex
                                ? `${prev.latex} ${snip.tex}`
                                : snip.tex,
                            }
                          : null
                      )
                    }
                    className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-900"
                  >
                    {snip.label}
                  </button>
                ))}
              </div>

              <textarea
                value={equationModal.latex}
                rows={3}
                autoFocus
                spellCheck={false}
                placeholder="Type LaTeX e.g. \frac{a}{b} + \sqrt{x^2 + y^2}"
                onChange={(e) =>
                  setEquationModal((prev) =>
                    prev ? { ...prev, latex: e.target.value } : null
                  )
                }
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 font-mono text-xs text-zinc-900 focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />

              {/* Live preview */}
              <div className="flex min-h-[104px] items-center justify-center rounded-xl border border-zinc-200/80 bg-[#f8faf9] p-4">
                {equationModal.isRendering ? (
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
                ) : equationModal.error ? (
                  <p className="text-xs text-rose-600">{equationModal.error}</p>
                ) : equationModal.previewUrl ? (
                  <img
                    src={equationModal.previewUrl}
                    alt="LaTeX equation preview"
                    className="max-h-24 max-w-full object-contain"
                  />
                ) : (
                  <p className="text-xs text-zinc-400">
                    Equation preview will appear here
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="flex items-center gap-2 text-xs text-zinc-600">
                  <span>Color</span>
                  <input
                    type="color"
                    value={equationModal.color}
                    onChange={(e) =>
                      setEquationModal((prev) =>
                        prev ? { ...prev, color: e.target.value } : null
                      )
                    }
                    className="h-6 w-8 cursor-pointer rounded border border-zinc-200 bg-white p-0.5"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEquationModal(null)}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!equationModal.latex.trim() || Boolean(equationModal.error)}
                    onClick={() => void handleSaveEquation()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      {equationModal.editingId ? "Update equation" : "Insert equation"}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Table Cell Editor Modal */}
      {editingTableAnn && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Table Cells"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-zinc-950/65 p-4 backdrop-blur-xs"
          onClick={() => setEditingTableId(null)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Edit Table ({editingTableAnn.rows}×{editingTableAnn.cols})
                </h3>
                <p className="text-[11px] text-zinc-500">
                  Changes update live on the PDF page. Press Tab to move across cells.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleModifyTableSize(editingTableAnn.id, 1, 0)}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  + Row
                </button>
                <button
                  type="button"
                  onClick={() => handleModifyTableSize(editingTableAnn.id, 0, 1)}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  + Col
                </button>
                <button
                  type="button"
                  onClick={() => setEditingTableId(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70"
                  aria-label="Close table editor"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4">
              <div className="overflow-x-auto rounded-xl border border-zinc-200">
                <table className="w-full border-collapse">
                  <tbody>
                    {Array.from({ length: editingTableAnn.rows }).map((_, r) => (
                      <tr key={r}>
                        {Array.from({ length: editingTableAnn.cols }).map((_, c) => {
                          const isHeader =
                            editingTableAnn.headerRow !== false && r === 0;
                          return (
                            <td
                              key={c}
                              className={cn(
                                "border border-zinc-200 p-0",
                                isHeader && "bg-emerald-50/70"
                              )}
                            >
                              <input
                                type="text"
                                value={editingTableAnn.cells[r]?.[c] ?? ""}
                                onChange={(e) =>
                                  handleUpdateTableCell(
                                    editingTableAnn.id,
                                    r,
                                    c,
                                    e.target.value
                                  )
                                }
                                placeholder={isHeader ? `Header ${c + 1}` : "Cell…"}
                                className={cn(
                                  "w-full min-w-[90px] bg-transparent px-2.5 py-2 text-xs text-zinc-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500",
                                  isHeader && "font-semibold"
                                )}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
              <div className="flex items-center gap-3 text-xs text-zinc-600">
                <label className="flex items-center gap-1.5">
                  <span>Font</span>
                  <input
                    type="number"
                    min={6}
                    max={28}
                    value={editingTableAnn.fontSize ?? 11}
                    onChange={(e) =>
                      updateAnnotationById(editingTableAnn.id, (ann) =>
                        ann.kind === "table"
                          ? {
                              ...ann,
                              fontSize: Math.max(
                                6,
                                Math.min(28, Number(e.target.value) || 11)
                              ),
                            }
                          : ann
                      )
                    }
                    className="w-12 rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-center text-xs tabular-nums"
                  />
                  <span className="text-[11px] text-zinc-400">pt</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => setEditingTableId(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Done</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Crop Image Modal */}
      {cropState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Crop image"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-zinc-950/70 p-4 backdrop-blur-xs"
          onClick={() => setCropState(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">Crop Image</h3>
                <p className="text-[11px] text-zinc-500">
                  Drag edges or corners to adjust the crop area.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCropState(null)}
                aria-label="Close crop dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-hidden bg-zinc-900/90 p-5">
              <div
                ref={cropStageRef}
                className="relative max-h-[60vh] max-w-full overflow-hidden select-none"
              >
                <img
                  src={cropState.src}
                  alt="Crop preview"
                  draggable={false}
                  className="block max-h-[60vh] max-w-full object-contain"
                />
                {/* Interactive crop selection window */}
                <div
                  style={{
                    left: `${cropState.rect.x * 100}%`,
                    top: `${cropState.rect.y * 100}%`,
                    width: `${cropState.rect.w * 100}%`,
                    height: `${cropState.rect.h * 100}%`,
                    boxShadow: "0 0 0 9999px rgba(9, 9, 11, 0.58)",
                  }}
                  onPointerDown={(e) => handleCropDragStart(e, "move")}
                  onPointerMove={handleCropDragMove}
                  onPointerUp={handleCropDragEnd}
                  onPointerCancel={handleCropDragEnd}
                  className="absolute cursor-move border-2 border-white touch-none"
                >
                  {/* Subtle rule-of-thirds guides */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    {Array.from({ length: 9 }).map((_, idx) => (
                      <div key={idx} className="border border-white/25" />
                    ))}
                  </div>

                  {/* 8 crop handles */}
                  {(
                    [
                      { handle: "nw", cls: "-left-1.5 -top-1.5 h-3 w-3 cursor-nwse-resize" },
                      { handle: "n", cls: "left-1/2 -top-1.5 h-2.5 w-6 -translate-x-1/2 cursor-ns-resize" },
                      { handle: "ne", cls: "-right-1.5 -top-1.5 h-3 w-3 cursor-nesw-resize" },
                      { handle: "e", cls: "-right-1.5 top-1/2 h-6 w-2.5 -translate-y-1/2 cursor-ew-resize" },
                      { handle: "se", cls: "-right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize" },
                      { handle: "s", cls: "left-1/2 -bottom-1.5 h-2.5 w-6 -translate-x-1/2 cursor-ns-resize" },
                      { handle: "sw", cls: "-left-1.5 -bottom-1.5 h-3 w-3 cursor-nesw-resize" },
                      { handle: "w", cls: "-left-1.5 top-1/2 h-6 w-2.5 -translate-y-1/2 cursor-ew-resize" },
                    ] as const
                  ).map(({ handle, cls }) => (
                    <button
                      key={handle}
                      type="button"
                      aria-label={`Adjust crop ${handle}`}
                      onPointerDown={(e) => handleCropDragStart(e, "resize", handle)}
                      onPointerMove={handleCropDragMove}
                      onPointerUp={handleCropDragEnd}
                      onPointerCancel={handleCropDragEnd}
                      className={cn(
                        "absolute rounded-full border-2 border-emerald-700 bg-white shadow-sm",
                        cls
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-zinc-200/80 bg-[#f8faf9] px-4 py-3">
              <button
                type="button"
                onClick={() =>
                  setCropState((prev) =>
                    prev ? { ...prev, rect: { x: 0, y: 0, w: 1, h: 1 } } : null
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset crop</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCropState(null)}
                  className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyCrop}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-emerald-800"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Apply crop</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
