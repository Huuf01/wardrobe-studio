import type {
  ColorProfile,
  Formality,
  GarmentItem,
} from '../../types/wardrobe';
import { evaluatePaletteMatch } from '../color/cielab';
import type { WardrobeGapRecommendation } from './gapEngine';

export interface TraitWeight {
  score: number;
  count: number;
}

export interface PersonalStyleProfile {
  version: 1;
  totalDecisions: number;
  outfitDecisions: number;
  gapDecisions: number;
  weights: Record<string, TraitWeight>;
  likedOutfitSignatures: string[];
  likedGapIds: string[];
  updatedAt: number;
}

export type OutfitFeedbackKind = 'save' | 'like' | 'dislike';
export type GapFeedbackKind = 'wishlist' | 'like' | 'dislike';

const FORMALITY_RANK: Record<Formality, number> = {
  sport: 0,
  loungewear: 1,
  casual: 2,
  smart_casual: 3,
  business: 4,
  formal: 5,
};

const BOLD_PATTERNS = new Set([
  'plaid_check',
  'animal_print',
  'floral',
  'polka_dot',
  'geometric',
  'graphic',
]);
const SUBTLE_PATTERNS = new Set(['striped', 'houndstooth_herringbone', 'textured_ribbed']);

const TRAIT_LABELS: Record<string, string> = {
  // Outfit-level silhouette pairs
  'sil:fitted_wide': 'fitted tops + wide-leg bottoms',
  'sil:oversized_tapered': 'relaxed tops + tapered bottoms',
  'sil:oversized_wide': 'baggy-on-baggy silhouettes',
  'sil:fitted_slim': 'sleek fitted + slim silhouettes',
  'sil:regular_straight': 'straight classic proportions',
  // Outfit-level layering
  'layer:minimal_2pc': 'minimal 2-piece outfits',
  'layer:layered_3pc': '3-layer styling',
  // Outfit-level texture pairings
  'tex_pair:leather_knit': 'leather + knit contrast',
  'tex_pair:knit_denim': 'knit + denim contrast',
  'tex_pair:wool_cotton': 'wool + cotton layering',
  'tex_pair:same_texture': 'matching single-texture looks',
  // Outfit-level color strategy
  'color:tonal_neutral': 'tonal neutral outfits',
  'color:single_accent': 'neutral base + 1 accent color',
  'color:multi_color': 'multi-color combinations',
  // Shared single-garment traits
  'fit:fitted': 'fitted cuts',
  'fit:tailored': 'tailored cuts',
  'fit:regular': 'regular fits',
  'fit:relaxed': 'relaxed fits',
  'fit:oversized': 'oversized silhouettes',
  'tex:leather_suede': 'leather & suede',
  'tex:structured_wool': 'structured wool',
  'tex:chunky_knit': 'chunky knits',
  'tex:fine_knit': 'fine knits',
  'tex:denim': 'denim',
  'tex:linen': 'linen',
  'tex:silk_satin': 'silk & satin',
  'tex:cotton_jersey': 'cotton & jersey',
  'tex:fleece_sweat': 'fleece & sweats',
  'tex:synthetic_tech': 'technical fabrics',
  'form:sport': 'sportswear',
  'form:loungewear': 'loungewear',
  'form:casual': 'casual wear',
  'form:smart_casual': 'smart casual',
  'form:business': 'business attire',
  'form:formal': 'formal tailoring',
  'form:high_low': 'high-low mixes',
  'pat:solid': 'solid basics',
  'pat:subtle': 'subtle stripes & ribbed knits',
  'pat:bold': 'bold prints & patterns',
  'col:neutral': 'core neutrals',
  'col:accent': 'accent colors',
  'col:warm': 'warm undertones',
  'col:cool': 'cool undertones',
};

const OUTFIT_FEEDBACK_WEIGHT: Record<OutfitFeedbackKind, number> = {
  save: 2.0,
  like: 1.0,
  dislike: -1.0,
};

const GAP_FEEDBACK_WEIGHT: Record<GapFeedbackKind, number> = {
  wishlist: 1.5,
  like: 0.75,
  dislike: -0.75,
};

const DECAY_THRESHOLD = 30;
const DECAY_FACTOR = 0.985;

export function createEmptyPersonalStyle(): PersonalStyleProfile {
  return {
    version: 1,
    totalDecisions: 0,
    outfitDecisions: 0,
    gapDecisions: 0,
    weights: {},
    likedOutfitSignatures: [],
    likedGapIds: [],
    updatedAt: Date.now(),
  };
}

export function getTraitLabel(traitId: string): string {
  if (TRAIT_LABELS[traitId]) return TRAIT_LABELS[traitId];
  if (traitId.startsWith('sub:')) {
    return traitId.slice(4);
  }
  return traitId.replace(/^[a-z_]+:/, '').replace(/_/g, ' ');
}

function getDominantFormality(garments: GarmentItem[]): Formality {
  if (garments.length === 0) return 'casual';
  const sum = garments.reduce((acc, g) => acc + FORMALITY_RANK[g.formality], 0);
  const avg = sum / garments.length;
  if (avg >= 4.5) return 'formal';
  if (avg >= 3.5) return 'business';
  if (avg >= 2.5) return 'smart_casual';
  if (avg >= 1.5) return 'casual';
  if (avg >= 0.6) return 'loungewear';
  return 'sport';
}

/**
 * Extracts ~20 interpretable outfit-level AND single-garment traits from a complete
 * or partial outfit so the Bayesian learner can generalize from just 10–30 clicks.
 */
export function extractOutfitTraits(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
): string[] {
  if (garments.length === 0) return [];
  const traits = new Set<string>();

  const l1 = garments.filter((g) => g.category === 'tshirts_tops' || g.category === 'shirts');
  const l2 = garments.filter((g) => g.category === 'mid_layers');
  const l3 = garments.filter((g) => g.category === 'outerwear');
  const bottoms = garments.filter((g) => g.category === 'pants' || g.category === 'shorts_skirts');
  const upperMain = l2[0] ?? l1[0] ?? null;
  const bottom = bottoms[0] ?? null;

  // 1. Silhouette pairings (outfit-level only)
  if (upperMain && bottom) {
    const topFitted = upperMain.volumeFit === 'fitted' || upperMain.volumeFit === 'tailored' || upperMain.cutLength === 'cropped';
    const topLoose = upperMain.volumeFit === 'oversized' || upperMain.volumeFit === 'relaxed';
    const topBaggy = upperMain.volumeFit === 'oversized';
    const botWide = bottom.cutLength === 'wide_leg' || bottom.volumeFit === 'oversized';
    const botSlim =
      bottom.cutLength === 'slim' ||
      bottom.cutLength === 'tapered' ||
      bottom.volumeFit === 'fitted' ||
      bottom.volumeFit === 'tailored';

    if (topBaggy && botWide) {
      traits.add('sil:oversized_wide');
    } else if (topFitted && botWide) {
      traits.add('sil:fitted_wide');
    } else if (topLoose && botSlim) {
      traits.add('sil:oversized_tapered');
    } else if (topFitted && botSlim) {
      traits.add('sil:fitted_slim');
    } else if (bottom.cutLength === 'straight') {
      traits.add('sil:regular_straight');
    }
  }

  // 2. Layering density (outfit-level only)
  const layerCount = (l1.length > 0 ? 1 : 0) + (l2.length > 0 ? 1 : 0) + (l3.length > 0 ? 1 : 0);
  if (layerCount >= 3) {
    traits.add('layer:layered_3pc');
  } else if (layerCount <= 1 && garments.length <= 3) {
    traits.add('layer:minimal_2pc');
  }

  // 3. Texture pairings (outfit-level)
  const textures = new Set(garments.map((g) => g.texture));
  const hasKnit = textures.has('chunky_knit') || textures.has('fine_knit');
  if (textures.has('leather_suede') && hasKnit) traits.add('tex_pair:leather_knit');
  if (hasKnit && textures.has('denim')) traits.add('tex_pair:knit_denim');
  if (textures.has('structured_wool') && textures.has('cotton_jersey')) {
    traits.add('tex_pair:wool_cotton');
  }
  if (garments.length >= 2 && textures.size === 1) {
    traits.add('tex_pair:same_texture');
  }

  // 4. Shared single-garment traits
  for (const g of garments) {
    traits.add(`fit:${g.volumeFit}`);
    if (g.texture !== 'other') {
      traits.add(`tex:${g.texture}`);
    }
    if (BOLD_PATTERNS.has(g.pattern)) traits.add('pat:bold');
    else if (SUBTLE_PATTERNS.has(g.pattern)) traits.add('pat:subtle');
    else traits.add('pat:solid');

    const undertone = g.colors[0]?.undertone;
    if (undertone === 'warm') traits.add('col:warm');
    else if (undertone === 'cool') traits.add('col:cool');
  }

  // 5. Formality & high-low mix
  const domForm = getDominantFormality(garments);
  traits.add(`form:${domForm}`);
  const fRanks = garments.map((g) => FORMALITY_RANK[g.formality]);
  if (fRanks.length >= 2 && Math.max(...fRanks) - Math.min(...fRanks) >= 1) {
    traits.add('form:high_low');
  }

  // 6. Color strategy
  if (colorProfile) {
    let accents = 0;
    let neutrals = 0;
    for (const g of garments) {
      const m = evaluatePaletteMatch(g.colors, colorProfile);
      if (m.tier === 'great_match') accents += 1;
      else if (m.tier === 'neutral') neutrals += 1;
    }
    if (accents === 0 && neutrals > 0) {
      traits.add('color:tonal_neutral');
      traits.add('col:neutral');
    } else if (accents === 1) {
      traits.add('color:single_accent');
      traits.add('col:accent');
    } else if (accents >= 2) {
      traits.add('color:multi_color');
      traits.add('col:accent');
    }
  }

  return Array.from(traits);
}

/**
 * Extracts ONLY single-garment traits from a Gap Analysis card so Gap ratings
 * never distort outfit-level silhouette-pair (`sil:*`) or layering (`layer:*`) preferences.
 */
export function extractGapTraits(gap: WardrobeGapRecommendation): string[] {
  const traits = new Set<string>();
  traits.add(`fit:${gap.recommendedFit}`);
  if (gap.recommendedTexture !== 'other') {
    traits.add(`tex:${gap.recommendedTexture}`);
  }
  traits.add(`form:${gap.formality}`);
  traits.add(gap.suggestedColor.source === 'neutral' ? 'col:neutral' : 'col:accent');
  if (gap.subcategory.trim()) {
    traits.add(`sub:${gap.subcategory.trim().toLowerCase()}`);
  }
  return Array.from(traits);
}

function applyTraitDelta(
  profile: PersonalStyleProfile,
  traits: string[],
  delta: number,
): Record<string, TraitWeight> {
  const nextWeights: Record<string, TraitWeight> = {};
  const shouldDecay = profile.totalDecisions >= DECAY_THRESHOLD;

  for (const [k, v] of Object.entries(profile.weights)) {
    nextWeights[k] = {
      score: shouldDecay ? v.score * DECAY_FACTOR : v.score,
      count: v.count,
    };
  }

  for (const trait of traits) {
    const existing = nextWeights[trait] ?? { score: 0, count: 0 };
    nextWeights[trait] = {
      score: Math.max(-20, Math.min(20, existing.score + delta)),
      count: existing.count + 1,
    };
  }

  return nextWeights;
}

export function recordOutfitFeedback(
  profile: PersonalStyleProfile,
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  kind: OutfitFeedbackKind,
  signature?: string,
): PersonalStyleProfile {
  const delta = OUTFIT_FEEDBACK_WEIGHT[kind];
  const traits = extractOutfitTraits(garments, colorProfile);
  const weights = applyTraitDelta(profile, traits, delta);

  let likedOutfitSignatures = profile.likedOutfitSignatures;
  if (signature) {
    if (kind === 'like' || kind === 'save') {
      if (!likedOutfitSignatures.includes(signature)) {
        likedOutfitSignatures = [...likedOutfitSignatures, signature];
      }
    } else if (kind === 'dislike') {
      likedOutfitSignatures = likedOutfitSignatures.filter((s) => s !== signature);
    }
  }

  return {
    ...profile,
    totalDecisions: profile.totalDecisions + 1,
    outfitDecisions: profile.outfitDecisions + 1,
    weights,
    likedOutfitSignatures,
    updatedAt: Date.now(),
  };
}

export function recordGapFeedback(
  profile: PersonalStyleProfile,
  gap: WardrobeGapRecommendation,
  kind: GapFeedbackKind,
): PersonalStyleProfile {
  const delta = GAP_FEEDBACK_WEIGHT[kind];
  const traits = extractGapTraits(gap);
  const weights = applyTraitDelta(profile, traits, delta);

  let likedGapIds = profile.likedGapIds;
  if (kind === 'like' || kind === 'wishlist') {
    if (!likedGapIds.includes(gap.id)) {
      likedGapIds = [...likedGapIds, gap.id];
    }
  } else if (kind === 'dislike') {
    likedGapIds = likedGapIds.filter((id) => id !== gap.id);
  }

  return {
    ...profile,
    totalDecisions: profile.totalDecisions + 1,
    gapDecisions: profile.gapDecisions + 1,
    weights,
    likedGapIds,
    updatedAt: Date.now(),
  };
}

/** Bayesian shrinkage confidence curve: n / (n + 10) */
export function getPersonalStyleConfidence(profile: PersonalStyleProfile | null | undefined): number {
  if (!profile || profile.totalDecisions <= 0) return 0;
  return profile.totalDecisions / (profile.totalDecisions + 10);
}

export function getPersonalStyleMaturity(profile: PersonalStyleProfile | null | undefined): {
  label: string;
  stage: 'learning' | 'active' | 'refined';
} {
  const n = profile?.totalDecisions ?? 0;
  if (n < 10) {
    return { label: `Learning (${n}/10)`, stage: 'learning' };
  }
  if (n < 35) {
    return { label: `Active (${n} decisions)`, stage: 'active' };
  }
  return { label: `Refined (${n}+ decisions)`, stage: 'refined' };
}

function computeTraitAdjustment(
  traits: string[],
  profile: PersonalStyleProfile | null | undefined,
): number {
  if (!profile || profile.totalDecisions <= 0 || traits.length === 0) return 0;
  const confidence = getPersonalStyleConfidence(profile);

  let weightedSum = 0;
  let totalCount = 0;
  for (const trait of traits) {
    const w = profile.weights[trait];
    if (!w || w.count <= 0) continue;
    // Normalized per-trait polarity in [-1, 1] damped gently by trait evidence
    const avg = Math.max(-1, Math.min(1, w.score / (w.count + 1.5)));
    weightedSum += avg;
    totalCount += 1;
  }

  if (totalCount === 0) return 0;
  const meanPolarity = weightedSum / totalCount;
  return Math.max(-18, Math.min(18, Math.round(meanPolarity * confidence * 18 * 10) / 10));
}

export function scoreOutfitWithPersonalStyle(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  profile: PersonalStyleProfile | null | undefined,
): {
  adjustment: number;
  allowsBaggyOnBaggy: boolean;
} {
  if (!profile || profile.totalDecisions <= 0) {
    return { adjustment: 0, allowsBaggyOnBaggy: false };
  }

  const traits = extractOutfitTraits(garments, colorProfile);
  const adjustment = computeTraitAdjustment(traits, profile);

  const baggyW = profile.weights['sil:oversized_wide'];
  const allowsBaggyOnBaggy = Boolean(baggyW && baggyW.count >= 3 && baggyW.score > 1.5);

  return { adjustment, allowsBaggyOnBaggy };
}

export function scoreGapWithPersonalStyle(
  gap: WardrobeGapRecommendation,
  profile: PersonalStyleProfile | null | undefined,
): number {
  if (!profile || profile.totalDecisions <= 0) return 0;
  const traits = extractGapTraits(gap);
  return computeTraitAdjustment(traits, profile);
}

export function summarizePersonalStyle(profile: PersonalStyleProfile | null | undefined): {
  leansToward: string[];
  tendsToSkip: string[];
  promptLine: string;
} {
  if (!profile || profile.totalDecisions <= 0) {
    return { leansToward: [], tendsToSkip: [], promptLine: '' };
  }

  const scored = Object.entries(profile.weights)
    .filter(([, v]) => v.count >= 1 && Math.abs(v.score) >= 0.65)
    .map(([id, v]) => ({
      id,
      label: getTraitLabel(id),
      strength: v.score / Math.sqrt(v.count + 1),
    }));

  const leansToward = scored
    .filter((s) => s.strength > 0)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 4)
    .map((s) => s.label);

  const tendsToSkip = scored
    .filter((s) => s.strength < 0)
    .sort((a, b) => a.strength - b.strength)
    .slice(0, 3)
    .map((s) => s.label);

  const parts: string[] = [];
  if (leansToward.length > 0) parts.push(`Leans toward: ${leansToward.join(', ')}`);
  if (tendsToSkip.length > 0) parts.push(`Tends to skip: ${tendsToSkip.join(', ')}`);

  return {
    leansToward,
    tendsToSkip,
    promptLine: parts.join(' | '),
  };
}
