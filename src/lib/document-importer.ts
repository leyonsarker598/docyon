export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

const DEFAULT_PPTX_WIDTH_EMU = 12_192_000; // 16:9 widescreen
const DEFAULT_PPTX_HEIGHT_EMU = 6_858_000;
const PPTX_TARGET_WIDTH_PX = 1600;
const PDF_MAX_EDGE_PX = 2000;
const EMU_PER_POINT = 12_700;

export function isPdfFile(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return type === "application/pdf" || name.endsWith(".pdf");
}

export function isPptxFile(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return (
    type ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    name.endsWith(".pptx")
  );
}

export function isDocxFile(file: File): boolean {
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return (
    type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx")
  );
}

function canvasToPngFile(canvas: HTMLCanvasElement, filename: string): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to render "${filename}".`));
          return;
        }
        resolve(
          new File([blob], filename, {
            type: "image/png",
            lastModified: Date.now(),
          })
        );
      },
      "image/png",
      1
    );
  });
}

/**
 * Renders every page of a PDF file into high-resolution PNG Files client-side
 * using Mozilla's pdfjs-dist and the local worker at /pdf.worker.min.mjs.
 */
export async function importPdfAsImages(
  file: File,
  onProgress?: (progress: ImportProgress) => void
): Promise<File[]> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });
  const pdf = await loadingTask.promise;
  const stem = file.name.replace(/\.pdf$/i, "") || "document";
  const output: File[] = [];

  try {
    const total = pdf.numPages;
    for (let pageNum = 1; pageNum <= total; pageNum++) {
      onProgress?.({
        current: pageNum,
        total,
        label: `Importing PDF page ${pageNum} of ${total}…`,
      });

      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const longestEdge = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.min(2.4, Math.max(1.2, PDF_MAX_EDGE_PX / longestEdge));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not initialize canvas for PDF rendering.");
      }

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport,
      }).promise;

      const outFile = await canvasToPngFile(
        canvas,
        `${stem} - Page ${pageNum}.png`
      );
      output.push(outFile);

      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  return output;
}

// --- PPTX Helpers (100% browser-local via JSZip + DOMParser) ---

function getChildByLocalName(
  parent: Element | Document,
  localName: string
): Element | null {
  const children = parent.childNodes;
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.nodeType === 1 && (node as Element).localName === localName) {
      return node as Element;
    }
  }
  return null;
}

function getDescendantsByLocalName(
  parent: Element | Document,
  localName: string
): Element[] {
  const results: Element[] = [];
  const all = parent.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    if (all[i].localName === localName) {
      results.push(all[i]);
    }
  }
  return results;
}

function findColorHex(container: Element | null): string | null {
  if (!container) return null;
  const solidFill = getChildByLocalName(container, "solidFill");
  if (!solidFill) return null;

  const srgb = getChildByLocalName(solidFill, "srgbClr");
  const val = srgb?.getAttribute("val");
  if (val && /^[0-9a-f]{6}$/i.test(val)) {
    return `#${val}`;
  }

  const scheme = getChildByLocalName(solidFill, "schemeClr")?.getAttribute("val");
  if (scheme === "bg1" || scheme === "lt1") return "#ffffff";
  if (scheme === "tx1" || scheme === "dk1") return "#18181b";
  if (scheme === "accent1") return "#2563eb";
  if (scheme === "accent2") return "#ea580c";
  if (scheme === "accent3") return "#64748b";
  if (scheme === "accent4") return "#eab308";
  if (scheme === "accent5") return "#0ea5e9";
  if (scheme === "accent6") return "#16a34a";
  return null;
}

function resolveZipTarget(baseSlidePath: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = baseSlidePath.split("/");
  parts.pop(); // remove filename
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== "." && seg !== "") parts.push(seg);
  }
  return parts.join("/");
}

function parseTransform(
  spPr: Element | null
): { x: number; y: number; cx: number; cy: number } | null {
  if (!spPr) return null;
  const xfrm = getChildByLocalName(spPr, "xfrm");
  if (!xfrm) return null;
  const off = getChildByLocalName(xfrm, "off");
  const ext = getChildByLocalName(xfrm, "ext");
  if (!off || !ext) return null;
  const x = Number(off.getAttribute("x") ?? 0);
  const y = Number(off.getAttribute("y") ?? 0);
  const cx = Number(ext.getAttribute("cx") ?? 0);
  const cy = Number(ext.getAttribute("cy") ?? 0);
  if (!Number.isFinite(x) || !Number.isFinite(y) || cx <= 0 || cy <= 0) {
    return null;
  }
  return { x, y, cx, cy };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function loadBitmapFromBlob(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob);
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode slide image."));
    };
    img.src = url;
  });
}

function parseXml(xmlText: string): Document {
  return new DOMParser().parseFromString(xmlText, "application/xml");
}

function mimeFromExt(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}

/**
 * Parses a .pptx file locally in the browser and renders each slide
 * (background, embedded images, basic shapes, and text boxes) into PNG Files.
 */
export async function importPptxAsImages(
  file: File,
  onProgress?: (progress: ImportProgress) => void
): Promise<File[]> {
  const JSZipModule = await import("jszip");
  const JSZip = JSZipModule.default ?? JSZipModule;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const stem = file.name.replace(/\.pptx$/i, "") || "presentation";

  let slideWidthEmu = DEFAULT_PPTX_WIDTH_EMU;
  let slideHeightEmu = DEFAULT_PPTX_HEIGHT_EMU;
  const orderedSlidePaths: string[] = [];

  const presXmlText = await zip.file("ppt/presentation.xml")?.async("string");
  if (presXmlText) {
    const presDoc = parseXml(presXmlText);
    const sldSz = getDescendantsByLocalName(presDoc, "sldSz")[0];
    if (sldSz) {
      const cx = Number(sldSz.getAttribute("cx"));
      const cy = Number(sldSz.getAttribute("cy"));
      if (Number.isFinite(cx) && cx > 0 && Number.isFinite(cy) && cy > 0) {
        slideWidthEmu = cx;
        slideHeightEmu = cy;
      }
    }

    const presRelsText = await zip
      .file("ppt/_rels/presentation.xml.rels")
      ?.async("string");
    const relMap = new Map<string, string>();
    if (presRelsText) {
      const relDoc = parseXml(presRelsText);
      for (const rel of getDescendantsByLocalName(relDoc, "Relationship")) {
        const id = rel.getAttribute("Id");
        const target = rel.getAttribute("Target");
        if (id && target) {
          relMap.set(id, resolveZipTarget("ppt/presentation.xml", target));
        }
      }
    }

    for (const sldId of getDescendantsByLocalName(presDoc, "sldId")) {
      const rId =
        sldId.getAttribute("r:id") ||
        sldId.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id"
        );
      if (rId && relMap.has(rId)) {
        orderedSlidePaths.push(relMap.get(rId)!);
      }
    }
  }

  // Fallback: discover slideN.xml sorted numerically
  if (orderedSlidePaths.length === 0) {
    const matches = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        return na - nb;
      });
    orderedSlidePaths.push(...matches);
  }

  if (orderedSlidePaths.length === 0) {
    throw new Error("No slides were found inside this PPTX file.");
  }

  const canvasW = PPTX_TARGET_WIDTH_PX;
  const canvasH = Math.max(
    240,
    Math.round((slideHeightEmu / slideWidthEmu) * canvasW)
  );
  const emuToX = canvasW / slideWidthEmu;
  const emuToY = canvasH / slideHeightEmu;
  const ptToPx = (canvasW / (slideWidthEmu / EMU_PER_POINT));

  const output: File[] = [];
  const total = orderedSlidePaths.length;

  for (let i = 0; i < total; i++) {
    const slidePath = orderedSlidePaths[i];
    onProgress?.({
      current: i + 1,
      total,
      label: `Importing slide ${i + 1} of ${total}…`,
    });

    const slideXmlText = await zip.file(slidePath)?.async("string");
    if (!slideXmlText) continue;

    const slideDoc = parseXml(slideXmlText);
    const relsPath = slidePath.replace(
      /^ppt\/slides\/([^/]+)$/i,
      "ppt/slides/_rels/$1.rels"
    );
    const slideRelsText = await zip.file(relsPath)?.async("string");
    const relMap = new Map<string, string>();
    if (slideRelsText) {
      const relDoc = parseXml(slideRelsText);
      for (const rel of getDescendantsByLocalName(relDoc, "Relationship")) {
        const id = rel.getAttribute("Id");
        const target = rel.getAttribute("Target");
        if (id && target) {
          relMap.set(id, resolveZipTarget(slidePath, target));
        }
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    // 1. Background fill
    const bgPr = getDescendantsByLocalName(slideDoc, "bgPr")[0] ?? null;
    ctx.fillStyle = findColorHex(bgPr) ?? "#ffffff";
    ctx.fillRect(0, 0, canvasW, canvasH);

    // 2. Render shapes and pictures in document z-order inside p:spTree
    const spTree = getDescendantsByLocalName(slideDoc, "spTree")[0];
    if (spTree) {
      const children = Array.from(spTree.childNodes).filter(
        (n): n is Element => n.nodeType === 1
      );

      for (const node of children) {
        if (node.localName === "pic") {
          const spPr = getChildByLocalName(node, "spPr");
          const xfrm = parseTransform(spPr);
          const blip = getDescendantsByLocalName(node, "blip")[0];
          const rId =
            blip?.getAttribute("r:embed") ||
            blip?.getAttributeNS(
              "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
              "embed"
            );
          if (!xfrm || !rId) continue;

          const mediaPath = relMap.get(rId);
          if (!mediaPath) continue;
          const mediaEntry = zip.file(mediaPath);
          if (!mediaEntry) continue;

          try {
            const bytes = await mediaEntry.async("uint8array");
            const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
              type: mimeFromExt(mediaPath),
            });
            const drawable = await loadBitmapFromBlob(blob);
            ctx.drawImage(
              drawable,
              xfrm.x * emuToX,
              xfrm.y * emuToY,
              xfrm.cx * emuToX,
              xfrm.cy * emuToY
            );
            if ("close" in drawable && typeof drawable.close === "function") {
              drawable.close();
            }
          } catch {
            // Skip undecodable embedded media gracefully
          }
        } else if (node.localName === "sp") {
          const spPr = getChildByLocalName(node, "spPr");
          const xfrm = parseTransform(spPr);
          if (!xfrm) continue;

          const x = xfrm.x * emuToX;
          const y = xfrm.y * emuToY;
          const w = xfrm.cx * emuToX;
          const h = xfrm.cy * emuToY;

          // Shape fill & stroke
          const fillHex = findColorHex(spPr);
          const ln = spPr ? getChildByLocalName(spPr, "ln") : null;
          const strokeHex = findColorHex(ln);
          const prstGeom = spPr
            ? getChildByLocalName(spPr, "prstGeom")?.getAttribute("prst")
            : null;

          if (fillHex || strokeHex) {
            ctx.save();
            ctx.beginPath();
            if (prstGeom === "ellipse") {
              ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            } else if (prstGeom === "roundRect") {
              const rad = Math.min(w, h) * 0.08;
              ctx.roundRect(x, y, w, h, rad);
            } else {
              ctx.rect(x, y, w, h);
            }
            if (fillHex) {
              ctx.fillStyle = fillHex;
              ctx.fill();
            }
            if (strokeHex) {
              const strokeW = Number(ln?.getAttribute("w") ?? 12700);
              ctx.strokeStyle = strokeHex;
              ctx.lineWidth = Math.max(1, (strokeW / EMU_PER_POINT) * ptToPx);
              ctx.stroke();
            }
            ctx.restore();
          }

          // Text body rendering
          const txBody = getChildByLocalName(node, "txBody");
          if (txBody) {
            const padX = Math.min(18, w * 0.04);
            const padY = Math.min(12, h * 0.06);
            const textMaxW = Math.max(20, w - padX * 2);
            let cursorY = y + padY;

            const paragraphs = Array.from(txBody.childNodes).filter(
              (n): n is Element =>
                n.nodeType === 1 && (n as Element).localName === "p"
            );

            for (const p of paragraphs) {
              const pPr = getChildByLocalName(p, "pPr");
              const algn = pPr?.getAttribute("algn") ?? "l";
              const runs = getDescendantsByLocalName(p, "r");

              let paraText = "";
              let fontSizePt = 18;
              let isBold = false;
              let isItalic = false;
              let textColor = "#18181b";

              if (runs.length > 0) {
                for (let rIdx = 0; rIdx < runs.length; rIdx++) {
                  const r = runs[rIdx];
                  const tEl = getChildByLocalName(r, "t");
                  if (tEl?.textContent) paraText += tEl.textContent;
                  if (rIdx === 0) {
                    const rPr = getChildByLocalName(r, "rPr");
                    const sz = Number(rPr?.getAttribute("sz"));
                    if (Number.isFinite(sz) && sz > 0) fontSizePt = sz / 100;
                    if (rPr?.getAttribute("b") === "1") isBold = true;
                    if (rPr?.getAttribute("i") === "1") isItalic = true;
                    textColor = findColorHex(rPr) ?? textColor;
                  }
                }
              }

              const trimmed = paraText.trim();
              const fontSizePx = Math.max(11, fontSizePt * ptToPx);
              const lineH = fontSizePx * 1.28;

              if (!trimmed) {
                cursorY += lineH * 0.5;
                continue;
              }

              ctx.save();
              ctx.fillStyle = textColor;
              ctx.font = `${isItalic ? "italic " : ""}${isBold ? "700 " : "400 "}${fontSizePx}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
              ctx.textBaseline = "top";
              ctx.textAlign =
                algn === "ctr" ? "center" : algn === "r" ? "right" : "left";

              const lines = wrapCanvasText(ctx, trimmed, textMaxW);
              const drawX =
                algn === "ctr"
                  ? x + w / 2
                  : algn === "r"
                  ? x + w - padX
                  : x + padX;

              for (const line of lines) {
                if (cursorY > y + h + lineH) break;
                ctx.fillText(line, drawX, cursorY);
                cursorY += lineH;
              }
              ctx.restore();
              cursorY += fontSizePx * 0.2;
            }
          }
        }
      }
    }

    const slideFile = await canvasToPngFile(
      canvas,
      `${stem} - Slide ${i + 1}.png`
    );
    output.push(slideFile);

    canvas.width = 0;
    canvas.height = 0;
  }

  return output;
}

// --- DOCX Importer (100% browser-local via JSZip + DOMParser) ---

interface DocxStyledToken {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontSizePx: number;
  color: string;
}

/**
 * Parses a .docx file locally in the browser and renders paginated pages
 * (headings, paragraphs, bold/italic/underline/color, alignment, lists, tables,
 * explicit page breaks, and embedded images) into crisp PNG Files.
 */
export async function importDocxAsImages(
  file: File,
  onProgress?: (progress: ImportProgress) => void
): Promise<File[]> {
  onProgress?.({ current: 1, total: 1, label: "Reading DOCX document…" });

  const JSZipModule = await import("jszip");
  const JSZip = JSZipModule.default ?? JSZipModule;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const stem = file.name.replace(/\.docx$/i, "") || "document";

  const docXmlText = await zip.file("word/document.xml")?.async("string");
  if (!docXmlText) {
    throw new Error("Could not find word/document.xml inside this DOCX file.");
  }

  const doc = parseXml(docXmlText);
  const body = getDescendantsByLocalName(doc, "body")[0];
  if (!body) {
    throw new Error("No document body found in this DOCX file.");
  }

  // Load relationships for embedded images
  const relMap = new Map<string, string>();
  const relsText = await zip
    .file("word/_rels/document.xml.rels")
    ?.async("string");
  if (relsText) {
    const relDoc = parseXml(relsText);
    for (const rel of getDescendantsByLocalName(relDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target) {
        relMap.set(id, resolveZipTarget("word/document.xml", target));
      }
    }
  }

  // Read page size & margins from sectPr (twips: 1 inch = 1440 twips = 72 pt)
  const TWIPS_PER_PT = 20;
  let pageWPt = 595.28; // A4 default
  let pageHPt = 841.89;
  let marginTopPt = 54;
  let marginRightPt = 54;
  let marginBottomPt = 54;
  let marginLeftPt = 54;

  const sectPr = getDescendantsByLocalName(body, "sectPr")[0];
  if (sectPr) {
    const pgSz = getChildByLocalName(sectPr, "pgSz");
    if (pgSz) {
      const w = Number(pgSz.getAttribute("w:w") ?? pgSz.getAttribute("w"));
      const h = Number(pgSz.getAttribute("w:h") ?? pgSz.getAttribute("h"));
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        pageWPt = w / TWIPS_PER_PT;
        pageHPt = h / TWIPS_PER_PT;
      }
    }
    const pgMar = getChildByLocalName(sectPr, "pgMar");
    if (pgMar) {
      const readTwip = (name: string, fallback: number) => {
        const raw = Number(pgMar.getAttribute(`w:${name}`) ?? pgMar.getAttribute(name));
        return Number.isFinite(raw) && raw >= 0 ? raw / TWIPS_PER_PT : fallback;
      };
      marginTopPt = readTwip("top", marginTopPt);
      marginRightPt = readTwip("right", marginRightPt);
      marginBottomPt = readTwip("bottom", marginBottomPt);
      marginLeftPt = readTwip("left", marginLeftPt);
    }
  }

  const SCALE = 2.1; // ~151 DPI, sharp A4 output (~1250x1768 px)
  const canvasW = Math.max(400, Math.round(pageWPt * SCALE));
  const canvasH = Math.max(400, Math.round(pageHPt * SCALE));
  const padL = marginLeftPt * SCALE;
  const padR = marginRightPt * SCALE;
  const padT = marginTopPt * SCALE;
  const padB = marginBottomPt * SCALE;
  const contentW = Math.max(120, canvasW - padL - padR);
  const maxY = canvasH - padB;

  const attrVal = (el: Element | null, name: string): string | null => {
    if (!el) return null;
    return el.getAttribute(`w:${name}`) ?? el.getAttribute(name);
  };

  const headingFontSizePt = (styleVal: string | null): { pt: number; bold: boolean } | null => {
    if (!styleVal) return null;
    const s = styleVal.toLowerCase();
    if (s === "title") return { pt: 24, bold: true };
    if (s === "subtitle") return { pt: 14, bold: false };
    if (s === "heading1" || s === "heading 1") return { pt: 18, bold: true };
    if (s === "heading2" || s === "heading 2") return { pt: 15, bold: true };
    if (s === "heading3" || s === "heading 3") return { pt: 13, bold: true };
    if (s.startsWith("heading")) return { pt: 12, bold: true };
    return null;
  };

  const extractRunStyle = (
    r: Element,
    basePt: number,
    baseBold: boolean
  ): Omit<DocxStyledToken, "text"> => {
    const rPr = getChildByLocalName(r, "rPr");
    let bold = baseBold;
    let italic = false;
    let underline = false;
    let pt = basePt;
    let color = "#18181b";

    if (rPr) {
      const bEl = getChildByLocalName(rPr, "b");
      if (bEl) {
        const v = attrVal(bEl, "val");
        bold = v !== "0" && v !== "false";
      }
      const iEl = getChildByLocalName(rPr, "i");
      if (iEl) {
        const v = attrVal(iEl, "val");
        italic = v !== "0" && v !== "false";
      }
      const uEl = getChildByLocalName(rPr, "u");
      if (uEl && attrVal(uEl, "val") !== "none") {
        underline = true;
      }
      const szEl = getChildByLocalName(rPr, "sz");
      const szHalf = Number(attrVal(szEl, "val"));
      if (Number.isFinite(szHalf) && szHalf > 0) {
        pt = szHalf / 2;
      }
      const colEl = getChildByLocalName(rPr, "color");
      const colVal = attrVal(colEl, "val");
      if (colVal && /^[0-9a-f]{6}$/i.test(colVal)) {
        color = `#${colVal}`;
      }
    }

    return {
      bold,
      italic,
      underline,
      fontSizePx: Math.max(9, pt * SCALE),
      color,
    };
  };

  const makeFont = (t: DocxStyledToken) =>
    `${t.italic ? "italic " : ""}${t.bold ? "700 " : "400 "}${t.fontSizePx}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;

  const wrapStyledRuns = (
    ctx: CanvasRenderingContext2D,
    tokens: DocxStyledToken[],
    maxWidth: number
  ): DocxStyledToken[][] => {
    // Split tokens into atomic word / whitespace chunks while preserving styles
    const chunks: DocxStyledToken[] = [];
    for (const tok of tokens) {
      const parts = tok.text.split(/(\s+)/);
      for (const part of parts) {
        if (part.length > 0) {
          chunks.push({ ...tok, text: part });
        }
      }
    }

    const lines: DocxStyledToken[][] = [];
    let currentLine: DocxStyledToken[] = [];
    let lineW = 0;

    for (const chunk of chunks) {
      ctx.font = makeFont(chunk);
      const chunkW = ctx.measureText(chunk.text).width;
      const isSpace = /^\s+$/.test(chunk.text);

      if (currentLine.length === 0 && isSpace) continue;

      if (currentLine.length > 0 && lineW + chunkW > maxWidth && !isSpace) {
        // Trim trailing whitespace on wrapped line
        while (
          currentLine.length > 0 &&
          /^\s+$/.test(currentLine[currentLine.length - 1].text)
        ) {
          currentLine.pop();
        }
        lines.push(currentLine);
        currentLine = [chunk];
        lineW = chunkW;
      } else {
        currentLine.push(chunk);
        lineW += chunkW;
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
    return lines;
  };

  const pages: HTMLCanvasElement[] = [];
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D;
  let cursorY = padT;

  const newPage = () => {
    canvas = document.createElement("canvas");
    canvas.width = canvasW;
    canvas.height = canvasH;
    const nextCtx = canvas.getContext("2d");
    if (!nextCtx) {
      throw new Error("Could not initialize canvas for DOCX rendering.");
    }
    ctx = nextCtx;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvasW, canvasH);
    cursorY = padT;
    pages.push(canvas);
  };

  newPage();

  const renderEmbeddedImage = async (rId: string, maxW: number, align: string) => {
    const mediaPath = relMap.get(rId);
    if (!mediaPath) return;
    const mediaEntry = zip.file(mediaPath);
    if (!mediaEntry) return;

    try {
      const bytes = await mediaEntry.async("uint8array");
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: mimeFromExt(mediaPath),
      });
      const drawable = await loadBitmapFromBlob(blob);
      const natW = "naturalWidth" in drawable ? drawable.naturalWidth : drawable.width;
      const natH = "naturalHeight" in drawable ? drawable.naturalHeight : drawable.height;
      if (natW > 0 && natH > 0) {
        const maxH = Math.max(120, canvasH - padT - padB - 20);
        let drawW = Math.min(maxW, natW * 0.75 * SCALE);
        let drawH = (drawW / natW) * natH;
        if (drawH > maxH) {
          drawH = maxH;
          drawW = (drawH / natH) * natW;
        }
        if (cursorY + drawH > maxY && cursorY > padT + 4) {
          newPage();
        }
        const drawX =
          align === "center"
            ? padL + (maxW - drawW) / 2
            : align === "right"
            ? padL + (maxW - drawW)
            : padL;
        ctx.drawImage(drawable, drawX, cursorY, drawW, drawH);
        cursorY += drawH + 10 * SCALE;
      }
      if ("close" in drawable && typeof drawable.close === "function") {
        drawable.close();
      }
    } catch {
      // Gracefully skip undecodable embedded media
    }
  };

  const renderParagraph = async (
    p: Element,
    leftX: number,
    maxW: number,
    inTable = false
  ) => {
    const pPr = getChildByLocalName(p, "pPr");
    const styleVal = attrVal(pPr ? getChildByLocalName(pPr, "pStyle") : null, "val");
    const heading = headingFontSizePt(styleVal);
    const basePt = heading?.pt ?? 11;
    const baseBold = heading?.bold ?? false;
    const jcVal = attrVal(pPr ? getChildByLocalName(pPr, "jc") : null, "val") ?? "left";
    const align = jcVal === "center" ? "center" : jcVal === "right" ? "right" : "left";
    const isList = Boolean(pPr && getChildByLocalName(pPr, "numPr"));
    const indentPx = isList ? 18 * SCALE : 0;

    let spaceBeforePx = heading ? 10 * SCALE : 0;
    let spaceAfterPx = heading ? 5 * SCALE : inTable ? 2 * SCALE : 6 * SCALE;
    const spacingEl = pPr ? getChildByLocalName(pPr, "spacing") : null;
    if (spacingEl) {
      const before = Number(attrVal(spacingEl, "before"));
      const after = Number(attrVal(spacingEl, "after"));
      if (Number.isFinite(before) && before >= 0) {
        spaceBeforePx = (before / TWIPS_PER_PT) * SCALE;
      }
      if (Number.isFinite(after) && after >= 0) {
        spaceAfterPx = (after / TWIPS_PER_PT) * SCALE;
      }
    }

    if (!inTable && cursorY > padT + 1) {
      cursorY += spaceBeforePx;
    }

    const tokens: DocxStyledToken[] = [];
    const imageRIds: string[] = [];
    let hasPageBreak = false;

    const collectFromNode = (node: Element) => {
      const runs = Array.from(node.childNodes).filter((n): n is Element => n.nodeType === 1);
      for (const child of runs) {
        if (child.localName === "hyperlink") {
          collectFromNode(child);
          continue;
        }
        if (child.localName !== "r") continue;
        const style = extractRunStyle(child, basePt, baseBold);
        const rChildren = Array.from(child.childNodes).filter(
          (n): n is Element => n.nodeType === 1
        );
        for (const rc of rChildren) {
          if (rc.localName === "t" && rc.textContent) {
            tokens.push({ text: rc.textContent, ...style });
          } else if (rc.localName === "tab") {
            tokens.push({ text: "    ", ...style });
          } else if (rc.localName === "br") {
            if (attrVal(rc, "type") === "page") {
              hasPageBreak = true;
            } else {
              tokens.push({ text: "\n", ...style });
            }
          } else if (rc.localName === "drawing" || rc.localName === "pict") {
            const blip = getDescendantsByLocalName(rc, "blip")[0];
            const embedId =
              blip?.getAttribute("r:embed") ||
              blip?.getAttributeNS(
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
                "embed"
              );
            if (embedId) imageRIds.push(embedId);
            const imgData = getDescendantsByLocalName(rc, "imagedata")[0];
            const vId =
              imgData?.getAttribute("r:id") ||
              imgData?.getAttributeNS(
                "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
                "id"
              );
            if (vId) imageRIds.push(vId);
          }
        }
      }
    };

    collectFromNode(p);

    if (hasPageBreak && !inTable) {
      if (tokens.length === 0 && imageRIds.length === 0) {
        newPage();
        return;
      }
    }

    // Split on explicit line breaks (\n)
    const hardGroups: DocxStyledToken[][] = [[]];
    for (const tok of tokens) {
      if (tok.text === "\n") {
        hardGroups.push([]);
      } else {
        hardGroups[hardGroups.length - 1].push(tok);
      }
    }

    let drewAnyLine = false;
    const effectiveW = Math.max(40, maxW - indentPx);

    for (const group of hardGroups) {
      const wrapped = group.length > 0 ? wrapStyledRuns(ctx, group, effectiveW) : [];
      if (wrapped.length === 0 && !drewAnyLine && imageRIds.length === 0) {
        if (!inTable) cursorY += basePt * SCALE * 0.9;
        continue;
      }

      for (let li = 0; li < wrapped.length; li++) {
        const lineTokens = wrapped[li];
        const maxFontPx = Math.max(
          basePt * SCALE,
          ...lineTokens.map((t) => t.fontSizePx)
        );
        const lineH = maxFontPx * 1.32;

        if (!inTable && cursorY + lineH > maxY && cursorY > padT + 2) {
          newPage();
        }

        let totalW = 0;
        for (const t of lineTokens) {
          ctx.font = makeFont(t);
          totalW += ctx.measureText(t.text).width;
        }

        let drawX = leftX + indentPx;
        if (align === "center") drawX = leftX + indentPx + (effectiveW - totalW) / 2;
        else if (align === "right") drawX = leftX + indentPx + (effectiveW - totalW);

        ctx.save();
        ctx.textBaseline = "top";
        if (isList && !drewAnyLine && li === 0) {
          ctx.fillStyle = "#18181b";
          ctx.font = `${Math.max(10, basePt * SCALE)}px ui-sans-serif, system-ui, sans-serif`;
          ctx.fillText("•", leftX + 6 * SCALE, cursorY);
        }

        for (const t of lineTokens) {
          ctx.font = makeFont(t);
          ctx.fillStyle = t.color;
          ctx.fillText(t.text, drawX, cursorY);
          const tw = ctx.measureText(t.text).width;
          if (t.underline) {
            ctx.strokeStyle = t.color;
            ctx.lineWidth = Math.max(1, t.fontSizePx * 0.06);
            ctx.beginPath();
            ctx.moveTo(drawX, cursorY + t.fontSizePx * 1.05);
            ctx.lineTo(drawX + tw, cursorY + t.fontSizePx * 1.05);
            ctx.stroke();
          }
          drawX += tw;
        }
        ctx.restore();

        cursorY += lineH;
        drewAnyLine = true;
      }
    }

    if (!inTable) {
      for (const rId of imageRIds) {
        await renderEmbeddedImage(rId, maxW, align);
      }
      cursorY += spaceAfterPx;
      if (hasPageBreak) {
        newPage();
      }
    }
  };

  const renderTable = async (tbl: Element) => {
    const rows = Array.from(tbl.childNodes).filter(
      (n): n is Element => n.nodeType === 1 && (n as Element).localName === "tr"
    );
    if (rows.length === 0) return;

    const colCount = Math.max(
      1,
      ...rows.map(
        (r) =>
          Array.from(r.childNodes).filter(
            (n): n is Element => n.nodeType === 1 && (n as Element).localName === "tc"
          ).length
      )
    );
    const colW = contentW / colCount;
    const cellPad = 6 * SCALE;

    cursorY += 4 * SCALE;
    for (const row of rows) {
      const cells = Array.from(row.childNodes).filter(
        (n): n is Element => n.nodeType === 1 && (n as Element).localName === "tc"
      );
      const rowStartY = cursorY;
      let maxCellBottom = rowStartY + 20 * SCALE;

      // Estimate check for page break
      if (rowStartY + 28 * SCALE > maxY && cursorY > padT + 4) {
        newPage();
      }

      const activeRowStartY = cursorY;
      maxCellBottom = activeRowStartY + 18 * SCALE;

      for (let c = 0; c < cells.length; c++) {
        const cell = cells[c];
        const cellX = padL + c * colW;
        cursorY = activeRowStartY + cellPad;
        const paras = Array.from(cell.childNodes).filter(
          (n): n is Element => n.nodeType === 1 && (n as Element).localName === "p"
        );
        for (const p of paras) {
          await renderParagraph(p, cellX + cellPad, Math.max(20, colW - cellPad * 2), true);
        }
        maxCellBottom = Math.max(maxCellBottom, cursorY + cellPad);
      }

      const rowH = maxCellBottom - activeRowStartY;
      ctx.save();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = Math.max(1, 0.75 * SCALE);
      for (let c = 0; c < colCount; c++) {
        ctx.strokeRect(padL + c * colW, activeRowStartY, colW, rowH);
      }
      ctx.restore();
      cursorY = maxCellBottom;
    }
    cursorY += 8 * SCALE;
  };

  const bodyChildren = Array.from(body.childNodes).filter(
    (n): n is Element => n.nodeType === 1
  );
  const totalBlocks = Math.max(1, bodyChildren.length);

  for (let i = 0; i < bodyChildren.length; i++) {
    const node = bodyChildren[i];
    if (i % 6 === 0) {
      onProgress?.({
        current: i + 1,
        total: totalBlocks,
        label: `Importing DOCX (${Math.round(((i + 1) / totalBlocks) * 100)}%)…`,
      });
    }
    if (node.localName === "p") {
      await renderParagraph(node, padL, contentW, false);
    } else if (node.localName === "tbl") {
      await renderTable(node);
    }
  }

  const output: File[] = [];
  for (let i = 0; i < pages.length; i++) {
    const pgCanvas = pages[i];
    onProgress?.({
      current: i + 1,
      total: pages.length,
      label: `Rendering DOCX page ${i + 1} of ${pages.length}…`,
    });
    const outFile = await canvasToPngFile(
      pgCanvas,
      `${stem} - Page ${i + 1}.png`
    );
    output.push(outFile);
    pgCanvas.width = 0;
    pgCanvas.height = 0;
  }

  return output;
}
