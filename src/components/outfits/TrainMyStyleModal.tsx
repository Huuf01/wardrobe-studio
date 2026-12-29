import { useId, useMemo, useRef, useState } from 'react';
import {
  X,
  ThumbsUp,
  ThumbsDown,
  SkipForward,
  Sparkles,
  Shirt,
  CheckCircle2,
} from 'lucide-react';
import {
  FORMALITY_OPTIONS,
  TEXTURE_OPTIONS,
  VOLUME_FIT_OPTIONS,
  formatLabel,
  type ColorProfile,
  type GarmentItem,
  type Season,
  type StylePreference,
} from '../../types/wardrobe';
import {
  generateSeasonalSuggestions,
  type SuggestedOutfit,
} from '../../services/styling/rulesEngine';
import {
  getPersonalStyleMaturity,
  recordOutfitFeedback,
  type PersonalStyleProfile,
} from '../../services/styling/personalStyleEngine';
import {
  addDismissedOutfit,
  loadDismissedOutfits,
  savePersonalStyleProfile,
} from '../../services/styling/storage';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';

interface TrainMyStyleModalProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  stylePreferences: StylePreference[];
  personalStyle: PersonalStyleProfile;
  onUpdatePersonalStyle: (next: PersonalStyleProfile) => void;
  onClose: () => void;
}

function TrainThumb({ item }: { item: GarmentItem }) {
  const url = useBlobUrl(item.thumbnailBlob ?? item.originalBlob);
  return (
    <div className="space-y-1">
      <div className="aspect-square rounded-2xl bg-[#F2ECE3] border border-[#E5E0D7] overflow-hidden">
        {url ? (
          <img src={url} alt={item.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#BEB6AA]">
            <Shirt className="w-6 h-6" />
          </div>
        )}
      </div>
      <p className="text-[11px] font-medium text-[#1F1D1A] truncate">{item.name}</p>
      <p className="text-[10px] text-[#5E584F] truncate">
        {formatLabel(item.volumeFit, VOLUME_FIT_OPTIONS)} •{' '}
        {formatLabel(item.texture, TEXTURE_OPTIONS).split(' ')[0]}
      </p>
    </div>
  );
}

const ALL_SEASONS: Season[] = ['autumn', 'spring', 'winter', 'summer'];

export function TrainMyStyleModal({
  garments,
  colorProfile,
  stylePreferences,
  personalStyle,
  onUpdatePersonalStyle,
  onClose,
}: TrainMyStyleModalProps) {
  const [index, setIndex] = useState(0);
  const [ratedThisSession, setRatedThisSession] = useState(0);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  // Build a diverse cross-season queue of outfits including varied silhouettes
  const queue: SuggestedOutfit[] = useMemo(() => {
    const active = garments.filter((g) => g.isActive);
    if (active.length < 2) return [];
    const dismissed = loadDismissedOutfits();
    const seen = new Set<string>();
    const combined: SuggestedOutfit[] = [];

    // Include relaxed silhouettes too so users can teach Personal Style if they like them
    const prefs: StylePreference[] = Array.from(
      new Set([...stylePreferences, 'streetwear_relaxed']),
    );

    for (let sIdx = 0; sIdx < ALL_SEASONS.length; sIdx++) {
      const season = ALL_SEASONS[sIdx];
      const batch = generateSeasonalSuggestions(active, {
        season,
        colorProfile,
        stylePreferences: prefs,
        dismissedSignatures: dismissed,
        seed: sIdx + 7,
        limit: 8,
      });
      for (const item of batch) {
        if (!seen.has(item.signature)) {
          seen.add(item.signature);
          combined.push(item);
        }
      }
    }
    return combined.slice(0, 20);
  }, [garments, colorProfile, stylePreferences]);

  const current = queue[index] ?? null;
  const maturity = getPersonalStyleMaturity(personalStyle);

  const handleRate = (kind: 'like' | 'dislike') => {
    if (!current) return;
    const next = recordOutfitFeedback(
      personalStyle,
      current.garments,
      colorProfile,
      kind,
      current.signature,
    );
    savePersonalStyleProfile(next);
    onUpdatePersonalStyle(next);
    if (kind === 'dislike') {
      addDismissedOutfit(current.signature);
    }
    setRatedThisSession((c) => c + 1);
    setIndex((i) => i + 1);
  };

  const handleSkip = () => {
    setIndex((i) => i + 1);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F1D1A]/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#FAF9F6] rounded-3xl border border-[#E5E0D7] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-[#E5E0D7] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#1F1D1A] text-[#FAF9F6] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 id={titleId} className="font-editorial text-2xl font-semibold leading-none">
                Train My Style
              </h2>
              <p className="text-[11px] text-[#686259] mt-0.5">
                {maturity.label} • {ratedThisSession} rated this session
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-[#686259] hover:bg-[#F2EFE9] cursor-pointer"
            aria-label="Close Train My Style"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {queue.length === 0 ? (
            <div className="text-center py-8 space-y-2">
              <p className="font-editorial text-2xl font-semibold">Add a few clothes first</p>
              <p className="text-sm text-[#686259]">
                Log at least 2 active garments to start training your Personal Style.
              </p>
            </div>
          ) : !current ? (
            <div className="text-center py-8 space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#EEF3EC] border border-[#C9D8C3] text-[#34502A] mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="font-editorial text-3xl font-semibold">Style profile updated</h3>
                <p className="text-sm text-[#686259] mt-1.5">
                  You rated {ratedThisSession} look{ratedThisSession === 1 ? '' : 's'} this session.
                  Total decisions learned: <strong>{personalStyle.totalDecisions}</strong>.
                </p>
              </div>
              <button
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] cursor-pointer"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[#5E584F]">
                    {current.season} • {formatLabel(current.occasion, FORMALITY_OPTIONS)}
                  </p>
                  <h3 className="font-editorial text-2xl font-semibold mt-0.5">
                    {current.title}
                  </h3>
                </div>
                <span className="text-xs text-[#5E584F] bg-white border border-[#E5E0D7] px-2.5 py-1 rounded-full shrink-0">
                  {index + 1} / {queue.length}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {current.garments.slice(0, 6).map((g) => (
                  <TrainThumb key={g.id} item={g} />
                ))}
              </div>

              {current.score.stylingCues[0] && (
                <p className="text-xs text-[#554F47] bg-white border border-[#EAE4DA] rounded-xl px-3.5 py-2.5">
                  {current.score.stylingCues[0]}
                </p>
              )}

              {/* Actions */}
              <div className="grid grid-cols-3 gap-3 pt-1">
                <button
                  onClick={() => handleRate('dislike')}
                  className="flex items-center justify-center gap-2 py-3 rounded-2xl bg-white border border-[#E6CFC6] text-[#9A422B] text-sm font-medium hover:bg-[#FCF2EE] transition-colors cursor-pointer"
                >
                  <ThumbsDown className="w-4 h-4" />
                  Dislike
                </button>
                <button
                  onClick={handleSkip}
                  className="flex items-center justify-center gap-2 py-3 rounded-2xl bg-[#EFECE6] border border-[#E0DBD1] text-[#5E574D] text-sm font-medium hover:bg-[#E6E1D7] transition-colors cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                  Skip
                </button>
                <button
                  onClick={() => handleRate('like')}
                  className="flex items-center justify-center gap-2 py-3 rounded-2xl bg-[#1F1D1A] text-[#FAF9F6] text-sm font-medium hover:bg-[#34312C] transition-colors cursor-pointer"
                >
                  <ThumbsUp className="w-4 h-4" />
                  Like
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
