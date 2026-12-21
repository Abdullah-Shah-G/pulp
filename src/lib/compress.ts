export interface EncodedCandidate<B> {
  blob: B;
  size: number;
}

export type Encoder<B> = (width: number, height: number, quality: number) => Promise<EncodedCandidate<B>>;

export interface TargetOptions<B> {
  width: number;
  height: number;
  targetBytes: number;
  encoder: Encoder<B>;
  /** PNG ignores quality, so only dimensions can shrink its size. */
  lossless?: boolean;
  minQuality?: number;
  maxQuality?: number;
  /** How many times to scale dimensions down when even minQuality is too large. */
  maxScaleRounds?: number;
  /** Number of binary-search steps between minQuality and maxQuality. */
  searchSteps?: number;
}

export interface TargetOutcome<B> {
  blob: B;
  width: number;
  height: number;
  /** Lossy quality that was used, or 1 for lossless output. */
  quality: number;
  withinTarget: boolean;
  attempts: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Encode an image so its byte size fits a target, preferring the highest
 * quality that fits. If even `minQuality` is too big, shrink the dimensions by
 * roughly the area ratio and try again, up to `maxScaleRounds` times.
 */
export async function encodeToTarget<B>(options: TargetOptions<B>): Promise<TargetOutcome<B>> {
  const { encoder, lossless = false } = options;
  const targetBytes = Math.max(1, Math.round(options.targetBytes));
  const minQuality = clamp(options.minQuality ?? 0.25, 0.05, 1);
  const maxQuality = clamp(options.maxQuality ?? 0.92, minQuality, 1);
  const maxScaleRounds = Math.max(0, Math.floor(options.maxScaleRounds ?? 3));
  const searchSteps = Math.max(0, Math.floor(options.searchSteps ?? 6));

  let width = Math.max(1, Math.round(options.width));
  let height = Math.max(1, Math.round(options.height));
  let attempts = 0;

  for (let round = 0; round <= maxScaleRounds; round += 1) {
    if (lossless) {
      const candidate = await encoder(width, height, 1);
      attempts += 1;
      if (candidate.size <= targetBytes || round === maxScaleRounds) {
        return {
          blob: candidate.blob,
          width,
          height,
          quality: 1,
          withinTarget: candidate.size <= targetBytes,
          attempts,
        };
      }
      const factor = clamp(Math.sqrt(targetBytes / candidate.size), 0.45, 0.88);
      width = Math.max(1, Math.round(width * factor));
      height = Math.max(1, Math.round(height * factor));
      continue;
    }

    const high = await encoder(width, height, maxQuality);
    attempts += 1;
    if (high.size <= targetBytes) {
      return { blob: high.blob, width, height, quality: maxQuality, withinTarget: true, attempts };
    }

    const low = await encoder(width, height, minQuality);
    attempts += 1;
    if (low.size <= targetBytes) {
      let lo = minQuality;
      let hi = maxQuality;
      let bestQuality = minQuality;
      let bestBlob = low.blob;
      for (let step = 0; step < searchSteps; step += 1) {
        const mid = Math.round(((lo + hi) / 2) * 100) / 100;
        if (mid <= lo + 0.005 || mid >= hi - 0.005) break;
        const candidate = await encoder(width, height, mid);
        attempts += 1;
        if (candidate.size <= targetBytes) {
          lo = mid;
          bestQuality = mid;
          bestBlob = candidate.blob;
        } else {
          hi = mid;
        }
      }
      return { blob: bestBlob, width, height, quality: bestQuality, withinTarget: true, attempts };
    }

    if (round === maxScaleRounds) {
      return { blob: low.blob, width, height, quality: minQuality, withinTarget: false, attempts };
    }

    const factor = clamp(Math.sqrt(targetBytes / low.size), 0.45, 0.85);
    width = Math.max(1, Math.round(width * factor));
    height = Math.max(1, Math.round(height * factor));
  }

  // Unreachable: the loop returns on its final round.
  throw new Error("encodeToTarget exhausted its rounds without a result.");
}
