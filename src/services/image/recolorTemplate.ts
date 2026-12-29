export interface RGBColor {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): RGBColor {
  const clean = hex.trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 160, g: 150, b: 140 };
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Pure, testable luminance-preserving recoloring for light-neutral garment studio photos
 * shot on a pure white (#FFFFFF) background.
 *
 * 1. Flood-fills from all 4 image corners to isolate TRUE background pixels so bright
 *    internal garment highlights are never erased.
 * 2. Replaces background pixels with `bgHex` (#F2ECE3 warm studio card).
 * 3. Tints foreground garment pixels to `targetHex` while preserving every fold,
 *    seam, texture, highlight, and shadow from the real photograph.
 */
export interface RecolorTemplateOptions {
  /** Also clear enclosed pure-white background pockets (e.g., tote bag handle cutouts). */
  clearInteriorWhitePockets?: boolean;
}

export function recolorGarmentImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  targetHex: string,
  bgHex = '#F2ECE3',
  options?: RecolorTemplateOptions,
): void {
  const target = parseHex(targetHex);
  const bg = parseHex(bgHex);
  const total = width * height;
  if (total === 0) return;

  // Sample 4 corner background references using small median patches so soft studio vignettes
  // (e.g. light-gray bottom-right falloff) are matched locally without loosening interior thresholds.
  const median = (vals: number[]): number => {
    vals.sort((a, b) => a - b);
    const mid = vals.length >> 1;
    return vals.length % 2 === 1 ? vals[mid] : Math.round((vals[mid - 1] + vals[mid]) / 2);
  };

  // Skip any narrow pure-white pillarbox margins along left/right edges so corner
  // patches sample the actual studio backdrop inside the photo frame (e.g. slim-chinos.png).
  const maxMargin = Math.floor(width * 0.16);
  const yTop = Math.min(height - 1, 4);
  const yBot = Math.max(0, height - 5);
  const isPureWhite = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return data[i] >= 253 && data[i + 1] >= 253 && data[i + 2] >= 253;
  };
  let leftX = 2;
  while (leftX < maxMargin && isPureWhite(leftX, yTop) && isPureWhite(leftX, yBot)) {
    leftX++;
  }
  let rightX = width - 3;
  while (
    rightX > width - 1 - maxMargin &&
    isPureWhite(rightX, yTop) &&
    isPureWhite(rightX, yBot)
  ) {
    rightX--;
  }

  const sampleCorner = (cx: number, cy: number): RGBColor => {
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    if (width >= 10 && height >= 10) {
      const patch = Math.min(5, Math.floor(Math.min(width, height) / 4));
      const xStart =
        cx === 0 ? Math.min(leftX, Math.max(0, width - patch)) : Math.max(0, rightX - patch + 1);
      const yStart = cy === 0 ? 2 : Math.max(0, height - 2 - patch);
      for (let dy = 0; dy < patch; dy++) {
        for (let dx = 0; dx < patch; dx++) {
          const i = ((yStart + dy) * width + (xStart + dx)) * 4;
          rs.push(data[i]);
          gs.push(data[i + 1]);
          bs.push(data[i + 2]);
        }
      }
    } else {
      const i = (cy * width + cx) * 4;
      rs.push(data[i]);
      gs.push(data[i + 1]);
      bs.push(data[i + 2]);
    }
    return { r: median(rs), g: median(gs), b: median(bs) };
  };

  const tl = sampleCorner(0, 0);
  const tr = sampleCorner(width - 1, 0);
  const bl = sampleCorner(0, height - 1);
  const br = sampleCorner(width - 1, height - 1);

  const hasPillarbox = leftX > 2 || rightX < width - 3;
  const innerSpanW = Math.max(1, rightX - leftX);

  const bgTolSq = 35 * 35;
  const invH = height > 1 ? 1 / (height - 1) : 0;

  const isNearLocalBg = (x: number, y: number): boolean => {
    const p = y * width + x;
    const idx = p * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const a = data[idx + 3];
    if (a < 40) return true;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat > 14) return false;

    // Treat outer pure-white pillarbox margin strips as background even when the
    // shadowed inner studio floor corners are darker than bgTol away from pure white.
    if (hasPillarbox && (x <= leftX + 2 || x >= rightX - 2) && r >= 251 && g >= 251 && b >= 251 && sat <= 5) {
      return true;
    }

    const u = Math.max(0, Math.min(1, (x - leftX) / innerSpanW));
    const v = y * invH;
    const omU = 1 - u;
    const omV = 1 - v;
    const expR = omU * omV * tl.r + u * omV * tr.r + omU * v * bl.r + u * v * br.r;
    const expG = omU * omV * tl.g + u * omV * tr.g + omU * v * bl.g + u * v * br.g;
    const expB = omU * omV * tl.b + u * omV * tr.b + omU * v * bl.b + u * v * br.b;

    const dr = r - expR;
    const dg = g - expG;
    const db = b - expB;
    return dr * dr + dg * dg + db * db <= bgTolSq;
  };

  // BFS flood-fill from edges using the bilinear 4-corner background plane
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const p = y * width + x;
    if (isBg[p]) return;
    if (isNearLocalBg(x, y)) {
      isBg[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    if (height > 1) tryPush(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    tryPush(0, y);
    if (width > 1) tryPush(width - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % width;
    const y = (p - x) / width;
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }

  // Optional pass for enclosed pure-white cutouts (e.g. tote bag handle openings)
  if (options?.clearInteriorWhitePockets) {
    for (let p = 0; p < total; p++) {
      if (isBg[p]) continue;
      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      if (r >= 246 && g >= 246 && b >= 246 && sat <= 6) {
        isBg[p] = 1;
      }
    }
  }

  // Apply background replacement + luminance-preserving tinting
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    if (isBg[p]) {
      data[i] = bg.r;
      data[i + 1] = bg.g;
      data[i + 2] = bg.b;
      data[i + 3] = 255;
      continue;
    }

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    // Preserve natural dark buttons / soles / hardware that are very dark relative to light fabric
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (lum < 0.16) {
      continue;
    }

    // Map light neutral garment (~0.78–0.85 mid-tone luminance) cleanly onto targetHex
    const shade = Math.min(1.16, Math.max(0.22, lum / 0.8));

    // Blend gently with subtle warm/cool neutrality so bright whites stay realistic
    const nr = target.r * shade;
    const ng = target.g * shade;
    const nb = target.b * shade;

    // Slight specular preservation on very bright fabric folds (sheen on leather/buttons)
    const sheen = lum > 0.9 ? (lum - 0.9) * 1.8 : 0;
    data[i] = clampByte(nr * (1 - sheen) + 245 * sheen);
    data[i + 1] = clampByte(ng * (1 - sheen) + 244 * sheen);
    data[i + 2] = clampByte(nb * (1 - sheen) + 240 * sheen);
    data[i + 3] = 255;
  }
}

const tintedCache = new Map<string, string>();
const MAX_TINTED_CACHE = 80;

function loadTemplateImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load template: ${src}`));
    img.src = src;
  });
}

/**
 * Loads a bundled neutral-light studio garment photo from ./gap-templates/<key>.png
 * and recolors it locally on Canvas to `targetHex` (cached in memory, $0, 0 tokens).
 */
export async function renderTintedTemplateDataUrl(
  templateKey: string,
  targetHex: string,
  bgHex = '#F2ECE3',
): Promise<string> {
  const cacheKey = `${templateKey}|${targetHex.toUpperCase()}|${bgHex}`;
  const cached = tintedCache.get(cacheKey);
  if (cached) return cached;

  const img = await loadTemplateImage(`./gap-templates/${templateKey}.png`);
  const size = Math.min(384, Math.max(img.naturalWidth, img.naturalHeight) || 384);
  const scale = size / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  recolorGarmentImageData(imageData.data, w, h, targetHex, bgHex, {
    clearInteriorWhitePockets: templateKey === 'structured-tote',
  });
  ctx.putImageData(imageData, 0, 0);

  const dataUrl = canvas.toDataURL('image/webp', 0.88);
  if (tintedCache.size >= MAX_TINTED_CACHE) {
    const oldest = tintedCache.keys().next().value;
    if (oldest !== undefined) tintedCache.delete(oldest);
  }
  tintedCache.set(cacheKey, dataUrl);
  return dataUrl;
}
