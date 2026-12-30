import type { ReactNode } from 'react';
import {
  Shirt,
  Palette,
  Layers,
  Sparkles,
  Calendar,
  Settings,
  Plus,
  PauseCircle,
  Zap,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import type { AISettings, CloudProviderId } from '../../types/wardrobe';
import type { CloudSyncStatus } from '../../services/sync';
import { getActiveVisionProvider } from '../../services/ai';

export type AppTab = 'wardrobe' | 'outfits' | 'plan' | 'gaps' | 'palette' | 'settings';

export interface AppShellCloudSyncProps {
  status: CloudSyncStatus;
  providerId: CloudProviderId;
  lastSyncedAt: number | null;
  pendingChanges: boolean;
  onSyncNow: () => void;
  onOpenSettings: () => void;
}

interface AppShellProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  onOpenAdd: () => void;
  settings: AISettings;
  onToggleAIPaused: () => void;
  garmentCount: number;
  hasPalette: boolean;
  cloudSync?: AppShellCloudSyncProps;
  children: ReactNode;
}

const NAV_ITEMS: {
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: typeof Shirt;
}[] = [
  { id: 'wardrobe', label: 'Wardrobe', shortLabel: 'Closet', icon: Shirt },
  { id: 'outfits', label: 'Outfits', shortLabel: 'Outfits', icon: Layers },
  { id: 'plan', label: 'Plan', shortLabel: 'Plan', icon: Calendar },
  { id: 'gaps', label: 'Gap Analysis', shortLabel: 'Gaps', icon: Sparkles },
  { id: 'palette', label: 'Color Palette', shortLabel: 'Palette', icon: Palette },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

export function AppShell({
  activeTab,
  onTabChange,
  onOpenAdd,
  settings,
  onToggleAIPaused,
  garmentCount,
  hasPalette,
  cloudSync,
  children,
}: AppShellProps) {
  const hasConfiguredKey =
    settings.primaryProvider !== 'none' &&
    Boolean(settings.apiKeys[settings.primaryProvider]?.trim());
  const aiActive = Boolean(getActiveVisionProvider(settings));

  const providerLabelMap = {
    gemini: 'Gemini',
    openai: 'OpenAI',
    claude: 'Claude',
    mistral: 'Mistral',
    none: 'Offline',
  };

  return (
    <div className="min-h-screen max-w-full overflow-x-hidden bg-[#FAF7F2] text-[#25231E] flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-[#E3DBD0] bg-[#F5F0E8]/90 backdrop-blur-sm z-40">
        <div className="px-6 pt-7 pb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#5F6857] flex items-center justify-center text-[#FAF7F2]">
              <Shirt className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="font-editorial text-2xl font-semibold leading-none tracking-tight">
                Wardrobe Studio
              </h1>
            </div>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 px-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#5F6857] text-[#FAF7F2] font-medium'
                    : 'text-[#554F47] hover:bg-[#EAE2D6] hover:text-[#25231E]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
                  {item.label}
                </span>
                {item.id === 'wardrobe' && (
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full ${
                      active ? 'bg-[#3E4538] text-[#FAF7F2]' : 'bg-[#E6DEC9] text-[#464037]'
                    }`}
                  >
                    {garmentCount}
                  </span>
                )}
                {item.id === 'palette' && !hasPalette && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      active ? 'bg-[#F0C98E]' : 'bg-[#A85332]'
                    }`}
                    title="Palette not set yet"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E3DBD0]">
          <button
            onClick={onOpenAdd}
            className="w-full btn-sage flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Clothes
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 max-w-full md:pl-64 flex flex-col min-h-screen">
        {/* Top Bar */}
        <header className="sticky top-0 z-40 h-14 sm:h-16 w-full max-w-full bg-[#FAF7F2]/92 backdrop-blur-md border-b border-[#E3DBD0] px-3 sm:px-4 md:px-8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 md:hidden min-w-0 shrink">
            <div className="w-7 h-7 rounded-full bg-[#5F6857] flex items-center justify-center text-[#FAF7F2] shrink-0">
              <Shirt className="w-3.5 h-3.5" />
            </div>
            <span className="font-editorial text-lg sm:text-xl font-semibold whitespace-nowrap truncate">
              <span className="sm:hidden">Wardrobe</span>
              <span className="hidden sm:inline">Wardrobe Studio</span>
            </span>
          </div>

          <div className="hidden md:block text-sm text-[#5E584F]">
            {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
          </div>

          <div className="flex items-center gap-2">
            {/* Subtle Cloud Sync Status Pill */}
            {cloudSync && cloudSync.providerId !== 'none' && (
              <button
                onClick={() => {
                  if (cloudSync.status === 'error') {
                    cloudSync.onOpenSettings();
                  } else {
                    cloudSync.onSyncNow();
                  }
                }}
                disabled={cloudSync.status === 'syncing'}
                title={
                  cloudSync.status === 'error'
                    ? 'Sync issue — open Settings to inspect or reconnect'
                    : cloudSync.status === 'offline'
                      ? 'Offline — changes queued locally and will sync when back online'
                      : cloudSync.lastSyncedAt
                        ? `Last synced ${new Date(cloudSync.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} — click to sync now`
                        : 'Click to sync now'
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer disabled:cursor-wait ${
                  cloudSync.status === 'error'
                    ? 'bg-[#FCF2EE] border-[#E6CFC6] text-[#9A422B] hover:bg-[#F7E5DD]'
                    : cloudSync.status === 'offline'
                      ? 'bg-[#F8EFE4] border-[#E4CEB2] text-[#7F5624] hover:bg-[#F3E5D3]'
                      : cloudSync.status === 'syncing'
                        ? 'bg-[#E9EAE2] border-[#C9CEC0] text-[#464F3E]'
                        : 'bg-[#E9EAE2] border-[#C9CEC0] text-[#464F3E] hover:bg-[#DFE2D6]'
                }`}
              >
                {cloudSync.status === 'syncing' ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span className="hidden sm:inline">Syncing…</span>
                  </>
                ) : cloudSync.status === 'offline' ? (
                  <>
                    <CloudOff className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {cloudSync.pendingChanges ? 'Offline (queued)' : 'Offline'}
                    </span>
                  </>
                ) : cloudSync.status === 'error' ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Sync issue</span>
                  </>
                ) : (
                  <>
                    <Cloud className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">
                      {cloudSync.pendingChanges ? 'Sync Now' : 'Synced'}
                    </span>
                  </>
                )}
              </button>
            )}

            {/* Quick AI Active / Paused Guardrail Pill */}
            <button
              onClick={() => {
                if (!hasConfiguredKey) {
                  onTabChange('settings');
                } else {
                  onToggleAIPaused();
                }
              }}
              title={
                !hasConfiguredKey
                  ? 'Configure an AI provider in Settings (optional)'
                  : settings.aiPaused
                    ? 'Resume AI auto-tagging & flat-lay'
                    : 'Pause AI calls to avoid API usage'
              }
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                aiActive
                  ? 'bg-[#E9EAE2] border-[#C9CEC0] text-[#464F3E] hover:bg-[#DFE2D6]'
                  : hasConfiguredKey && settings.aiPaused
                    ? 'bg-[#F8EFE4] border-[#E4CEB2] text-[#7F5624] hover:bg-[#F3E5D3]'
                    : 'bg-[#F3ECE2] border-[#DDD4C6] text-[#6A6459] hover:bg-[#EAE1D3]'
              }`}
            >
              {aiActive ? (
                <>
                  <Zap className="w-3.5 h-3.5" />
                  <span>AI: {providerLabelMap[settings.primaryProvider]}</span>
                </>
              ) : hasConfiguredKey && settings.aiPaused ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>AI Paused</span>
                </>
              ) : (
                <>
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>
                    Offline<span className="hidden sm:inline"> Mode</span>
                  </span>
                </>
              )}
            </button>

            <button
              onClick={onOpenAdd}
              className="md:hidden btn-sage inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 min-w-0 px-3.5 sm:px-4 md:px-8 py-4 sm:py-6 pb-24 md:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 w-full max-w-full overflow-hidden z-40 bg-[#FAF7F2]/95 backdrop-blur-md border-t border-[#E3DBD0] px-0.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-6 gap-0.5 w-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-w-0 flex flex-col items-center justify-center py-1.5 rounded-xl text-[10px] font-medium transition-colors ${
                  active ? 'text-[#464F3E] bg-[#E9EAE2]' : 'text-[#5E584F]'
                }`}
              >
                <Icon className="w-4 h-4 mb-0.5 shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                <span className="truncate max-w-full">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
