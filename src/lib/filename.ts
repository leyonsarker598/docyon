const INVALID_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1F]/g;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const MAX_BASE_LENGTH = 120;

/**
 * Generates the default PDF filename using local date:
 * docyon_YYYY-MM-DD.pdf
 */
export function getDefaultPdfFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `docyon_${year}-${month}-${day}.pdf`;
}

/**
 * Removes invalid filename characters while keeping the user's preferred name clean.
 * Returns the sanitized base name (without .pdf extension).
 */
export function sanitizePdfBaseName(input: string): string {
  const trimmed = input.trim().replace(/\.pdf$/i, "");
  let cleaned = trimmed
    .replace(INVALID_FILENAME_CHARS, "_")
    .replace(/\s+/g, " ")
    .replace(/_{2,}/g, "_")
    .replace(/^[.\s_]+|[.\s_]+$/g, "");

  if (cleaned.length > MAX_BASE_LENGTH) {
    cleaned = cleaned.slice(0, MAX_BASE_LENGTH).replace(/[.\s_]+$/g, "");
  }

  if (!cleaned || WINDOWS_RESERVED_NAMES.test(cleaned)) {
    return getDefaultPdfFilename().replace(/\.pdf$/i, "");
  }

  return cleaned;
}

/**
 * Produces a safe final filename ending with `.pdf`.
 */
export function normalizePdfFilename(input: string): string {
  return `${sanitizePdfBaseName(input)}.pdf`;
}
