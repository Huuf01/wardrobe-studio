import type { CloudProviderId } from '../../types/wardrobe';

const PKCE_SESSION_KEY = 'wardrobe_studio_pkce_v1';

export interface PkceSessionData {
  providerId: CloudProviderId;
  verifier: string;
  state: string;
  silent?: boolean;
}

export interface OAuthCallbackParams {
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateCodeVerifier(): string {
  const bytes = new Uint8Array(64);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

export function generateState(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function getRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  return `${window.location.origin}${window.location.pathname}`;
}

export function savePkceSession(data: PkceSessionData): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(PKCE_SESSION_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function consumePkceSession(): PkceSessionData | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PKCE_SESSION_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PKCE_SESSION_KEY);
    return JSON.parse(raw) as PkceSessionData;
  } catch {
    return null;
  }
}

export function parseOAuthCallbackParams(): OAuthCallbackParams | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code') ?? undefined;
  const state = params.get('state') ?? undefined;
  const error = params.get('error') ?? undefined;
  const errorDescription = params.get('error_description') ?? undefined;

  if (!code && !error) return null;

  // Clean OAuth parameters out of the browser URL bar immediately
  params.delete('code');
  params.delete('state');
  params.delete('error');
  params.delete('error_description');
  const nextSearch = params.toString();
  const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);

  return { code, state, error, errorDescription };
}
