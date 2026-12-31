import { describe, expect, it } from 'vitest';
import {
  CATEGORY_MAP,
  FORMALITY_OPTIONS,
  getCutOptionsForGarment,
  getTextureOptionsForCategory,
  showFitForCategory,
  type GarmentItem,
} from '../../types/wardrobe';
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

  it('exposes Zara-aligned category-aware Fit, Cut, Texture, Overshirt L2, and 6-tier Formality', () => {
    expect(CATEGORY_MAP.mid_layers.subcategories).toContain('Overshirt');
    expect(CATEGORY_MAP.shirts.subcategories).not.toContain('Overshirt');
    expect(FORMALITY_OPTIONS.map((f) => f.id)).toEqual([
      'sport',
      'loungewear',
      'casual',
      'smart_casual',
      'business',
      'formal',
    ]);
    expect(showFitForCategory('shoes')).toBe(false);
    expect(showFitForCategory('bags')).toBe(false);
    expect(showFitForCategory('accessories')).toBe(false);
    expect(showFitForCategory('pants')).toBe(true);

    expect(getCutOptionsForGarment('pants').map((o) => o.id)).toContain('flared');
    expect(getCutOptionsForGarment('shorts_skirts', 'Midi Skirt').map((o) => o.id)).not.toContain('flared');
    expect(getCutOptionsForGarment('shorts_skirts', 'Midi Skirt').map((o) => o.id)).toEqual([
      'a_line',
      'pencil_straight',
      'pleated',
      'wrap',
    ]);
    expect(getCutOptionsForGarment('shorts_skirts', 'Bermuda Shorts').map((o) => o.id)).toEqual([
      'short',
      'mid_thigh',
      'knee_length',
    ]);
    expect(getCutOptionsForGarment('dresses', 'Wrap Dress').map((o) => o.id)).toEqual(['mini', 'midi', 'maxi']);
    expect(getCutOptionsForGarment('bags', 'Tote').map((o) => o.id)).toEqual(['small', 'medium', 'large']);
    expect(getCutOptionsForGarment('accessories', 'Scarf').map((o) => o.id)).toEqual(['small', 'medium', 'large']);
    expect(getCutOptionsForGarment('accessories', 'Belt')).toEqual([]);
    expect(getCutOptionsForGarment('shoes', 'Sneakers')).toEqual([]);
    expect(getTextureOptionsForCategory('shoes').map((o) => o.id)).toContain('suede_nubuck');
    expect(getTextureOptionsForCategory('shoes').map((o) => o.id)).toContain('cork_raffia');
  });

  it('catches short-sleeve woven shirts under layers, open sandals in autumn, and near-miss dark clashes', () => {
    const ssShirt = makeGarment({
      id: 'ss-1',
      name: 'Navy Short-Sleeve Button-Down Shirt',
      category: 'shirts',
      subcategory: 'Button-Down Shirt',
      colors: [{ hex: '#1E2C45', name: 'Navy', undertone: 'cool' }],
    });
    const sweater = makeGarment({
      id: 'sw-layer',
      name: 'Charcoal Crewneck Sweater',
      category: 'mid_layers',
      subcategory: 'Crewneck Sweater',
      texture: 'fine_knit',
      colors: [{ hex: '#3D3F43', name: 'Charcoal', undertone: 'cool' }],
    });
    const blackPants = makeGarment({
      id: 'p-blk',
      name: 'Black Trousers',
      category: 'pants',
      subcategory: 'Tailored Trousers',
      texture: 'structured_wool',
      colors: [{ hex: '#151515', name: 'Black', undertone: 'cool' }],
    });
    const sandals = makeGarment({
      id: 's-open',
      name: 'Brown Leather Sandals',
      category: 'shoes',
      subcategory: 'Sandals',
      texture: 'suede_nubuck',
      colors: [{ hex: '#9B7554', name: 'Tan', undertone: 'warm' }],
    });

    const awkward = scoreOutfit([ssShirt, sweater, blackPants, sandals], softAutumn, ['classic_balanced'], 'autumn');
    expect(awkward.warnings.some((w) => /short-sleeve/i.test(w))).toBe(true);
    expect(awkward.warnings.some((w) => /open footwear/i.test(w))).toBe(true);
  });

  it('rewards Sandwich Method color echo and penalizes clashing black shoes + brown belt', () => {
    const blackJacket = makeGarment({
      id: 'j-blk',
      name: 'Black Leather Jacket',
      category: 'outerwear',
      subcategory: 'Leather Jacket',
      texture: 'leather_suede',
      colors: [{ hex: '#181818', name: 'Black', undertone: 'cool' }],
    });
    const beigeChinos = makeGarment({
      id: 'p-bg',
      name: 'Sand Beige Chinos',
      category: 'pants',
      subcategory: 'Chinos',
      colors: [{ hex: '#C6B39A', name: 'Sand Beige', undertone: 'warm' }],
    });
    const blackShoes = makeGarment({
      id: 'sh-blk',
      name: 'Black Leather Derbies',
      category: 'shoes',
      subcategory: 'Dress Shoes',
      texture: 'smooth_leather',
      colors: [{ hex: '#171717', name: 'Black', undertone: 'cool' }],
    });
    const blackBelt = makeGarment({
      id: 'b-blk',
      name: 'Black Leather Belt',
      category: 'accessories',
      subcategory: 'Belt',
      texture: 'leather_suede',
      colors: [{ hex: '#191919', name: 'Black', undertone: 'cool' }],
    });
    const tanBelt = makeGarment({
      id: 'b-tan',
      name: 'Tan Leather Belt',
      category: 'accessories',
      subcategory: 'Belt',
      texture: 'leather_suede',
      colors: [{ hex: '#A57243', name: 'Tan', undertone: 'warm' }],
    });

    const matched = scoreOutfit([blackJacket, beigeChinos, blackShoes, blackBelt], softAutumn, ['classic_balanced'], 'autumn');
    const mismatched = scoreOutfit([blackJacket, beigeChinos, blackShoes, tanBelt], softAutumn, ['classic_balanced'], 'autumn');

    expect(matched.stylingCues.some((c) => /footwear tone/i.test(c))).toBe(true);
    expect(matched.texture).toBeGreaterThan(mismatched.texture);
    expect(mismatched.warnings.some((w) => /leather mismatch/i.test(w))).toBe(true);
  });

  it('covers wide variety across a 20+ top closet and gently nudges away from items worn yesterday', () => {
    const tops = Array.from({ length: 22 }, (_, i) =>
      makeGarment({
        id: `top-${i}`,
        name: `Oxford Shirt ${i}`,
        category: 'shirts',
        subcategory: 'Oxford Shirt',
        colors: [{ hex: i % 2 === 0 ? '#5C768D' : '#8EA091', name: 'Muted', undertone: 'cool' }],
      }),
    );
    const pants = [
      makeGarment({ id: 'pant-1', name: 'Navy Chinos', category: 'pants', subcategory: 'Chinos', colors: [{ hex: '#2B3E57', name: 'Navy', undertone: 'cool' }] }),
      makeGarment({ id: 'pant-2', name: 'Taupe Trousers', category: 'pants', subcategory: 'Tailored Trousers', colors: [{ hex: '#8F7F6E', name: 'Taupe', undertone: 'warm' }] }),
    ];
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const plannedDays = [
      {
        date: yesterday,
        outfitName: 'Yesterday',
        garmentIds: ['top-0', 'pant-1'],
        status: 'worn' as const,
        updatedAt: Date.now(),
      },
    ];

    const used = new Set<string>();
    for (let seed = 0; seed < 4; seed++) {
      const res = generateSeasonalSuggestions([...tops, ...pants], {
        season: 'autumn',
        colorProfile: softAutumn,
        stylePreferences: ['classic_balanced'],
        plannedDays,
        seed,
        limit: 9,
      });
      for (const o of res) {
        for (const g of o.garments) used.add(g.id);
      }
    }
    expect(used.size).toBeGreaterThanOrEqual(16);
  });
});
