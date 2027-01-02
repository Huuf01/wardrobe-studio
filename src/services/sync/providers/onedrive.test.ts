import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleOAuthRedirectOnBoot, OAuthSilentRedirectError } from '../index';
import { savePkceSession } from '../pkce';
import { loadSyncSession, saveSyncSession } from '../tokenStore';
import { oneDriveAdapter } from './onedrive';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('OneDrive silent re-auth', () => {
  let assignSpy: ReturnType<typeof vi.fn>;
  let replaceStateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('VITE_ONEDRIVE_CLIENT_ID', 'test-client-id');
    vi.stubGlobal('localStorage', makeMemoryStorage());
    vi.stubGlobal('sessionStorage', makeMemoryStorage());

    assignSpy = vi.fn();
    replaceStateSpy = vi.fn();

    vi.stubGlobal('window', {
      location: {
        origin: 'https://huuf01.github.io',
        pathname: '/wardrobe-studio/',
        search: '',
        hash: '',
        assign: assignSpy,
      },
      history: {
        replaceState: replaceStateSpy,
      },
    });
    vi.stubGlobal('document', { title: 'Tela' });

    saveSyncSession({
      providerId: 'onedrive',
      accessToken: 'expired-access-token',
      refreshToken: 'expired-refresh-token',
      expiresAt: Date.now() - 10_000,
      account: { displayName: 'Hugo', email: 'hugo@example.com' },
      pendingChanges: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('redirects silently with prompt=none and login_hint on AADSTS70000 and throws OAuthSilentRedirectError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({
          error: 'invalid_grant',
          error_description: 'AADSTS70000: The user could not be authenticated as the grant is expired.',
        }),
      })),
    );

    await expect(oneDriveAdapter.getAccessToken()).rejects.toBeInstanceOf(
      OAuthSilentRedirectError,
    );

    expect(assignSpy).toHaveBeenCalledTimes(1);
    const redirectUrl = new URL(assignSpy.mock.calls[0][0] as string);
    expect(redirectUrl.origin + redirectUrl.pathname).toBe(
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    );
    expect(redirectUrl.searchParams.get('prompt')).toBe('none');
    expect(redirectUrl.searchParams.get('login_hint')).toBe('hugo@example.com');
    expect(redirectUrl.searchParams.get('client_id')).toBe('test-client-id');

    const pkceRaw = sessionStorage.getItem('wardrobe_studio_pkce_v1');
    expect(pkceRaw).not.toBeNull();
    expect(JSON.parse(pkceRaw as string).silent).toBe(true);
  });

  it('respects the cooldown guard, clears stale tokens, and throws a friendly expiration error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => ({
          error: 'invalid_grant',
          error_description: 'AADSTS70000: Refresh token expired.',
        }),
      })),
    );

    // First call triggers silent redirect and records cooldown timestamp
    await expect(oneDriveAdapter.getAccessToken()).rejects.toBeInstanceOf(
      OAuthSilentRedirectError,
    );
    expect(assignSpy).toHaveBeenCalledTimes(1);

    // Second call within cooldown must NOT redirect again
    await expect(oneDriveAdapter.getAccessToken()).rejects.toThrow(
      'OneDrive session expired. Please reconnect in Settings.',
    );
    expect(assignSpy).toHaveBeenCalledTimes(1);

    const session = loadSyncSession();
    expect(session.accessToken).toBeUndefined();
    expect(session.refreshToken).toBeUndefined();
    expect(session.expiresAt).toBeUndefined();
  });

  it('handles silent login_required callback by clearing stale tokens and returning friendly error', async () => {
    savePkceSession({
      providerId: 'onedrive',
      verifier: 'test-verifier',
      state: 'test-state',
      silent: true,
    });
    window.location.search = '?error=login_required&error_description=User+must+sign+in';

    const result = await handleOAuthRedirectOnBoot();
    expect(result).toEqual({
      completed: false,
      silent: true,
      error: 'Your OneDrive session expired. Please reconnect in Settings.',
    });

    const session = loadSyncSession();
    expect(session.accessToken).toBeUndefined();
    expect(session.refreshToken).toBeUndefined();
    expect(session.expiresAt).toBeUndefined();
  });

  it('propagates silent: true on a successful silent callback', async () => {
    savePkceSession({
      providerId: 'onedrive',
      verifier: 'test-verifier',
      state: 'expected-state',
      silent: true,
    });
    window.location.search = '?code=fresh-code&state=expected-state';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/oauth2/v2.0/token')) {
          return {
            ok: true,
            json: async () => ({
              access_token: 'fresh-access-token',
              refresh_token: 'fresh-refresh-token',
              expires_in: 3600,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            displayName: 'Hugo',
            mail: 'hugo@example.com',
          }),
        };
      }),
    );

    const result = await handleOAuthRedirectOnBoot();
    expect(result).toEqual({
      completed: true,
      providerId: 'onedrive',
      account: { displayName: 'Hugo', email: 'hugo@example.com' },
      silent: true,
    });

    const session = loadSyncSession();
    expect(session.accessToken).toBe('fresh-access-token');
    expect(session.refreshToken).toBe('fresh-refresh-token');
    expect(sessionStorage.getItem('wardrobe_studio_onedrive_silent_attempt_v1')).toBeNull();
  });
});
