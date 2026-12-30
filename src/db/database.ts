import Dexie, { type Table } from 'dexie';
import {
  migrateLegacyCategory,
  type ColorProfile,
  type GarmentItem,
  type Outfit,
  type PlannedDay,
  type SyncTombstone,
} from '../types/wardrobe';

export class WardrobeStudioDB extends Dexie {
  garments!: Table<GarmentItem, string>;
  colorProfiles!: Table<ColorProfile, string>;
  outfits!: Table<Outfit, string>;
  plannedDays!: Table<PlannedDay, string>;
  tombstones!: Table<SyncTombstone, string>;

  constructor() {
    super('WardrobeStudioDB');
    this.version(1).stores({
      garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
      colorProfiles: 'id',
      outfits: 'id, occasion, createdAt',
    });
    this.version(2)
      .stores({
        garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
        colorProfiles: 'id',
        outfits: 'id, occasion, createdAt',
      })
      .upgrade((tx) =>
        tx
          .table('garments')
          .toCollection()
          .modify((g: { category: string; subcategory?: string }) => {
            g.category = migrateLegacyCategory(g.category, g.subcategory);
          }),
      );
    this.version(3).stores({
      garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
      colorProfiles: 'id',
      outfits: 'id, occasion, createdAt',
      plannedDays: 'date, status, updatedAt',
    });
    this.version(4).stores({
      garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
      colorProfiles: 'id',
      outfits: 'id, occasion, createdAt',
      plannedDays: 'date, status, updatedAt',
      tombstones: 'id, kind, deletedAt',
    });
    this.version(5).stores({
      garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
      colorProfiles: 'id',
      outfits: 'id, occasion, createdAt, *garmentIds',
      plannedDays: 'date, status, updatedAt, *garmentIds',
      tombstones: 'id, kind, deletedAt',
    });
    this.version(6)
      .stores({
        garments: 'id, category, subcategory, volumeFit, texture, formality, isActive, createdAt, updatedAt',
        colorProfiles: 'id',
        outfits: 'id, occasion, createdAt, *garmentIds',
        plannedDays: 'date, status, updatedAt, *garmentIds',
        tombstones: 'id, kind, deletedAt',
      })
      .upgrade((tx) => {
        const now = Date.now();
        return tx
          .table('garments')
          .toCollection()
          .modify((g: { category: string; subcategory?: string; name?: string; updatedAt?: number }) => {
            const sub = (g.subcategory ?? '').toLowerCase();
            const name = g.name ?? '';
            if (g.category === 'shirts' && (sub === 'overshirt' || /\b(overshirt|shacket)\b/i.test(name))) {
              g.category = 'mid_layers';
              g.subcategory = 'Overshirt';
              g.updatedAt = now;
            }
          });
      });
  }
}

export async function migrateOvershirtsToMidLayers(): Promise<number> {
  const now = Date.now();
  const candidates = await db.garments
    .where('category')
    .equals('shirts')
    .filter((g) => {
      const sub = (g.subcategory ?? '').toLowerCase();
      return sub === 'overshirt' || /\b(overshirt|shacket)\b/i.test(g.name ?? '');
    })
    .toArray();
  if (candidates.length === 0) return 0;
  await db.transaction('rw', db.garments, async () => {
    for (const g of candidates) {
      await db.garments.update(g.id, {
        category: 'mid_layers',
        subcategory: 'Overshirt',
        updatedAt: now,
      });
    }
  });
  notifyLocalMutation();
  return candidates.length;
}

export const db = new WardrobeStudioDB();

// Lightweight pub/sub for local mutations so Cloud Sync can schedule debounced delta uploads
let suppressSyncNotifications = false;
const localMutationListeners = new Set<() => void>();

export async function withSyncNotificationsSuppressed<T>(fn: () => Promise<T>): Promise<T> {
  const prev = suppressSyncNotifications;
  suppressSyncNotifications = true;
  try {
    return await fn();
  } finally {
    suppressSyncNotifications = prev;
  }
}

export function subscribeLocalMutations(cb: () => void): () => void {
  localMutationListeners.add(cb);
  return () => {
    localMutationListeners.delete(cb);
  };
}

export function notifyLocalMutation(): void {
  if (suppressSyncNotifications) return;
  for (const cb of localMutationListeners) {
    try {
      cb();
    } catch (err) {
      console.warn('Local mutation listener failed:', err);
    }
  }
}

export async function addGarment(item: GarmentItem): Promise<string> {
  const id = await db.transaction('rw', [db.garments, db.tombstones], async () => {
    await db.tombstones.delete(item.id);
    return db.garments.add(item);
  });
  notifyLocalMutation();
  return id;
}

export async function updateGarment(
  id: string,
  changes: Partial<GarmentItem>,
): Promise<void> {
  await db.garments.update(id, { ...changes, updatedAt: Date.now() });
  notifyLocalMutation();
}

export async function deleteGarment(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.garments, db.outfits, db.plannedDays, db.tombstones],
    async () => {
      const now = Date.now();
      await db.garments.delete(id);
      await db.tombstones.put({ id, kind: 'garment', deletedAt: now });
      const referencingOutfits = await db.outfits
        .where('garmentIds')
        .equals(id)
        .toArray();
      for (const outfit of referencingOutfits) {
        await db.outfits.update(outfit.id, {
          garmentIds: outfit.garmentIds.filter((gid) => gid !== id),
          updatedAt: now,
        });
      }
      const referencingDays = await db.plannedDays
        .where('garmentIds')
        .equals(id)
        .toArray();
      for (const day of referencingDays) {
        await db.plannedDays.update(day.date, {
          garmentIds: day.garmentIds.filter((gid) => gid !== id),
          updatedAt: now,
        });
      }
    },
  );
  notifyLocalMutation();
}

export async function saveColorProfile(profile: ColorProfile): Promise<void> {
  await db.colorProfiles.put({ ...profile, id: 'primary', updatedAt: Date.now() });
  notifyLocalMutation();
}

export async function addOutfit(outfit: Outfit): Promise<string> {
  const id = await db.transaction('rw', [db.outfits, db.tombstones], async () => {
    await db.tombstones.delete(outfit.id);
    return db.outfits.put(outfit);
  });
  notifyLocalMutation();
  return id;
}

export async function updateOutfit(id: string, changes: Partial<Outfit>): Promise<void> {
  await db.outfits.update(id, { ...changes, updatedAt: Date.now() });
  notifyLocalMutation();
}

export async function deleteOutfit(id: string): Promise<void> {
  await db.transaction('rw', [db.outfits, db.tombstones], async () => {
    await db.outfits.delete(id);
    await db.tombstones.put({ id, kind: 'outfit', deletedAt: Date.now() });
  });
  notifyLocalMutation();
}

export async function savePlannedDay(day: PlannedDay): Promise<string> {
  const date = await db.transaction('rw', [db.plannedDays, db.tombstones], async () => {
    await db.tombstones.delete(day.date);
    return db.plannedDays.put({ ...day, updatedAt: Date.now() });
  });
  notifyLocalMutation();
  return date;
}

export async function deletePlannedDay(date: string): Promise<void> {
  await db.transaction('rw', [db.plannedDays, db.tombstones], async () => {
    await db.plannedDays.delete(date);
    await db.tombstones.put({ id: date, kind: 'plannedDay', deletedAt: Date.now() });
  });
  notifyLocalMutation();
}

export async function togglePlannedDayStatus(
  date: string,
  status: 'planned' | 'worn',
): Promise<void> {
  await db.plannedDays.update(date, { status, updatedAt: Date.now() });
  notifyLocalMutation();
}

export async function clearAllWardrobeData(): Promise<void> {
  await db.transaction(
    'rw',
    [db.garments, db.colorProfiles, db.outfits, db.plannedDays, db.tombstones],
    async () => {
      const now = Date.now();
      const [garmentIds, outfitIds, plannedDates] = await Promise.all([
        db.garments.toCollection().primaryKeys(),
        db.outfits.toCollection().primaryKeys(),
        db.plannedDays.toCollection().primaryKeys(),
      ]);
      const tombstones: SyncTombstone[] = [
        ...garmentIds.map((id) => ({ id, kind: 'garment' as const, deletedAt: now })),
        ...outfitIds.map((id) => ({ id, kind: 'outfit' as const, deletedAt: now })),
        ...plannedDates.map((id) => ({ id, kind: 'plannedDay' as const, deletedAt: now })),
      ];
      if (tombstones.length > 0) {
        await db.tombstones.bulkPut(tombstones);
      }
      await db.garments.clear();
      await db.colorProfiles.clear();
      await db.outfits.clear();
      await db.plannedDays.clear();
    },
  );
  notifyLocalMutation();
}

export async function getStorageUsage(): Promise<{ usedBytes: number; quotaBytes: number }> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    const est = await navigator.storage.estimate();
    return {
      usedBytes: est.usage ?? 0,
      quotaBytes: est.quota ?? 0,
    };
  }
  return { usedBytes: 0, quotaBytes: 0 };
}

export function getActiveGarmentBlob(item: GarmentItem): Blob {
  if (item.imageMode === 'ai_flatlay') {
    return item.aiFlatlayBlob ?? item.thumbnailBlob ?? item.originalBlob;
  }
  if (item.imageMode === 'offline_cutout' && item.cutoutBlob) return item.cutoutBlob;
  if (item.imageMode === 'original') return item.originalBlob;
  return item.aiFlatlayBlob ?? item.cutoutBlob ?? item.thumbnailBlob ?? item.originalBlob;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
