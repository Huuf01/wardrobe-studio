import { useId, useRef, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  Palette,
  Shirt,
  ArrowRight,
  ArrowLeft,
  Check,
  Cloud,
  Loader2,
  X,
} from 'lucide-react';
import type { AIProviderId, AISettings } from '../../types/wardrobe';
import type { CloudSyncController } from '../../hooks/useCloudSync';
import { PROVIDER_LIST } from '../../services/ai';
import { CLOUD_PROVIDERS } from '../../services/sync';
import { useDialogA11y } from '../../hooks/useDialogA11y';

export const ONBOARDING_STEP_KEY = 'wardrobe_studio_onboarding_step_v1';

type OnboardingStep = 1 | 2 | 3 | 4;

interface OnboardingModalProps {
  settings: AISettings;
  onUpdateSettings: (next: AISettings) => void;
  cloudSync: CloudSyncController;
  hasColorProfile: boolean;
  garmentCount: number;
  onComplete: (action?: 'palette' | 'add') => void;
}

function readSavedStep(): OnboardingStep {
  try {
    const raw = localStorage.getItem(ONBOARDING_STEP_KEY);
    if (raw) {
      localStorage.removeItem(ONBOARDING_STEP_KEY);
      if (raw === '2' || raw === '3' || raw === '4') {
        return Number(raw) as OnboardingStep;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 1;
}

function clearSavedStep(): void {
  try {
    localStorage.removeItem(ONBOARDING_STEP_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function OnboardingModal({
  settings,
  onUpdateSettings,
  cloudSync,
  hasColorProfile,
  garmentCount,
  onComplete,
}: OnboardingModalProps) {
  const [step, setStep] = useState<OnboardingStep>(() => readSavedStep());
  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>(
    settings.primaryProvider,
  );
  const [keyDraft, setKeyDraft] = useState(
    settings.primaryProvider !== 'none'
      ? settings.apiKeys[settings.primaryProvider] ?? ''
      : '',
  );
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const finish = (action?: 'palette' | 'add') => {
    clearSavedStep();
    onComplete(action);
  };

  useDialogA11y({ open: true, onClose: () => finish(), containerRef: dialogRef });

  const configuredProviders = CLOUD_PROVIDERS.filter((p) => p.isConfigured());
  const activeCloudMeta = CLOUD_PROVIDERS.find((p) => p.id === cloudSync.providerId);

  const handleConnectCloud = async (providerId: 'google_drive' | 'onedrive' | 'dropbox') => {
    setConnectingId(providerId);
    try {
      // Persist next step so redirect-based OAuth (OneDrive, Dropbox) resumes on Step 2
      localStorage.setItem(ONBOARDING_STEP_KEY, '2');
    } catch {
      // Ignore storage access errors
    }
    try {
      await cloudSync.connect(providerId);
    } finally {
      setConnectingId(null);
    }
  };

  const commitStep2 = () => {
    const next: AISettings = {
      ...settings,
      primaryProvider: selectedProvider,
      apiKeys: {
        ...settings.apiKeys,
        ...(selectedProvider !== 'none' ? { [selectedProvider]: keyDraft.trim() } : {}),
      },
    };
    onUpdateSettings(next);
    setStep(3);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1D1A]/45 backdrop-blur-xs p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-xl max-h-[90dvh] flex flex-col bg-[#FAF9F6] rounded-3xl border border-[#E5E0D7] shadow-2xl overflow-hidden"
      >
        {/* Progress Header */}
        <div className="px-6 pt-6 pb-4 border-b border-[#E5E0D7] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {([1, 2, 3, 4] as OnboardingStep[]).map((s) => (
              <span
                key={s}
                className={`h-1.5 rounded-full transition-all ${
                  s === step
                    ? 'w-8 bg-[#1F1D1A]'
                    : s < step
                      ? 'w-4 bg-[#8B6F4E]'
                      : 'w-4 bg-[#DFD9CE]'
                }`}
              />
            ))}
            <span className="ml-2 text-[11px] uppercase tracking-[0.12em] text-[#5E584F]">
              Step {step} of 4
            </span>
          </div>
          <button
            onClick={() => finish()}
            className="p-1.5 rounded-lg text-[#5E584F] hover:bg-[#ECE7DD] hover:text-[#1F1D1A] cursor-pointer"
            aria-label="Skip setup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 md:p-8 overflow-y-auto">
          {step === 1 && (
            <div className="space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-[#EFECE6] flex items-center justify-center text-[#5F6857]">
                <Cloud className="w-6 h-6" />
              </div>
              <div>
                <h2 id={titleId} className="font-editorial text-3xl font-semibold text-[#1F1D1A]">
                  Welcome to Wardrobe Studio
                </h2>
                <p className="text-sm text-[#5E584F] mt-1.5">
                  Sync your closet across phone and laptop using your own cloud account — or use it offline on this device.
                </p>
              </div>

              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#EEF3EC] border border-[#D4E0CE] text-xs text-[#384F30]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Zero server storage. AI API keys are never synced to the cloud.</span>
              </div>

              {cloudSync.providerId !== 'none' && activeCloudMeta ? (
                <div className="p-4 rounded-2xl bg-[#EEF3EC] border border-[#D4E0CE] space-y-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#2F4528]">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Connected to {activeCloudMeta.label}</span>
                  </div>
                  {cloudSync.account?.displayName && (
                    <p className="text-xs text-[#384F30] pl-6">
                      {cloudSync.account.displayName}
                      {cloudSync.account.email ? ` (${cloudSync.account.email})` : ''}
                    </p>
                  )}
                </div>
              ) : configuredProviders.length > 0 ? (
                <div className="space-y-2.5">
                  {configuredProviders.map((provider) => {
                    const isConnecting =
                      connectingId === provider.id || cloudSync.status === 'syncing';
                    return (
                      <div
                        key={provider.id}
                        className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white border border-[#E5E0D7]"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#1F1D1A]">
                            {provider.label}
                          </div>
                          <div className="text-[11px] text-[#5E584F] truncate">
                            {provider.folderLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(connectingId)}
                          onClick={() => void handleConnectCloud(provider.id)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full btn-sage text-xs font-medium shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          {isConnecting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Connect
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-white border border-[#E5E0D7] text-xs text-[#5E584F]">
                  No cloud sync providers are configured for this build yet. You can keep everything offline on this device or add a Client ID later in Settings.
                </div>
              )}

              {cloudSync.error && (
                <div className="p-3 rounded-xl bg-[#FDF2F0] border border-[#EBC9C3] text-xs text-[#8A3B2E]">
                  {cloudSync.error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-2">
                {cloudSync.providerId === 'none' && configuredProviders.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs text-[#5E584F] hover:text-[#1F1D1A] underline underline-offset-4 cursor-pointer"
                  >
                    Skip — use offline only
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 id={titleId} className="font-editorial text-3xl font-semibold text-[#1F1D1A]">
                  AI Provider (Optional)
                </h2>
                <p className="text-sm text-[#5E584F] mt-1.5">
                  Add your own API key for smart tagging and palette photo analysis, or stay 100% offline.
                </p>
              </div>

              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#EEF3EC] border border-[#D4E0CE] text-xs text-[#384F30]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>API keys stay strictly on this device and are never synced to cloud.</span>
              </div>

              <div className="space-y-2.5">
                <label className="text-xs font-medium uppercase tracking-wider text-[#5E584F]">
                  AI Provider
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PROVIDER_LIST.map((p) => {
                    const active = selectedProvider === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedProvider(p.id);
                          setKeyDraft(p.id !== 'none' ? settings.apiKeys[p.id] ?? '' : '');
                        }}
                        className={`text-left px-3.5 py-2.5 rounded-xl border text-xs transition-all cursor-pointer ${
                          active
                            ? 'bg-[#1F1D1A] text-[#FAF9F6] border-[#1F1D1A]'
                            : 'bg-white border-[#E5E0D7] text-[#3E3A34] hover:border-[#BDB5A7]'
                        }`}
                      >
                        <div className="font-medium flex items-center justify-between">
                          <span>{p.label}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            active ? 'text-white/85' : 'text-[#5E584F]'
                          }`}
                        >
                          {p.id === 'none'
                            ? 'Free offline cutouts & presets'
                            : p.supportsImageEdit
                              ? 'Vision + AI Flat-Lay'
                              : 'Vision & styling (offline cutout)'}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {selectedProvider !== 'none' && (
                  <div className="pt-2">
                    <input
                      type="password"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      aria-label={`${PROVIDER_LIST.find((x) => x.id === selectedProvider)?.label} API key`}
                      placeholder={`${PROVIDER_LIST.find((x) => x.id === selectedProvider)?.label} API key`}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#DED8CE] text-sm focus:border-[#1F1D1A] focus-visible:ring-2 focus-visible:ring-[#25231E]"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#5E584F] hover:text-[#1F1D1A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={commitStep2}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
                >
                  Continue
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-[#EFECE6] flex items-center justify-center text-[#8B6F4E]">
                <Palette className="w-6 h-6" />
              </div>
              <div>
                <h2 id={titleId} className="font-editorial text-3xl font-semibold text-[#1F1D1A]">
                  Your Color Palette
                </h2>
                <p className="text-sm text-[#5E584F] mt-1.5">
                  {hasColorProfile
                    ? 'Your saved seasonal color palette is ready.'
                    : 'Analyze daylight photos or pick a seasonal preset.'}
                </p>
              </div>

              {hasColorProfile && (
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-[#EEF3EC] border border-[#D4E0CE] text-xs text-[#2F4528]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>Synced from your cloud account</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                {hasColorProfile ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
                    >
                      Continue
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => finish('palette')}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-white border border-[#DED8CE] text-[#3E3A34] text-sm font-medium hover:bg-[#F5F2EC] cursor-pointer"
                    >
                      Review Palette
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => finish('palette')}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      Set Up Palette Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-white border border-[#DED8CE] text-[#3E3A34] text-sm font-medium hover:bg-[#F5F2EC] cursor-pointer"
                    >
                      Skip for Now
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 text-xs text-[#5E584F] hover:text-[#1F1D1A] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-[#EFECE6] flex items-center justify-center text-[#1F1D1A]">
                <Shirt className="w-6 h-6" />
              </div>
              <div>
                <h2 id={titleId} className="font-editorial text-3xl font-semibold text-[#1F1D1A]">
                  {garmentCount > 0 ? 'Your Closet Is Ready' : 'Build Your Closet'}
                </h2>
                <p className="text-sm text-[#5E584F] mt-1.5">
                  {garmentCount > 0
                    ? `${garmentCount} piece${garmentCount === 1 ? '' : 's'} synced and ready to style.`
                    : 'Upload photos of your clothes to start building your closet.'}
                </p>
              </div>

              {garmentCount > 0 ? (
                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => finish()}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full btn-sage text-sm font-medium cursor-pointer"
                  >
                    Open My Synced Closet ({garmentCount})
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => finish('add')}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-white border border-[#DED8CE] text-[#3E3A34] text-sm font-medium hover:bg-[#F5F2EC] cursor-pointer"
                  >
                    Add More Clothes
                  </button>
                </div>
              ) : (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => finish('add')}
                    className="w-full flex flex-col items-start p-4 rounded-2xl btn-sage text-left cursor-pointer"
                  >
                    <Shirt className="w-5 h-5 mb-2" />
                    <span className="text-sm font-medium">Add My First Clothes</span>
                    <span className="text-[11px] text-white/85 mt-1">
                      Upload one or multiple photos
                    </span>
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#5E584F] hover:text-[#1F1D1A] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                {garmentCount === 0 && (
                  <button
                    type="button"
                    onClick={() => finish()}
                    className="text-xs text-[#5E584F] hover:text-[#1F1D1A] underline underline-offset-4 cursor-pointer"
                  >
                    Go to empty closet
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
