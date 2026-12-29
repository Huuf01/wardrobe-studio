import type { CloudProviderId } from '../../types/wardrobe';
import type { CloudAccountInfo } from './types';

const SYNC_SESSION_KEY = 'wardrobe_studio_sync_v1';

export interface SyncSessionState {
  providerId: CloudProviderId;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  account?: CloudAccountInfo;
  lastSyncedAt?: number;
  pendingChanges: boolean;
}

const DEFAULT_SESSION: SyncSessionState = {
  providerId: 'none',
  pendingChanges: false,
};

export function loadSyncSession(): SyncSessionState {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SESSION };
  try {
    const raw = localStorage.getItem(SYNC_SESSION_KEY);
    if (!raw) return { ...DEFAULT_SESSION };
    const parsed = JSON.parse(raw) as Partial<SyncSessionState>;
    const providerId =
      parsed.providerId === 'google_drive' ||
      parsed.providerId === 'onedrive' ||
      parsed.providerId === 'dropbox'
        ? parsed.providerId
        : 'none';
    return {
      providerId,
      accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : undefined,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : undefined,
      account: parsed.account,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : undefined,
      pendingChanges: Boolean(parsed.pendingChanges),
    };
  } catch {
    return { ...DEFAULT_SESSION };
  }
}

export function saveSyncSession(state: SyncSessionState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SYNC_SESSION_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function updateSyncSession(patch: Partial<SyncSessionState>): SyncSessionState {
  const next: SyncSessionState = {
    ...loadSyncSession(),
    ...patch,
  };
  saveSyncSession(next);
  return next;
}

export function clearSyncSession(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SYNC_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}
