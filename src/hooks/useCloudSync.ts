import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeLocalMutations } from '../db/database';
import type { CloudProviderId } from '../types/wardrobe';
import type { PersonalStyleProfile } from '../services/styling/personalStyleEngine';
import {
  getCloudAdapter,
  handleOAuthRedirectOnBoot,
  OAuthSilentRedirectError,
  type ActiveCloudProviderId,
  type CloudAccountInfo,
  type CloudSyncStatus,
} from '../services/sync';
import { runCloudSync } from '../services/sync/syncEngine';
import {
  clearSyncSession,
  loadSyncSession,
  updateSyncSession,
} from '../services/sync/tokenStore';

export interface CloudSyncController {
  status: CloudSyncStatus;
  providerId: CloudProviderId;
  account: CloudAccountInfo | null;
  lastSyncedAt: number | null;
  pendingChanges: boolean;
  error: string | null;
  connect: (providerId: ActiveCloudProviderId) => Promise<void>;
  disconnect: () => Promise<void>;
  syncNow: () => Promise<void>;
  markPersonalStyleDirty: () => void;
}

interface UseCloudSyncOptions {
  onSyncedToast?: (message: string) => void;
  onPersonalStyleSynced?: (profile: PersonalStyleProfile) => void;
}

export function useCloudSync(options?: UseCloudSyncOptions): CloudSyncController {
  const initialSession = loadSyncSession();
  const [providerId, setProviderId] = useState<CloudProviderId>(initialSession.providerId);
  const [account, setAccount] = useState<CloudAccountInfo | null>(initialSession.account ?? null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(
    initialSession.lastSyncedAt ?? null,
  );
  const [pendingChanges, setPendingChanges] = useState<boolean>(initialSession.pendingChanges);
  const [status, setStatus] = useState<CloudSyncStatus>(() => {
    if (initialSession.providerId === 'none') return 'disconnected';
    if (typeof navigator !== 'undefined' && !navigator.onLine) return 'offline';
    return 'idle';
  });
  const [error, setError] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mutationSeqRef = useRef(0);
  const toastRef = useRef(options?.onSyncedToast);
  const styleRef = useRef(options?.onPersonalStyleSynced);
  const providerRef = useRef<CloudProviderId>(providerId);

  toastRef.current = options?.onSyncedToast;
  styleRef.current = options?.onPersonalStyleSynced;
  providerRef.current = providerId;

  const syncWithProvider = useCallback(async (targetProviderId: CloudProviderId, quiet = false) => {
    const adapter = getCloudAdapter(targetProviderId);
    if (!adapter) {
      setStatus('disconnected');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return;
    }

    setStatus('syncing');
    setError(null);
    const seqAtStart = mutationSeqRef.current;
    try {
      const result = await runCloudSync(adapter, {
        onPersonalStyleUpdated: (profile) => styleRef.current?.(profile),
      });
      setLastSyncedAt(result.syncedAt);
      if (mutationSeqRef.current === seqAtStart) {
        setPendingChanges(false);
        updateSyncSession({ pendingChanges: false });
        setStatus('idle');
      } else {
        // Newer local edits occurred while this sync was in flight — keep pending & re-sync
        setPendingChanges(true);
        updateSyncSession({ pendingChanges: true });
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
          void syncWithProvider(providerRef.current, true);
        }, 1500);
        setStatus('idle');
      }

      const changedCount =
        result.uploadedGarments + result.downloadedGarments + result.deletedLocal;
      if (!quiet) {
        if (changedCount > 0) {
          toastRef.current?.(
            `Cloud synced (${result.uploadedGarments}↑ ${result.downloadedGarments}↓${
              result.deletedLocal > 0 ? ` ${result.deletedLocal} removed` : ''
            }).`,
          );
        } else {
          toastRef.current?.('Cloud closet is already up to date.');
        }
      }
    } catch (err) {
      if (err instanceof OAuthSilentRedirectError) {
        return;
      }
      const message = err instanceof Error ? err.message : 'Cloud sync failed.';
      setError(message);
      setStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      if (!quiet) {
        toastRef.current?.(`Sync issue: ${message}`);
      }
    }
  }, []);

  const syncNow = useCallback(async () => {
    await syncWithProvider(providerRef.current, false);
  }, [syncWithProvider]);

  const scheduleDebouncedSync = useCallback(() => {
    if (providerRef.current === 'none') return;
    mutationSeqRef.current += 1;
    setPendingChanges(true);
    updateSyncSession({ pendingChanges: true });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setStatus('offline');
      return;
    }

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void syncWithProvider(providerRef.current, true);
    }, 3000);
  }, [syncWithProvider]);

  // Handle OAuth redirect callback on boot, or run initial background sync if already connected
  useEffect(() => {
    let active = true;
    void (async () => {
      const oauthRes = await handleOAuthRedirectOnBoot();
      if (!active) return;

      if (oauthRes) {
        if (oauthRes.completed) {
          setProviderId(oauthRes.providerId);
          setAccount(oauthRes.account);
          setError(null);
          if (oauthRes.silent) {
            await syncWithProvider(oauthRes.providerId, true);
          } else {
            toastRef.current?.(`Connected to ${getCloudAdapter(oauthRes.providerId)?.label}. Syncing…`);
            await syncWithProvider(oauthRes.providerId, false);
          }
        } else {
          setError(oauthRes.error);
          setStatus(providerRef.current === 'none' ? 'disconnected' : 'error');
          toastRef.current?.(
            oauthRes.silent ? oauthRes.error : `Cloud sign-in failed: ${oauthRes.error}`,
          );
        }
        return;
      }

      if (providerRef.current !== 'none' && navigator.onLine) {
        void syncWithProvider(providerRef.current, true);
      }
    })();

    return () => {
      active = false;
    };
  }, [syncWithProvider]);

  // Subscribe to local Dexie mutations for 3s debounced incremental sync
  useEffect(() => {
    return subscribeLocalMutations(() => {
      scheduleDebouncedSync();
    });
  }, [scheduleDebouncedSync]);

  // Listen to browser online/offline transitions
  useEffect(() => {
    const handleOnline = () => {
      if (providerRef.current === 'none') return;
      void syncWithProvider(providerRef.current, true);
    };
    const handleOffline = () => {
      if (providerRef.current === 'none') return;
      setStatus('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [syncWithProvider]);

  const connect = useCallback(
    async (nextProviderId: ActiveCloudProviderId) => {
      const adapter = getCloudAdapter(nextProviderId);
      if (!adapter) return;
      setError(null);
      try {
        const res = await adapter.signIn();
        if (res === 'redirecting') return;
        setProviderId(nextProviderId);
        setAccount(res);
        setPendingChanges(false);
        toastRef.current?.(`Connected to ${adapter.label}. Syncing…`);
        await syncWithProvider(nextProviderId, false);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to connect cloud storage.';
        setError(message);
        setStatus(providerRef.current === 'none' ? 'disconnected' : 'error');
      }
    },
    [syncWithProvider],
  );

  const disconnect = useCallback(async () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const adapter = getCloudAdapter(providerRef.current);
    if (adapter) {
      await adapter.signOut();
    }
    clearSyncSession();
    setProviderId('none');
    setAccount(null);
    setLastSyncedAt(null);
    setPendingChanges(false);
    setError(null);
    setStatus('disconnected');
    toastRef.current?.('Disconnected cloud sync. Your local closet is untouched.');
  }, []);

  return {
    status,
    providerId,
    account,
    lastSyncedAt,
    pendingChanges,
    error,
    connect,
    disconnect,
    syncNow,
    markPersonalStyleDirty: scheduleDebouncedSync,
  };
}
