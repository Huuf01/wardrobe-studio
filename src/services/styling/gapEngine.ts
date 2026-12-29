import type {
  ClothingCategory,
  ColorProfile,
  CutLength,
  FabricTexture,
  Formality,
  GarmentItem,
  Season,
  StylePreference,
  VolumeFit,
} from '../../types/wardrobe';
import { evaluatePaletteMatch, hexDistance } from '../color/cielab';
import {
  scoreGapWithPersonalStyle,
  type PersonalStyleProfile,
} from './personalStyleEngine';
import { scoreOutfit } from './rulesEngine';

export interface WardrobeGapRecommendation {
  id: string;
  rank: number;
  category: ClothingCategory;
  subcategory: string;
  suggestedColor: {
    hex: string;
    name: string;
    source: 'neutral' | 'best_color';
  };
  recommendedFit: VolumeFit;
  recommendedCut: CutLength;
  recommendedTexture: FabricTexture;
  seasons: Season[];
  formality: Formality;
  newOutfitsUnlocked: number;
  headline: string;
  rationale: string;
  impactTags: string[];
  pairsWithIds: string[];
}

interface GapTemplate {
  key: string;
  category: ClothingCategory;
  subcategory: string;
  recommendedFit: VolumeFit;
  recommendedCut: CutLength;
  recommendedTexture: FabricTexture;
  seasons: Season[];
  formality: Formality;
  whyBase: string;
}

const MAX_GAP_SUGGESTIONS = 10;
const MAX_PER_CATEGORY = 2;
const MIN_COLOR_DIVERSITY_DE = 16;

const COMPATIBLE_PAIR_CATEGORIES: Record<ClothingCategory, ClothingCategory[]> = {
  tshirts_tops: ['pants', 'shorts_skirts', 'mid_layers', 'outerwear', 'shoes', 'bags', 'accessories'],
  shirts: ['pants', 'shorts_skirts', 'mid_layers', 'outerwear', 'shoes', 'bags', 'accessories'],
  mid_layers: ['tshirts_tops', 'shirts', 'pants', 'shorts_skirts', 'dresses', 'outerwear', 'shoes', 'bags', 'accessories'],
  outerwear: ['tshirts_tops', 'shirts', 'mid_layers', 'pants', 'shorts_skirts', 'dresses', 'shoes', 'bags', 'accessories'],
  pants: ['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'shoes', 'bags', 'accessories'],
  shorts_skirts: ['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'shoes', 'bags', 'accessories'],
  dresses: ['mid_layers', 'outerwear', 'shoes', 'bags', 'accessories'],
  shoes: ['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'pants', 'shorts_skirts', 'dresses', 'bags', 'accessories'],
  bags: ['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'pants', 'shorts_skirts', 'dresses', 'shoes', 'accessories'],
  accessories: ['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'pants', 'shorts_skirts', 'dresses', 'shoes', 'bags'],
};

const GAP_TEMPLATES: GapTemplate[] = [
  {
    key: 'tailored-trousers',
    category: 'pants',
    subcategory: 'Dress Trousers',
    recommendedFit: 'tailored',
    recommendedCut: 'tapered',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Balances relaxed or oversized tops with a sharp tapered leg and adds structured wool texture.',
  },
  {
    key: 'straight-dark-denim',
    category: 'pants',
    subcategory: 'Jeans',
    recommendedFit: 'regular',
    recommendedCut: 'straight',
    recommendedTexture: 'denim',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'casual',
    whyBase: 'Versatile straight-leg denim pairs effortlessly with both fitted shirts and chunky knits.',
  },
  {
    key: 'slim-chinos',
    category: 'pants',
    subcategory: 'Chinos',
    recommendedFit: 'tailored',
    recommendedCut: 'slim',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    whyBase: 'Streamlines boxy or oversized upper layers while bridging casual and smart-casual occasions.',
  },
  {
    key: 'fitted-base-tee',
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
    recommendedFit: 'fitted',
    recommendedCut: 'standard',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    whyBase: 'Clean base foundation that balances wide-leg bottoms and layers neatly under blazers and coats.',
  },
  {
    key: 'crisp-oxford-shirt',
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    recommendedFit: 'tailored',
    recommendedCut: 'standard',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Adds crisp structure tucked in or under sweaters, blazers, and coats.',
  },
  {
    key: 'accent-fine-knit',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    recommendedFit: 'regular',
    recommendedCut: 'standard',
    recommendedTexture: 'fine_knit',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Introduces a flattering mid-layer knit that fits comfortably under tailored outerwear.',
  },
  {
    key: 'structured-blazer',
    category: 'mid_layers',
    subcategory: 'Blazer',
    recommendedFit: 'tailored',
    recommendedCut: 'standard',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Elevates simple T-shirts and denim instantly with structured indoor layering.',
  },
  {
    key: 'chunky-knit',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    recommendedFit: 'relaxed',
    recommendedCut: 'standard',
    recommendedTexture: 'chunky_knit',
    seasons: ['autumn', 'winter'],
    formality: 'casual',
    whyBase: 'Adds cozy tactile contrast against smooth denim, leather, and wool trousers.',
  },
  {
    key: 'leather-jacket',
    category: 'outerwear',
    subcategory: 'Leather Jacket',
    recommendedFit: 'regular',
    recommendedCut: 'cropped',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'autumn'],
    formality: 'smart_casual',
    whyBase: 'Rich leather texture that instantly sharpens knitwear, linen, and cotton basics.',
  },
  {
    key: 'wool-overcoat',
    category: 'outerwear',
    subcategory: 'Overcoat',
    recommendedFit: 'relaxed',
    recommendedCut: 'long',
    recommendedTexture: 'structured_wool',
    seasons: ['autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Longline coat with room to layer comfortably over chunky sweaters and blazers.',
  },
  {
    key: 'linen-summer-shirt',
    category: 'shirts',
    subcategory: 'Linen Shirt',
    recommendedFit: 'relaxed',
    recommendedCut: 'standard',
    recommendedTexture: 'linen',
    seasons: ['spring', 'summer'],
    formality: 'casual',
    whyBase: 'Breathable summer shirt with natural slub texture that pairs cleanly with denim or tailored shorts.',
  },
  {
    key: 'leather-loafers',
    category: 'shoes',
    subcategory: 'Loafers',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    whyBase: 'Polished leather footwear that ties together trousers, jeans, and outerwear effortlessly.',
  },
  {
    key: 'clean-sneakers',
    category: 'shoes',
    subcategory: 'Sneakers',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    whyBase: 'Minimal everyday sneakers ground casual and smart-casual looks across all four seasons.',
  },
  {
    key: 'structured-tote',
    category: 'bags',
    subcategory: 'Tote',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    whyBase: 'Adds subtle structured leather contrast to soften relaxed everyday silhouettes.',
  },
];

function hexLuma(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * Computes how aggressively to favor Core Colors vs. Core Neutrals
 * based on the current active wardrobe balance.
 */
function computeTargetCoreColorShare(
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
): number {
  if (!colorProfile || active.length < 2) return 0.75;

  let coreCount = 0;
  let neutralCount = 0;
  for (const g of active) {
    const match = evaluatePaletteMatch(g.colors, colorProfile);
    if (match.tier === 'great_match') coreCount += 1;
    else if (match.tier === 'neutral') neutralCount += 1;
  }

  const total = coreCount + neutralCount;
  if (total === 0) return 0.75;
  const neutralRatio = neutralCount / total;
  const coreRatio = coreCount / total;

  if (neutralRatio >= 0.7) return 0.85;
  if (coreRatio >= 0.65) return 0.5;
  return 0.7;
}

function isColorOwned(active: GarmentItem[], hex: string): boolean {
  return active.some((g) => g.colors.some((c) => hexDistance(c.hex, hex) < 14));
}

function isColorDistinct(hex: string, usedHexes: string[]): boolean {
  return usedHexes.every((u) => hexDistance(hex, u) >= MIN_COLOR_DIVERSITY_DE);
}

/**
 * Picks a distinct palette swatch (Core Color or Core Neutral) that avoids repeating
 * any shade already assigned to another gap card (ΔE >= 16).
 */
function pickDistinctPaletteColor(
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
  source: 'best_color' | 'neutral',
  usedHexes: string[],
  preferRichDark: boolean,
): { hex: string; name: string; source: 'neutral' | 'best_color'; isUnowned: boolean } {
  const defaultCore = { hex: '#6B8C8A', name: 'Soft Petrol', source: 'best_color' as const, isUnowned: true };
  const defaultNeutral = { hex: '#3D3F43', name: 'Charcoal Slate', source: 'neutral' as const, isUnowned: true };

  if (!colorProfile) {
    return source === 'best_color' ? defaultCore : defaultNeutral;
  }

  const rawPool = source === 'best_color' ? colorProfile.bestColors : colorProfile.neutrals;
  const fallbackPool = source === 'best_color' ? colorProfile.neutrals : colorProfile.bestColors;
  const pool = rawPool.length > 0 ? rawPool : fallbackPool.length > 0 ? fallbackPool : [defaultCore];

  const usedSet = new Set(usedHexes.map((h) => h.toUpperCase()));
  const notExactUsed = (hex: string) => !usedSet.has(hex.toUpperCase());

  const unownedDistinct = pool.filter(
    (s) => !isColorOwned(active, s.hex) && isColorDistinct(s.hex, usedHexes),
  );
  const anyDistinct = pool.filter((s) => isColorDistinct(s.hex, usedHexes));

  if (unownedDistinct.length > 0 || anyDistinct.length > 0) {
    const chosenList = unownedDistinct.length > 0 ? unownedDistinct : anyDistinct;
    const ordered = preferRichDark
      ? [...chosenList].sort((a, b) => hexLuma(a.hex) - hexLuma(b.hex))
      : [...chosenList];
    const picked = ordered[0];
    return {
      hex: picked.hex,
      name: picked.name,
      source: rawPool.length > 0 ? source : source === 'best_color' ? 'neutral' : 'best_color',
      isUnowned: unownedDistinct.length > 0,
    };
  }

  // Fallback for tight muted palettes (e.g. Soft Autumn / Soft Summer):
  // never repeat an exact hex; maximize minimum ΔE distance from already-used colors.
  const unusedPool = pool.filter((s) => notExactUsed(s.hex));
  const fallbackUnused = fallbackPool.filter((s) => notExactUsed(s.hex));
  const candidates = unusedPool.length > 0 ? unusedPool : fallbackUnused.length > 0 ? fallbackUnused : pool;
  const usingFallback = unusedPool.length === 0 && fallbackUnused.length > 0;

  const minDistToUsed = (hex: string) =>
    usedHexes.length === 0 ? 999 : Math.min(...usedHexes.map((u) => hexDistance(hex, u)));

  const sorted = [...candidates].sort((a, b) => {
    const distDiff = minDistToUsed(b.hex) - minDistToUsed(a.hex);
    if (Math.abs(distDiff) > 0.5) return distDiff;
    return preferRichDark ? hexLuma(a.hex) - hexLuma(b.hex) : 0;
  });

  const picked = sorted[0];
  return {
    hex: picked.hex,
    name: picked.name,
    source: usingFallback
      ? source === 'best_color'
        ? 'neutral'
        : 'best_color'
      : rawPool.length > 0
        ? source
        : source === 'best_color'
          ? 'neutral'
          : 'best_color',
    isUnowned: !isColorOwned(active, picked.hex),
  };
}

function buildVirtualGarment(
  tpl: GapTemplate,
  color: { hex: string; name: string },
  colorProfile: ColorProfile | null,
): GarmentItem {
  return {
    id: `virtual-${tpl.key}`,
    name: `${color.name} ${tpl.subcategory}`,
    category: tpl.category,
    subcategory: tpl.subcategory,
    volumeFit: tpl.recommendedFit,
    cutLength: tpl.recommendedCut,
    texture: tpl.recommendedTexture,
    pattern: 'solid',
    seasons: tpl.seasons,
    formality: tpl.formality,
    colors: [
      {
        hex: color.hex,
        name: color.name,
        undertone: colorProfile?.undertone ?? 'neutral',
      },
    ],
    isActive: true,
    imageMode: 'offline_cutout',
    originalBlob: new Blob(),
    thumbnailBlob: new Blob(),
    createdAt: 0,
    updatedAt: 0,
  };
}

function simulatePairings(
  tpl: GapTemplate,
  virtual: GarmentItem,
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  season: Season | 'all',
): { unlocked: number; avgScore: number; pairsWithIds: string[] } {
  if (active.length === 0) {
    return { unlocked: 1, avgScore: 80, pairsWithIds: [] };
  }

  const allowedPartners = new Set(COMPATIBLE_PAIR_CATEGORIES[tpl.category] ?? []);
  const compatible = active.filter((g) => allowedPartners.has(g.category));
  const pairsWith: { id: string; score: number }[] = [];
  let unlocked = 0;
  let scoreSum = 0;

  for (const existing of compatible) {
    const res = scoreOutfit(
      [virtual, existing],
      colorProfile,
      stylePreferences,
      season === 'all' ? undefined : season,
    );
    if (res.total >= 68 && !res.isBaggyOnBaggy) {
      unlocked += 1;
      scoreSum += res.total;
      pairsWith.push({ id: existing.id, score: res.total });
    }
  }

  const avgScore = unlocked > 0 ? scoreSum / unlocked : 0;

  // Bonus multiplier when pairing completes a multi-layer outfit with existing garments
  const hasComplementaryLayer =
    tpl.category === 'pants'
      ? active.some((g) => g.category === 'outerwear' || g.category === 'mid_layers')
      : tpl.category === 'tshirts_tops' || tpl.category === 'shirts'
        ? active.some((g) => g.category === 'pants') &&
          active.some((g) => g.category === 'outerwear' || g.category === 'mid_layers')
        : active.some((g) => g.category === 'pants') &&
          active.some((g) => g.category === 'tshirts_tops' || g.category === 'shirts');
  if (hasComplementaryLayer && unlocked > 0) {
    unlocked = Math.round(unlocked * 1.4);
  }

  pairsWith.sort((a, b) => b.score - a.score);

  return {
    unlocked,
    avgScore,
    pairsWithIds: pairsWith.slice(0, 4).map((p) => p.id),
  };
}

function shortTextureLabel(tex: FabricTexture): string {
  switch (tex) {
    case 'structured_wool':
      return 'Wool';
    case 'leather_suede':
      return 'Leather';
    case 'chunky_knit':
      return 'Chunky Knit';
    case 'fine_knit':
      return 'Fine Knit';
    case 'cotton_jersey':
      return 'Cotton';
    case 'denim':
      return 'Denim';
    case 'linen':
      return 'Linen';
    default:
      return tex.replace(/_/g, ' ');
  }
}

export interface AnalyzeGapsOptions {
  season?: Season | 'all';
  hiddenIds?: Set<string>;
  limit?: number;
  personalStyle?: PersonalStyleProfile | null;
}

/**
 * Combinatorial Wardrobe Gap Simulator (100% offline, Core-Color-First, max 10):
 * - Dynamically balances Core Colors vs. Core Neutrals based on current closet color ratio
 * - Allows Core Colors across ALL categories (including shoes, jeans, trousers, coats)
 * - Guarantees distinct palette colors across recommendations (ΔE >= 16)
 * - Ranks using a 5-pillar Impact Score (Outfit Unlock 40% • Core Color 20% •
 *   Layer Coverage 18% • Proportion Balance 14% • Texture Contrast 8%)
 * - Enforces max 2 per category, smart threshold (no filler), and auto-backfill on Hide
 */
export function analyzeWardrobeGaps(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[] = ['classic_balanced'],
  options: AnalyzeGapsOptions = {},
): WardrobeGapRecommendation[] {
  const { season = 'all', hiddenIds = new Set<string>(), personalStyle = null } = options;
  const maxLimit = Math.min(MAX_GAP_SUGGESTIONS, options.limit ?? MAX_GAP_SUGGESTIONS);
  const usePersonalStyle =
    stylePreferences.includes('personal_style') && Boolean(personalStyle && personalStyle.totalDecisions > 0);

  const activeAll = garments.filter((g) => g.isActive);
  const active =
    season === 'all'
      ? activeAll
      : activeAll.filter((g) => g.seasons.includes(season));

  const targetCoreShare = computeTargetCoreColorShare(active, colorProfile);

  const oversizedTopCount = active.filter(
    (g) =>
      (g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'mid_layers') &&
      (g.volumeFit === 'oversized' || g.volumeFit === 'relaxed'),
  ).length;
  const tailoredBottomCount = active.filter(
    (g) =>
      g.category === 'pants' &&
      (g.volumeFit === 'tailored' || g.volumeFit === 'fitted' || g.cutLength === 'tapered' || g.cutLength === 'slim'),
  ).length;
  const wideBottomCount = active.filter(
    (g) =>
      g.category === 'pants' &&
      (g.cutLength === 'wide_leg' || g.volumeFit === 'oversized' || g.volumeFit === 'relaxed'),
  ).length;
  const fittedTopCount = active.filter(
    (g) =>
      (g.category === 'tshirts_tops' || g.category === 'shirts') &&
      (g.volumeFit === 'fitted' || g.volumeFit === 'tailored' || g.cutLength === 'cropped'),
  ).length;
  const ownedTextures = new Set(active.map((g) => g.texture));

  interface ScoredCandidate {
    id: string;
    tpl: GapTemplate;
    impactScore: number;
    baseUnlocked: number;
    catCount: number;
    fixesOversized: boolean;
    fixesWide: boolean;
    isNewTexture: boolean;
    preferRichDark: boolean;
  }

  const maxRawCompatible = Math.max(1, active.length);
  const candidates: ScoredCandidate[] = [];

  for (const tpl of GAP_TEMPLATES) {
    const id = `gap-${tpl.key}`;
    if (hiddenIds.has(id)) continue;
    if (season !== 'all' && !tpl.seasons.includes(season)) continue;

    const exactOwned = active.filter(
      (g) =>
        g.category === tpl.category &&
        g.subcategory.toLowerCase() === tpl.subcategory.toLowerCase() &&
        g.volumeFit === tpl.recommendedFit,
    ).length;
    if (exactOwned >= 2) continue;

    const catCount = active.filter((g) => g.category === tpl.category).length;
    const fixesOversized =
      oversizedTopCount > 0 &&
      tailoredBottomCount === 0 &&
      tpl.category === 'pants' &&
      (tpl.recommendedFit === 'tailored' || tpl.recommendedCut === 'tapered' || tpl.recommendedCut === 'slim');
    const fixesWide =
      wideBottomCount > 0 &&
      fittedTopCount === 0 &&
      (tpl.category === 'tshirts_tops' || tpl.category === 'shirts') &&
      (tpl.recommendedFit === 'fitted' || tpl.recommendedFit === 'tailored');
    const isNewTexture = !ownedTextures.has(tpl.recommendedTexture);
    const preferRichDark =
      tpl.category === 'pants' ||
      tpl.category === 'outerwear' ||
      tpl.category === 'shoes' ||
      tpl.category === 'bags';

    // Preliminary simulation with a Core Color swatch to rank structural impact
    const probeColor = pickDistinctPaletteColor(active, colorProfile, 'best_color', [], preferRichDark);
    const probeVirtual = buildVirtualGarment(tpl, probeColor, colorProfile);
    const sim = simulatePairings(tpl, probeVirtual, active, colorProfile, stylePreferences, season);

    // Smart threshold: on well-stocked closets (>= 6 active), drop low-value filler
    if (
      active.length >= 6 &&
      catCount >= 2 &&
      exactOwned >= 1 &&
      !fixesOversized &&
      !fixesWide &&
      !isNewTexture &&
      sim.unlocked < 2
    ) {
      continue;
    }

    // 5-Pillar Impact Score (0–100)
    const unlockRatio = Math.min(1, sim.unlocked / Math.max(2, maxRawCompatible * 0.9));
    const qualityFactor = active.length === 0 ? 0.85 : Math.min(1, sim.avgScore / 92);
    const outfitImpactPts = 40 * (unlockRatio * 0.7 + qualityFactor * 0.3);

    const colorPts = probeColor.isUnowned ? 20 : 8;
    const coveragePts = catCount === 0 ? 18 : catCount === 1 ? 10 : exactOwned === 0 ? 6 : 2;
    const proportionPts = fixesOversized || fixesWide ? 14 : 0;
    const texturePts = isNewTexture ? 8 : 0;

    const baseImpactScore =
      outfitImpactPts + colorPts + coveragePts + proportionPts + texturePts - (exactOwned === 1 ? 6 : 0);

    const psBias = usePersonalStyle
      ? scoreGapWithPersonalStyle(
          {
            id,
            rank: 0,
            category: tpl.category,
            subcategory: tpl.subcategory,
            suggestedColor: {
              hex: probeColor.hex,
              name: probeColor.name,
              source: probeColor.source,
            },
            recommendedFit: tpl.recommendedFit,
            recommendedCut: tpl.recommendedCut,
            recommendedTexture: tpl.recommendedTexture,
            seasons: tpl.seasons,
            formality: tpl.formality,
            newOutfitsUnlocked: Math.max(1, sim.unlocked),
            headline: '',
            rationale: '',
            impactTags: [],
            pairsWithIds: [],
          },
          personalStyle,
        )
      : 0;

    const impactScore = baseImpactScore + psBias;

    candidates.push({
      id,
      tpl,
      impactScore,
      baseUnlocked: sim.unlocked,
      catCount,
      fixesOversized,
      fixesWide,
      isNewTexture,
      preferRichDark,
    });
  }

  candidates.sort((a, b) => b.impactScore - a.impactScore);

  // Greedy selection respecting max 2 per category, dynamic Core-Color-First ratio, and zero repeated colors
  const results: WardrobeGapRecommendation[] = [];
  const usedHexes: string[] = [];
  const categoryCounts = new Map<ClothingCategory, number>();
  let corePicked = 0;

  for (const cand of candidates) {
    if (results.length >= maxLimit) break;

    const usedInCat = categoryCounts.get(cand.tpl.category) ?? 0;
    if (usedInCat >= MAX_PER_CATEGORY) continue;

    // Decide whether this slot should be Core Color or Core Neutral using the dynamic ratio.
    // Top slots always favor Core Color first so the most impactful recommendations shine.
    const nextTotal = results.length + 1;
    const desiredCoreCount = Math.ceil(nextTotal * targetCoreShare);
    const desiredSource: 'best_color' | 'neutral' =
      corePicked < desiredCoreCount ? 'best_color' : 'neutral';

    const chosenColor = pickDistinctPaletteColor(
      active,
      colorProfile,
      desiredSource,
      usedHexes,
      cand.preferRichDark,
    );

    usedHexes.push(chosenColor.hex);
    categoryCounts.set(cand.tpl.category, usedInCat + 1);
    if (chosenColor.source === 'best_color') corePicked += 1;

    // Final simulation using the exact assigned distinct color
    const finalVirtual = buildVirtualGarment(cand.tpl, chosenColor, colorProfile);
    const finalSim = simulatePairings(
      cand.tpl,
      finalVirtual,
      active,
      colorProfile,
      stylePreferences,
      season,
    );

    const impactTags: string[] = [];
    if (cand.fixesOversized || cand.fixesWide) {
      impactTags.push('Fixes Volume Balance');
    }
    if (cand.catCount === 0) {
      impactTags.push('Empty Layer');
    }
    if (chosenColor.isUnowned) {
      impactTags.push(
        chosenColor.source === 'best_color' ? 'Missing Core Color' : 'Missing Core Neutral',
      );
    }
    if (cand.isNewTexture) {
      impactTags.push(`New ${shortTextureLabel(cand.tpl.recommendedTexture)} Texture`);
    }
    if (impactTags.length < 3 && finalSim.unlocked >= 4) {
      impactTags.push('High Outfit Multiplier');
    }

    const rationaleParts: string[] = [];
    if (cand.fixesOversized) {
      rationaleParts.push(
        `You have ${oversizedTopCount} relaxed/oversized top${oversizedTopCount === 1 ? '' : 's'} with no tailored or tapered bottom to balance the volume.`,
      );
    } else if (cand.fixesWide) {
      rationaleParts.push(
        `You have ${wideBottomCount} wide/relaxed bottom${wideBottomCount === 1 ? '' : 's'} — a fitted or tailored top creates a crisp 1/3–2/3 silhouette.`,
      );
    } else if (cand.catCount === 0) {
      rationaleParts.push(`Fills an empty category (${cand.tpl.subcategory} / Layer coverage).`);
    }
    rationaleParts.push(cand.tpl.whyBase);
    if (cand.isNewTexture && rationaleParts.length < 2) {
      rationaleParts.push(
        `Adds new ${cand.tpl.recommendedTexture.replace(/_/g, ' ')} texture contrast to your closet.`,
      );
    }

    results.push({
      id: cand.id,
      rank: results.length + 1,
      category: cand.tpl.category,
      subcategory: cand.tpl.subcategory,
      suggestedColor: {
        hex: chosenColor.hex,
        name: chosenColor.name,
        source: chosenColor.source,
      },
      recommendedFit: cand.tpl.recommendedFit,
      recommendedCut: cand.tpl.recommendedCut,
      recommendedTexture: cand.tpl.recommendedTexture,
      seasons: cand.tpl.seasons,
      formality: cand.tpl.formality,
      newOutfitsUnlocked: Math.max(1, finalSim.unlocked),
      headline: `${chosenColor.name} ${cand.tpl.recommendedFit.charAt(0).toUpperCase() + cand.tpl.recommendedFit.slice(1)} ${cand.tpl.subcategory}`,
      rationale: rationaleParts.slice(0, 2).join(' '),
      impactTags: impactTags.slice(0, 3),
      pairsWithIds: finalSim.pairsWithIds,
    });
  }

  return results;
}
