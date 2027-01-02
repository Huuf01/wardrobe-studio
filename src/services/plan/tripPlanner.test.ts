// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { GarmentItem } from '../../types/wardrobe';
import { generateTripPlan } from './tripPlanner';

function makeGarment(
  id: string,
  name: string,
  category: GarmentItem['category'],
  formality: GarmentItem['formality'],
  colorHex = '#4F5258',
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
    colors: [{ hex: colorHex, name: 'Neutral', undertone: 'neutral' }],
    isActive: true,
    imageMode: 'original',
    originalBlob: blob,
    thumbnailBlob: blob,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('tripPlanner', () => {
  it('builds a 10-day mixed-occasion trip with a deduplicated capsule packing list', () => {
    const closet = [
      makeGarment('t1', 'White Tee', 'tshirts_tops', 'casual', '#FAF8F4'),
      makeGarment('t2', 'Olive Tee', 'tshirts_tops', 'casual', '#5F6857'),
      makeGarment('t3', 'Navy Shirt', 'shirts', 'business', '#24314B'),
      makeGarment('t4', 'Silk Camisole', 'tshirts_tops', 'formal', '#232325'),
      makeGarment('t5', 'Trail Tee', 'tshirts_tops', 'sport', '#8A5A44'),
      makeGarment('m1', 'Navy Blazer', 'mid_layers', 'business', '#24314B'),
      makeGarment('b1', 'Dark Jeans', 'pants', 'casual', '#24314B'),
      makeGarment('b2', 'Tailored Trousers', 'pants', 'business', '#4F5258'),
      makeGarment('s1', 'Clean Sneakers', 'shoes', 'casual', '#FAF8F4'),
      makeGarment('s2', 'Leather Loafers', 'shoes', 'smart_casual', '#5A3A2E'),
    ];

    const plan = generateTripPlan(closet, null, {
      name: '10-Day Test Trip',
      climate: 'mild',
      occasions: { casual: 6, work: 1, dinner: 1, active: 2 },
    });

    expect(plan.days).toBe(10);
    expect(plan.dayPlans).toHaveLength(10);
    // Packing list must be strictly deduplicated and smaller than 10 separate full outfits (~30 items)
    const packedIds = plan.packingList.map((p) => p.garmentId);
    expect(new Set(packedIds).size).toBe(packedIds.length);
    expect(packedIds.length).toBeLessThan(12);
    expect(plan.packingList.every((p) => !p.packed)).toBe(true);
  });

  it('returns clear warnings when closet is empty', () => {
    const plan = generateTripPlan([], null, {
      name: 'Empty Closet Trip',
      climate: 'warm',
      occasions: { casual: 3, work: 0, dinner: 0, active: 0 },
    });

    expect(plan.days).toBe(3);
    expect(plan.packingList).toHaveLength(0);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });
});
