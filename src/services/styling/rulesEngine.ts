import {
  CATEGORY_MAP,
  type ColorProfile,
  type FabricTexture,
  type Formality,
  type GarmentItem,
  type PlannedDay,
  type Season,
  type StylePreference,
  type VolumeFit,
} from '../../types/wardrobe';
import { evaluatePaletteMatch } from '../color/cielab';
import {
  cachedHexDistance,
  getSleeveLength,
  getThermalWeight,
  hasSandwichMatch,
  hexToLch,
  hueDiff,
  isLeatherItem,
  isNeutralChroma,
  isOpenShoe,
} from './garmentSemantics';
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
  sport: 0,
  loungewear: 1,
  casual: 2,
  smart_casual: 3,
  business: 4,
  formal: 5,
};

const LOUD_PATTERNS = new Set([
  'plaid_check',
  'animal_print',
  'floral',
  'polka_dot',
  'geometric',
  'graphic',
]);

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
    const matchesExisting = clusters.some((rep) => cachedHexDistance(rep, hex) <= 12);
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
  if (avg >= 4.5) return 'formal';
  if (avg >= 3.5) return 'business';
  if (avg >= 2.5) return 'smart_casual';
  if (avg >= 1.5) return 'casual';
  if (avg >= 0.6) return 'loungewear';
  return 'sport';
}

function isBeltAccessory(g: GarmentItem): boolean {
  return g.category === 'accessories' && /\bbelt\b/i.test(`${g.name} ${g.subcategory}`);
}

interface CoreScoreResult {
  total: number;
  proportions: number;
  texture: number;
  palette: number;
  cohesion: number;
  isBaggyOnBaggy: boolean;
  reasons: string[];
  warnings: string[];
  stylingCues: string[];
  missingSlots: string[];
}

/**
 * Shared single-source-of-truth scorer supporting a zero-allocation numeric fast-path
 * for large-closet search and incremental gap graph simulation.
 *
 * Weights (re-centered to prevent 100-cap saturation):
 * Proportions & Physics 35% • Texture & Leather 25% • Palette & CIELCh Harmony 25% • Season & Formality 15%
 */
function evaluateOutfitCore(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[] = ['classic_balanced'],
  targetSeason: Season | undefined,
  collectText: boolean,
): CoreScoreResult {
  if (garments.length === 0) {
    return {
      total: 0,
      proportions: 0,
      texture: 0,
      palette: 0,
      cohesion: 0,
      isBaggyOnBaggy: false,
      reasons: [],
      warnings: [],
      stylingCues: [],
      missingSlots: ['Base Top or Dress', 'Bottom', 'Shoes'],
    };
  }

  const relaxedAllowed = stylePreferences.includes('streetwear_relaxed');
  const minimalist = stylePreferences.includes('minimalist');
  const smartCasual = stylePreferences.includes('smart_casual');

  const { l1, l2, l3, dresses, bottoms, shoes, bags, accessories } = pickByLayer(garments);
  const reasons: string[] = [];
  const warnings: string[] = [];
  const stylingCues: string[] = [];
  const missingSlots: string[] = [];

  if (collectText) {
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
  }

  // --- 1. Proportions & Layering Physics (35%) ---
  let proportions = 74;
  let isBaggyOnBaggy = false;

  const upperMain = l2[0] ?? l1[0] ?? null;
  const upperVisual = l3[0] ?? l2[0] ?? l1[0] ?? null;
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
        if (collectText) {
          reasons.push('Intentional relaxed silhouette allowed by your Streetwear/Relaxed preference.');
          stylingCues.push(
            'Add structure with crisp footwear or a structured bag so the loose-on-loose silhouette feels deliberate.',
          );
        }
      } else {
        proportions = 30;
        if (collectText) {
          warnings.push(
            `Volume clash: ${upperMain.name} (${upperMain.volumeFit}) with ${bottom.name} (${bottom.cutLength === 'wide_leg' ? 'wide-leg' : bottom.volumeFit}) hides your frame. Try swapping one piece for a fitted, tailored, or tapered silhouette.`,
          );
          stylingCues.push(
            `If wearing both together, try a French-tuck or cropped layer on ${upperMain.name} to define your waist.`,
          );
        }
      }
    } else if (topLoose && botRelaxed && !topBaggy && !botWide && !relaxedAllowed) {
      proportions = 58;
      if (collectText) {
        warnings.push(
          `Slightly boxy balance: both ${upperMain.name} and ${bottom.name} are relaxed. Grounding with a defined waist helps.`,
        );
        stylingCues.push(
          `Half-tuck ${upperMain.name} into ${bottom.name} to break up the relaxed volume.`,
        );
      }
    } else if ((topFitted || topCropped) && botWide) {
      proportions = 94;
      if (collectText) {
        reasons.push('Strong 1/3–2/3 proportion balance: sleek upper piece offsets wide-leg bottoms.');
        if (l1[0]?.category === 'shirts') {
          stylingCues.push(
            `Tuck the ${l1[0].subcategory.toLowerCase()} into ${bottom.name} to highlight the waist against the wide-leg line.`,
          );
        }
      }
    } else if (topLoose && (botSlim || botStraight)) {
      proportions = 90;
      if (collectText) {
        reasons.push('Classic balanced silhouette: relaxed volume on top anchored by a streamlined bottom.');
        if (upperMain.category === 'mid_layers' && l1[0]) {
          stylingCues.push(
            `Let a touch of the ${l1[0].subcategory.toLowerCase()} peek out at the collar or hem for visual depth.`,
          );
        }
      }
    } else if (topFitted && botSlim) {
      proportions = 84;
      if (collectText) {
        reasons.push('Clean, streamlined head-to-toe silhouette.');
      }
      if (l3[0] && (l3[0].volumeFit === 'relaxed' || l3[0].volumeFit === 'oversized')) {
        proportions = 92;
        if (collectText) {
          reasons.push(`Relaxed ${l3[0].subcategory.toLowerCase()} adds ideal contrast over a sleek base.`);
          stylingCues.push(`Wear ${l3[0].name} open to frame the fitted inner column.`);
        }
      }
    } else {
      proportions = 80;
      if (collectText) {
        reasons.push('Easy, well-proportioned everyday fit balance.');
      }
    }

    if (collectText && l1[0]?.category === 'shirts' && botWide && stylingCues.length === 0) {
      stylingCues.push(
        `Tuck ${l1[0].name} neatly into ${bottom.name} to elongate the legs and define the waist.`,
      );
    }
  } else if (dresses.length > 0 && l3.length > 0) {
    proportions = 88;
    if (collectText) {
      reasons.push('Clean dress + outer layer vertical line.');
      stylingCues.push(`Wear ${l3[0].name} open over ${dresses[0].name} to lengthen the torso.`);
    }
  }

  // 3-layer fit stacking check (L1 -> L2 -> L3)
  if (l2[0] && l3[0] && VOLUME_RANK[l3[0].volumeFit] < VOLUME_RANK[l2[0].volumeFit]) {
    proportions -= 22;
    if (collectText) {
      warnings.push(
        `Layering fit issue: ${l3[0].name} (${l3[0].volumeFit}) is tighter than ${l2[0].name} (${l2[0].volumeFit}) underneath — sleeves and shoulders may bunch up.`,
      );
      stylingCues.push(
        `Swap for a roomier outer coat or a sleeker mid-layer (like a fine knit or fitted shirt) beneath ${l3[0].name}.`,
      );
    }
  } else if (l1[0] && l2[0] && VOLUME_RANK[l2[0].volumeFit] < VOLUME_RANK[l1[0].volumeFit]) {
    proportions -= 14;
    if (collectText) {
      warnings.push(
        `Layering note: ${l2[0].name} (${l2[0].volumeFit}) is tighter than ${l1[0].name} (${l1[0].volumeFit}) underneath.`,
      );
    }
  }

  // Physical sleeve & thermal weight guards
  if (l2.length > 0 || l3.length > 0) {
    for (const baseTop of l1) {
      if (baseTop.category === 'shirts' && getSleeveLength(baseTop) === 'short') {
        proportions -= 18;
        if (collectText) {
          warnings.push(
            `Short-sleeve shirt ${baseTop.name} sits awkwardly under long-sleeve layers — swap for a long-sleeve shirt or fitted tee.`,
          );
        }
        break;
      }
    }
  }

  if (l1[0] && l2[0] && getThermalWeight(l1[0]) > getThermalWeight(l2[0]) + 0.8) {
    proportions -= 14;
    if (collectText) {
      warnings.push(
        `Fabric weight inversion: ${l1[0].name} feels heavier than ${l2[0].name} layered over it.`,
      );
    }
  }
  if (l2[0] && l3[0] && getThermalWeight(l2[0]) > getThermalWeight(l3[0]) + 0.5) {
    proportions -= 14;
    if (collectText) {
      warnings.push(
        `Fabric weight inversion: bulky ${l2[0].name} under lighter ${l3[0].name} may bunch awkwardly.`,
      );
    }
  }
  if (bottom && (l3[0] || l2[0])) {
    const outerW = getThermalWeight(l3[0] ?? l2[0]);
    const botW = getThermalWeight(bottom);
    if (outerW >= 4 && botW <= 1.2) {
      proportions -= 20;
      if (collectText) {
        warnings.push(
          `Thermal mismatch: heavy ${(l3[0] ?? l2[0]).name} paired with ultra-light ${bottom.name}.`,
        );
      }
    }
  }

  if (collectText && l3[0] && l1[0] && !stylingCues.some((c) => c.toLowerCase().includes('open'))) {
    if (l1[0].volumeFit === 'fitted' || l1[0].volumeFit === 'tailored') {
      stylingCues.push(`Layer ${l3[0].name} open over your fitted ${l1[0].subcategory.toLowerCase()} for a sharp vertical line.`);
    }
  }

  if (collectText && l2[0]?.subcategory === 'Overshirt' && l3.length === 0) {
    stylingCues.push(`Try cuffing the sleeves once on ${l2[0].name} to keep the silhouette intentional.`);
  }

  proportions = clampScore(proportions);

  // --- 2. Texture, Pattern & Leather Coordination (25%) ---
  let texture = 70;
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
      texture = 90;
      if (collectText) {
        reasons.push('Rich tactile mix across layers keeps the outfit visually elevated.');
      }
    } else if (contrastHits === 1 || distinctTextures.size >= 2) {
      texture = 82;
      if (collectText) {
        reasons.push('Good fabric contrast between garments.');
      }
    } else if (distinctTextures.size === 1) {
      const only = garments[0].texture;
      if (only === 'denim') {
        texture = 68;
        if (collectText) {
          stylingCues.push('Break up denim-on-denim by adding leather footwear or a contrasting belt.');
        }
      } else if (only === 'structured_wool' || only === 'linen') {
        texture = minimalist ? 84 : 76;
        if (collectText) {
          reasons.push('Intentional tonal fabric cohesion.');
        }
      } else {
        texture = 60;
        if (collectText) {
          warnings.push('All items share the same flat texture — adding denim, knitwear, or leather adds depth.');
        }
      }
    }
  }

  const loudCount = garments.filter((g) => LOUD_PATTERNS.has(g.pattern)).length;
  if (loudCount >= 2) {
    texture -= 22;
    if (collectText) {
      warnings.push('Multiple bold patterns compete for attention — swap one for a solid piece.');
    }
  } else if (loudCount === 1) {
    texture += 3;
  }

  // Formal shirt under fleece hoodie/sweatshirt clash
  if (l1[0] && l2[0] && FORMALITY_RANK[l1[0].formality] >= 4 && l2[0].texture === 'fleece_sweat') {
    texture -= 14;
    if (collectText) {
      warnings.push(
        `Texture/style clash: formal ${l1[0].name} layered beneath casual fleece ${l2[0].name}.`,
      );
    }
  }

  // Leather shoe ↔ belt / bag coordination
  if (shoes[0]?.colors[0] && isLeatherItem(shoes[0])) {
    const sLch = hexToLch(shoes[0].colors[0].hex);
    const belts = accessories.filter(isBeltAccessory);
    for (const acc of [...belts, ...bags]) {
      if (!acc.colors[0] || !isLeatherItem(acc)) continue;
      const dE = cachedHexDistance(shoes[0].colors[0].hex, acc.colors[0].hex);
      const aLch = hexToLch(acc.colors[0].hex);
      if (dE <= 18) {
        texture += 5;
        if (collectText) {
          reasons.push(`Matched leather tones between ${shoes[0].subcategory.toLowerCase()} and ${acc.subcategory.toLowerCase()}.`);
        }
      } else if (dE > 26 && (sLch.L < 18 || aLch.L < 18)) {
        texture -= 12;
        if (collectText) {
          warnings.push(
            `Leather mismatch: ${shoes[0].name} and ${acc.name} clash in tone — align black with black or brown with brown.`,
          );
        }
      }
    }
  }

  texture = clampScore(texture);

  // --- 3. Personal Palette & Inter-Garment CIELCh Harmony (25%) ---
  let palette = 72;
  const warmCount = garments.filter((g) => g.colors[0]?.undertone === 'warm').length;
  const coolCount = garments.filter((g) => g.colors[0]?.undertone === 'cool').length;

  if (colorProfile) {
    let greatCount = 0;
    let neutralCount = 0;
    let outsideCount = 0;

    for (const g of garments) {
      const res = evaluatePaletteMatch(g.colors, colorProfile, g.category);
      if (res.tier === 'great_match') greatCount += 1;
      else if (res.tier === 'neutral') neutralCount += 1;
      else if (res.tier === 'outside_palette') outsideCount += 1;
    }

    const totalScored = Math.max(1, garments.length);
    const harmonizedRatio = (greatCount + neutralCount) / totalScored;

    palette = 50 + harmonizedRatio * 34;
    if (neutralCount >= 1 && greatCount >= 1 && greatCount <= 2) {
      palette += 5;
      if (collectText) {
        reasons.push(`Anchored by your ${colorProfile.seasonType} neutrals with a flattering accent color.`);
      }
    } else if (minimalist && neutralCount === garments.length) {
      palette = 88;
      if (collectText) {
        reasons.push(`Clean tonal neutral palette tailored to ${colorProfile.seasonType}.`);
      }
    } else if (outsideCount > 0) {
      palette -= outsideCount * 10;
      if (collectText) {
        warnings.push(
          `${outsideCount} piece${outsideCount === 1 ? '' : 's'} fall slightly outside your ${colorProfile.seasonType} palette — keep off-palette colors farther from your face.`,
        );
      }
    }
  } else {
    if (warmCount > 0 && coolCount === 0) {
      palette = 82;
      if (collectText) {
        reasons.push('Consistent warm undertone harmony across pieces.');
      }
    } else if (coolCount > 0 && warmCount === 0) {
      palette = 82;
      if (collectText) {
        reasons.push('Consistent cool undertone harmony across pieces.');
      }
    } else if (warmCount > 0 && coolCount > 0) {
      palette = 68;
    }
  }

  // Inter-garment CIELCh harmony (upperVisual vs bottom)
  if (upperVisual?.colors[0] && bottom?.colors[0]) {
    const u = hexToLch(upperVisual.colors[0].hex);
    const b = hexToLch(bottom.colors[0].hex);
    const dL = Math.abs(u.L - b.L);
    const dC = Math.abs(u.C - b.C);
    const dH = hueDiff(u.h, b.h);
    const dE = cachedHexDistance(upperVisual.colors[0].hex, bottom.colors[0].hex);

    if (
      u.L < 29 &&
      b.L < 29 &&
      dL < 12 &&
      dE >= 5.5 &&
      dE <= 18 &&
      dH > 25 &&
      !minimalist &&
      !relaxedAllowed
    ) {
      palette -= 14;
      if (collectText) {
        warnings.push(
          `Near-miss dark clash: ${upperVisual.name} and ${bottom.name} sit too close in depth — add contrast with a lighter layer or swap bottoms.`,
        );
      }
    } else if (dH <= 22 && dL >= 12 && dL <= 42) {
      palette += 5;
      if (collectText) {
        reasons.push('Cohesive tonal harmony with clean lightness separation.');
      }
    } else if (dH <= 18 && dL < 8 && !isNeutralChroma(u)) {
      palette -= 6;
    } else if (dH >= 22 && dH <= 58 && !isNeutralChroma(u) && !isNeutralChroma(b)) {
      palette += 4;
    } else if (dH >= 150 && dH <= 210 && u.C < 50 && b.C < 50) {
      palette += 4;
    } else if (isNeutralChroma(u) !== isNeutralChroma(b)) {
      palette += 3;
    }

    if (!isNeutralChroma(u) && !isNeutralChroma(b) && dC > 38) {
      palette -= 8;
      if (collectText) {
        warnings.push('Strong saturation clash between top and bottom — anchor one with a muted neutral.');
      }
    }

    // Personal value-contrast alignment using ColorProfile.contrast
    if (colorProfile) {
      if (colorProfile.contrast === 'low') {
        if (dL <= 32) {
          palette += 4;
        } else if (dL >= 58) {
          palette -= 5;
        }
      } else if (colorProfile.contrast === 'high') {
        if (dL >= 36) {
          palette += 4;
        } else if (dL <= 14 && !isNeutralChroma(u)) {
          palette -= 4;
        }
      } else if (dL >= 15 && dL <= 45) {
        palette += 3;
      }
    }
  }

  // Sandwich Method echo bonus
  if (hasSandwichMatch(garments)) {
    palette += 5;
    if (collectText) {
      stylingCues.unshift('Echoing your footwear tone up top frames the silhouette cleanly.');
    }
  }

  palette = clampScore(palette);

  // --- 4. Season & Formality Cohesion (15%) ---
  let cohesion = 82;
  if (targetSeason) {
    const offSeason = garments.filter((g) => !g.seasons.includes(targetSeason));
    if (offSeason.length > 0) {
      cohesion -= offSeason.length * 16;
      if (collectText) {
        warnings.push(
          `${offSeason[0].name} isn't tagged for ${targetSeason} — consider a more season-appropriate swap.`,
        );
      }
    } else {
      cohesion += 6;
    }

    if ((targetSeason === 'autumn' || targetSeason === 'winter') && shoes.some(isOpenShoe)) {
      cohesion -= 26;
      if (collectText) {
        warnings.push(`Open footwear is too cold for ${targetSeason} — swap for closed shoes or boots.`);
      }
    }
  }

  const ranks = garments.map((g) => FORMALITY_RANK[g.formality]);
  const spread = Math.max(...ranks) - Math.min(...ranks);

  if (spread >= 3) {
    cohesion -= 28;
    if (collectText) {
      warnings.push('Strong formality clash (e.g. loungewear mixed with formal tailoring).');
    }
  } else if (spread === 2) {
    cohesion -= smartCasual ? 4 : 12;
  } else if (spread === 0) {
    cohesion += 6;
  }

  if (smartCasual && getDominantOccasion(garments) === 'smart_casual') {
    cohesion += 4;
  }

  cohesion = clampScore(cohesion);

  const total = clampScore(
    proportions * 0.35 + texture * 0.25 + palette * 0.25 + cohesion * 0.15,
  );

  return {
    total,
    proportions,
    texture,
    palette,
    cohesion,
    isBaggyOnBaggy,
    reasons,
    warnings,
    stylingCues,
    missingSlots,
  };
}

/** Zero-allocation numeric fast-path sharing the exact scoring math of `scoreOutfit`. */
export function scoreOutfitNumeric(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[] = ['classic_balanced'],
  targetSeason?: Season,
): { total: number; isBaggyOnBaggy: boolean } {
  const res = evaluateOutfitCore(garments, colorProfile, stylePreferences, targetSeason, false);
  return { total: res.total, isBaggyOnBaggy: res.isBaggyOnBaggy };
}

/**
 * Deterministic 3-layer personal styling scorer (100% offline).
 * Weights: Proportions & Physics 35% • Texture & Leather 25% • Palette & Harmony 25% • Season & Formality 15%
 */
export function scoreOutfit(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[] = ['classic_balanced'],
  targetSeason?: Season,
): OutfitScoreBreakdown {
  const core = evaluateOutfitCore(garments, colorProfile, stylePreferences, targetSeason, true);
  const { bottoms, l1, l2 } = pickByLayer(garments);
  const upperMain = l2[0] ?? l1[0] ?? null;
  const bottom = bottoms[0] ?? null;

  const uniqueCues = Array.from(new Set(core.stylingCues)).slice(0, 3);
  if (uniqueCues.length === 0 && bottom && upperMain) {
    uniqueCues.push(
      `Keep accessories minimal and let the contrast between ${upperMain.subcategory.toLowerCase()} and ${bottom.subcategory.toLowerCase()} lead.`,
    );
  }

  return {
    total: core.total,
    proportions: core.proportions,
    texture: core.texture,
    palette: core.palette,
    cohesion: core.cohesion,
    reasons: Array.from(new Set(core.reasons)).slice(0, 3),
    warnings: Array.from(new Set(core.warnings)).slice(0, 3),
    stylingCues: uniqueCues,
    isBaggyOnBaggy: core.isBaggyOnBaggy,
    exceedsColorLimit: false,
    mainColorCount: countDistinctMainColors(garments),
    missingSlots: core.missingSlots,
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
  let h = (seed + 1) * 2654435761;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 1597334677) >>> 0;
  }
  return (h % 1000) / 1000;
}

function buildWearMap(plannedDays: PlannedDay[]): {
  lastWornDaysAgo: Map<string, number>;
  wearCounts: Map<string, number>;
} {
  const lastWornDaysAgo = new Map<string, number>();
  const wearCounts = new Map<string, number>();
  if (plannedDays.length === 0) return { lastWornDaysAgo, wearCounts };

  const now = Date.now();
  for (const day of plannedDays) {
    if (day.status !== 'worn') continue;
    const ts = Date.parse(day.date);
    const daysAgo = Number.isNaN(ts) ? 999 : Math.max(0, Math.round((now - ts) / 86_400_000));
    for (const id of new Set(day.garmentIds)) {
      wearCounts.set(id, (wearCounts.get(id) ?? 0) + 1);
      const prev = lastWornDaysAgo.get(id);
      if (prev === undefined || daysAgo < prev) lastWornDaysAgo.set(id, daysAgo);
    }
  }
  return { lastWornDaysAgo, wearCounts };
}

export interface GenerateSuggestionsOptions {
  season: Season;
  occasion?: Formality | 'all';
  anchorGarmentId?: string;
  colorProfile: ColorProfile | null;
  stylePreferences: StylePreference[];
  personalStyle?: PersonalStyleProfile | null;
  plannedDays?: PlannedDay[];
  dismissedSignatures?: Set<string>;
  seed?: number;
  limit?: number;
  /** When true (e.g. rainy weather), borrow all-season outerwear if needed and attach a coat/jacket to every candidate look. */
  requireOuterwear?: boolean;
}

/**
 * Generates ranked, season-aware 3-layer outfits using:
 * 1. Whole-closet stratified sampling (no 10-item truncation ceiling)
 * 2. Active Stage 2 footwear + optional bag + at most 1 matching accessory
 * 3. Gentle wear-history rotation (cool down last 2 days, nudge unworn pieces)
 * 4. Maximal Marginal Relevance (MMR) diversity selection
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
    plannedDays = [],
    dismissedSignatures = new Set<string>(),
    seed = 0,
    limit = 8,
    requireOuterwear = false,
  } = options;

  const relaxedAllowed = stylePreferences.includes('streetwear_relaxed');
  const usePersonalStyle =
    stylePreferences.includes('personal_style') &&
    Boolean(personalStyle && personalStyle.totalDecisions > 0);
  const active = garments.filter((g) => g.isActive && g.seasons.includes(season));
  if (active.length === 0) return [];

  const allActive = garments.filter((g) => g.isActive);
  const anchorItem = anchorGarmentId
    ? allActive.find((g) => g.id === anchorGarmentId) ?? null
    : null;
  const seasonalLayers = pickByLayer(active);
  const { l1, l2, dresses, bags, accessories } = seasonalLayers;
  let l3 = seasonalLayers.l3;
  let bottoms = seasonalLayers.bottoms;
  let shoes = seasonalLayers.shoes;

  // Borrow all-season outerwear on rainy days when none are tagged for the target season
  if (requireOuterwear && l3.length === 0) {
    l3 = allActive.filter((g) => g.category === 'outerwear');
  }

  // Prefer closed shoes in autumn/winter when available
  if (season === 'autumn' || season === 'winter') {
    const closed = shoes.filter((s) => !isOpenShoe(s));
    if (closed.length > 0) shoes = closed;
  }

  // Borrow all-season long pants when none are tagged for the target season
  if (bottoms.length === 0) {
    const fallbackPants = allActive.filter((g) => {
      if (g.category !== 'pants') return false;
      if (season === 'winter' && g.texture === 'linen') return false;
      return true;
    });
    if (fallbackPants.length > 0) {
      bottoms = fallbackPants;
    } else if (season !== 'winter') {
      bottoms = allActive.filter((g) => g.category === 'shorts_skirts');
    }
  }

  // Borrow all-season closed shoes when none are tagged for the target season
  if (shoes.length === 0) {
    shoes = allActive.filter((g) => {
      if (g.category !== 'shoes') return false;
      if (season === 'winter' || season === 'autumn') {
        return !isOpenShoe(g);
      }
      return true;
    });
  }

  const { lastWornDaysAgo, wearCounts } = buildWearMap(plannedDays);

  const rotate = <T,>(arr: T[], step = 3): T[] => {
    if (arr.length <= 1 || seed === 0) return arr;
    const off = (seed * step) % arr.length;
    return [...arr.slice(off), ...arr.slice(0, off)];
  };

  const byFreshness = (a: GarmentItem, b: GarmentItem) => {
    if (wearCounts.size > 0) {
      const wa = wearCounts.get(a.id) ?? 0;
      const wb = wearCounts.get(b.id) ?? 0;
      if (wa !== wb) return wa - wb;
    }
    return seededNoise(a.id, seed) - seededNoise(b.id, seed);
  };

  const orderedL1 = rotate([...l1].sort(byFreshness));
  const orderedL2 = rotate([...l2].sort(byFreshness));
  const orderedL3 = rotate([...l3].sort(byFreshness));
  const orderedBot = rotate([...bottoms].sort(byFreshness), 1);

  // Stage 1: Whole-closet stratified core look sampling
  const coreLooks: GarmentItem[][] = [];
  const coreCap = 240;

  if (anchorItem) {
    // Anchored mode: ensure the anchor item appears in every candidate look
    const isBottomAnchor = anchorItem.category === 'pants' || anchorItem.category === 'shorts_skirts';
    const isDressAnchor = anchorItem.category === 'dresses';
    const isShoeAnchor = anchorItem.category === 'shoes';
    const isMidAnchor = anchorItem.category === 'mid_layers';
    const isOuterAnchor = anchorItem.category === 'outerwear';
    const isBaseAnchor = anchorItem.category === 'tshirts_tops' || anchorItem.category === 'shirts';

    if (isDressAnchor) {
      if (requireOuterwear && orderedL3.length > 0) {
        for (const o of orderedL3.slice(0, 6)) coreLooks.push([anchorItem, o]);
      } else {
        coreLooks.push([anchorItem]);
        for (const o of orderedL3.slice(0, 6)) coreLooks.push([anchorItem, o]);
        for (const m of orderedL2.slice(0, 4)) coreLooks.push([anchorItem, m]);
      }
    } else if (isBottomAnchor && (orderedL1.length > 0 || orderedL2.length > 0)) {
      const upperPool = orderedL1.length > 0 ? orderedL1 : orderedL2;
      for (let i = 0; i < upperPool.length && coreLooks.length < 80; i++) {
        const base = upperPool[i];
        const mid =
          season !== 'summer' && orderedL2.length > 0 && base.category !== 'mid_layers'
            ? orderedL2[i % orderedL2.length]
            : null;
        const outer =
          (season === 'winter' || requireOuterwear) && orderedL3.length > 0
            ? orderedL3[i % orderedL3.length]
            : null;
        coreLooks.push([base, mid, outer, anchorItem].filter((x): x is GarmentItem => Boolean(x)));
        if (!requireOuterwear && season === 'autumn' && orderedL3.length > 0 && i % 2 === 0) {
          coreLooks.push([base, orderedL3[i % orderedL3.length], anchorItem]);
        }
      }
    } else if (orderedBot.length > 0) {
      const basePool = isBaseAnchor ? [anchorItem] : orderedL1.length > 0 ? orderedL1 : [null];
      for (let bi = 0; bi < orderedBot.length && coreLooks.length < 120; bi++) {
        const bot = orderedBot[bi];
        for (let ti = 0; ti < basePool.length && coreLooks.length < 120; ti++) {
          const base = basePool[ti];
          const mid = isMidAnchor
            ? anchorItem
            : season === 'winter' && orderedL2.length > 0
              ? orderedL2[(bi + ti) % orderedL2.length]
              : season === 'autumn' && orderedL2.length > 0 && (bi + ti) % 2 === 0
                ? orderedL2[(bi + ti) % orderedL2.length]
                : null;
          const outer = isOuterAnchor
            ? anchorItem
            : (season === 'winter' || requireOuterwear) && orderedL3.length > 0
              ? orderedL3[(bi + ti) % orderedL3.length]
              : null;
          const combo = [base, mid, outer, bot, isShoeAnchor ? anchorItem : null].filter(
            (x): x is GarmentItem => Boolean(x),
          );
          if (combo.length >= 2) coreLooks.push(combo);
        }
      }
    }
  } else {
    if (orderedBot.length > 0 && (orderedL1.length > 0 || orderedL2.length > 0)) {
      const topPool = orderedL1.length > 0 ? orderedL1 : orderedL2;
      const useSeparateBase = orderedL1.length > 0;
      const perTopQuota = Math.max(
        2,
        Math.floor(coreCap / Math.max(1, topPool.length + dresses.length)),
      );
      for (let ti = 0; ti < topPool.length; ti++) {
        const top = topPool[ti];
        let added = 0;
        for (let bi = 0; bi < orderedBot.length && added < perTopQuota; bi++) {
          const bot = orderedBot[(ti + bi) % orderedBot.length];
          const pickMid = !useSeparateBase
            ? null
            : season === 'summer' || orderedL2.length === 0
              ? null
              : season === 'winter'
                ? orderedL2[(ti + bi + seed) % orderedL2.length]
                : (bi + seed) % 2 === 0
                  ? orderedL2[(ti + bi + seed) % orderedL2.length]
                  : null;
          const pickOuter =
            orderedL3.length === 0
              ? null
              : requireOuterwear
                ? orderedL3[(ti + bi + seed) % orderedL3.length]
                : season === 'summer'
                  ? null
                  : season === 'winter'
                    ? orderedL3[(ti + bi + seed) % orderedL3.length]
                    : (ti + bi + seed) % 3 === 0
                      ? orderedL3[(ti + bi + seed) % orderedL3.length]
                      : null;
          const core = [top, pickMid, pickOuter, bot].filter(
            (x): x is GarmentItem => Boolean(x),
          );
          if (core.length >= 2) {
            coreLooks.push(core);
            added += 1;
          }
        }
      }

      // On compact closets, also include unlayered + outer/mid variations so classic pairs surface
      if (active.length <= 16) {
        for (const top of orderedL1.slice(0, 6)) {
          for (const bot of orderedBot.slice(0, 4)) {
            if (!(requireOuterwear && orderedL3.length > 0)) {
              coreLooks.push([top, bot]);
              for (const mid of orderedL2.slice(0, 3)) {
                coreLooks.push([top, mid, bot]);
              }
            }
            for (const outer of orderedL3.slice(0, 2)) {
              coreLooks.push([top, outer, bot]);
            }
          }
        }
      }
    }

    for (const dress of dresses.slice(0, 8)) {
      if (requireOuterwear && orderedL3.length > 0) {
        coreLooks.push([dress, orderedL3[0]]);
      } else {
        coreLooks.push([dress]);
        if (season !== 'summer' && orderedL3.length > 0) {
          coreLooks.push([dress, orderedL3[0]]);
        }
        if (season !== 'summer' && orderedL2.length > 0) {
          coreLooks.push([dress, orderedL2[0]]);
        }
      }
    }
  }

  // Partial-wardrobe fallback
  if (coreLooks.length === 0 && active.length >= 2) {
    const sorted = [...active].slice(0, 8);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[i].category !== sorted[j].category) {
          const pair = [sorted[i], sorted[j]];
          if (anchorGarmentId && !pair.some((g) => g.id === anchorGarmentId)) continue;
          coreLooks.push(pair);
        }
      }
    }
  }

  // Stage 2: Active Footwear + Optional Bag + At Most 1 Matching Accessory
  const seen = new Set<string>();
  const scored: {
    combo: GarmentItem[];
    sig: string;
    rankValue: number;
    baseTotal: number;
    psAdjustment: number;
    dominantOccasion: Formality;
  }[] = [];

  for (const core of coreLooks) {
    let bestCombo = core;
    let bestNum = scoreOutfitNumeric(core, colorProfile, stylePreferences, season);

    const hasShoeAlready = core.some((g) => g.category === 'shoes');
    if (!hasShoeAlready && shoes.length > 0) {
      let bestShoe: GarmentItem | null = null;
      let bestShoeScore = -1;
      for (const shoe of shoes) {
        const s = scoreOutfitNumeric([...core, shoe], colorProfile, stylePreferences, season);
        if (s.total > bestShoeScore) {
          bestShoeScore = s.total;
          bestShoe = shoe;
        }
      }
      if (bestShoe) {
        bestCombo = [...core, bestShoe];
        bestNum = scoreOutfitNumeric(bestCombo, colorProfile, stylePreferences, season);
      }
    }

    // Add matching bag only if it harmonizes (>= current score)
    if (bags.length > 0 && !bestCombo.some((g) => g.category === 'bags')) {
      let bestBag: GarmentItem | null = null;
      let bestBagTotal = bestNum.total;
      for (const bag of bags) {
        const s = scoreOutfitNumeric([...bestCombo, bag], colorProfile, stylePreferences, season);
        if (s.total >= bestBagTotal) {
          bestBagTotal = s.total;
          bestBag = bag;
        }
      }
      if (bestBag) {
        bestCombo = [...bestCombo, bestBag];
        bestNum = scoreOutfitNumeric(bestCombo, colorProfile, stylePreferences, season);
      }
    }

    // Add at most 1 matching accessory only when it genuinely improves harmony (+1)
    if (accessories.length > 0 && !bestCombo.some((g) => g.category === 'accessories')) {
      for (const acc of accessories) {
        const isScarf = /\bscarf\b/i.test(`${acc.name} ${acc.subcategory}`);
        const isSunglasses = /\bsunglasses\b/i.test(`${acc.name} ${acc.subcategory}`);
        if (isScarf && season === 'summer') continue;
        if (isSunglasses && season === 'winter') continue;
        const s = scoreOutfitNumeric([...bestCombo, acc], colorProfile, stylePreferences, season);
        if (s.total > bestNum.total + 1) {
          bestCombo = [...bestCombo, acc];
          bestNum = s;
          break;
        }
      }
    }

    if (bestCombo.length < 2) continue;
    const sig = outfitSignature(bestCombo);
    if (seen.has(sig) || dismissedSignatures.has(sig)) continue;
    seen.add(sig);

    const dominantOccasion = getDominantOccasion(bestCombo);
    if (occasion !== 'all' && dominantOccasion !== occasion) continue;

    const ps = usePersonalStyle
      ? scoreOutfitWithPersonalStyle(bestCombo, colorProfile, personalStyle)
      : { adjustment: 0, allowsBaggyOnBaggy: false };

    if (bestNum.isBaggyOnBaggy && !relaxedAllowed && !ps.allowsBaggyOnBaggy) continue;

    // Gentle wear-history rotation (cool down last 2 days, quiet boost for unworn items)
    let wearAdj = 0;
    if (wearCounts.size > 0) {
      for (const g of bestCombo) {
        const ago = lastWornDaysAgo.get(g.id);
        if (ago !== undefined && ago <= 2) wearAdj -= 4;
        else if (!wearCounts.has(g.id)) wearAdj += 2;
      }
      wearAdj = Math.max(-10, Math.min(6, wearAdj));
    }

    const noise = seed > 0 ? seededNoise(sig, seed) * 14 : seededNoise(sig, 1) * 1.5;
    scored.push({
      combo: bestCombo,
      sig,
      baseTotal: bestNum.total,
      psAdjustment: ps.adjustment,
      dominantOccasion,
      rankValue: bestNum.total + ps.adjustment + wearAdj + noise,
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

  // Stage 3: MMR diversity selection across core upper/lower garments
  const pool = [...scored];
  const picked: { entry: (typeof scored)[number]; isFreshIdea?: boolean }[] = [];
  const usedCounts = new Map<string, number>();

  while (picked.length < mainTarget && pool.length > 0) {
    let bestIdx = 0;
    let bestVal = -Infinity;
    const scanLimit = Math.min(pool.length, 80);
    for (let i = 0; i < scanLimit; i++) {
      const cand = pool[i];
      let overlapPenalty = 0;
      for (const g of cand.combo) {
        if (g.category === 'shoes' || g.category === 'bags' || g.category === 'accessories') continue;
        const used = usedCounts.get(g.id) ?? 0;
        const weight = g.category === 'pants' || g.category === 'shorts_skirts' ? 2.5 : 8;
        overlapPenalty += used * weight;
      }
      const val = cand.rankValue - overlapPenalty;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    const chosen = pool.splice(bestIdx, 1)[0];
    if (!chosen) break;
    picked.push({ entry: chosen });
    for (const g of chosen.combo) {
      usedCounts.set(g.id, (usedCounts.get(g.id) ?? 0) + 1);
    }
  }

  // Pick exploration candidates: strong baseline quality, lowest Personal Style affinity
  if (exploreSlots > 0) {
    const pickedSigs = new Set(picked.map((p) => p.entry.sig));
    const explorationPool = scored
      .filter((s) => !pickedSigs.has(s.sig) && s.baseTotal >= 60)
      .sort((a, b) => a.psAdjustment - b.psAdjustment || b.baseTotal - a.baseTotal);

    for (const candidate of explorationPool) {
      if (picked.length >= limit) break;
      picked.push({ entry: candidate, isFreshIdea: true });
      pickedSigs.add(candidate.sig);
    }
  }

  // Full detailed score calculation runs ONLY for the final shortlisted outfits
  return picked.map(({ entry, isFreshIdea }) => {
    const sortedGarments = sortByLayer(entry.combo);
    return {
      signature: entry.sig,
      garments: sortedGarments,
      score: scoreOutfit(sortedGarments, colorProfile, stylePreferences, season),
      season,
      occasion: entry.dominantOccasion,
      title: buildOutfitTitle(sortedGarments, season),
      ...(isFreshIdea ? { isFreshIdea: true } : {}),
    };
  });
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
    (a, b) =>
      (order[CATEGORY_MAP[a.category]?.id ?? a.category] ?? 9) -
      (order[CATEGORY_MAP[b.category]?.id ?? b.category] ?? 9),
  );
}
