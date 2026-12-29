import JSZip from 'jszip';
import { db, notifyLocalMutation } from '../../db/database';
import {
  migrateLegacyCategory,
  type ColorProfile,
  type GarmentItem,
  type Outfit,
  type PlannedDay,
} from '../../types/wardrobe';
import type { PersonalStyleProfile } from '../styling/personalStyleEngine';
import {
  loadPersonalStyleProfile,
  savePersonalStyleProfile,
} from '../styling/storage';

interface SerializedGarment extends Omit<
  GarmentItem,
  'originalBlob' | 'cutoutBlob' | 'aiFlatlayBlob' | 'thumbnailBlob'
> {
  originalPath: string;
  cutoutPath?: string;
  aiFlatlayPath?: string;
  thumbnailPath: string;
}

interface BackupManifest {
  version: 1;
  exportedAt: string;
  garments: SerializedGarment[];
  colorProfile: ColorProfile | null;
  outfits: Outfit[];
  plannedDays?: PlannedDay[];
  personalStyle?: PersonalStyleProfile | null;
}

function extFromBlob(blob: Blob): string {
  const mime = typeof blob?.type === 'string' ? blob.type : '';
  if (mime.includes('png')) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  return 'webp';
}

export async function exportWardrobeZip(): Promise<Blob> {
  const zip = new JSZip();
  const imagesFolder = zip.folder('images');
  if (!imagesFolder) throw new Error('Failed to create ZIP archive folder.');

  const garments = await db.garments.toArray();
  const colorProfile = (await db.colorProfiles.get('primary')) ?? null;
  const outfits = await db.outfits.toArray();
  const plannedDays = await db.plannedDays.toArray();

  const serialized: SerializedGarment[] = [];

  for (const g of garments) {
    const originalName = `${g.id}_original.${extFromBlob(g.originalBlob)}`;
    imagesFolder.file(originalName, g.originalBlob);

    const thumbName = `${g.id}_thumb.${extFromBlob(g.thumbnailBlob)}`;
    imagesFolder.file(thumbName, g.thumbnailBlob);

    let cutoutPath: string | undefined;
    if (g.cutoutBlob) {
      const name = `${g.id}_cutout.${extFromBlob(g.cutoutBlob)}`;
      imagesFolder.file(name, g.cutoutBlob);
      cutoutPath = `images/${name}`;
    }

    let aiFlatlayPath: string | undefined;
    if (g.aiFlatlayBlob) {
      const name = `${g.id}_flatlay.${extFromBlob(g.aiFlatlayBlob)}`;
      imagesFolder.file(name, g.aiFlatlayBlob);
      aiFlatlayPath = `images/${name}`;
    }

    const { originalBlob, cutoutBlob, aiFlatlayBlob, thumbnailBlob, ...meta } = g;
    void originalBlob;
    void cutoutBlob;
    void aiFlatlayBlob;
    void thumbnailBlob;

    serialized.push({
      ...meta,
      originalPath: `images/${originalName}`,
      cutoutPath,
      aiFlatlayPath,
      thumbnailPath: `images/${thumbName}`,
    });
  }

  const manifest: BackupManifest = {
    version: 1,
    exportedAt: new Date().toISOString(),
    garments: serialized,
    colorProfile,
    outfits,
    plannedDays,
    personalStyle:
      typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function'
        ? loadPersonalStyleProfile()
        : null,
  };

  zip.file('wardrobe.json', JSON.stringify(manifest, null, 2));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function importWardrobeZip(
  file: Blob,
): Promise<{ garmentsImported: number; profileImported: boolean }> {
  const zip = await JSZip.loadAsync(file);
  const manifestFile = zip.file('wardrobe.json');
  if (!manifestFile) {
    throw new Error('Invalid backup archive: missing wardrobe.json manifest.');
  }

  const manifest = JSON.parse(await manifestFile.async('string')) as BackupManifest;
  if (manifest.version !== 1 || !Array.isArray(manifest.garments)) {
    throw new Error('Unsupported backup format version.');
  }

  const restoredGarments: GarmentItem[] = [];

  for (const sg of manifest.garments) {
    const origFile = zip.file(sg.originalPath);
    const thumbFile = zip.file(sg.thumbnailPath);
    if (!origFile || !thumbFile) {
      throw new Error(`Backup missing image assets for garment "${sg.name}".`);
    }

    const originalBlob = await origFile.async('blob');
    const thumbnailBlob = await thumbFile.async('blob');
    const cutoutBlob = sg.cutoutPath
      ? await zip.file(sg.cutoutPath)?.async('blob')
      : undefined;
    const aiFlatlayBlob = sg.aiFlatlayPath
      ? await zip.file(sg.aiFlatlayPath)?.async('blob')
      : undefined;

    const { originalPath, cutoutPath, aiFlatlayPath, thumbnailPath, ...meta } = sg;
    void originalPath;
    void cutoutPath;
    void aiFlatlayPath;
    void thumbnailPath;

    restoredGarments.push({
      ...meta,
      category: migrateLegacyCategory(String(meta.category ?? ''), meta.subcategory),
      originalBlob,
      cutoutBlob,
      aiFlatlayBlob,
      thumbnailBlob,
    });
  }

  await db.transaction(
    'rw',
    [db.garments, db.colorProfiles, db.outfits, db.plannedDays, db.tombstones],
    async () => {
      for (const g of restoredGarments) {
        await db.tombstones.delete(g.id);
        await db.garments.put(g);
      }
      if (manifest.colorProfile) {
        await db.colorProfiles.put({ ...manifest.colorProfile, id: 'primary' });
      }
      if (Array.isArray(manifest.outfits)) {
        for (const o of manifest.outfits) {
          await db.tombstones.delete(o.id);
          await db.outfits.put(o);
        }
      }
      if (Array.isArray(manifest.plannedDays)) {
        for (const d of manifest.plannedDays) {
          await db.tombstones.delete(d.date);
          await db.plannedDays.put(d);
        }
      }
    },
  );

  if (
    manifest.personalStyle &&
    typeof localStorage !== 'undefined' &&
    typeof localStorage.setItem === 'function'
  ) {
    savePersonalStyleProfile(manifest.personalStyle);
  }

  // Re-trigger automatic studio background unification for older imported backups
  if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
    localStorage.removeItem('wardrobe_studio_bg_unified_v1');
  }

  notifyLocalMutation();

  return {
    garmentsImported: restoredGarments.length,
    profileImported: Boolean(manifest.colorProfile),
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
