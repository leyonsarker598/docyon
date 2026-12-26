import {
  SYMBOL_OPTIONS,
  TEXT_FONT_OPTIONS,
  type ImageAnnotation,
  type MaskEraseAnnotation,
  type NormalizedPoint,
  type PageAnnotation,
  type PenStyle,
  type ShapeAnnotation,
  type StrokeAnnotation,
  type SymbolAnnotation,
  type TableAnnotation,
  type TextAnnotation,
} from "@/types/annotations";
import { drawStem3DObject } from "./stem-3d-renderer";

const annotationImageCache = new Map<string, HTMLImageElement>();

function getOrLoadAnnotationImage(
  src: string,
  onLoad?: () => void
): HTMLImageElement | null {
  if (typeof window === "undefined" || !src) return null;
  const cached = annotationImageCache.get(src);
  if (cached) {
    if (cached.complete && cached.naturalWidth > 0) return cached;
    if (onLoad) {
      cached.addEventListener("load", onLoad, { once: true });
    }
    return null;
  }

  const img = new window.Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  if (onLoad) {
    img.addEventListener("load", onLoad, { once: true });
  }
  img.src = src;
  annotationImageCache.set(src, img);
  if (img.complete && img.naturalWidth > 0) return img;
  return null;
}

async function ensureAnnotationImagesLoaded(annotations: PageAnnotation[]) {
  const imageAnns = annotations.filter(
    (a): a is ImageAnnotation => a.kind === "image"
  );
  if (imageAnns.length === 0) return;

  await Promise.all(
    imageAnns.map(
      (ann) =>
        new Promise<void>((resolve) => {
          const existing = annotationImageCache.get(ann.src);
          if (existing && existing.complete) {
            resolve();
            return;
          }
          const img = existing ?? new window.Image();
          img.crossOrigin = "anonymous";
          const finish = () => resolve();
          img.addEventListener("load", finish, { once: true });
          img.addEventListener("error", finish, { once: true });
          if (!existing) {
            img.src = ann.src;
            annotationImageCache.set(ann.src, img);
          }
        })
    )
  );
}

function drawImageAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: ImageAnnotation,
  canvasW: number,
  canvasH: number,
  onImageLoaded?: () => void,
  scaleFactor = 1
) {
  const img = getOrLoadAnnotationImage(ann.src, onImageLoaded);
  if (!img) return;
  const x = ann.position.x * canvasW;
  const y = ann.position.y * canvasH;
  const w = Math.max(2, ann.width * canvasW);
  const h = Math.max(2, ann.height * canvasH);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rotationDeg = ann.rotation ?? 0;
  const flipX = ann.flipX ? -1 : 1;
  const flipY = ann.flipY ? -1 : 1;
  const radius = Math.min(
    Math.min(w, h) / 2,
    ((ann.borderRadius ?? 0) / 100) * Math.min(w, h)
  );
  const borderW = (ann.borderWidth ?? 0) * scaleFactor;
  const brightness = ann.brightness ?? 100;
  const contrast = ann.contrast ?? 100;
  const filters: string[] = [];
  if (brightness !== 100) filters.push(`brightness(${brightness}%)`);
  if (contrast !== 100) filters.push(`contrast(${contrast}%)`);
  if (ann.grayscale) filters.push("grayscale(100%)");

  const isSwapped = rotationDeg === 90 || rotationDeg === 270;
  const drawW = isSwapped ? h : w;
  const drawH = isSwapped ? w : h;

  const traceRoundedBox = () => {
    ctx.beginPath();
    if (radius > 0 && typeof ctx.roundRect === "function") {
      ctx.roundRect(-drawW / 2, -drawH / 2, drawW, drawH, radius);
    } else {
      ctx.rect(-drawW / 2, -drawH / 2, drawW, drawH);
    }
  };

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, ann.opacity ?? 1));
  ctx.translate(cx, cy);
  if (rotationDeg) {
    ctx.rotate((rotationDeg * Math.PI) / 180);
  }

  // Optional soft drop shadow
  if (ann.shadow) {
    ctx.save();
    ctx.shadowColor = "rgba(15, 23, 42, 0.28)";
    ctx.shadowBlur = Math.max(6, 14 * scaleFactor);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(2, 5 * scaleFactor);
    ctx.fillStyle = "rgba(255, 255, 255, 1)";
    traceRoundedBox();
    ctx.fill();
    ctx.restore();
  }

  // Draw clipped image with flip & filters
  ctx.save();
  if (radius > 0) {
    traceRoundedBox();
    ctx.clip();
  }
  ctx.scale(flipX, flipY);
  if (filters.length > 0 && "filter" in ctx) {
    ctx.filter = filters.join(" ");
  }
  const crop = ann.crop;
  if (crop && crop.w > 0 && crop.h > 0) {
    const sx = Math.max(0, Math.min(img.naturalWidth - 1, crop.x * img.naturalWidth));
    const sy = Math.max(0, Math.min(img.naturalHeight - 1, crop.y * img.naturalHeight));
    const sw = Math.max(1, Math.min(img.naturalWidth - sx, crop.w * img.naturalWidth));
    const sh = Math.max(1, Math.min(img.naturalHeight - sy, crop.h * img.naturalHeight));
    ctx.drawImage(img, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  }
  ctx.restore();

  // Optional crisp border
  if (borderW > 0) {
    ctx.strokeStyle = ann.borderColor || "#18181b";
    ctx.lineWidth = Math.max(1, borderW);
    traceRoundedBox();
    ctx.stroke();
  }

  ctx.restore();
}

export function getTextFontCss(fontFamily?: TextAnnotation["fontFamily"]): string {
  return (
    TEXT_FONT_OPTIONS.find((f) => f.value === (fontFamily ?? "sans"))?.cssFamily ??
    TEXT_FONT_OPTIONS[0].cssFamily
  );
}

let sharedMeasureCanvas: HTMLCanvasElement | null = null;

/**
 * Computes the normalized bounding box (0..1) of a text annotation
 * matching how `drawText` renders it onto canvas and into PDF exports.
 */
export function measureTextAnnotationBox(
  ann: TextAnnotation,
  pageWidthPt: number,
  pageHeightPt: number
): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(1, pageWidthPt);
  const safeH = Math.max(1, pageHeightPt);
  const fontSizePt = Math.max(6, ann.size);
  const lineHeightPt = fontSizePt * 1.25;
  const lines = (ann.text || " ").split("\n");
  const hasBg = Boolean(ann.bgColor);
  const padXPt = hasBg ? fontSizePt * 0.42 : 0;
  const padYPt = hasBg ? fontSizePt * 0.24 : 0;

  let maxLineWidthPt = 0;
  if (typeof document !== "undefined") {
    if (!sharedMeasureCanvas) {
      sharedMeasureCanvas = document.createElement("canvas");
    }
    const ctx = sharedMeasureCanvas.getContext("2d");
    if (ctx) {
      ctx.font = `${ann.italic ? "italic " : ""}${ann.bold ? "700 " : "500 "}${fontSizePt}px ${getTextFontCss(ann.fontFamily)}`;
      for (const line of lines) {
        maxLineWidthPt = Math.max(maxLineWidthPt, ctx.measureText(line || " ").width);
      }
    }
  }

  if (maxLineWidthPt <= 0) {
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    maxLineWidthPt = maxChars * fontSizePt * 0.56;
  }

  const boxWidthPt = maxLineWidthPt + padXPt * 2;
  const boxHeightPt = lines.length * lineHeightPt + padYPt * 2;

  return {
    x: ann.position.x,
    y: ann.position.y,
    w: Math.max(0.015, boxWidthPt / safeW),
    h: Math.max(0.015, boxHeightPt / safeH),
  };
}

function applyPenDash(
  ctx: CanvasRenderingContext2D,
  style: PenStyle,
  strokeWidthPx: number
) {
  if (style === "dashed") {
    ctx.setLineDash([strokeWidthPx * 3.2, strokeWidthPx * 2]);
  } else if (style === "dotted") {
    ctx.setLineDash([strokeWidthPx * 0.25, strokeWidthPx * 2.1]);
  } else {
    ctx.setLineDash([]);
  }
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  ann: StrokeAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const pts = ann.points;
  if (pts.length === 0) return;

  const isHighlighter = ann.kind === "highlighter";
  const isMarker = ann.penStyle === "marker" && !isHighlighter;
  const lineWidth = Math.max(
    1,
    ann.size * scaleFactor * (isHighlighter ? 3.2 : isMarker ? 1.8 : 1)
  );

  ctx.save();
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = isMarker ? "butt" : "round";
  ctx.lineJoin = isMarker ? "bevel" : "round";
  ctx.globalAlpha = isHighlighter ? 0.32 : isMarker ? 0.72 : 1;

  if (!isHighlighter && !isMarker) {
    applyPenDash(ctx, ann.penStyle, lineWidth);
  } else {
    ctx.setLineDash([]);
  }

  if (pts.length === 1) {
    const x = pts[0].x * canvasW;
    const y = pts[0].y * canvasH;
    ctx.beginPath();
    ctx.arc(x, y, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x * canvasW, pts[0].y * canvasH);

  for (let i = 1; i < pts.length - 1; i++) {
    const currX = pts[i].x * canvasW;
    const currY = pts[i].y * canvasH;
    const nextX = pts[i + 1].x * canvasW;
    const nextY = pts[i + 1].y * canvasH;
    ctx.quadraticCurveTo(currX, currY, (currX + nextX) / 2, (currY + nextY) / 2);
  }

  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * canvasW, last.y * canvasH);
  ctx.stroke();
  ctx.restore();
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  ann: ShapeAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const x1 = ann.start.x * canvasW;
  const y1 = ann.start.y * canvasH;
  const x2 = ann.end.x * canvasW;
  const y2 = ann.end.y * canvasH;
  const lineWidth = Math.max(1, ann.size * scaleFactor);

  ctx.save();
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  applyPenDash(ctx, ann.penStyle, lineWidth);

  if (ann.kind === "rect") {
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    if (ann.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
    }
    ctx.strokeRect(rx, ry, rw, rh);
  } else if (ann.kind === "ellipse") {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.max(0.5, Math.abs(x2 - x1) / 2);
    const ry = Math.max(0.5, Math.abs(y2 - y1) / 2);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    if (ann.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();
  } else if (ann.kind === "line") {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (ann.kind === "arrow") {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLength = Math.max(lineWidth * 3.8, 10 * scaleFactor);
    const shaftEndX = x2 - Math.cos(angle) * headLength * 0.65;
    const shaftEndY = y2 - Math.sin(angle) * headLength * 0.65;

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLength * Math.cos(angle - Math.PI / 6),
      y2 - headLength * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x2 - headLength * Math.cos(angle + Math.PI / 6),
      y2 - headLength * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawText(
  ctx: CanvasRenderingContext2D,
  ann: TextAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const fontSize = Math.max(6, ann.size * scaleFactor);
  const lineHeight = fontSize * 1.25;
  const x = ann.position.x * canvasW;
  const y = ann.position.y * canvasH;
  const lines = ann.text.split("\n");
  const align = ann.align ?? "left";
  const fontCss = getTextFontCss(ann.fontFamily);
  const hasBg = Boolean(ann.bgColor);
  const padX = hasBg ? fontSize * 0.42 : 0;
  const padY = hasBg ? fontSize * 0.24 : 0;

  ctx.save();
  ctx.font = `${ann.italic ? "italic " : ""}${ann.bold ? "700 " : "500 "}${fontSize}px ${fontCss}`;
  ctx.textBaseline = "top";
  ctx.textAlign = align;

  let maxLineW = 0;
  for (const line of lines) {
    maxLineW = Math.max(maxLineW, ctx.measureText(line || " ").width);
  }

  if (hasBg && ann.bgColor) {
    const boxW = maxLineW + padX * 2;
    const boxH = lines.length * lineHeight + padY * 2;
    const radius = Math.min(fontSize * 0.35, 10 * scaleFactor);
    ctx.fillStyle = ann.bgColor;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, boxW, boxH, radius);
    } else {
      ctx.rect(x, y, boxW, boxH);
    }
    ctx.fill();
  }

  ctx.fillStyle = ann.color;
  const textX =
    align === "center"
      ? x + padX + maxLineW / 2
      : align === "right"
      ? x + padX + maxLineW
      : x + padX;

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], textX, y + padY + i * lineHeight);
  }
  ctx.restore();
}

function drawSymbol(
  ctx: CanvasRenderingContext2D,
  ann: SymbolAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const cx = ann.position.x * canvasW;
  const cy = ann.position.y * canvasH;
  const r = Math.max(6, (ann.size * scaleFactor) / 2);

  ctx.save();
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1.5, r * 0.24);

  switch (ann.symbol) {
    case "check": {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.72, cy + r * 0.05);
      ctx.lineTo(cx - r * 0.18, cy + r * 0.58);
      ctx.lineTo(cx + r * 0.78, cy - r * 0.52);
      ctx.stroke();
      break;
    }
    case "cross": {
      const d = r * 0.65;
      ctx.beginPath();
      ctx.moveTo(cx - d, cy - d);
      ctx.lineTo(cx + d, cy + d);
      ctx.moveTo(cx + d, cy - d);
      ctx.lineTo(cx - d, cy + d);
      ctx.stroke();
      break;
    }
    case "star": {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r * 0.92 : r * 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "dot": {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "triangle": {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.7);
      ctx.lineTo(cx - r * 0.85, cy + r * 0.7);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "arrow_right": {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.8, cy);
      ctx.lineTo(cx + r * 0.45, cy);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.88, cy);
      ctx.lineTo(cx + r * 0.2, cy - r * 0.55);
      ctx.lineTo(cx + r * 0.2, cy + r * 0.55);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case "question":
    case "exclaim": {
      ctx.font = `700 ${r * 1.9}px ui-sans-serif, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ann.symbol === "question" ? "?" : "!", cx, cy + r * 0.06);
      break;
    }
    default: {
      const opt = SYMBOL_OPTIONS.find((s) => s.value === ann.symbol);
      if (opt) {
        ctx.font = `500 ${Math.max(10, r * 2.05)}px "Cambria Math", "STIX Two Math", Georgia, "Times New Roman", serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(opt.glyph, cx, cy + r * 0.04);
      }
      break;
    }
  }

  ctx.restore();
}

function drawTable(
  ctx: CanvasRenderingContext2D,
  ann: TableAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const x = ann.position.x * canvasW;
  const y = ann.position.y * canvasH;
  const w = Math.max(20, ann.width * canvasW);
  const h = Math.max(20, ann.height * canvasH);
  const rows = Math.max(1, ann.rows);
  const cols = Math.max(1, ann.cols);
  const colW = w / cols;
  const rowH = h / rows;
  const borderColor = ann.color || "#334155";
  const textColor = ann.textColor || "#18181b";
  const fontSize = Math.max(7, (ann.fontSize ?? 11) * scaleFactor);
  const lineH = fontSize * 1.25;
  const strokeW = Math.max(0.8, (ann.borderWidth ?? 1) * scaleFactor);
  const padX = Math.max(3, fontSize * 0.45);
  const padY = Math.max(2, fontSize * 0.3);

  ctx.save();
  // Clean solid white base so tables read crisply over images too
  ctx.fillStyle = "rgba(255, 255, 255, 0.96)";
  ctx.fillRect(x, y, w, h);

  // Header row subtle tint
  if (ann.headerRow !== false && rows >= 1) {
    ctx.save();
    ctx.fillStyle = borderColor;
    ctx.globalAlpha = 0.12;
    ctx.fillRect(x, y, w, rowH);
    ctx.restore();
  }

  // Cell text (wrapped & clipped cleanly inside each cell)
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (let r = 0; r < rows; r++) {
    const isHeader = ann.headerRow !== false && r === 0;
    const fontStr = `${isHeader ? "700" : "400"} ${fontSize}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.font = fontStr;
    ctx.fillStyle = textColor;

    for (let c = 0; c < cols; c++) {
      const cellText = (ann.cells[r]?.[c] ?? "").trim();
      if (!cellText) continue;

      const cellX = x + c * colW;
      const cellY = y + r * rowH;
      const maxTextW = Math.max(8, colW - padX * 2);

      // Wrap words cleanly
      const words = cellText.split(/\s+/);
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width <= maxTextW || !line) {
          line = test;
        } else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);

      const maxLines = Math.max(1, Math.floor((rowH - padY * 2) / lineH));
      const shownLines = lines.slice(0, maxLines);
      const blockH = shownLines.length * lineH;
      const startY = cellY + (rowH - blockH) / 2 + lineH / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(cellX + 1, cellY + 1, Math.max(0, colW - 2), Math.max(0, rowH - 2));
      ctx.clip();
      for (let li = 0; li < shownLines.length; li++) {
        ctx.fillText(shownLines[li], cellX + padX, startY + li * lineH);
      }
      ctx.restore();
    }
  }

  // Crisp grid borders
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = strokeW;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  for (let r = 1; r < rows; r++) {
    const ry = y + r * rowH;
    ctx.moveTo(x, ry);
    ctx.lineTo(x + w, ry);
  }
  for (let c = 1; c < cols; c++) {
    const cx = x + c * colW;
    ctx.moveTo(cx, y);
    ctx.lineTo(cx, y + h);
  }
  ctx.stroke();
  ctx.restore();
}

function drawEraseMask(
  ctx: CanvasRenderingContext2D,
  ann: MaskEraseAnnotation,
  canvasW: number,
  canvasH: number,
  scaleFactor: number
) {
  const pts = ann.points;
  if (pts.length === 0) return;

  const lineWidth = Math.max(2, ann.size * scaleFactor);

  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = "rgba(0,0,0,1)";
  ctx.fillStyle = "rgba(0,0,0,1)";
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x * canvasW, pts[0].y * canvasH, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x * canvasW, pts[0].y * canvasH);
  for (let i = 1; i < pts.length - 1; i++) {
    const currX = pts[i].x * canvasW;
    const currY = pts[i].y * canvasH;
    const nextX = pts[i + 1].x * canvasW;
    const nextY = pts[i + 1].y * canvasH;
    ctx.quadraticCurveTo(currX, currY, (currX + nextX) / 2, (currY + nextY) / 2);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * canvasW, last.y * canvasH);
  ctx.stroke();
  ctx.restore();
}

let sharedErasableCanvas: HTMLCanvasElement | null = null;
let sharedObjectScratchCanvas: HTMLCanvasElement | null = null;

function getScratchCanvas(
  kind: "erasable" | "object",
  width: number,
  height: number
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  let canvas = kind === "erasable" ? sharedErasableCanvas : sharedObjectScratchCanvas;
  if (!canvas) {
    canvas = document.createElement("canvas");
    if (kind === "erasable") sharedErasableCanvas = canvas;
    else sharedObjectScratchCanvas = canvas;
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas;
}

function drawWithOptionalMasks(
  targetCtx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  scaleFactor: number,
  eraseMasks: MaskEraseAnnotation[] | undefined,
  drawFn: (ctx: CanvasRenderingContext2D) => void
) {
  if (!eraseMasks || eraseMasks.length === 0) {
    drawFn(targetCtx);
    return;
  }
  const scratchW = targetCtx.canvas.width || canvasW;
  const scratchH = targetCtx.canvas.height || canvasH;
  const scratch = getScratchCanvas("object", scratchW, scratchH);
  const sCtx = scratch?.getContext("2d");
  if (!scratch || !sCtx) {
    drawFn(targetCtx);
    return;
  }
  const activeTransform =
    typeof targetCtx.getTransform === "function"
      ? targetCtx.getTransform()
      : null;
  sCtx.save();
  sCtx.setTransform(1, 0, 0, 1, 0, 0);
  sCtx.clearRect(0, 0, scratchW, scratchH);
  if (activeTransform) {
    sCtx.setTransform(activeTransform);
  }
  drawFn(sCtx);
  for (const mask of eraseMasks) {
    drawEraseMask(sCtx, mask, canvasW, canvasH, scaleFactor);
  }
  sCtx.restore();

  targetCtx.save();
  targetCtx.setTransform(1, 0, 0, 1, 0, 0);
  targetCtx.drawImage(scratch, 0, 0);
  targetCtx.restore();
}

/**
 * Computes the normalized bounding box (0..1) of a shape annotation.
 */
export function getShapeAnnotationBox(
  ann: ShapeAnnotation
): { x: number; y: number; w: number; h: number } {
  const minX = Math.min(ann.start.x, ann.end.x);
  const maxX = Math.max(ann.start.x, ann.end.x);
  const minY = Math.min(ann.start.y, ann.end.y);
  const maxY = Math.max(ann.start.y, ann.end.y);
  return {
    x: minX,
    y: minY,
    w: Math.max(0.02, maxX - minX),
    h: Math.max(0.02, maxY - minY),
  };
}

/**
 * Computes the normalized bounding box (0..1) of a symbol annotation.
 */
export function getSymbolAnnotationBox(
  ann: SymbolAnnotation,
  pageWidthPt: number,
  pageHeightPt: number
): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(1, pageWidthPt);
  const safeH = Math.max(1, pageHeightPt);
  const d = Math.max(12, ann.size);
  const w = Math.max(0.02, d / safeW);
  const h = Math.max(0.02, d / safeH);
  return {
    x: ann.position.x - w / 2,
    y: ann.position.y - h / 2,
    w,
    h,
  };
}

/**
 * Draws all annotations onto a target canvas context.
 * Global `erase_mask` strokes ONLY erase pen strokes, highlighter strokes, and symbols —
 * images, shapes, and text are protected and can only be removed via Delete or their
 * own per-object `eraseMasks`.
 */
export function renderAnnotationsToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  pageWidthPt: number,
  annotations: PageAnnotation[],
  onImageLoaded?: () => void
) {
  if (!annotations.length || pageWidthPt <= 0) return;
  const scaleFactor = canvasW / pageWidthPt;

  const hasGlobalEraseMask = annotations.some((a) => a.kind === "erase_mask");

  const drawSingle = (targetCtx: CanvasRenderingContext2D, ann: PageAnnotation) => {
    if (ann.kind === "pen" || ann.kind === "highlighter") {
      drawStroke(targetCtx, ann, canvasW, canvasH, scaleFactor);
    } else if (ann.kind === "erase_mask") {
      drawEraseMask(targetCtx, ann, canvasW, canvasH, scaleFactor);
    } else if (
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "line" ||
      ann.kind === "arrow"
    ) {
      drawWithOptionalMasks(targetCtx, canvasW, canvasH, scaleFactor, ann.eraseMasks, (c) =>
        drawShape(c, ann, canvasW, canvasH, scaleFactor)
      );
    } else if (ann.kind === "image") {
      drawWithOptionalMasks(targetCtx, canvasW, canvasH, scaleFactor, ann.eraseMasks, (c) =>
        drawImageAnnotation(c, ann, canvasW, canvasH, onImageLoaded, scaleFactor)
      );
    } else if (ann.kind === "table") {
      drawWithOptionalMasks(targetCtx, canvasW, canvasH, scaleFactor, ann.eraseMasks, (c) =>
        drawTable(c, ann, canvasW, canvasH, scaleFactor)
      );
    } else if (ann.kind === "object3d") {
      drawWithOptionalMasks(targetCtx, canvasW, canvasH, scaleFactor, ann.eraseMasks, (c) =>
        drawStem3DObject(c, ann, canvasW, canvasH, scaleFactor)
      );
    } else if (ann.kind === "text") {
      drawText(targetCtx, ann, canvasW, canvasH, scaleFactor);
    } else if (ann.kind === "symbol") {
      drawWithOptionalMasks(targetCtx, canvasW, canvasH, scaleFactor, ann.eraseMasks, (c) =>
        drawSymbol(c, ann, canvasW, canvasH, scaleFactor)
      );
    }
  };

  if (!hasGlobalEraseMask) {
    for (const ann of annotations) {
      drawSingle(ctx, ann);
    }
    return;
  }

  // Two-layer pass so global brush erase ONLY cuts through pen, highlighter, and symbol
  const outW = ctx.canvas.width || canvasW;
  const outH = ctx.canvas.height || canvasH;
  const erasableCanvas = getScratchCanvas("erasable", outW, outH);
  const eCtx = erasableCanvas?.getContext("2d");
  const activeTransform =
    typeof ctx.getTransform === "function" ? ctx.getTransform() : null;

  for (const ann of annotations) {
    if (
      ann.kind === "image" ||
      ann.kind === "table" ||
      ann.kind === "object3d" ||
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "line" ||
      ann.kind === "arrow" ||
      ann.kind === "text"
    ) {
      drawSingle(ctx, ann);
    }
  }

  if (erasableCanvas && eCtx) {
    eCtx.save();
    eCtx.setTransform(1, 0, 0, 1, 0, 0);
    eCtx.clearRect(0, 0, outW, outH);
    if (activeTransform) {
      eCtx.setTransform(activeTransform);
    }
    for (const ann of annotations) {
      if (
        ann.kind === "pen" ||
        ann.kind === "highlighter" ||
        ann.kind === "symbol" ||
        ann.kind === "erase_mask"
      ) {
        drawSingle(eCtx, ann);
      }
    }
    eCtx.restore();

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(erasableCanvas, 0, 0);
    ctx.restore();
  } else {
    for (const ann of annotations) {
      if (ann.kind === "pen" || ann.kind === "highlighter" || ann.kind === "symbol") {
        drawSingle(ctx, ann);
      }
    }
  }
}

/**
 * Renders a page's annotations into a crisp transparent PNG byte array
 * suitable for lossless overlay embedding inside pdf-lib.
 */
export async function renderAnnotationsToPngBytes(
  pageWidthPt: number,
  pageHeightPt: number,
  annotations: PageAnnotation[],
  pixelScale = 2.5
): Promise<Uint8Array> {
  await ensureAnnotationImagesLoaded(annotations);

  const maxDim = 2800;
  const scale = Math.min(
    pixelScale,
    maxDim / Math.max(pageWidthPt, pageHeightPt, 1)
  );
  const canvasW = Math.max(1, Math.round(pageWidthPt * scale));
  const canvasH = Math.max(1, Math.round(pageHeightPt * scale));

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create annotation canvas context.");
  }

  renderAnnotationsToCanvas(ctx, canvasW, canvasH, pageWidthPt, annotations);

  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error("Could not export annotation overlay PNG."));
        return;
      }
      try {
        resolve(new Uint8Array(await blob.arrayBuffer()));
      } catch (err) {
        reject(err);
      }
    }, "image/png");
  });

  canvas.width = 0;
  canvas.height = 0;
  return bytes;
}

function pointToSegmentDistance(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Hit-tests whether normalized pointer `(nx, ny)` touches an annotation
 * (used by the Eraser tool to remove clicked strokes, shapes, text, or symbols).
 */
export function hitTestAnnotation(
  ann: PageAnnotation,
  pt: NormalizedPoint,
  tolerance = 0.025,
  pageWidthPt = 595.28,
  pageHeightPt = 841.89
): boolean {
  if (ann.kind === "erase_mask") {
    return false;
  }

  if (ann.kind === "pen" || ann.kind === "highlighter") {
    const pad = tolerance + (ann.kind === "highlighter" ? 0.015 : 0);
    const pts = ann.points;
    if (pts.length === 1) {
      return Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y) <= pad;
    }
    for (let i = 0; i < pts.length - 1; i++) {
      if (pointToSegmentDistance(pt, pts[i], pts[i + 1]) <= pad) {
        return true;
      }
    }
    return false;
  }

  if (ann.kind === "rect" || ann.kind === "ellipse") {
    const minX = Math.min(ann.start.x, ann.end.x) - tolerance;
    const maxX = Math.max(ann.start.x, ann.end.x) + tolerance;
    const minY = Math.min(ann.start.y, ann.end.y) - tolerance;
    const maxY = Math.max(ann.start.y, ann.end.y) + tolerance;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }

  if (ann.kind === "line" || ann.kind === "arrow") {
    return pointToSegmentDistance(pt, ann.start, ann.end) <= tolerance;
  }

  if (ann.kind === "symbol") {
    return Math.hypot(pt.x - ann.position.x, pt.y - ann.position.y) <= tolerance * 1.8;
  }

  if (ann.kind === "image" || ann.kind === "table" || ann.kind === "object3d") {
    return (
      pt.x >= ann.position.x - tolerance &&
      pt.x <= ann.position.x + ann.width + tolerance &&
      pt.y >= ann.position.y - tolerance &&
      pt.y <= ann.position.y + ann.height + tolerance
    );
  }

  if (ann.kind === "text") {
    const box = measureTextAnnotationBox(ann, pageWidthPt, pageHeightPt);
    return (
      pt.x >= box.x - tolerance &&
      pt.x <= box.x + box.w + tolerance &&
      pt.y >= box.y - tolerance &&
      pt.y <= box.y + box.h + tolerance
    );
  }

  return false;
}

export interface NormalizedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Returns the normalized bounding box (0..1 relative to page) for any selectable annotation.
 */
export function getAnnotationBox(
  ann: PageAnnotation,
  pageWidthPt = 595.28,
  pageHeightPt = 841.89
): NormalizedBox | null {
  if (ann.kind === "erase_mask") return null;

  if (ann.kind === "pen" || ann.kind === "highlighter") {
    if (ann.points.length === 0) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of ann.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const padX = Math.max(0.008, (ann.size * (ann.kind === "highlighter" ? 1.6 : 0.6)) / Math.max(1, pageWidthPt));
    const padY = Math.max(0.008, (ann.size * (ann.kind === "highlighter" ? 1.6 : 0.6)) / Math.max(1, pageHeightPt));
    return {
      x: minX - padX,
      y: minY - padY,
      w: Math.max(0.016, maxX - minX + padX * 2),
      h: Math.max(0.016, maxY - minY + padY * 2),
    };
  }

  if (
    ann.kind === "rect" ||
    ann.kind === "ellipse" ||
    ann.kind === "line" ||
    ann.kind === "arrow"
  ) {
    return getShapeAnnotationBox(ann);
  }

  if (ann.kind === "symbol") {
    return getSymbolAnnotationBox(ann, pageWidthPt, pageHeightPt);
  }

  if (ann.kind === "text") {
    return measureTextAnnotationBox(ann, pageWidthPt, pageHeightPt);
  }

  if (ann.kind === "image" || ann.kind === "table" || ann.kind === "object3d") {
    return {
      x: ann.position.x,
      y: ann.position.y,
      w: ann.width,
      h: ann.height,
    };
  }

  return null;
}

/**
 * Computes the union bounding box around one or more annotations.
 */
export function getCombinedAnnotationsBox(
  anns: PageAnnotation[],
  pageWidthPt = 595.28,
  pageHeightPt = 841.89
): NormalizedBox | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const ann of anns) {
    const b = getAnnotationBox(ann, pageWidthPt, pageHeightPt);
    if (!b) continue;
    found = true;
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }

  if (!found) return null;
  return {
    x: minX,
    y: minY,
    w: Math.max(0.015, maxX - minX),
    h: Math.max(0.015, maxY - minY),
  };
}

export function boxesIntersect(a: NormalizedBox, b: NormalizedBox): boolean {
  return (
    a.x <= b.x + b.w &&
    a.x + a.w >= b.x &&
    a.y <= b.y + b.h &&
    a.y + a.h >= b.y
  );
}

/**
 * Ray-casting point-in-polygon check for free-form lasso selection.
 */
export function isPointInPolygon(
  pt: NormalizedPoint,
  polygon: NormalizedPoint[]
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Checks whether an annotation falls inside a drawn free-form lasso polygon.
 */
export function annotationMatchesLasso(
  ann: PageAnnotation,
  polygon: NormalizedPoint[],
  pageWidthPt = 595.28,
  pageHeightPt = 841.89
): boolean {
  if (polygon.length < 3 || ann.kind === "erase_mask") return false;
  if (ann.kind === "pen" || ann.kind === "highlighter") {
    if (ann.points.some((p) => isPointInPolygon(p, polygon))) return true;
  }
  const box = getAnnotationBox(ann, pageWidthPt, pageHeightPt);
  if (!box) return false;
  const samplePoints: NormalizedPoint[] = [
    { x: box.x + box.w / 2, y: box.y + box.h / 2 },
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
    { x: box.x, y: box.y + box.h },
    { x: box.x + box.w, y: box.y + box.h },
  ];
  return samplePoints.some((p) => isPointInPolygon(p, polygon));
}

function mapPointBetweenBoxes(
  p: NormalizedPoint,
  fromBox: NormalizedBox,
  toBox: NormalizedBox
): NormalizedPoint {
  const sx = toBox.w / Math.max(0.001, fromBox.w);
  const sy = toBox.h / Math.max(0.001, fromBox.h);
  return {
    x: toBox.x + (p.x - fromBox.x) * sx,
    y: toBox.y + (p.y - fromBox.y) * sy,
  };
}

function mapEraseMasksBetweenBoxes(
  masks: MaskEraseAnnotation[] | undefined,
  fromBox: NormalizedBox,
  toBox: NormalizedBox
): MaskEraseAnnotation[] | undefined {
  if (!masks || masks.length === 0) return masks;
  const avgScale = (toBox.w / Math.max(0.001, fromBox.w) + toBox.h / Math.max(0.001, fromBox.h)) / 2;
  return masks.map((m) => ({
    ...m,
    size: Math.max(2, m.size * avgScale),
    points: m.points.map((p) => mapPointBetweenBoxes(p, fromBox, toBox)),
  }));
}

/**
 * Translates and freely scales any annotation from its snapshot group box into `toBox`.
 */
export function transformAnnotationFromGroup(
  origAnn: PageAnnotation,
  fromBox: NormalizedBox,
  toBox: NormalizedBox
): PageAnnotation {
  const sx = toBox.w / Math.max(0.001, fromBox.w);
  const sy = toBox.h / Math.max(0.001, fromBox.h);
  const avgScale = (sx + sy) / 2;

  if (origAnn.kind === "pen" || origAnn.kind === "highlighter") {
    return {
      ...origAnn,
      size: Math.max(1, Math.min(48, origAnn.size * avgScale)),
      points: origAnn.points.map((p) => mapPointBetweenBoxes(p, fromBox, toBox)),
    };
  }

  if (
    origAnn.kind === "rect" ||
    origAnn.kind === "ellipse" ||
    origAnn.kind === "line" ||
    origAnn.kind === "arrow"
  ) {
    return {
      ...origAnn,
      start: mapPointBetweenBoxes(origAnn.start, fromBox, toBox),
      end: mapPointBetweenBoxes(origAnn.end, fromBox, toBox),
      eraseMasks: mapEraseMasksBetweenBoxes(origAnn.eraseMasks, fromBox, toBox),
    };
  }

  if (origAnn.kind === "symbol") {
    return {
      ...origAnn,
      position: mapPointBetweenBoxes(origAnn.position, fromBox, toBox),
      size: Math.max(12, Math.min(180, origAnn.size * avgScale)),
      eraseMasks: mapEraseMasksBetweenBoxes(origAnn.eraseMasks, fromBox, toBox),
    };
  }

  if (origAnn.kind === "text") {
    return {
      ...origAnn,
      position: mapPointBetweenBoxes(origAnn.position, fromBox, toBox),
      size: Math.max(8, Math.min(140, origAnn.size * avgScale)),
    };
  }

  if (origAnn.kind === "image" || origAnn.kind === "table" || origAnn.kind === "object3d") {
    return {
      ...origAnn,
      position: mapPointBetweenBoxes(origAnn.position, fromBox, toBox),
      width: Math.max(0.02, origAnn.width * sx),
      height: Math.max(0.02, origAnn.height * sy),
      eraseMasks: mapEraseMasksBetweenBoxes(origAnn.eraseMasks, fromBox, toBox),
    };
  }

  return origAnn;
}
