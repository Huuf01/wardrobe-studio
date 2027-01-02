import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_AI_SETTINGS } from '../../services/ai/settings';
import type { CloudSyncController } from '../../hooks/useCloudSync';
import { OnboardingModal, ONBOARDING_STEP_KEY } from './OnboardingModal';

vi.mock('../../services/sync', () => ({
  CLOUD_PROVIDERS: [
    {
      id: 'onedrive',
      label: 'Microsoft OneDrive',
      folderLabel: 'Apps/Wardrobe Studio',
      description: 'Sandboxed OneDrive app folder.',
      envVarName: 'VITE_ONEDRIVE_CLIENT_ID',
      isConfigured: () => true,
    },
    {
      id: 'google_drive',
      label: 'Google Drive',
      folderLabel: 'Hidden appDataFolder',
      description: 'Private app-only storage.',
      envVarName: 'VITE_GOOGLE_CLIENT_ID',
      isConfigured: () => false,
    },
  ],
}));

function makeCloudSync(overrides?: Partial<CloudSyncController>): CloudSyncController {
  return {
    status: 'disconnected',
    providerId: 'none',
    account: null,
    lastSyncedAt: null,
    pendingChanges: false,
    error: null,
    connect: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
    syncNow: vi.fn(async () => {}),
    markPersonalStyleDirty: vi.fn(),
    ...overrides,
  };
}

describe('OnboardingModal (4-step setup)', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('starts on Step 1 (Cloud Sync), shows only configured providers, and advances through all 4 steps', () => {
    const onUpdateSettings = vi.fn();
    const onComplete = vi.fn();

    render(
      <OnboardingModal
        settings={DEFAULT_AI_SETTINGS}
        onUpdateSettings={onUpdateSettings}
        cloudSync={makeCloudSync()}
        hasColorProfile={false}
        garmentCount={0}
        onComplete={onComplete}
      />,
    );

    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
    expect(screen.getByText('Microsoft OneDrive')).toBeInTheDocument();
    expect(screen.queryByText('Google Drive')).not.toBeInTheDocument();
    expect(screen.queryByText(/Zero server storage/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Skip — use offline only/i }));
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'AI Provider' })).toBeInTheDocument();
    expect(screen.queryByText(/API keys stay strictly on this device/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Google Gemini' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'OpenAI (ChatGPT)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Offline / Manual Only' })).toBeInTheDocument();
    expect(screen.queryByText('Anthropic Claude')).not.toBeInTheDocument();
    expect(screen.queryByText('Mistral AI')).not.toBeInTheDocument();
    expect(screen.queryByText('Vision + AI Flat-Lay')).not.toBeInTheDocument();
    expect(screen.queryByText('Free offline cutouts & presets')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    expect(onUpdateSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Skip for Now/i }));
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();
    expect(screen.getByText('Build Your Closet')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Go to empty closet/i }));
    expect(onComplete).toHaveBeenCalledWith(undefined);
  });

  it('persists Step 2 before OAuth redirect and resumes directly on Step 2 after return', () => {
    const connectSpy = vi.fn(async () => {});
    const { unmount } = render(
      <OnboardingModal
        settings={DEFAULT_AI_SETTINGS}
        onUpdateSettings={vi.fn()}
        cloudSync={makeCloudSync({ connect: connectSpy })}
        hasColorProfile={false}
        garmentCount={0}
        onComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(connectSpy).toHaveBeenCalledWith('onedrive');
    expect(localStorage.getItem(ONBOARDING_STEP_KEY)).toBe('2');
    unmount();

    // Simulate returning from Microsoft OAuth redirect
    render(
      <OnboardingModal
        settings={DEFAULT_AI_SETTINGS}
        onUpdateSettings={vi.fn()}
        cloudSync={makeCloudSync({
          status: 'idle',
          providerId: 'onedrive',
          account: { displayName: 'Hugo' },
        })}
        hasColorProfile={false}
        garmentCount={0}
        onComplete={vi.fn()}
      />,
    );

    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    // Saved key should be consumed cleanly
    expect(localStorage.getItem(ONBOARDING_STEP_KEY)).toBeNull();
  });

  it('shows synced-cloud messaging on Steps 3 & 4 when palette and garments already exist', () => {
    localStorage.setItem(ONBOARDING_STEP_KEY, '3');
    const onComplete = vi.fn();

    render(
      <OnboardingModal
        settings={DEFAULT_AI_SETTINGS}
        onUpdateSettings={vi.fn()}
        cloudSync={makeCloudSync({ providerId: 'onedrive', status: 'idle' })}
        hasColorProfile={true}
        garmentCount={5}
        onComplete={onComplete}
      />,
    );

    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();
    expect(screen.getByText('Synced from your cloud account')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Continue/i }));
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();
    expect(screen.getByText('Your Closet Is Ready')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Open My Synced Closet \(5\)/i }));
    expect(onComplete).toHaveBeenCalledWith(undefined);
  });
});
