export interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  /** Release any GPU or URL resources held by the decoded image. */
  release(): void;
}

function loadWithImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("This file could not be decoded as an image."));
    image.src = url;
  });
}

/**
 * Decode an image file into something drawable on a canvas. `createImageBitmap`
 * is preferred because it applies EXIF orientation and stays off the main
 * thread; older browsers fall back to an `<img>` element.
 */
export async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // Some browsers reject certain encodings here; try the <img> path next.
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const image = await loadWithImageElement(url);
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width <= 0 || height <= 0) {
      throw new Error("This file could not be decoded as an image.");
    }
    return {
      source: image,
      width,
      height,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
