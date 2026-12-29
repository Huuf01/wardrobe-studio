import type { CloudProviderId } from '../../types/wardrobe';
import type {
  ActiveCloudProviderId,
  CloudAccountInfo,
  CloudProviderMeta,
  CloudSyncAdapter,
} from './types';
import { consumePkceSession, parseOAuthCallbackParams } from './pkce';
import { googleDriveAdapter } from './providers/googleDrive';
import { oneDriveAdapter } from './providers/onedrive';
import { dropboxAdapter } from './providers/dropbox';

export type {
  ActiveCloudProviderId,
  CloudAccountInfo,
  CloudProviderMeta,
  CloudSyncAdapter,
  CloudSyncManifest,
  CloudSyncStatus,
  SyncResult,
} from './types';

export const CLOUD_PROVIDERS: CloudProviderMeta[] = [
  {
    id: 'google_drive',
    label: 'Google Drive',
    folderLabel: 'Hidden appDataFolder',
    description: 'Private app-only storage inside your Google Drive. Zero clutter in My Drive.',
    envVarName: 'VITE_GOOGLE_CLIENT_ID',
    isConfigured: () => googleDriveAdapter.isConfigured(),
  },
  {
    id: 'onedrive',
    label: 'Microsoft OneDrive',
    folderLabel: 'Apps/Wardrobe Studio',
    description: 'Sandboxed OneDrive app folder using browser OAuth 2.0 + PKCE.',
    envVarName: 'VITE_ONEDRIVE_CLIENT_ID',
    isConfigured: () => oneDriveAdapter.isConfigured(),
  },
  {
    id: 'dropbox',
    label: 'Dropbox',
    folderLabel: 'Apps/Wardrobe Studio',
    description: 'Sandboxed Dropbox App Folder with offline refresh via PKCE.',
    envVarName: 'VITE_DROPBOX_CLIENT_ID',
    isConfigured: () => dropboxAdapter.isConfigured(),
  },
];

export function getCloudAdapter(id: CloudProviderId): CloudSyncAdapter | null {
  switch (id) {
    case 'google_drive':
      return googleDriveAdapter;
    case 'onedrive':
      return oneDriveAdapter;
    case 'dropbox':
      return dropboxAdapter;
    default:
      return null;
  }
}

export type OAuthBootResult =
  | { completed: true; providerId: ActiveCloudProviderId; account: CloudAccountInfo }
  | { completed: false; error: string }
  | null;

export async function handleOAuthRedirectOnBoot(): Promise<OAuthBootResult> {
  const params = parseOAuthCallbackParams();
  if (!params) return null;

  if (params.error) {
    return {
      completed: false,
      error: params.errorDescription || params.error,
    };
  }

  const pkce = consumePkceSession();
  if (!pkce || !params.code) {
    return {
      completed: false,
      error: 'OAuth sign-in session expired or did not match. Please try connecting again.',
    };
  }

  if (params.state !== pkce.state) {
    return {
      completed: false,
      error: 'OAuth state mismatch detected. Please try connecting again.',
    };
  }

  const adapter = getCloudAdapter(pkce.providerId);
  if (!adapter || !adapter.handleRedirectCallback) {
    return {
      completed: false,
      error: 'Selected cloud provider does not support redirect OAuth.',
    };
  }

  try {
    const account = await adapter.handleRedirectCallback(params.code, pkce.verifier);
    return {
      completed: true,
      providerId: adapter.id,
      account,
    };
  } catch (err) {
    return {
      completed: false,
      error: err instanceof Error ? err.message : 'Cloud sign-in failed.',
    };
  }
}
