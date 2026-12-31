import { describe, expect, it } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import { hexDistance } from '../color/cielab';
import { analyzeWardrobeGaps, buildGapHeadline } from './gapEngine';
import { buildGapSearchQuery, buildGapSearchUrls } from './gapVisualSearch';

function makeTop(id: string, name: string): GarmentItem {
  return {
    id,
    name,
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    volumeFit: 'oversized',
    cutLength: 'standard',
    texture: 'chunky_knit',
    pattern: 'solid',
    seasons: ['autumn', 'winter'],
    formality: 'casual',
    colors: [{ hex: '#F2ECE1', name: 'Oatmeal Cream', undertone: 'warm' }],
    isActive: true,
    imageMode: 'offline_cutout',
    originalBlob: new Blob(),
    thumbnailBlob: new Blob(),
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('Wardrobe Gap Simulator (Core-Color-First, max 10)', () => {
  const softAutumn = presetToColorProfile(
    SEASON_12_PRESETS.find((p) => p.seasonType === 'Soft Autumn')!,
    true,
  );

  it('prioritizes Core Colors (including tailored bottoms) over neutrals for a neutral oversized-top closet', () => {
    const closet = [
      makeTop('t1', 'Oversized Oatmeal Knit'),
      makeTop('t2', 'Oversized Sand Sweater'),
      makeTop('t3', 'Oversized Taupe Jumper'),
    ];

    const gaps = analyzeWardrobeGaps(closet, softAutumn, ['classic_balanced'], {
      season: 'autumn',
      limit: 10,
    });

    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.length).toBeLessThanOrEqual(10);

    const topGap = gaps[0];
    expect(topGap.category).toBe('pants');
    expect(['tailored', 'regular']).toContain(topGap.recommendedFit);
    expect(topGap.suggestedColor.source).toBe('best_color');
    expect(topGap.newOutfitsUnlocked).toBeGreaterThan(0);
    expect(topGap.pairsWithIds.length).toBeGreaterThan(0);
    expect(topGap.impactTags.length).toBeGreaterThan(0);

    // Majority should be Core Colors on a mostly neutral closet
    const coreCount = gaps.filter((g) => g.suggestedColor.source === 'best_color').length;
    expect(coreCount).toBeGreaterThanOrEqual(Math.ceil(gaps.length * 0.65));
  });

  it('caps at 10 suggestions, enforces max 2 per category, and avoids repeated colors', () => {
    const gaps = analyzeWardrobeGaps([makeTop('t1', 'Oversized Knit')], softAutumn, ['classic_balanced'], {
      limit: 20, // should still clamp to hard max of 10
    });

    expect(gaps.length).toBeLessThanOrEqual(10);

    // Max 2 per category
    const perCat = new Map<string, number>();
    for (const g of gaps) {
      perCat.set(g.category, (perCat.get(g.category) ?? 0) + 1);
    }
    for (const count of perCat.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }

    // Zero repeated hex colors across the Top 10
    const uniqueHexes = new Set(gaps.map((g) => g.suggestedColor.hex.toUpperCase()));
    expect(uniqueHexes.size).toBe(gaps.length);

    // Every pair should be noticeably distinct (maximin spread on muted Soft Autumn palette)
    for (let i = 0; i < gaps.length; i++) {
      for (let j = i + 1; j < gaps.length; j++) {
        expect(hexDistance(gaps[i].suggestedColor.hex, gaps[j].suggestedColor.hex)).toBeGreaterThanOrEqual(8);
      }
    }
  });

  it('respects hidden gap IDs and automatically backfills the list', () => {
    const initial = analyzeWardrobeGaps([makeTop('t1', 'Oversized Knit')], softAutumn, ['classic_balanced'], {
      limit: 10,
    });
    const hiddenId = initial[0].id;
    const afterHide = analyzeWardrobeGaps([makeTop('t1', 'Oversized Knit')], softAutumn, ['classic_balanced'], {
      hiddenIds: new Set([hiddenId]),
      limit: 10,
    });
    expect(afterHide.some((g) => g.id === hiddenId)).toBe(false);
    expect(afterHide.length).toBe(initial.length);
  });

  it('does not pair virtual pants with dresses or shorts/skirts', () => {
    const dress: GarmentItem = {
      ...makeTop('d1', 'Midi Dress'),
      category: 'dresses',
      subcategory: 'Midi Dress',
    };
    const skirt: GarmentItem = {
      ...makeTop('s1', 'Midi Skirt'),
      category: 'shorts_skirts',
      subcategory: 'Midi Skirt',
    };
    const gaps = analyzeWardrobeGaps([dress, skirt], null, ['classic_balanced'], {
      limit: 10,
    });
    const pantsGap = gaps.find((g) => g.category === 'pants');
    if (pantsGap) {
      expect(pantsGap.pairsWithIds).not.toContain('d1');
      expect(pantsGap.pairsWithIds).not.toContain('s1');
    }
  });

  it('builds clean Google Images and Pinterest visual search URLs with no underscores or na tokens', () => {
    const gaps = analyzeWardrobeGaps([makeTop('t1', 'Oversized Knit')], null, ['classic_balanced']);
    const sample = {
      ...gaps[0],
      recommendedCut: 'na' as const,
      recommendedTexture: 'structured_wool' as const,
      subcategory: 'Overcoat',
      suggestedColor: { hex: '#C4B198', name: 'Light Tan', source: 'neutral' as const },
      recommendedFit: 'relaxed' as const,
    };
    const query = buildGapSearchQuery(sample);
    expect(query).toBe('Light Tan relaxed wool Overcoat flat lay');
    expect(query).not.toContain('_');
    expect(query).not.toMatch(/\bna\b/);

    const urls = buildGapSearchUrls(sample);
    expect(urls.googleImages).toContain('https://www.google.com/search?tbm=isch&q=');
    expect(urls.pinterest).toContain('https://www.pinterest.com/search/pins/?q=');
  });

  it('deduplicates fit adjectives in headlines and avoids womenswear items for menswear-only closets', () => {
    expect(buildGapHeadline('Steel Denim', 'tailored', 'Tailored Trousers')).toBe(
      'Steel Denim Tailored Trousers',
    );
    expect(buildGapHeadline('Deep Olive', 'regular', 'Overshirt')).toBe(
      'Deep Olive Regular Overshirt',
    );

    const menswearCloset = [
      makeTop('m1', 'Grey Wool Overshirt'),
      { ...makeTop('m2', 'Light Blue Oxford Shirt'), category: 'shirts' as const, subcategory: 'Oxford Shirt', volumeFit: 'tailored' as const },
      { ...makeTop('m3', 'Navy Chinos'), category: 'pants' as const, subcategory: 'Chinos', volumeFit: 'regular' as const, cutLength: 'straight' as const },
    ];
    const gaps = analyzeWardrobeGaps(menswearCloset, softAutumn, ['classic_balanced'], { limit: 10 });
    expect(gaps.every((g) => g.category !== 'dresses')).toBe(true);
    expect(gaps.every((g) => !/skirt|blouse|camisole|flats/i.test(g.subcategory))).toBe(true);
  });

  it('prioritizes structural bottoms on severe top-heavy closets, populates unlockedOutfits, and stays fast on 64 items', () => {
    const lightSpring = presetToColorProfile(
      SEASON_12_PRESETS.find((p) => p.seasonType === 'Light Spring')!,
      true,
    );
    const skewedCloset: GarmentItem[] = [
      ...Array.from({ length: 12 }, (_, i) => ({
        ...makeTop(`sh-${i}`, `Oxford Shirt ${i}`),
        category: 'shirts' as const,
        subcategory: 'Oxford Shirt',
        volumeFit: 'tailored' as const,
        texture: 'cotton_jersey' as const,
        colors: [{ hex: '#A7C3DC', name: 'Powder Blue', undertone: 'cool' as const }],
      })),
      {
        ...makeTop('p-only', 'Indigo Jeans'),
        category: 'pants' as const,
        subcategory: 'Jeans',
        volumeFit: 'regular' as const,
        cutLength: 'straight' as const,
        texture: 'denim' as const,
        colors: [{ hex: '#2A3F5B', name: 'Indigo', undertone: 'cool' as const }],
      },
      {
        ...makeTop('shoe-1', 'White Sneakers'),
        category: 'shoes' as const,
        subcategory: 'Sneakers',
        volumeFit: 'regular' as const,
        cutLength: 'na' as const,
        texture: 'smooth_leather' as const,
        colors: [{ hex: '#F2F0EC', name: 'White', undertone: 'neutral' as const }],
      },
    ];

    const skewedGaps = analyzeWardrobeGaps(skewedCloset, softAutumn, ['classic_balanced'], { limit: 10 });
    expect(skewedGaps[0].category).toBe('pants');
    expect(skewedGaps[0].unlockedOutfits?.length ?? 0).toBeGreaterThan(0);

    // Belt should never be ivory/very light pastel on Light Spring
    const beltGap = analyzeWardrobeGaps(skewedCloset, lightSpring, ['classic_balanced'], { limit: 10 }).find(
      (g) => g.subcategory.toLowerCase() === 'belt',
    );
    if (beltGap) {
      expect(beltGap.suggestedColor.hex.toUpperCase()).not.toBe('#FAF6EE');
    }

    // Performance check on 64-item closet
    const largeCloset: GarmentItem[] = Array.from({ length: 64 }, (_, i) => ({
      ...makeTop(`lg-${i}`, `Garment ${i}`),
      category: (['tshirts_tops', 'shirts', 'mid_layers', 'outerwear', 'pants', 'shoes'] as const)[i % 6],
      subcategory: ['T-Shirt', 'Oxford Shirt', 'Crewneck Sweater', 'Overcoat', 'Chinos', 'Sneakers'][i % 6],
      volumeFit: (['fitted', 'tailored', 'regular', 'relaxed'] as const)[i % 4],
      colors: [{ hex: ['#181818', '#FFFFFF', '#363B42', '#1C2A45'][i % 4], name: 'Tone', undertone: 'cool' as const }],
    }));

    const t0 = performance.now();
    const lgGaps = analyzeWardrobeGaps(largeCloset, softAutumn, ['classic_balanced'], { limit: 10 });
    const elapsedMs = performance.now() - t0;
    expect(lgGaps.length).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(150);
  });
});
