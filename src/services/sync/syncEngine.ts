import { db, withSyncNotificationsSuppressed } from '../../db/database';
import type {
  ColorProfile,
  GarmentItem,
  Outfit,
  PlannedDay,
  SyncTombstone,
} from '../../types/wardrobe';
import type { PersonalStyleProfile } from '../styling/personalStyleEngine';
import {
  loadPersonalStyleProfile,
  savePersonalStyleProfile,
} from '../styling/storage';
import { updateSyncSession } from './tokenStore';
import type {
  CloudSyncAdapter,
  CloudSyncManifest,
  GarmentBlobPaths,
  GarmentSyncRecord,
  SyncResult,
} from './types';

const MANIFEST_PATH = 'manifest.json';
const TOMBSTONE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export interface LocalSyncSnapshot {
  garments: GarmentItem[];
  outfits: Outfit[];
  plannedDays: PlannedDay[];
  colorProfile: ColorProfile | null;
  personalStyle: PersonalStyleProfile | null;
  tombstones: SyncTombstone[];
}

export interface DeltaSyncPlan {
  uploadGarments: {
    item: GarmentItem;
    record: GarmentSyncRecord;
    uploadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[];
  }[];
  downloadGarments: {
    record: GarmentSyncRecord;
    downloadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[];
    existingLocal?: GarmentItem;
  }[];
  deleteLocalGarments: string[];
  deleteLocalOutfits: string[];
  deleteLocalPlannedDays: string[];
  putLocalOutfits: Outfit[];
  putLocalPlannedDays: PlannedDay[];
  putLocalColorProfile: ColorProfile | null;
  putLocalPersonalStyle: PersonalStyleProfile | null;
  deleteRemoteBlobs: string[];
  mergedManifest: CloudSyncManifest;
  shouldWriteManifest: boolean;
}

function extFromBlob(blob: Blob | undefined): string {
  const mime = typeof blob?.type === 'string' ? blob.type : '';
  if (mime.includes('png')) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  return 'webp';
}

export function buildBlobPathsForGarment(item: GarmentItem): GarmentBlobPaths {
  const paths: GarmentBlobPaths = {
    original: `blobs/${item.id}-original.${extFromBlob(item.originalBlob)}`,
    thumbnail: `blobs/${item.id}-thumb.${extFromBlob(item.thumbnailBlob)}`,
  };
  if (item.cutoutBlob) {
    paths.cutout = `blobs/${item.id}-cutout.${extFromBlob(item.cutoutBlob)}`;
  }
  if (item.aiFlatlayBlob) {
    paths.aiFlatlay = `blobs/${item.id}-flatlay.${extFromBlob(item.aiFlatlayBlob)}`;
  }
  return paths;
}

export function garmentToSyncRecord(item: GarmentItem): GarmentSyncRecord {
  const { originalBlob, cutoutBlob, aiFlatlayBlob, thumbnailBlob, ...meta } = item;
  void originalBlob;
  void cutoutBlob;
  void aiFlatlayBlob;
  void thumbnailBlob;
  return {
    ...meta,
    blobs: buildBlobPathsForGarment(item),
    blobUpdatedAt: item.updatedAt,
  };
}

function collectBlobPaths(paths: GarmentBlobPaths | undefined): string[] {
  if (!paths) return [];
  return [paths.original, paths.cutout, paths.aiFlatlay, paths.thumbnail].filter(
    (p): p is string => Boolean(p),
  );
}

function tombstoneKey(kind: SyncTombstone['kind'], id: string): string {
  return `${kind}:${id}`;
}

export function planDeltaSync(
  local: LocalSyncSnapshot,
  remote: CloudSyncManifest | null,
  now: number = Date.now(),
): DeltaSyncPlan {
  // 1. Merge tombstones (max deletedAt per kind+id)
  const tombstoneMap = new Map<string, SyncTombstone>();
  for (const t of local.tombstones) {
    const k = tombstoneKey(t.kind, t.id);
    const prev = tombstoneMap.get(k);
    if (!prev || t.deletedAt > prev.deletedAt) tombstoneMap.set(k, t);
  }
  for (const t of remote?.tombstones ?? []) {
    const k = tombstoneKey(t.kind, t.id);
    const prev = tombstoneMap.get(k);
    if (!prev || t.deletedAt > prev.deletedAt) tombstoneMap.set(k, t);
  }

  let manifestChanged = !remote;

  // 2. Garments delta
  const localGarmentMap = new Map(local.garments.map((g) => [g.id, g]));
  const remoteGarmentMap = new Map((remote?.garments ?? []).map((g) => [g.id, g]));
  const allGarmentIds = new Set([...localGarmentMap.keys(), ...remoteGarmentMap.keys()]);

  const uploadGarments: DeltaSyncPlan['uploadGarments'] = [];
  const downloadGarments: DeltaSyncPlan['downloadGarments'] = [];
  const deleteLocalGarments: string[] = [];
  const deleteRemoteBlobs: string[] = [];
  const mergedGarments: GarmentSyncRecord[] = [];

  for (const id of allGarmentIds) {
    const lg = localGarmentMap.get(id);
    const rg = remoteGarmentMap.get(id);
    const tomb = tombstoneMap.get(tombstoneKey('garment', id));
    const latestUpdatedAt = Math.max(lg?.updatedAt ?? -1, rg?.updatedAt ?? -1);

    if (tomb && tomb.deletedAt >= latestUpdatedAt) {
      if (lg) deleteLocalGarments.push(id);
      if (rg) {
        deleteRemoteBlobs.push(...collectBlobPaths(rg.blobs));
        manifestChanged = true;
      }
      continue;
    }

    if (lg && !rg) {
      const record = garmentToSyncRecord(lg);
      const uploadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[] = [
        'original',
        'thumbnail',
      ];
      if (lg.cutoutBlob) uploadSlots.push('cutout');
      if (lg.aiFlatlayBlob) uploadSlots.push('aiFlatlay');
      uploadGarments.push({ item: lg, record, uploadSlots });
      mergedGarments.push(record);
      manifestChanged = true;
      continue;
    }

    if (!lg && rg) {
      const downloadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[] = [];
      if (rg.blobs.original) downloadSlots.push('original');
      if (rg.blobs.thumbnail) downloadSlots.push('thumbnail');
      if (rg.blobs.cutout) downloadSlots.push('cutout');
      if (rg.blobs.aiFlatlay) downloadSlots.push('aiFlatlay');
      downloadGarments.push({ record: rg, downloadSlots });
      mergedGarments.push(rg);
      continue;
    }

    if (lg && rg) {
      if (lg.updatedAt > rg.updatedAt) {
        const record = garmentToSyncRecord(lg);
        const uploadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[] = [];

        // Only upload blobs that are new, changed path, or updated since last remote snapshot
        if (
          !rg.blobs.original ||
          rg.blobs.original !== record.blobs.original ||
          rg.blobUpdatedAt < lg.updatedAt
        ) {
          uploadSlots.push('original');
        }
        if (lg.cutoutBlob && (!rg.blobs.cutout || rg.blobUpdatedAt < lg.updatedAt)) {
          uploadSlots.push('cutout');
        }
        if (lg.aiFlatlayBlob && (!rg.blobs.aiFlatlay || rg.blobUpdatedAt < lg.updatedAt)) {
          uploadSlots.push('aiFlatlay');
        }
        if (!rg.blobs.thumbnail || rg.blobUpdatedAt < lg.updatedAt) {
          uploadSlots.push('thumbnail');
        }

        // Remove obsolete remote blobs if replaced/cleared
        const nextBlobSet = new Set(collectBlobPaths(record.blobs));
        for (const oldPath of collectBlobPaths(rg.blobs)) {
          if (!nextBlobSet.has(oldPath)) {
            deleteRemoteBlobs.push(oldPath);
          }
        }

        uploadGarments.push({ item: lg, record, uploadSlots });
        mergedGarments.push(record);
        manifestChanged = true;
      } else if (rg.updatedAt > lg.updatedAt) {
        const downloadSlots: ('original' | 'cutout' | 'aiFlatlay' | 'thumbnail')[] = [];
        // Skip re-downloading blobs when only metadata changed (blobUpdatedAt <= local updatedAt)
        const blobsChanged = rg.blobUpdatedAt > lg.updatedAt;
        if (rg.blobs.original && (!lg.originalBlob || blobsChanged)) {
          downloadSlots.push('original');
        }
        if (rg.blobs.thumbnail && (!lg.thumbnailBlob || blobsChanged)) {
          downloadSlots.push('thumbnail');
        }
        if (rg.blobs.cutout && (!lg.cutoutBlob || blobsChanged)) {
          downloadSlots.push('cutout');
        }
        if (rg.blobs.aiFlatlay && (!lg.aiFlatlayBlob || blobsChanged)) {
          downloadSlots.push('aiFlatlay');
        }
        downloadGarments.push({ record: rg, downloadSlots, existingLocal: lg });
        mergedGarments.push(rg);
      } else {
        mergedGarments.push(rg);
      }
    }
  }

  // 3. Outfits delta
  const localOutfitMap = new Map(local.outfits.map((o) => [o.id, o]));
  const remoteOutfitMap = new Map((remote?.outfits ?? []).map((o) => [o.id, o]));
  const allOutfitIds = new Set([...localOutfitMap.keys(), ...remoteOutfitMap.keys()]);

  const putLocalOutfits: Outfit[] = [];
  const deleteLocalOutfits: string[] = [];
  const mergedOutfits: Outfit[] = [];

  for (const id of allOutfitIds) {
    const lo = localOutfitMap.get(id);
    const ro = remoteOutfitMap.get(id);
    const tomb = tombstoneMap.get(tombstoneKey('outfit', id));
    const latestUpdatedAt = Math.max(lo?.updatedAt ?? -1, ro?.updatedAt ?? -1);

    if (tomb && tomb.deletedAt >= latestUpdatedAt) {
      if (lo) deleteLocalOutfits.push(id);
      if (ro) manifestChanged = true;
      continue;
    }

    if (lo && !ro) {
      mergedOutfits.push(lo);
      manifestChanged = true;
    } else if (!lo && ro) {
      putLocalOutfits.push(ro);
      mergedOutfits.push(ro);
    } else if (lo && ro) {
      if (lo.updatedAt > ro.updatedAt) {
        mergedOutfits.push(lo);
        manifestChanged = true;
      } else if (ro.updatedAt > lo.updatedAt) {
        putLocalOutfits.push(ro);
        mergedOutfits.push(ro);
      } else {
        mergedOutfits.push(ro);
      }
    }
  }

  // 4. PlannedDays delta
  const localDayMap = new Map(local.plannedDays.map((d) => [d.date, d]));
  const remoteDayMap = new Map((remote?.plannedDays ?? []).map((d) => [d.date, d]));
  const allDates = new Set([...localDayMap.keys(), ...remoteDayMap.keys()]);

  const putLocalPlannedDays: PlannedDay[] = [];
  const deleteLocalPlannedDays: string[] = [];
  const mergedPlannedDays: PlannedDay[] = [];

  for (const date of allDates) {
    const ld = localDayMap.get(date);
    const rd = remoteDayMap.get(date);
    const tomb = tombstoneMap.get(tombstoneKey('plannedDay', date));
    const latestUpdatedAt = Math.max(ld?.updatedAt ?? -1, rd?.updatedAt ?? -1);

    if (tomb && tomb.deletedAt >= latestUpdatedAt) {
      if (ld) deleteLocalPlannedDays.push(date);
      if (rd) manifestChanged = true;
      continue;
    }

    if (ld && !rd) {
      mergedPlannedDays.push(ld);
      manifestChanged = true;
    } else if (!ld && rd) {
      putLocalPlannedDays.push(rd);
      mergedPlannedDays.push(rd);
    } else if (ld && rd) {
      if (ld.updatedAt > rd.updatedAt) {
        mergedPlannedDays.push(ld);
        manifestChanged = true;
      } else if (rd.updatedAt > ld.updatedAt) {
        putLocalPlannedDays.push(rd);
        mergedPlannedDays.push(rd);
      } else {
        mergedPlannedDays.push(rd);
      }
    }
  }

  // 5. ColorProfile LWW
  let mergedColorProfile: ColorProfile | null = null;
  let putLocalColorProfile: ColorProfile | null = null;
  const lc = local.colorProfile;
  const rc = remote?.colorProfile ?? null;

  if (lc && !rc) {
    mergedColorProfile = lc;
    manifestChanged = true;
  } else if (!lc && rc) {
    mergedColorProfile = rc;
    putLocalColorProfile = rc;
  } else if (lc && rc) {
    if (lc.updatedAt > rc.updatedAt) {
      mergedColorProfile = lc;
      manifestChanged = true;
    } else if (rc.updatedAt > lc.updatedAt) {
      mergedColorProfile = rc;
      putLocalColorProfile = rc;
    } else {
      mergedColorProfile = rc;
    }
  }

  // 6. PersonalStyleProfile LWW
  let mergedPersonalStyle: PersonalStyleProfile | null = null;
  let putLocalPersonalStyle: PersonalStyleProfile | null = null;
  const ls = local.personalStyle;
  const rs = remote?.personalStyle ?? null;

  if (ls && !rs) {
    mergedPersonalStyle = ls;
    manifestChanged = true;
  } else if (!ls && rs) {
    mergedPersonalStyle = rs;
    putLocalPersonalStyle = rs;
  } else if (ls && rs) {
    if (ls.updatedAt > rs.updatedAt) {
      mergedPersonalStyle = ls;
      manifestChanged = true;
    } else if (rs.updatedAt > ls.updatedAt) {
      mergedPersonalStyle = rs;
      putLocalPersonalStyle = rs;
    } else {
      mergedPersonalStyle = rs;
    }
  }

  // 7. Prune expired tombstones absent from both sides
  const prunedTombstones: SyncTombstone[] = [];
  for (const t of tombstoneMap.values()) {
    const expired = now - t.deletedAt > TOMBSTONE_RETENTION_MS;
    const stillExists =
      (t.kind === 'garment' && (localGarmentMap.has(t.id) || remoteGarmentMap.has(t.id))) ||
      (t.kind === 'outfit' && (localOutfitMap.has(t.id) || remoteOutfitMap.has(t.id))) ||
      (t.kind === 'plannedDay' && (localDayMap.has(t.id) || remoteDayMap.has(t.id)));
    if (!expired || stillExists) {
      prunedTombstones.push(t);
    }
  }

  const remoteTombCount = remote?.tombstones?.length ?? 0;
  if (prunedTombstones.length !== remoteTombCount) {
    manifestChanged = true;
  } else if (remote?.tombstones) {
    const remoteTombMap = new Map(
      remote.tombstones.map((t) => [tombstoneKey(t.kind, t.id), t.deletedAt]),
    );
    for (const t of prunedTombstones) {
      if (remoteTombMap.get(tombstoneKey(t.kind, t.id)) !== t.deletedAt) {
        manifestChanged = true;
        break;
      }
    }
  }

  const mergedManifest: CloudSyncManifest = {
    schemaVersion: 1,
    updatedAt: manifestChanged ? now : (remote?.updatedAt ?? now),
    garments: mergedGarments,
    outfits: mergedOutfits,
    plannedDays: mergedPlannedDays,
    colorProfile: mergedColorProfile,
    personalStyle: mergedPersonalStyle,
    tombstones: prunedTombstones,
  };

  return {
    uploadGarments,
    downloadGarments,
    deleteLocalGarments,
    deleteLocalOutfits,
    deleteLocalPlannedDays,
    putLocalOutfits,
    putLocalPlannedDays,
    putLocalColorProfile,
    putLocalPersonalStyle,
    deleteRemoteBlobs: Array.from(new Set(deleteRemoteBlobs)),
    mergedManifest,
    shouldWriteManifest: manifestChanged,
  };
}

let activeSyncPromise: Promise<SyncResult> | null = null;

export interface RunCloudSyncOptions {
  onPersonalStyleUpdated?: (profile: PersonalStyleProfile) => void;
}

export async function runCloudSync(
  adapter: CloudSyncAdapter,
  options?: RunCloudSyncOptions,
): Promise<SyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  activeSyncPromise = executeCloudSync(adapter, options).finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}

async function executeCloudSync(
  adapter: CloudSyncAdapter,
  options?: RunCloudSyncOptions,
): Promise<SyncResult> {
  const now = Date.now();

  const [garments, outfits, plannedDays, colorProfile, tombstones] = await Promise.all([
    db.garments.toArray(),
    db.outfits.toArray(),
    db.plannedDays.toArray(),
    db.colorProfiles.get('primary'),
    db.tombstones.toArray(),
  ]);

  const personalStyle =
    typeof localStorage !== 'undefined' ? loadPersonalStyleProfile() : null;

  const local: LocalSyncSnapshot = {
    garments,
    outfits,
    plannedDays,
    colorProfile: colorProfile ?? null,
    personalStyle,
    tombstones,
  };

  const remote = await adapter.readJson<CloudSyncManifest>(MANIFEST_PATH);
  const plan = planDeltaSync(local, remote, now);

  // 1. Upload only new/changed garment blobs
  for (const entry of plan.uploadGarments) {
    for (const slot of entry.uploadSlots) {
      const path = entry.record.blobs[slot];
      const blob =
        slot === 'original'
          ? entry.item.originalBlob
          : slot === 'cutout'
            ? entry.item.cutoutBlob
            : slot === 'aiFlatlay'
              ? entry.item.aiFlatlayBlob
              : entry.item.thumbnailBlob;
      if (path && blob) {
        await adapter.writeBlob(path, blob);
      }
    }
  }

  // 2. Download only missing/newer garment blobs
  const restoredGarments: GarmentItem[] = [];
  for (const entry of plan.downloadGarments) {
    const { blobs, blobUpdatedAt, ...meta } = entry.record;
    void blobUpdatedAt;

    let originalBlob = entry.existingLocal?.originalBlob;
    let cutoutBlob = entry.existingLocal?.cutoutBlob;
    let aiFlatlayBlob = entry.existingLocal?.aiFlatlayBlob;
    let thumbnailBlob = entry.existingLocal?.thumbnailBlob;

    for (const slot of entry.downloadSlots) {
      const path = blobs[slot];
      if (!path) continue;
      const fetched = await adapter.readBlob(path);
      if (!fetched) continue;
      if (slot === 'original') originalBlob = fetched;
      else if (slot === 'cutout') cutoutBlob = fetched;
      else if (slot === 'aiFlatlay') aiFlatlayBlob = fetched;
      else if (slot === 'thumbnail') thumbnailBlob = fetched;
    }

    if (!blobs.cutout) cutoutBlob = undefined;
    if (!blobs.aiFlatlay) aiFlatlayBlob = undefined;

    // Keep existing local flat-lay if remote blob download transiently returned null
    if (blobs.aiFlatlay && !aiFlatlayBlob && entry.existingLocal?.aiFlatlayBlob) {
      aiFlatlayBlob = entry.existingLocal.aiFlatlayBlob;
    }

    const finalOriginal = originalBlob ?? thumbnailBlob;
    const finalThumb = thumbnailBlob ?? originalBlob;
    if (!finalOriginal || !finalThumb) {
      continue;
    }

    restoredGarments.push({
      ...meta,
      originalBlob: finalOriginal,
      cutoutBlob,
      aiFlatlayBlob,
      thumbnailBlob: finalThumb,
    });
  }

  // 3. Apply all remote updates & tombstones locally with mutation bus suppressed
  await withSyncNotificationsSuppressed(async () => {
    await db.transaction(
      'rw',
      [db.garments, db.outfits, db.plannedDays, db.colorProfiles, db.tombstones],
      async () => {
        if (plan.deleteLocalGarments.length > 0) {
          await db.garments.bulkDelete(plan.deleteLocalGarments);
        }
        if (restoredGarments.length > 0) {
          await db.garments.bulkPut(restoredGarments);
        }
        if (plan.deleteLocalOutfits.length > 0) {
          await db.outfits.bulkDelete(plan.deleteLocalOutfits);
        }
        if (plan.putLocalOutfits.length > 0) {
          await db.outfits.bulkPut(plan.putLocalOutfits);
        }
        if (plan.deleteLocalPlannedDays.length > 0) {
          await db.plannedDays.bulkDelete(plan.deleteLocalPlannedDays);
        }
        if (plan.putLocalPlannedDays.length > 0) {
          await db.plannedDays.bulkPut(plan.putLocalPlannedDays);
        }
        if (plan.putLocalColorProfile) {
          await db.colorProfiles.put(plan.putLocalColorProfile);
        }
        // Merge current local tombstones instead of clear()+bulkPut() so in-flight
        // deletions committed during async sync downloads are never wiped/resurrected.
        const currentLocalTombstones = await db.tombstones.toArray();
        const safeTombMap = new Map<string, SyncTombstone>();
        for (const t of plan.mergedManifest.tombstones) {
          safeTombMap.set(tombstoneKey(t.kind, t.id), t);
        }
        for (const t of currentLocalTombstones) {
          const k = tombstoneKey(t.kind, t.id);
          const prev = safeTombMap.get(k);
          if (!prev || t.deletedAt >= prev.deletedAt) {
            safeTombMap.set(k, t);
          }
        }
        if (safeTombMap.size > 0) {
          await db.tombstones.bulkPut(Array.from(safeTombMap.values()));
        }
      },
    );

    if (plan.putLocalPersonalStyle && typeof localStorage !== 'undefined') {
      savePersonalStyleProfile(plan.putLocalPersonalStyle);
      options?.onPersonalStyleUpdated?.(plan.putLocalPersonalStyle);
    }
  });

  // 4. Write merged manifest FIRST so a network drop never leaves manifest.json
  // pointing at already-deleted remote blobs (404 corruption).
  if (plan.shouldWriteManifest) {
    await adapter.writeJson(MANIFEST_PATH, plan.mergedManifest);
  }

  // 5. Delete obsolete remote blobs after manifest is safely persisted (best effort)
  let deletedRemote = 0;
  for (const path of plan.deleteRemoteBlobs) {
    try {
      await adapter.deleteFile(path);
      deletedRemote += 1;
    } catch (err) {
      console.warn(`Could not delete obsolete cloud file ${path}:`, err);
    }
  }

  updateSyncSession({
    lastSyncedAt: now,
    pendingChanges: false,
  });

  return {
    uploadedGarments: plan.uploadGarments.length,
    downloadedGarments: restoredGarments.length,
    deletedLocal:
      plan.deleteLocalGarments.length +
      plan.deleteLocalOutfits.length +
      plan.deleteLocalPlannedDays.length,
    deletedRemote,
    syncedAt: now,
  };
}
