import { describe, expect, it } from 'vitest';
import { defringeCutoutEdges, enhanceGarmentLuminance } from './photoEnhance';

function fillRgba(
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return data;
}

describe('enhanceGarmentLuminance', () => {
  it('lifts dim indoor photo luminance while preserving garment hue ratios', () => {
    const w = 16;
    const h = 16;
    // Dim olive-sage sweater (underexposed)
    const data = fillRgba(w, h, 80, 96, 64);
    // Add slight natural highlight/shadow variation
    data[0] = 100; data[1] = 120; data[2] = 80;
    data[4] = 50; data[5] = 60; data[6] = 40;

    const rBefore = data[4 * 4];
    const gBefore = data[4 * 4 + 1];
    const bBefore = data[4 * 4 + 2];

    const res = enhanceGarmentLuminance(data, w, h);
    expect(res.applied).toBe(true);
    expect(res.reason).toBe('enhanced');

    const rAfter = data[4 * 4];
    const gAfter = data[4 * 4 + 1];
    const bAfter = data[4 * 4 + 2];

    // Brightness lifted cleanly
    expect(gAfter).toBeGreaterThan(gBefore);

    // Hue ordering and approximate ratio preserved (no channel clipping distortion)
    expect(gAfter).toBeGreaterThan(rAfter);
    expect(rAfter).toBeGreaterThan(bAfter);
    const ratioBefore = rBefore / bBefore;
    const ratioAfter = rAfter / bAfter;
    expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThan(0.15);
  });

  it('protects matte black leather / charcoal garments from washing out to grey', () => {
    const data = fillRgba(16, 16, 26, 26, 28);
    const snapshot = new Uint8ClampedArray(data);
    const res = enhanceGarmentLuminance(data, 16, 16);
    expect(res.applied).toBe(false);
    expect(res.reason).toBe('dark_garment_guard');
    expect(data).toEqual(snapshot);
  });

  it('protects high-key white linen / cream shirts from turning muddy grey', () => {
    const data = fillRgba(16, 16, 232, 228, 220);
    const snapshot = new Uint8ClampedArray(data);
    const res = enhanceGarmentLuminance(data, 16, 16);
    expect(res.applied).toBe(false);
    expect(res.reason).toBe('high_key_guard');
    expect(data).toEqual(snapshot);
  });

  it('skips already well-balanced studio images / AI flat-lays (no-op)', () => {
    const w = 16;
    const h = 16;
    const data = fillRgba(w, h, 128, 128, 128);
    // Give full dynamic range: p2 <= 18, p98 >= 232, p50 ~ 128
    for (let i = 0; i < 12; i++) {
      data[i * 4] = 10; data[i * 4 + 1] = 10; data[i * 4 + 2] = 10;
    }
    for (let i = 12; i < 24; i++) {
      data[i * 4] = 245; data[i * 4 + 1] = 245; data[i * 4 + 2] = 245;
    }
    const snapshot = new Uint8ClampedArray(data);
    const res = enhanceGarmentLuminance(data, w, h);
    expect(res.applied).toBe(false);
    expect(res.reason).toBe('already_balanced');
    expect(data).toEqual(snapshot);
  });

  it('runs in under 30ms on a 512x512 image buffer', () => {
    const data = fillRgba(512, 512, 95, 110, 82);
    const t0 = performance.now();
    const res = enhanceGarmentLuminance(data, 512, 512);
    const dt = performance.now() - t0;
    expect(res.applied).toBe(true);
    expect(dt).toBeLessThan(30);
  });
});

describe('defringeCutoutEdges', () => {
  it('culls isolated faint specks and decontaminates white-halo edge pixels while preserving soft alpha', () => {
    const w = 10;
    const h = 10;
    // Transparent background
    const data = fillRgba(w, h, 255, 255, 255, 0);

    // Isolated noise speck at (1, 1) with alpha 12
    const speckIdx = (1 * w + 1) * 4;
    data[speckIdx] = 240; data[speckIdx + 1] = 240; data[speckIdx + 2] = 240; data[speckIdx + 3] = 12;

    // Dark navy opaque garment core at (4..6, 4..6)
    for (let y = 4; y <= 6; y++) {
      for (let x = 4; x <= 6; x++) {
        const idx = (y * w + x) * 4;
        data[idx] = 22; data[idx + 1] = 32; data[idx + 2] = 52; data[idx + 3] = 255;
      }
    }

    // Semi-opaque white-halo fringe pixel at (3, 5) with alpha 140
    const edgeIdx = (5 * w + 3) * 4;
    data[edgeIdx] = 235; data[edgeIdx + 1] = 235; data[edgeIdx + 2] = 235; data[edgeIdx + 3] = 140;

    const res = defringeCutoutEdges(data, w, h);
    expect(res.culledSpecks).toBe(1);
    expect(data[speckIdx + 3]).toBe(0);

    expect(res.decontaminatedPixels).toBeGreaterThanOrEqual(1);
    // Soft alpha preserved (not hard-eroded to 0) while halo RGB matches navy interior
    expect(data[edgeIdx + 3]).toBe(140);
    expect(data[edgeIdx]).toBe(22);
    expect(data[edgeIdx + 1]).toBe(32);
    expect(data[edgeIdx + 2]).toBe(52);
  });
});
