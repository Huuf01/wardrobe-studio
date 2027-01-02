import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Upload,
  Sparkles,
  Check,
  Loader2,
  Trash2,
  ExternalLink,
  Eye,
  EyeOff,
  RotateCcw,
  Lock,
  Cloud,
  CloudOff,
  RefreshCw,
  LogOut,
  ShieldCheck,
  PlayCircle,
} from 'lucide-react';
import type { CloudSyncController } from '../../hooks/useCloudSync';
import { CLOUD_PROVIDERS } from '../../services/sync';
import {
  STYLE_PREFERENCE_OPTIONS,
  type AIProviderId,
  type AISettings,
  type ColorProfile,
  type GarmentItem,
  type ImageEditProviderId,
  type StylePreference,
} from '../../types/wardrobe';
import {
  getPersonalStyleMaturity,
  summarizePersonalStyle,
  type PersonalStyleProfile,
} from '../../services/styling/personalStyleEngine';
import {
  resetDismissedOutfits,
  resetHiddenGaps,
  resetPersonalStyleProfile,
} from '../../services/styling/storage';
import { TrainMyStyleModal } from '../outfits/TrainMyStyleModal';
import { PROVIDER_LIST, testProviderConnection } from '../../services/ai';
import {
  clearAllWardrobeData,
  formatBytes,
  getStorageUsage,
} from '../../db/database';
import {
  exportWardrobeZip,
  importWardrobeZip,
  triggerDownload,
} from '../../services/backup/zipBackup';

interface SettingsViewProps {
  settings: AISettings;
  onUpdateSettings: (next: AISettings) => void;
  garmentCount: number;
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  personalStyle: PersonalStyleProfile;
  onUpdatePersonalStyle: (next: PersonalStyleProfile) => void;
  cloudSync: CloudSyncController;
  onOpenQuickGuide?: () => void;
}

export function SettingsView({
  settings,
  onUpdateSettings,
  garmentCount,
  garments,
  colorProfile,
  personalStyle,
  onUpdatePersonalStyle,
  cloudSync,
  onOpenQuickGuide,
}: SettingsViewProps) {
  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [showTrainModal, setShowTrainModal] = useState(false);
  const [testState, setTestState] = useState<{
    status: 'idle' | 'testing' | 'ok' | 'error';
    message: string;
  }>({ status: 'idle', message: '' });
  const [storage, setStorage] = useState<{ usedBytes: number; quotaBytes: number }>({
    usedBytes: 0,
    quotaBytes: 0,
  });
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [busyBackup, setBusyBackup] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getStorageUsage().then(setStorage);
  }, [garmentCount]);

  const activeProviderMeta = PROVIDER_LIST.find((p) => p.id === settings.primaryProvider);
  const needsSecondaryImageOption =
    settings.primaryProvider === 'claude' ||
    settings.primaryProvider === 'mistral' ||
    settings.primaryProvider === 'none';

  const handleTest = async () => {
    if (settings.primaryProvider === 'none') return;
    setTestState({ status: 'testing', message: 'Testing connection…' });
    try {
      const msg = await testProviderConnection(
        settings.primaryProvider,
        settings.apiKeys[settings.primaryProvider],
        settings.models[settings.primaryProvider],
      );
      setTestState({ status: 'ok', message: msg });
    } catch (err) {
      setTestState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Connection failed.',
      });
    }
  };

  const handleExport = async () => {
    setBusyBackup(true);
    setBackupMsg(null);
    try {
      const blob = await exportWardrobeZip();
      const date = new Date().toISOString().slice(0, 10);
      triggerDownload(blob, `wardrobe-studio-backup-${date}.zip`);
      setBackupMsg(`Exported ${garmentCount} garments (${formatBytes(blob.size)}).`);
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    setBusyBackup(true);
    setBackupMsg(null);
    try {
      const res = await importWardrobeZip(file);
      setBackupMsg(
        `Imported ${res.garmentsImported} garment(s)${
          res.profileImported ? ' and your color palette' : ''
        }.`,
      );
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setBusyBackup(false);
    }
  };

  const personalStyleMaturity = getPersonalStyleMaturity(personalStyle);
  const isPersonalStyleUnlocked = personalStyleMaturity.stage !== 'learning';

  const selectStylePref = (pref: StylePreference) => {
    if (pref === 'personal_style' && !isPersonalStyleUnlocked) return;
    onUpdateSettings({
      ...settings,
      stylePreferences: [pref],
    });
  };

  const handleClearAll = async () => {
    if (
      !window.confirm(
        'Permanently delete ALL garments and your saved color palette from this browser? Export a ZIP backup first if you want to keep them.',
      )
    ) {
      return;
    }
    try {
      await clearAllWardrobeData();
      onUpdatePersonalStyle(resetPersonalStyleProfile());
      resetHiddenGaps();
      resetDismissedOutfits();
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem('wardrobe_studio_gap_wishlist_v1');
        localStorage.removeItem('wardrobe_studio_weather_v1');
        localStorage.removeItem('wardrobe_studio_bg_unified_v1');
      }
      setBackupMsg('All local wardrobe data cleared.');
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Failed to clear local data.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none">
          Settings
        </h2>
      </div>

      {/* AI Provider Configuration */}
      <section className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-5 studio-card-shadow">
        <h3 className="font-editorial text-2xl font-semibold">AI Provider</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {PROVIDER_LIST.map((p) => {
            const active = settings.primaryProvider === p.id;
            return (
              <button
                key={p.id}
                onClick={() => {
                  onUpdateSettings({
                    ...settings,
                    primaryProvider: p.id as AIProviderId,
                  });
                  setTestState({ status: 'idle', message: '' });
                }}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-[#1F1D1A] text-[#FAF9F6] border-[#1F1D1A]'
                    : 'bg-[#FAF9F6] text-[#3E3A34] border-[#E5E0D7] hover:border-[#C5BCAC]'
                }`}
              >
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>{p.label}</span>
                  {active && <Check className="w-4 h-4" />}
                </div>
                <div
                  className={`text-[11px] mt-1 ${
                    active ? 'text-white/75' : 'text-[#686259]'
                  }`}
                >
                  {p.id === 'none'
                    ? 'Offline cutouts & manual tagging'
                    : p.supportsImageEdit
                      ? 'Vision + AI Flat-Lay Image Edit'
                      : 'Vision & Styling (Offline Cutout)'}
                </div>
              </button>
            );
          })}
        </div>

        {settings.primaryProvider !== 'none' && activeProviderMeta && (
          <div className="space-y-4 pt-2 border-t border-[#ECE7DD]">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="settings-api-key"
                    className="text-[11px] uppercase tracking-wider text-[#5E584F]"
                  >
                    {activeProviderMeta.label} API Key
                  </label>
                  {activeProviderMeta.docsUrl && (
                    <a
                      href={activeProviderMeta.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-[#6E5438] hover:underline"
                    >
                      Get key
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="settings-api-key"
                    type={showKey[settings.primaryProvider] ? 'text' : 'password'}
                    value={settings.apiKeys[settings.primaryProvider]}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        apiKeys: {
                          ...settings.apiKeys,
                          [settings.primaryProvider]: e.target.value,
                        },
                      })
                    }
                    placeholder={activeProviderMeta.keyPlaceholder}
                    className="w-full pr-10 pl-3.5 py-2.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-sm"
                  />
                  <button
                    type="button"
                    aria-label={showKey[settings.primaryProvider] ? 'Hide API key' : 'Show API key'}
                    onClick={() =>
                      setShowKey((prev) => ({
                        ...prev,
                        [settings.primaryProvider]: !prev[settings.primaryProvider],
                      }))
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-w-6 min-h-6 w-6 h-6 flex items-center justify-center rounded text-[#5E584F] hover:text-[#1F1D1A] cursor-pointer"
                  >
                    {showKey[settings.primaryProvider] ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-vision-model"
                  className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
                >
                  Vision Model Name
                </label>
                <input
                  id="settings-vision-model"
                  type="text"
                  value={settings.models[settings.primaryProvider]}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      models: {
                        ...settings.models,
                        [settings.primaryProvider]: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-sm font-mono"
                />
              </div>
            </div>

            {settings.primaryProvider === 'gemini' && (
              <div className="max-w-sm">
                <label
                  htmlFor="settings-gemini-image-model"
                  className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
                >
                  Gemini Image-Edit Model
                </label>
                <input
                  id="settings-gemini-image-model"
                  type="text"
                  value={settings.models.geminiImage}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      models: { ...settings.models, geminiImage: e.target.value },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-xs font-mono"
                />
              </div>
            )}

            {settings.primaryProvider === 'openai' && (
              <div className="max-w-sm">
                <label
                  htmlFor="settings-openai-image-model"
                  className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
                >
                  OpenAI Image-Edit Model
                </label>
                <input
                  id="settings-openai-image-model"
                  type="text"
                  value={settings.models.openaiImage}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      models: { ...settings.models, openaiImage: e.target.value },
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-xs font-mono"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => void handleTest()}
                disabled={testState.status === 'testing'}
                className="btn-sage inline-flex items-center gap-2 px-4 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer"
              >
                {testState.status === 'testing' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Test Connection
              </button>
              {testState.message && (
                <span
                  className={`text-xs ${
                    testState.status === 'ok'
                      ? 'text-[#34502A]'
                      : testState.status === 'error'
                        ? 'text-[#9A422B]'
                        : 'text-[#686259]'
                  }`}
                >
                  {testState.message}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Secondary Image Edit Key for Claude / Mistral / Offline */}
        {needsSecondaryImageOption && (
          <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#EAE4DA] space-y-3">
            <div>
              <h4 className="text-xs font-medium uppercase tracking-wider text-[#554F47]">
                Optional AI &ldquo;Iron & Flat-Lay&rdquo; Key
              </h4>
              <p className="text-xs text-[#686259] mt-0.5">
                {settings.primaryProvider === 'claude'
                  ? 'Claude does not offer image-to-image editing. You can keep using free Offline Cutouts, or optionally add a Gemini/OpenAI key just for studio flat-lay generation.'
                  : settings.primaryProvider === 'mistral'
                    ? 'Mistral handles vision & styling but does not offer image-to-image editing. Keep free Offline Cutouts, or add a Gemini/OpenAI key for AI flat-lays.'
                    : 'Optionally add a Gemini or OpenAI key only for AI flat-lay image generation.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <select
                aria-label="Secondary image-edit provider"
                value={settings.secondaryImageProvider}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    secondaryImageProvider: e.target.value as ImageEditProviderId,
                  })
                }
                className="px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-xs"
              >
                <option value="none">None (Offline Cutout Only)</option>
                <option value="gemini">Google Gemini (Image Edit)</option>
                <option value="openai">OpenAI (Image Edit)</option>
              </select>
              {settings.secondaryImageProvider !== 'none' && (
                <input
                  type="password"
                  aria-label="Secondary image-edit API key"
                  value={settings.apiKeys[settings.secondaryImageProvider]}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      apiKeys: {
                        ...settings.apiKeys,
                        [settings.secondaryImageProvider as 'gemini' | 'openai']: e.target.value,
                      },
                    })
                  }
                  placeholder={`Paste ${settings.secondaryImageProvider === 'gemini' ? 'Gemini' : 'OpenAI'} API key…`}
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-xs"
                />
              )}
            </div>
          </div>
        )}

      </section>

      {/* Style Preferences */}
      <section className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-4">
        <h3 className="font-editorial text-2xl font-semibold">
          Style Preferences
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {STYLE_PREFERENCE_OPTIONS.map((opt) => {
            const locked = opt.id === 'personal_style' && !isPersonalStyleUnlocked;
            const on = !locked && settings.stylePreferences[0] === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={locked}
                onClick={() => selectStylePref(opt.id)}
                className={`p-3.5 rounded-2xl border text-left transition-colors ${
                  locked
                    ? 'bg-[#F5F2EC] border-[#E5E0D7] text-[#5E584F] cursor-not-allowed'
                    : on
                      ? 'bg-[#F4F0E8] border-[#8B6F4E] text-[#1F1D1A] cursor-pointer'
                      : 'bg-[#FAF9F6] border-[#E5E0D7] text-[#554F47] hover:border-[#C5BCAC] cursor-pointer'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span>{opt.label}</span>
                  {locked ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#E5E0D7] text-[10px] font-medium text-[#5E584F] shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      {personalStyle.totalDecisions}/10
                    </span>
                  ) : (
                    on && <Check className="w-4 h-4 text-[#6E5438] shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-[#5E584F] mt-1">
                  {locked
                    ? `${10 - personalStyle.totalDecisions} more decisions to unlock.`
                    : opt.description}
                </p>
              </button>
            );
          })}
        </div>

        {/* Personal Style Summary & Controls */}
        {(() => {
          const maturity = getPersonalStyleMaturity(personalStyle);
          const summary = summarizePersonalStyle(personalStyle);
          return (
            <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#EAE4DA] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#1F1D1A]">
                    Personal Style Learning
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      maturity.stage === 'refined'
                        ? 'bg-[#EEF3EC] border-[#C9D8C3] text-[#34502A]'
                        : maturity.stage === 'active'
                          ? 'bg-[#F4F0E8] border-[#DFD2BE] text-[#6B5030]'
                          : 'bg-white border-[#E5E0D7] text-[#686259]'
                    }`}
                  >
                    {maturity.label}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowTrainModal(true)}
                    className="btn-sage inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Train My Style
                  </button>
                  {personalStyle.totalDecisions > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Reset your learned Personal Style profile back to zero?')) {
                          onUpdatePersonalStyle(resetPersonalStyleProfile());
                          if (settings.stylePreferences[0] === 'personal_style') {
                            onUpdateSettings({
                              ...settings,
                              stylePreferences: ['classic_balanced'],
                            });
                          }
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#DED8CE] text-xs text-[#686259] hover:text-[#9A422B] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {personalStyle.totalDecisions === 0 ? (
                <p className="text-[11px] text-[#686259] leading-relaxed">
                  Click <strong>Thumbs Up / Save / Thumbs Down</strong> on Outfits or Gap Analysis
                  recommendations — or launch <strong>Train My Style</strong> — to teach the app
                  your preferences locally ($0, 0 tokens).
                </p>
              ) : (
                <div className="space-y-1 text-xs text-[#4F4941]">
                  {summary.leansToward.length > 0 && (
                    <p>
                      <strong className="text-[#34502A]">Leans toward:</strong>{' '}
                      {summary.leansToward.join(', ')}
                    </p>
                  )}
                  {summary.tendsToSkip.length > 0 && (
                    <p>
                      <strong className="text-[#8E432A]">Tends to skip:</strong>{' '}
                      {summary.tendsToSkip.join(', ')}
                    </p>
                  )}
                  <p className="text-[10px] text-[#5E584F] pt-0.5">
                    Learned from {personalStyle.outfitDecisions} outfit +{' '}
                    {personalStyle.gapDecisions} gap decisions (included in ZIP backups).
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {showTrainModal && (
        <TrainMyStyleModal
          garments={garments}
          colorProfile={colorProfile}
          stylePreferences={settings.stylePreferences}
          personalStyle={personalStyle}
          onUpdatePersonalStyle={onUpdatePersonalStyle}
          onClose={() => setShowTrainModal(false)}
        />
      )}

      {/* Cloud Sync (Bring Your Own Cloud) */}
      <section className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-5 studio-card-shadow">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-editorial text-2xl font-semibold">
            Cloud Sync
          </h3>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E9EAE2] border border-[#C9CEC0] text-[11px] font-medium text-[#464F3E] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            AI keys never synced
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {CLOUD_PROVIDERS.map((provider) => {
            const configured = provider.isConfigured();
            const isConnected = cloudSync.providerId === provider.id;
            return (
              <div
                key={provider.id}
                className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 transition-colors ${
                  isConnected
                    ? 'bg-[#F4F5EF] border-[#5F6857]'
                    : 'bg-[#FAF9F6] border-[#E5E0D7]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[#25231E]">
                    {provider.label}
                  </span>
                  {isConnected && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#5F6857] text-[#FAF7F2] text-[10px] font-medium">
                      <Check className="w-2.5 h-2.5" />
                      Active
                    </span>
                  )}
                </div>

                {configured ? (
                  isConnected ? (
                    <button
                      type="button"
                      onClick={() => void cloudSync.disconnect()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full bg-white border border-[#DED8CE] text-xs font-medium text-[#554F47] hover:text-[#9A422B] hover:border-[#E6CFC6] cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={cloudSync.status === 'syncing'}
                      onClick={() => void cloudSync.connect(provider.id)}
                      className="btn-sage inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      Connect
                    </button>
                  )
                ) : (
                  <p className="text-[10px] text-[#5E584F] bg-white border border-[#E5E0D7] rounded-xl px-2.5 py-2 leading-relaxed">
                    Add <code className="font-mono text-[#554F47]">{provider.envVarName}</code> in{' '}
                    <code className="font-mono text-[#554F47]">.env.local</code>
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {cloudSync.providerId !== 'none' && (
          <div className="p-4 rounded-2xl bg-[#FAF9F6] border border-[#EAE4DA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 text-xs text-[#4F4941]">
              <div className="flex flex-wrap items-center gap-2">
                {cloudSync.status === 'offline' ? (
                  <CloudOff className="w-4 h-4 text-[#7F5624]" />
                ) : (
                  <Cloud className="w-4 h-4 text-[#5F6857]" />
                )}
                <span className="font-medium text-[#25231E]">
                  {cloudSync.account?.displayName ||
                    CLOUD_PROVIDERS.find((p) => p.id === cloudSync.providerId)?.label}
                </span>
                {cloudSync.account?.email &&
                  cloudSync.account.email !== cloudSync.account.displayName && (
                    <span className="text-[#686259]">({cloudSync.account.email})</span>
                  )}
                {cloudSync.pendingChanges && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F8EFE4] border border-[#E4CEB2] text-[10px] font-medium text-[#7F5624]">
                    Pending
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#686259]">
                {cloudSync.lastSyncedAt
                  ? `Last synced: ${new Date(cloudSync.lastSyncedAt).toLocaleString()}`
                  : 'Not synced yet'}
              </p>
            </div>

            <button
              type="button"
              disabled={cloudSync.status === 'syncing' || cloudSync.status === 'offline'}
              onClick={() => void cloudSync.syncNow()}
              className="btn-sage inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${cloudSync.status === 'syncing' ? 'animate-spin' : ''}`}
              />
              {cloudSync.status === 'syncing' ? 'Syncing…' : 'Sync Now'}
            </button>
          </div>
        )}

        {cloudSync.error && (
          <p className="text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E6CFC6] rounded-xl px-3.5 py-2">
            {cloudSync.error}
          </p>
        )}
      </section>

      {/* Quick Guide Replay */}
      {onOpenQuickGuide && (
        <section className="bg-white rounded-3xl border border-[#E5E0D7] p-6 flex items-center justify-between gap-3">
          <h3 className="font-editorial text-2xl font-semibold">Quick Guide</h3>
          <button
            type="button"
            onClick={onOpenQuickGuide}
            className="btn-parchment inline-flex items-center gap-2 px-4 py-2 text-xs font-medium cursor-pointer shrink-0"
          >
            <PlayCircle className="w-4 h-4 text-[#5F6857]" />
            Quick Guide
          </button>
        </section>
      )}

      {/* Privacy Promise */}
      <section className="bg-[#F3ECE2] rounded-3xl border border-[#DDD4C6] p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#5F6857]" />
          <h3 className="font-editorial text-2xl font-semibold text-[#25231E]">
            Your Privacy Promise
          </h3>
        </div>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#3C3831]">
          <li className="bg-white/75 rounded-2xl border border-[#E5DDD0] px-3.5 py-2.5">
            <strong className="text-[#25231E] block">Zero data sold</strong>
            No ads, no tracking pixels, and no third-party data brokers.
          </li>
          <li className="bg-white/75 rounded-2xl border border-[#E5DDD0] px-3.5 py-2.5">
            <strong className="text-[#25231E] block">Minimal data only</strong>
            We never ask for or log your age, gender, or GPS location.
          </li>
          <li className="bg-white/75 rounded-2xl border border-[#E5DDD0] px-3.5 py-2.5">
            <strong className="text-[#25231E] block">Stays on your device</strong>
            Your closet photos, outfits, and color palette live locally (or in your own cloud).
          </li>
          <li className="bg-white/75 rounded-2xl border border-[#E5DDD0] px-3.5 py-2.5">
            <strong className="text-[#25231E] block">Selfies deleted immediately</strong>
            Photos for color analysis are processed in memory and discarded right after.
          </li>
        </ul>
      </section>

      {/* Backup, Sample Data & Storage */}
      <section className="bg-white rounded-3xl border border-[#E5E0D7] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-editorial text-2xl font-semibold">Backup & Local Data</h3>
          <div className="text-xs text-[#686259] bg-[#FAF9F6] border border-[#EAE4DA] px-3 py-1.5 rounded-full">
            {formatBytes(storage.usedBytes)}
          </div>
        </div>

        <input
          ref={importRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            void handleImport(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={() => void handleExport()}
            disabled={busyBackup || garmentCount === 0}
            className="btn-sage inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium disabled:opacity-45 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Export Backup (.zip)
          </button>
          <button
            onClick={() => importRef.current?.click()}
            disabled={busyBackup}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#DED8CE] text-xs font-medium text-[#1F1D1A] hover:bg-[#F5F2EC] cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Import Backup (.zip)
          </button>
          <button
            onClick={() => void handleClearAll()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-[#E6CFC6] text-xs font-medium text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer sm:ml-auto"
          >
            <Trash2 className="w-4 h-4" />
            Clear All Data
          </button>
        </div>

        {backupMsg && (
          <p className="text-xs text-[#34502A] bg-[#EEF3EC] border border-[#C9D8C3] rounded-xl px-3.5 py-2">
            {backupMsg}
          </p>
        )}
      </section>
    </div>
  );
}
