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
import { evaluatePaletteMatch } from '../color/cielab';
import {
  cachedHexDistance,
  getSleeveLength,
  hexToLch,
  inferWardrobeExpression,
  isNeutralChroma,
  isOpenShoe,
} from './garmentSemantics';
import {
  scoreGapWithPersonalStyle,
  type PersonalStyleProfile,
} from './personalStyleEngine';
import { scoreOutfitNumeric } from './rulesEngine';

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
  visualTemplateKey?: string;
  orphansRescued?: number;
  unlockedOutfits?: string[][];
}

interface GapTemplate {
  key: string;
  visualTemplateKey: string;
  category: ClothingCategory;
  subcategory: string;
  recommendedFit: VolumeFit;
  recommendedCut: CutLength;
  recommendedTexture: FabricTexture;
  seasons: Season[];
  formality: Formality;
  expression: 'universal' | 'menswear' | 'womenswear';
  isDecorative?: boolean;
  whyBase: string;
}

const MAX_GAP_SUGGESTIONS = 10;
const MAX_PER_CATEGORY = 2;
const MIN_COLOR_DIVERSITY_DE = 16;
const COMPLETE_OUTFIT_SCORE_THRESHOLD = 72;

/**
 * 30 Zara-aligned taxonomy archetypes (preserving all 14 legacy keys for saved
 * wishlists & hidden IDs). Gated automatically by inferred wardrobe expression.
 */
const GAP_TEMPLATES: GapTemplate[] = [
  // --- Bottoms (Pants & Skirts) ---
  {
    key: 'tailored-trousers',
    visualTemplateKey: 'tailored-trousers',
    category: 'pants',
    subcategory: 'Tailored Trousers',
    recommendedFit: 'tailored',
    recommendedCut: 'tapered',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Balances relaxed tops with a sharp tapered leg and adds structured wool texture.',
  },
  {
    key: 'wide-wool-trousers',
    visualTemplateKey: 'tailored-trousers',
    category: 'pants',
    subcategory: 'Tailored Trousers',
    recommendedFit: 'relaxed',
    recommendedCut: 'wide_leg',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Pairs cleanly with fitted tees, tucked shirts, and knitwear for modern vertical proportion.',
  },
  {
    key: 'straight-dark-denim',
    visualTemplateKey: 'straight-dark-denim',
    category: 'pants',
    subcategory: 'Jeans',
    recommendedFit: 'regular',
    recommendedCut: 'straight',
    recommendedTexture: 'denim',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Versatile straight-leg denim anchors both fitted shirts and chunky knits.',
  },
  {
    key: 'slim-chinos',
    visualTemplateKey: 'slim-chinos',
    category: 'pants',
    subcategory: 'Chinos',
    recommendedFit: 'tailored',
    recommendedCut: 'slim',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Streamlines boxy upper layers while bridging casual and smart-casual occasions.',
  },
  {
    key: 'linen-pants',
    visualTemplateKey: 'tailored-trousers',
    category: 'pants',
    subcategory: 'Linen Pants',
    recommendedFit: 'relaxed',
    recommendedCut: 'wide_leg',
    recommendedTexture: 'linen',
    seasons: ['spring', 'summer'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Breathable warm-weather drape with airy linen texture that relaxes crisp tops.',
  },
  {
    key: 'corduroy-pants',
    visualTemplateKey: 'straight-dark-denim',
    category: 'pants',
    subcategory: 'Corduroys',
    recommendedFit: 'regular',
    recommendedCut: 'straight',
    recommendedTexture: 'other',
    seasons: ['autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Adds subtle ridged warmth that breaks up smooth shirts and wool outerwear.',
  },
  {
    key: 'pleated-midi-skirt',
    visualTemplateKey: 'svg-skirt',
    category: 'shorts_skirts',
    subcategory: 'Midi Skirt',
    recommendedFit: 'regular',
    recommendedCut: 'pleated',
    recommendedTexture: 'silk_satin',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'womenswear',
    whyBase: 'Fluid pleated movement adds sheen and contrast against knits, blazers, and tees.',
  },
  {
    key: 'a-line-skirt',
    visualTemplateKey: 'svg-skirt',
    category: 'shorts_skirts',
    subcategory: 'Midi Skirt',
    recommendedFit: 'tailored',
    recommendedCut: 'a_line',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'business',
    expression: 'womenswear',
    whyBase: 'Structured waist-defining skirt that elevates fitted tops and boots for work or evening.',
  },
  // --- Dresses ---
  {
    key: 'shirt-dress',
    visualTemplateKey: 'svg-dress',
    category: 'dresses',
    subcategory: 'Shirt Dress',
    recommendedFit: 'tailored',
    recommendedCut: 'midi',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'womenswear',
    whyBase: 'Standalone one-piece silhouette that layers effortlessly beneath coats, blazers, and cardigans.',
  },
  {
    key: 'slip-dress',
    visualTemplateKey: 'svg-dress',
    category: 'dresses',
    subcategory: 'Slip Dress',
    recommendedFit: 'fitted',
    recommendedCut: 'midi',
    recommendedTexture: 'silk_satin',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'formal',
    expression: 'womenswear',
    whyBase: 'Refined satin column that transitions from evening solo wear to layered daytime looks.',
  },
  // --- Layer 1: Tops & Shirts ---
  {
    key: 'fitted-base-tee',
    visualTemplateKey: 'fitted-base-tee',
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
    recommendedFit: 'fitted',
    recommendedCut: 'standard',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Clean foundation layer that balances wide-leg bottoms and layers neatly under jackets.',
  },
  {
    key: 'knit-polo',
    visualTemplateKey: 'fitted-base-tee',
    category: 'tshirts_tops',
    subcategory: 'Polo',
    recommendedFit: 'tailored',
    recommendedCut: 'standard',
    recommendedTexture: 'fine_knit',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Polished knit collar elevates chinos and denim without the stiffness of a dress shirt.',
  },
  {
    key: 'silk-camisole',
    visualTemplateKey: 'fitted-base-tee',
    category: 'tshirts_tops',
    subcategory: 'Camisole',
    recommendedFit: 'fitted',
    recommendedCut: 'standard',
    recommendedTexture: 'silk_satin',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'womenswear',
    whyBase: 'Soft lustrous base layer that balances structured blazers, cardigans, and tailored trousers.',
  },
  {
    key: 'crisp-oxford-shirt',
    visualTemplateKey: 'crisp-oxford-shirt',
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    recommendedFit: 'tailored',
    recommendedCut: 'standard',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Adds crisp structure tucked in or layered under sweaters, blazers, and coats.',
  },
  {
    key: 'linen-summer-shirt',
    visualTemplateKey: 'linen-summer-shirt',
    category: 'shirts',
    subcategory: 'Linen Shirt',
    recommendedFit: 'relaxed',
    recommendedCut: 'standard',
    recommendedTexture: 'linen',
    seasons: ['spring', 'summer'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Breathable shirt with natural slub texture that pairs cleanly with denim or tailored shorts.',
  },
  {
    key: 'silk-blouse',
    visualTemplateKey: 'crisp-oxford-shirt',
    category: 'shirts',
    subcategory: 'Blouse',
    recommendedFit: 'regular',
    recommendedCut: 'standard',
    recommendedTexture: 'silk_satin',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'business',
    expression: 'womenswear',
    whyBase: 'Fluid drape brings refined texture contrast under wool blazers and tailored skirts.',
  },
  // --- Layer 2: Mid Layers ---
  {
    key: 'accent-fine-knit',
    visualTemplateKey: 'accent-fine-knit',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    recommendedFit: 'regular',
    recommendedCut: 'standard',
    recommendedTexture: 'fine_knit',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Flattering fine-gauge mid-layer that fits cleanly under tailored coats and jackets.',
  },
  {
    key: 'fine-turtleneck',
    visualTemplateKey: 'accent-fine-knit',
    category: 'mid_layers',
    subcategory: 'Turtleneck',
    recommendedFit: 'fitted',
    recommendedCut: 'standard',
    recommendedTexture: 'fine_knit',
    seasons: ['autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Sleek vertical base-to-mid frame beneath blazers, overshirts, and wool overcoats.',
  },
  {
    key: 'cardigan',
    visualTemplateKey: 'accent-fine-knit',
    category: 'mid_layers',
    subcategory: 'Cardigan',
    recommendedFit: 'regular',
    recommendedCut: 'standard',
    recommendedTexture: 'fine_knit',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Easy open-front layering piece that adds softness over tees, shirts, and dresses.',
  },
  {
    key: 'structured-blazer',
    visualTemplateKey: 'structured-blazer',
    category: 'mid_layers',
    subcategory: 'Blazer',
    recommendedFit: 'tailored',
    recommendedCut: 'standard',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'business',
    expression: 'universal',
    whyBase: 'Instantly elevates simple T-shirts, denim, and dresses with tailored structure.',
  },
  {
    key: 'wool-overshirt',
    visualTemplateKey: 'crisp-oxford-shirt',
    category: 'mid_layers',
    subcategory: 'Overshirt',
    recommendedFit: 'regular',
    recommendedCut: 'standard',
    recommendedTexture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Bridges shirt and jacket seamlessly for smart-casual transitional layering.',
  },
  {
    key: 'chunky-knit',
    visualTemplateKey: 'chunky-knit',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    recommendedFit: 'relaxed',
    recommendedCut: 'standard',
    recommendedTexture: 'chunky_knit',
    seasons: ['autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Adds rich tactile contrast against smooth denim, leather, and wool trousers.',
  },
  // --- Layer 3: Outerwear ---
  {
    key: 'leather-jacket',
    visualTemplateKey: 'leather-jacket',
    category: 'outerwear',
    subcategory: 'Leather Jacket',
    recommendedFit: 'regular',
    recommendedCut: 'cropped',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'autumn'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Structured leather sharpens knitwear, linen, and cotton basics effortlessly.',
  },
  {
    key: 'trench-coat',
    visualTemplateKey: 'wool-overcoat',
    category: 'outerwear',
    subcategory: 'Trench Coat',
    recommendedFit: 'relaxed',
    recommendedCut: 'long',
    recommendedTexture: 'synthetic_tech',
    seasons: ['spring', 'autumn'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Weather-ready transitional coat with longline drape over tailoring or relaxed denim.',
  },
  {
    key: 'wool-overcoat',
    visualTemplateKey: 'wool-overcoat',
    category: 'outerwear',
    subcategory: 'Overcoat',
    recommendedFit: 'relaxed',
    recommendedCut: 'long',
    recommendedTexture: 'structured_wool',
    seasons: ['autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Roomy longline wool coat that layers smoothly over chunky sweaters and blazers.',
  },
  // --- Shoes ---
  {
    key: 'leather-loafers',
    visualTemplateKey: 'leather-loafers',
    category: 'shoes',
    subcategory: 'Loafers & Moccasins',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Polished leather footwear that ties together trousers, jeans, and outerwear.',
  },
  {
    key: 'clean-sneakers',
    visualTemplateKey: 'clean-sneakers',
    category: 'shoes',
    subcategory: 'Sneakers',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    expression: 'universal',
    whyBase: 'Minimal everyday sneakers ground casual and smart-casual looks all year.',
  },
  {
    key: 'chelsea-boots',
    visualTemplateKey: 'leather-loafers',
    category: 'shoes',
    subcategory: 'Ankle Boots',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'suede_nubuck',
    seasons: ['autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    whyBase: 'Cold-weather ankle boots anchor wool trousers, denim, and longline coats.',
  },
  {
    key: 'ballet-flats',
    visualTemplateKey: 'leather-loafers',
    category: 'shoes',
    subcategory: 'Flats & Ballerinas',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    expression: 'womenswear',
    whyBase: 'Sleek everyday flats pair naturally with wide-leg pants, midi skirts, and dresses.',
  },
  // --- Decorative (Bags & Accessories) ---
  {
    key: 'structured-tote',
    visualTemplateKey: 'structured-tote',
    category: 'bags',
    subcategory: 'Tote',
    recommendedFit: 'regular',
    recommendedCut: 'large',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    isDecorative: true,
    whyBase: 'Adds structured leather polish to soften relaxed everyday silhouettes.',
  },
  {
    key: 'leather-belt',
    visualTemplateKey: 'svg-belt',
    category: 'accessories',
    subcategory: 'Belt',
    recommendedFit: 'regular',
    recommendedCut: 'na',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    isDecorative: true,
    whyBase: 'Defines the waist on tucked shirts and unifies leather footwear tones.',
  },
  {
    key: 'wool-scarf',
    visualTemplateKey: 'svg-scarf',
    category: 'accessories',
    subcategory: 'Scarf',
    recommendedFit: 'regular',
    recommendedCut: 'large',
    recommendedTexture: 'fine_knit',
    seasons: ['autumn', 'winter'],
    formality: 'smart_casual',
    expression: 'universal',
    isDecorative: true,
    whyBase: 'Brings flattering color near the face and cozy texture to winter outerwear.',
  },
];

/** Deduplicates fit adjectives when subcategory already starts with them (e.g. "Tailored Trousers"). */
export function buildGapHeadline(colorName: string, fit: VolumeFit, subcategory: string): string {
  const capFit = fit.charAt(0).toUpperCase() + fit.slice(1);
  const subLower = subcategory.toLowerCase();
  if (subLower.startsWith(`${fit.toLowerCase()} `)) {
    return `${colorName} ${subcategory}`;
  }
  return `${colorName} ${capFit} ${subcategory}`;
}

/**
 * Smart category wearability prior:
 * Keeps vibrant Core Colors strong on tops/shirts/mid-layers/outerwear/dresses/skirts/scarves,
 * while guiding pants, shoes, outerwear, and belts away from hard-to-wear icy pastels
 * or bright-white leather belts.
 */
function categoryWearabilityBonus(tpl: GapTemplate, hex: string): number {
  const lch = hexToLch(hex);
  const isNeutral = isNeutralChroma(lch);
  const isBelt = tpl.category === 'accessories' && tpl.subcategory.toLowerCase() === 'belt';
  const isScarf = tpl.category === 'accessories' && tpl.subcategory.toLowerCase() === 'scarf';

  if (isBelt) {
    if (lch.L > 68) return -28; // Never suggest ivory/cream/pastel belts
    if (!isNeutral && lch.C > 28) return -18; // Prefer classic dark/earth leather tones
    return lch.L <= 48 ? 6 : 0;
  }
  if (tpl.category === 'pants') {
    const isSummerLinen = tpl.recommendedTexture === 'linen';
    if (!isSummerLinen && lch.L > 75 && lch.C > 12) return -20; // Avoid icy-pastel trousers
    if (isSummerLinen && lch.L > 75 && lch.C > 18) return -14; // Keep linen airy neutral/soft
    if (lch.L >= 18 && lch.L <= 58) return 5; // Mid-to-deep versatile anchors
    return 0;
  }
  if (tpl.category === 'shoes') {
    if (lch.L > 78 && lch.C > 12) return -22; // Avoid bright pastel shoes
    if (tpl.subcategory === 'Sneakers' && lch.L >= 82 && isNeutral) return 6; // Crisp white/cream sneaker
    if (lch.L <= 52) return 5;
    return 0;
  }
  if (tpl.category === 'outerwear') {
    if (lch.L > 78 && lch.C > 14) return -12; // Prefer wearable outerwear depth
    return lch.L <= 62 ? 4 : 0;
  }
  if (isScarf || tpl.category === 'tshirts_tops' || tpl.category === 'shirts' || tpl.category === 'mid_layers' || tpl.category === 'dresses' || tpl.category === 'shorts_skirts') {
    return 0; // Allow vibrant Core Colors freely near face & on silhouettes
  }
  return 0;
}

/**
 * Computes how aggressively to favor Core Colors vs. Core Neutrals
 * based on the current active wardrobe balance.
 */
function computeTargetCoreColorShare(
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
): number {
  if (!colorProfile || active.length < 2) return 0.7;

  let coreCount = 0;
  let neutralCount = 0;
  for (const g of active) {
    const match = evaluatePaletteMatch(g.colors, colorProfile, g.category);
    if (match.tier === 'great_match') coreCount += 1;
    else if (match.tier === 'neutral') neutralCount += 1;
  }

  const total = coreCount + neutralCount;
  if (total === 0) return 0.7;
  const neutralRatio = neutralCount / total;
  const coreRatio = coreCount / total;

  if (neutralRatio >= 0.7) return 0.75;
  if (coreRatio >= 0.65) return 0.5;
  return 0.65;
}

function isColorOwned(active: GarmentItem[], hex: string, category?: ClothingCategory): boolean {
  const pool = category ? active.filter((g) => g.category === category) : active;
  return pool.some((g) => g.colors.some((c) => cachedHexDistance(c.hex, hex) < 14));
}

function isColorDistinct(hex: string, usedHexes: string[]): boolean {
  return usedHexes.every((u) => cachedHexDistance(hex, u) >= MIN_COLOR_DIVERSITY_DE);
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
    imageMode: 'ai_flatlay',
    originalBlob: new Blob(),
    thumbnailBlob: new Blob(),
    createdAt: 0,
    updatedAt: 0,
  };
}

function getPartnerPool(cat: ClothingCategory, active: GarmentItem[]): GarmentItem[] {
  const compatible = active.filter((g) => {
    if (cat === 'pants' || cat === 'shorts_skirts') {
      return g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'mid_layers' || g.category === 'outerwear';
    }
    if (cat === 'tshirts_tops' || cat === 'shirts') {
      return g.category === 'pants' || g.category === 'shorts_skirts' || g.category === 'mid_layers' || g.category === 'outerwear';
    }
    if (cat === 'mid_layers' || cat === 'outerwear') {
      return g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'pants' || g.category === 'shorts_skirts' || g.category === 'dresses';
    }
    if (cat === 'dresses') {
      return g.category === 'mid_layers' || g.category === 'outerwear' || g.category === 'shoes';
    }
    return g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'pants' || g.category === 'shorts_skirts' || g.category === 'dresses';
  });
  return compatible.slice(0, 8);
}

/**
 * Picks the highest-harmony palette swatch against the user's ACTUAL closet items,
 * honoring category wearability priors and distinct-color spacing (ΔE >= 16).
 */
function pickColorGraphSwatch(
  tpl: GapTemplate,
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
  source: 'best_color' | 'neutral',
  usedHexes: string[],
  stylePreferences: StylePreference[],
  partners: GarmentItem[],
): { hex: string; name: string; source: 'neutral' | 'best_color'; isUnowned: boolean; harmonyScore: number } {
  const defaultCore = { hex: '#4B6B72', name: 'Deep Petrol', source: 'best_color' as const, isUnowned: true, harmonyScore: 80 };
  const defaultNeutral = { hex: '#3D3F43', name: 'Charcoal Slate', source: 'neutral' as const, isUnowned: true, harmonyScore: 80 };

  if (!colorProfile) {
    return source === 'best_color' ? defaultCore : defaultNeutral;
  }

  const rawPool = source === 'best_color' ? colorProfile.bestColors : colorProfile.neutrals;
  const fallbackPool = source === 'best_color' ? colorProfile.neutrals : colorProfile.bestColors;
  const pool = rawPool.length > 0 ? rawPool : fallbackPool.length > 0 ? fallbackPool : [defaultCore];

  const isBelt = tpl.category === 'accessories' && tpl.subcategory.toLowerCase() === 'belt';
  const distinctPool = pool.filter((s) => isColorDistinct(s.hex, usedHexes));
  const usedSet = new Set(usedHexes.map((h) => h.toUpperCase()));
  const searchPool =
    distinctPool.length > 0
      ? distinctPool
      : pool.filter((s) => !usedSet.has(s.hex.toUpperCase()));
  const fallbackUnused = fallbackPool.filter((s) => !usedSet.has(s.hex.toUpperCase()));
  // Belts strongly prefer neutrals when the bestColors pool lacks dark earthy tones
  const candidates =
    isBelt && colorProfile.neutrals.length > 0
      ? colorProfile.neutrals.filter((s) => !usedSet.has(s.hex.toUpperCase()))
      : searchPool.length > 0
        ? searchPool
        : fallbackUnused.length > 0
          ? fallbackUnused
          : pool;

  const usingBeltNeutral = isBelt && colorProfile.neutrals.length > 0;
  const usingFallback = !usingBeltNeutral && searchPool.length === 0 && fallbackUnused.length > 0;

  let best = candidates[0] ?? pool[0];
  let bestCombined = -Infinity;
  let bestHarmony = 75;

  const scoredPartners = partners.slice(0, 4);
  for (const sw of candidates) {
    const virt = buildVirtualGarment(tpl, sw, colorProfile);
    let hSum = 0;
    for (const p of scoredPartners) {
      hSum += scoreOutfitNumeric([virt, p], colorProfile, stylePreferences).total;
    }
    const avgHarmony = scoredPartners.length > 0 ? hSum / scoredPartners.length : 80;
    const wearBonus = categoryWearabilityBonus(tpl, sw.hex);
    const ownedPenalty = isColorOwned(active, sw.hex, tpl.category) ? -7 : 0;
    const distBonus =
      usedHexes.length > 0
        ? Math.min(4, Math.min(...usedHexes.map((h) => cachedHexDistance(sw.hex, h))) * 0.15)
        : 0;
    const combined = avgHarmony + wearBonus + ownedPenalty + distBonus;
    if (combined > bestCombined) {
      bestCombined = combined;
      bestHarmony = avgHarmony;
      best = sw;
    }
  }

  return {
    hex: best.hex,
    name: best.name,
    source: usingBeltNeutral
      ? 'neutral'
      : usingFallback
        ? source === 'best_color'
          ? 'neutral'
          : 'best_color'
        : rawPool.length > 0
          ? source
          : source === 'best_color'
            ? 'neutral'
            : 'best_color',
    isUnowned: !isColorOwned(active, best.hex),
    harmonyScore: bestHarmony,
  };
}

interface BaseClosetGraph {
  validCount: number;
  itemOutfitCount: Map<string, number>;
  orphanIds: Set<string>;
  bottlenecks: { id: string; category: ClothingCategory; share: number }[];
  topsToBottomsRatio: number;
  tops: GarmentItem[];
  mids: GarmentItem[];
  outers: GarmentItem[];
  dresses: GarmentItem[];
  bottoms: GarmentItem[];
  shoes: GarmentItem[];
}

function buildBaseClosetGraph(
  active: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  season: Season | 'all',
): BaseClosetGraph {
  const tops = active.filter((g) => g.category === 'tshirts_tops' || g.category === 'shirts');
  const mids = active.filter((g) => g.category === 'mid_layers');
  const outers = active.filter((g) => g.category === 'outerwear');
  const dresses = active.filter((g) => g.category === 'dresses');
  const bottoms = active.filter((g) => g.category === 'pants' || g.category === 'shorts_skirts');
  const shoes = active.filter((g) => g.category === 'shoes');

  const itemOutfitCount = new Map<string, number>();
  let validCount = 0;

  const testShoes = shoes.slice(0, 4);
  const topPool = tops.slice(0, 20);
  const botPool = bottoms.slice(0, 12);

  const checkCore = (core: GarmentItem[], seasonHint: Season) => {
    let bestScore = -1;
    let bestShoe: GarmentItem | null = null;
    if (testShoes.length > 0) {
      for (const s of testShoes) {
        if (!s.seasons.includes(seasonHint)) continue;
        if ((seasonHint === 'autumn' || seasonHint === 'winter') && isOpenShoe(s)) continue;
        const sc = scoreOutfitNumeric([...core, s], colorProfile, stylePreferences, seasonHint);
        if (sc.total > bestScore) {
          bestScore = sc.total;
          bestShoe = s;
        }
      }
    } else {
      bestScore = scoreOutfitNumeric(core, colorProfile, stylePreferences, seasonHint).total;
    }
    if (bestScore >= COMPLETE_OUTFIT_SCORE_THRESHOLD) {
      validCount += 1;
      for (const g of core) itemOutfitCount.set(g.id, (itemOutfitCount.get(g.id) ?? 0) + 1);
      if (bestShoe) itemOutfitCount.set(bestShoe.id, (itemOutfitCount.get(bestShoe.id) ?? 0) + 1);
    }
  };

  for (const t of topPool) {
    for (const b of botPool) {
      const shared =
        season === 'all'
          ? t.seasons.find((s) => b.seasons.includes(s))
          : t.seasons.includes(season) && b.seasons.includes(season)
            ? season
            : undefined;
      if (!shared) continue;
      checkCore([t, b], shared);
    }
  }
  for (const d of dresses.slice(0, 8)) {
    const sh = season === 'all' ? d.seasons[0] ?? 'spring' : season;
    checkCore([d], sh);
  }
  if (mids.length > 0 && topPool.length > 0 && botPool.length > 0) {
    for (const m of mids.slice(0, 6)) {
      const compatTop =
        topPool.find((t) => getSleeveLength(t) !== 'short' && t.seasons.some((s) => m.seasons.includes(s))) ??
        topPool[0];
      for (const b of botPool.slice(0, 6)) {
        const shared =
          season === 'all'
            ? m.seasons.find((s) => b.seasons.includes(s) && compatTop.seasons.includes(s))
            : m.seasons.includes(season) && b.seasons.includes(season) && compatTop.seasons.includes(season)
              ? season
              : undefined;
        if (!shared) continue;
        checkCore([compatTop, m, b], shared);
      }
    }
  }

  const orphanIds = new Set(
    active.filter((g) => g.category !== 'bags' && g.category !== 'accessories' && (itemOutfitCount.get(g.id) ?? 0) < 3).map((g) => g.id),
  );
  const denom = Math.max(1, validCount);
  const bottlenecks = active
    .filter((g) => g.category !== 'shoes' && (itemOutfitCount.get(g.id) ?? 0) / denom >= 0.4)
    .map((g) => ({
      id: g.id,
      category: g.category,
      share: Math.round(((itemOutfitCount.get(g.id) ?? 0) / denom) * 100),
    }));

  const topsCount = tops.length + mids.length;
  const topsToBottomsRatio = bottoms.length > 0 ? topsCount / bottoms.length : topsCount;

  return {
    validCount,
    itemOutfitCount,
    orphanIds,
    bottlenecks,
    topsToBottomsRatio,
    tops,
    mids,
    outers,
    dresses,
    bottoms,
    shoes,
  };
}

/**
 * Incremental O(partners) marginal graph evaluator:
 * Counts ONLY new complete outfits containing `virtual` without rebuilding `baseGraph`.
 */
function simulateIncrementalDelta(
  tpl: GapTemplate,
  virtual: GarmentItem,
  base: BaseClosetGraph,
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  season: Season | 'all',
): {
  netNewOutfits: number;
  orphansRescued: number;
  pairsWithIds: string[];
  unlockedOutfits: string[][];
} {
  const tops = base.tops.slice(0, 16);
  const mids = base.mids.slice(0, 6);
  const outers = base.outers.slice(0, 4);
  const bottoms = base.bottoms.slice(0, 10);
  const dresses = base.dresses.slice(0, 6);
  const shoes = base.shoes.slice(0, 3);

  const unlocked: { score: number; ids: string[] }[] = [];
  const rescuedSet = new Set<string>();
  const partnerScore = new Map<string, number>();

  const bestShoeFor = (core: GarmentItem[], sh: Season): GarmentItem | null => {
    let bestS: GarmentItem | null = null;
    let bestVal = -1;
    for (const shoe of shoes) {
      if (!shoe.seasons.includes(sh)) continue;
      if ((sh === 'autumn' || sh === 'winter') && isOpenShoe(shoe)) continue;
      const sc = scoreOutfitNumeric([...core, shoe], colorProfile, stylePreferences, sh);
      if (sc.total > bestVal) {
        bestVal = sc.total;
        bestS = shoe;
      }
    }
    return bestS;
  };

  const evaluateCombo = (existingItems: GarmentItem[], sh: Season) => {
    const shoe =
      virtual.category === 'shoes'
        ? null
        : existingItems.some((g) => g.category === 'shoes')
          ? null
          : bestShoeFor([virtual, ...existingItems], sh);
    const fullExisting = shoe ? [...existingItems, shoe] : existingItems;
    const sc = scoreOutfitNumeric([virtual, ...fullExisting], colorProfile, stylePreferences, sh);
    if (sc.total >= COMPLETE_OUTFIT_SCORE_THRESHOLD && !sc.isBaggyOnBaggy) {
      const ids = fullExisting.map((g) => g.id);
      unlocked.push({ score: sc.total, ids });
      for (const g of fullExisting) {
        if (base.orphanIds.has(g.id)) rescuedSet.add(g.id);
        partnerScore.set(g.id, Math.max(partnerScore.get(g.id) ?? 0, sc.total));
      }
    }
  };

  const pickSeason = (a: Season[], b?: Season[]): Season | undefined => {
    const shared = b
      ? a.filter((s) => b.includes(s) && virtual.seasons.includes(s))
      : a.filter((s) => virtual.seasons.includes(s));
    if (season !== 'all') return shared.includes(season) ? season : undefined;
    return shared[0];
  };

  if (tpl.category === 'pants' || tpl.category === 'shorts_skirts') {
    for (const t of tops) {
      const sh = pickSeason(t.seasons);
      if (sh) evaluateCombo([t], sh);
    }
    // Partial closet fallback (tops/mids only)
    if (tops.length === 0 && mids.length > 0) {
      for (const m of mids) {
        const sh = pickSeason(m.seasons);
        if (sh) evaluateCombo([m], sh);
      }
    }
  } else if (tpl.category === 'tshirts_tops' || tpl.category === 'shirts') {
    for (const b of bottoms) {
      const sh = pickSeason(b.seasons);
      if (sh) evaluateCombo([b], sh);
    }
    if (bottoms.length === 0 && (mids.length > 0 || outers.length > 0)) {
      for (const m of [...mids, ...outers].slice(0, 6)) {
        const sh = pickSeason(m.seasons);
        if (sh) evaluateCombo([m], sh);
      }
    }
  } else if (tpl.category === 'mid_layers' || tpl.category === 'outerwear') {
    const compatTops = tops.filter((t) => getSleeveLength(t) !== 'short').slice(0, 6);
    const chosenTops = compatTops.length > 0 ? compatTops : tops.slice(0, 4);
    for (const t of chosenTops) {
      for (const b of bottoms.slice(0, 4)) {
        const sh = pickSeason(t.seasons, b.seasons);
        if (sh) evaluateCombo([t, b], sh);
      }
    }
    for (const d of dresses.slice(0, 4)) {
      const sh = pickSeason(d.seasons);
      if (sh) evaluateCombo([d], sh);
    }
  } else if (tpl.category === 'dresses') {
    const sh = season === 'all' ? virtual.seasons[0] ?? 'spring' : season;
    if (outers.length > 0) {
      for (const o of outers.slice(0, 4)) {
        const s = pickSeason(o.seasons);
        if (s) evaluateCombo([o], s);
      }
    } else if (mids.length > 0) {
      for (const m of mids.slice(0, 4)) {
        const s = pickSeason(m.seasons);
        if (s) evaluateCombo([m], s);
      }
    } else if (shoes.length > 0) {
      for (const shoe of shoes) {
        const s = pickSeason(shoe.seasons);
        if (s) evaluateCombo([shoe], s);
      }
    } else {
      unlocked.push({ score: 80, ids: [] });
    }
    void sh;
  } else if (tpl.category === 'shoes') {
    for (const t of tops.slice(0, 5)) {
      for (const b of bottoms.slice(0, 3)) {
        const sh = pickSeason(t.seasons, b.seasons);
        if (sh) evaluateCombo([t, b], sh);
      }
    }
    for (const d of dresses.slice(0, 3)) {
      const sh = pickSeason(d.seasons);
      if (sh) evaluateCombo([d], sh);
    }
  } else {
    // Decorative items (bags, belts, scarves): find best partner items without inflating outfit count
    const candidates = [...tops.slice(0, 4), ...bottoms.slice(0, 3), ...outers.slice(0, 2), ...shoes.slice(0, 2)];
    for (const p of candidates) {
      const sc = scoreOutfitNumeric([virtual, p], colorProfile, stylePreferences, season === 'all' ? undefined : season);
      if (sc.total >= COMPLETE_OUTFIT_SCORE_THRESHOLD) {
        partnerScore.set(p.id, sc.total);
      }
    }
  }

  unlocked.sort((a, b) => b.score - a.score);
  const topUnlocked: string[][] = [];
  const seenLead = new Set<string>();
  for (const u of unlocked) {
    if (topUnlocked.length >= 3) break;
    if (u.ids.length === 0) continue;
    const key = u.ids[0];
    if (seenLead.has(key) && unlocked.length > 4) continue;
    seenLead.add(key);
    topUnlocked.push(u.ids);
  }

  const pairsWithIds = Array.from(partnerScore.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id]) => id);

  return {
    netNewOutfits: unlocked.length,
    orphansRescued: rescuedSet.size,
    pairsWithIds,
    unlockedOutfits: topUnlocked,
  };
}

function shortTextureLabel(tex: FabricTexture): string {
  switch (tex) {
    case 'structured_wool':
      return 'Wool';
    case 'leather_suede':
    case 'smooth_leather':
    case 'suede_nubuck':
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
 * Wardrobe-Graph Gap Simulator v2 (100% offline, incremental delta scoring, max 10):
 * - Auto-infers wardrobe expression (menswear / mixed / womenswear)
 * - Simulates true net-new complete outfits unlocked + Rule-of-Three orphan rescue
 * - Detects Tops:Bottoms bottlenecks (e.g. 22 shirts sharing 2 trousers)
 * - Uses Color-Graph swatch selection with smart category wearability priors
 * - Enforces max 2 per category, distinct palette colors (ΔE >= 16), & decorative cap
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
    stylePreferences.includes('personal_style') &&
    Boolean(personalStyle && personalStyle.totalDecisions > 0);

  const activeAll = garments.filter((g) => g.isActive);
  const active =
    season === 'all' ? activeAll : activeAll.filter((g) => g.seasons.includes(season));

  const expression = inferWardrobeExpression(activeAll);
  const baseGraph = buildBaseClosetGraph(active, colorProfile, stylePreferences, season);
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
  const hasPantsBottleneck =
    baseGraph.topsToBottomsRatio > 3.0 ||
    baseGraph.bottlenecks.some((b) => b.category === 'pants');

  interface ScoredCandidate {
    id: string;
    tpl: GapTemplate;
    partners: GarmentItem[];
    impactScore: number;
    catCount: number;
    fixesOversized: boolean;
    fixesWide: boolean;
    relievesBottleneck: boolean;
    isNewTexture: boolean;
  }

  const candidates: ScoredCandidate[] = [];

  for (const tpl of GAP_TEMPLATES) {
    const id = `gap-${tpl.key}`;
    if (hiddenIds.has(id)) continue;
    if (season !== 'all' && !tpl.seasons.includes(season)) continue;
    if (expression === 'menswear' && tpl.expression === 'womenswear') continue;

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
    const relievesBottleneck =
      hasPantsBottleneck && (tpl.category === 'pants' || tpl.category === 'shorts_skirts');
    const isNewTexture = !ownedTextures.has(tpl.recommendedTexture);

    const partners = getPartnerPool(tpl.category, active);
    const probeColor = pickColorGraphSwatch(
      tpl,
      active,
      colorProfile,
      'best_color',
      [],
      stylePreferences,
      partners,
    );
    const probeVirtual = buildVirtualGarment(tpl, probeColor, colorProfile);
    const delta = simulateIncrementalDelta(
      tpl,
      probeVirtual,
      baseGraph,
      colorProfile,
      stylePreferences,
      season,
    );

    // Smart threshold on larger closets: drop redundant filler
    if (
      active.length >= 6 &&
      catCount >= 2 &&
      exactOwned >= 1 &&
      !fixesOversized &&
      !fixesWide &&
      !relievesBottleneck &&
      !isNewTexture &&
      delta.netNewOutfits < 2
    ) {
      continue;
    }

    // Calibrated Complementarity Score
    const outfitPts = Math.min(44, delta.netNewOutfits * 2.2);
    const orphanPts = Math.min(20, delta.orphansRescued * 5);
    const bottleneckPts = relievesBottleneck ? 24 : 0;
    const proportionPts = fixesOversized || fixesWide ? 14 : 0;
    const coveragePts = tpl.isDecorative
      ? catCount === 0
        ? 4
        : 0
      : catCount === 0
        ? 16
        : catCount === 1
          ? 8
          : 0;
    const texturePts = isNewTexture && !tpl.isDecorative ? 6 : 0;
    const colorPts = probeColor.isUnowned ? 8 : 2;
    const ownedPenalty = exactOwned === 1 ? -10 : 0;
    const decorativePenalty = tpl.isDecorative ? -8 : 0;

    const baseImpactScore =
      outfitPts +
      orphanPts +
      bottleneckPts +
      proportionPts +
      coveragePts +
      texturePts +
      colorPts +
      ownedPenalty +
      decorativePenalty;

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
            newOutfitsUnlocked: Math.max(1, delta.netNewOutfits),
            headline: '',
            rationale: '',
            impactTags: [],
            pairsWithIds: [],
          },
          personalStyle,
        )
      : 0;

    candidates.push({
      id,
      tpl,
      partners,
      impactScore: baseImpactScore + psBias,
      catCount,
      fixesOversized,
      fixesWide,
      relievesBottleneck,
      isNewTexture,
    });
  }

  candidates.sort((a, b) => b.impactScore - a.impactScore);

  const results: WardrobeGapRecommendation[] = [];
  const usedHexes: string[] = [];
  const categoryCounts = new Map<ClothingCategory, number>();
  let corePicked = 0;

  for (const cand of candidates) {
    if (results.length >= maxLimit) break;

    const usedInCat = categoryCounts.get(cand.tpl.category) ?? 0;
    if (usedInCat >= MAX_PER_CATEGORY) continue;

    const nextTotal = results.length + 1;
    const desiredCoreCount = Math.ceil(nextTotal * targetCoreShare);
    const desiredSource: 'best_color' | 'neutral' =
      corePicked < desiredCoreCount ? 'best_color' : 'neutral';

    const chosenColor = pickColorGraphSwatch(
      cand.tpl,
      active,
      colorProfile,
      desiredSource,
      usedHexes,
      stylePreferences,
      cand.partners,
    );

    usedHexes.push(chosenColor.hex);
    categoryCounts.set(cand.tpl.category, usedInCat + 1);
    if (chosenColor.source === 'best_color') corePicked += 1;

    const finalVirtual = buildVirtualGarment(cand.tpl, chosenColor, colorProfile);
    const finalDelta = simulateIncrementalDelta(
      cand.tpl,
      finalVirtual,
      baseGraph,
      colorProfile,
      stylePreferences,
      season,
    );

    const impactTags: string[] = [];
    if (cand.relievesBottleneck) {
      impactTags.push('Breaks Bottleneck');
    } else if (cand.fixesOversized || cand.fixesWide) {
      impactTags.push('Fixes Volume Balance');
    }
    if (finalDelta.orphansRescued > 0) {
      impactTags.push(`Rescues ${finalDelta.orphansRescued} Piece${finalDelta.orphansRescued === 1 ? '' : 's'}`);
    }
    if (cand.catCount === 0 && !cand.tpl.isDecorative) {
      impactTags.push('Empty Layer');
    }
    if (chosenColor.isUnowned && impactTags.length < 3) {
      impactTags.push(
        chosenColor.source === 'best_color' ? 'Missing Core Color' : 'Missing Core Neutral',
      );
    }
    if (cand.isNewTexture && impactTags.length < 3) {
      impactTags.push(`New ${shortTextureLabel(cand.tpl.recommendedTexture)} Texture`);
    }

    const rationaleParts: string[] = [];
    if (cand.relievesBottleneck && baseGraph.topsToBottomsRatio > 3.0) {
      rationaleParts.push(
        `Your closet leans ${baseGraph.topsToBottomsRatio.toFixed(1)}:1 tops-to-bottoms — adding a versatile bottom immediately multiplies complete outfits.`,
      );
    } else if (cand.fixesOversized) {
      rationaleParts.push(
        `You have ${oversizedTopCount} relaxed/oversized top${oversizedTopCount === 1 ? '' : 's'} with no tailored or tapered bottom to balance the volume.`,
      );
    } else if (cand.fixesWide) {
      rationaleParts.push(
        `You have ${wideBottomCount} wide/relaxed bottom${wideBottomCount === 1 ? '' : 's'} — a fitted or tailored top creates a crisp 1/3–2/3 silhouette.`,
      );
    }
    if (finalDelta.orphansRescued > 0 && rationaleParts.length < 2) {
      rationaleParts.push(
        `Unlocks ${finalDelta.orphansRescued} under-paired piece${finalDelta.orphansRescued === 1 ? '' : 's'} already in your closet.`,
      );
    }
    rationaleParts.push(cand.tpl.whyBase);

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
      newOutfitsUnlocked: Math.max(1, finalDelta.netNewOutfits),
      headline: buildGapHeadline(chosenColor.name, cand.tpl.recommendedFit, cand.tpl.subcategory),
      rationale: rationaleParts.slice(0, 2).join(' '),
      impactTags: impactTags.slice(0, 3),
      pairsWithIds: finalDelta.pairsWithIds,
      visualTemplateKey: cand.tpl.visualTemplateKey,
      orphansRescued: finalDelta.orphansRescued,
      unlockedOutfits: finalDelta.unlockedOutfits,
    });
  }

  return results;
}
