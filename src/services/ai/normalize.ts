import {
  CATEGORY_MAP,
  migrateLegacyCategory,
  type ClothingCategory,
  type FabricTexture,
  type SleeveLength,
  type ThermalWeight,
} from '../../types/wardrobe';
import type { GarmentAIAnalysis } from './prompts';

const VALID_TEXTURES: Set<FabricTexture> = new Set([
  'cotton_jersey',
  'denim',
  'chunky_knit',
  'fine_knit',
  'linen',
  'silk_satin',
  'structured_wool',
  'leather_suede',
  'fleece_sweat',
  'synthetic_tech',
  'smooth_leather',
  'suede_nubuck',
  'patent_leather',
  'canvas_textile',
  'satin_velvet',
  'mesh_knit',
  'rubber_synthetic',
  'cork_raffia',
  'other',
]);

function inferCategoryFromText(text: string): ClothingCategory | null {
  if (
    /\b(leather jacket|wool coat|overcoat|trench|parka|puffer|bomber|raincoat|windbreaker|denim jacket|outerwear|coat|jacket)\b/.test(
      text,
    ) &&
    !/\bsuit jacket\b/.test(text) &&
    !/\bshirt[- ]jacket\b/.test(text)
  ) {
    return 'outerwear';
  }
  if (
    /\b(overshirt|shacket|shirt[- ]jacket|chore shirt|sweater vest|blazer|suit jacket|waistcoat|vest|gilet|sweater|jumper|cardigan|pullover|turtleneck|hoodie|sweatshirt|knitwear)\b/.test(
      text,
    )
  ) {
    return 'mid_layers';
  }
  if (
    /\b(oxford|dress shirt|button[- ]down|button[- ]up|blouse|linen shirt|flannel|denim shirt|shirt)\b/.test(
      text,
    ) &&
    !/\b(t[- ]?shirt|tee|sweatshirt)\b/.test(text)
  ) {
    return 'shirts';
  }
  if (/\b(t[- ]?shirt|tee|tank top|camisole|polo|crop top|bodysuit|corset|bustier|long[- ]sleeve tee)\b/.test(text)) {
    return 'tshirts_tops';
  }
  return null;
}

function normalizeTexture(
  rawTexture: string | undefined,
  combinedText: string,
  category?: ClothingCategory,
): FabricTexture {
  const t = (rawTexture ?? '').toLowerCase().trim();

  if (category === 'shoes') {
    if (
      t === 'smooth_leather' ||
      t === 'suede_nubuck' ||
      t === 'patent_leather' ||
      t === 'canvas_textile' ||
      t === 'satin_velvet' ||
      t === 'mesh_knit' ||
      t === 'rubber_synthetic' ||
      t === 'cork_raffia'
    ) {
      return t;
    }
    if (t.includes('patent') || combinedText.includes('patent')) return 'patent_leather';
    if (t.includes('suede') || t.includes('nubuck') || /\b(suede|nubuck)\b/.test(combinedText)) return 'suede_nubuck';
    if (t.includes('canvas') || t.includes('textile') || combinedText.includes('canvas')) return 'canvas_textile';
    if (t.includes('satin') || t.includes('velvet')) return 'satin_velvet';
    if (t.includes('mesh') || t.includes('knit')) return 'mesh_knit';
    if (t.includes('cork') || t.includes('raffia')) return 'cork_raffia';
    if (t.includes('rubber') || t.includes('synth')) return 'rubber_synthetic';
    if (t.includes('leather') || /\b(leather|calfskin|hide)\b/.test(combinedText)) return 'smooth_leather';
    return 'smooth_leather';
  }

  // Cross-check garment title/subcategory for obvious leather/denim/wool mismatches
  if (/\b(leather|faux leather|suede|lambskin|cowhide|pu leather|pleather)\b/.test(combinedText)) {
    if (!t || t === 'cotton_jersey' || t === 'other' || t === 'synthetic_tech' || t.includes('leather') || t.includes('suede')) {
      return 'leather_suede';
    }
  }
  if (/\b(denim|selvedge|jeans?)\b/.test(combinedText) && (!t || t === 'cotton_jersey' || t === 'other')) {
    return 'denim';
  }
  if (/\b(wool|cashmere|tweed|melton)\b/.test(combinedText) && (!t || t === 'cotton_jersey' || t === 'other')) {
    return 'structured_wool';
  }

  if (VALID_TEXTURES.has(t as FabricTexture)) {
    return t as FabricTexture;
  }
  if (t.includes('leather') || t.includes('suede') || t.includes('hide')) return 'leather_suede';
  if (t.includes('denim') || t.includes('jean')) return 'denim';
  if (t.includes('chunky') || t.includes('heavy knit') || t.includes('cable')) return 'chunky_knit';
  if (t.includes('knit') || t.includes('merino') || t.includes('cashmere')) return 'fine_knit';
  if (t.includes('wool') || t.includes('tweed')) return 'structured_wool';
  if (t.includes('linen') || t.includes('flax')) return 'linen';
  if (t.includes('silk') || t.includes('satin') || t.includes('viscose')) return 'silk_satin';
  if (t.includes('fleece') || t.includes('sweat') || t.includes('terry')) return 'fleece_sweat';
  if (t.includes('nylon') || t.includes('poly') || t.includes('tech') || t.includes('shell')) return 'synthetic_tech';
  if (t.includes('cotton') || t.includes('jersey') || t.includes('poplin') || t.includes('oxford')) return 'cotton_jersey';

  return 'other';
}

/**
 * Post-processes AI garment classification output to enforce the 3-layer
 * top taxonomy and catch common misclassifications (e.g. leather jacket tagged
 * as t-shirt / cotton_jersey).
 */
export function normalizeGarmentAIAnalysis(
  raw: Partial<GarmentAIAnalysis>,
): Partial<GarmentAIAnalysis> {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const subcategory = typeof raw.subcategory === 'string' ? raw.subcategory.trim() : '';
  const combined = `${name} ${subcategory}`.toLowerCase();

  let category: ClothingCategory = migrateLegacyCategory(String(raw.category ?? ''), subcategory);

  // Override obvious category mistakes using name + subcategory cues
  const textCategory = inferCategoryFromText(combined);
  if (textCategory) {
    // Only override if AI returned a generic/wrong top layer (or legacy label)
    const isTopLayerMismatch =
      (category === 'tshirts_tops' || category === 'shirts' || category === 'mid_layers' || category === 'outerwear') &&
      category !== textCategory;
    if (isTopLayerMismatch) {
      category = textCategory;
    }
  }

  const texture = normalizeTexture(raw.texture, combined, category);

const VALID_SLEEVES = new Set<SleeveLength>(['sleeveless', 'short', 'long', 'na']);

  const validSubcategories = CATEGORY_MAP[category].subcategories;
  const matchedSub =
    validSubcategories.find((s) => s.toLowerCase() === subcategory.toLowerCase()) ??
    validSubcategories.find((s) => combined.includes(s.toLowerCase().split(' / ')[0])) ??
    (subcategory || validSubcategories[0]);

  const rawSleeve = typeof raw.sleeveLength === 'string' ? raw.sleeveLength.toLowerCase().trim() : '';
  const sleeveLength = VALID_SLEEVES.has(rawSleeve as SleeveLength)
    ? (rawSleeve as SleeveLength)
    : undefined;

  const rawWeight = Number(raw.thermalWeight);
  const thermalWeight =
    Number.isInteger(rawWeight) && rawWeight >= 1 && rawWeight <= 5
      ? (rawWeight as ThermalWeight)
      : undefined;

  return {
    ...raw,
    name: name || raw.name,
    category,
    subcategory: matchedSub,
    texture,
    ...(sleeveLength ? { sleeveLength } : { sleeveLength: undefined }),
    ...(thermalWeight ? { thermalWeight } : { thermalWeight: undefined }),
  };
}
