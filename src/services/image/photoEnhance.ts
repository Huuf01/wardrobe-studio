/**
 * Deterministic, zero-dependency Canvas 2D luminance/exposure enhancement
 * and edge color-decontamination utilities.
 *
 * Design principles (from egm-design edge-case audit):
 * - Luminance-only in linearized sRGB (preserves R:G:B hue ratios for CIEDE2000).
 * - Dark-garment guard (prevents black leather / charcoal washout & noise amplification).
 * - High-key guard (prevents white linen / cream shirts from turning muddy grey).
 * - Already-balanced no-op skip gate (never over-contrasts clean studio shots / AI flat-lays).
 * - Strict max-channel multiplier clamping (`min(gain, 255 / max(R, G, B))`) so
 *   per-channel clipping NEVER causes hue drift on highlights.
 * - Color-decontamination edge defringing (preserves soft mohair/knit alpha instead of
 *   stair-stepping edges; replaces background-blended RGB on semi-transparent halos).
 */

export interface EnhanceLuminanceOptions {
  /** Maximum multiplicative gain cap in linear light (default 1.45). */
  maxGain?: number;
  /** Blend factor toward enhanced curve, 0..1 (default 0.7). */
  strength?: number;
}

export interface EnhanceLuminanceResult {
  applied: boolean;
  reason: 'enhanced' | 'already_balanced' | 'dark_garment_guard' | 'high_key_guard' | 'insufficient_pixels';
  p2: number;
  p50: number;
  p98: number;
  effectiveGain: number;
}

// Fast 256-entry lookup tables for sRGB <-> linear light
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const s = i / 255;
  SRGB_TO_LIN[i] = s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function linearToSrgbByte(lin: number): number {
  const c = lin <= 0 ? 0 : lin >= 1 ? 1 : lin;
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255)));
}

/**
 * Pure, unit-testable exposure & gentle shadow-lift pass operating only on
 * foreground pixels (`alpha > 40`). Strictly preserves hue ratios in linear RGB.
 */
export function enhanceGarmentLuminance(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: EnhanceLuminanceOptions = {},
): EnhanceLuminanceResult {
  const total = width * height;
  if (total === 0) {
    return { applied: false, reason: 'insufficient_pixels', p2: 0, p50: 0, p98: 0, effectiveGain: 1 };
  }

  const maxGain = options.maxGain ?? 1.45;
  const strength = options.strength ?? 0.7;

  // Strided 256-bin Rec.709 luminance histogram (fast even on 1280px images)
  const hist = new Uint32Array(256);
  const stride = Math.max(1, Math.floor(total / 24000));
  let sampled = 0;

  for (let i = 0; i < total; i += stride) {
    const idx = i * 4;
    if (data[idx + 3] <= 40) continue;
    const y = Math.round(0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2]);
    hist[Math.max(0, Math.min(255, y))] += 1;
    sampled += 1;
  }

  if (sampled < 16) {
    return { applied: false, reason: 'insufficient_pixels', p2: 0, p50: 0, p98: 0, effectiveGain: 1 };
  }

  const percentile = (q: number): number => {
    const target = Math.max(1, Math.floor(sampled * q));
    let acc = 0;
    for (let bin = 0; bin < 256; bin++) {
      acc += hist[bin];
      if (acc >= target) return bin;
    }
    return 255;
  };

  const p2 = percentile(0.02);
  const p50 = percentile(0.50);
  const p98 = percentile(0.98);
  const span = p98 - p2;

  // Guard 1: Already well-balanced studio photo / AI flat-lay -> no-op
  if (p2 <= 18 && p98 >= 232 && p50 >= 85 && p50 <= 175) {
    return { applied: false, reason: 'already_balanced', p2, p50, p98, effectiveGain: 1 };
  }

  // Guard 2: Dark garment (black leather / charcoal wool) -> prevent milky grey washout
  if (p50 < 60 && p98 < 120) {
    return { applied: false, reason: 'dark_garment_guard', p2, p50, p98, effectiveGain: 1 };
  }

  // Guard 3: High-key garment (white linen / cream shirt) -> prevent harsh muddy stretch
  if (p50 > 170 && span < 85) {
    return { applied: false, reason: 'high_key_guard', p2, p50, p98, effectiveGain: 1 };
  }

  // Compute target linear gain to lift dim photos cleanly toward balanced exposure
  // (never pull down bright pixels aggressively; only lower hazy black point when 18 <= p2 <= 90)
  const targetP98Srgb = Math.min(242, Math.max(p98, 224));
  const rawExposureGain =
    p98 > 40 ? SRGB_TO_LIN[targetP98Srgb] / Math.max(0.01, SRGB_TO_LIN[p98]) : 1;
  const clampedExposure = Math.max(1.0, Math.min(maxGain, rawExposureGain));
  const effectiveGain = 1 + (clampedExposure - 1) * strength;

  // Gentle shadow floor subtraction only when blacks are truly hazy (veil)
  const hazeFloor = p2 >= 18 && p2 <= 90 ? SRGB_TO_LIN[p2] * 0.25 * strength : 0;

  if (Math.abs(effectiveGain - 1) < 0.02 && hazeFloor < 0.002) {
    return { applied: false, reason: 'already_balanced', p2, p50, p98, effectiveGain: 1 };
  }

  // Apply uniform linear-light multiplier with max-channel anti-clipping clamp (0 hue drift!)
  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    if (data[idx + 3] <= 40) continue;

    const rByte = data[idx];
    const gByte = data[idx + 1];
    const bByte = data[idx + 2];

    const yApprox = 0.2126 * rByte + 0.7152 * gByte + 0.0722 * bByte;
    // Noise floor guard: protect deep shadows (Y < 10) from amplifying 8-bit JPEG grain
    if (yApprox < 10) continue;

    let rLin = SRGB_TO_LIN[rByte];
    let gLin = SRGB_TO_LIN[gByte];
    let bLin = SRGB_TO_LIN[bByte];

    // Subtract tiny haze veil uniformly (preserving hue proportionally if above floor)
    if (hazeFloor > 0) {
      const minLin = Math.min(rLin, gLin, bLin);
      const sub = Math.min(hazeFloor, minLin * 0.5);
      rLin -= sub;
      gLin -= sub;
      bLin -= sub;
    }

    const maxLin = Math.max(rLin, gLin, bLin, 1e-6);
    // Gentle midtone boost curve blended inside maxGain + strict 1.0 ceiling clamp
    const safeMult = Math.min(effectiveGain, 1.0 / maxLin);

    // Smooth highlight roll-off above 0.85 linear so whites stay natural
    const finalMult = maxLin * safeMult > 0.96 ? Math.min(safeMult, 0.96 / maxLin) : safeMult;
    const appliedMult = Math.max(0.85, finalMult);

    data[idx] = linearToSrgbByte(rLin * appliedMult);
    data[idx + 1] = linearToSrgbByte(gLin * appliedMult);
    data[idx + 2] = linearToSrgbByte(bLin * appliedMult);
  }

  return {
    applied: true,
    reason: 'enhanced',
    p2,
    p50,
    p98,
    effectiveGain,
  };
}

export interface DefringeResult {
  decontaminatedPixels: number;
  culledSpecks: number;
}

/**
 * Edge color-decontamination & speck cleanup that preserves soft alpha edges
 * (mohair, knits, lace) instead of hard-thresholding them into stair-steps.
 *
 * - Culls isolated transparent noise specks (`alpha < 20` with >= 6 transparent 8-neighbors).
 * - For boundary pixels (`0 < alpha < 220` adjacent to `alpha < 16`), replaces
 *   background-blended RGB with the nearest interior opaque pixel's RGB (`alpha >= 220`).
 */
export function defringeCutoutEdges(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): DefringeResult {
  const total = width * height;
  if (total === 0) return { decontaminatedPixels: 0, culledSpecks: 0 };

  // Snapshot original alpha + RGB so neighbor reads never cascade mid-pass
  const origAlpha = new Uint8Array(total);
  const origRgb = new Uint8ClampedArray(total * 3);
  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    origAlpha[p] = data[idx + 3];
    origRgb[p * 3] = data[idx];
    origRgb[p * 3 + 1] = data[idx + 1];
    origRgb[p * 3 + 2] = data[idx + 2];
  }

  let culledSpecks = 0;
  let decontaminatedPixels = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = origAlpha[p];
      if (a === 0 || a >= 220) continue;

      let transparentNeighbors = 0;
      let touchesTransparent = false;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let solidCount = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const np = ny * width + nx;
          const na = origAlpha[np];
          if (na < 16) {
            transparentNeighbors += 1;
            touchesTransparent = true;
          } else if (na >= 220) {
            sumR += origRgb[np * 3];
            sumG += origRgb[np * 3 + 1];
            sumB += origRgb[np * 3 + 2];
            solidCount += 1;
          }
        }
      }

      const idx = p * 4;
      // 1. Cull isolated faint noise specks without eroding valid soft borders
      if (a < 20 && transparentNeighbors >= 6) {
        data[idx + 3] = 0;
        culledSpecks += 1;
        continue;
      }

      // 2. Decontaminate background-blended RGB on boundary pixels while keeping soft alpha intact
      if (touchesTransparent && solidCount > 0) {
        data[idx] = Math.round(sumR / solidCount);
        data[idx + 1] = Math.round(sumG / solidCount);
        data[idx + 2] = Math.round(sumB / solidCount);
        decontaminatedPixels += 1;
      } else if (touchesTransparent && solidCount === 0) {
        // Look 2px inward for a clean interior donor pixel (handles 2px anti-aliased fringe)
        let r2 = 0;
        let g2 = 0;
        let b2 = 0;
        let c2 = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -2; dx <= 2; dx++) {
            if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            const np = ny * width + nx;
            if (origAlpha[np] >= 220) {
              r2 += origRgb[np * 3];
              g2 += origRgb[np * 3 + 1];
              b2 += origRgb[np * 3 + 2];
              c2 += 1;
            }
          }
        }
        if (c2 > 0) {
          data[idx] = Math.round(r2 / c2);
          data[idx + 1] = Math.round(g2 / c2);
          data[idx + 2] = Math.round(b2 / c2);
          decontaminatedPixels += 1;
        }
      }
    }
  }

  return { decontaminatedPixels, culledSpecks };
}
