export type AnnotationTool =
  | "pan"
  | "laser"
  | "pen"
  | "highlighter"
  | "text"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "symbol"
  | "eraser";

export type EraserMode = "magnetic" | "brush";

export type PenStyle = "solid" | "dashed" | "dotted" | "marker";

export type SymbolKind =
  | "check"
  | "cross"
  | "star"
  | "dot"
  | "triangle"
  | "arrow_right"
  | "question"
  | "exclaim";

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
}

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
}

export interface SymbolAnnotation {
  id: string;
  kind: "symbol";
  symbol: SymbolKind;
  position: NormalizedPoint;
  color: string;
  /** Symbol diameter in PDF points */
  size: number;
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
}> = [
  { value: "check", label: "Checkmark", glyph: "✓" },
  { value: "cross", label: "Cross", glyph: "✕" },
  { value: "star", label: "Star", glyph: "★" },
  { value: "dot", label: "Dot", glyph: "●" },
  { value: "triangle", label: "Triangle", glyph: "▲" },
  { value: "arrow_right", label: "Right arrow", glyph: "→" },
  { value: "question", label: "Question mark", glyph: "?" },
  { value: "exclaim", label: "Exclamation mark", glyph: "!" },
];
