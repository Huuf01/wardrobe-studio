import { describe, expect, it } from 'vitest';
import type { ClothingCategory, GarmentItem } from '../../types/wardrobe';
import { computeCollageLayout } from './collageLayout';

function makeGarment(id: string, category: ClothingCategory, name = id): GarmentItem {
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
    seasons: ['autumn'],
    formality: 'casual',
    colors: [{ hex: '#3B4B6B', name: 'Slate Blue', undertone: 'cool' }],
    isActive: true,
    imageMode: 'original',
    originalBlob: blob,
    thumbnailBlob: blob,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('computeCollageLayout', () => {
  it('centers 1 top full-width with 0 vertical seams', () => {
    const layout = computeCollageLayout([
      makeGarment('tee', 'tshirts_tops'),
      makeGarment('pants', 'pants'),
      makeGarment('shoes', 'shoes'),
    ]);

    const top = layout.layers.find((l) => l.slot === 'base_top');
    const bottom = layout.layers.find((l) => l.slot === 'bottom');
    const shoes = layout.layers.find((l) => l.slot === 'shoes');

    expect(top).toBeDefined();
    expect(top?.clipInset).toBeUndefined();
    expect(top?.layerTag).toBe('L1');
    expect(layout.seams).toHaveLength(0);

    // Bottom sits directly below top with slight waist overlap
    expect(bottom).toBeDefined();
    expect(bottom!.y).toBeLessThan(top!.y + top!.height);
    // Shoes anchored at bottom center overlapping hem
    expect(shoes).toBeDefined();
    expect(shoes!.y).toBeGreaterThan(70);
  });

  it('splits 2 top layers 50/50 vertically with 1 hairline seam at x=50', () => {
    const layout = computeCollageLayout([
      makeGarment('coat', 'outerwear'),
      makeGarment('shirt', 'shirts'),
      makeGarment('jeans', 'pants'),
    ]);

    const outer = layout.layers.find((l) => l.slot === 'outerwear');
    const inner = layout.layers.find((l) => l.slot === 'base_top');

    expect(outer?.clipInset).toEqual([0, 50, 0, 0]);
    expect(inner?.clipInset).toEqual([0, 0, 0, 50]);
    expect(outer?.layerTag).toBe('L3');
    expect(inner?.layerTag).toBe('L1');
    expect(layout.seams).toHaveLength(1);
    expect(layout.seams[0].x).toBe(50);
  });

  it('splits 3 top layers (L3 + L2 + L1) into 3 equal slices with 2 seams', () => {
    const layout = computeCollageLayout([
      makeGarment('coat', 'outerwear'),
      makeGarment('knit', 'mid_layers'),
      makeGarment('tee', 'tshirts_tops'),
      makeGarment('trousers', 'pants'),
    ]);

    const l3 = layout.layers.find((l) => l.slot === 'outerwear');
    const l2 = layout.layers.find((l) => l.slot === 'mid_layers');
    const l1 = layout.layers.find((l) => l.slot === 'base_top');

    expect(l3?.clipInset).toEqual([0, 66.67, 0, 0]);
    expect(l2?.clipInset).toEqual([0, 33.33, 0, 33.33]);
    expect(l1?.clipInset).toEqual([0, 0, 0, 66.67]);
    expect(layout.seams).toHaveLength(2);
    expect(layout.seams[0].x).toBe(38);
    expect(layout.seams[1].x).toBe(62);
  });

  it('layers outerwear left 50% over full-length dress with seam', () => {
    const layout = computeCollageLayout([
      makeGarment('jacket', 'outerwear'),
      makeGarment('dress', 'dresses'),
      makeGarment('boots', 'shoes'),
    ]);

    const dress = layout.layers.find((l) => l.slot === 'dress');
    const outer = layout.layers.find((l) => l.slot === 'outerwear');

    expect(dress).toBeDefined();
    expect(dress?.clipInset).toBeUndefined();
    expect(outer?.clipInset).toEqual([0, 50, 0, 0]);
    expect(outer!.zIndex).toBeGreaterThan(dress!.zIndex);
    expect(layout.seams).toHaveLength(1);
    expect(layout.seams[0].x).toBe(50);
  });

  it('positions bag on right hip and 1–2 accessories in top-left / bottom-left corners', () => {
    const layout = computeCollageLayout([
      makeGarment('shirt', 'shirts'),
      makeGarment('pants', 'pants'),
      makeGarment('bag', 'bags'),
      makeGarment('scarf', 'accessories'),
      makeGarment('belt', 'accessories'),
      makeGarment('hat', 'accessories'), // capped at 2
    ]);

    const bag = layout.layers.find((l) => l.slot === 'bag');
    const accs = layout.layers.filter((l) => l.slot === 'accessory');

    expect(bag).toBeDefined();
    expect(bag!.x).toBeGreaterThan(55);
    expect(accs).toHaveLength(2);
    expect(accs[0].x).toBeLessThan(15);
    expect(accs[0].y).toBeLessThan(15);
    expect(accs[1].x).toBeLessThan(15);
    expect(accs[1].y).toBeGreaterThan(55);
  });

  it('handles partial outfits gracefully (top + shoes only, or empty)', () => {
    const partial = computeCollageLayout([
      makeGarment('sweater', 'mid_layers'),
      makeGarment('loafers', 'shoes'),
    ]);
    expect(partial.layers).toHaveLength(2);
    expect(partial.seams).toHaveLength(0);

    const empty = computeCollageLayout([]);
    expect(empty.layers).toHaveLength(0);
    expect(empty.seams).toHaveLength(0);
  });
});
