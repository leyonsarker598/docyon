export interface RenderedLatexResult {
  /** Self-contained SVG data URL ready for <img> and <canvas> / PDF export */
  dataUrl: string;
  /** Suggested natural pixel width */
  width: number;
  /** Suggested natural pixel height */
  height: number;
}

type MathJaxConverter = {
  convertToHtml: (latex: string, display: boolean) => string;
};

let converterPromise: Promise<MathJaxConverter> | null = null;

function getMathJaxConverter(): Promise<MathJaxConverter> {
  if (!converterPromise) {
    converterPromise = (async (): Promise<MathJaxConverter> => {
      const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, { AllPackages }] =
        await Promise.all([
          import("mathjax-full/js/mathjax.js"),
          import("mathjax-full/js/input/tex.js"),
          import("mathjax-full/js/output/svg.js"),
          import("mathjax-full/js/adaptors/liteAdaptor.js"),
          import("mathjax-full/js/handlers/html.js"),
          import("mathjax-full/js/input/tex/AllPackages.js"),
        ]);

      const adaptor = liteAdaptor();
      RegisterHTMLHandler(adaptor);

      const tex = new TeX({ packages: AllPackages });
      const svg = new SVG({ fontCache: "none" });
      const doc = mathjax.document("", { InputJax: tex, OutputJax: svg });

      return {
        convertToHtml: (latex: string, display: boolean) => {
          const node = doc.convert(latex, { display });
          return adaptor.innerHTML(node);
        },
      };
    })();
  }
  return converterPromise;
}

/**
 * Renders a LaTeX expression into a crisp, self-contained vector SVG Data URL
 * using MathJax (pure paths — no external fonts, no <foreignObject>, safe for PDF export).
 */
export async function renderLatexToSvgDataUrl(
  rawLatex: string,
  color = "#18181b",
  display = true
): Promise<RenderedLatexResult> {
  const latex = rawLatex.trim();
  if (!latex) {
    throw new Error("Please enter a LaTeX equation.");
  }

  const { convertToHtml } = await getMathJaxConverter();
  const rawHtml = convertToHtml(latex, display);

  const svgMatch = rawHtml.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) {
    throw new Error("Could not render this LaTeX expression.");
  }

  let svgMarkup = svgMatch[0];

  // Parse viewBox to compute reliable explicit pixel dimensions (base 1ex ≈ 24px for crisp scale)
  const vbMatch = svgMarkup.match(/viewBox="([^"]+)"/i);
  let width = 320;
  let height = 96;
  const exMatch = svgMarkup.match(/width="([\d.]+)ex"[^>]*height="([\d.]+)ex"/i);
  if (exMatch) {
    const wEx = parseFloat(exMatch[1]);
    const hEx = parseFloat(exMatch[2]);
    if (Number.isFinite(wEx) && Number.isFinite(hEx) && wEx > 0 && hEx > 0) {
      width = Math.max(48, Math.round(wEx * 22));
      height = Math.max(32, Math.round(hEx * 22));
    }
  } else if (vbMatch) {
    const parts = vbMatch[1].trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      const ratio = parts[2] / parts[3];
      height = 84;
      width = Math.max(48, Math.round(height * ratio));
    }
  }

  // Replace currentColor and add explicit px width/height + subtle padding via xmlns
  const safeColor = color || "#18181b";
  svgMarkup = svgMarkup
    .replace(/currentColor/g, safeColor)
    .replace(/\bwidth="[^"]*"/i, `width="${width}"`)
    .replace(/\bheight="[^"]*"/i, `height="${height}"`)
    .replace(/\s+style="[^"]*"/i, "");

  if (!/xmlns="/i.test(svgMarkup)) {
    svgMarkup = svgMarkup.replace(
      /<svg\b/i,
      '<svg xmlns="http://www.w3.org/2000/svg"'
    );
  }

  // Ensure crisp stroke/fill fallback color on root <svg>
  svgMarkup = svgMarkup.replace(
    /<svg\b/i,
    `<svg fill="${safeColor}" stroke="${safeColor}"`
  );

  const encoded = encodeURIComponent(svgMarkup)
    .replace(/'/g, "%27")
    .replace(/"/g, "%22");

  return {
    dataUrl: `data:image/svg+xml;charset=utf-8,${encoded}`,
    width,
    height,
  };
}

export const LATEX_SNIPPETS: ReadonlyArray<{ label: string; tex: string }> = [
  { label: "Fraction", tex: "\\frac{a}{b}" },
  { label: "Root", tex: "\\sqrt{x^2 + y^2}" },
  { label: "Power", tex: "x^{n}" },
  { label: "Subscript", tex: "a_{i}" },
  { label: "Sum", tex: "\\sum_{i=1}^{n} i" },
  { label: "Integral", tex: "\\int_{a}^{b} f(x)\\,dx" },
  { label: "Limit", tex: "\\lim_{x \\to \\infty} f(x)" },
  { label: "Matrix", tex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}" },
  { label: "Quadratic", tex: "x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" },
  { label: "Greek", tex: "\\alpha + \\beta = \\gamma" },
];
