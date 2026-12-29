import { describe, expect, it } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import { generateSeasonalSuggestions, scoreOutfit } from './rulesEngine';

function makeGarment(overrides: Partial<GarmentItem> & { id: string; name: string }): GarmentItem {
  return {
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
    volumeFit: 'regular',
    cutLength: 'standard',
    texture: 'cotton_jersey',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    colors: [{ hex: '#EFE5D1', name: 'Ecru Cream', undertone: 'warm' }],
    isActive: true,
    imageMode: 'offline_cutout',
    originalBlob: new Blob(),
    thumbnailBlob: new Blob(),
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('Deterministic 3-layer styling engine', () => {
  const softAutumn = presetToColorProfile(
    SEASON_12_PRESETS.find((p) => p.seasonType === 'Soft Autumn')!,
    true,
  );

  const oversizedSweater = makeGarment({
    id: 'sw-1',
    name: 'Oversized Oatmeal Knit',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    volumeFit: 'oversized',
    texture: 'chunky_knit',
    colors: [{ hex: '#F2ECE1', name: 'Oatmeal Cream', undertone: 'warm' }],
  });

  const wideJeans = makeGarment({
    id: 'p-wide',
    name: 'Wide-Leg Indigo Jeans',
    category: 'pants',
    subcategory: 'Jeans',
    volumeFit: 'relaxed',
    cutLength: 'wide_leg',
    texture: 'denim',
    colors: [{ hex: '#263445', name: 'Dark Indigo Denim', undertone: 'cool' }],
  });

  const taperedTrousers = makeGarment({
    id: 'p-tap',
    name: 'Tailored Taupe Trousers',
    category: 'pants',
    subcategory: 'Dress Trousers',
    volumeFit: 'tailored',
    cutLength: 'tapered',
    texture: 'structured_wool',
    formality: 'smart_casual',
    colors: [{ hex: '#5E5347', name: 'Warm Taupe', undertone: 'warm' }],
  });

  const fittedShirt = makeGarment({
    id: 'sh-1',
    name: 'Fitted Oxford Shirt',
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    volumeFit: 'fitted',
    texture: 'cotton_jersey',
    formality: 'smart_casual',
    colors: [{ hex: '#F2ECE1', name: 'Oatmeal Cream', undertone: 'warm' }],
  });

  const tightLeatherJacket = makeGarment({
    id: 'jk-tight',
    name: 'Fitted Leather Jacket',
    category: 'outerwear',
    subcategory: 'Leather Jacket',
    volumeFit: 'fitted',
    texture: 'leather_suede',
    formality: 'smart_casual',
    colors: [{ hex: '#5E5347', name: 'Warm Taupe', undertone: 'warm' }],
  });

  it('penalizes baggy-on-baggy under Classic Balanced and softens it under Streetwear', () => {
    const classic = scoreOutfit([oversizedSweater, wideJeans], softAutumn, ['classic_balanced'], 'autumn');
    expect(classic.isBaggyOnBaggy).toBe(true);
    expect(classic.proportions).toBeLessThan(50);
    expect(classic.warnings.some((w) => /Volume clash/i.test(w))).toBe(true);

    const streetwear = scoreOutfit([oversizedSweater, wideJeans], softAutumn, ['streetwear_relaxed'], 'autumn');
    expect(streetwear.isBaggyOnBaggy).toBe(true);
    expect(streetwear.proportions).toBeGreaterThan(classic.proportions);
  });

  it('rewards balanced proportions, texture contrast, and actionable tucking cues', () => {
    const balanced = scoreOutfit([fittedShirt, wideJeans], softAutumn, ['classic_balanced'], 'autumn');
    expect(balanced.proportions).toBeGreaterThanOrEqual(90);
    expect(balanced.texture).toBeGreaterThanOrEqual(80);
    expect(balanced.stylingCues.some((c) => /tuck/i.test(c))).toBe(true);

    const knitTrousers = scoreOutfit([oversizedSweater, taperedTrousers], softAutumn, ['classic_balanced'], 'autumn');
    expect(knitTrousers.proportions).toBeGreaterThanOrEqual(90);
    expect(knitTrousers.isBaggyOnBaggy).toBe(false);
  });

  it('flags tighter L3 outerwear stacked over oversized L2 mid-layer', () => {
    const stacked = scoreOutfit([tightLeatherJacket, oversizedSweater, taperedTrousers], softAutumn, ['classic_balanced'], 'autumn');
    expect(stacked.warnings.some((w) => /Layering fit issue/i.test(w))).toBe(true);
  });

  it('hides baggy-on-baggy from auto-suggestions under Classic Balanced and allows partial closets', () => {
    const closet = [oversizedSweater, wideJeans, taperedTrousers]; // no shoes or coats
    const classicSuggestions = generateSeasonalSuggestions(closet, {
      season: 'autumn',
      colorProfile: softAutumn,
      stylePreferences: ['classic_balanced'],
    });
    expect(classicSuggestions.length).toBeGreaterThan(0);
    expect(classicSuggestions.every((s) => !s.score.isBaggyOnBaggy)).toBe(true);
    expect(classicSuggestions[0].score.missingSlots).toContain('Shoes');

    const streetSuggestions = generateSeasonalSuggestions(closet, {
      season: 'autumn',
      colorProfile: softAutumn,
      stylePreferences: ['streetwear_relaxed'],
    });
    expect(streetSuggestions.some((s) => s.score.isBaggyOnBaggy)).toBe(true);
  });

  it('applies Hugo Style rules: high-rise proportions, high-low mix, max 3 colors, and monochrome texture contrast', () => {
    const highRiseJeans = makeGarment({
      id: 'p-hr-jeans',
      name: 'High-Rise Indigo Jeans',
      category: 'pants',
      subcategory: 'Jeans',
      volumeFit: 'regular',
      cutLength: 'straight',
      rise: 'high',
      texture: 'denim',
      formality: 'casual',
      colors: [{ hex: '#263445', name: 'Dark Indigo', undertone: 'cool' }],
    });
    const dressShoes = makeGarment({
      id: 'sh-formal',
      name: 'Black Leather Dress Shoes',
      category: 'shoes',
      subcategory: 'Dress Shoes',
      volumeFit: 'regular',
      cutLength: 'na',
      texture: 'leather_suede',
      formality: 'formal',
      colors: [{ hex: '#181818', name: 'Black', undertone: 'neutral' }],
    });

    const highLow = scoreOutfit([fittedShirt, highRiseJeans, dressShoes], softAutumn, ['hugo_style'], 'autumn');
    expect(highLow.exceedsColorLimit).toBe(false);
    expect(highLow.mainColorCount).toBe(3);
    expect(highLow.reasons.some((r) => /High-rise bottom/i.test(r))).toBe(true);
    expect(highLow.reasons.some((r) => /Wrong Shoe Theory|high-low mix/i.test(r))).toBe(true);

    // 4 distinct main colors must be flagged and excluded from auto-suggestions
    const rustTop = makeGarment({
      id: 'top-rust',
      name: 'Rust Cotton Tee',
      category: 'tshirts_tops',
      colors: [{ hex: '#B45432', name: 'Rust', undertone: 'warm' }],
    });
    const oliveCoat = makeGarment({
      id: 'coat-olive',
      name: 'Olive Wool Coat',
      category: 'outerwear',
      subcategory: 'Overcoat',
      volumeFit: 'relaxed',
      texture: 'structured_wool',
      colors: [{ hex: '#5D6648', name: 'Olive', undertone: 'warm' }],
    });
    const fourColor = scoreOutfit([rustTop, highRiseJeans, dressShoes, oliveCoat], softAutumn, ['hugo_style'], 'autumn');
    expect(fourColor.mainColorCount).toBe(4);
    expect(fourColor.exceedsColorLimit).toBe(true);
    expect(fourColor.warnings.some((w) => /max 3/i.test(w))).toBe(true);

    const hugoSuggestions = generateSeasonalSuggestions(
      [rustTop, highRiseJeans, dressShoes, oliveCoat],
      { season: 'autumn', colorProfile: softAutumn, stylePreferences: ['hugo_style'] },
    );
    expect(hugoSuggestions.every((s) => !s.score.exceedsColorLimit)).toBe(true);

    // Monochrome: mixed textures rewarded, identical flat texture penalized
    const monoKnit = makeGarment({
      id: 'mono-knit',
      name: 'Cream Knit Sweater',
      category: 'mid_layers',
      texture: 'chunky_knit',
      colors: [{ hex: '#F2ECE1', name: 'Cream', undertone: 'warm' }],
    });
    const monoWoolPants = makeGarment({
      id: 'mono-wool',
      name: 'Cream Wool Trousers',
      category: 'pants',
      subcategory: 'Dress Trousers',
      volumeFit: 'tailored',
      cutLength: 'tapered',
      rise: 'high',
      texture: 'structured_wool',
      colors: [{ hex: '#F0E9DC', name: 'Cream', undertone: 'warm' }],
    });
    const monoCottonTop = makeGarment({
      id: 'mono-cotton-1',
      name: 'Cream Cotton Tee',
      category: 'tshirts_tops',
      texture: 'cotton_jersey',
      colors: [{ hex: '#F2ECE1', name: 'Cream', undertone: 'warm' }],
    });
    const monoCottonPants = makeGarment({
      id: 'mono-cotton-2',
      name: 'Cream Cotton Pants',
      category: 'pants',
      subcategory: 'Chinos',
      texture: 'cotton_jersey',
      colors: [{ hex: '#F0E9DC', name: 'Cream', undertone: 'warm' }],
    });

    const monoMixed = scoreOutfit([monoKnit, monoWoolPants], softAutumn, ['hugo_style'], 'autumn');
    const monoFlat = scoreOutfit([monoCottonTop, monoCottonPants], softAutumn, ['hugo_style'], 'autumn');
    expect(monoMixed.reasons.some((r) => /Monochrome Hugo Style/i.test(r))).toBe(true);
    expect(monoFlat.warnings.some((w) => /Monochrome outfit lacks texture contrast/i.test(w))).toBe(true);
    expect(monoMixed.texture).toBeGreaterThan(monoFlat.texture);
  });

  it('evaluates all 7 added Hugo Style heuristics accurately', () => {
    const blackTop = makeGarment({
      id: 'hs-black-top',
      name: 'Black Cropped Tee',
      category: 'tshirts_tops',
      volumeFit: 'fitted',
      cutLength: 'cropped',
      texture: 'cotton_jersey',
      colors: [{ hex: '#181818', name: 'Black', undertone: 'neutral' }],
    });
    const longTop = makeGarment({
      id: 'hs-long-top',
      name: 'Longline Cream Shirt',
      category: 'shirts',
      subcategory: 'Oxford Shirt',
      volumeFit: 'regular',
      cutLength: 'long',
      texture: 'cotton_jersey',
      colors: [{ hex: '#F2ECE1', name: 'Cream', undertone: 'warm' }],
    });
    const hrTrousers = makeGarment({
      id: 'hs-hr-trousers',
      name: 'High-Rise Charcoal Wool Trousers',
      category: 'pants',
      subcategory: 'Dress Trousers',
      volumeFit: 'tailored',
      cutLength: 'tapered',
      rise: 'high',
      texture: 'structured_wool',
      formality: 'formal',
      colors: [{ hex: '#3D3F43', name: 'Charcoal', undertone: 'cool' }],
    });
    const cleanSneakers = makeGarment({
      id: 'hs-sneakers',
      name: 'White Minimalist Sneakers',
      category: 'shoes',
      subcategory: 'Sneakers',
      texture: 'leather_suede',
      formality: 'casual',
      colors: [{ hex: '#F5F4F0', name: 'Off-White', undertone: 'neutral' }],
    });
    const blackDressShoes = makeGarment({
      id: 'hs-black-shoes',
      name: 'Black Leather Dress Shoes',
      category: 'shoes',
      subcategory: 'Dress Shoes',
      texture: 'leather_suede',
      formality: 'formal',
      colors: [{ hex: '#1A1A1A', name: 'Black', undertone: 'neutral' }],
    });
    const blackTote = makeGarment({
      id: 'hs-black-tote',
      name: 'Black Leather Tote',
      category: 'bags',
      subcategory: 'Tote',
      texture: 'leather_suede',
      formality: 'smart_casual',
      colors: [{ hex: '#1B1B1B', name: 'Black', undertone: 'neutral' }],
    });
    const cognacLoafers = makeGarment({
      id: 'hs-cognac-loafers',
      name: 'Cognac Penny Loafers',
      category: 'shoes',
      subcategory: 'Loafers',
      texture: 'leather_suede',
      formality: 'smart_casual',
      colors: [{ hex: '#9A562E', name: 'Cognac', undertone: 'warm' }],
    });
    const blueJeans = makeGarment({
      id: 'hs-blue-jeans',
      name: 'High-Rise Blue Jeans',
      category: 'pants',
      subcategory: 'Jeans',
      rise: 'high',
      texture: 'denim',
      formality: 'casual',
      colors: [{ hex: '#3A6094', name: 'Denim Blue', undertone: 'cool' }],
    });
    const woolCoat = makeGarment({
      id: 'hs-wool-coat',
      name: 'Heavy Wool Coat',
      category: 'outerwear',
      subcategory: 'Overcoat',
      volumeFit: 'relaxed',
      texture: 'structured_wool',
      colors: [{ hex: '#3D3F43', name: 'Charcoal', undertone: 'cool' }],
    });
    const linenPants = makeGarment({
      id: 'hs-linen-pants',
      name: 'Airy Linen Pants',
      category: 'pants',
      subcategory: 'Linen Pants',
      texture: 'linen',
      colors: [{ hex: '#F2ECE1', name: 'Cream', undertone: 'warm' }],
    });

    // 1. Third Piece Rule + Sandwich Method + Cropped 1/3–2/3 + Leather Cohesion (matching black)
    const sandwich = scoreOutfit([blackTop, blueJeans, blackDressShoes, blackTote], softAutumn, ['hugo_style'], 'autumn');
    expect(sandwich.reasons.some((r) => /1\/3–2\/3 Rule of Thirds/i.test(r))).toBe(true);
    expect(sandwich.reasons.some((r) => /Sandwich Method/i.test(r))).toBe(true);
    expect(sandwich.reasons.some((r) => /Third Piece Rule/i.test(r))).toBe(true);
    expect(sandwich.reasons.some((r) => /Cohesive leather/i.test(r))).toBe(true);

    // 2. Bare 2-piece gets Third Piece cue; longline untucked top over high-rise warns Rule of Thirds
    const longOverHr = scoreOutfit([longTop, hrTrousers], softAutumn, ['hugo_style'], 'autumn');
    expect(longOverHr.warnings.some((w) => /Rule of Thirds/i.test(w))).toBe(true);
    expect(longOverHr.stylingCues.some((c) => /Third Piece Rule/i.test(c))).toBe(true);

    // 3. Two-way Wrong Shoe Theory: tailored wool trousers + clean sneakers
    const wrongShoe = scoreOutfit([blackTop, hrTrousers, cleanSneakers], softAutumn, ['hugo_style'], 'autumn');
    expect(wrongShoe.reasons.some((r) => /Wrong Shoe Theory/i.test(r))).toBe(true);

    // 4. Leather clash: warm cognac loafers + black leather tote
    const leatherClash = scoreOutfit([cognacLoafers, blackTote], softAutumn, ['hugo_style'], 'autumn');
    expect(leatherClash.warnings.some((w) => /Leather cohesion/i.test(w))).toBe(true);

    // 5. Fabric weight mismatch: heavy wool coat + airy linen pants (no bridge layer)
    const weightClash = scoreOutfit([woolCoat, linenPants], softAutumn, ['hugo_style'], 'autumn');
    expect(weightClash.warnings.some((w) => /Fabric weight mismatch/i.test(w))).toBe(true);

    // 6. 60-30-10 color ratio: 3 saturated accent colors warn
    const redAccent = makeGarment({ id: 'ac-1', name: 'Red Top', colors: [{ hex: '#C82828', name: 'Red', undertone: 'warm' }] });
    const greenAccent = makeGarment({ id: 'ac-2', name: 'Emerald Pants', category: 'pants', colors: [{ hex: '#18864B', name: 'Emerald', undertone: 'cool' }] });
    const blueAccent = makeGarment({ id: 'ac-3', name: 'Cobalt Shoes', category: 'shoes', colors: [{ hex: '#1D4ED8', name: 'Cobalt', undertone: 'cool' }] });
    const busy = scoreOutfit([redAccent, greenAccent, blueAccent], softAutumn, ['hugo_style'], 'autumn');
    expect(busy.warnings.some((w) => /60–30–10/i.test(w))).toBe(true);
  });

  it('includes multiple base tops in suggestions even when bottoms × mids × outers exceeds MAX_RAW', () => {
    const tops = Array.from({ length: 5 }, (_, i) =>
      makeGarment({ id: `t-${i}`, name: `Top ${i}`, category: 'tshirts_tops' }),
    );
    const bottoms = Array.from({ length: 10 }, (_, i) =>
      makeGarment({ id: `b-${i}`, name: `Bottom ${i}`, category: 'pants' }),
    );
    const mids = Array.from({ length: 7 }, (_, i) =>
      makeGarment({ id: `m-${i}`, name: `Mid ${i}`, category: 'mid_layers' }),
    );
    const outers = Array.from({ length: 7 }, (_, i) =>
      makeGarment({ id: `o-${i}`, name: `Outer ${i}`, category: 'outerwear' }),
    );

    const suggestions = generateSeasonalSuggestions([...tops, ...bottoms, ...mids, ...outers], {
      season: 'autumn',
      colorProfile: softAutumn,
      stylePreferences: ['classic_balanced'],
      limit: 12,
    });
    const usedTopIds = new Set(
      suggestions
        .flatMap((s) => s.garments)
        .filter((g) => g.category === 'tshirts_tops')
        .map((g) => g.id),
    );
    expect(usedTopIds.size).toBeGreaterThan(1);
  });
});
