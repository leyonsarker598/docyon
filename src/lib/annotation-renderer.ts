import type {
  MaskEraseAnnotation,
  NormalizedPoint,
  PageAnnotation,
  PenStyle,
  ShapeAnnotation,
  StrokeAnnotation,
  SymbolAnnotation,
  TextAnnotation,
} from "@/types/annotations";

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

  ctx.save();
  ctx.fillStyle = ann.color;
  ctx.font = `${ann.italic ? "italic " : ""}${ann.bold ? "700 " : "500 "}${fontSize}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  ctx.textBaseline = "top";

  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineHeight);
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
  }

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

/**
 * Draws all annotations onto a target canvas context.
 * `pageWidthPt` defines the scale factor between PDF points and canvas pixels.
 */
export function renderAnnotationsToCanvas(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  pageWidthPt: number,
  annotations: PageAnnotation[]
) {
  if (!annotations.length || pageWidthPt <= 0) return;
  const scaleFactor = canvasW / pageWidthPt;

  for (const ann of annotations) {
    if (ann.kind === "pen" || ann.kind === "highlighter") {
      drawStroke(ctx, ann, canvasW, canvasH, scaleFactor);
    } else if (ann.kind === "erase_mask") {
      drawEraseMask(ctx, ann, canvasW, canvasH, scaleFactor);
    } else if (
      ann.kind === "rect" ||
      ann.kind === "ellipse" ||
      ann.kind === "line" ||
      ann.kind === "arrow"
    ) {
      drawShape(ctx, ann, canvasW, canvasH, scaleFactor);
    } else if (ann.kind === "text") {
      drawText(ctx, ann, canvasW, canvasH, scaleFactor);
    } else if (ann.kind === "symbol") {
      drawSymbol(ctx, ann, canvasW, canvasH, scaleFactor);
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
  tolerance = 0.025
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

  if (ann.kind === "text") {
    const lines = ann.text.split("\n");
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const approxW = Math.min(0.8, maxChars * 0.012 + 0.04);
    const approxH = lines.length * 0.028 + 0.02;
    return (
      pt.x >= ann.position.x - tolerance &&
      pt.x <= ann.position.x + approxW + tolerance &&
      pt.y >= ann.position.y - tolerance &&
      pt.y <= ann.position.y + approxH + tolerance
    );
  }

  return false;
}
