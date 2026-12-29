import type { CloudAccountInfo, CloudSyncAdapter } from '../types';
import {
  generateCodeChallenge,
  generateCodeVerifier,
  generateState,
  getRedirectUri,
  savePkceSession,
} from '../pkce';
import { loadSyncSession, updateSyncSession } from '../tokenStore';

const MS_AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const MS_TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const MS_GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const MS_SCOPE = 'Files.ReadWrite.AppFolder offline_access User.Read';

interface MsTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

function getOneDriveClientId(): string {
  return (import.meta.env.VITE_ONEDRIVE_CLIENT_ID ?? '').trim();
}

function encodeGraphPath(path: string): string {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

class OneDriveAdapter implements CloudSyncAdapter {
  readonly id = 'onedrive' as const;
  readonly label = 'Microsoft OneDrive';

  isConfigured(): boolean {
    return Boolean(getOneDriveClientId());
  }

  async signIn(): Promise<'redirecting'> {
    const clientId = getOneDriveClientId();
    if (!clientId) {
      throw new Error('OneDrive sync is not configured (missing VITE_ONEDRIVE_CLIENT_ID).');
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
      scope: MS_SCOPE,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state,
      response_mode: 'query',
    });

    window.location.assign(`${MS_AUTH_URL}?${params.toString()}`);
    return 'redirecting';
  }

  async handleRedirectCallback(code: string, verifier: string): Promise<CloudAccountInfo> {
    const clientId = getOneDriveClientId();
    if (!clientId) {
      throw new Error('OneDrive sync is not configured (missing VITE_ONEDRIVE_CLIENT_ID).');
    }

    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier,
      scope: MS_SCOPE,
    });

    const res = await fetch(MS_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await res.json()) as MsTokenResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.error || 'OneDrive sign-in failed.');
    }

    let account: CloudAccountInfo = { displayName: 'OneDrive User' };
    try {
      const meRes = await fetch(`${MS_GRAPH_BASE}/me?$select=displayName,userPrincipalName,mail`, {
        headers: { Authorization: `Bearer ${data.access_token}` },
      });
      if (meRes.ok) {
        const me = (await meRes.json()) as {
          displayName?: string;
          mail?: string;
          userPrincipalName?: string;
        };
        account = {
          displayName: me.displayName || me.mail || me.userPrincipalName || 'OneDrive User',
          email: me.mail || me.userPrincipalName,
        };
      }
    } catch {
      // Account display info is optional
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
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
    // Browser PKCE session cleared in tokenStore by useCloudSync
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
      throw new Error('OneDrive session expired. Please reconnect in Settings.');
    }

    const clientId = getOneDriveClientId();
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
      scope: MS_SCOPE,
    });

    const res = await fetch(MS_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const data = (await res.json()) as MsTokenResponse;
    if (!res.ok || !data.access_token) {
      throw new Error(
        data.error_description || data.error || 'OneDrive token refresh failed. Please reconnect.',
      );
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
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
    const res = await fetch(
      `${MS_GRAPH_BASE}/me/drive/special/approot:/${encodeGraphPath(path)}:/content`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`OneDrive download failed for ${path} (${res.status}).`);
    }
    return res.blob();
  }

  async writeBlob(path: string, blob: Blob): Promise<void> {
    const token = await this.getAccessToken();
    const res = await fetch(
      `${MS_GRAPH_BASE}/me/drive/special/approot:/${encodeGraphPath(path)}:/content`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': blob.type || 'application/octet-stream',
        },
        body: blob,
      },
    );
    if (!res.ok) {
      throw new Error(`OneDrive upload failed for ${path} (${res.status}).`);
    }
  }

  async deleteFile(path: string): Promise<void> {
    const token = await this.getAccessToken();
    const res = await fetch(
      `${MS_GRAPH_BASE}/me/drive/special/approot:/${encodeGraphPath(path)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.ok || res.status === 404) return;
    throw new Error(`OneDrive delete failed for ${path} (${res.status}).`);
  }
}

export const oneDriveAdapter = new OneDriveAdapter();
