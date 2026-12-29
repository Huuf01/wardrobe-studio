import {
  CATEGORY_MAP,
  type ColorProfile,
  type FabricTexture,
  type Formality,
  type GarmentItem,
  type Season,
  type StylePreference,
  type VolumeFit,
} from '../../types/wardrobe';
import { evaluatePaletteMatch, hexDistance, hexToRgb, rgbToLab } from '../color/cielab';
import {
  scoreOutfitWithPersonalStyle,
  type PersonalStyleProfile,
} from './personalStyleEngine';

export interface OutfitScoreBreakdown {
  total: number;
  proportions: number;
  texture: number;
  palette: number;
  cohesion: number;
  reasons: string[];
  warnings: string[];
  stylingCues: string[];
  isBaggyOnBaggy: boolean;
  exceedsColorLimit: boolean;
  mainColorCount: number;
  missingSlots: string[];
}

export interface SuggestedOutfit {
  signature: string;
  garments: GarmentItem[];
  score: OutfitScoreBreakdown;
  season: Season;
  occasion: Formality;
  title: string;
  isFreshIdea?: boolean;
}

const VOLUME_RANK: Record<VolumeFit, number> = {
  fitted: 0,
  tailored: 1,
  regular: 2,
  relaxed: 3,
  oversized: 4,
};

const FORMALITY_RANK: Record<Formality, number> = {
  loungewear: 0,
  casual: 1,
  smart_casual: 2,
  formal: 3,
};

const FABRIC_WEIGHT: Record<FabricTexture, number> = {
  linen: 1,
  silk_satin: 1,
  cotton_jersey: 2,
  fine_knit: 2,
  synthetic_tech: 2,
  other: 2,
  denim: 3,
  fleece_sweat: 3,
  chunky_knit: 4,
  structured_wool: 4,
  leather_suede: 4,
};

function isNeutralHex(hex: string): boolean {
  const lab = rgbToLab(hexToRgb(hex));
  return Math.hypot(lab.a, lab.b) < 17;
}

function countDistinctAccentColors(garments: GarmentItem[]): number {
  const clusters: string[] = [];
  for (const g of garments) {
    const hex = g.colors[0]?.hex;
    if (!hex || isNeutralHex(hex)) continue;
    if (!clusters.some((rep) => hexDistance(rep, hex) <= 12)) {
      clusters.push(hex);
    }
  }
  return clusters.length;
}

const LOUD_PATTERNS = new Set(['plaid_check', 'floral', 'graphic']);

const CONTRAST_PAIRS: [FabricTexture, FabricTexture][] = [
  ['chunky_knit', 'denim'],
  ['chunky_knit', 'leather_suede'],
  ['chunky_knit', 'structured_wool'],
  ['chunky_knit', 'silk_satin'],
  ['fine_knit', 'denim'],
  ['fine_knit', 'leather_suede'],
  ['fine_knit', 'structured_wool'],
  ['linen', 'leather_suede'],
  ['linen', 'denim'],
  ['silk_satin', 'structured_wool'],
  ['silk_satin', 'denim'],
  ['silk_satin', 'leather_suede'],
  ['cotton_jersey', 'leather_suede'],
  ['cotton_jersey', 'structured_wool'],
  ['cotton_jersey', 'denim'],
  ['denim', 'leather_suede'],
  ['denim', 'structured_wool'],
  ['structured_wool', 'leather_suede'],
  ['fleece_sweat', 'denim'],
  ['fleece_sweat', 'leather_suede'],
];

function isContrastingTexture(a: FabricTexture, b: FabricTexture): boolean {
  return CONTRAST_PAIRS.some(
    ([x, y]) => (a === x && b === y) || (a === y && b === x),
  );
}

export function outfitSignature(garments: GarmentItem[]): string {
  return garments
    .map((g) => g.id)
    .sort()
    .join('|');
}

/** Clusters each garment's primary color using CIEDE2000 (<= 12) to count distinct main colors. */
export function countDistinctMainColors(garments: GarmentItem[]): number {
  const hexes = garments
    .map((g) => g.colors[0]?.hex?.toUpperCase())
    .filter((h): h is string => Boolean(h))
    .sort();
  const clusters: string[] = [];
  for (const hex of hexes) {
    const matchesExisting = clusters.some((rep) => hexDistance(rep, hex) <= 12);
    if (!matchesExisting) {
      clusters.push(hex);
    }
  }
  return clusters.length;
}

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function pickByLayer(garments: GarmentItem[]) {
  const l1 = garments.filter((g) => g.category === 'tshirts_tops' || g.category === 'shirts');
  const l2 = garments.filter((g) => g.category === 'mid_layers');
  const l3 = garments.filter((g) => g.category === 'outerwear');
  const dresses = garments.filter((g) => g.category === 'dresses');
  const bottoms = garments.filter((g) => g.category === 'pants' || g.category === 'shorts_skirts');
  const shoes = garments.filter((g) => g.category === 'shoes');
  const bags = garments.filter((g) => g.category === 'bags');
  const accessories = garments.filter((g) => g.category === 'accessories');
  return { l1, l2, l3, dresses, bottoms, shoes, bags, accessories };
}

function getDominantOccasion(garments: GarmentItem[]): Formality {
  if (garments.length === 0) return 'casual';
  const sum = garments.reduce((acc, g) => acc + FORMALITY_RANK[g.formality], 0);
  const avg = sum / garments.length;
  if (avg >= 2.5) return 'formal';
  if (avg >= 1.6) return 'smart_casual';
  if (avg >= 0.7) return 'casual';
  return 'loungewear';
}

/**
 * Deterministic 3-layer personal styling scorer (100% offline).
 * Weights: Proportions 35% • Texture/Pattern 25% • Palette 25% • Season/Formality 15%
 */
export function scoreOutfit(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[] = ['classic_balanced'],
  targetSeason?: Season,
): OutfitScoreBreakdown {
  if (garments.length === 0) {
    return {
      total: 0,
      proportions: 0,
      texture: 0,
      palette: 0,
      cohesion: 0,
      reasons: [],
      warnings: [],
      stylingCues: [],
      isBaggyOnBaggy: false,
      exceedsColorLimit: false,
      mainColorCount: 0,
      missingSlots: ['Base Top or Dress', 'Bottom', 'Shoes'],
    };
  }

  const relaxedAllowed = stylePreferences.includes('streetwear_relaxed');
  const minimalist = stylePreferences.includes('minimalist');
  const smartCasual = stylePreferences.includes('smart_casual');
  const hugoStyle = stylePreferences.includes('hugo_style');
  const mainColorCount = countDistinctMainColors(garments);
  const isMonochrome = garments.length >= 2 && mainColorCount <= 1;
  let exceedsColorLimit = false;

  const { l1, l2, l3, dresses, bottoms, shoes, bags, accessories } = pickByLayer(garments);
  const reasons: string[] = [];
  const warnings: string[] = [];
  const stylingCues: string[] = [];
  const missingSlots: string[] = [];

  if (dresses.length === 0 && l1.length === 0 && l2.length === 0) {
    missingSlots.push('Base Top');
  }
  if (dresses.length === 0 && bottoms.length === 0) {
    missingSlots.push('Bottom');
  }
  if (shoes.length === 0) {
    missingSlots.push('Shoes');
  }
  if (targetSeason === 'winter' && l3.length === 0) {
    missingSlots.push('Outerwear');
  }
  if (targetSeason === 'winter' && l2.length === 0 && dresses.length === 0) {
    missingSlots.push('Mid Layer');
  }

  // --- 1. Proportions & Silhouette Balance (35%) ---
  let proportions = 78;
  let isBaggyOnBaggy = false;

  const upperMain = l2[0] ?? l1[0] ?? null;
  const bottom = bottoms[0] ?? null;

  if (upperMain && bottom) {
    const topLoose = upperMain.volumeFit === 'oversized' || upperMain.volumeFit === 'relaxed';
    const topBaggy = upperMain.volumeFit === 'oversized';
    const topFitted = upperMain.volumeFit === 'fitted' || upperMain.volumeFit === 'tailored';
    const topCropped = upperMain.cutLength === 'cropped';

    const botWide = bottom.cutLength === 'wide_leg' || bottom.volumeFit === 'oversized';
    const botRelaxed = bottom.volumeFit === 'relaxed' || bottom.volumeFit === 'oversized';
    const botSlim =
      bottom.cutLength === 'slim' ||
      bottom.cutLength === 'tapered' ||
      bottom.volumeFit === 'fitted' ||
      bottom.volumeFit === 'tailored';
    const botStraight = bottom.cutLength === 'straight';

    if (topBaggy && botWide) {
      isBaggyOnBaggy = true;
      if (relaxedAllowed) {
        proportions = 68;
        reasons.push('Intentional relaxed silhouette allowed by your Streetwear/Relaxed preference.');
        stylingCues.push(
          'Add structure with crisp footwear or a structured bag so the loose-on-loose silhouette feels deliberate.',
        );
      } else {
        proportions = 30;
        warnings.push(
          `Volume clash: ${upperMain.name} (${upperMain.volumeFit}) with ${bottom.name} (${bottom.cutLength === 'wide_leg' ? 'wide-leg' : bottom.volumeFit}) hides your frame. Try swapping one piece for a fitted, tailored, or tapered silhouette.`,
        );
        stylingCues.push(
          `If wearing both together, try a French-tuck or cropped layer on ${upperMain.name} to define your waist.`,
        );
      }
    } else if (topLoose && botRelaxed && !topBaggy && !botWide && !relaxedAllowed) {
      proportions = 58;
      warnings.push(
        `Slightly boxy balance: both ${upperMain.name} and ${bottom.name} are relaxed. Grounding with a defined waist helps.`,
      );
      stylingCues.push(
        `Half-tuck ${upperMain.name} into ${bottom.name} to break up the relaxed volume.`,
      );
    } else if ((topFitted || topCropped) && botWide) {
      proportions = 96;
      reasons.push('Strong 1/3–2/3 proportion balance: sleek upper piece offsets wide-leg bottoms.');
      if (l1[0]?.category === 'shirts') {
        stylingCues.push(
          `Tuck the ${l1[0].subcategory.toLowerCase()} into ${bottom.name} to highlight the waist against the wide-leg line.`,
        );
      }
    } else if (topLoose && (botSlim || botStraight)) {
      proportions = 94;
      reasons.push('Classic balanced silhouette: relaxed volume on top anchored by a streamlined bottom.');
      if (upperMain.category === 'mid_layers' && l1[0]) {
        stylingCues.push(
          `Let a touch of the ${l1[0].subcategory.toLowerCase()} peek out at the collar or hem for visual depth.`,
        );
      }
    } else if (topFitted && botSlim) {
      proportions = 86;
      reasons.push('Clean, streamlined head-to-toe silhouette.');
      if (l3[0] && (l3[0].volumeFit === 'relaxed' || l3[0].volumeFit === 'oversized')) {
        proportions = 94;
        reasons.push(`Relaxed ${l3[0].subcategory.toLowerCase()} adds ideal contrast over a sleek base.`);
        stylingCues.push(`Wear ${l3[0].name} open to frame the fitted inner column.`);
      }
    } else {
      proportions = 82;
      reasons.push('Easy, well-proportioned everyday fit balance.');
    }

    // Extra tucking cue for woven shirts + wide-leg/tailored bottoms
    if (l1[0]?.category === 'shirts' && botWide && stylingCues.length === 0) {
      stylingCues.push(
        `Tuck ${l1[0].name} neatly into ${bottom.name} to elongate the legs and define the waist.`,
      );
    }
  } else if (dresses.length > 0 && l3.length > 0) {
    proportions = 90;
    reasons.push('Clean dress + outer layer vertical line.');
    stylingCues.push(`Wear ${l3[0].name} open over ${dresses[0].name} to lengthen the torso.`);
  }

  // 3-layer fit stacking check (L1 -> L2 -> L3)
  if (l2[0] && l3[0] && VOLUME_RANK[l3[0].volumeFit] < VOLUME_RANK[l2[0].volumeFit]) {
    proportions -= 22;
    warnings.push(
      `Layering fit issue: ${l3[0].name} (${l3[0].volumeFit}) is tighter than ${l2[0].name} (${l2[0].volumeFit}) underneath — sleeves and shoulders may bunch up.`,
    );
    stylingCues.push(
      `Swap for a roomier outer coat or a sleeker mid-layer (like a fine knit or fitted shirt) beneath ${l3[0].name}.`,
    );
  } else if (l1[0] && l2[0] && VOLUME_RANK[l2[0].volumeFit] < VOLUME_RANK[l1[0].volumeFit]) {
    proportions -= 14;
    warnings.push(
      `Layering note: ${l2[0].name} (${l2[0].volumeFit}) is tighter than ${l1[0].name} (${l1[0].volumeFit}) underneath.`,
    );
  }

  if (l3[0] && l1[0] && !stylingCues.some((c) => c.toLowerCase().includes('open'))) {
    if (l1[0].volumeFit === 'fitted' || l1[0].volumeFit === 'tailored') {
      stylingCues.push(`Layer ${l3[0].name} open over your fitted ${l1[0].subcategory.toLowerCase()} for a sharp vertical line.`);
    }
  }

  if (l1[0]?.subcategory === 'Overshirt' && l2.length === 0) {
    stylingCues.push(`Try cuffing the sleeves once on ${l1[0].name} to keep the silhouette intentional.`);
  }

  if (hugoStyle && bottom) {
    const isHighRise =
      bottom.rise === 'high' ||
      /high[- ]?rise|high[- ]?waist/i.test(`${bottom.name} ${bottom.subcategory}`);
    if (isHighRise) {
      proportions += 8;
      reasons.push("High-rise bottom creates Hugo Style's elongated top-to-bottom proportions.");
      if (upperMain?.cutLength === 'cropped') {
        proportions += 5;
        reasons.push('1/3–2/3 Rule of Thirds: cropped top highlights the high-rise waistline cleanly.');
      } else if (upperMain?.cutLength === 'long' && l3.length === 0) {
        proportions -= 10;
        warnings.push(
          'Rule of Thirds: a longline top covers your high-rise waist (creating a 50/50 split) — try a cropped/standard top or a clean tuck.',
        );
      }
      if ((l1[0] || l2[0]) && !stylingCues.some((c) => /tuck/i.test(c))) {
        const topPiece = l1[0] ?? l2[0];
        stylingCues.push(
          `Tuck or half-tuck ${topPiece.name} into ${bottom.name} to highlight the high waist.`,
        );
      }
    } else if (bottom.rise === 'low') {
      proportions -= 10;
      warnings.push('Hugo Style favors high-rise bottoms to balance top-to-bottom proportions.');
    } else if ((l1[0] || l2[0]) && !stylingCues.some((c) => /tuck/i.test(c))) {
      const topPiece = l1[0] ?? l2[0];
      stylingCues.push(
        `Tuck ${topPiece.name} into ${bottom.name} to accentuate the waist (high-rise bottoms work best for Hugo Style).`,
      );
    }
  }

  proportions = clampScore(proportions);

  // --- 2. Texture & Pattern Contrast (25%) ---
  let texture = 74;
  const distinctTextures = new Set(garments.map((g) => g.texture));
  let contrastHits = 0;

  for (let i = 0; i < garments.length; i++) {
    for (let j = i + 1; j < garments.length; j++) {
      if (isContrastingTexture(garments[i].texture, garments[j].texture)) {
        contrastHits += 1;
      }
    }
  }

  if (garments.length >= 2) {
    if (contrastHits >= 2) {
      texture = 96;
      reasons.push('Rich tactile mix across layers keeps the outfit visually elevated.');
    } else if (contrastHits === 1 || distinctTextures.size >= 2) {
      texture = 86;
      reasons.push('Good fabric contrast between garments.');
    } else if (distinctTextures.size === 1) {
      const only = garments[0].texture;
      if (only === 'denim') {
        texture = 72;
        stylingCues.push('Break up denim-on-denim by adding leather footwear or a contrasting belt.');
      } else if (only === 'structured_wool' || only === 'linen') {
        texture = minimalist ? 88 : 80;
        reasons.push('Intentional tonal fabric cohesion.');
      } else {
        texture = 62;
        warnings.push('All items share the same flat texture — adding denim, knitwear, or leather adds depth.');
      }
    }
  }

  const loudCount = garments.filter((g) => LOUD_PATTERNS.has(g.pattern)).length;
  if (loudCount >= 2) {
    texture -= 22;
    warnings.push('Multiple bold patterns compete for attention — swap one for a solid piece.');
  } else if (loudCount === 1) {
    texture += 4;
  }

  if (hugoStyle && garments.length >= 2) {
    if (distinctTextures.size >= 3 || contrastHits >= 2) {
      texture = Math.max(texture, 96);
    }
    if (isMonochrome) {
      if (distinctTextures.size >= 2 || contrastHits >= 1) {
        texture += 10;
        reasons.push(
          'Monochrome Hugo Style win: contrasting textures add rich depth to a single-color outfit.',
        );
      } else {
        texture -= 24;
        warnings.push(
          'Monochrome outfit lacks texture contrast — Hugo Style requires mixing fabrics (e.g. wool, leather, denim, knit) when wearing one color.',
        );
      }
    }

    // Visual fabric weight balance across clothing items
    const clothingWeights = garments
      .filter((g) => g.category !== 'shoes' && g.category !== 'bags' && g.category !== 'accessories')
      .map((g) => FABRIC_WEIGHT[g.texture]);
    if (clothingWeights.length >= 2) {
      const spreadW = Math.max(...clothingWeights) - Math.min(...clothingWeights);
      const hasBridge = clothingWeights.some((w) => w === 2 || w === 3);
      if (spreadW >= 3 && !hasBridge) {
        texture -= 10;
        warnings.push(
          'Fabric weight mismatch: heavy wool/knit/leather paired directly with airy linen/silk feels visually lopsided.',
        );
      }
    }
  }

  texture = clampScore(texture);

  // --- 3. Personal Color Palette Harmony (25%) ---
  let palette = 78;
  const warmCount = garments.filter((g) => g.colors[0]?.undertone === 'warm').length;
  const coolCount = garments.filter((g) => g.colors[0]?.undertone === 'cool').length;

  if (colorProfile) {
    let greatCount = 0;
    let neutralCount = 0;
    let outsideCount = 0;

    for (const g of garments) {
      const res = evaluatePaletteMatch(g.colors, colorProfile);
      if (res.tier === 'great_match') greatCount += 1;
      else if (res.tier === 'neutral') neutralCount += 1;
      else if (res.tier === 'outside_palette') outsideCount += 1;
    }

    const totalScored = Math.max(1, garments.length);
    const harmonizedRatio = (greatCount + neutralCount) / totalScored;

    palette = 55 + harmonizedRatio * 38;
    if (neutralCount >= 1 && greatCount >= 1 && greatCount <= 2) {
      palette += 7;
      reasons.push(`Anchored by your ${colorProfile.seasonType} neutrals with a flattering accent color.`);
    } else if (minimalist && neutralCount === garments.length) {
      palette = 96;
      reasons.push(`Clean tonal neutral palette tailored to ${colorProfile.seasonType}.`);
    } else if (outsideCount > 0) {
      palette -= outsideCount * 10;
      warnings.push(
        `${outsideCount} piece${outsideCount === 1 ? '' : 's'} fall slightly outside your ${colorProfile.seasonType} palette — keep off-palette colors farther from your face.`,
      );
    }
  } else {
    // Offline undertone cohesion when no personal palette is saved
    if (warmCount > 0 && coolCount === 0) {
      palette = 88;
      reasons.push('Consistent warm undertone harmony across pieces.');
    } else if (coolCount > 0 && warmCount === 0) {
      palette = 88;
      reasons.push('Consistent cool undertone harmony across pieces.');
    } else if (warmCount > 0 && coolCount > 0) {
      palette = 74;
    }
  }

  if (hugoStyle) {
    if (mainColorCount > 3) {
      exceedsColorLimit = true;
      palette -= 28;
      warnings.push(
        `Hugo Style color rule: ${mainColorCount} main colors detected (max 3). Swap a piece to stay at 3 or fewer main colors.`,
      );
    } else if (mainColorCount >= 1 && garments.length >= 2) {
      palette += 5;
      reasons.push(`Clean ${mainColorCount}-color palette (within Hugo Style's 3-color limit).`);
    }

    // 60-30-10 color ratio check inside the 3-color cap
    const accentCount = countDistinctAccentColors(garments);
    if (mainColorCount <= 3 && accentCount >= 3) {
      palette -= 12;
      warnings.push(
        '60–30–10 balance: 3 saturated accent colors compete equally — anchor at least 1–2 pieces in core neutrals.',
      );
    } else if (mainColorCount >= 2 && mainColorCount <= 3 && accentCount <= 1) {
      palette += 5;
      reasons.push('60–30–10 color balance: anchored by neutrals with a disciplined accent.');
    }

    // Sandwich Method: shoes or bag echoing an upper-layer color across a contrasting bottom
    const upperColors = [...l1, ...l2, ...l3]
      .map((g) => g.colors[0]?.hex)
      .filter((h): h is string => Boolean(h));
    const bottomHex = bottom?.colors[0]?.hex;
    const anchorColors = [...shoes, ...bags]
      .map((g) => g.colors[0]?.hex)
      .filter((h): h is string => Boolean(h));
    if (bottomHex && upperColors.length > 0 && anchorColors.length > 0) {
      const hasSandwich = upperColors.some(
        (uHex) =>
          hexDistance(uHex, bottomHex) > 22 &&
          anchorColors.some((aHex) => hexDistance(uHex, aHex) <= 18),
      );
      if (hasSandwich) {
        palette += 7;
        reasons.push('Sandwich Method: shoes/bag echo your upper layer across a contrasting bottom.');
      }
    }

    // Leather cohesion across shoes, bag, and jacket
    const leatherItems = garments.filter(
      (g) => g.texture === 'leather_suede' && Boolean(g.colors[0]?.hex),
    );
    if (leatherItems.length >= 2) {
      let leatherClash = false;
      for (let i = 0; i < leatherItems.length; i++) {
        for (let j = i + 1; j < leatherItems.length; j++) {
          const hexA = leatherItems[i].colors[0].hex;
          const hexB = leatherItems[j].colors[0].hex;
          if (hexDistance(hexA, hexB) <= 26) continue;
          const labA = rgbToLab(hexToRgb(hexA));
          const labB = rgbToLab(hexToRgb(hexB));
          const isWarmA = leatherItems[i].colors[0].undertone === 'warm' || labA.b > 8;
          const isWarmB = leatherItems[j].colors[0].undertone === 'warm' || labB.b > 8;
          const isBlackCoolA = (labA.L < 22 && Math.hypot(labA.a, labA.b) < 8) || leatherItems[i].colors[0].undertone === 'cool';
          const isBlackCoolB = (labB.L < 22 && Math.hypot(labB.a, labB.b) < 8) || leatherItems[j].colors[0].undertone === 'cool';
          if ((isWarmA && isBlackCoolB) || (isWarmB && isBlackCoolA)) {
            leatherClash = true;
          }
        }
      }
      if (leatherClash) {
        palette -= 8;
        warnings.push(
          'Leather cohesion: warm and black/cool leather pieces compete — align your leather tone across shoes, bag, and jacket.',
        );
      } else {
        palette += 5;
        reasons.push('Cohesive leather anchoring across shoes, bag, or jacket.');
      }
    }
  }

  palette = clampScore(palette);

  // --- 4. Season & Formality Cohesion (15%) ---
  let cohesion = 86;
  if (targetSeason) {
    const offSeason = garments.filter((g) => !g.seasons.includes(targetSeason));
    if (offSeason.length > 0) {
      cohesion -= offSeason.length * 16;
      warnings.push(
        `${offSeason[0].name} isn't tagged for ${targetSeason} — consider a more season-appropriate swap.`,
      );
    } else {
      cohesion += 8;
    }
  }

  const ranks = garments.map((g) => FORMALITY_RANK[g.formality]);
  const spread = Math.max(...ranks) - Math.min(...ranks);
  const hasLoungewear = garments.some((g) => g.formality === 'loungewear');
  const hasCasual = garments.some(
    (g) => g.formality === 'casual' || g.texture === 'denim' || /jeans?/i.test(g.subcategory),
  );
  const hasElevated = garments.some(
    (g) =>
      g.formality === 'formal' ||
      (g.formality === 'smart_casual' &&
        (g.category === 'shoes' ||
          g.category === 'outerwear' ||
          /blazer|suit jacket|wool coat|overcoat|dress trousers|loafers|dress shoes|heels/i.test(
            g.subcategory,
          ))),
  );
  const isWrongShoePair =
    hugoStyle &&
    !hasLoungewear &&
    shoes.length > 0 &&
    Boolean(bottom) &&
    (((/jeans?/i.test(bottom!.subcategory) || bottom!.texture === 'denim') &&
      shoes.some(
        (sh) =>
          sh.formality === 'formal' || /loafers|dress shoes|heels/i.test(sh.subcategory),
      )) ||
      ((bottom!.formality === 'formal' ||
        /dress trousers/i.test(bottom!.subcategory) ||
        (bottom!.texture === 'structured_wool' && bottom!.volumeFit === 'tailored')) &&
        shoes.some((sh) => /sneakers?/i.test(sh.subcategory))));
  const isHugoHighLowMix = hugoStyle && !hasLoungewear && hasCasual && hasElevated;

  if (isWrongShoePair) {
    cohesion += 14;
    reasons.push(
      'Wrong Shoe Theory win: intentional high-low footwear contrast elevates the outfit.',
    );
  } else if (isHugoHighLowMix) {
    cohesion += 12;
    reasons.push(
      'Hugo Style high-low mix: pairs casual pieces with elevated formal/polished elements.',
    );
  } else if (spread >= 3) {
    cohesion -= 28;
    warnings.push('Strong formality clash (e.g. loungewear mixed with formal tailoring).');
  } else if (spread === 2) {
    cohesion -= smartCasual ? 4 : 12;
  } else if (spread === 0) {
    cohesion += 6;
  }

  if (hugoStyle) {
    const hasThirdPiece =
      l2.length > 0 || l3.length > 0 || bags.length > 0 || accessories.length > 0;
    if (hasThirdPiece && garments.length >= 3) {
      cohesion += 6;
      reasons.push(
        'Third Piece Rule satisfied: an extra layer or accessory makes the outfit look intentionally styled.',
      );
    } else if (
      !hasThirdPiece &&
      garments.length >= 2 &&
      dresses.length === 0 &&
      targetSeason !== 'summer'
    ) {
      cohesion -= 5;
      stylingCues.push(
        'Third Piece Rule: add a blazer, knit over the shoulders, coat, belt, or structured bag to elevate this base.',
      );
    }
  }

  if (smartCasual && getDominantOccasion(garments) === 'smart_casual') {
    cohesion += 4;
  }

  cohesion = clampScore(cohesion);

  const total = clampScore(
    proportions * 0.35 + texture * 0.25 + palette * 0.25 + cohesion * 0.15,
  );

  // Deduplicate and cap cues/reasons
  const uniqueCues = Array.from(new Set(stylingCues)).slice(0, 3);
  if (uniqueCues.length === 0 && bottom && upperMain) {
    uniqueCues.push(
      `Keep accessories minimal and let the contrast between ${upperMain.subcategory.toLowerCase()} and ${bottom.subcategory.toLowerCase()} lead.`,
    );
  }

  return {
    total,
    proportions,
    texture,
    palette,
    cohesion,
    reasons: Array.from(new Set(reasons)).slice(0, hugoStyle ? 12 : 3),
    warnings: Array.from(new Set(warnings)).slice(0, hugoStyle ? 8 : 3),
    stylingCues: uniqueCues,
    isBaggyOnBaggy,
    exceedsColorLimit,
    mainColorCount,
    missingSlots,
  };
}

function buildOutfitTitle(garments: GarmentItem[], season: Season): string {
  const lead =
    garments.find((g) => g.category === 'outerwear') ??
    garments.find((g) => g.category === 'mid_layers') ??
    garments.find((g) => g.category === 'dresses') ??
    garments[0];
  const partner = garments.find(
    (g) => g.id !== lead?.id && (g.category === 'pants' || g.category === 'shorts_skirts'),
  );
  const capSeason = season.charAt(0).toUpperCase() + season.slice(1);
  if (lead && partner) {
    return `${capSeason} ${lead.subcategory} & ${partner.subcategory}`;
  }
  return lead ? `${capSeason} ${lead.subcategory} Look` : `${capSeason} Outfit`;
}

function seededNoise(str: string, seed: number): number {
  let h = seed * 2654435761;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(h ^ str.charCodeAt(i), 1597334677)) >>> 0;
  }
  return (h % 1000) / 1000;
}

export interface GenerateSuggestionsOptions {
  season: Season;
  occasion?: Formality | 'all';
  anchorGarmentId?: string;
  colorProfile: ColorProfile | null;
  stylePreferences: StylePreference[];
  personalStyle?: PersonalStyleProfile | null;
  dismissedSignatures?: Set<string>;
  seed?: number;
  limit?: number;
}

/**
 * Generates ranked, season-aware 3-layer outfits from active garments.
 * Gracefully handles partial wardrobes (missing shoes, coats, etc.)
 * and hides baggy-on-baggy combos unless streetwear_relaxed is enabled.
 */
export function generateSeasonalSuggestions(
  garments: GarmentItem[],
  options: GenerateSuggestionsOptions,
): SuggestedOutfit[] {
  const {
    season,
    occasion = 'all',
    anchorGarmentId,
    colorProfile,
    stylePreferences,
    personalStyle = null,
    dismissedSignatures = new Set<string>(),
    seed = 0,
    limit = 8,
  } = options;

  const relaxedAllowed = stylePreferences.includes('streetwear_relaxed');
  const hugoStyle = stylePreferences.includes('hugo_style');
  const usePersonalStyle =
    stylePreferences.includes('personal_style') && Boolean(personalStyle && personalStyle.totalDecisions > 0);
  const active = garments.filter((g) => g.isActive && g.seasons.includes(season));
  if (active.length === 0) return [];

  const { l1, l2, l3, dresses, bottoms, shoes, bags } = pickByLayer(active);

  // Build candidate combinations capped sensibly for instant browser execution
  const candidates: GarmentItem[][] = [];
  const MAX_RAW = 450;

  const topBases: (GarmentItem | null)[] = l1.length > 0 ? l1.slice(0, 10) : [null];
  const midOptions: (GarmentItem | null)[] =
    season === 'summer'
      ? [null]
      : season === 'winter'
        ? l2.length > 0
          ? l2.slice(0, 8)
          : [null]
        : [null, ...l2.slice(0, 6)];
  const outerOptions: (GarmentItem | null)[] =
    season === 'summer'
      ? [null]
      : season === 'winter'
        ? l3.length > 0
          ? l3.slice(0, 8)
          : [null]
        : [null, ...l3.slice(0, 6)];
  const bottomOptions: GarmentItem[] = bottoms.slice(0, 10);
  const shoeOptions: (GarmentItem | null)[] = shoes.length > 0 ? shoes.slice(0, 4) : [null];
  const bagOption = bags[0] ?? null;

  const pushCandidate = (items: (GarmentItem | null)[]) => {
    const clean = items.filter((x): x is GarmentItem => Boolean(x));
    if (clean.length < 2) return;
    if (anchorGarmentId && !clean.some((g) => g.id === anchorGarmentId)) return;
    candidates.push(clean);
  };

  // Standard layered Top + Bottom combinations — cap per base top & rotate by seed
  // so topBases[0] never starves topBases[1..9] on larger closets.
  if (bottomOptions.length > 0) {
    const rotatedBases =
      topBases.length > 1
        ? [
            ...topBases.slice(seed % topBases.length),
            ...topBases.slice(0, seed % topBases.length),
          ]
        : topBases;
    const perBaseCap = Math.max(12, Math.ceil(MAX_RAW / Math.max(1, rotatedBases.length)));

    outer: for (const base of rotatedBases) {
      let baseCount = 0;
      baseLoop: for (const bot of bottomOptions) {
        for (const mid of midOptions) {
          for (const outer of outerOptions) {
            if (!base && !mid) continue;
            // Pick best matching shoe cleanly instead of multiplying combinatorics
            const shoe = shoeOptions[candidates.length % shoeOptions.length];
            const includeBag = bagOption && candidates.length % 3 === 0 ? bagOption : null;
            pushCandidate([base, mid, outer, bot, shoe, includeBag]);
            baseCount += 1;
            if (candidates.length >= MAX_RAW) break outer;
            if (baseCount >= perBaseCap) break baseLoop;
          }
        }
      }
    }
  }

  // Dress / Jumpsuit combinations
  for (const dress of dresses.slice(0, 6)) {
    for (const outer of outerOptions) {
      const shoe = shoeOptions[0] ?? null;
      pushCandidate([dress, outer, shoe, bagOption]);
      if (candidates.length >= MAX_RAW + 40) break;
    }
  }

  // Partial-wardrobe fallback: if no bottoms or dresses exist, pair L1/L2/L3 with shoes or each other
  if (candidates.length === 0 && active.length >= 2) {
    const sorted = [...active].slice(0, 6);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[i].category !== sorted[j].category) {
          pushCandidate([sorted[i], sorted[j]]);
        }
      }
    }
  }

  const seen = new Set<string>();
  const scored: { item: SuggestedOutfit; rankValue: number; psAdjustment: number }[] = [];

  for (const combo of candidates) {
    const sig = outfitSignature(combo);
    if (seen.has(sig) || dismissedSignatures.has(sig)) continue;
    seen.add(sig);

    const dominantOccasion = getDominantOccasion(combo);
    if (occasion !== 'all' && dominantOccasion !== occasion) continue;

    const score = scoreOutfit(combo, colorProfile, stylePreferences, season);
    const ps = usePersonalStyle
      ? scoreOutfitWithPersonalStyle(combo, colorProfile, personalStyle)
      : { adjustment: 0, allowsBaggyOnBaggy: false };

    // Hide baggy-on-baggy from auto-suggestions unless Relaxed/Streetwear OR Personal Style learned it
    if (score.isBaggyOnBaggy && !relaxedAllowed && !ps.allowsBaggyOnBaggy) continue;
    // Enforce Hugo Style's max 3 main colors rule strictly in auto-suggestions
    if (hugoStyle && score.exceedsColorLimit) continue;

    const noise = seed > 0 ? seededNoise(sig, seed) * 14 : seededNoise(sig, 1) * 2;
    scored.push({
      rankValue: score.total + ps.adjustment + noise,
      psAdjustment: ps.adjustment,
      item: {
        signature: sig,
        garments: sortByLayer(combo),
        score,
        season,
        occasion: dominantOccasion,
        title: buildOutfitTitle(combo, season),
      },
    });
  }

  scored.sort((a, b) => b.rankValue - a.rankValue);

  // Reserve 1–2 "Fresh Idea" exploration slots once Personal Style is trained (>= 8 decisions)
  const reserveExploration =
    usePersonalStyle &&
    (personalStyle?.totalDecisions ?? 0) >= 8 &&
    limit >= 5 &&
    scored.length > limit;
  const exploreSlots = reserveExploration ? (limit >= 8 ? 2 : 1) : 0;
  const mainTarget = Math.max(1, limit - exploreSlots);

  // Enforce gentle variety so top 8 don't repeat the exact same top+bottom pair
  const picked: SuggestedOutfit[] = [];
  const corePairCount = new Map<string, number>();

  for (const { item } of scored) {
    if (picked.length >= mainTarget) break;
    const core = item.garments
      .filter((g) => g.category === 'tshirts_tops' || g.category === 'shirts' || g.category === 'pants' || g.category === 'shorts_skirts' || g.category === 'dresses')
      .map((g) => g.id)
      .sort()
      .join('+');
    const used = corePairCount.get(core) ?? 0;
    if (used >= 1 && scored.length > limit * 2) continue;
    corePairCount.set(core, used + 1);
    picked.push(item);
  }

  // Pick exploration candidates: strong baseline quality, lowest Personal Style affinity
  if (exploreSlots > 0) {
    const pickedSigs = new Set(picked.map((p) => p.signature));
    const explorationPool = scored
      .filter((s) => !pickedSigs.has(s.item.signature) && s.item.score.total >= 60)
      .sort((a, b) => a.psAdjustment - b.psAdjustment || b.item.score.total - a.item.score.total);

    for (const candidate of explorationPool) {
      if (picked.length >= limit) break;
      picked.push({ ...candidate.item, isFreshIdea: true });
      pickedSigs.add(candidate.item.signature);
    }
  }

  // Fill any remaining slots if variety cap was too strict
  if (picked.length < limit) {
    for (const { item } of scored) {
      if (picked.length >= limit) break;
      if (!picked.some((p) => p.signature === item.signature)) {
        picked.push(item);
      }
    }
  }

  return picked;
}

export function sortByLayer(garments: GarmentItem[]): GarmentItem[] {
  const order: Record<string, number> = {
    outerwear: 0,
    mid_layers: 1,
    shirts: 2,
    tshirts_tops: 3,
    dresses: 3,
    pants: 4,
    shorts_skirts: 4,
    shoes: 5,
    bags: 6,
    accessories: 7,
  };
  return [...garments].sort(
    (a, b) => (order[CATEGORY_MAP[a.category]?.id ?? a.category] ?? 9) - (order[CATEGORY_MAP[b.category]?.id ?? b.category] ?? 9),
  );
}
