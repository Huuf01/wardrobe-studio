import type {
  CloudProviderId,
  ColorProfile,
  GarmentItem,
  Outfit,
  PlannedDay,
  SyncTombstone,
} from '../../types/wardrobe';
import type { PersonalStyleProfile } from '../styling/personalStyleEngine';

export type ActiveCloudProviderId = Exclude<CloudProviderId, 'none'>;

export interface CloudAccountInfo {
  email?: string;
  displayName?: string;
}

export type CloudSyncStatus = 'disconnected' | 'idle' | 'syncing' | 'offline' | 'error';

export interface CloudProviderMeta {
  id: ActiveCloudProviderId;
  label: string;
  folderLabel: string;
  description: string;
  envVarName: string;
  isConfigured: () => boolean;
}

export interface GarmentBlobPaths {
  original?: string;
  cutout?: string;
  aiFlatlay?: string;
  thumbnail?: string;
}

export interface GarmentSyncRecord
  extends Omit<GarmentItem, 'originalBlob' | 'cutoutBlob' | 'aiFlatlayBlob' | 'thumbnailBlob'> {
  blobs: GarmentBlobPaths;
  blobUpdatedAt: number;
}

/**
 * Cloud sync manifest stored as `manifest.json` in the user's private app folder.
 * Strictly excludes AISettings / API keys so keys stay local to each device.
 */
export interface CloudSyncManifest {
  schemaVersion: 1;
  updatedAt: number;
  garments: GarmentSyncRecord[];
  outfits: Outfit[];
  plannedDays: PlannedDay[];
  colorProfile: ColorProfile | null;
  personalStyle: PersonalStyleProfile | null;
  tombstones: SyncTombstone[];
}

export interface CloudSyncAdapter {
  readonly id: ActiveCloudProviderId;
  readonly label: string;
  isConfigured(): boolean;
  signIn(): Promise<CloudAccountInfo | 'redirecting'>;
  handleRedirectCallback?(code: string, state: string): Promise<CloudAccountInfo>;
  signOut(): Promise<void>;
  getAccessToken(): Promise<string>;
  readJson<T>(path: string): Promise<T | null>;
  writeJson<T>(path: string, data: T): Promise<void>;
  readBlob(path: string): Promise<Blob | null>;
  writeBlob(path: string, blob: Blob): Promise<void>;
  deleteFile(path: string): Promise<void>;
}

export interface SyncResult {
  uploadedGarments: number;
  downloadedGarments: number;
  deletedLocal: number;
  deletedRemote: number;
  syncedAt: number;
}
