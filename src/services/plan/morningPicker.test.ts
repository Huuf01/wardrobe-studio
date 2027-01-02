// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { GarmentItem, PlannedDay } from '../../types/wardrobe';
import { pickMorningOutfits, shouldShowMorningOverlay } from './morningPicker';

function makeGarment(
  id: string,
  name: string,
  category: GarmentItem['category'],
  formality: GarmentItem['formality'] = 'casual',
  colorHex = '#FAF8F4',
): GarmentItem {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
  return {
    id,
    name,
    category,
    subcategory: name,
    volumeFit: 'regular',
    cutLength: 'standard',
    texture: 'cotton_jersey',
    pattern: 'solid',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality,
    colors: [{ hex: colorHex, name: 'Test', undertone: 'neutral' }],
    isActive: true,
    imageMode: 'original',
    originalBlob: blob,
    thumbnailBlob: blob,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('morningPicker', () => {
  it('shows overlay strictly before 12:00 noon once per day when unlogged', () => {
    const morning = new Date('2027-01-03T08:30:00');
    const noon = new Date('2027-01-03T12:00:00');
    const afternoon = new Date('2027-01-03T15:00:00');

    expect(
      shouldShowMorningOverlay({
        now: morning,
        onboardingCompleted: true,
        garmentsCount: 5,
        todayPlanned: false,
        dismissedDate: null,
      }),
    ).toBe(true);

    expect(
      shouldShowMorningOverlay({
        now: noon,
        onboardingCompleted: true,
        garmentsCount: 5,
        todayPlanned: false,
        dismissedDate: null,
      }),
    ).toBe(false);

    expect(
      shouldShowMorningOverlay({
        now: afternoon,
        onboardingCompleted: true,
        garmentsCount: 5,
        todayPlanned: false,
        dismissedDate: null,
      }),
    ).toBe(false);

    expect(
      shouldShowMorningOverlay({
        now: morning,
        onboardingCompleted: true,
        garmentsCount: 5,
        todayPlanned: false,
        dismissedDate: '2027-01-03',
      }),
    ).toBe(false);

    expect(
      shouldShowMorningOverlay({
        now: morning,
        onboardingCompleted: true,
        garmentsCount: 5,
        todayPlanned: true,
        dismissedDate: null,
      }),
    ).toBe(false);
  });

  it('deprioritizes garments worn in the last 3 days', () => {
    const garments = [
      makeGarment('top-old', 'Yesterday White Tee', 'tshirts_tops', 'casual', '#FFFFFF'),
      makeGarment('top-fresh', 'Fresh Navy Tee', 'tshirts_tops', 'casual', '#24314B'),
      makeGarment('bot-1', 'Beige Chinos', 'pants', 'casual', '#C6B9A6'),
      makeGarment('shoe-1', 'White Sneakers', 'shoes', 'casual', '#FAF8F4'),
    ];
    const plannedDays: PlannedDay[] = [
      {
        date: '2027-01-02',
        outfitName: 'Yesterday',
        garmentIds: ['top-old', 'bot-1', 'shoe-1'],
        status: 'worn',
        updatedAt: 1000,
      },
    ];

    const picks = pickMorningOutfits(garments, plannedDays, null, ['classic_balanced'], {
      todayStr: '2027-01-03',
      formality: 'casual',
      weatherCondition: 'mild',
      tempMaxC: 18,
    });

    expect(picks.length).toBeGreaterThanOrEqual(2);
    expect(picks[0].garments.some((g) => g.id === 'top-fresh')).toBe(true);
  });

  it('includes outerwear on rainy mornings when the closet contains a coat or jacket', () => {
    const garments = [
      makeGarment('coat-1', 'Trench Coat', 'outerwear', 'casual', '#24314B'),
      makeGarment('top-1', 'White Tee', 'tshirts_tops', 'casual', '#FAF8F4'),
      makeGarment('bot-1', 'Beige Chinos', 'pants', 'casual', '#C6B9A6'),
      makeGarment('shoe-1', 'Chelsea Boots', 'shoes', 'casual', '#232325'),
    ];

    const picks = pickMorningOutfits(garments, [], null, ['classic_balanced'], {
      todayStr: '2027-01-03',
      formality: 'casual',
      weatherCondition: 'rainy',
      tempMaxC: 13,
    });

    expect(picks.length).toBeGreaterThan(0);
    for (const p of picks) {
      expect(p.garments.some((g) => g.category === 'outerwear')).toBe(true);
    }
  });
});
