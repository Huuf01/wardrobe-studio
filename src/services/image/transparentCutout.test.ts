// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { getCutoutCacheKey, getTransparentCutout, stripStudioBackgroundToTransparent } from './transparentCutout';

vi.mock('./studioCanvas', () => ({
  blobToImage: vi.fn(async () => ({ naturalWidth: 20, naturalHeight: 20 }) as HTMLImageElement),
}));

function fillRect(
  data: Uint8ClampedArray,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  r: number,
  g: number,
  b: number,
  a = 255,
) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * w + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
}

describe('stripStudioBackgroundToTransparent', () => {
  it('strips uniform #F2ECE3 background to alpha=0 and returns tight crop bbox', () => {
    const W = 60;
    const H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    // Warm sand #F2ECE3 studio background (242, 236, 227)
    fillRect(data, W, 0, 0, W, H, 242, 236, 227, 255);
    // Navy sweater centered from (18, 15) to (42, 45)
    fillRect(data, W, 18, 15, 42, 45, 35, 52, 84, 255);

    const res = stripStudioBackgroundToTransparent(data, W, H);

    expect(res.ok).toBe(true);
    // Corner pixel is now completely transparent
    expect(data[3]).toBe(0);
    // Center garment pixel remains fully opaque
    const centerIdx = (30 * W + 30) * 4;
    expect(data[centerIdx + 3]).toBe(255);
    expect(data[centerIdx]).toBe(35);
    // Tight bounding box is much smaller than full 60×60 canvas
    expect(res.bbox.x).toBe(16);
    expect(res.bbox.y).toBe(13);
    expect(res.bbox.width).toBe(28);
    expect(res.bbox.height).toBe(34);
  });

  it('strips pure white studio background cleanly', () => {
    const W = 60;
    const H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    fillRect(data, W, 0, 0, W, H, 255, 255, 255, 255);
    // Olive jacket in center
    fillRect(data, W, 15, 12, 45, 48, 95, 104, 87, 255);

    const res = stripStudioBackgroundToTransparent(data, W, H);

    expect(res.ok).toBe(true);
    expect(data[3]).toBe(0);
    const centerIdx = (30 * W + 30) * 4;
    expect(data[centerIdx + 3]).toBe(255);
    expect(res.bbox.width).toBeLessThan(W);
    expect(res.bbox.height).toBeLessThan(H);
  });

  it('triggers center-bleed safety and leaves pixels untouched when background bleeds into center', () => {
    const W = 60;
    const H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    // Entire frame is uniform warm sand (simulates white-on-white or empty bleed)
    fillRect(data, W, 0, 0, W, H, 242, 236, 227, 255);
    const snapshot = new Uint8ClampedArray(data);

    const res = stripStudioBackgroundToTransparent(data, W, H);

    expect(res.ok).toBe(false);
    expect(res.centerBgRatio).toBeGreaterThan(0.15);
    // Pixel buffer must remain completely unmutated
    expect(data).toEqual(snapshot);
  });

  it('removes tiny disconnected floating shadow specks so bbox and centroidX stay centered', () => {
    const W = 80;
    const H = 80;
    const data = new Uint8ClampedArray(W * H * 4);
    fillRect(data, W, 0, 0, W, H, 242, 236, 227, 255);
    // Centered dark fleece pullover from x=25..55, y=20..60 (center = 40)
    fillRect(data, W, 25, 20, 55, 60, 58, 60, 62, 255);
    // Stray disconnected pale-gray streak far to the right (x=68..71, y=10..15 => 15px vs 1200px garment)
    fillRect(data, W, 68, 10, 71, 15, 210, 210, 210, 255);

    const res = stripStudioBackgroundToTransparent(data, W, H);
    expect(res.ok).toBe(true);
    // Stray speck is cleared to alpha=0 and excluded from tight bbox
    expect(data[(12 * W + 69) * 4 + 3]).toBe(0);
    expect(res.bbox.x + res.bbox.width).toBeLessThanOrEqual(58);
    expect(res.centroidX).toBeGreaterThan(0.45);
    expect(res.centroidX).toBeLessThan(0.55);
  });

  it('preserves both items of a symmetric pair (e.g. left and right shoes)', () => {
    const W = 80;
    const H = 60;
    const data = new Uint8ClampedArray(W * H * 4);
    fillRect(data, W, 0, 0, W, H, 242, 236, 227, 255);
    // Left shoe
    fillRect(data, W, 16, 18, 39, 42, 92, 64, 44, 255);
    // Right shoe (equal size, disconnected by a realistic 2px center gap)
    fillRect(data, W, 41, 18, 64, 42, 92, 64, 44, 255);

    const res = stripStudioBackgroundToTransparent(data, W, H);
    expect(res.ok).toBe(true);
    expect(data[(30 * W + 24) * 4 + 3]).toBe(255);
    expect(data[(30 * W + 56) * 4 + 3]).toBe(255);
  });

  it('strips pale neutral cast-shadow halo beside a dark garment without eroding the garment', () => {
    const W = 80;
    const H = 80;
    const data = new Uint8ClampedArray(W * H * 4);
    fillRect(data, W, 0, 0, W, H, 242, 236, 227, 255);
    // Dark charcoal garment (RGB 52,52,54)
    fillRect(data, W, 20, 20, 50, 60, 52, 52, 54, 255);
    // Pale neutral studio cast shadow directly attached on the right (RGB 218,214,207)
    fillRect(data, W, 50, 22, 60, 60, 218, 214, 207, 255);

    const res = stripStudioBackgroundToTransparent(data, W, H);
    expect(res.ok).toBe(true);
    // Shadow pixel is stripped
    expect(data[(40 * W + 55) * 4 + 3]).toBe(0);
    // Garment remains solid
    expect(data[(40 * W + 35) * 4 + 3]).toBe(255);
    expect(res.bbox.x + res.bbox.width).toBeLessThanOrEqual(53);
  });
});

describe('transparentCutout LRU cache eviction', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('evicts entries past MAX_CACHE_ENTRIES (160) and schedules deferred URL.revokeObjectURL', async () => {
    vi.useFakeTimers();

    const createdUrls: string[] = [];
    const revokedUrls: string[] = [];
    let counter = 0;

    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => {
        counter += 1;
        const url = `blob:cutout-${counter}`;
        createdUrls.push(url);
        return url;
      }),
      revokeObjectURL: vi.fn((url: string) => {
        revokedUrls.push(url);
      }),
    });

    // Minimal canvas mock whose getContext() returns null so getTransparentCutout caches fast fallback URLs
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => null,
      })),
    });

    const makeItem = (i: number): GarmentItem => ({
      id: `lru-${i}`,
      name: `Item ${i}`,
      category: 'tshirts_tops',
      subcategory: 'T-Shirt',
      volumeFit: 'regular',
      cutLength: 'standard',
      texture: 'cotton_jersey',
      pattern: 'solid',
      seasons: ['spring'],
      formality: 'casual',
      colors: [{ hex: '#EFE5D1', name: 'Ecru', undertone: 'warm' }],
      isActive: true,
      imageMode: 'offline_cutout',
      originalBlob: new Blob(['a'], { type: 'image/webp' }),
      thumbnailBlob: new Blob(['b'], { type: 'image/webp' }),
      createdAt: i,
      updatedAt: 1000 + i,
    });

    // Fill 165 distinct cache keys -> 5 oldest entries should be evicted
    for (let i = 1; i <= 165; i++) {
      await getTransparentCutout(makeItem(i));
    }
    expect(createdUrls).toHaveLength(165);
    // Deferred revocation must NOT have fired yet
    expect(revokedUrls).toHaveLength(0);

    // Advance past the 60s deferral window
    vi.advanceTimersByTime(60_000);
    expect(revokedUrls).toEqual([
      'blob:cutout-1',
      'blob:cutout-2',
      'blob:cutout-3',
      'blob:cutout-4',
      'blob:cutout-5',
    ]);

    // Accessing an evicted key regenerates a new object URL; accessing a warm key hits cache
    const countBeforeWarm = createdUrls.length;
    await getTransparentCutout(makeItem(165));
    expect(createdUrls).toHaveLength(countBeforeWarm);

    await getTransparentCutout(makeItem(1));
    expect(createdUrls).toHaveLength(countBeforeWarm + 1);
  });

  it('uses v3 cache key prefix to invalidate pre-fix cached originals', () => {
    const key = getCutoutCacheKey({
      id: 'x',
      name: 'Overshirt',
      category: 'mid_layers',
      subcategory: 'Overshirt',
      volumeFit: 'regular',
      cutLength: 'standard',
      texture: 'structured_wool',
      pattern: 'solid',
      seasons: ['autumn'],
      formality: 'casual',
      colors: [{ hex: '#555555', name: 'Grey', undertone: 'neutral' }],
      isActive: true,
      imageMode: 'ai_flatlay',
      originalBlob: new Blob(),
      thumbnailBlob: new Blob(),
      createdAt: 1,
      updatedAt: 99,
    });
    expect(key.startsWith('v3:')).toBe(true);
  });
});
