import type { ClothingCategory, ColorProfile, ColorUndertone, GarmentColor } from '../../types/wardrobe';

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface LAB {
  L: number;
  a: number;
  b: number;
}

export type PaletteMatchTier = 'great_match' | 'neutral' | 'outside_palette' | 'no_palette';

export interface PaletteMatchResult {
  tier: PaletteMatchTier;
  bestDistance: number;
  matchedSwatchName: string | null;
  matchedSwatchHex: string | null;
  label: string;
}

export function normalizeHex(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return `#${clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  return '#888888';
}

export function hexToRgb(hex: string): RGB {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RGB): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Convert sRGB (0–255) to CIE L*a*b* (D65 illuminant) */
export function rgbToLab({ r, g, b }: RGB): LAB {
  const toLinear = (c: number) => {
    const v = c / 255;
    return v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
  };

  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);

  // sRGB -> XYZ (D65)
  const x = (lr * 0.4124564 + lg * 0.3575761 + lb * 0.1804375) / 0.95047;
  const y = (lr * 0.2126729 + lg * 0.7151522 + lb * 0.0721750) / 1.0;
  const z = (lr * 0.0193339 + lg * 0.1191920 + lb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/** Perceptual CIEDE2000 color difference between two Lab colors */
export function deltaE2000(lab1: LAB, lab2: LAB): number {
  const kL = 1;
  const kC = 1;
  const kH = 1;
  const deg = (rad: number) => (rad * 180) / Math.PI;
  const rad = (d: number) => (d * Math.PI) / 180;

  const C1 = Math.sqrt(lab1.a * lab1.a + lab1.b * lab1.b);
  const C2 = Math.sqrt(lab2.a * lab2.a + lab2.b * lab2.b);
  const avgC = (C1 + C2) / 2;
  const pow7 = Math.pow(avgC, 7);
  const G = 0.5 * (1 - Math.sqrt(pow7 / (pow7 + Math.pow(25, 7))));

  const a1p = lab1.a * (1 + G);
  const a2p = lab2.a * (1 + G);
  const C1p = Math.sqrt(a1p * a1p + lab1.b * lab1.b);
  const C2p = Math.sqrt(a2p * a2p + lab2.b * lab2.b);

  const hp = (b: number, ap: number) => {
    if (b === 0 && ap === 0) return 0;
    const h = deg(Math.atan2(b, ap));
    return h >= 0 ? h : h + 360;
  };
  const h1p = hp(lab1.b, a1p);
  const h2p = hp(lab2.b, a2p);

  const dLp = lab2.L - lab1.L;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));

  const avgLp = (lab1.L + lab2.L) / 2;
  const avgCp = (C1p + C2p) / 2;

  let avghp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) avghp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) avghp = (h1p + h2p + 360) / 2;
    else avghp = (h1p + h2p - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos(rad(avghp - 30)) +
    0.24 * Math.cos(rad(2 * avghp)) +
    0.32 * Math.cos(rad(3 * avghp + 6)) -
    0.20 * Math.cos(rad(4 * avghp - 63));

  const dTheta = 30 * Math.exp(-Math.pow((avghp - 275) / 25, 2));
  const avgCp7 = Math.pow(avgCp, 7);
  const RC = 2 * Math.sqrt(avgCp7 / (avgCp7 + Math.pow(25, 7)));
  const SL = 1 + (0.015 * Math.pow(avgLp - 50, 2)) / Math.sqrt(20 + Math.pow(avgLp - 50, 2));
  const SC = 1 + 0.045 * avgCp;
  const SH = 1 + 0.015 * avgCp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;

  return Math.sqrt(
    Math.pow(dLp / (kL * SL), 2) +
      Math.pow(dCp / (kC * SC), 2) +
      Math.pow(dHp / (kH * SH), 2) +
      RT * (dCp / (kC * SC)) * (dHp / (kH * SH)),
  );
}

export function hexDistance(hexA: string, hexB: string): number {
  return deltaE2000(rgbToLab(hexToRgb(hexA)), rgbToLab(hexToRgb(hexB)));
}

export function inferUndertone(hex: string): ColorUndertone {
  const { a, b } = rgbToLab(hexToRgb(hex));
  const chroma = Math.sqrt(a * a + b * b);
  if (chroma < 6) return 'neutral';
  // Positive b = yellow/warm; strongly positive a+b = warm. Negative b (blue) = cool.
  const warmth = b * 0.8 + a * 0.35;
  if (warmth > 5.5) return 'warm';
  if (warmth < -5.5) return 'cool';
  return 'neutral';
}

const NAMED_COLORS: { name: string; hex: string }[] = [
  { name: 'Black', hex: '#181818' },
  { name: 'Charcoal', hex: '#3D3F43' },
  { name: 'Slate Gray', hex: '#6E747C' },
  { name: 'Heather Gray', hex: '#A5A8AD' },
  { name: 'White', hex: '#F7F7F5' },
  { name: 'Ivory Cream', hex: '#EDE5D5' },
  { name: 'Oatmeal', hex: '#DDD3BE' },
  { name: 'Sand Beige', hex: '#C6B39A' },
  { name: 'Warm Taupe', hex: '#8F7F6E' },
  { name: 'Camel', hex: '#B98C5A' },
  { name: 'Cognac', hex: '#8E522E' },
  { name: 'Espresso Brown', hex: '#432D22' },
  { name: 'Rust', hex: '#A84B2F' },
  { name: 'Terracotta', hex: '#C07253' },
  { name: 'Burgundy', hex: '#6D2430' },
  { name: 'Red', hex: '#B8292F' },
  { name: 'Coral', hex: '#E07A66' },
  { name: 'Blush Pink', hex: '#E2B4BE' },
  { name: 'Dusty Rose', hex: '#B37B88' },
  { name: 'Mustard', hex: '#C89B2B' },
  { name: 'Soft Yellow', hex: '#EDD17B' },
  { name: 'Olive Green', hex: '#626B44' },
  { name: 'Sage Green', hex: '#8B9A82' },
  { name: 'Forest Green', hex: '#2B4C3B' },
  { name: 'Emerald', hex: '#1F6F54' },
  { name: 'Teal', hex: '#2B6E73' },
  { name: 'Sky Blue', hex: '#8BB8D6' },
  { name: 'Denim Blue', hex: '#486787' },
  { name: 'Cobalt Blue', hex: '#244A9B' },
  { name: 'Navy', hex: '#1E2C45' },
  { name: 'Lavender', hex: '#B3A1C7' },
  { name: 'Plum', hex: '#5D3554' },
];

export function nearestColorName(hex: string): string {
  const targetLab = rgbToLab(hexToRgb(hex));
  let bestName = 'Neutral';
  let bestDist = Infinity;
  for (const entry of NAMED_COLORS) {
    const d = deltaE2000(targetLab, rgbToLab(hexToRgb(entry.hex)));
    if (d < bestDist) {
      bestDist = d;
      bestName = entry.name;
    }
  }
  return bestName;
}

/**
 * Evaluate how closely a garment's real-world dominant colors harmonize
 * with the user's saved 12-season color profile.
 */
const labCache = new Map<string, LAB>();
const MAX_LAB_CACHE = 512;

function hexToLabCached(hex: string): LAB {
  const key = hex.toUpperCase();
  const cached = labCache.get(key);
  if (cached) return cached;
  const lab = rgbToLab(hexToRgb(hex));
  if (labCache.size >= MAX_LAB_CACHE) {
    const oldest = labCache.keys().next().value;
    if (oldest !== undefined) labCache.delete(oldest);
  }
  labCache.set(key, lab);
  return lab;
}

interface PrecomputedProfileLabs {
  updatedAt: number;
  bestLen: number;
  neutralLen: number;
  avoidLen: number;
  best: { name: string; hex: string; lab: LAB }[];
  neutrals: { name: string; hex: string; lab: LAB }[];
  avoid: { name: string; hex: string; lab: LAB }[];
}

const profileLabCache = new WeakMap<ColorProfile, PrecomputedProfileLabs>();

function getProfileLabs(profile: ColorProfile): PrecomputedProfileLabs {
  const cached = profileLabCache.get(profile);
  if (
    cached &&
    cached.updatedAt === profile.updatedAt &&
    cached.bestLen === profile.bestColors.length &&
    cached.neutralLen === profile.neutrals.length &&
    cached.avoidLen === profile.avoidColors.length
  ) {
    return cached;
  }
  const built: PrecomputedProfileLabs = {
    updatedAt: profile.updatedAt,
    bestLen: profile.bestColors.length,
    neutralLen: profile.neutrals.length,
    avoidLen: profile.avoidColors.length,
    best: profile.bestColors.map((sw) => ({ name: sw.name, hex: sw.hex, lab: hexToLabCached(sw.hex) })),
    neutrals: profile.neutrals.map((sw) => ({ name: sw.name, hex: sw.hex, lab: hexToLabCached(sw.hex) })),
    avoid: profile.avoidColors.map((sw) => ({ name: sw.name, hex: sw.hex, lab: hexToLabCached(sw.hex) })),
  };
  profileLabCache.set(profile, built);
  return built;
}

function isClassicGroundingNeutral(hex: string): boolean {
  const { L, a, b } = hexToLabCached(hex);
  const C = Math.hypot(a, b);
  const H = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  // Black, charcoal, gray, white, cream, off-white
  if (C <= 14) return true;
  // Brown, cognac, tan, camel, beige, taupe
  if (H >= 20 && H <= 90 && C <= 34) return true;
  // Navy
  if (L <= 36 && b <= -4 && C <= 30) return true;
  return false;
}

export function evaluatePaletteMatch(
  garmentColors: GarmentColor[],
  profile: ColorProfile | null | undefined,
  category?: ClothingCategory,
): PaletteMatchResult {
  if (!profile || garmentColors.length === 0) {
    return {
      tier: 'no_palette',
      bestDistance: 999,
      matchedSwatchName: null,
      matchedSwatchHex: null,
      label: 'No Palette',
    };
  }

  // Shoes & bags sit away from the face: classic grounding neutrals never clash with a color season
  if (
    (category === 'shoes' || category === 'bags') &&
    isClassicGroundingNeutral(garmentColors[0].hex)
  ) {
    return {
      tier: 'neutral',
      bestDistance: 0,
      matchedSwatchName: 'Classic Neutral',
      matchedSwatchHex: garmentColors[0].hex,
      label: 'Core Neutral',
    };
  }

  let bestBest = { dist: Infinity, name: '', hex: '' };
  let bestNeutral = { dist: Infinity, name: '', hex: '' };
  let bestAvoid = { dist: Infinity, name: '', hex: '' };

  const labs = getProfileLabs(profile);

  for (const gc of garmentColors) {
    const gLab = hexToLabCached(gc.hex);
    for (const sw of labs.best) {
      const d = deltaE2000(gLab, sw.lab);
      if (d < bestBest.dist) bestBest = { dist: d, name: sw.name, hex: sw.hex };
    }
    for (const sw of labs.neutrals) {
      const d = deltaE2000(gLab, sw.lab);
      if (d < bestNeutral.dist) bestNeutral = { dist: d, name: sw.name, hex: sw.hex };
    }
    for (const sw of labs.avoid) {
      const d = deltaE2000(gLab, sw.lab);
      if (d < bestAvoid.dist) bestAvoid = { dist: d, name: sw.name, hex: sw.hex };
    }
  }

  const STRONG_THRESHOLD = 19;
  const NEUTRAL_THRESHOLD = 19;
  const AVOID_THRESHOLD = 11;

  if (bestBest.dist <= STRONG_THRESHOLD && bestBest.dist <= bestNeutral.dist + 2 && bestBest.dist < bestAvoid.dist) {
    return {
      tier: 'great_match',
      bestDistance: Math.round(bestBest.dist * 10) / 10,
      matchedSwatchName: bestBest.name,
      matchedSwatchHex: bestBest.hex,
      label: 'Great',
    };
  }

  if (bestNeutral.dist <= NEUTRAL_THRESHOLD && bestNeutral.dist < bestAvoid.dist) {
    return {
      tier: 'neutral',
      bestDistance: Math.round(bestNeutral.dist * 10) / 10,
      matchedSwatchName: bestNeutral.name,
      matchedSwatchHex: bestNeutral.hex,
      label: 'Core Neutral',
    };
  }

  if (bestAvoid.dist <= AVOID_THRESHOLD && bestAvoid.dist < Math.min(bestBest.dist, bestNeutral.dist)) {
    return {
      tier: 'outside_palette',
      bestDistance: Math.round(bestAvoid.dist * 10) / 10,
      matchedSwatchName: bestAvoid.name,
      matchedSwatchHex: bestAvoid.hex,
      label: 'Outside Palette',
    };
  }

  // Fallback to nearest best vs neutral if reasonably close under real-world lighting
  if (bestBest.dist <= 24 && bestBest.dist < bestAvoid.dist) {
    return {
      tier: 'neutral',
      bestDistance: Math.round(bestBest.dist * 10) / 10,
      matchedSwatchName: bestBest.name,
      matchedSwatchHex: bestBest.hex,
      label: 'Harmonious',
    };
  }
  if (bestNeutral.dist <= 24 && bestNeutral.dist < bestAvoid.dist) {
    return {
      tier: 'neutral',
      bestDistance: Math.round(bestNeutral.dist * 10) / 10,
      matchedSwatchName: bestNeutral.name,
      matchedSwatchHex: bestNeutral.hex,
      label: 'Core Neutral',
    };
  }

  const closestDist = Math.min(bestBest.dist, bestNeutral.dist);
  return {
    tier: 'outside_palette',
    bestDistance: Math.round(closestDist * 10) / 10,
    matchedSwatchName: null,
    matchedSwatchHex: null,
    label: 'Outside Palette',
  };
}
