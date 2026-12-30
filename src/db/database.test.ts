// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addGarment,
  addOutfit,
  clearAllWardrobeData,
  db,
  deleteGarment,
  getActiveGarmentBlob,
  migrateOvershirtsToMidLayers,
  savePlannedDay,
} from './database';
import { exportWardrobeZip, importWardrobeZip } from '../services/backup/zipBackup';
import type { GarmentItem } from '../types/wardrobe';

function makeGarment(id: string): GarmentItem {
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
  return {
    id,
    name: `Item ${id}`,
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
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

describe('database integrity & tombstones', () => {
  beforeEach(async () => {
    await db.garments.clear();
    await db.colorProfiles.clear();
    await db.outfits.clear();
    await db.plannedDays.clear();
    await db.tombstones.clear();
  });

  it('deleteGarment prunes outfits & plannedDays and records a tombstone', async () => {
    await addGarment(makeGarment('g1'));
    await addGarment(makeGarment('g2'));
    await addOutfit({
      id: 'o1',
      name: 'Look 1',
      garmentIds: ['g1', 'g2'],
      seasons: ['autumn'],
      occasion: 'casual',
      stylingNotes: '',
      createdAt: 1000,
      updatedAt: 1000,
    });
    await savePlannedDay({
      date: '2026-12-25',
      outfitName: 'Look 1',
      garmentIds: ['g1', 'g2'],
      status: 'planned',
      updatedAt: 1000,
    });

    await deleteGarment('g1');

    expect(await db.garments.get('g1')).toBeUndefined();
    expect((await db.tombstones.get('g1'))?.kind).toBe('garment');
    expect((await db.outfits.get('o1'))?.garmentIds).toEqual(['g2']);
    expect((await db.plannedDays.get('2026-12-25'))?.garmentIds).toEqual(['g2']);
  });

  it('clearAllWardrobeData records tombstones for garments, outfits, and plannedDays', async () => {
    await addGarment(makeGarment('g1'));
    await addOutfit({
      id: 'o1',
      name: 'Look 1',
      garmentIds: ['g1'],
      seasons: ['autumn'],
      occasion: 'casual',
      stylingNotes: '',
      createdAt: 1000,
      updatedAt: 1000,
    });
    await savePlannedDay({
      date: '2026-12-26',
      outfitName: 'Look 1',
      garmentIds: ['g1'],
      status: 'planned',
      updatedAt: 1000,
    });

    await clearAllWardrobeData();

    expect(await db.garments.count()).toBe(0);
    expect(await db.outfits.count()).toBe(0);
    expect(await db.plannedDays.count()).toBe(0);
    expect((await db.tombstones.get('g1'))?.kind).toBe('garment');
    expect((await db.tombstones.get('o1'))?.kind).toBe('outfit');
    expect((await db.tombstones.get('2026-12-26'))?.kind).toBe('plannedDay');
  });

  it('importWardrobeZip clears tombstones for restored items', async () => {
    await addGarment(makeGarment('g1'));
    const zip = await exportWardrobeZip();

    await clearAllWardrobeData();
    expect(await db.tombstones.get('g1')).toBeDefined();

    await importWardrobeZip(zip);
    expect(await db.garments.get('g1')).toBeDefined();
    expect(await db.tombstones.get('g1')).toBeUndefined();
  });

  it('migrateOvershirtsToMidLayers moves overshirts/shackets to mid_layers and leaves regular shirts intact', async () => {
    await addGarment({ ...makeGarment('o1'), category: 'shirts', subcategory: 'Overshirt', name: 'Grey Wool Overshirt' });
    await addGarment({ ...makeGarment('o2'), category: 'shirts', subcategory: 'Flannel Shirt', name: 'Olive Shacket' });
    await addGarment({ ...makeGarment('s1'), category: 'shirts', subcategory: 'Oxford Shirt', name: 'White Oxford Shirt' });

    const moved = await migrateOvershirtsToMidLayers();
    expect(moved).toBe(2);
    expect((await db.garments.get('o1'))?.category).toBe('mid_layers');
    expect((await db.garments.get('o1'))?.subcategory).toBe('Overshirt');
    expect((await db.garments.get('o2'))?.category).toBe('mid_layers');
    expect((await db.garments.get('s1'))?.category).toBe('shirts');
  });

  it('getActiveGarmentBlob falls back to thumbnailBlob before originalBlob when aiFlatlayBlob is missing', () => {
    const orig = new Blob(['orig'], { type: 'image/webp' });
    const thumb = new Blob(['thumb'], { type: 'image/webp' });
    const item: GarmentItem = {
      ...makeGarment('fb1'),
      imageMode: 'ai_flatlay',
      aiFlatlayBlob: undefined,
      originalBlob: orig,
      thumbnailBlob: thumb,
    };
    expect(getActiveGarmentBlob(item)).toBe(thumb);
  });
});
