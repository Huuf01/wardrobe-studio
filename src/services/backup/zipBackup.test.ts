// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllWardrobeData, db, deleteGarment } from '../../db/database';
import { SEASON_12_PRESETS, presetToColorProfile } from '../../data/seasons12';
import { createEmptyPersonalStyle } from '../styling/personalStyleEngine';
import { loadPersonalStyleProfile, savePersonalStyleProfile } from '../styling/storage';
import { exportWardrobeZip, importWardrobeZip } from './zipBackup';
import { vi } from 'vitest';
import type { GarmentItem, Outfit, PlannedDay } from '../../types/wardrobe';

describe('ZIP backup export & import round-trip', () => {
  beforeEach(async () => {
    await clearAllWardrobeData();
  });

  it('exports garments, blobs, and color profile and restores them intact after clear', async () => {
    const sampleBlob = new Blob([new Uint8Array([10, 20, 30, 40])], { type: 'image/webp' });
    const item: GarmentItem = {
      id: 'g-test-1',
      name: 'Muted Sage Knit',
      category: 'mid_layers',
      subcategory: 'Crewneck Sweater',
      volumeFit: 'relaxed',
      cutLength: 'standard',
      texture: 'chunky_knit',
      pattern: 'solid',
      seasons: ['autumn', 'winter'],
      formality: 'casual',
      colors: [{ hex: '#8A9A7B', name: 'Muted Sage', undertone: 'warm' }],
      isActive: true,
      imageMode: 'offline_cutout',
      originalBlob: sampleBlob,
      cutoutBlob: sampleBlob,
      thumbnailBlob: sampleBlob,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };

    const profile = presetToColorProfile(SEASON_12_PRESETS[6], true);
    const outfit: Outfit = {
      id: 'o-test-1',
      name: 'Autumn Sage Look',
      garmentIds: ['g-test-1'],
      seasons: ['autumn'],
      occasion: 'casual',
      stylingNotes: 'Tuck neatly at the waist.',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };

    await db.garments.put(item);
    await db.colorProfiles.put(profile);
    await db.outfits.put(outfit);
    const plannedDay: PlannedDay = {
      date: '2026-12-24',
      outfitId: 'o-test-1',
      outfitName: 'Autumn Sage Look',
      garmentIds: ['g-test-1'],
      status: 'worn',
      updatedAt: 1700000000000,
    };
    await db.plannedDays.put(plannedDay);

    const zipBlob = await exportWardrobeZip();
    expect(zipBlob.size).toBeGreaterThan(0);

    await clearAllWardrobeData();
    expect(await db.garments.count()).toBe(0);
    expect(await db.colorProfiles.get('primary')).toBeUndefined();
    expect(await db.outfits.count()).toBe(0);
    expect(await db.plannedDays.count()).toBe(0);

    const result = await importWardrobeZip(zipBlob);
    expect(result.garmentsImported).toBe(1);
    expect(result.profileImported).toBe(true);

    const restoredDay = await db.plannedDays.get('2026-12-24');
    expect(restoredDay?.outfitName).toBe('Autumn Sage Look');
    expect(restoredDay?.status).toBe('worn');

    const restored = await db.garments.get('g-test-1');
    expect(restored?.name).toBe('Muted Sage Knit');
    expect(restored?.originalBlob.size).toBe(4);
    expect(restored?.cutoutBlob?.size).toBe(4);

    const restoredProfile = await db.colorProfiles.get('primary');
    expect(restoredProfile?.seasonType).toBe('Soft Autumn');
    expect(restoredProfile?.confirmedByUser).toBe(true);

    const restoredOutfit = await db.outfits.get('o-test-1');
    expect(restoredOutfit?.name).toBe('Autumn Sage Look');
    expect(restoredOutfit?.garmentIds).toEqual(['g-test-1']);

    // Deleting a garment removes its orphaned ID from saved outfits
    await deleteGarment('g-test-1');
    const updatedOutfit = await db.outfits.get('o-test-1');
    expect(updatedOutfit?.garmentIds).toEqual([]);
  });

  it('migrates legacy v1 categories (tops, sweaters) when restoring an older ZIP backup', async () => {
    const sampleBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
    const legacyGarment: GarmentItem = {
      id: 'g-legacy-oxford',
      name: 'Legacy White Oxford',
      category: 'tops' as never,
      subcategory: 'Oxford Shirt',
      volumeFit: 'tailored',
      cutLength: 'standard',
      texture: 'cotton_jersey',
      pattern: 'solid',
      seasons: ['spring', 'autumn'],
      formality: 'smart_casual',
      colors: [{ hex: '#F3F2EE', name: 'Soft White', undertone: 'neutral' }],
      isActive: true,
      imageMode: 'offline_cutout',
      originalBlob: sampleBlob,
      thumbnailBlob: sampleBlob,
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    await db.garments.put(legacyGarment);
    const zipBlob = await exportWardrobeZip();
    await clearAllWardrobeData();

    await importWardrobeZip(zipBlob);
    const restored = await db.garments.get('g-legacy-oxford');
    expect(restored?.category).toBe('shirts');
  });

  it('preserves Personal Style profile across ZIP export and import', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    const ps = {
      ...createEmptyPersonalStyle(),
      totalDecisions: 14,
      outfitDecisions: 9,
      gapDecisions: 5,
      weights: { 'tex:leather_suede': { score: 4.5, count: 4 } },
      likedGapIds: ['gap-leather-jacket'],
    };
    savePersonalStyleProfile(ps);

    const zipBlob = await exportWardrobeZip();
    store.clear();
    expect(loadPersonalStyleProfile().totalDecisions).toBe(0);

    await importWardrobeZip(zipBlob);
    const restored = loadPersonalStyleProfile();
    expect(restored.totalDecisions).toBe(14);
    expect(restored.outfitDecisions).toBe(9);
    expect(restored.gapDecisions).toBe(5);
    expect(restored.weights['tex:leather_suede'].score).toBe(4.5);
    expect(restored.likedGapIds).toEqual(['gap-leather-jacket']);

    vi.unstubAllGlobals();
  });
});
