import type { GarmentItem } from '../../types/wardrobe';

export type CollageSlot =
  | 'outerwear'
  | 'mid_layers'
  | 'base_top'
  | 'dress'
  | 'bottom'
  | 'shoes'
  | 'bag'
  | 'accessory';

export interface CollageLayerItem {
  garment: GarmentItem;
  slot: CollageSlot;
  /** Left position in percent (0..100) of the 3:4 collage container */
  x: number;
  /** Top position in percent (0..100) of the 3:4 collage container */
  y: number;
  /** Width in percent (0..100) */
  width: number;
  /** Height in percent (0..100) */
  height: number;
  /** Back-to-front stacking order */
  zIndex: number;
  /** Optional CSS clip-path inset percentages: [top, right, bottom, left] */
  clipInset?: [number, number, number, number];
  /** Optional L3/L2/L1 layer badge */
  layerTag?: 'L3' | 'L2' | 'L1';
}

export interface CollageSeam {
  /** Horizontal center position in percent (0..100) */
  x: number;
  /** Top start position in percent (0..100) */
  y: number;
  /** Seam height in percent (0..100) */
  height: number;
}

export interface CollageLayout {
  layers: CollageLayerItem[];
  seams: CollageSeam[];
}

/**
 * Pure deterministic 2D Split-Layer "paper-doll" layout engine for a 3:4 portrait card.
 * Shared verbatim by both `<OutfitCollage />` (DOM) and `exportLookbookPng()` (Canvas).
 */
export function computeCollageLayout(garments: GarmentItem[]): CollageLayout {
  let outerwear: GarmentItem | undefined;
  let midLayer: GarmentItem | undefined;
  let baseTop: GarmentItem | undefined;
  let dress: GarmentItem | undefined;
  let bottom: GarmentItem | undefined;
  let shoes: GarmentItem | undefined;
  let bag: GarmentItem | undefined;
  const accessories: GarmentItem[] = [];

  for (const g of garments) {
    switch (g.category) {
      case 'outerwear':
        if (!outerwear) outerwear = g;
        break;
      case 'mid_layers':
        if (!midLayer) midLayer = g;
        break;
      case 'tshirts_tops':
      case 'shirts':
        if (!baseTop) baseTop = g;
        break;
      case 'dresses':
        if (!dress) dress = g;
        break;
      case 'pants':
      case 'shorts_skirts':
        if (!bottom) bottom = g;
        break;
      case 'shoes':
        if (!shoes) shoes = g;
        break;
      case 'bags':
        if (!bag) bag = g;
        break;
      case 'accessories':
        if (accessories.length < 2) accessories.push(g);
        break;
    }
  }

  const layers: CollageLayerItem[] = [];
  const seams: CollageSeam[] = [];

  if (dress) {
    // Case A: Dress present — full central body, with optional outerwear/mid-layer over left 50%
    const dressY = shoes ? 7 : 12;
    const dressH = shoes ? 70 : 74;
    layers.push({
      garment: dress,
      slot: 'dress',
      x: 16,
      y: dressY,
      width: 68,
      height: dressH,
      zIndex: 20,
    });

    const outer = outerwear ?? midLayer;
    if (outer) {
      const slot: CollageSlot = outerwear ? 'outerwear' : 'mid_layers';
      const layerTag: 'L3' | 'L2' = outerwear ? 'L3' : 'L2';
      layers.push({
        garment: outer,
        slot,
        x: 16,
        y: dressY,
        width: 68,
        height: 48,
        zIndex: 30,
        clipInset: [0, 50, 0, 0],
        layerTag,
      });
      seams.push({ x: 50, y: dressY + 2, height: 44 });
    }
  } else {
    // Case B: Tops (no dress) — 1 full, 2 vertical 50/50 split, 3 vertical 33.33% split
    const topEntries: {
      garment: GarmentItem;
      slot: 'outerwear' | 'mid_layers' | 'base_top';
      layerTag: 'L3' | 'L2' | 'L1';
    }[] = [];
    if (outerwear) topEntries.push({ garment: outerwear, slot: 'outerwear', layerTag: 'L3' });
    if (midLayer) topEntries.push({ garment: midLayer, slot: 'mid_layers', layerTag: 'L2' });
    if (baseTop) topEntries.push({ garment: baseTop, slot: 'base_top', layerTag: 'L1' });

    const hasTop = topEntries.length > 0;
    const topBox = bottom
      ? { x: 14, y: 5, width: 72, height: 44 }
      : { x: 14, y: shoes ? 14 : 20, width: 72, height: 52 };

    if (topEntries.length === 1) {
      const t = topEntries[0];
      layers.push({
        garment: t.garment,
        slot: t.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 24,
        layerTag: t.layerTag,
      });
    } else if (topEntries.length === 2) {
      const [left, right] = topEntries;
      layers.push({
        garment: left.garment,
        slot: left.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 26,
        clipInset: [0, 50, 0, 0],
        layerTag: left.layerTag,
      });
      layers.push({
        garment: right.garment,
        slot: right.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 24,
        clipInset: [0, 0, 0, 50],
        layerTag: right.layerTag,
      });
      seams.push({ x: 50, y: topBox.y + 3, height: topBox.height - 6 });
    } else if (topEntries.length === 3) {
      const [left, mid, right] = topEntries;
      layers.push({
        garment: left.garment,
        slot: left.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 28,
        clipInset: [0, 66.67, 0, 0],
        layerTag: left.layerTag,
      });
      layers.push({
        garment: mid.garment,
        slot: mid.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 26,
        clipInset: [0, 33.33, 0, 33.33],
        layerTag: mid.layerTag,
      });
      layers.push({
        garment: right.garment,
        slot: right.slot,
        x: topBox.x,
        y: topBox.y,
        width: topBox.width,
        height: topBox.height,
        zIndex: 24,
        clipInset: [0, 0, 0, 66.67],
        layerTag: right.layerTag,
      });
      // Seam coordinates in container % correspond to the 1/3 and 2/3 marks inside topBox
      const seam1 = Number((topBox.x + topBox.width / 3).toFixed(2));
      const seam2 = Number((topBox.x + (topBox.width * 2) / 3).toFixed(2));
      seams.push({ x: seam1, y: topBox.y + 3, height: topBox.height - 6 });
      seams.push({ x: seam2, y: topBox.y + 3, height: topBox.height - 6 });
    }

    if (bottom) {
      layers.push({
        garment: bottom,
        slot: 'bottom',
        x: 18,
        y: hasTop ? 43 : 16,
        width: 64,
        height: shoes ? 42 : 52,
        zIndex: 15,
      });
    }
  }

  if (shoes) {
    const shoesOnly = !dress && !outerwear && !midLayer && !baseTop && !bottom;
    layers.push({
      garment: shoes,
      slot: 'shoes',
      x: 30,
      y: shoesOnly ? 32 : 76,
      width: 40,
      height: shoesOnly ? 36 : 18,
      zIndex: 35,
    });
  }

  if (bag) {
    layers.push({
      garment: bag,
      slot: 'bag',
      x: 63,
      y: 39,
      width: 31,
      height: 28,
      zIndex: 42,
    });
  }

  if (accessories[0]) {
    layers.push({
      garment: accessories[0],
      slot: 'accessory',
      x: 5,
      y: 6,
      width: 22,
      height: 20,
      zIndex: 45,
    });
  }

  if (accessories[1]) {
    layers.push({
      garment: accessories[1],
      slot: 'accessory',
      x: 5,
      y: 66,
      width: 22,
      height: 20,
      zIndex: 45,
    });
  }

  layers.sort((a, b) => a.zIndex - b.zIndex);
  return { layers, seams };
}
