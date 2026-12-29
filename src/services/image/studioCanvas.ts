import { db } from '../../db/database';
import type { GarmentColor } from '../../types/wardrobe';
import { inferUndertone, nearestColorName, rgbToHex } from '../color/cielab';

export const STUDIO_BG_HEX = '#F2ECE3';
export const ORIGINAL_MAX_DIM = 1600;
export const SEGMENTATION_PROXY_DIM = 640;
export const STUDIO_OUTPUT_SIZE = 1024;
export const THUMBNAIL_SIZE = 320;

let preloadStarted = false;
let preferredDevice: 'gpu' | 'cpu' = 'gpu';

export interface OfflineProcessingResult {
  originalBlob: Blob;
  cutoutBlob: Blob;
  thumbnailBlob: Blob;
  extractedColors: GarmentColor[];
  usedBackgroundRemoval: boolean;
}

/**
 * Sharpens and solidifies the alpha channel returned by segmentation.
 * Eliminates semi-transparent "ghosting" on glossy/dark fabrics (e.g. black leather)
 * while keeping crisp anti-aliased edges and clean background removal.
 */
export function hardenAlphaChannel(data: Uint8ClampedArray): void {
  const low = 24;
  const high = 55;
  const span = high - low;
  for (let i = 3; i < data.length; i += 4) {
    const a = data[i];
    if (a <= low) {
      data[i] = 0;
    } else if (a >= high) {
      data[i] = 255;
    } else {
      data[i] = Math.round(((a - low) / span) * 255);
    }
  }
}

/**
 * Preloads the lightweight quantized segmentation model once per session
 * so the first garment upload starts immediately.
 */
export function preloadBackgroundRemoval(): void {
  if (preloadStarted) return;
  preloadStarted = true;
  void (async () => {
    try {
      const bgRemoval = await import('@imgly/background-removal');
      try {
        await bgRemoval.preload({ model: 'isnet_quint8', device: 'gpu' });
        preferredDevice = 'gpu';
      } catch {
        preferredDevice = 'cpu';
        await bgRemoval.preload({ model: 'isnet_quint8', device: 'cpu' });
      }
    } catch {
      // Non-fatal: individual uploads will load or fall back gracefully
    }
  })();
}

/**
 * Pure pixel-level dominant color extractor that strictly ignores transparent pixels.
 * Easy to unit-test without a real canvas DOM.
 */
export function extractDominantColorsFromImageData(
  data: Uint8ClampedArray,
  maxColors = 3,
): GarmentColor[] {
  const bucketSize = 24;
  const buckets = new Map<
    string,
    { count: number; sumR: number; sumG: number; sumB: number }
  >();

  // Stride across pixels so large images remain instant
  const totalPixels = Math.floor(data.length / 4);
  const stride = Math.max(1, Math.floor(totalPixels / 16000));

  for (let i = 0; i < totalPixels; i += stride) {
    const idx = i * 4;
    const a = data[idx + 3];
    if (a < 180) continue; // Ignore transparent / anti-aliased fringe pixels

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const key = `${Math.floor(r / bucketSize)}-${Math.floor(g / bucketSize)}-${Math.floor(b / bucketSize)}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
    } else {
      buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
    }
  }

  if (buckets.size === 0) {
    return [{ hex: '#888888', name: 'Slate Gray', undertone: 'neutral' }];
  }

  const sorted = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
  const picked: { r: number; g: number; b: number; count: number }[] = [];
  const totalSampled = sorted.reduce((acc, s) => acc + s.count, 0);

  for (const b of sorted) {
    if (picked.length >= maxColors) break;
    // Skip tiny outlier speckles (< 4% of foreground) once we have at least 1 dominant color
    if (picked.length >= 1 && b.count / totalSampled < 0.04) continue;

    const r = b.sumR / b.count;
    const g = b.sumG / b.count;
    const bl = b.sumB / b.count;

    // Ensure distinct swatches (Euclidean RGB distance > 38)
    const tooClose = picked.some(
      (p) =>
        Math.hypot(p.r - r, p.g - g, p.b - bl) < 38,
    );
    if (!tooClose) {
      picked.push({ r, g, b: bl, count: b.count });
    }
  }

  return picked.map((p) => {
    const hex = rgbToHex(p);
    return {
      hex,
      name: nearestColorName(hex),
      undertone: inferUndertone(hex),
    };
  });
}

export async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function compressCanvasToWebP(
  canvas: HTMLCanvasElement,
  quality = 0.88,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) return resolve(blob);
        canvas.toBlob(
          (fallback) =>
            fallback ? resolve(fallback) : reject(new Error('Canvas encoding failed.')),
          'image/jpeg',
          quality,
        );
      },
      'image/webp',
      quality,
    );
  });
}

function drawImageScaled(
  img: HTMLImageElement,
  maxDim: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0, w, h);
  return canvas;
}

function findAlphaBoundingBox(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const { data } = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const alpha = data[(y * w + x) * 4 + 3];
      if (alpha > 40) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width: w, height: h };
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX + 1),
    height: Math.max(1, maxY - minY + 1),
  };
}

function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 242, g: 236, b: 227 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function medianChannel(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = values.length >> 1;
  return values.length % 2 === 1
    ? values[mid]
    : Math.round((values[mid - 1] + values[mid]) / 2);
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export interface UnifyBackgroundResult {
  ok: boolean;
  centerBgRatio: number;
  totalBgRatio: number;
}

/**
 * Pure, unit-testable studio background normalizer using 4-corner median sampling
 * + edge-connected BFS flood-fill with chromaticity/tint and local neighbor-step
 * guards (prevents bleeding into bright white shirts) plus a non-destructive
 * center-bleed safety check and 2-pass shadow-neutralizing boundary feathering.
 */
export function unifyStudioBackgroundImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  targetBgHex = STUDIO_BG_HEX,
): UnifyBackgroundResult {
  const total = width * height;
  if (total === 0) return { ok: true, centerBgRatio: 0, totalBgRatio: 0 };

  const target = parseHexColor(targetBgHex);
  const sampleR: number[] = [];
  const sampleG: number[] = [];
  const sampleB: number[] = [];

  const pushSample = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(width - 1, x));
    const cy = Math.max(0, Math.min(height - 1, y));
    const idx = (cy * width + cx) * 4;
    if (data[idx + 3] < 40) return;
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

  const refR = sampleR.length > 0 ? medianChannel(sampleR) : target.r;
  const refG = sampleG.length > 0 ? medianChannel(sampleG) : target.g;
  const refB = sampleB.length > 0 ? medianChannel(sampleB) : target.b;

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

  // Already unified to target background — avoid repeated degradation
  if (sampleR.length > 0 && distSq(refR, refG, refB, target.r, target.g, target.b) <= 3 * 3) {
    return { ok: true, centerBgRatio: 0, totalBgRatio: 0 };
  }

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

  if ((checkCenter && centerBgRatio > 0.15) || totalBgRatio > 0.85) {
    return { ok: false, centerBgRatio, totalBgRatio };
  }

  // 2-pass boundary distance marking before replacing background pixels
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

  const refLum = Math.max(1, 0.299 * refR + 0.587 * refG + 0.114 * refB);

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    if (isBg[p]) {
      data[idx] = target.r;
      data[idx + 1] = target.g;
      data[idx + 2] = target.b;
      data[idx + 3] = 255;
      continue;
    }

    const d = fringeDist[p];
    if (d === 0) continue;

    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat <= 28 && distSq(r, g, b, refR, refG, refB) <= fringeTolSq) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const lumRatio = Math.min(1.05, Math.max(0.55, lum / refLum));
      const blend = d === 1 ? 0.65 : 0.35;
      data[idx] = clampByte(r * (1 - blend) + target.r * lumRatio * blend);
      data[idx + 1] = clampByte(g * (1 - blend) + target.g * lumRatio * blend);
      data[idx + 2] = clampByte(b * (1 - blend) + target.b * lumRatio * blend);
      data[idx + 3] = 255;
    }
  }

  return { ok: true, centerBgRatio, totalBgRatio };
}

/**
 * Runs quantized WebGPU/CPU background removal on a 640px proxy, hardens the
 * alpha mask (preventing dark/glossy fabric ghosting), and composites it onto
 * `scaledCanvas` for a crisp foreground cutout.
 */
async function segmentForegroundWithML(
  rawImg: HTMLImageElement,
  scaledCanvas: HTMLCanvasElement,
): Promise<HTMLCanvasElement> {
  const proxyCanvas = drawImageScaled(rawImg, SEGMENTATION_PROXY_DIM);
  const proxyBlob = await compressCanvasToWebP(proxyCanvas, 0.85);

  const bgRemoval = await import('@imgly/background-removal');
  let fgProxyBlob: Blob;
  if (preferredDevice === 'gpu') {
    try {
      fgProxyBlob = await bgRemoval.removeBackground(proxyBlob, {
        model: 'isnet_quint8',
        device: 'gpu',
        output: { format: 'image/png', quality: 0.9 },
      });
    } catch {
      preferredDevice = 'cpu';
      fgProxyBlob = await bgRemoval.removeBackground(proxyBlob, {
        model: 'isnet_quint8',
        device: 'cpu',
        output: { format: 'image/png', quality: 0.9 },
      });
    }
  } else {
    fgProxyBlob = await bgRemoval.removeBackground(proxyBlob, {
      model: 'isnet_quint8',
      device: 'cpu',
      output: { format: 'image/png', quality: 0.9 },
    });
  }

  const maskImg = await blobToImage(fgProxyBlob);
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = scaledCanvas.width;
  maskCanvas.height = scaledCanvas.height;
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) throw new Error('Canvas 2D context unavailable.');
  maskCtx.drawImage(maskImg, 0, 0, maskCanvas.width, maskCanvas.height);

  // Harden alpha mask to eliminate ghosting on glossy/dark fabrics (e.g. black leather)
  const maskData = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
  hardenAlphaChannel(maskData.data);
  maskCtx.putImageData(maskData, 0, 0);

  // Composite hardened mask onto crisp high-resolution image
  const fgCanvas = document.createElement('canvas');
  fgCanvas.width = scaledCanvas.width;
  fgCanvas.height = scaledCanvas.height;
  const fgCtx = fgCanvas.getContext('2d');
  if (!fgCtx) throw new Error('Canvas 2D context unavailable.');
  fgCtx.drawImage(scaledCanvas, 0, 0);
  fgCtx.globalCompositeOperation = 'destination-in';
  fgCtx.drawImage(maskCanvas, 0, 0);
  fgCtx.globalCompositeOperation = 'source-over';
  return fgCanvas;
}

/**
 * Normalizes a flat-lay or cutout image blob so its studio background matches
 * the exact target hex (default #F2ECE3 warm soft sand) with 0 AI tokens.
 * Automatically falls back to local ML segmentation if flood-fill detects bleed
 * into a light/white garment, or returns the original blob untouched if ML fails.
 */
export async function unifyFlatLayBackground(
  blob: Blob,
  targetBgHex = STUDIO_BG_HEX,
): Promise<Blob> {
  const img = await blobToImage(blob);
  const canvas = drawImageScaled(img, STUDIO_OUTPUT_SIZE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const res = unifyStudioBackgroundImageData(
    imageData.data,
    canvas.width,
    canvas.height,
    targetBgHex,
  );
  if (res.ok) {
    ctx.putImageData(imageData, 0, 0);
    return compressCanvasToWebP(canvas, 0.9);
  }

  try {
    const fgCanvas = await segmentForegroundWithML(img, canvas);
    const studioCanvas = renderStudioCardFromForeground(fgCanvas, STUDIO_OUTPUT_SIZE);
    return compressCanvasToWebP(studioCanvas, 0.9);
  } catch (err) {
    console.warn('Flat-lay ML background fallback skipped; keeping original image:', err);
    return blob;
  }
}

/**
 * Re-normalizes all saved garments in IndexedDB to the uniform STUDIO_BG_HEX (#F2ECE3)
 * and regenerates their thumbnails locally.
 */
export async function normalizeAllSavedGarmentBackgrounds(
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const items = await db.garments.toArray();
  let updated = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const nextAiFlatlay = item.aiFlatlayBlob
      ? await unifyFlatLayBackground(item.aiFlatlayBlob, STUDIO_BG_HEX)
      : undefined;
    const nextCutout = item.cutoutBlob
      ? await unifyFlatLayBackground(item.cutoutBlob, STUDIO_BG_HEX)
      : undefined;

    const activeBlob =
      item.imageMode === 'ai_flatlay' && nextAiFlatlay
        ? nextAiFlatlay
        : nextCutout ?? item.originalBlob;
    const nextThumb = await makeThumbnailBlob(activeBlob, THUMBNAIL_SIZE);

    await db.garments.update(item.id, {
      ...(nextAiFlatlay ? { aiFlatlayBlob: nextAiFlatlay } : {}),
      ...(nextCutout ? { cutoutBlob: nextCutout } : {}),
      thumbnailBlob: nextThumb,
    });
    updated += 1;
    onProgress?.(i + 1, items.length);
  }

  return updated;
}

/**
 * Centers a foreground garment canvas onto a uniform #F2ECE3 studio card
 * with consistent padding and a subtle boutique contact shadow.
 */
export function renderStudioCardFromForeground(
  foregroundCanvas: HTMLCanvasElement,
  outputSize = STUDIO_OUTPUT_SIZE,
): HTMLCanvasElement {
  const fCtx = foregroundCanvas.getContext('2d');
  if (!fCtx) throw new Error('Canvas 2D context unavailable.');

  const bbox = findAlphaBoundingBox(
    fCtx,
    foregroundCanvas.width,
    foregroundCanvas.height,
  );

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = STUDIO_BG_HEX;
  ctx.fillRect(0, 0, outputSize, outputSize);

  const padding = outputSize * 0.1;
  const avail = outputSize - padding * 2;
  const scale = Math.min(avail / bbox.width, avail / bbox.height);
  const drawW = bbox.width * scale;
  const drawH = bbox.height * scale;
  const drawX = (outputSize - drawW) / 2;
  const drawY = (outputSize - drawH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(31, 29, 26, 0.16)';
  ctx.shadowBlur = outputSize * 0.035;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = outputSize * 0.016;
  ctx.drawImage(
    foregroundCanvas,
    bbox.x,
    bbox.y,
    bbox.width,
    bbox.height,
    drawX,
    drawY,
    drawW,
    drawH,
  );
  ctx.restore();

  return canvas;
}

/**
 * Downscales and compresses a manually uploaded flat-lay image (e.g. generated
 * in ChatGPT Plus or Gemini web) to <=1024px WebP for storage in aiFlatlayBlob.
 */
export async function normalizeUploadedFlatLay(file: Blob): Promise<Blob> {
  return unifyFlatLayBackground(file, STUDIO_BG_HEX);
}

export async function makeThumbnailBlob(
  sourceBlob: Blob,
  size = THUMBNAIL_SIZE,
): Promise<Blob> {
  const img = await blobToImage(sourceBlob);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.fillStyle = STUDIO_BG_HEX;
  ctx.fillRect(0, 0, size, size);

  const scale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  return compressCanvasToWebP(canvas, 0.82);
}

/**
 * Rotates an image blob 90 degrees clockwise and returns a compressed WebP blob.
 */
export async function rotateBlob90(blob: Blob, quality = 0.88): Promise<Blob> {
  const img = await blobToImage(blob);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return compressCanvasToWebP(canvas, quality);
}

/**
 * Instant zero-ML import path (<0.1s per photo): downscales original,
 * centers it on a #F2ECE3 studio card, and extracts center-crop dominant colors.
 */
export async function processGarmentInstantFrame(
  file: Blob,
  onProgress?: (label: string) => void,
): Promise<OfflineProcessingResult> {
  onProgress?.('Formatting studio card…');
  const rawImg = await blobToImage(file);
  const scaledOriginal = drawImageScaled(rawImg, ORIGINAL_MAX_DIM);
  const originalBlob = await compressCanvasToWebP(scaledOriginal, 0.88);

  const oCtx = scaledOriginal.getContext('2d');
  let extractedColors: GarmentColor[];
  if (oCtx) {
    const cx = Math.floor(scaledOriginal.width * 0.25);
    const cy = Math.floor(scaledOriginal.height * 0.25);
    const cw = Math.max(1, Math.floor(scaledOriginal.width * 0.5));
    const ch = Math.max(1, Math.floor(scaledOriginal.height * 0.5));
    extractedColors = extractDominantColorsFromImageData(
      oCtx.getImageData(cx, cy, cw, ch).data,
      3,
    );
  } else {
    extractedColors = [{ hex: '#888888', name: 'Slate Gray', undertone: 'neutral' }];
  }

  const studioCanvas = renderStudioCardFromForeground(scaledOriginal, STUDIO_OUTPUT_SIZE);
  const cutoutBlob = await compressCanvasToWebP(studioCanvas, 0.88);

  const thumbnailCanvas = document.createElement('canvas');
  thumbnailCanvas.width = THUMBNAIL_SIZE;
  thumbnailCanvas.height = THUMBNAIL_SIZE;
  const tCtx = thumbnailCanvas.getContext('2d');
  if (!tCtx) throw new Error('Canvas 2D context unavailable.');
  tCtx.drawImage(studioCanvas, 0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE);
  const thumbnailBlob = await compressCanvasToWebP(thumbnailCanvas, 0.82);

  return {
    originalBlob,
    cutoutBlob,
    thumbnailBlob,
    extractedColors,
    usedBackgroundRemoval: false,
  };
}

/**
 * Downscales and runs fast quantized WebGPU/CPU background removal on a 640px proxy,
 * hardens the alpha mask (fixing semi-transparent leather/dark-fabric ghosting),
 * and composites the mask onto the crisp original image for a #F2ECE3 studio card.
 * Falls back gracefully to a centered studio frame if removal fails.
 */
export async function processGarmentOffline(
  file: Blob,
  onProgress?: (label: string) => void,
): Promise<OfflineProcessingResult> {
  onProgress?.('Preparing photo…');
  const rawImg = await blobToImage(file);
  const scaledOriginal = drawImageScaled(rawImg, ORIGINAL_MAX_DIM);
  const originalBlob = await compressCanvasToWebP(scaledOriginal, 0.88);

  let usedBackgroundRemoval = false;
  let studioCanvas: HTMLCanvasElement;
  let extractedColors: GarmentColor[];

  try {
    onProgress?.('Removing background locally…');
    const fgCanvas = await segmentForegroundWithML(rawImg, scaledOriginal);
    const fgCtx = fgCanvas.getContext('2d');
    if (!fgCtx) throw new Error('Canvas 2D context unavailable.');
    const imageData = fgCtx.getImageData(0, 0, fgCanvas.width, fgCanvas.height);
    extractedColors = extractDominantColorsFromImageData(imageData.data, 3);
    studioCanvas = renderStudioCardFromForeground(fgCanvas, STUDIO_OUTPUT_SIZE);
    usedBackgroundRemoval = true;
  } catch (err) {
    console.warn('Offline background removal fallback triggered:', err);
    onProgress?.('Centering original photo…');
    const oCtx = scaledOriginal.getContext('2d');
    if (oCtx) {
      const cx = Math.floor(scaledOriginal.width * 0.25);
      const cy = Math.floor(scaledOriginal.height * 0.25);
      const cw = Math.max(1, Math.floor(scaledOriginal.width * 0.5));
      const ch = Math.max(1, Math.floor(scaledOriginal.height * 0.5));
      extractedColors = extractDominantColorsFromImageData(
        oCtx.getImageData(cx, cy, cw, ch).data,
        3,
      );
    } else {
      extractedColors = [{ hex: '#888888', name: 'Slate Gray', undertone: 'neutral' }];
    }
    studioCanvas = renderStudioCardFromForeground(scaledOriginal, STUDIO_OUTPUT_SIZE);
  }

  onProgress?.('Generating studio card & thumbnail…');
  const cutoutBlob = await compressCanvasToWebP(studioCanvas, 0.88);
  const thumbnailCanvas = document.createElement('canvas');
  thumbnailCanvas.width = THUMBNAIL_SIZE;
  thumbnailCanvas.height = THUMBNAIL_SIZE;
  const tCtx = thumbnailCanvas.getContext('2d');
  if (!tCtx) throw new Error('Canvas 2D context unavailable.');
  tCtx.drawImage(studioCanvas, 0, 0, THUMBNAIL_SIZE, THUMBNAIL_SIZE);
  const thumbnailBlob = await compressCanvasToWebP(thumbnailCanvas, 0.82);

  return {
    originalBlob,
    cutoutBlob,
    thumbnailBlob,
    extractedColors,
    usedBackgroundRemoval,
  };
}
