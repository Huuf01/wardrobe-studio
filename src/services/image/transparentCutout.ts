import { useEffect, useState } from 'react';
import { getActiveGarmentBlob } from '../../db/database';
import type { GarmentItem } from '../../types/wardrobe';
import { blobToImage } from './studioCanvas';

export const CUTOUT_MAX_DIM = 640;
const MAX_CACHE_ENTRIES = 160;

export interface TransparentCutoutResult {
  ok: boolean;
  bbox: { x: number; y: number; width: number; height: number };
  centerBgRatio: number;
  totalBgRatio: number;
  centroidX: number;
}

export interface CachedCutout {
  url: string;
  blob: Blob;
  isTransparent: boolean;
  width: number;
  height: number;
  centroidX: number;
}

function medianChannel(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 === 1
    ? values[mid]
    : Math.round((values[mid - 1] + values[mid]) / 2);
}

/**
 * Pure, unit-testable studio background stripper that converts uniform studio
 * backgrounds (such as #F2ECE3 warm sand or pure white) to true transparency
 * (alpha = 0) using 4-corner median sampling, edge-connected BFS flood-fill,
 * chromaticity/tint + neighbor-step guards, a non-destructive center-bleed
 * safety check, and 2-pass anti-aliased fringe attenuation.
 *
 * Returns a tight bounding box around the remaining opaque foreground.
 */
export function stripStudioBackgroundToTransparent(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): TransparentCutoutResult {
  const total = width * height;
  const fullBox = { x: 0, y: 0, width, height };
  if (total === 0) {
    return { ok: false, bbox: fullBox, centerBgRatio: 0, totalBgRatio: 0, centroidX: 0.5 };
  }

  const sampleR: number[] = [];
  const sampleG: number[] = [];
  const sampleB: number[] = [];
  let transparentCorners = 0;

  const pushSample = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    const idx = (cy * width + cx) * 4;
    if (data[idx + 3] < 40) {
      transparentCorners += 1;
      return;
    }
    sampleR.push(data[idx]);
    sampleG.push(data[idx + 1]);
    sampleB.push(data[idx + 2]);
  };

  if (width >= 10 && height >= 10) {
    const patchSize = Math.min(5, Math.floor(Math.min(width, height) / 4));
    const inset = 2;
    const xStarts = [inset, width - inset - patchSize];
    const yStarts = [inset, height - inset - patchSize];
    for (const xs of xStarts) {
      for (const ys of yStarts) {
        for (let dy = 0; dy < patchSize; dy++) {
          for (let dx = 0; dx < patchSize; dx++) {
            pushSample(xs + dx, ys + dy);
          }
        }
      }
    }
  } else {
    pushSample(0, 0);
    pushSample(width - 1, 0);
    pushSample(0, height - 1);
    pushSample(width - 1, height - 1);
  }

  // If the image already has transparent corners, compute its tight bounding box directly
  if (sampleR.length === 0 && transparentCorners > 0) {
    const bbox = computeTightAlphaBBox(data, width, height, 2);
    return {
      ok: true,
      bbox,
      centerBgRatio: 0,
      totalBgRatio: 0,
      centroidX: computeCentroidX(data, width, bbox),
    };
  }

  const refR = sampleR.length > 0 ? medianChannel(sampleR) : 242;
  const refG = sampleG.length > 0 ? medianChannel(sampleG) : 236;
  const refB = sampleB.length > 0 ? medianChannel(sampleB) : 227;

  const distSq = (
    r1: number,
    g1: number,
    b1: number,
    r2: number,
    g2: number,
    b2: number,
  ) => {
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return dr * dr + dg * dg + db * db;
  };

  const seedTolSq = 18 * 18;
  const bgTolSq = 20 * 20;
  const stepTolSq = 8 * 8;
  const fringeTolSq = 44 * 44;

  const refRB = refR - refB;
  const refGB = refG - refB;
  const matchesTint = (r: number, g: number, b: number) =>
    Math.abs(r - b - refRB) <= 7 && Math.abs(g - b - refGB) <= 7;

  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const p = y * width + x;
    if (isBg[p]) return;
    const idx = p * 4;
    const pR = data[idx];
    const pG = data[idx + 1];
    const pB = data[idx + 2];
    const pA = data[idx + 3];
    if (
      pA < 40 ||
      (distSq(pR, pG, pB, refR, refG, refB) <= seedTolSq && matchesTint(pR, pG, pB))
    ) {
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    if (height > 1) trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    if (width > 1) trySeed(width - 1, y);
  }

  const tryExpand = (x: number, y: number, qR: number, qG: number, qB: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (isBg[p]) return;
    const idx = p * 4;
    const pR = data[idx];
    const pG = data[idx + 1];
    const pB = data[idx + 2];
    const pA = data[idx + 3];
    if (
      pA < 40 ||
      (distSq(pR, pG, pB, refR, refG, refB) <= bgTolSq &&
        distSq(pR, pG, pB, qR, qG, qB) <= stepTolSq &&
        matchesTint(pR, pG, pB))
    ) {
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  while (head < tail) {
    const q = queue[head++];
    const qIdx = q * 4;
    const qR = data[qIdx];
    const qG = data[qIdx + 1];
    const qB = data[qIdx + 2];
    const x = q % width;
    const y = (q - x) / width;
    tryExpand(x + 1, y, qR, qG, qB);
    tryExpand(x - 1, y, qR, qG, qB);
    tryExpand(x, y + 1, qR, qG, qB);
    tryExpand(x, y - 1, qR, qG, qB);
  }

  // Non-destructive center-bleed safety check before mutating any pixel
  const totalBgRatio = tail / total;
  let centerBgRatio = 0;
  const checkCenter = width >= 24 && height >= 24;
  if (checkCenter) {
    const x0 = Math.floor(width * 0.38);
    const x1 = Math.ceil(width * 0.62);
    const y0 = Math.floor(height * 0.38);
    const y1 = Math.ceil(height * 0.62);
    let centerTotal = 0;
    let centerBg = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        centerTotal += 1;
        if (isBg[y * width + x]) centerBg += 1;
      }
    }
    centerBgRatio = centerTotal > 0 ? centerBg / centerTotal : 0;
  }

  // Abort non-destructively on busy/bleeding real-world backgrounds or virtually empty frames
  if ((checkCenter && centerBgRatio > 0.15) || totalBgRatio > 0.85 || totalBgRatio < 0.04) {
    return { ok: false, bbox: fullBox, centerBgRatio, totalBgRatio, centroidX: 0.5 };
  }

  // Strip pale neutral cast-shadow halos connected to the background (e.g. soft studio
  // drop shadows right beside AI Flat-Lay garments) without eating into colored fabric.
  const refLum = 0.299 * refR + 0.587 * refG + 0.114 * refB;
  const shadowFloor = Math.max(150, refLum - 52);
  let sHead = 0;
  let sTail = tail;
  while (sHead < sTail) {
    const q = queue[sHead++];
    const qIdx = q * 4;
    const qLum = 0.299 * data[qIdx] + 0.587 * data[qIdx + 1] + 0.114 * data[qIdx + 2];
    const x = q % width;
    const y = (q - x) / width;

    const tryShadow = (nx: number, ny: number) => {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
      const np = ny * width + nx;
      if (isBg[np]) return;
      const nIdx = np * 4;
      const r = data[nIdx];
      const g = data[nIdx + 1];
      const b = data[nIdx + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Only peel neutral pale shadows that are strictly lighter than shadowFloor,
      // stay neutral (low chroma), and transition gradually from adjacent background/shadow.
      if (
        sat <= 16 &&
        lum >= shadowFloor &&
        lum <= refLum + 10 &&
        Math.abs(lum - qLum) <= 34 &&
        matchesTint(r, g, b)
      ) {
        isBg[np] = 1;
        queue[sTail++] = np;
      }
    };
    tryShadow(x + 1, y);
    tryShadow(x - 1, y);
    tryShadow(x, y + 1);
    tryShadow(x, y - 1);
  }

  // Re-check center bleed after shadow pass; fall back cleanly if a light garment was penetrated
  if (checkCenter) {
    const x0 = Math.floor(width * 0.38);
    const x1 = Math.ceil(width * 0.62);
    const y0 = Math.floor(height * 0.38);
    const y1 = Math.ceil(height * 0.62);
    let centerTotal = 0;
    let centerBg = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        centerTotal += 1;
        if (isBg[y * width + x]) centerBg += 1;
      }
    }
    const postCenterBgRatio = centerTotal > 0 ? centerBg / centerTotal : 0;
    if (postCenterBgRatio > 0.2) {
      return { ok: false, bbox: fullBox, centerBgRatio: postCenterBgRatio, totalBgRatio: sTail / total, centroidX: 0.5 };
    }
  }

  // Remove tiny disconnected foreground islands (e.g. stray AI shadow streaks or dust specks)
  // while keeping valid paired items such as left + right shoes (>= 8% of largest component).
  const compId = new Int32Array(total);
  const compSizes: number[] = [0];
  const compQueue = new Int32Array(total);
  let nextComp = 1;
  let maxCompSize = 0;
  let totalFg = 0;

  for (let start = 0; start < total; start++) {
    if (isBg[start] || compId[start] !== 0) continue;
    const id = nextComp++;
    let cHead = 0;
    let cTail = 0;
    compId[start] = id;
    compQueue[cTail++] = start;
    while (cHead < cTail) {
      const p = compQueue[cHead++];
      const x = p % width;
      const y = (p - x) / width;
      if (x > 0 && !isBg[p - 1] && compId[p - 1] === 0) {
        compId[p - 1] = id;
        compQueue[cTail++] = p - 1;
      }
      if (x < width - 1 && !isBg[p + 1] && compId[p + 1] === 0) {
        compId[p + 1] = id;
        compQueue[cTail++] = p + 1;
      }
      if (y > 0 && !isBg[p - width] && compId[p - width] === 0) {
        compId[p - width] = id;
        compQueue[cTail++] = p - width;
      }
      if (y < height - 1 && !isBg[p + width] && compId[p + width] === 0) {
        compId[p + width] = id;
        compQueue[cTail++] = p + width;
      }
    }
    compSizes.push(cTail);
    totalFg += cTail;
    if (cTail > maxCompSize) maxCompSize = cTail;
  }

  if (maxCompSize > 0 && compSizes.length > 2) {
    const minKeep = Math.max(Math.floor(maxCompSize * 0.08), Math.floor(totalFg * 0.015));
    for (let p = 0; p < total; p++) {
      const id = compId[p];
      if (id > 0 && compSizes[id] < minKeep) {
        isBg[p] = 1;
      }
    }
  }

  // 2-pass anti-aliased boundary distance marking
  const fringeDist = new Uint8Array(total);
  for (let pass = 1; pass <= 2; pass++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (isBg[p] || fringeDist[p] !== 0) continue;
        const prev = pass - 1;
        const adj =
          (x > 0 && (prev === 0 ? isBg[p - 1] === 1 : fringeDist[p - 1] === prev)) ||
          (x < width - 1 && (prev === 0 ? isBg[p + 1] === 1 : fringeDist[p + 1] === prev)) ||
          (y > 0 && (prev === 0 ? isBg[p - width] === 1 : fringeDist[p - width] === prev)) ||
          (y < height - 1 &&
            (prev === 0 ? isBg[p + width] === 1 : fringeDist[p + width] === prev));
        if (adj) {
          fringeDist[p] = pass;
        }
      }
    }
  }

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    if (isBg[p]) {
      data[idx + 3] = 0;
      continue;
    }

    const d = fringeDist[p];
    if (d === 0) continue;

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat <= 28 && distSq(r, g, b, refR, refG, refB) <= fringeTolSq) {
      const factor = d === 1 ? 0.35 : 0.72;
      data[idx + 3] = Math.round(data[idx + 3] * factor);
    }
  }

  const bbox = computeTightAlphaBBox(data, width, height, 2);
  return {
    ok: true,
    bbox,
    centerBgRatio,
    totalBgRatio,
    centroidX: computeCentroidX(data, width, bbox),
  };
}

function computeCentroidX(
  data: Uint8ClampedArray,
  width: number,
  bbox: { x: number; y: number; width: number; height: number },
): number {
  let sumX = 0;
  let weight = 0;
  const xEnd = bbox.x + bbox.width;
  const yEnd = bbox.y + bbox.height;
  for (let y = bbox.y; y < yEnd; y++) {
    for (let x = bbox.x; x < xEnd; x++) {
      const a = data[(y * width + x) * 4 + 3];
      if (a > 20) {
        sumX += (x - bbox.x + 0.5) * a;
        weight += a;
      }
    }
  }
  if (weight === 0 || bbox.width <= 0) return 0.5;
  return sumX / weight / bbox.width;
}

function computeTightAlphaBBox(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  pad = 2,
): { x: number; y: number; width: number; height: number } {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height };
  }

  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width - 1, maxX + pad);
  const y1 = Math.min(height - 1, maxY + pad);

  return {
    x: x0,
    y: y0,
    width: Math.max(1, x1 - x0 + 1),
    height: Math.max(1, y1 - y0 + 1),
  };
}

// LRU Cache keyed by `${garment.id}:${garment.updatedAt}:${garment.imageMode}`
const cutoutCache = new Map<string, CachedCutout>();
const inFlightCache = new Map<string, Promise<CachedCutout>>();

export function getCutoutCacheKey(item: GarmentItem): string {
  return `v3:${item.id}:${item.updatedAt}:${item.imageMode}`;
}

function cacheGet(key: string): CachedCutout | undefined {
  const entry = cutoutCache.get(key);
  if (!entry) return undefined;
  // Refresh recency
  cutoutCache.delete(key);
  cutoutCache.set(key, entry);
  return entry;
}

function cacheSet(key: string, value: CachedCutout): void {
  if (cutoutCache.has(key)) {
    const prev = cutoutCache.get(key);
    if (prev && prev.url !== value.url && typeof URL !== 'undefined') {
      URL.revokeObjectURL(prev.url);
    }
    cutoutCache.delete(key);
  }
  cutoutCache.set(key, value);

  while (cutoutCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cutoutCache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = cutoutCache.get(oldestKey);
    cutoutCache.delete(oldestKey);
    if (evicted && typeof URL !== 'undefined') {
      // Defer revocation so any still-mounted <img> finishes painting cleanly
      setTimeout(() => URL.revokeObjectURL(evicted.url), 60_000);
    }
  }
}

export async function getTransparentCutout(item: GarmentItem): Promise<CachedCutout> {
  const key = getCutoutCacheKey(item);
  const cached = cacheGet(key);
  if (cached) return cached;

  const existing = inFlightCache.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<CachedCutout> => {
    const activeBlob = item.aiFlatlayBlob ?? getActiveGarmentBlob(item);
    const img = await blobToImage(activeBlob);
    const scale = Math.min(1, CUTOUT_MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const fallback: CachedCutout = {
        url: URL.createObjectURL(activeBlob),
        blob: activeBlob,
        isTransparent: false,
        width: img.naturalWidth,
        height: img.naturalHeight,
        centroidX: 0.5,
      };
      cacheSet(key, fallback);
      return fallback;
    }

    ctx.drawImage(img, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);
    const result = stripStudioBackgroundToTransparent(imageData.data, w, h);

    if (!result.ok) {
      const fallback: CachedCutout = {
        url: URL.createObjectURL(activeBlob),
        blob: activeBlob,
        isTransparent: false,
        width: w,
        height: h,
        centroidX: 0.5,
      };
      cacheSet(key, fallback);
      return fallback;
    }

    ctx.putImageData(imageData, 0, 0);
    const { x, y, width, height } = result.bbox;
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = width;
    cropCanvas.height = height;
    const cropCtx = cropCanvas.getContext('2d');
    if (!cropCtx) {
      const fallback: CachedCutout = {
        url: URL.createObjectURL(activeBlob),
        blob: activeBlob,
        isTransparent: false,
        width: w,
        height: h,
        centroidX: 0.5,
      };
      cacheSet(key, fallback);
      return fallback;
    }

    cropCtx.drawImage(canvas, x, y, width, height, 0, 0, width, height);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      cropCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Transparent PNG encoding failed.'))),
        'image/png',
      );
    });

    const entry: CachedCutout = {
      url: URL.createObjectURL(pngBlob),
      blob: pngBlob,
      isTransparent: true,
      width,
      height,
      centroidX: result.centroidX,
    };
    cacheSet(key, entry);
    return entry;
  })().finally(() => {
    inFlightCache.delete(key);
  });

  inFlightCache.set(key, promise);
  return promise;
}

export async function getTransparentCutoutImage(
  item: GarmentItem,
): Promise<{ img: HTMLImageElement; isTransparent: boolean }> {
  const cutout = await getTransparentCutout(item);
  const img = await blobToImage(cutout.blob);
  return { img, isTransparent: cutout.isTransparent };
}

export function useTransparentCutout(item: GarmentItem | undefined): CachedCutout | null {
  const key = item ? getCutoutCacheKey(item) : '';
  const [state, setState] = useState<{ key: string; cutout: CachedCutout | null }>(() => ({
    key,
    cutout: key ? (cacheGet(key) ?? null) : null,
  }));

  useEffect(() => {
    if (!item || !key) {
      setState({ key: '', cutout: null });
      return;
    }
    const syncHit = cacheGet(key);
    if (syncHit) {
      setState({ key, cutout: syncHit });
      return;
    }

    let cancelled = false;
    void getTransparentCutout(item)
      .then((cutout) => {
        if (!cancelled) {
          setState({ key, cutout });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setState({ key, cutout: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [item, key]);

  if (!key) return null;
  if (state.key === key && state.cutout) return state.cutout;
  return cacheGet(key) ?? null;
}
