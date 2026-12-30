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
});
