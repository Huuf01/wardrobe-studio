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
const SILENT_REAUTH_KEY = 'wardrobe_studio_onedrive_silent_attempt_v1';
const SILENT_REAUTH_COOLDOWN_MS = 5 * 60 * 1000;

export class OAuthSilentRedirectError extends Error {
  constructor(message = 'Refreshing OneDrive session…') {
    super(message);
    this.name = 'OAuthSilentRedirectError';
  }
}

function canAttemptSilentReauth(): boolean {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') return false;
  try {
    const raw = sessionStorage.getItem(SILENT_REAUTH_KEY);
    if (!raw) return true;
    const lastAttempt = Number(raw);
    if (!Number.isFinite(lastAttempt)) return true;
    return Date.now() - lastAttempt >= SILENT_REAUTH_COOLDOWN_MS;
  } catch {
    return false;
  }
}

function markSilentReauthAttempt(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(SILENT_REAUTH_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota errors
  }
}

function clearSilentReauthAttempt(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(SILENT_REAUTH_KEY);
  } catch {
    // Ignore storage access errors
  }
}

function isInvalidGrantError(data: MsTokenResponse): boolean {
  if (data.error === 'invalid_grant') return true;
  if (data.error_description && /AADSTS70000|AADSTS70008|AADSTS50173/i.test(data.error_description)) {
    return true;
  }
  return false;
}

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

  private async startAuthorizeRedirect(options?: {
    silent?: boolean;
    loginHint?: string;
  }): Promise<void> {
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
      ...(options?.silent ? { silent: true } : {}),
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

    if (options?.silent) {
      params.set('prompt', 'none');
    }
    if (options?.loginHint) {
      params.set('login_hint', options.loginHint);
    }

    window.location.assign(`${MS_AUTH_URL}?${params.toString()}`);
  }

  async signIn(): Promise<'redirecting'> {
    clearSilentReauthAttempt();
    await this.startAuthorizeRedirect();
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
    clearSilentReauthAttempt();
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

  private async handleExpiredSession(loginHint?: string): Promise<never> {
    if (canAttemptSilentReauth()) {
      markSilentReauthAttempt();
      await this.startAuthorizeRedirect({ silent: true, loginHint });
      throw new OAuthSilentRedirectError();
    }

    updateSyncSession({
      accessToken: undefined,
      refreshToken: undefined,
      expiresAt: undefined,
    });
    throw new Error('OneDrive session expired. Please reconnect in Settings.');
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
      return this.handleExpiredSession(session.account?.email);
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
      if (isInvalidGrantError(data)) {
        return this.handleExpiredSession(session.account?.email);
      }
      throw new Error(
        data.error_description || data.error || 'OneDrive token refresh failed. Please reconnect.',
      );
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    clearSilentReauthAttempt();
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
