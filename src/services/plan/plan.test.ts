import { describe, expect, it } from 'vitest';
import type { GarmentItem, PlannedDay } from '../../types/wardrobe';
import { classifyWeather, weatherToSeason } from './weatherService';
import { computeWearStats, isDateTodayOrPast, pickWeatherOutfits } from './wearStats';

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

describe('Planner weather & wear tracking', () => {
  it('classifies Open-Meteo weather codes cleanly', () => {
    expect(classifyWeather(61, 12, 70).condition).toBe('rainy');
    expect(classifyWeather(3, 5, 10).condition).toBe('cold');
    expect(classifyWeather(0, 26, 5).condition).toBe('warm');
    expect(classifyWeather(2, 16, 15).condition).toBe('mild');
    expect(weatherToSeason('cold', 4)).toBe('winter');
    expect(weatherToSeason('warm', 26)).toBe('summer');
  });

  it('auto-detects today or past dates as worn and future dates as planned', () => {
    expect(isDateTodayOrPast('2026-12-24', '2026-12-24')).toBe(true);
    expect(isDateTodayOrPast('2026-12-20', '2026-12-24')).toBe(true);
    expect(isDateTodayOrPast('2026-12-25', '2026-12-24')).toBe(false);
  });

  it('computes Most Worn, Never Worn, and Closet Utilization strictly from worn days', () => {
    const g1 = makeGarment({ id: 'g1', name: 'Olive Knit' });
    const g2 = makeGarment({ id: 'g2', name: 'Indigo Jeans', category: 'pants', subcategory: 'Jeans' });
    const g3 = makeGarment({ id: 'g3', name: 'Unworn Shirt', category: 'shirts', subcategory: 'Oxford Shirt' });

    const days: PlannedDay[] = [
      { date: '2026-12-20', outfitName: 'Look 1', garmentIds: ['g1', 'g2'], status: 'worn', updatedAt: 1 },
      { date: '2026-12-21', outfitName: 'Look 2', garmentIds: ['g1'], status: 'worn', updatedAt: 2 },
      // Future planned day MUST NOT count toward wear stats
      { date: '2026-12-28', outfitName: 'Future', garmentIds: ['g3'], status: 'planned', updatedAt: 3 },
    ];

    const stats = computeWearStats([g1, g2, g3], days);
    expect(stats.mostWorn?.garment.id).toBe('g1');
    expect(stats.mostWorn?.count).toBe(2);
    expect(stats.neverWorn.map((g) => g.id)).toEqual(['g3']);
    expect(stats.utilizationPct).toBe(67);
    expect(stats.totalWornDays).toBe(2);
  });

  it('excludes open sandals on rainy days in pickWeatherOutfits', () => {
    const top = makeGarment({ id: 't1', name: 'Cotton Tee' });
    const pants = makeGarment({ id: 'p1', name: 'Straight Jeans', category: 'pants', subcategory: 'Jeans' });
    const sandals = makeGarment({ id: 's1', name: 'Leather Sandals', category: 'shoes', subcategory: 'Sandals' });
    const boots = makeGarment({ id: 's2', name: 'Chelsea Boots', category: 'shoes', subcategory: 'Chelsea Boots' });

    const picks = pickWeatherOutfits(
      [top, pants, sandals, boots],
      [],
      'rainy',
      11,
      null,
      ['classic_balanced'],
    );
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.garments.some((g) => g.id === 's1')).toBe(false);
    }
  });

  it('borrows non-linen long pants and closed shoes so cold winter weather picks are complete outfits', () => {
    const jacket = makeGarment({
      id: 'j1',
      name: 'Brown Leather Jacket',
      category: 'outerwear',
      subcategory: 'Leather Jacket',
      seasons: ['autumn', 'winter'],
    });
    const knit = makeGarment({
      id: 'k1',
      name: 'Navy Sweatshirt',
      category: 'mid_layers',
      subcategory: 'Sweatshirt',
      seasons: ['autumn', 'winter'],
    });
    // Pants & shoes are NOT tagged winter — should still be borrowed so outfit is complete
    const chinos = makeGarment({
      id: 'p1',
      name: 'Khaki Chinos',
      category: 'pants',
      subcategory: 'Chinos',
      texture: 'cotton_jersey',
      seasons: ['spring', 'autumn'],
    });
    const linenPants = makeGarment({
      id: 'p2',
      name: 'White Linen Pants',
      category: 'pants',
      subcategory: 'Linen Pants',
      texture: 'linen',
      seasons: ['summer'],
    });
    const shorts = makeGarment({
      id: 'p3',
      name: 'Chino Shorts',
      category: 'shorts_skirts',
      subcategory: 'Chino Shorts',
      seasons: ['summer'],
    });
    const loafers = makeGarment({
      id: 's1',
      name: 'Black Derby Shoes',
      category: 'shoes',
      subcategory: 'Dress Shoes',
      seasons: ['spring', 'autumn'],
    });

    const picks = pickWeatherOutfits(
      [jacket, knit, chinos, linenPants, shorts, loafers],
      [],
      'cold',
      6,
      null,
      ['classic_balanced'],
    );
    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.garments.some((g) => g.category === 'pants')).toBe(true);
      expect(p.garments.some((g) => g.id === 'p2')).toBe(false);
      expect(p.garments.some((g) => g.id === 'p3')).toBe(false);
      expect(p.garments.some((g) => g.category === 'shoes')).toBe(true);
    }
  });
});
