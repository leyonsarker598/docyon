import {
  PDFDocument,
  StandardFonts,
  clip,
  degrees,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  type PDFFont,
  type PDFImage,
} from "pdf-lib";
import {
  DEFAULT_CAPTION_STYLE,
  DEFAULT_PDF_EDIT_SETTINGS,
  type CaptionStyle,
  type ImageRotation,
  type PdfEditSettings,
  type PdfGenerationProgress,
  type PdfGenerationResult,
  type SelectedImage,
} from "@/types/image";
import { normalizePdfFilename } from "./filename";
import { renderAnnotationsToPngBytes } from "./annotation-renderer";
import {
  getJpegExifOrientation,
  getPngExifOrientation,
  resolveSupportedMimeType,
} from "./image-validation";
import type { AnnotationsByImageId } from "@/types/annotations";

/** Parses a #RRGGBB or #RGB hex color string into pdf-lib rgb() */
function hexToPdfRgb(hex: string) {
  const cleaned = hex.trim().replace(/^#/, "");
  let r = 1;
  let g = 1;
  let b = 1;
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16) / 255;
    g = parseInt(cleaned.slice(2, 4), 16) / 255;
    b = parseInt(cleaned.slice(4, 6), 16) / 255;
  } else if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16) / 255;
    g = parseInt(cleaned[1] + cleaned[1], 16) / 255;
    b = parseInt(cleaned[2] + cleaned[2], 16) / 255;
  }
  return rgb(r, g, b);
}

/** Standard A4 dimensions in PDF points (210 mm × 297 mm) */
export const A4_WIDTH_PT = 595.28;
export const A4_HEIGHT_PT = 841.89;

/** Standard US Letter dimensions in PDF points (8.5 in × 11 in) */
export const LETTER_WIDTH_PT = 612;
export const LETTER_HEIGHT_PT = 792;

export interface FitRect {
  pageWidth: number;
  pageHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Calculates auto-oriented A4 page size and centered contain-fit rectangle.
 * Guarantees no distortion, no cropping, and no boundary overflow.
 */
export function calculateA4ContainFit(
  imgWidth: number,
  imgHeight: number,
  margin: number = DEFAULT_PAGE_MARGIN_PT
): FitRect {
  return calculatePageFit(imgWidth, imgHeight, {
    ...DEFAULT_PDF_EDIT_SETTINGS,
    marginPt: margin,
  });
}

/** Consistent default margin on all four sides (~8.5 mm / 0.33 in) */
export const DEFAULT_PAGE_MARGIN_PT = 24;

/** Vertical gap between image edge and caption block */
const CAPTION_GAP_PT = 8;

/** High-quality JPEG re-encode quality used only when canvas conversion is necessary */
const CANVAS_JPEG_QUALITY = 0.95;

/** Picks the exact built-in PDF standard font matching family, bold, and italic */
function getCaptionFontKey(style: CaptionStyle): StandardFonts {
  if (style.fontFamily === "helvetica") {
    if (style.bold && style.italic) return StandardFonts.HelveticaBoldOblique;
    if (style.bold) return StandardFonts.HelveticaBold;
    if (style.italic) return StandardFonts.HelveticaOblique;
    return StandardFonts.Helvetica;
  }
  if (style.fontFamily === "courier") {
    if (style.bold && style.italic) return StandardFonts.CourierBoldOblique;
    if (style.bold) return StandardFonts.CourierBold;
    if (style.italic) return StandardFonts.CourierOblique;
    return StandardFonts.Courier;
  }
  if (style.bold && style.italic) return StandardFonts.TimesRomanBoldItalic;
  if (style.bold) return StandardFonts.TimesRomanBold;
  if (style.italic) return StandardFonts.TimesRomanItalic;
  return StandardFonts.TimesRoman;
}

/** Filters characters unsupported by PDF WinAnsi encoding so rendering never crashes */
function sanitizeForWinAnsi(text: string, font: PDFFont): string {
  let safe = "";
  for (const ch of text) {
    if (ch === "\n") {
      safe += ch;
      continue;
    }
    try {
      font.encodeText(ch);
      safe += ch;
    } catch {
      // Skip unsupported glyph cleanly (e.g. emojis outside WinAnsi)
    }
  }
  return safe;
}

/**
 * Word-wraps text cleanly to fit within maxWidth points using actual font metrics.
 * Handles explicit newlines and breaks overly long single words safely.
 */
function wrapCaptionText(
  rawText: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const sanitized = sanitizeForWinAnsi(rawText.replace(/\r\n/g, "\n"), font).trim();
  if (!sanitized) return [];

  const paragraphs = sanitized.split("\n");
  const lines: string[] = [];
  const safeMaxWidth = Math.max(24, maxWidth);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = "";

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= safeMaxWidth) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        lines.push(currentLine);
        currentLine = "";
      }

      // Word itself fits on an empty line
      if (font.widthOfTextAtSize(word, fontSize) <= safeMaxWidth) {
        currentLine = word;
      } else {
        // Hard-break an extra-long word so it never overflows the page edge
        let chunk = "";
        for (const ch of word) {
          const test = chunk + ch;
          if (chunk && font.widthOfTextAtSize(test, fontSize) > safeMaxWidth) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk = test;
          }
        }
        currentLine = chunk;
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

/**
 * Resolves exact PDF page dimensions in points for A4, US Letter, or custom aspect ratios (e.g. 16:4).
 * When pageSize === "ratio" and orientationOverride is "auto" (undefined), preserves the exact W:H entered.
 */
export function resolveFixedPageDimensions(
  settings: PdfEditSettings,
  orientationOverride?: "portrait" | "landscape"
): { pageWidth: number; pageHeight: number } {
  if (settings.pageSize === "ratio") {
    const rw =
      Number.isFinite(settings.customRatio?.width) && settings.customRatio.width > 0
        ? settings.customRatio.width
        : 16;
    const rh =
      Number.isFinite(settings.customRatio?.height) && settings.customRatio.height > 0
        ? settings.customRatio.height
        : 9;

    const shortEdge = Math.min(rw, rh);
    const longEdge = Math.max(rw, rh);

    let effW = rw;
    let effH = rh;
    if (orientationOverride === "portrait") {
      effW = shortEdge;
      effH = longEdge;
    } else if (orientationOverride === "landscape") {
      effW = longEdge;
      effH = shortEdge;
    }

    const scale = A4_HEIGHT_PT / Math.max(effW, effH);
    return {
      pageWidth: effW * scale,
      pageHeight: effH * scale,
    };
  }

  const baseW = settings.pageSize === "letter" ? LETTER_WIDTH_PT : A4_WIDTH_PT;
  const baseH = settings.pageSize === "letter" ? LETTER_HEIGHT_PT : A4_HEIGHT_PT;
  const isLandscape = orientationOverride === "landscape";
  return {
    pageWidth: isLandscape ? baseH : baseW,
    pageHeight: isLandscape ? baseW : baseH,
  };
}

/**
 * Calculates page dimensions and centered contain/cover placement rectangle
 * for A4, US Letter, Fit-to-Image, or custom ratio pages, reserving clean vertical room
 * for optional page numbers and top/bottom captions.
 */
export function calculatePageFit(
  visualWidth: number,
  visualHeight: number,
  settings: PdfEditSettings,
  captionReserve: { top: number; bottom: number } = { top: 0, bottom: 0 },
  imageScalePercent?: number
): FitRect {
  const margin = Math.max(0, settings.marginPt);
  const footerReserve = settings.pageNumbers ? Math.max(18, margin < 16 ? 20 : 0) : 0;
  const topMargin = margin + Math.max(0, captionReserve.top);
  const bottomMargin = margin + footerReserve + Math.max(0, captionReserve.bottom);

  const rawPercent =
    typeof imageScalePercent === "number"
      ? imageScalePercent
      : settings.imageScale ?? 100;
  const scaleFactor =
    Math.min(100, Math.max(25, Number.isFinite(rawPercent) ? rawPercent : 100)) /
    100;

  let pageWidth: number;
  let pageHeight: number;

  if (settings.pageSize === "fit") {
    const maxEdgePt = 841.89;
    const baseScale = maxEdgePt / Math.max(visualWidth, visualHeight);
    const fullImgPtW = visualWidth * baseScale;
    const fullImgPtH = visualHeight * baseScale;
    pageWidth = fullImgPtW + margin * 2;
    pageHeight = fullImgPtH + topMargin + bottomMargin;

    const scaledW = fullImgPtW * scaleFactor;
    const scaledH = fullImgPtH * scaleFactor;

    return {
      pageWidth,
      pageHeight,
      x: margin + (fullImgPtW - scaledW) / 2,
      y: bottomMargin + (fullImgPtH - scaledH) / 2,
      width: scaledW,
      height: scaledH,
    };
  }

  if (settings.pageSize === "ratio") {
    const orientOverride =
      settings.orientation === "portrait"
        ? "portrait"
        : settings.orientation === "landscape"
        ? "landscape"
        : undefined;
    const dims = resolveFixedPageDimensions(settings, orientOverride);
    pageWidth = dims.pageWidth;
    pageHeight = dims.pageHeight;
  } else {
    const isLandscape =
      settings.orientation === "landscape"
        ? true
        : settings.orientation === "portrait"
        ? false
        : visualWidth > visualHeight;
    const dims = resolveFixedPageDimensions(
      settings,
      isLandscape ? "landscape" : "portrait"
    );
    pageWidth = dims.pageWidth;
    pageHeight = dims.pageHeight;
  }

  const printableWidth = Math.max(1, pageWidth - margin * 2);
  const printableHeight = Math.max(1, pageHeight - topMargin - bottomMargin);

  const baseScale =
    settings.fitMode === "cover"
      ? Math.max(printableWidth / visualWidth, printableHeight / visualHeight)
      : Math.min(printableWidth / visualWidth, printableHeight / visualHeight);

  const width = visualWidth * baseScale * scaleFactor;
  const height = visualHeight * baseScale * scaleFactor;

  const x = margin + (printableWidth - width) / 2;
  const y = bottomMargin + (printableHeight - height) / 2;

  return { pageWidth, pageHeight, x, y, width, height };
}

/**
 * Computes exact pdf-lib drawImage coordinates for clockwise rotation (0, 90, 180, 270)
 * so the rotated visual bounding box occupies [boxX, boxX + boxW] × [boxY, boxY + boxH].
 */
function getRotatedDrawParams(
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  rotationCW: ImageRotation
): { x: number; y: number; width: number; height: number; rotateDeg: number } {
  const cx = boxX + boxW / 2;
  const cy = boxY + boxH / 2;

  switch (rotationCW) {
    case 90:
      // Visual box (boxW × boxH) holds unrotated image (width = boxH, height = boxW)
      return {
        x: cx - boxW / 2,
        y: cy + boxH / 2,
        width: boxH,
        height: boxW,
        rotateDeg: -90,
      };
    case 180:
      return {
        x: cx + boxW / 2,
        y: cy + boxH / 2,
        width: boxW,
        height: boxH,
        rotateDeg: 180,
      };
    case 270:
      return {
        x: cx + boxW / 2,
        y: cy - boxH / 2,
        width: boxH,
        height: boxW,
        rotateDeg: 90,
      };
    case 0:
    default:
      return {
        x: boxX,
        y: boxY,
        width: boxW,
        height: boxH,
        rotateDeg: 0,
      };
  }
}

/**
 * Detects whether a canvas has any non-opaque pixel (alpha < 250).
 * Scans in lightweight horizontal strips so large images stay memory-efficient.
 */
function canvasHasTransparency(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    const stripHeight = 64;
    for (let y = 0; y < height; y += stripHeight) {
      const h = Math.min(stripHeight, height - y);
      const { data } = ctx.getImageData(0, y, width, h);
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image."));
    };
    img.src = url;
  });
}

function canvasToBytes(
  canvas: HTMLCanvasElement,
  mimeType: "image/jpeg" | "image/png",
  quality?: number
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) {
          reject(new Error("Failed to encode image canvas."));
          return;
        }
        try {
          const buf = await blob.arrayBuffer();
          resolve(new Uint8Array(buf));
        } catch (err) {
          reject(err);
        }
      },
      mimeType,
      quality
    );
  });
}

/**
 * Decodes an image through Canvas with EXIF orientation and optional grayscale filter applied.
 */
async function rasterizeOrientedImage(
  file: File,
  preferredFormat: "image/jpeg" | "image/png" | "auto",
  grayscale: boolean
): Promise<{ bytes: Uint8Array; format: "jpeg" | "png" }> {
  let width = 0;
  let height = 0;
  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;

  try {
    if (typeof createImageBitmap === "function") {
      try {
        bitmap = await createImageBitmap(file, {
          imageOrientation: "from-image",
        });
        width = bitmap.width;
        height = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      imgEl = await loadImageElement(file);
      width = imgEl.naturalWidth;
      height = imgEl.naturalHeight;
    }

    if (width <= 0 || height <= 0) {
      throw new Error("Image has invalid dimensions (0×0).");
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize browser canvas context.");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (preferredFormat === "image/jpeg") {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
    }

    const supportsCssFilter =
      typeof (ctx as { filter?: unknown }).filter === "string";

    if (grayscale && supportsCssFilter) {
      ctx.filter = "grayscale(100%)";
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, width, height);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, width, height);
    }

    if (grayscale && !supportsCssFilter) {
      // Manual luminance fallback for older Canvas implementations
      const stripHeight = 64;
      for (let y = 0; y < height; y += stripHeight) {
        const h = Math.min(stripHeight, height - y);
        const imgData = ctx.getImageData(0, y, width, h);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          d[i] = lum;
          d[i + 1] = lum;
          d[i + 2] = lum;
        }
        ctx.putImageData(imgData, 0, y);
      }
    }

    let outputMime: "image/jpeg" | "image/png";
    if (preferredFormat === "image/png") {
      outputMime = "image/png";
    } else if (preferredFormat === "image/jpeg") {
      outputMime = "image/jpeg";
    } else {
      outputMime = canvasHasTransparency(ctx, width, height)
        ? "image/png"
        : "image/jpeg";
    }

    const bytes = await canvasToBytes(
      canvas,
      outputMime,
      outputMime === "image/jpeg" ? CANVAS_JPEG_QUALITY : undefined
    );

    canvas.width = 0;
    canvas.height = 0;

    return {
      bytes,
      format: outputMime === "image/png" ? "png" : "jpeg",
    };
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
}

async function embedImageLosslessFirst(
  pdfDoc: PDFDocument,
  image: SelectedImage,
  grayscale: boolean
): Promise<PDFImage> {
  const sourceFile =
    image.useBgRemoved && image.bgRemovedFile ? image.bgRemovedFile : image.file;
  const mime = resolveSupportedMimeType(sourceFile) ?? image.mimeType;

  // Fast lossless path for color JPEG and PNG with default EXIF orientation
  if (!grayscale && (mime === "image/jpeg" || mime === "image/png")) {
    const buffer = await sourceFile.arrayBuffer();
    const orientation =
      mime === "image/jpeg"
        ? getJpegExifOrientation(buffer)
        : getPngExifOrientation(buffer);

    if (orientation === 1) {
      try {
        return mime === "image/jpeg"
          ? await pdfDoc.embedJpg(buffer)
          : await pdfDoc.embedPng(buffer);
      } catch {
        // Fall through to canvas decoding
      }
    }

    const preferred = mime === "image/png" ? "image/png" : "image/jpeg";
    const rasterized = await rasterizeOrientedImage(sourceFile, preferred, false);
    return rasterized.format === "png"
      ? pdfDoc.embedPng(rasterized.bytes)
      : pdfDoc.embedJpg(rasterized.bytes);
  }

  // WEBP, grayscale, or fallback path
  const preferred =
    mime === "image/png"
      ? "image/png"
      : mime === "image/jpeg"
      ? "image/jpeg"
      : "auto";
  const rasterized = await rasterizeOrientedImage(sourceFile, preferred, grayscale);
  return rasterized.format === "png"
    ? pdfDoc.embedPng(rasterized.bytes)
    : pdfDoc.embedJpg(rasterized.bytes);
}

function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface GeneratePdfOptions {
  images: SelectedImage[];
  filename: string;
  marginPt?: number;
  settings?: PdfEditSettings;
  annotationsByImageId?: AnnotationsByImageId;
  onProgress?: (progress: PdfGenerationProgress) => void;
}

/**
 * Generates a single PDF client-side where each page holds one image,
 * honoring page size, orientation, margins, contain/cover fit, per-image rotation,
 * optional grayscale conversion, captions, page numbers, and freehand/shape/text annotations.
 */
export async function generatePdfFromImages({
  images,
  filename,
  marginPt,
  settings,
  annotationsByImageId,
  onProgress,
}: GeneratePdfOptions): Promise<PdfGenerationResult> {
  if (!images.length) {
    throw new Error("Please select at least one image before generating a PDF.");
  }

  const effectiveSettings: PdfEditSettings = {
    ...DEFAULT_PDF_EDIT_SETTINGS,
    ...settings,
    captionStyle: {
      ...DEFAULT_CAPTION_STYLE,
      ...(settings?.captionStyle ?? {}),
    },
    ...(typeof marginPt === "number" ? { marginPt } : {}),
  };

  const captionStyle = effectiveSettings.captionStyle;
  const captionFontSize = Math.min(
    48,
    Math.max(6, Number.isFinite(captionStyle.fontSize) ? captionStyle.fontSize : 12)
  );
  const captionLineHeight = captionFontSize * 1.3;

  const finalFilename = normalizePdfFilename(filename);
  const total = images.length;

  onProgress?.({
    current: 0,
    total,
    percent: 2,
    currentFileName: images[0].name,
    stage: "preparing",
  });

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(finalFilename.replace(/\.pdf$/i, ""));
  pdfDoc.setCreator("DocYon");
  pdfDoc.setProducer("DocYon (pdf-lib)");
  pdfDoc.setCreationDate(new Date());

  const pageNumberFont = effectiveSettings.pageNumbers
    ? await pdfDoc.embedFont(StandardFonts.Helvetica)
    : null;

  const hasAnyCaption = images.some((img) => Boolean(img.caption?.trim()));
  const captionFont = hasAnyCaption
    ? await pdfDoc.embedFont(getCaptionFontKey(captionStyle))
    : null;

  const skippedFiles: Array<{ name: string; reason: string }> = [];
  const addedPagesList: Array<{ pageWidth: number; pageHeight: number }> = [];

  for (let i = 0; i < total; i++) {
    const item = images[i];
    const progressPercent = Math.round(5 + (i / total) * 85);

    onProgress?.({
      current: i + 1,
      total,
      percent: progressPercent,
      currentFileName: item.name,
      stage: "processing",
    });

    await yieldToBrowser();

    try {
      const margin = Math.max(0, effectiveSettings.marginPt);
      const rawCaption = item.caption?.trim() ?? "";

      // Handle blank pages directly (no image bytes required)
      if (item.itemType === "blank") {
        const bgHex = item.pageBgColor || "#f6fdf9";
        const blankOrient = item.pageOrientation
          ? item.pageOrientation
          : effectiveSettings.pageSize === "ratio" &&
            effectiveSettings.orientation === "auto"
          ? undefined
          : effectiveSettings.orientation === "landscape"
          ? "landscape"
          : "portrait";
        const { pageWidth, pageHeight } = resolveFixedPageDimensions(
          effectiveSettings,
          blankOrient
        );
        const page = pdfDoc.addPage([pageWidth, pageHeight]);

        page.drawRectangle({
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
          color: hexToPdfRgb(bgHex),
        });

        if (captionFont && rawCaption) {
          const textMaxWidth = Math.max(48, pageWidth - margin * 2);
          const lines = wrapCaptionText(
            rawCaption,
            captionFont,
            captionFontSize,
            textMaxWidth
          );
          if (lines.length > 0) {
            const ascenderOffset = captionFontSize * 0.78;
            const footerReserve = effectiveSettings.pageNumbers
              ? Math.max(18, margin < 16 ? 20 : 0)
              : 0;
            const firstLineBaselineY =
              captionStyle.position === "top"
                ? pageHeight - margin - ascenderOffset
                : margin +
                  footerReserve +
                  lines.length * captionLineHeight -
                  ascenderOffset;

            for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
              const line = lines[lineIdx];
              if (!line) continue;
              const lineWidth = captionFont.widthOfTextAtSize(
                line,
                captionFontSize
              );
              let lineX = margin;
              if (captionStyle.align === "center") {
                lineX = margin + (textMaxWidth - lineWidth) / 2;
              } else if (captionStyle.align === "right") {
                lineX = margin + textMaxWidth - lineWidth;
              }
              page.drawText(line, {
                x: lineX,
                y: firstLineBaselineY - lineIdx * captionLineHeight,
                size: captionFontSize,
                font: captionFont,
                color: rgb(0.12, 0.12, 0.14),
              });
            }
          }
        }

        const pageAnnotations = annotationsByImageId?.[item.id];
        if (pageAnnotations && pageAnnotations.length > 0) {
          const overlayPngBytes = await renderAnnotationsToPngBytes(
            pageWidth,
            pageHeight,
            pageAnnotations,
            2.5
          );
          const overlayImage = await pdfDoc.embedPng(overlayPngBytes);
          page.drawImage(overlayImage, {
            x: 0,
            y: 0,
            width: pageWidth,
            height: pageHeight,
          });
        }

        addedPagesList.push({ pageWidth, pageHeight });
        continue;
      }

      const embedded = await embedImageLosslessFirst(
        pdfDoc,
        item,
        effectiveSettings.grayscale
      );
      const { width: rawW, height: rawH } = embedded.scale(1);

      if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) {
        throw new Error("Image dimensions could not be read.");
      }

      const rotationCW: ImageRotation = item.rotation ?? 0;
      const swapsDimensions = rotationCW === 90 || rotationCW === 270;
      const visualW = swapsDimensions ? rawH : rawW;
      const visualH = swapsDimensions ? rawW : rawH;

      // Measure & wrap caption using the exact printable width for this page
      let captionLines: string[] = [];
      let captionReserve = { top: 0, bottom: 0 };

      if (captionFont && rawCaption) {
        const preliminaryFit = calculatePageFit(visualW, visualH, effectiveSettings);
        const textMaxWidth = Math.max(
          48,
          preliminaryFit.pageWidth - margin * 2
        );
        captionLines = wrapCaptionText(
          rawCaption,
          captionFont,
          captionFontSize,
          textMaxWidth
        );
        if (captionLines.length > 0) {
          const blockHeight = captionLines.length * captionLineHeight + CAPTION_GAP_PT;
          captionReserve =
            captionStyle.position === "top"
              ? { top: blockHeight, bottom: 0 }
              : { top: 0, bottom: blockHeight };
        }
      }

      const itemScalePercent =
        typeof item.scale === "number" ? item.scale : effectiveSettings.imageScale;

      const fit = calculatePageFit(
        visualW,
        visualH,
        effectiveSettings,
        captionReserve,
        itemScalePercent
      );
      const page = pdfDoc.addPage([fit.pageWidth, fit.pageHeight]);
      const drawParams = getRotatedDrawParams(
        fit.x,
        fit.y,
        fit.width,
        fit.height,
        rotationCW
      );

      if (effectiveSettings.fitMode === "cover" && effectiveSettings.pageSize !== "fit") {
        const footerReserve = effectiveSettings.pageNumbers
          ? Math.max(18, margin < 16 ? 20 : 0)
          : 0;
        const clipY = margin + footerReserve + captionReserve.bottom;
        const clipW = Math.max(1, fit.pageWidth - margin * 2);
        const clipH = Math.max(1, fit.pageHeight - margin - captionReserve.top - clipY);

        page.pushOperators(
          pushGraphicsState(),
          rectangle(margin, clipY, clipW, clipH),
          clip(),
          endPath()
        );
        page.drawImage(embedded, {
          x: drawParams.x,
          y: drawParams.y,
          width: drawParams.width,
          height: drawParams.height,
          rotate: degrees(drawParams.rotateDeg),
        });
        page.pushOperators(popGraphicsState());
      } else {
        page.drawImage(embedded, {
          x: drawParams.x,
          y: drawParams.y,
          width: drawParams.width,
          height: drawParams.height,
          rotate: degrees(drawParams.rotateDeg),
        });
      }

      // Draw Times New Roman caption cleanly anchored to the top or bottom of the picture
      if (captionFont && captionLines.length > 0) {
        const textAreaWidth = Math.max(1, fit.pageWidth - margin * 2);
        const ascenderOffset = captionFontSize * 0.78;
        const blockTextHeight = captionLines.length * captionLineHeight;

        const firstLineBaselineY =
          captionStyle.position === "top"
            ? fit.y + fit.height + CAPTION_GAP_PT + blockTextHeight - ascenderOffset
            : fit.y - CAPTION_GAP_PT - ascenderOffset;

        for (let lineIdx = 0; lineIdx < captionLines.length; lineIdx++) {
          const line = captionLines[lineIdx];
          if (!line) continue;
          const lineWidth = captionFont.widthOfTextAtSize(line, captionFontSize);
          let lineX = margin;
          if (captionStyle.align === "center") {
            lineX = margin + (textAreaWidth - lineWidth) / 2;
          } else if (captionStyle.align === "right") {
            lineX = margin + textAreaWidth - lineWidth;
          }
          const lineY = firstLineBaselineY - lineIdx * captionLineHeight;

          page.drawText(line, {
            x: lineX,
            y: lineY,
            size: captionFontSize,
            font: captionFont,
            color: rgb(0.12, 0.12, 0.14),
          });
        }
      }

      // Embed high-DPI transparent annotation overlay if this page has drawings/text/shapes/symbols
      const pageAnnotations = annotationsByImageId?.[item.id];
      if (pageAnnotations && pageAnnotations.length > 0) {
        const overlayPngBytes = await renderAnnotationsToPngBytes(
          fit.pageWidth,
          fit.pageHeight,
          pageAnnotations,
          2.5
        );
        const overlayImage = await pdfDoc.embedPng(overlayPngBytes);
        page.drawImage(overlayImage, {
          x: 0,
          y: 0,
          width: fit.pageWidth,
          height: fit.pageHeight,
        });
      }

      addedPagesList.push({
        pageWidth: fit.pageWidth,
        pageHeight: fit.pageHeight,
      });
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Failed to process image.";
      skippedFiles.push({ name: item.name, reason });
    }
  }

  if (addedPagesList.length === 0) {
    throw new Error(
      "None of the selected images could be processed. Please verify the files are valid JPG, PNG, or WEBP images."
    );
  }

  // Stamp page numbers using actual final page count (accurate even if any image was skipped)
  if (pageNumberFont) {
    const pages = pdfDoc.getPages();
    const fontSize = 9.5;
    const totalAdded = pages.length;

    for (let i = 0; i < totalAdded; i++) {
      const page = pages[i];
      const { width, height } = page.getSize();
      const label = `${i + 1} / ${totalAdded}`;
      const textWidth = pageNumberFont.widthOfTextAtSize(label, fontSize);
      const yPos = Math.max(7, Math.min(12, height * 0.02));
      page.drawText(label, {
        x: (width - textWidth) / 2,
        y: yPos,
        size: fontSize,
        font: pageNumberFont,
        color: rgb(0.42, 0.42, 0.45),
      });
    }
  }

  onProgress?.({
    current: total,
    total,
    percent: 94,
    currentFileName: finalFilename,
    stage: "saving",
  });

  await yieldToBrowser();

  const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
  const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);

  onProgress?.({
    current: total,
    total,
    percent: 100,
    currentFileName: finalFilename,
    stage: "done",
  });

  return {
    blob,
    url,
    filename: finalFilename,
    pageCount: addedPagesList.length,
    skippedFiles,
    sizeBytes: blob.size,
  };
}
