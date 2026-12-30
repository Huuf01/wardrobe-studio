import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Cloud,
  Download,
  Lock,
  MoreVertical,
  Pause,
  Play,
  Share,
  Sparkles,
  X,
} from 'lucide-react';
import { useDialogA11y } from '../../hooks/useDialogA11y';

export const QUICK_GUIDE_SEEN_KEY = 'tela_quick_guide_seen_v1';
const SLIDE_DURATION_MS = 5000;
const SLIDE_COUNT = 5;

export function hasSeenQuickGuide(): boolean {
  try {
    return localStorage.getItem(QUICK_GUIDE_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markQuickGuideSeen(): void {
  try {
    localStorage.setItem(QUICK_GUIDE_SEEN_KEY, '1');
  } catch {
    // Ignore storage access errors
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface QuickGuideModalProps {
  mode: 'first_run' | 'replay';
  onClose: () => void;
}

const SLIDE_COPY = [
  {
    eyebrow: '1 · Install',
    title: 'Install Tela',
    subtitle: 'Add to your home screen.',
  },
  {
    eyebrow: '2 · Setup',
    title: 'Cloud & AI',
    subtitle: 'Sync privately. Keys stay local.',
  },
  {
    eyebrow: '3 · Closet',
    title: 'Clean Photos',
    subtitle: 'Auto studio flat-lays & tags.',
  },
  {
    eyebrow: '4 · Style',
    title: 'Palette & Outfits',
    subtitle: 'Your colors. 4-season looks.',
  },
  {
    eyebrow: '5 · Plan',
    title: 'Plan & Gaps',
    subtitle: 'Log wears. Spot missing pieces.',
  },
];

const SWATCH_COLORS = ['#1E2C45', '#5F6857', '#C7A97B', '#8F3F2B', '#2F4858', '#5E5347'];

export function QuickGuideModal({ mode, onClose }: QuickGuideModalProps) {
  const [slide, setSlide] = useState(0);
  const [platform, setPlatform] = useState<'ios' | 'android'>(() => {
    if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) {
      return 'android';
    }
    return 'ios';
  });
  const [paused, setPaused] = useState<boolean>(() => prefersReducedMotion());
  const touchStartXRef = useRef<number | null>(null);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  useEffect(() => {
    if (paused || slide >= SLIDE_COUNT - 1) return;
    const timer = window.setTimeout(() => {
      setSlide((s) => Math.min(SLIDE_COUNT - 1, s + 1));
    }, SLIDE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [slide, paused]);

  const goNext = () => {
    if (slide >= SLIDE_COUNT - 1) {
      onClose();
    } else {
      setSlide((s) => s + 1);
    }
  };

  const goPrev = () => {
    setSlide((s) => Math.max(0, s - 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (delta < -48) {
      goNext();
    } else if (delta > 48) {
      goPrev();
    }
  };

  const copy = SLIDE_COPY[slide];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1D1A]/50 backdrop-blur-xs p-3 sm:p-4">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => {
          if (!prefersReducedMotion()) setPaused(false);
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="w-full max-w-md max-h-[92dvh] flex flex-col bg-[#FAF7F2] rounded-3xl border border-[#E3DBD0] shadow-2xl overflow-hidden"
      >
        {/* Top segmented progress bars */}
        <div className="px-4 pt-4 pb-2 shrink-0 space-y-3">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Guide slides">
            {SLIDE_COPY.map((item, idx) => (
              <button
                key={item.eyebrow}
                type="button"
                role="tab"
                aria-selected={idx === slide}
                aria-label={`Slide ${idx + 1}: ${item.title}`}
                onClick={() => setSlide(idx)}
                className="flex-1 h-1.5 rounded-full bg-[#E3DBD0] overflow-hidden cursor-pointer"
              >
                <span
                  key={`${idx}-${slide}-${paused}`}
                  className="block h-full rounded-full bg-[#5F6857]"
                  style={
                    idx < slide
                      ? { width: '100%' }
                      : idx === slide
                        ? paused || idx === SLIDE_COUNT - 1
                          ? { width: '100%' }
                          : {
                              animation: `tela-progress-fill ${SLIDE_DURATION_MS}ms linear forwards`,
                            }
                        : { width: '0%' }
                  }
                />
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#5E584F]">
              {copy.eyebrow}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Play slideshow' : 'Pause slideshow'}
                className="min-w-7 min-h-7 w-7 h-7 rounded-full flex items-center justify-center text-[#5E584F] hover:bg-[#EAE2D6] cursor-pointer"
              >
                {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs text-[#5E584F] hover:bg-[#EAE2D6] hover:text-[#1F1D1A] cursor-pointer"
              >
                Skip
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Animated Stage */}
        <div className="px-5 pt-2 pb-5 overflow-y-auto flex-1 flex flex-col gap-4">
          <div className="relative h-60 rounded-2xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden flex items-center justify-center p-4">
            {slide === 0 && (
              <div key="slide-0" className="w-full h-full flex flex-col items-center justify-center gap-3 tela-anim-float">
                <div className="inline-flex rounded-full bg-[#FAF7F2] border border-[#E3DBD0] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setPlatform('ios')}
                    className={`px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                      platform === 'ios' ? 'bg-[#1F1D1A] text-[#FAF7F2]' : 'text-[#5E584F]'
                    }`}
                  >
                    iPhone
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlatform('android')}
                    className={`px-3 py-1 rounded-full font-medium transition-colors cursor-pointer ${
                      platform === 'android' ? 'bg-[#1F1D1A] text-[#FAF7F2]' : 'text-[#5E584F]'
                    }`}
                  >
                    Android
                  </button>
                </div>

                <div className="w-44 rounded-3xl bg-[#1F1D1A] p-1.5 shadow-xl">
                  <div className="rounded-[20px] bg-[#FAF7F2] px-3 py-3 flex flex-col items-center gap-2.5">
                    <div className="relative flex items-center justify-center">
                      <img
                        src="./pwa-192x192.png"
                        alt="Tela"
                        className="w-12 h-12 rounded-2xl shadow-md"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute -inset-1.5 rounded-2xl border-2 border-[#5F6857] tela-anim-tap pointer-events-none"
                      />
                    </div>
                    <div className="w-full rounded-xl bg-[#F2ECE3] border border-[#E3DBD0] px-2 py-1.5 flex items-center justify-center gap-1.5 text-[10px] font-medium text-[#25231E]">
                      {platform === 'ios' ? (
                        <>
                          <Share className="w-3 h-3 text-[#5F6857] shrink-0" />
                          <span>Share → Add to Home</span>
                        </>
                      ) : (
                        <>
                          <MoreVertical className="w-3 h-3 text-[#5F6857] shrink-0" />
                          <span>Menu → Install app</span>
                          <Download className="w-3 h-3 text-[#5F6857] shrink-0" />
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {slide === 1 && (
              <div key="slide-1" className="w-full max-w-[240px] flex flex-col gap-2 tela-anim-float">
                <div className="flex items-center justify-center mb-1">
                  <div className="w-10 h-10 rounded-2xl bg-[#5F6857] text-[#FAF7F2] flex items-center justify-center shadow-md relative">
                    <Cloud className="w-5 h-5" />
                    <span
                      aria-hidden="true"
                      className="absolute -inset-1.5 rounded-2xl border border-dashed border-[#5F6857]/60 tela-anim-spin-slow"
                    />
                  </div>
                </div>
                {['OneDrive', 'Google Drive', 'Dropbox'].map((label) => (
                  <div
                    key={label}
                    className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#FAF7F2] border border-[#E3DBD0] text-xs"
                  >
                    <span className="font-medium text-[#1F1D1A]">{label}</span>
                    <Check className="w-3.5 h-3.5 text-[#384F30]" />
                  </div>
                ))}
                <div className="flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF3EC] border border-[#D4E0CE] text-[10px] font-medium text-[#384F30] mx-auto mt-0.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Keys stay on device</span>
                </div>
              </div>
            )}

            {slide === 2 && (
              <div key="slide-2" className="w-full h-full flex flex-col items-center justify-center gap-3 tela-anim-float">
                <div className="relative w-38 h-38 rounded-2xl overflow-hidden border border-[#E3DBD0] bg-[#CBBFA8] shadow-md">
                  <div className="absolute inset-0 bg-gradient-to-br from-[#C8B9A6] to-[#B5A38F] flex items-center justify-center">
                    <img
                      src="./gap-templates/wool-overcoat.png"
                      alt="Original"
                      className="w-30 h-30 object-contain opacity-80 -rotate-6 scale-95 mix-blend-multiply"
                    />
                  </div>
                  <div className="absolute inset-0 bg-[#F2ECE3] flex items-center justify-center tela-anim-wipe">
                    <img
                      src="./gap-templates/wool-overcoat.png"
                      alt="Cleaned"
                      className="w-30 h-30 object-contain mix-blend-multiply"
                    />
                  </div>
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 w-0.5 bg-[#5F6857] shadow-[0_0_8px_rgba(95,104,87,0.8)] tela-anim-wipe-bar"
                  />
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#1F1D1A]/75 text-[#FAF7F2] text-[10px] font-medium">
                    Original
                  </span>
                  <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-[#5F6857] text-[#FAF7F2] text-[10px] font-medium">
                    Cleaned
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#384F30] bg-[#EEF3EC] border border-[#D4E0CE] px-2.5 py-0.5 rounded-full">
                  <Sparkles className="w-3 h-3" /> Auto-Tagged
                </span>
              </div>
            )}

            {slide === 3 && (
              <div key="slide-3" className="w-full h-full flex items-center justify-center gap-5 tela-anim-float">
                <div className="grid grid-cols-2 gap-2">
                  {SWATCH_COLORS.map((hex, i) => (
                    <span
                      key={hex}
                      className="w-7 h-7 rounded-full border-2 border-white shadow-xs tela-anim-swatch"
                      style={{ backgroundColor: hex, animationDelay: `${i * 0.25}s` }}
                    />
                  ))}
                </div>

                <div className="relative w-32 h-44 rounded-2xl bg-[#FAF7F2] border border-[#E3DBD0] shadow-md overflow-hidden p-1.5 flex flex-col items-center justify-center">
                  <img
                    src="./gap-templates/structured-blazer.png"
                    alt="Blazer"
                    className="w-20 h-20 object-contain -mb-2 mix-blend-multiply"
                  />
                  <img
                    src="./gap-templates/slim-chinos.png"
                    alt="Chinos"
                    className="w-20 h-24 object-contain -mt-1 mix-blend-multiply"
                  />
                </div>
              </div>
            )}

            {slide === 4 && (
              <div key="slide-4" className="w-full max-w-[248px] flex flex-col gap-2.5 tela-anim-float">
                <div className="rounded-2xl bg-[#FAF7F2] border border-[#E3DBD0] px-3 py-2.5 flex items-center justify-between shadow-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[#EEF3EC] text-[#384F30] flex items-center justify-center">
                      <Calendar className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-medium text-[#1F1D1A]">Today Logged</span>
                  </div>
                  <span className="w-5 h-5 rounded-full bg-[#5F6857] text-[#FAF7F2] flex items-center justify-center">
                    <Check className="w-3 h-3" />
                  </span>
                </div>

                <div className="rounded-2xl bg-[#FAF7F2] border border-[#E3DBD0] px-3 py-2.5 flex items-center gap-3 shadow-xs">
                  <img
                    src="./gap-templates/clean-sneakers.png"
                    alt="Sneakers"
                    className="w-11 h-11 rounded-xl bg-[#F2ECE3] object-contain p-1 shrink-0 mix-blend-multiply"
                  />
                  <span className="text-xs font-medium text-[#1F1D1A] flex-1 truncate">
                    Sneakers
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[#EEF3EC] border border-[#D4E0CE] text-[10px] font-medium text-[#384F30] shrink-0">
                    +8 looks
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="text-center space-y-1 px-1">
            <h2 id={titleId} className="font-editorial text-2xl sm:text-3xl font-semibold text-[#1F1D1A] leading-tight">
              {copy.title}
            </h2>
            <p className="text-xs sm:text-sm text-[#5E584F]">
              {copy.subtitle}
            </p>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-5 py-3.5 border-t border-[#E3DBD0] flex items-center justify-between gap-3 shrink-0 bg-[#FAF7F2]">
          <button
            type="button"
            onClick={goPrev}
            disabled={slide === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium text-[#5E584F] hover:bg-[#EAE2D6] hover:text-[#1F1D1A] disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          <button
            type="button"
            onClick={goNext}
            className="btn-sage inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium cursor-pointer"
          >
            {slide === SLIDE_COUNT - 1
              ? mode === 'first_run'
                ? 'Start'
                : 'Done'
              : 'Next'}
            {slide < SLIDE_COUNT - 1 && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
