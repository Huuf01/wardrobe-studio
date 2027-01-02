import { describe, expect, it } from 'vitest';
import {
  extractDominantColorsFromImageData,
  hardenAlphaChannel,
  hasTransparentPixels,
  STUDIO_BG_HEX,
  unifyStudioBackgroundImageData,
} from './studioCanvas';

describe('extractDominantColorsFromImageData', () => {
  it('strictly ignores transparent background pixels and preserves garment hue', () => {
    // 100 pixels: 80 transparent neon-magenta background pixels + 20 opaque olive garment pixels
    const pixels = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 80; i++) {
      pixels[i * 4] = 255;
      pixels[i * 4 + 1] = 0;
      pixels[i * 4 + 2] = 255;
      pixels[i * 4 + 3] = 0; // transparent background
    }
    for (let i = 80; i < 100; i++) {
      pixels[i * 4] = 96;
      pixels[i * 4 + 1] = 108;
      pixels[i * 4 + 2] = 68;
      pixels[i * 4 + 3] = 255; // opaque olive garment
    }

    const colors = extractDominantColorsFromImageData(pixels, 3);
    expect(colors).toHaveLength(1);
    expect(colors[0].hex).toBe('#606C44');
    expect(colors[0].undertone).toBe('warm');
  });

  it('returns multiple distinct dominant colors sorted by frequency', () => {
    const pixels = new Uint8ClampedArray(100 * 4);
    // 70 navy pixels
    for (let i = 0; i < 70; i++) {
      pixels[i * 4] = 30;
      pixels[i * 4 + 1] = 44;
      pixels[i * 4 + 2] = 70;
      pixels[i * 4 + 3] = 255;
    }
    // 30 cream stripe pixels
    for (let i = 70; i < 100; i++) {
      pixels[i * 4] = 235;
      pixels[i * 4 + 1] = 228;
      pixels[i * 4 + 2] = 212;
      pixels[i * 4 + 3] = 255;
    }

    const colors = extractDominantColorsFromImageData(pixels, 3);
    expect(colors.length).toBeGreaterThanOrEqual(2);
    expect(colors[0].hex).toBe('#1E2C46');
    expect(colors[1].hex).toBe('#EBE4D4');
  });
});

describe('hardenAlphaChannel', () => {
  it('clears background noise, solidifies semi-transparent leather, and ramps edges smoothly', () => {
    // 4 RGBA pixels with alphas: 10 (bg noise), 40 (edge mid-ramp), 80 (ghosted leather), 255 (solid)
    const data = new Uint8ClampedArray([
      0, 0, 0, 10,
      0, 0, 0, 40,
      0, 0, 0, 80,
      0, 0, 0, 255,
    ]);
    hardenAlphaChannel(data);
    expect(data[3]).toBe(0);
    expect(data[7]).toBeGreaterThan(0);
    expect(data[7]).toBeLessThan(255);
    expect(data[11]).toBe(255);
    expect(data[15]).toBe(255);
  });
});

function makeFilledImage(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return data;
}

function setPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  const idx = (y * width + x) * 4;
  data[idx] = r;
  data[idx + 1] = g;
  data[idx + 2] = b;
  data[idx + 3] = a;
}

function getPixel(data: Uint8ClampedArray, width: number, x: number, y: number) {
  const idx = (y * width + x) * 4;
  return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

describe('unifyStudioBackgroundImageData', () => {
  it('normalizes drifting warm beige and greenish-gray studio backgrounds to exact #F2ECE3', () => {
    expect(STUDIO_BG_HEX).toBe('#F2ECE3');

    const backdrops: [number, number, number][] = [
      [235, 227, 210], // #EBE3D2 warm beige
      [232, 234, 226], // #E8EAE2 greenish-gray
    ];

    for (const [bgR, bgG, bgB] of backdrops) {
      const w = 16;
      const h = 16;
      const data = makeFilledImage(w, h, bgR, bgG, bgB);
      // Dark navy garment centered in the middle (64/256 = 25% foreground, 75% bg)
      for (let y = 4; y <= 11; y++) {
        for (let x = 4; x <= 11; x++) {
          setPixel(data, w, x, y, 28, 42, 68);
        }
      }

      const res = unifyStudioBackgroundImageData(data, w, h);
      expect(res.ok).toBe(true);

      // Outer studio corners become exact #F2ECE3 (242, 236, 227)
      expect(getPixel(data, w, 0, 0)).toEqual([242, 236, 227, 255]);
      expect(getPixel(data, w, w - 1, 0)).toEqual([242, 236, 227, 255]);
      expect(getPixel(data, w, 0, h - 1)).toEqual([242, 236, 227, 255]);
      expect(getPixel(data, w, w - 1, h - 1)).toEqual([242, 236, 227, 255]);

      // Dark garment interior pixels stay untouched
      expect(getPixel(data, w, 7, 7)).toEqual([28, 42, 68, 255]);
      expect(getPixel(data, w, 8, 8)).toEqual([28, 42, 68, 255]);
    }
  });

  it('protects a bright white shirt interior surrounded by a subtle darker seam', () => {
    const w = 14;
    const h = 14;
    // Studio backdrop #ECEBE4 (236, 235, 228)
    const data = makeFilledImage(w, h, 236, 235, 228);

    // Subtle darker seam border #C8C6C0 (200, 198, 192) around white shirt
    for (let y = 4; y <= 9; y++) {
      for (let x = 4; x <= 9; x++) {
        const isBorder = x === 4 || x === 9 || y === 4 || y === 9;
        if (isBorder) {
          setPixel(data, w, x, y, 200, 198, 192);
        } else {
          // Bright white shirt #F7F7F7 (247, 247, 247)
          setPixel(data, w, x, y, 247, 247, 247);
        }
      }
    }

    const res = unifyStudioBackgroundImageData(data, w, h);
    expect(res.ok).toBe(true);

    // Outer background unified to #F2ECE3
    expect(getPixel(data, w, 0, 0)).toEqual([242, 236, 227, 255]);
    expect(getPixel(data, w, 2, 7)).toEqual([242, 236, 227, 255]);

    // White shirt interior remains completely untouched (#F7F7F7)
    expect(getPixel(data, w, 6, 6)).toEqual([247, 247, 247, 255]);
    expect(getPixel(data, w, 7, 7)).toEqual([247, 247, 247, 255]);
  });

  it('blocks warm backdrop from flooding into cool-white shirt even with no dark seam', () => {
    const w = 16;
    const h = 16;
    // Warm studio backdrop #ECEBE4 (236, 235, 228): r-b = 8, g-b = 7
    const data = makeFilledImage(w, h, 236, 235, 228);

    // Cool-white sunlit shirt #F5F6F8 (245, 246, 248): r-b = -3 (diff = 11 > 7), no dark seam
    for (let y = 4; y <= 11; y++) {
      for (let x = 4; x <= 11; x++) {
        setPixel(data, w, x, y, 245, 246, 248);
      }
    }

    const res = unifyStudioBackgroundImageData(data, w, h);
    expect(res.ok).toBe(true);

    // Outer backdrop unified to #F2ECE3
    expect(getPixel(data, w, 0, 0)).toEqual([242, 236, 227, 255]);

    // Cool-white shirt interior stays completely untouched (#F5F6F8)
    expect(getPixel(data, w, 7, 7)).toEqual([245, 246, 248, 255]);
    expect(getPixel(data, w, 8, 8)).toEqual([245, 246, 248, 255]);
  });

  it('aborts non-destructively when flood-fill bleeds into the image center', () => {
    const w = 30;
    const h = 30;
    // Backdrop (236, 235, 228) and garment with identical tint and delta inside stepTol (240, 239, 232)
    const data = makeFilledImage(w, h, 236, 235, 228);
    for (let y = 8; y <= 21; y++) {
      for (let x = 8; x <= 21; x++) {
        setPixel(data, w, x, y, 240, 239, 232);
      }
    }
    const snapshot = new Uint8ClampedArray(data);

    const res = unifyStudioBackgroundImageData(data, w, h);
    expect(res.ok).toBe(false);
    expect(res.centerBgRatio).toBeGreaterThan(0.15);
    // Data must be completely untouched so caller can safely run ML fallback
    expect(data).toEqual(snapshot);
  });
});

describe('hasTransparentPixels', () => {
  it('returns false for fully opaque RGBA buffers', () => {
    const data = makeFilledImage(4, 4, 242, 236, 227, 255);
    expect(hasTransparentPixels(data)).toBe(false);
  });

  it('returns true when any pixel has alpha below 250', () => {
    const data = makeFilledImage(4, 4, 242, 236, 227, 255);
    setPixel(data, 4, 2, 1, 100, 100, 100, 200);
    expect(hasTransparentPixels(data)).toBe(true);
  });
});
