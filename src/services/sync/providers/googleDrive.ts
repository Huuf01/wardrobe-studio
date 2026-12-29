import type { CloudAccountInfo, CloudSyncAdapter } from '../types';
import { loadSyncSession, updateSyncSession } from '../tokenStore';

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

interface GoogleIdentityNamespace {
  accounts?: {
    oauth2?: {
      initTokenClient: (config: {
        client_id: string;
        scope: string;
        callback: (res: GoogleTokenResponse) => void;
        error_callback?: (err: { type?: string; message?: string }) => void;
      }) => GoogleTokenClient;
      revoke: (token: string, done?: () => void) => void;
    };
  };
}

let gisLoadPromise: Promise<void> | null = null;

function getGoogleClientId(): string {
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim();
}

function getGoogleNamespace(): GoogleIdentityNamespace | undefined {
  return (globalThis as { google?: GoogleIdentityNamespace }).google;
}

function loadGisScript(): Promise<void> {
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('Google Sign-In requires a browser environment.'));
  }
  if (getGoogleNamespace()?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisLoadPromise = null;
          reject(new Error('Failed to load Google Identity Services script.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Failed to load Google Identity Services script.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function requestGisToken(prompt: 'consent' | ''): Promise<{ token: string; expiresAt: number }> {
  const clientId = getGoogleClientId();
  if (!clientId) {
    return Promise.reject(
      new Error('Google Drive sync is not configured (missing VITE_GOOGLE_CLIENT_ID).'),
    );
  }

  return loadGisScript().then(
    () =>
      new Promise<{ token: string; expiresAt: number }>((resolve, reject) => {
        const oauth2 = getGoogleNamespace()?.accounts?.oauth2;
        if (!oauth2) {
          reject(new Error('Google Identity Services did not initialize properly.'));
          return;
        }
        const client = oauth2.initTokenClient({
          client_id: clientId,
          scope: DRIVE_SCOPE,
          callback: (res) => {
            if (res.error || !res.access_token) {
              reject(
                new Error(
                  res.error_description || res.error || 'Google Drive authorization was declined.',
                ),
              );
              return;
            }
            const expiresInSec = typeof res.expires_in === 'number' ? res.expires_in : 3600;
            resolve({
              token: res.access_token,
              expiresAt: Date.now() + expiresInSec * 1000,
            });
          },
          error_callback: (err) => {
            reject(new Error(err?.message || err?.type || 'Google sign-in popup was closed.'));
          },
        });
        client.requestAccessToken({ prompt });
      }),
  );
}

class GoogleDriveAdapter implements CloudSyncAdapter {
  readonly id = 'google_drive' as const;
  readonly label = 'Google Drive';

  private fileIdCache = new Map<string, string>();
  private indexLoaded = false;

  isConfigured(): boolean {
    return Boolean(getGoogleClientId());
  }

  async signIn(): Promise<CloudAccountInfo> {
    const { token, expiresAt } = await requestGisToken('consent');
    const account: CloudAccountInfo = { displayName: 'Google Drive (appDataFolder)' };
    updateSyncSession({
      providerId: this.id,
      accessToken: token,
      refreshToken: undefined,
      expiresAt,
      account,
    });
    this.indexLoaded = false;
    this.fileIdCache.clear();
    return account;
  }

  async signOut(): Promise<void> {
    const session = loadSyncSession();
    const oauth2 = getGoogleNamespace()?.accounts?.oauth2;
    if (session.accessToken && oauth2) {
      try {
        oauth2.revoke(session.accessToken);
      } catch {
        // Ignore revoke errors on sign-out
      }
    }
    this.fileIdCache.clear();
    this.indexLoaded = false;
  }

  async getAccessToken(): Promise<string> {
    const session = loadSyncSession();
    if (
      session.providerId === this.id &&
      session.accessToken &&
      session.expiresAt &&
      session.expiresAt - Date.now() > 60_000
    ) {
      return session.accessToken;
    }
    try {
      const { token, expiresAt } = await requestGisToken('');
      updateSyncSession({
        providerId: this.id,
        accessToken: token,
        expiresAt,
      });
      return token;
    } catch {
      throw new Error(
        'Google Drive session expired. Click "Connect" in Settings to reconnect your account.',
      );
    }
  }

  private async ensureFileIndex(token: string): Promise<void> {
    if (this.indexLoaded) return;
    this.fileIdCache.clear();
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        spaces: 'appDataFolder',
        fields: 'nextPageToken,files(id,name)',
        pageSize: '1000',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await fetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(`Google Drive file listing failed (${res.status}).`);
      }
      const data = (await res.json()) as {
        nextPageToken?: string;
        files?: { id: string; name: string }[];
      };
      for (const f of data.files ?? []) {
        if (f.id && f.name) {
          this.fileIdCache.set(f.name, f.id);
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    this.indexLoaded = true;
  }

  async readJson<T>(path: string): Promise<T | null> {
    const blob = await this.readBlob(path);
    if (!blob) return null;
    const text = await blob.text();
    return JSON.parse(text) as T;
  }

  async writeJson<T>(path: string, data: T): Promise<void> {
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    await this.writeBlob(path, blob);
  }

  async readBlob(path: string): Promise<Blob | null> {
    const token = await this.getAccessToken();
    await this.ensureFileIndex(token);
    const fileId = this.fileIdCache.get(path);
    if (!fileId) return null;

    const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 404) {
      this.fileIdCache.delete(path);
      return null;
    }
    if (!res.ok) {
      throw new Error(`Google Drive download failed for ${path} (${res.status}).`);
    }
    return res.blob();
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    const token = await this.getAccessToken();
    await this.ensureFileIndex(token);
    const existingId = this.fileIdCache.get(path);
    const contentType = blob.type || 'application/octet-stream';

    if (existingId) {
      const res = await fetch(
        `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingId)}?uploadType=media`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': contentType,
          },
          body: blob,
        },
      );
      if (res.status !== 404) {
        if (!res.ok) {
          throw new Error(`Google Drive update failed for ${path} (${res.status}).`);
        }
        return;
      }
      this.fileIdCache.delete(path);
    }

    const boundary = `wardrobe_boundary_${Date.now().toString(36)}`;
    const metadata = JSON.stringify({
      name: path,
      parents: ['appDataFolder'],
    });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
      blob,
      `\r\n--${boundary}--`,
    ]);

    const res = await fetch(`${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    if (!res.ok) {
      throw new Error(`Google Drive upload failed for ${path} (${res.status}).`);
    }
    const created = (await res.json()) as { id?: string; name?: string };
    if (created.id) {
      this.fileIdCache.set(path, created.id);
    }
  }

  async deleteFile(path: string): Promise<void> {
    const token = await this.getAccessToken();
    await this.ensureFileIndex(token);
    const fileId = this.fileIdCache.get(path);
    if (!fileId) return;

    const res = await fetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok || res.status === 404) {
      this.fileIdCache.delete(path);
      return;
    }
    throw new Error(`Google Drive delete failed for ${path} (${res.status}).`);
  }
}

export const googleDriveAdapter = new GoogleDriveAdapter();
