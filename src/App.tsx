import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, migrateOvershirtsToMidLayers } from './db/database';
import { pushBackHandler } from './services/navigation/backStack';
import { loadAISettings, saveAISettings } from './services/ai/settings';
import {
  normalizeAllSavedGarmentBackgrounds,
  STUDIO_BG_HEX,
} from './services/image/studioCanvas';
import {
  loadPersonalStyleProfile,
  savePersonalStyleProfile,
} from './services/styling/storage';
import type { PersonalStyleProfile } from './services/styling/personalStyleEngine';
import { useCloudSync } from './hooks/useCloudSync';
import type { AISettings, GarmentItem } from './types/wardrobe';
import { AppShell, type AppTab } from './components/layout/AppShell';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { MobileInstallBanner } from './components/common/MobileInstallBanner';
import { WardrobeGrid } from './components/wardrobe/WardrobeGrid';
import { AddGarmentModal } from './components/wardrobe/AddGarmentModal';
import { GarmentDetailDrawer } from './components/wardrobe/GarmentDetailDrawer';
import { formatLocalDate } from './services/plan/wearStats';
import {
  getMorningDismissedDate,
  shouldShowMorningOverlay,
} from './services/plan/morningPicker';
import { loadWeatherStore } from './services/plan/weatherService';
import { MorningOutfitOverlay } from './components/plan/MorningOutfitOverlay';
import {
  OnboardingModal,
  ONBOARDING_STEP_KEY,
} from './components/onboarding/OnboardingModal';
import {
  QuickGuideModal,
  hasSeenQuickGuide,
  markQuickGuideSeen,
} from './components/onboarding/QuickGuideModal';

function shouldShowQuickGuideOnBoot(): boolean {
  if (hasSeenQuickGuide()) return false;
  try {
    // Returning from OAuth redirect inside Onboarding Step 1 -> go straight to Step 2
    if (localStorage.getItem(ONBOARDING_STEP_KEY)) return false;
  } catch {
    // Ignore storage access errors
  }
  return true;
}

const ColorPaletteStudio = lazy(() =>
  import('./components/palette/ColorPaletteStudio').then((m) => ({
    default: m.ColorPaletteStudio,
  })),
);
const SettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
);
const OutfitsHub = lazy(() =>
  import('./components/outfits/OutfitsHub').then((m) => ({
    default: m.OutfitsHub,
  })),
);
const GapAnalysisView = lazy(() =>
  import('./components/gaps/GapAnalysisView').then((m) => ({
    default: m.GapAnalysisView,
  })),
);
const PlanView = lazy(() =>
  import('./components/plan/PlanView').then((m) => ({
    default: m.PlanView,
  })),
);

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('wardrobe');
  const [settings, setSettings] = useState<AISettings>(() => loadAISettings());
  const [personalStyle, setPersonalStyle] = useState<PersonalStyleProfile>(() =>
    loadPersonalStyleProfile(),
  );
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [showFirstRunGuide, setShowFirstRunGuide] = useState<boolean>(() =>
    shouldShowQuickGuideOnBoot(),
  );
  const [replayingGuide, setReplayingGuide] = useState(false);
  const [morningOverlayClosed, setMorningOverlayClosed] = useState(false);
  const [showManualMorning, setShowManualMorning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const bgMigrationStartedRef = useRef(false);
  const overshirtMigrationRef = useRef(false);
  const activeTabRef = useRef<AppTab>(activeTab);
  activeTabRef.current = activeTab;

  const navigateToTab = useCallback((nextTab: AppTab) => {
    const prevTab = activeTabRef.current;
    if (nextTab === prevTab) return;
    pushBackHandler(() => {
      setActiveTab(prevTab);
    });
    setActiveTab(nextTab);
  }, []);

  const garments = useLiveQuery(() => db.garments.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const outfits = useLiveQuery(() => db.outfits.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const plannedDays = useLiveQuery(() => db.plannedDays.toArray(), []) ?? [];
  const colorProfile = useLiveQuery(() => db.colorProfiles.get('primary'), []) ?? null;

  const todayStr = formatLocalDate(new Date());
  const todayPlanned = plannedDays.some((d) => d.date === todayStr);
  const showAutoMorning =
    !morningOverlayClosed &&
    shouldShowMorningOverlay({
      now: new Date(),
      onboardingCompleted: settings.onboardingCompleted,
      garmentsCount: garments.length,
      todayPlanned,
      dismissedDate: getMorningDismissedDate(),
    });
  const todayWeather = loadWeatherStore().todayForecast ?? null;

  const selectedGarment: GarmentItem | null =
    selectedGarmentId ? garments.find((g) => g.id === selectedGarmentId) ?? null : null;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // One-time local background unification for existing saved garments (0 AI tokens)
  useEffect(() => {
    if (overshirtMigrationRef.current) return;
    overshirtMigrationRef.current = true;
    void migrateOvershirtsToMidLayers().catch((err) => {
      console.warn('Overshirt migration skipped:', err);
    });
  }, []);

  useEffect(() => {
    if (bgMigrationStartedRef.current) return;
    if (garments.length === 0) return;
    if (localStorage.getItem('wardrobe_studio_bg_unified_v1') === STUDIO_BG_HEX) return;
    bgMigrationStartedRef.current = true;
    void normalizeAllSavedGarmentBackgrounds()
      .then(() => {
        localStorage.setItem('wardrobe_studio_bg_unified_v1', STUDIO_BG_HEX);
      })
      .catch((err) => {
        console.warn('Background unification migration skipped:', err);
      })
      .finally(() => {
        bgMigrationStartedRef.current = false;
      });
  }, [garments.length]);

  const handleUpdateSettings = (next: AISettings) => {
    setSettings(next);
    saveAISettings(next);
  };

  const cloudSync = useCloudSync({
    onSyncedToast: (msg) => setToast(msg),
    onPersonalStyleSynced: (next) => setPersonalStyle(next),
  });

  const handleUpdatePersonalStyle = (next: PersonalStyleProfile) => {
    setPersonalStyle(next);
    savePersonalStyleProfile(next);
    cloudSync.markPersonalStyleDirty();
  };

  const handleToggleAIPaused = () => {
    handleUpdateSettings({ ...settings, aiPaused: !settings.aiPaused });
  };

  const handleCompleteOnboarding = (action?: 'palette' | 'add') => {
    handleUpdateSettings({ ...settings, onboardingCompleted: true });
    if (action === 'palette') {
      navigateToTab('palette');
    } else if (action === 'add') {
      setShowAddModal(true);
    }
  };

  return (
    <AppShell
      activeTab={activeTab}
      onTabChange={navigateToTab}
      onOpenAdd={() => setShowAddModal(true)}
      settings={settings}
      onToggleAIPaused={handleToggleAIPaused}
      garmentCount={garments.length}
      hasPalette={Boolean(colorProfile)}
      cloudSync={{
        status: cloudSync.status,
        providerId: cloudSync.providerId,
        lastSyncedAt: cloudSync.lastSyncedAt,
        pendingChanges: cloudSync.pendingChanges,
        onSyncNow: () => void cloudSync.syncNow(),
        onOpenSettings: () => navigateToTab('settings'),
      }}
    >
      {activeTab === 'wardrobe' && (
        <WardrobeGrid
          garments={garments}
          colorProfile={colorProfile}
          onSelectGarment={(item) => setSelectedGarmentId(item.id)}
          onOpenAdd={() => setShowAddModal(true)}
        />
      )}

      <ErrorBoundary>
        <Suspense
          fallback={
            <div className="py-16 text-center text-sm text-[#5E584F]">Loading…</div>
          }
        >
        {activeTab === 'palette' && (
          <ColorPaletteStudio
            colorProfile={colorProfile}
            settings={settings}
            onGoSettings={() => navigateToTab('settings')}
          />
        )}

        {activeTab === 'outfits' && (
          <OutfitsHub
            garments={garments}
            outfits={outfits}
            plannedDays={plannedDays}
            colorProfile={colorProfile}
            settings={settings}
            personalStyle={personalStyle}
            onUpdatePersonalStyle={handleUpdatePersonalStyle}
            onSavedToast={(msg) => setToast(msg)}
          />
        )}

        {activeTab === 'plan' && (
          <PlanView
            garments={garments}
            outfits={outfits}
            plannedDays={plannedDays}
            colorProfile={colorProfile}
            settings={settings}
            onSavedToast={(msg) => setToast(msg)}
            onOpenMorningOverlay={() => setShowManualMorning(true)}
          />
        )}

        {activeTab === 'gaps' && (
          <GapAnalysisView
            garments={garments}
            colorProfile={colorProfile}
            settings={settings}
            personalStyle={personalStyle}
            onUpdatePersonalStyle={handleUpdatePersonalStyle}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            garmentCount={garments.length}
            garments={garments}
            colorProfile={colorProfile}
            personalStyle={personalStyle}
            onUpdatePersonalStyle={handleUpdatePersonalStyle}
            cloudSync={cloudSync}
            onOpenQuickGuide={() => setReplayingGuide(true)}
          />
        )}
        </Suspense>
      </ErrorBoundary>

      {showAddModal && (
        <AddGarmentModal
          settings={settings}
          colorProfile={colorProfile}
          onClose={() => setShowAddModal(false)}
          onSaved={(count) => {
            setShowAddModal(false);
            navigateToTab('wardrobe');
            setToast(`Added ${count} garment${count === 1 ? '' : 's'} to your closet.`);
          }}
        />
      )}

      {(showAutoMorning || showManualMorning) && (
        <MorningOutfitOverlay
          garments={garments}
          plannedDays={plannedDays}
          colorProfile={colorProfile}
          stylePreferences={settings.stylePreferences}
          todayWeather={todayWeather}
          onClose={() => {
            setMorningOverlayClosed(true);
            setShowManualMorning(false);
          }}
          onWorn={(msg) => setToast(msg)}
        />
      )}

      {selectedGarment && (
        <GarmentDetailDrawer
          item={selectedGarment}
          settings={settings}
          onClose={() => setSelectedGarmentId(null)}
        />
      )}

      {!settings.onboardingCompleted && showFirstRunGuide && (
        <QuickGuideModal
          mode="first_run"
          onClose={() => {
            markQuickGuideSeen();
            setShowFirstRunGuide(false);
          }}
        />
      )}

      {!settings.onboardingCompleted && !showFirstRunGuide && (
        <OnboardingModal
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          cloudSync={cloudSync}
          hasColorProfile={Boolean(colorProfile)}
          garmentCount={garments.length}
          onComplete={handleCompleteOnboarding}
        />
      )}

      {replayingGuide && (
        <QuickGuideModal
          mode="replay"
          onClose={() => setReplayingGuide(false)}
        />
      )}

      {settings.onboardingCompleted && <MobileInstallBanner />}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 px-5 py-2.5 rounded-full bg-[#5F6857] text-[#FAF7F2] text-xs font-medium shadow-xl"
        >
          {toast}
        </div>
      )}
    </AppShell>
  );
}
