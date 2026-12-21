export interface BgRemovalProgress {
  label: string;
  percent: number;
}

/**
 * Removes the background from an image entirely in the browser using
 * @imgly/background-removal (ONNX/WASM). Dynamically imported so the
 * initial app bundle stays lightweight until the user uses this feature.
 *
 * Returns a transparent PNG File preserving the original filename stem.
 */
export async function removeImageBackground(
  file: File,
  onProgress?: (progress: BgRemovalProgress) => void
): Promise<File> {
  onProgress?.({ label: "Loading AI model…", percent: 5 });

  const { removeBackground } = await import("@imgly/background-removal");

  const blob = await removeBackground(file, {
    model: "isnet_quint8",
    output: {
      format: "image/png",
      quality: 1,
    },
    progress: (key: string, current: number, total: number) => {
      if (!total || total <= 0) return;
      const ratio = Math.min(1, Math.max(0, current / total));
      const percent = Math.round(ratio * 100);
      const lower = key.toLowerCase();
      if (lower.includes("fetch") || lower.includes("download")) {
        onProgress?.({ label: "Downloading model…", percent });
      } else if (lower.includes("compute") || lower.includes("inference")) {
        onProgress?.({ label: "Removing BG…", percent: Math.max(10, percent) });
      } else {
        onProgress?.({ label: "Processing…", percent });
      }
    },
  });

  const stem = file.name.replace(/\.[^.]+$/, "") || "image";
  return new File([blob], `${stem}_nobg.png`, {
    type: "image/png",
    lastModified: Date.now(),
  });
}
