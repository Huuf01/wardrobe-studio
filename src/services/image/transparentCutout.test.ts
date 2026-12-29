// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { getTransparentCutout, stripStudioBackgroundToTransparent } from './transparentCutout';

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
});
