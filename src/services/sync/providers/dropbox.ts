import type { CloudAccountInfo, CloudSyncAdapter } from '../types';
import {
  generateCodeChallenge,
  generateCodeVerifier,
  generateState,
  getRedirectUri,
  savePkceSession,
} from '../pkce';
import { loadSyncSession, updateSyncSession } from '../tokenStore';

const DROPBOX_AUTH_URL = 'https://www.dropbox.com/oauth2/authorize';
const DROPBOX_TOKEN_URL = 'https://api.dropboxapi.com/oauth2/token';
const DROPBOX_API_BASE = 'https://api.dropboxapi.com/2';
const DROPBOX_CONTENT_BASE = 'https://content.dropboxapi.com/2';

interface DropboxTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

function getDropboxClientId(): string {
  return (import.meta.env.VITE_DROPBOX_CLIENT_ID ?? '').trim();
}

function normalizeDropboxPath(path: string): string {
  return path.startsWith('/') ? path : `/${path}`;
}

class DropboxAdapter implements CloudSyncAdapter {
  readonly id = 'dropbox' as const;
  readonly label = 'Dropbox';

  isConfigured(): boolean {
    return Boolean(getDropboxClientId());
  }

  async signIn(): Promise<'redirecting'> {
    const clientId = getDropboxClientId();
    if (!clientId) {
      throw new Error('Dropbox sync is not configured (missing VITE_DROPBOX_CLIENT_ID).');
    }
    const verifier = generateCodeVerifier();
    const challenge = await generateCodeChallenge(verifier);
    const state = generateState();

    savePkceSession({
      providerId: this.id,
      verifier,
      state,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: getRedirectUri(),
      token_access_type: 'offline',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
    });

    window.location.assign(`${DROPBOX_AUTH_URL}?${params.toString()}`);
    return 'redirecting';
  }

  async handleRedirectCallback(code: string, verifier: string): Promise<CloudAccountInfo> {
    const clientId = getDropboxClientId();
    if (!clientId) {
      throw new Error('Dropbox sync is not configured (missing VITE_DROPBOX_CLIENT_ID).');
    }

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier,
    });

    const res = await fetch(DROPBOX_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await res.json()) as DropboxTokenResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || 'Dropbox sign-in failed.');
    }

    let account: CloudAccountInfo = { displayName: 'Dropbox User' };
    try {
      const meRes = await fetch(`${DROPBOX_API_BASE}/users/get_current_account`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (meRes.ok) {
        const me = (await meRes.json()) as {
          email?: string;
          name?: { display_name?: string };
        };
        account = {
          displayName: me.name?.display_name || me.email || 'Dropbox User',
          email: me.email,
        };
      }
    } catch {
      // Account display info is optional
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 14400;
    updateSyncSession({
      providerId: this.id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      account,
    });

    return account;
  }

  async signOut(): Promise<void> {
    const session = loadSyncSession();
    if (session.accessToken) {
      try {
        await fetch(`${DROPBOX_API_BASE}/auth/token/revoke`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.accessToken}` },
        });
      } catch {
        // Ignore revoke errors on sign-out
      }
    }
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

    if (!session.refreshToken) {
      throw new Error('Dropbox session expired. Please reconnect in Settings.');
    }

    const clientId = getDropboxClientId();
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    });

    const res = await fetch(DROPBOX_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await res.json()) as DropboxTokenResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error_description || data.error || 'Dropbox token refresh failed. Please reconnect.',
      );
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 14400;
    updateSyncSession({
      providerId: this.id,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? session.refreshToken,
      expiresAt: Date.now() + expiresInSec * 1000,
    });

    return data.access_token;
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
    const res = await fetch(`${DROPBOX_CONTENT_BASE}/files/download`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Dropbox-API-Arg': JSON.stringify({ path: normalizeDropboxPath(path) }),
      },
    });
    if (res.status === 409) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Dropbox download failed for ${path} (${res.status}).`);
    }
    return res.blob();
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    const token = await this.getAccessToken();
    const res = await fetch(`${DROPBOX_CONTENT_BASE}/files/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': JSON.stringify({
          path: normalizeDropboxPath(path),
          mode: 'overwrite',
          mute: true,
        }),
      },
      body: blob,
    });
    if (!res.ok) {
      throw new Error(`Dropbox upload failed for ${path} (${res.status}).`);
    }
  }

  async deleteFile(path: string): Promise<void> {
    const token = await this.getAccessToken();
    const res = await fetch(`${DROPBOX_API_BASE}/files/delete_v2`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ path: normalizeDropboxPath(path) }),
    });
    if (res.ok || res.status === 409) return;
    throw new Error(`Dropbox delete failed for ${path} (${res.status}).`);
  }
}

export const dropboxAdapter = new DropboxAdapter();
