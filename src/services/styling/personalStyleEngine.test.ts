import { describe, expect, it } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import {
  createEmptyPersonalStyle,
  extractGapTraits,
  extractOutfitTraits,
  getPersonalStyleConfidence,
  getPersonalStyleMaturity,
  recordGapFeedback,
  recordOutfitFeedback,
  scoreGapWithPersonalStyle,
  scoreOutfitWithPersonalStyle,
  summarizePersonalStyle,
} from './personalStyleEngine';
import { generateSeasonalSuggestions } from './rulesEngine';
import { analyzeWardrobeGaps, type WardrobeGapRecommendation } from './gapEngine';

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

describe('Personal Style Bayesian learning engine', () => {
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

  const fittedShirt = makeGarment({
    id: 'sh-1',
    name: 'Fitted Oxford Shirt',
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    volumeFit: 'fitted',
    texture: 'cotton_jersey',
    formality: 'smart_casual',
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

  const leatherGap: WardrobeGapRecommendation = {
    id: 'gap-leather-jacket',
    rank: 1,
    category: 'outerwear',
    subcategory: 'Leather Jacket',
    suggestedColor: { hex: '#5E5347', name: 'Warm Taupe', source: 'neutral' },
    recommendedFit: 'regular',
    recommendedCut: 'cropped',
    recommendedTexture: 'leather_suede',
    seasons: ['spring', 'autumn'],
    formality: 'smart_casual',
    newOutfitsUnlocked: 4,
    headline: 'Warm Taupe Regular Leather Jacket',
    rationale: 'Adds rich leather contrast.',
    impactTags: [],
    pairsWithIds: [],
  };

  const chinosGap: WardrobeGapRecommendation = {
    id: 'gap-slim-chinos',
    rank: 2,
    category: 'pants',
    subcategory: 'Chinos',
    suggestedColor: { hex: '#C4B198', name: 'Warm Sand', source: 'neutral' },
    recommendedFit: 'tailored',
    recommendedCut: 'slim',
    recommendedTexture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    newOutfitsUnlocked: 4,
    headline: 'Warm Sand Tailored Chinos',
    rationale: 'Streamlines boxy tops.',
    impactTags: [],
    pairsWithIds: [],
  };

  it('scales confidence smoothly via Bayesian shrinkage n / (n + 10)', () => {
    const empty = createEmptyPersonalStyle();
    expect(getPersonalStyleConfidence(empty)).toBe(0);
    expect(getPersonalStyleMaturity(empty).stage).toBe('learning');

    const ten = { ...empty, totalDecisions: 10 };
    expect(getPersonalStyleConfidence(ten)).toBeCloseTo(0.5, 4);
    expect(getPersonalStyleMaturity(ten).stage).toBe('active');

    const forty = { ...empty, totalDecisions: 40 };
    expect(getPersonalStyleConfidence(forty)).toBeCloseTo(0.8, 4);
    expect(getPersonalStyleMaturity(forty).stage).toBe('refined');
  });

  it('applies outfit feedback weights (save +2, like +1, dislike -1) and learns silhouette override', () => {
    let profile = createEmptyPersonalStyle();
    // Repeatedly like baggy-on-baggy (oversized + wide_leg)
    profile = recordOutfitFeedback(profile, [oversizedSweater, wideJeans], softAutumn, 'like', 's1');
    profile = recordOutfitFeedback(profile, [oversizedSweater, wideJeans], softAutumn, 'like', 's2');
    profile = recordOutfitFeedback(profile, [oversizedSweater, wideJeans], softAutumn, 'save', 's3');

    expect(profile.outfitDecisions).toBe(3);
    expect(profile.weights['sil:oversized_wide'].count).toBe(3);
    expect(profile.weights['sil:oversized_wide'].score).toBe(4.0);

    const scored = scoreOutfitWithPersonalStyle([oversizedSweater, wideJeans], softAutumn, profile);
    expect(scored.allowsBaggyOnBaggy).toBe(true);
    expect(scored.adjustment).toBeGreaterThan(0);

    // Dislike decreases score and removes from liked signatures
    profile = recordOutfitFeedback(profile, [fittedShirt, taperedTrousers], softAutumn, 'like', 's4');
    expect(profile.likedOutfitSignatures).toContain('s4');
    profile = recordOutfitFeedback(profile, [fittedShirt, taperedTrousers], softAutumn, 'dislike', 's4');
    expect(profile.likedOutfitSignatures).not.toContain('s4');
  });

  it('updates ONLY single-garment traits on Gap feedback (never distorts sil:* or layer:* weights)', () => {
    const gapTraits = extractGapTraits(leatherGap);
    expect(gapTraits.some((t) => t.startsWith('sil:'))).toBe(false);
    expect(gapTraits.some((t) => t.startsWith('layer:'))).toBe(false);

    let profile = createEmptyPersonalStyle();
    profile = recordGapFeedback(profile, leatherGap, 'wishlist'); // +1.5
    profile = recordGapFeedback(profile, leatherGap, 'like'); // +0.75
    profile = recordGapFeedback(profile, chinosGap, 'dislike'); // -0.75

    expect(profile.gapDecisions).toBe(3);
    expect(profile.outfitDecisions).toBe(0);
    expect(profile.weights['tex:leather_suede'].score).toBeCloseTo(2.25, 4);
    expect(profile.weights['tex:cotton_jersey'].score).toBeCloseTo(-0.75, 4);
    expect(Object.keys(profile.weights).some((k) => k.startsWith('sil:'))).toBe(false);
    expect(Object.keys(profile.weights).some((k) => k.startsWith('layer:'))).toBe(false);

    expect(scoreGapWithPersonalStyle(leatherGap, profile)).toBeGreaterThan(
      scoreGapWithPersonalStyle(chinosGap, profile),
    );

    const summary = summarizePersonalStyle(profile);
    expect(summary.leansToward.length).toBeGreaterThan(0);
    expect(summary.promptLine).toContain('Leans toward:');
  });

  it('reserves Fresh Idea exploration slots when Personal Style is trained and biases Gap Analysis (up to 10)', () => {
    let profile = createEmptyPersonalStyle();
    for (let i = 0; i < 6; i++) {
      profile = recordOutfitFeedback(profile, [fittedShirt, taperedTrousers], softAutumn, 'like');
      profile = recordGapFeedback(profile, leatherGap, 'like');
    }

    const closet = [
      oversizedSweater,
      wideJeans,
      fittedShirt,
      taperedTrousers,
      makeGarment({ id: 'sh-2', name: 'White Tee', category: 'tshirts_tops', subcategory: 'T-Shirt', volumeFit: 'fitted' }),
      makeGarment({ id: 'p-3', name: 'Straight Denim', category: 'pants', subcategory: 'Jeans', volumeFit: 'regular', cutLength: 'straight', texture: 'denim' }),
      makeGarment({ id: 'jk-1', name: 'Wool Coat', category: 'outerwear', subcategory: 'Overcoat', volumeFit: 'relaxed', texture: 'structured_wool' }),
      makeGarment({ id: 'shoe-1', name: 'Brown Loafers', category: 'shoes', subcategory: 'Loafers', texture: 'leather_suede' }),
    ];

    const suggestions = generateSeasonalSuggestions(closet, {
      season: 'autumn',
      colorProfile: softAutumn,
      stylePreferences: ['classic_balanced', 'personal_style'],
      personalStyle: profile,
      limit: 8,
    });
    expect(suggestions.some((s) => s.isFreshIdea)).toBe(true);

    const gaps = analyzeWardrobeGaps(closet, softAutumn, ['classic_balanced', 'personal_style'], {
      limit: 10,
      personalStyle: profile,
    });
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.length).toBeLessThanOrEqual(10);
  });

  it('maps 6-tier dress codes accurately in dominant outfit formality extraction', () => {
    const bizShirt = makeGarment({ id: 'bs-1', name: 'White Dress Shirt', category: 'shirts', subcategory: 'Dress Shirt', formality: 'business' });
    const smartTrousers = makeGarment({ id: 'st-1', name: 'Chinos', category: 'pants', subcategory: 'Chinos', formality: 'smart_casual' });
    const traits = extractOutfitTraits([bizShirt, smartTrousers], softAutumn);
    expect(traits).toContain('form:business');
    expect(traits).not.toContain('form:formal');
  });
});
