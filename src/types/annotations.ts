export type AnnotationTool =
  | "select"
  | "pan"
  | "laser"
  | "pen"
  | "highlighter"
  | "text"
  | "eraser"
  | "image"
  | "table"
  | "object3d"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "symbol";

export type SelectMode = "box" | "lasso";

export type EraserMode = "magnetic" | "brush";

export type PenStyle = "solid" | "dashed" | "dotted" | "marker";

export type SymbolCategory = "basic" | "math" | "greek" | "science";

export type SymbolKind =
  | "check"
  | "cross"
  | "star"
  | "dot"
  | "triangle"
  | "arrow_right"
  | "question"
  | "exclaim"
  // Mathematical & Logic
  | "plusminus"
  | "times"
  | "divide"
  | "approx"
  | "neq"
  | "leq"
  | "geq"
  | "equiv"
  | "prop"
  | "infinity"
  | "sqrt"
  | "cbrt"
  | "sum"
  | "prod"
  | "int"
  | "iint"
  | "oint"
  | "partial"
  | "nabla"
  | "in"
  | "notin"
  | "subset"
  | "subseteq"
  | "union"
  | "intersect"
  | "empty"
  | "forall"
  | "exists"
  | "therefore"
  | "because"
  | "implies"
  | "iff"
  | "perp"
  | "parallel"
  | "angle"
  | "degree"
  // Greek Letters
  | "alpha"
  | "beta"
  | "gamma"
  | "delta"
  | "epsilon"
  | "theta"
  | "lambda"
  | "mu"
  | "nu"
  | "pi"
  | "rho"
  | "sigma"
  | "tau"
  | "phi"
  | "psi"
  | "omega"
  | "Gamma"
  | "Delta"
  | "Theta"
  | "Lambda"
  | "Pi"
  | "Sigma"
  | "Phi"
  | "Psi"
  | "Omega"
  // Scientific & Number Sets
  | "equilibrium"
  | "hbar"
  | "angstrom"
  | "celsius"
  | "fahrenheit"
  | "up_arrow"
  | "down_arrow"
  | "left_arrow"
  | "leftrightarrow"
  | "real"
  | "integer"
  | "natural"
  | "complex";

export interface NormalizedPoint {
  /** 0..1 relative to PDF page width */
  x: number;
  /** 0..1 relative to PDF page height (origin top-left) */
  y: number;
}

export interface StrokeAnnotation {
  id: string;
  kind: "pen" | "highlighter";
  points: NormalizedPoint[];
  color: string;
  /** Stroke thickness in PDF points */
  size: number;
  penStyle: PenStyle;
}

export interface ShapeAnnotation {
  id: string;
  kind: "rect" | "ellipse" | "line" | "arrow";
  start: NormalizedPoint;
  end: NormalizedPoint;
  color: string;
  /** Stroke thickness in PDF points */
  size: number;
  penStyle: PenStyle;
  filled?: boolean;
  /** Per-object brush eraser masks (only affect this shape) */
  eraseMasks?: MaskEraseAnnotation[];
}

export type TextAlign = "left" | "center" | "right";
export type TextFontFamily = "sans" | "serif" | "mono";

export const TEXT_FONT_OPTIONS: ReadonlyArray<{
  value: TextFontFamily;
  label: string;
  cssFamily: string;
}> = [
  {
    value: "sans",
    label: "Sans",
    cssFamily: "ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  },
  {
    value: "serif",
    label: "Serif",
    cssFamily: 'Georgia, "Times New Roman", Times, serif',
  },
  {
    value: "mono",
    label: "Mono",
    cssFamily: 'ui-monospace, "Courier New", Courier, monospace',
  },
];

export const TEXT_BG_OPTIONS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "", label: "No background" },
  { value: "rgba(255,255,255,0.92)", label: "White box" },
  { value: "rgba(254,249,195,0.94)", label: "Soft yellow box" },
  { value: "rgba(24,24,27,0.84)", label: "Dark box" },
];

export interface TextAnnotation {
  id: string;
  kind: "text";
  position: NormalizedPoint;
  text: string;
  color: string;
  /** Font size in PDF points */
  size: number;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlign;
  fontFamily?: TextFontFamily;
  /** Optional background color behind the text block */
  bgColor?: string;
}

export interface SymbolAnnotation {
  id: string;
  kind: "symbol";
  symbol: SymbolKind;
  position: NormalizedPoint;
  color: string;
  /** Symbol diameter in PDF points */
  size: number;
  /** Per-object brush eraser masks (only affect this symbol) */
  eraseMasks?: MaskEraseAnnotation[];
}

export interface ImageCropRect {
  /** Normalized crop rectangle relative to the uncropped source image (0..1) */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageAnnotation {
  id: string;
  kind: "image";
  /** Top-left corner in normalized page coordinates (0..1) */
  position: NormalizedPoint;
  /** Normalized width relative to page width (0..1), freely resizable */
  width: number;
  /** Normalized height relative to page height (0..1), freely resizable */
  height: number;
  /** Currently rendered Object URL or Data URL of the attached image */
  src: string;
  /** Original image source kept for restoring after Remove BG */
  originalSrc?: string;
  /** Cached background-removed transparent PNG Object URL */
  bgRemovedSrc?: string;
  /** Whether background-removed version is currently active */
  bgRemoved?: boolean;
  /** Original natural dimensions for optional aspect-ratio reset / Shift-resize */
  naturalWidth?: number;
  naturalHeight?: number;
  /** Optional non-destructive crop rectangle relative to full image (0..1) */
  crop?: ImageCropRect;
  name?: string;
  /** Opacity from 0 to 1 (default 1) */
  opacity?: number;
  /** Rotation in degrees: 0, 90, 180, or 270 */
  rotation?: 0 | 90 | 180 | 270;
  /** Horizontal flip */
  flipX?: boolean;
  /** Vertical flip */
  flipY?: boolean;
  /** Brightness percentage (50–150, default 100) */
  brightness?: number;
  /** Contrast percentage (50–150, default 100) */
  contrast?: number;
  /** Black & white filter */
  grayscale?: boolean;
  /** Rounded corner radius percentage of min side (0–50, default 0) */
  borderRadius?: number;
  /** Optional border width in PDF points (0–12, default 0) */
  borderWidth?: number;
  /** Optional border color (default #18181b) */
  borderColor?: string;
  /** Subtle drop shadow */
  shadow?: boolean;
  /** Original LaTeX source when created with the Equation editor */
  latex?: string;
  /** Color used when rendering LaTeX equation */
  latexColor?: string;
  /** Per-object brush eraser masks (only affect this image) */
  eraseMasks?: MaskEraseAnnotation[];
}

export interface TableAnnotation {
  id: string;
  kind: "table";
  /** Top-left corner in normalized page coordinates (0..1) */
  position: NormalizedPoint;
  /** Normalized width relative to page width (0..1), freely resizable */
  width: number;
  /** Normalized height relative to page height (0..1), freely resizable */
  height: number;
  rows: number;
  cols: number;
  /** Cell contents indexed as cells[row][col] */
  cells: string[][];
  /** Tint first row as a header (default true) */
  headerRow?: boolean;
  /** Border & header accent color */
  color?: string;
  /** Text color inside cells */
  textColor?: string;
  /** Font size in PDF points */
  fontSize?: number;
  /** Border stroke width in PDF points */
  borderWidth?: number;
  /** Per-object brush eraser masks (only affect this table) */
  eraseMasks?: MaskEraseAnnotation[];
}

export type Stem3DKind =
  | "cube"
  | "cuboid"
  | "sphere"
  | "cylinder"
  | "cone"
  | "pyramid"
  | "prism"
  | "octahedron"
  | "torus"
  | "axes";

export interface Object3DAnnotation {
  id: string;
  kind: "object3d";
  shape: Stem3DKind;
  /** Top-left corner in normalized page coordinates (0..1) */
  position: NormalizedPoint;
  /** Normalized width relative to page width (0..1), freely resizable */
  width: number;
  /** Normalized height relative to page height (0..1), freely resizable */
  height: number;
  /** Euler rotation angles in degrees */
  rotX: number;
  rotY: number;
  rotZ: number;
  color: string;
  wireframe?: boolean;
  showHiddenEdges?: boolean;
  opacity?: number;
  /** Per-object brush eraser masks (only affect this 3D object) */
  eraseMasks?: MaskEraseAnnotation[];
}

export interface MaskEraseAnnotation {
  id: string;
  kind: "erase_mask";
  points: NormalizedPoint[];
  /** Eraser brush diameter in PDF points */
  size: number;
}

export type PageAnnotation =
  | StrokeAnnotation
  | ShapeAnnotation
  | TextAnnotation
  | SymbolAnnotation
  | ImageAnnotation
  | TableAnnotation
  | Object3DAnnotation
  | MaskEraseAnnotation;

export type AnnotationsByImageId = Record<string, PageAnnotation[]>;

export const PRESET_ANNOTATION_COLORS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "#18181b", label: "Black" },
  { value: "#dc2626", label: "Red" },
  { value: "#2563eb", label: "Blue" },
  { value: "#16a34a", label: "Green" },
  { value: "#facc15", label: "Yellow" },
  { value: "#f97316", label: "Orange" },
  { value: "#9333ea", label: "Purple" },
  { value: "#ec4899", label: "Pink" },
];

export const SYMBOL_OPTIONS: ReadonlyArray<{
  value: SymbolKind;
  label: string;
  glyph: string;
  category: SymbolCategory;
}> = [
  // Basic (shown initially)
  { value: "check", label: "Checkmark", glyph: "✓", category: "basic" },
  { value: "cross", label: "Cross", glyph: "✕", category: "basic" },
  { value: "star", label: "Star", glyph: "★", category: "basic" },
  { value: "dot", label: "Dot", glyph: "●", category: "basic" },
  { value: "triangle", label: "Triangle", glyph: "▲", category: "basic" },
  { value: "arrow_right", label: "Right arrow", glyph: "→", category: "basic" },
  { value: "question", label: "Question mark", glyph: "?", category: "basic" },
  { value: "exclaim", label: "Exclamation mark", glyph: "!", category: "basic" },
  // Math & Logic
  { value: "plusminus", label: "Plus-minus", glyph: "±", category: "math" },
  { value: "times", label: "Multiply", glyph: "×", category: "math" },
  { value: "divide", label: "Divide", glyph: "÷", category: "math" },
  { value: "approx", label: "Approximately equal", glyph: "≈", category: "math" },
  { value: "neq", label: "Not equal", glyph: "≠", category: "math" },
  { value: "leq", label: "Less or equal", glyph: "≤", category: "math" },
  { value: "geq", label: "Greater or equal", glyph: "≥", category: "math" },
  { value: "equiv", label: "Identical / equivalent", glyph: "≡", category: "math" },
  { value: "prop", label: "Proportional to", glyph: "∝", category: "math" },
  { value: "infinity", label: "Infinity", glyph: "∞", category: "math" },
  { value: "sqrt", label: "Square root", glyph: "√", category: "math" },
  { value: "cbrt", label: "Cube root", glyph: "∛", category: "math" },
  { value: "sum", label: "Summation", glyph: "∑", category: "math" },
  { value: "prod", label: "Product", glyph: "∏", category: "math" },
  { value: "int", label: "Integral", glyph: "∫", category: "math" },
  { value: "iint", label: "Double integral", glyph: "∬", category: "math" },
  { value: "oint", label: "Contour integral", glyph: "∮", category: "math" },
  { value: "partial", label: "Partial derivative", glyph: "∂", category: "math" },
  { value: "nabla", label: "Nabla / gradient", glyph: "∇", category: "math" },
  { value: "in", label: "Element of", glyph: "∈", category: "math" },
  { value: "notin", label: "Not element of", glyph: "∉", category: "math" },
  { value: "subset", label: "Subset of", glyph: "⊂", category: "math" },
  { value: "subseteq", label: "Subset or equal", glyph: "⊆", category: "math" },
  { value: "union", label: "Union", glyph: "∪", category: "math" },
  { value: "intersect", label: "Intersection", glyph: "∩", category: "math" },
  { value: "empty", label: "Empty set", glyph: "∅", category: "math" },
  { value: "forall", label: "For all", glyph: "∀", category: "math" },
  { value: "exists", label: "There exists", glyph: "∃", category: "math" },
  { value: "therefore", label: "Therefore", glyph: "∴", category: "math" },
  { value: "because", label: "Because", glyph: "∵", category: "math" },
  { value: "implies", label: "Implies", glyph: "⇒", category: "math" },
  { value: "iff", label: "If and only if", glyph: "⇔", category: "math" },
  { value: "perp", label: "Perpendicular", glyph: "⊥", category: "math" },
  { value: "parallel", label: "Parallel", glyph: "∥", category: "math" },
  { value: "angle", label: "Angle", glyph: "∠", category: "math" },
  { value: "degree", label: "Degree", glyph: "°", category: "math" },
  // Greek Letters
  { value: "alpha", label: "Alpha", glyph: "α", category: "greek" },
  { value: "beta", label: "Beta", glyph: "β", category: "greek" },
  { value: "gamma", label: "Gamma", glyph: "γ", category: "greek" },
  { value: "delta", label: "Delta", glyph: "δ", category: "greek" },
  { value: "epsilon", label: "Epsilon", glyph: "ε", category: "greek" },
  { value: "theta", label: "Theta", glyph: "θ", category: "greek" },
  { value: "lambda", label: "Lambda", glyph: "λ", category: "greek" },
  { value: "mu", label: "Mu", glyph: "μ", category: "greek" },
  { value: "nu", label: "Nu", glyph: "ν", category: "greek" },
  { value: "pi", label: "Pi", glyph: "π", category: "greek" },
  { value: "rho", label: "Rho", glyph: "ρ", category: "greek" },
  { value: "sigma", label: "Sigma", glyph: "σ", category: "greek" },
  { value: "tau", label: "Tau", glyph: "τ", category: "greek" },
  { value: "phi", label: "Phi", glyph: "φ", category: "greek" },
  { value: "psi", label: "Psi", glyph: "ψ", category: "greek" },
  { value: "omega", label: "Omega", glyph: "ω", category: "greek" },
  { value: "Gamma", label: "Capital Gamma", glyph: "Γ", category: "greek" },
  { value: "Delta", label: "Capital Delta", glyph: "Δ", category: "greek" },
  { value: "Theta", label: "Capital Theta", glyph: "Θ", category: "greek" },
  { value: "Lambda", label: "Capital Lambda", glyph: "Λ", category: "greek" },
  { value: "Pi", label: "Capital Pi", glyph: "Π", category: "greek" },
  { value: "Sigma", label: "Capital Sigma", glyph: "Σ", category: "greek" },
  { value: "Phi", label: "Capital Phi", glyph: "Φ", category: "greek" },
  { value: "Psi", label: "Capital Psi", glyph: "Ψ", category: "greek" },
  { value: "Omega", label: "Capital Omega / Ohm", glyph: "Ω", category: "greek" },
  // Science & Sets
  { value: "equilibrium", label: "Equilibrium", glyph: "⇌", category: "science" },
  { value: "hbar", label: "Reduced Planck constant", glyph: "ℏ", category: "science" },
  { value: "angstrom", label: "Angstrom", glyph: "Å", category: "science" },
  { value: "celsius", label: "Degrees Celsius", glyph: "℃", category: "science" },
  { value: "fahrenheit", label: "Degrees Fahrenheit", glyph: "℉", category: "science" },
  { value: "up_arrow", label: "Up arrow", glyph: "↑", category: "science" },
  { value: "down_arrow", label: "Down arrow", glyph: "↓", category: "science" },
  { value: "left_arrow", label: "Left arrow", glyph: "←", category: "science" },
  { value: "leftrightarrow", label: "Left-right arrow", glyph: "↔", category: "science" },
  { value: "real", label: "Real numbers", glyph: "ℝ", category: "science" },
  { value: "integer", label: "Integers", glyph: "ℤ", category: "science" },
  { value: "natural", label: "Natural numbers", glyph: "ℕ", category: "science" },
  { value: "complex", label: "Complex numbers", glyph: "ℂ", category: "science" },
];
