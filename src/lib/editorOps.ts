export type EditorStyle = "color" | "grayscale" | "sepia" | "invert";

export interface EditorSettings {
  /** -100..100, 0 leaves pixels alone. */
  brightness: number;
  /** -100..100. */
  contrast: number;
  /** -100 (greyscale) .. 100 (vivid). */
  saturation: number;
  /** -100 (cooler) .. 100 (warmer). */
  warmth: number;
  style: EditorStyle;
}

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  style: "color",
};

export function isDefaultEditorSettings(settings: EditorSettings): boolean {
  return (
    settings.brightness === 0 &&
    settings.contrast === 0 &&
    settings.saturation === 0 &&
    settings.warmth === 0 &&
    settings.style === "color"
  );
}

/**
 * Apply colour adjustments to RGBA pixel data in place.
 *
 * Order: warmth → brightness → contrast → saturation → style. The loop is
 * plain arithmetic on Uint8ClampedArray so it behaves the same across browsers.
 */
export function applyAdjustments(data: Uint8ClampedArray, settings: EditorSettings): void {
  const brightness = settings.brightness * 2.55;
  const contrastValue = settings.contrast * 2.55;
  const contrastFactor = (259 * (contrastValue + 255)) / (255 * (259 - contrastValue));
  const saturation = 1 + settings.saturation / 100;
  const white = settings.warmth * 0.55;

  for (let index = 0; index < data.length; index += 4) {
    let red = data[index]! + brightness + white;
    let green = data[index + 1]! + brightness + white * 0.12;
    let blue = data[index + 2]! + brightness - white;

    red = contrastFactor * (red - 128) + 128;
    green = contrastFactor * (green - 128) + 128;
    blue = contrastFactor * (blue - 128) + 128;

    const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    red = luma + (red - luma) * saturation;
    green = luma + (green - luma) * saturation;
    blue = luma + (blue - luma) * saturation;

    if (settings.style === "grayscale") {
      red = luma;
      green = luma;
      blue = luma;
    } else if (settings.style === "sepia") {
      const sepiaRed = 0.393 * red + 0.769 * green + 0.189 * blue;
      const sepiaGreen = 0.349 * red + 0.686 * green + 0.168 * blue;
      const sepiaBlue = 0.272 * red + 0.534 * green + 0.131 * blue;
      red = sepiaRed;
      green = sepiaGreen;
      blue = sepiaBlue;
    } else if (settings.style === "invert") {
      red = 255 - red;
      green = 255 - green;
      blue = 255 - blue;
    }

    data[index] = red;
    data[index + 1] = green;
    data[index + 2] = blue;
    // Alpha (index + 3) is untouched.
  }
}
