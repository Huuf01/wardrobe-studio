import { describe, expect, it } from 'vitest';
import type {
  ClothingCategory,
  CutLength,
  FabricTexture,
  Formality,
  GarmentItem,
  Season,
  VolumeFit,
} from '../../types/wardrobe';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import { analyzeWardrobeGaps } from './gapEngine';
import { generateSeasonalSuggestions } from './rulesEngine';

const PALETTE_SWATCHES = [
  { hex: '#1E2C45', name: 'Deep Navy', undertone: 'cool' as const },
  { hex: '#2F4858', name: 'Petrol Blue', undertone: 'cool' as const },
  { hex: '#5F6857', name: 'Sage Olive', undertone: 'warm' as const },
  { hex: '#EFE5D1', name: 'Ecru Cream', undertone: 'warm' as const },
  { hex: '#5E5347', name: 'Warm Taupe', undertone: 'warm' as const },
  { hex: '#8F3F2B', name: 'Terracotta Rust', undertone: 'warm' as const },
  { hex: '#263445', name: 'Dark Indigo', undertone: 'cool' as const },
  { hex: '#3A3A38', name: 'Charcoal', undertone: 'neutral' as const },
  { hex: '#C7A97B', name: 'Soft Camel', undertone: 'warm' as const },
  { hex: '#6B4226', name: 'Espresso', undertone: 'warm' as const },
];

const ALL_SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const FITS: VolumeFit[] = ['fitted', 'tailored', 'regular', 'relaxed', 'oversized'];
const CUTS: CutLength[] = ['cropped', 'standard', 'long', 'tapered', 'straight', 'wide_leg'];
const TEXTURES: FabricTexture[] = [
  'cotton_jersey',
  'linen',
  'structured_wool',
  'denim',
  'fine_knit',
  'chunky_knit',
  'leather_suede',
  'silk_satin',
];
const FORMALITIES: Formality[] = ['casual', 'smart_casual', 'formal'];

function build100GarmentCloset(): GarmentItem[] {
  const categories: { category: ClothingCategory; sub: string; count: number; seasons: Season[] }[] = [
    { category: 'tshirts_tops', sub: 'T-Shirt', count: 16, seasons: ['spring', 'summer', 'autumn', 'winter'] },
    { category: 'shirts', sub: 'Oxford Shirt', count: 12, seasons: ['spring', 'summer', 'autumn', 'winter'] },
    { category: 'mid_layers', sub: 'Crewneck Sweater', count: 14, seasons: ['spring', 'autumn', 'winter'] },
    { category: 'outerwear', sub: 'Wool Coat', count: 10, seasons: ['spring', 'autumn', 'winter'] },
    { category: 'pants', sub: 'Dress Trousers', count: 16, seasons: ['spring', 'summer', 'autumn', 'winter'] },
    { category: 'shorts_skirts', sub: 'Shorts', count: 6, seasons: ['spring', 'summer'] },
    { category: 'dresses', sub: 'Midi Dress', count: 4, seasons: ['spring', 'summer', 'autumn'] },
    { category: 'shoes', sub: 'Sneakers', count: 10, seasons: ['spring', 'summer', 'autumn', 'winter'] },
    { category: 'bags', sub: 'Tote Bag', count: 6, seasons: ['spring', 'summer', 'autumn', 'winter'] },
    { category: 'accessories', sub: 'Belt', count: 6, seasons: ['spring', 'summer', 'autumn', 'winter'] },
  ];

  const items: GarmentItem[] = [];
  let idx = 0;
  for (const spec of categories) {
    for (let i = 0; i < spec.count; i++) {
      idx += 1;
      const swatch = PALETTE_SWATCHES[idx % PALETTE_SWATCHES.length];
      items.push({
        id: `stress-${idx}`,
        name: `${swatch.name} ${spec.sub} ${idx}`,
        category: spec.category,
        subcategory: spec.sub,
        volumeFit: FITS[idx % FITS.length],
        cutLength: CUTS[idx % CUTS.length],
        texture: TEXTURES[idx % TEXTURES.length],
        pattern: idx % 7 === 0 ? 'striped' : 'solid',
        seasons: spec.seasons,
        formality: FORMALITIES[idx % FORMALITIES.length],
        colors: [swatch],
        isActive: true,
        imageMode: 'offline_cutout',
        originalBlob: new Blob(),
        thumbnailBlob: new Blob(),
        createdAt: idx * 1000,
        updatedAt: idx * 1000,
      });
    }
  }
  return items;
}

describe('100-garment stress & performance benchmarks', () => {
  const closet = build100GarmentCloset();
  const softAutumn = presetToColorProfile(
    SEASON_12_PRESETS.find((p) => p.seasonType === 'Soft Autumn')!,
    true,
  );

  it('builds exactly 100 garments across all layers and categories', () => {
    expect(closet).toHaveLength(100);
  });

  it('generates seasonal outfit suggestions rapidly across all 4 seasons on 100 garments', () => {
    for (const season of ALL_SEASONS) {
      const start = performance.now();
      const results = generateSeasonalSuggestions(closet, {
        season,
        colorProfile: softAutumn,
        stylePreferences: ['classic_balanced'],
        limit: 12,
      });
      const elapsed = performance.now() - start;
      console.info(`[stress] generateSeasonalSuggestions(${season}, 100 items): ${elapsed.toFixed(1)} ms (${results.length} outfits)`);
      expect(results.length).toBeGreaterThan(0);
      expect(elapsed).toBeLessThan(500);
    }
  });

  it('runs wardrobe gap analysis rapidly on 100 garments', () => {
    const start = performance.now();
    const gaps = analyzeWardrobeGaps(closet, softAutumn, ['classic_balanced'], {
      season: 'autumn',
      limit: 10,
    });
    const elapsed = performance.now() - start;
    console.info(`[stress] analyzeWardrobeGaps(100 items): ${elapsed.toFixed(1)} ms (${gaps.length} gaps)`);
    expect(gaps.length).toBeLessThanOrEqual(10);
    expect(elapsed).toBeLessThan(500);
  });
});
