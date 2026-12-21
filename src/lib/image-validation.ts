export const SUPPORTED_IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const SUPPORTED_IMAGE_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
] as const;

export const MAX_IMAGE_FILE_SIZE_MB = 25;
export const MAX_IMAGE_FILE_SIZE_BYTES = MAX_IMAGE_FILE_SIZE_MB * 1024 * 1024;
export const RECOMMENDED_MAX_IMAGES = 100;

export interface ImageValidationResult {
  valid: boolean;
  mimeType?: (typeof SUPPORTED_IMAGE_MIME_TYPES)[number];
  reason?: string;
}

/**
 * Detects canonical MIME type using file.type with extension fallback.
 */
export function resolveSupportedMimeType(
  file: File
): (typeof SUPPORTED_IMAGE_MIME_TYPES)[number] | null {
  const type = file.type.toLowerCase();
  if (type === "image/jpeg" || type === "image/jpg") return "image/jpeg";
  if (type === "image/png") return "image/png";
  if (type === "image/webp") return "image/webp";

  const name = file.name.toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";

  return null;
}

/**
 * Validates file type and size before adding to preview.
 */
export function validateImageFile(file: File): ImageValidationResult {
  if (file.size === 0) {
    return {
      valid: false,
      reason: `"${file.name}" is empty (0 bytes).`,
    };
  }

  const mimeType = resolveSupportedMimeType(file);
  if (!mimeType) {
    return {
      valid: false,
      reason: `"${file.name}" is not a supported format. Please use JPG, PNG, or WEBP.`,
    };
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      reason: `"${file.name}" (${sizeMb} MB) exceeds the ${MAX_IMAGE_FILE_SIZE_MB} MB per-image limit.`,
    };
  }

  return { valid: true, mimeType };
}

/**
 * Parses the JPEG EXIF Orientation tag (0x0112) from raw bytes.
 * Returns 1 when no rotation tag is present or the buffer is not a JPEG with EXIF.
 */
export function getJpegExifOrientation(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
    return 1;
  }

  let offset = 2;
  const length = view.byteLength;

  while (offset + 4 <= length) {
    const marker = view.getUint16(offset, false);
    offset += 2;

    if (marker === 0xffda || marker === 0xffd9) {
      // Start of Scan or End of Image — stop searching
      break;
    }

    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > length) {
      break;
    }

    if (marker === 0xffe1 && segmentLength >= 10) {
      // Check "Exif\0\0" header
      const exifHeader = view.getUint32(offset + 2, false);
      const exifNull = view.getUint16(offset + 6, false);

      if (exifHeader === 0x45786966 && exifNull === 0x0000) {
        const tiffStart = offset + 8;
        if (tiffStart + 8 <= length) {
          const byteOrder = view.getUint16(tiffStart, false);
          const littleEndian = byteOrder === 0x4949;
          if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) {
            return 1;
          }

          const ifdOffset = view.getUint32(tiffStart + 4, littleEndian);
          const dirStart = tiffStart + ifdOffset;
          if (dirStart + 2 <= length) {
            const entryCount = view.getUint16(dirStart, littleEndian);
            for (let i = 0; i < entryCount; i++) {
              const entryOffset = dirStart + 2 + i * 12;
              if (entryOffset + 12 > length) break;
              const tag = view.getUint16(entryOffset, littleEndian);
              if (tag === 0x0112) {
                const value = view.getUint16(entryOffset + 8, littleEndian);
                return value >= 1 && value <= 8 ? value : 1;
              }
            }
          }
        }
        return 1;
      }
    }

    offset += segmentLength;
  }

  return 1;
}

/**
 * Checks whether a PNG buffer contains an eXIf chunk with non-default orientation.
 */
export function getPngExifOrientation(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  // PNG signature: 8 bytes
  if (view.byteLength < 16) return 1;
  if (view.getUint32(0, false) !== 0x89504e47 || view.getUint32(4, false) !== 0x0d0a1a0a) {
    return 1;
  }

  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const chunkLen = view.getUint32(offset, false);
    const chunkType = view.getUint32(offset + 4, false);
    const dataStart = offset + 8;

    if (chunkType === 0x65584966 && dataStart + chunkLen <= view.byteLength && chunkLen >= 8) {
      // 'eXIf' chunk contains raw TIFF data
      const byteOrder = view.getUint16(dataStart, false);
      const littleEndian = byteOrder === 0x4949;
      if (byteOrder === 0x4949 || byteOrder === 0x4d4d) {
        const ifdOffset = view.getUint32(dataStart + 4, littleEndian);
        const dirStart = dataStart + ifdOffset;
        if (dirStart + 2 <= dataStart + chunkLen) {
          const entryCount = view.getUint16(dirStart, littleEndian);
          for (let i = 0; i < entryCount; i++) {
            const entryOffset = dirStart + 2 + i * 12;
            if (entryOffset + 12 > dataStart + chunkLen) break;
            if (view.getUint16(entryOffset, littleEndian) === 0x0112) {
              const value = view.getUint16(entryOffset + 8, littleEndian);
              return value >= 1 && value <= 8 ? value : 1;
            }
          }
        }
      }
      return 1;
    }

    if (chunkType === 0x49454e44) break; // IEND
    offset += 12 + chunkLen;
  }

  return 1;
}

/**
 * Probes oriented image dimensions using browser decoding (respects EXIF orientation).
 */
export async function probeImageMetadata(file: File): Promise<{
  width?: number;
  height?: number;
  orientation: number;
}> {
  let orientation = 1;
  try {
    const mime = resolveSupportedMimeType(file);
    if (mime === "image/jpeg" || mime === "image/png") {
      // Read only first 128 KB for fast EXIF header inspection
      const headerSlice = await file.slice(0, 128 * 1024).arrayBuffer();
      orientation =
        mime === "image/jpeg"
          ? getJpegExifOrientation(headerSlice)
          : getPngExifOrientation(headerSlice);
    }
  } catch {
    orientation = 1;
  }

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      const dims = { width: bitmap.width, height: bitmap.height, orientation };
      bitmap.close();
      return dims;
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || undefined;
      const height = img.naturalHeight || undefined;
      URL.revokeObjectURL(url);
      resolve({ width, height, orientation });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ orientation });
    };
    img.src = url;
  });
}
