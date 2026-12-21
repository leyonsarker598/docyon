export type ImageSource = "upload" | "facebook" | "blank";

export const DEFAULT_BLANK_PAGE_COLOR = "#f6fdf9";

export const BLANK_PAGE_COLORS: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "#f6fdf9", label: "DocYon Mint" },
  { value: "#ffffff", label: "White" },
  { value: "#fef9c3", label: "Cream Yellow" },
  { value: "#dbeafe", label: "Soft Blue" },
  { value: "#dcfce7", label: "Soft Green" },
  { value: "#fce7f3", label: "Soft Pink" },
  { value: "#f4f4f5", label: "Light Gray" },
  { value: "#18181b", label: "Dark" },
];

export type ImageRotation = 0 | 90 | 180 | 270;

export type PdfPageSize = "a4" | "letter" | "fit" | "ratio";
export type PdfOrientation = "auto" | "portrait" | "landscape";
export type PdfImageFit = "contain" | "cover";

export interface PageRatio {
  width: number;
  height: number;
}

export const PAGE_RATIO_PRESETS: ReadonlyArray<{
  label: string;
  width: number;
  height: number;
}> = [
  { label: "16:9", width: 16, height: 9 },
  { label: "16:4", width: 16, height: 4 },
  { label: "4:3", width: 4, height: 3 },
  { label: "3:2", width: 3, height: 2 },
  { label: "1:1", width: 1, height: 1 },
  { label: "21:9", width: 21, height: 9 },
];

export type CaptionAlignment = "left" | "center" | "right";
export type CaptionPosition = "top" | "bottom";
export type CaptionFontFamily = "times" | "helvetica" | "courier";

export const CAPTION_FONT_OPTIONS: ReadonlyArray<{
  value: CaptionFontFamily;
  label: string;
  cssFamily: string;
}> = [
  {
    value: "times",
    label: "Times New Roman",
    cssFamily: '"Times New Roman", Times, Georgia, serif',
  },
  {
    value: "helvetica",
    label: "Helvetica",
    cssFamily: "Helvetica, Arial, ui-sans-serif, sans-serif",
  },
  {
    value: "courier",
    label: "Courier New",
    cssFamily: '"Courier New", Courier, ui-monospace, monospace',
  },
];

export interface CaptionStyle {
  fontFamily: CaptionFontFamily;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  align: CaptionAlignment;
  position: CaptionPosition;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  fontFamily: "times",
  fontSize: 12,
  bold: false,
  italic: true,
  align: "center",
  position: "bottom",
};

export interface PdfEditSettings {
  pageSize: PdfPageSize;
  orientation: PdfOrientation;
  /** Custom page aspect ratio used when pageSize === "ratio" (e.g. 16:4, 16:9) */
  customRatio: PageRatio;
  marginPt: number;
  fitMode: PdfImageFit;
  /** Default photo scale percentage (25–100) preserving aspect ratio */
  imageScale: number;
  pageNumbers: boolean;
  grayscale: boolean;
  captionStyle: CaptionStyle;
}

export const DEFAULT_PDF_EDIT_SETTINGS: PdfEditSettings = {
  pageSize: "a4",
  orientation: "auto",
  customRatio: { width: 16, height: 9 },
  marginPt: 24,
  fitMode: "contain",
  imageScale: 100,
  pageNumbers: false,
  grayscale: false,
  captionStyle: DEFAULT_CAPTION_STYLE,
};

export interface SelectedImage {
  id: string;
  file: File;
  objectUrl: string;
  name: string;
  mimeType: string;
  size: number;
  width?: number;
  height?: number;
  orientation?: number;
  /** Distinguish standard photo pages from added blank pages */
  itemType?: "image" | "blank";
  /** Background color for blank pages (hex, default "#ffffff") */
  pageBgColor?: string;
  /** Orientation override for blank pages (default follows global setting / portrait) */
  pageOrientation?: "portrait" | "landscape";
  /** User-applied clockwise rotation in degrees (0, 90, 180, 270) */
  rotation?: ImageRotation;
  /** Optional per-photo scale override percentage (25–100), preserves aspect ratio */
  scale?: number;
  /** Optional photo caption rendered in Times New Roman */
  caption?: string;
  /** Cached transparent PNG cutout after AI background removal */
  bgRemovedFile?: File;
  /** Object URL for previewing the background-removed cutout */
  bgRemovedObjectUrl?: string;
  /** Whether the background-removed version is currently active */
  useBgRemoved?: boolean;
  /** True while AI background removal is running for this image */
  isRemovingBg?: boolean;
  /** Human-readable progress text during AI background removal */
  bgRemovalProgress?: string;
  source: ImageSource;
  /** Optional original remote URL (for display/reference only) */
  originUrl?: string;
}

export interface PdfGenerationProgress {
  current: number;
  total: number;
  percent: number;
  currentFileName: string;
  stage: "preparing" | "processing" | "saving" | "done";
}

export interface PdfGenerationResult {
  blob: Blob;
  url: string;
  filename: string;
  pageCount: number;
  skippedFiles: Array<{ name: string; reason: string }>;
  sizeBytes: number;
}

export interface FacebookExtractedImage {
  id: string;
  proxyUrl: string;
  width?: number;
  height?: number;
  alt: string;
  filename: string;
}

export type FacebookErrorCode =
  | "INVALID_URL"
  | "NOT_CONFIGURED"
  | "UNSUPPORTED_URL"
  | "PERMISSION_DENIED"
  | "TOKEN_EXPIRED"
  | "POST_NOT_FOUND"
  | "NO_IMAGES"
  | "API_ERROR";

export interface FacebookFetchSuccessResponse {
  success: true;
  images: FacebookExtractedImage[];
  postId: string;
}

export interface FacebookFetchErrorResponse {
  success: false;
  code: FacebookErrorCode;
  error: string;
  suggestion: string;
}

export type FacebookFetchResponse =
  | FacebookFetchSuccessResponse
  | FacebookFetchErrorResponse;

export interface ToastMessage {
  id: string;
  type: "success" | "error" | "info" | "warning";
  title: string;
  description?: string;
}
