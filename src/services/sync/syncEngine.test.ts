// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addGarment,
  addOutfit,
  clearAllWardrobeData,
  db,
  deleteGarment,
  saveColorProfile,
  savePlannedDay,
} from '../../db/database';
import type { ColorProfile, GarmentItem, Outfit, PlannedDay } from '../../types/wardrobe';
import { generateCodeChallenge, generateCodeVerifier } from './pkce';
import { garmentToSyncRecord, planDeltaSync, runCloudSync } from './syncEngine';
import type { CloudSyncAdapter, CloudSyncManifest } from './types';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

class MockCloudAdapter implements CloudSyncAdapter {
  readonly id = 'dropbox' as const;
  readonly label = 'Mock Cloud';
  readonly jsonFiles = new Map<string, string>();
  readonly blobs = new Map<string, Blob>();
  readonly deletedPaths: string[] = [];
  readonly uploadedPaths: string[] = [];

  isConfigured() {
    return true;
  }

  async signIn() {
    return { displayName: 'Mock User', email: 'mock@example.com' };
  }

  async signOut() {}

  async getAccessToken() {
    return 'mock-token';
  }

  async readJson<T>(path: string): Promise<T | null> {
    const raw = this.jsonFiles.get(path);
    return raw ? (JSON.parse(raw) as T) : null;
  }

  async writeJson<T>(path: string, data: T): Promise<void> {
    this.jsonFiles.set(path, JSON.stringify(data));
  }

  async readBlob(path: string): Promise<Blob | null> {
    return this.blobs.get(path) ?? null;
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    this.uploadedPaths.push(path);
    this.blobs.set(path, blob);
  }

  async deleteFile(path: string): Promise<void> {
    this.deletedPaths.push(path);
    this.blobs.delete(path);
    this.jsonFiles.delete(path);
  }
}

function makeGarment(id: string, name: string, updatedAt: number): GarmentItem {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const orig = new Blob([bytes], { type: 'image/webp' });
  const thumb = new Blob([bytes], { type: 'image/webp' });
  return {
    id,
    name,
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    volumeFit: 'regular',
    cutLength: 'standard',
    texture: 'cotton_jersey',
    pattern: 'solid',
    seasons: ['spring', 'autumn'],
    formality: 'smart_casual',
    colors: [{ hex: '#3B4B6B', name: 'Slate Blue', undertone: 'cool' }],
    isActive: true,
    imageMode: 'original',
    originalBlob: orig,
    thumbnailBlob: thumb,
    createdAt: updatedAt,
    updatedAt,
  };
}

function makeOutfit(id: string, name: string, garmentIds: string[], updatedAt: number): Outfit {
  return {
    id,
    name,
    garmentIds,
    seasons: ['autumn'],
    occasion: 'casual',
    stylingNotes: 'Clean everyday outfit',
    createdAt: updatedAt,
    updatedAt,
  };
}

function makeProfile(seasonType: string, updatedAt: number): ColorProfile {
  return {
    id: 'primary',
    seasonType,
    undertone: 'warm',
    contrast: 'medium',
    chroma: 'muted',
    bestColors: [{ hex: '#5F6857', name: 'Sage Olive' }],
    neutrals: [{ hex: '#FAF7F2', name: 'Alabaster' }],
    avoidColors: [{ hex: '#FF00FF', name: 'Neon Magenta' }],
    summary: 'Warm and muted',
    confirmedByUser: true,
    updatedAt,
  };
}

describe('BYOC Cloud Sync engine', () => {
  beforeEach(async () => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    await clearAllWardrobeData();
  });

  it('plans incremental delta upload for only 1 new garment', () => {
    const existing = makeGarment('g-1', 'Existing Shirt', 1000);
    const added = makeGarment('g-2', 'New Jacket', 2000);

    const remote: CloudSyncManifest = {
      schemaVersion: 1,
      updatedAt: 1000,
      garments: [garmentToSyncRecord(existing)],
      outfits: [],
      plannedDays: [],
      colorProfile: null,
      personalStyle: null,
      tombstones: [],
    };

    const plan = planDeltaSync(
      {
        garments: [existing, added],
        outfits: [],
        plannedDays: [],
        colorProfile: null,
        personalStyle: null,
        tombstones: [],
      },
      remote,
      2500,
    );

    expect(plan.uploadGarments).toHaveLength(1);
    expect(plan.uploadGarments[0].item.id).toBe('g-2');
    expect(plan.downloadGarments).toHaveLength(0);
    expect(plan.shouldWriteManifest).toBe(true);
  });

  it('resolves Last-Write-Wins conflicts in both directions', () => {
    const localNewer = makeGarment('g-1', 'Local Updated Name', 3000);
    const remoteOlder = garmentToSyncRecord(makeGarment('g-1', 'Remote Old Name', 2000));

    const localOlder = makeGarment('g-2', 'Local Old Name', 1500);
    const remoteNewer = garmentToSyncRecord(makeGarment('g-2', 'Remote New Name', 4000));

    const remote: CloudSyncManifest = {
      schemaVersion: 1,
      updatedAt: 4000,
      garments: [remoteOlder, remoteNewer],
      outfits: [],
      plannedDays: [],
      colorProfile: null,
      personalStyle: null,
      tombstones: [],
    };

    const plan = planDeltaSync(
      {
        garments: [localNewer, localOlder],
        outfits: [],
        plannedDays: [],
        colorProfile: null,
        personalStyle: null,
        tombstones: [],
      },
      remote,
      5000,
    );

    expect(plan.uploadGarments.map((u) => u.item.id)).toEqual(['g-1']);
    expect(plan.downloadGarments.map((d) => d.record.id)).toEqual(['g-2']);
    expect(plan.mergedManifest.garments.find((g) => g.id === 'g-1')?.name).toBe(
      'Local Updated Name',
    );
    expect(plan.mergedManifest.garments.find((g) => g.id === 'g-2')?.name).toBe(
      'Remote New Name',
    );
  });

  it('syncs Device A -> Cloud -> Device B, propagates deletion tombstones, and excludes AI keys', async () => {
    const cloud = new MockCloudAdapter();

    // Put an AI API key in localStorage to prove it never leaks into cloud manifest
    localStorage.setItem(
      'wardrobe_studio_ai_settings_v1',
      JSON.stringify({ apiKeys: { gemini: 'SECRET_TEST_KEY' } }),
    );

    const g1 = makeGarment('g-1', 'Navy Oxford', 1000);
    const g2 = makeGarment('g-2', 'Olive Chino', 1100);
    const outfit = makeOutfit('o-1', 'Office Casual', ['g-1', 'g-2'], 1200);
    const day: PlannedDay = {
      date: '2026-12-25',
      outfitId: 'o-1',
      outfitName: 'Office Casual',
      garmentIds: ['g-1', 'g-2'],
      status: 'planned',
      updatedAt: 1300,
    };

    // Device A writes data and syncs up
    await addGarment(g1);
    await addGarment(g2);
    await addOutfit(outfit);
    await savePlannedDay(day);
    await saveColorProfile(makeProfile('Soft Autumn', 1400));

    const firstSync = await runCloudSync(cloud);
    expect(firstSync.uploadedGarments).toBe(2);
    expect(firstSync.downloadedGarments).toBe(0);

    // Confirm no AI API keys exist in the uploaded manifest
    const rawManifest = cloud.jsonFiles.get('manifest.json') ?? '';
    expect(rawManifest).not.toContain('SECRET_TEST_KEY');
    expect(rawManifest).not.toContain('apiKeys');
    expect(rawManifest).not.toContain('AISettings');

    // Simulate Device B with a brand-new empty local IndexedDB (no tombstones)
    await db.garments.clear();
    await db.colorProfiles.clear();
    await db.outfits.clear();
    await db.plannedDays.clear();
    await db.tombstones.clear();
    expect(await db.garments.count()).toBe(0);

    const secondSync = await runCloudSync(cloud);
    expect(secondSync.downloadedGarments).toBe(2);
    expect(await db.garments.count()).toBe(2);
    expect(await db.outfits.count()).toBe(1);
    expect(await db.plannedDays.count()).toBe(1);
    expect((await db.colorProfiles.get('primary'))?.seasonType).toBe('Soft Autumn');

    // Delete g-2 on Device B and sync tombstone to Cloud
    await deleteGarment('g-2');
    const deleteSync = await runCloudSync(cloud);
    expect(deleteSync.deletedRemote).toBeGreaterThanOrEqual(1);

    // Re-sync simulating another device that still has g-2 locally (older updatedAt)
    await db.garments.put(g2);
    await db.tombstones.clear();
    const propagateSync = await runCloudSync(cloud);
    expect(propagateSync.deletedLocal).toBeGreaterThanOrEqual(1);
    expect(await db.garments.get('g-2')).toBeUndefined();
  });

  it('generates valid base64url PKCE verifier and SHA-256 challenge', async () => {
    const verifier = generateCodeVerifier();
    const challenge = await generateCodeChallenge(verifier);

    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(challenge).not.toBe(verifier);
    expect(challenge).not.toMatch(/[=+/]/);
  });

  it('writes manifest.json before deleting obsolete remote blobs and preserves in-flight tombstones', async () => {
    const callOrder: string[] = [];
    const cloud = new MockCloudAdapter();
    const origWriteJson = cloud.writeJson.bind(cloud);
    const origDeleteFile = cloud.deleteFile.bind(cloud);
    const origReadJson = cloud.readJson.bind(cloud);

    cloud.writeJson = async <T,>(path: string, data: T) => {
      callOrder.push(`writeJson:${path}`);
      return origWriteJson(path, data);
    };
    cloud.deleteFile = async (path: string) => {
      callOrder.push(`deleteFile:${path}`);
      return origDeleteFile(path);
    };

    const g1 = makeGarment('g-race', 'Race Test Shirt', 1000);
    await addGarment(g1);
    await runCloudSync(cloud);
    callOrder.length = 0;

    // Delete locally and inject an in-flight tombstone during readJson
    await deleteGarment('g-race');
    cloud.readJson = async <T,>(path: string) => {
      const res = await origReadJson<T>(path);
      await db.tombstones.put({ id: 'g-inflight', kind: 'garment', deletedAt: 999999 });
      return res;
    };

    await runCloudSync(cloud);

    const manifestIdx = callOrder.indexOf('writeJson:manifest.json');
    const firstDeleteIdx = callOrder.findIndex((c) => c.startsWith('deleteFile:'));
    expect(manifestIdx).toBeGreaterThanOrEqual(0);
    expect(firstDeleteIdx).toBeGreaterThan(manifestIdx);
    expect(await db.tombstones.get('g-inflight')).toBeDefined();
  });
});
