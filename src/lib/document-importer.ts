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
