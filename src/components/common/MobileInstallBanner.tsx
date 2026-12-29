import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

const DISMISS_KEY = 'wardrobe_studio_install_banner_dismissed_v1';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    nav.standalone === true
  );
}

function detectMobilePlatform(): 'ios' | 'android' | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return null;
}

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

export function MobileInstallBanner() {
  const [platform] = useState<'ios' | 'android' | null>(() => {
    if (isStandaloneMode() || readDismissed()) return null;
    return detectMobilePlatform();
  });
  const [dismissed, setDismissed] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (!platform || dismissed) return;
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, [platform, dismissed]);

  if (!platform || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (outcome === 'accepted') {
      handleDismiss();
    }
  };

  return (
    <div className="md:hidden fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#FAF7F2]/95 backdrop-blur border border-[#E3DBD0] shadow-md text-xs text-[#25231E]">
      {platform === 'ios' ? (
        <Share className="w-4 h-4 text-[#5F6857] shrink-0" />
      ) : (
        <Download className="w-4 h-4 text-[#5F6857] shrink-0" />
      )}
      <span className="flex-1 min-w-0 leading-snug">
        {platform === 'ios'
          ? 'Install app: tap Share → Add to Home Screen'
          : deferredPrompt
            ? 'Install Wardrobe Studio on your home screen'
            : 'Install app: browser menu → Add to Home screen'}
      </span>
      {platform === 'android' && deferredPrompt && (
        <button
          type="button"
          onClick={() => void handleInstall()}
          className="px-3 py-1 rounded-full btn-sage text-[11px] font-medium shrink-0 cursor-pointer"
        >
          Install
        </button>
      )}
      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dismiss install tip"
        className="min-w-6 min-h-6 w-6 h-6 flex items-center justify-center rounded-full text-[#5E584F] hover:bg-[#ECE7DD] hover:text-[#1F1D1A] shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
