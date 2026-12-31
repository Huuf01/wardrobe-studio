import type { GarmentItem, SleeveLength } from '../../types/wardrobe';
import { deltaE2000, hexToRgb, rgbToLab, type LAB } from '../color/cielab';

export interface LCH {
  L: number;
  C: number;
  h: number;
}

const MAX_LCH_CACHE = 512;
const lchCache = new Map<string, LCH>();
const labMemo = new Map<string, LAB>();
const distMemo = new Map<string, number>();
const MAX_DIST_CACHE = 2048;

function getLabCached(hex: string): LAB {
  const key = hex.trim().toUpperCase();
  const cached = labMemo.get(key);
  if (cached) return cached;
  const lab = rgbToLab(hexToRgb(key));
  if (labMemo.size >= MAX_LCH_CACHE) {
    const oldest = labMemo.keys().next().value;
    if (oldest !== undefined) labMemo.delete(oldest);
  }
  labMemo.set(key, lab);
  return lab;
}

/** Memoized CIEDE2000 hex distance for fast batch outfit & gap graph scoring. */
export function cachedHexDistance(hexA: string, hexB: string): number {
  const a = hexA.trim().toUpperCase();
  const b = hexB.trim().toUpperCase();
  if (a === b) return 0;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const cached = distMemo.get(key);
  if (cached !== undefined) return cached;
  const d = deltaE2000(getLabCached(a), getLabCached(b));
  if (distMemo.size >= MAX_DIST_CACHE) {
    const oldest = distMemo.keys().next().value;
    if (oldest !== undefined) distMemo.delete(oldest);
  }
  distMemo.set(key, d);
  return d;
}

/** Converts a hex color to CIE L*C*h° (memoized, LRU-capped at 512 entries). */
export function hexToLch(hex: string): LCH {
  const key = hex.trim().toUpperCase();
  const cached = lchCache.get(key);
  if (cached) return cached;
  const lab = getLabCached(key);
  const C = Math.hypot(lab.a, lab.b);
  const h = ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360;
  const res: LCH = { L: lab.L, C, h };
  if (lchCache.size >= MAX_LCH_CACHE) {
    const oldest = lchCache.keys().next().value;
    if (oldest !== undefined) lchCache.delete(oldest);
  }
  lchCache.set(key, res);
  return res;
}

/** Shortest angular distance between two hues in degrees [0, 180]. */
export function hueDiff(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2) % 360;
  return d > 180 ? 360 - d : d;
}

export function isNeutralChroma(lch: LCH): boolean {
  return lch.C < 14;
}

const VALID_SLEEVES = new Set<SleeveLength>(['sleeveless', 'short', 'long', 'na']);

/** Returns stored AI sleeveLength when available, else infers from text/category. */
export function getSleeveLength(g: GarmentItem): SleeveLength {
  if (g.sleeveLength && VALID_SLEEVES.has(g.sleeveLength)) {
    return g.sleeveLength;
  }
  if (!['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'dresses'].includes(g.category)) {
    return 'na';
  }
  const txt = `${g.name} ${g.subcategory}`.toLowerCase();
  if (/\b(tank|camisole|sleeveless|vest|gilet|waistcoat|corset|bustier|slip dress)\b/.test(txt)) {
    return 'sleeveless';
  }
  if (/\b(short[- ]sleeve|s\/s|polo|t-shirt|tee\b|crop top)\b/.test(txt) && !/\blong[- ]sleeve\b/.test(txt)) {
    return 'short';
  }
  return 'long';
}

/** Returns stored AI thermalWeight (1–5) when available, else infers from fabric/category. */
export function getThermalWeight(g: GarmentItem): number {
  if (typeof g.thermalWeight === 'number' && g.thermalWeight >= 1 && g.thermalWeight <= 5) {
    return g.thermalWeight;
  }
  const txt = `${g.name} ${g.subcategory}`.toLowerCase();
  if (g.category === 'outerwear') {
    if (/\b(overcoat|wool coat|parka|puffer)\b/.test(txt)) return 5;
    if (/\b(leather|trench|bomber|denim jacket|raincoat|windbreaker)\b/.test(txt)) return 4;
    return 4;
  }
  if (g.category === 'mid_layers') {
    if (/\b(chunky|cable|heavy)\b/.test(txt) || g.texture === 'chunky_knit') return 4;
    if (g.texture === 'fleece_sweat' || /\b(hoodie|sweatshirt)\b/.test(txt)) return 3.5;
    if (/\b(blazer|overshirt|suit jacket)\b/.test(txt)) return 3;
    return 2.5;
  }
  if (g.category === 'shirts' || g.category === 'tshirts_tops' || g.category === 'dresses') {
    if (g.texture === 'linen' || /\b(camisole|tank|linen)\b/.test(txt)) return 1;
    if (g.texture === 'silk_satin') return 1;
    if (g.texture === 'denim' || /\bflannel\b/.test(txt)) return 2.5;
    if (g.category === 'tshirts_tops') return 1.5;
    return 2;
  }
  if (g.category === 'pants') {
    if (g.texture === 'linen') return 1.2;
    if (g.texture === 'structured_wool' || g.texture === 'denim') return 3.2;
    return 2.2;
  }
  if (g.category === 'shorts_skirts') {
    if (/\bshorts\b/.test(txt)) return 1;
    if (g.texture === 'structured_wool') return 2.8;
    return 1.5;
  }
  return 2;
}

export function isOpenShoe(g: GarmentItem): boolean {
  return (
    g.category === 'shoes' &&
    /\b(sandals?|slides?|open[- ]toe|flip[- ]flops?|mules?)\b/i.test(`${g.name} ${g.subcategory}`)
  );
}

export function isLeatherItem(g: GarmentItem): boolean {
  if (g.category === 'shoes' && /\b(sneaker|running)\b/i.test(`${g.name} ${g.subcategory}`)) {
    return false;
  }
  return (
    g.texture === 'smooth_leather' ||
    g.texture === 'suede_nubuck' ||
    g.texture === 'patent_leather' ||
    g.texture === 'leather_suede'
  );
}

/**
 * Checks the "Sandwich Method": shoes echo an upper/outerwear garment's color
 * or lightness value, separated by a contrasting bottom in between.
 */
export function hasSandwichMatch(garments: GarmentItem[]): boolean {
  const uppers = garments.filter(
    (g) =>
      g.category === 'outerwear' ||
      g.category === 'mid_layers' ||
      g.category === 'shirts' ||
      g.category === 'tshirts_tops',
  );
  const bot = garments.find((g) => g.category === 'pants' || g.category === 'shorts_skirts');
  const shoe = garments.find((g) => g.category === 'shoes');
  if (!shoe || !bot || uppers.length === 0 || !shoe.colors[0] || !bot.colors[0]) return false;

  const sLch = hexToLch(shoe.colors[0].hex);
  const bLch = hexToLch(bot.colors[0].hex);

  return uppers.some((u) => {
    if (!u.colors[0]) return false;
    const uLch = hexToLch(u.colors[0].hex);
    const echo =
      cachedHexDistance(u.colors[0].hex, shoe.colors[0].hex) < 18 ||
      Math.abs(uLch.L - sLch.L) < 11;
    const midContrast = Math.abs(uLch.L - bLch.L) >= 14 && Math.abs(sLch.L - bLch.L) >= 12;
    return echo && midContrast;
  });
}

export type WardrobeExpression = 'menswear' | 'mixed' | 'womenswear';

/**
 * Silently infers wardrobe expression from owned garments so gap analysis
 * never suggests heels/skirts to a menswear-only closet (zero setup forms).
 */
export function inferWardrobeExpression(garments: GarmentItem[]): WardrobeExpression {
  if (garments.length === 0) return 'mixed';
  const femSignals = garments.filter((g) => {
    if (g.category === 'dresses') return true;
    if (g.category === 'shorts_skirts' && /skirt|skort/i.test(g.subcategory)) return true;
    if (
      /blouse|camisole|heels|pumps|flats|ballerinas|corset|bustier|bodysuit/i.test(
        `${g.name} ${g.subcategory}`,
      )
    ) {
      return true;
    }
    return false;
  }).length;

  if (femSignals === 0) return 'menswear';
  if (femSignals / Math.max(1, garments.length) >= 0.3) return 'womenswear';
  return 'mixed';
}
