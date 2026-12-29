import { useMemo, useState } from 'react';
import {
  Sparkles,
  Shuffle,
  RotateCcw,
  ThumbsUp,
  ThumbsDown,
} from 'lucide-react';
import {
  FORMALITY_OPTIONS,
  SEASON_OPTIONS,
  formatLabel,
  type AISettings,
  type ColorProfile,
  type Formality,
  type GarmentItem,
  type Outfit,
  type Season,
} from '../../types/wardrobe';
import {
  generateSeasonalSuggestions,
  type SuggestedOutfit,
} from '../../services/styling/rulesEngine';
import {
  recordOutfitFeedback,
  type PersonalStyleProfile,
} from '../../services/styling/personalStyleEngine';
import {
  addDismissedOutfit,
  loadDismissedOutfits,
  resetDismissedOutfits,
} from '../../services/styling/storage';
import { exportLookbookPng } from '../../services/styling/lookbookExport';
import { triggerDownload } from '../../services/backup/zipBackup';
import { TrainMyStyleModal } from './TrainMyStyleModal';
import { OutfitCollage } from './OutfitCollage';
import { OutfitDetailDrawer } from './OutfitDetailDrawer';
import { addOutfit } from '../../db/database';

interface OutfitSuggestionsViewProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  settings: AISettings;
  personalStyle: PersonalStyleProfile;
  onUpdatePersonalStyle: (next: PersonalStyleProfile) => void;
  onOpenInBuilder: (garmentIds: string[], title?: string, season?: Season) => void;
  onSavedToast: (msg: string) => void;
}

export function OutfitSuggestionsView({
  garments,
  colorProfile,
  settings,
  personalStyle,
  onUpdatePersonalStyle,
  onOpenInBuilder,
  onSavedToast,
}: OutfitSuggestionsViewProps) {
  const [season, setSeason] = useState<Season>('autumn');
  const [occasion, setOccasion] = useState<Formality | 'all'>('all');
  const [anchorId, setAnchorId] = useState<string>('');
  const [seed, setSeed] = useState(0);
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissedOutfits());
  const [selectedSignature, setSelectedSignature] = useState<string | null>(null);
  const [showTrainModal, setShowTrainModal] = useState(false);

  const activeGarments = useMemo(() => garments.filter((g) => g.isActive), [garments]);

  const suggestions = useMemo(
    () =>
      generateSeasonalSuggestions(activeGarments, {
        season,
        occasion,
        anchorGarmentId: anchorId || undefined,
        colorProfile,
        stylePreferences: settings.stylePreferences,
        personalStyle,
        dismissedSignatures: dismissed,
        seed,
        limit: 9,
      }),
    [activeGarments, season, occasion, anchorId, colorProfile, settings.stylePreferences, personalStyle, dismissed, seed],
  );

  const selectedSuggestion = useMemo(
    () => (selectedSignature ? suggestions.find((s) => s.signature === selectedSignature) ?? null : null),
    [selectedSignature, suggestions],
  );

  const handleLike = (s: SuggestedOutfit) => {
    const next = recordOutfitFeedback(
      personalStyle,
      s.garments,
      colorProfile,
      'like',
      s.signature,
    );
    onUpdatePersonalStyle(next);
    onSavedToast('Liked — Personal Style updated.');
  };

  const handleDislike = (s: SuggestedOutfit) => {
    const next = recordOutfitFeedback(
      personalStyle,
      s.garments,
      colorProfile,
      'dislike',
      s.signature,
    );
    onUpdatePersonalStyle(next);
    setDismissed(addDismissedOutfit(s.signature));
    setSelectedSignature(null);
  };

  const handleResetDismissed = () => {
    setDismissed(resetDismissedOutfits());
    onSavedToast('Dismissed outfit suggestions restored.');
  };

  const handleSaveSuggestion = async (s: SuggestedOutfit) => {
    try {
      const outfit: Outfit = {
        id: crypto.randomUUID(),
        name: s.title,
        garmentIds: s.garments.map((g) => g.id),
        seasons: [s.season],
        occasion: s.occasion,
        stylingNotes: s.score.stylingCues.join(' '),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await addOutfit(outfit);
      const next = recordOutfitFeedback(
        personalStyle,
        s.garments,
        colorProfile,
        'save',
        s.signature,
      );
      onUpdatePersonalStyle(next);
      onSavedToast(`Saved "${outfit.name}" to your lookbook.`);
    } catch (err) {
      onSavedToast(err instanceof Error ? err.message : 'Failed to save outfit.');
    }
  };

  const handleExportSuggestionPng = async (s: SuggestedOutfit) => {
    try {
      const title = s.title;
      const subtitle = `${s.season.charAt(0).toUpperCase() + s.season.slice(1)} • ${formatLabel(s.occasion, FORMALITY_OPTIONS)}`;
      const blob = await exportLookbookPng(title, subtitle, s.garments);
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      triggerDownload(blob, `lookbook-${slug}.png`);
      onSavedToast(`Exported "${title}" as PNG.`);
    } catch (err) {
      onSavedToast(err instanceof Error ? err.message : 'Failed to export PNG.');
    }
  };

  if (activeGarments.length < 2) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-3">
        <h3 className="font-editorial text-2xl font-semibold">Add a couple of pieces first</h3>
        <p className="text-sm text-[#686259] max-w-md mx-auto">
          Once you have at least 2 active garments in your closet, we&apos;ll generate balanced
          4-season outfit ideas automatically — even for small/partial wardrobes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Season Tabs & Controls */}
      <div className="bg-white rounded-2xl border border-[#E5E0D7] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7]">
            {SEASON_OPTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => setSeason(s.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  season === s.id
                    ? 'bg-white text-[#1F1D1A] shadow-xs'
                    : 'text-[#686259] hover:text-[#1F1D1A]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowTrainModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F0E8] border border-[#DFD2BE] text-xs font-medium text-[#5A462F] hover:bg-[#ECE4D6] cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Train My Style
            </button>
            <button
              onClick={() => setSeed((v) => v + 1)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF9F6] border border-[#E0DBD1] text-xs font-medium hover:bg-[#F2EFE9] cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" />
              Shuffle
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <select
            value={occasion}
            onChange={(e) => setOccasion(e.target.value as Formality | 'all')}
            aria-label="Filter suggestions by occasion"
            className="px-3 py-2 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-xs sm:w-48"
          >
            <option value="all">All Occasions</option>
            {FORMALITY_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>

          <select
            value={anchorId}
            onChange={(e) => setAnchorId(e.target.value)}
            aria-label="Anchor suggestions on a piece"
            className="px-3 py-2 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7] text-xs flex-1"
          >
            <option value="">Any piece</option>
            {activeGarments.map((g) => (
              <option key={g.id} value={g.id}>
                Anchor: {g.name}
              </option>
            ))}
          </select>

          {dismissed.size > 0 && (
            <button
              onClick={handleResetDismissed}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-dashed border-[#CBBFA8] text-xs text-[#686259] hover:text-[#1F1D1A] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset dismissed ({dismissed.size})
            </button>
          )}
        </div>
      </div>

      {/* Ultra-minimal 3-column portrait collage grid (2 on narrow mobile) */}
      {suggestions.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0D7] p-10 text-center space-y-2.5">
          <p className="text-sm text-[#5E574D]">
            No matching outfits found for {season} with these filters.
          </p>
          <p className="text-xs text-[#5E584F]">
            Try switching seasons, clearing the occasion/anchor filter, or adding complementary pieces.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 md:gap-4">
          {suggestions.map((s) => {
            const title = s.title;
            const liked = personalStyle.likedOutfitSignatures.includes(s.signature);
            return (
              <div key={s.signature} className="group relative">
                <button
                  type="button"
                  onClick={() => setSelectedSignature(s.signature)}
                  aria-label={`${title} — score ${s.score.total}`}
                  className="block w-full text-left rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#5F6857] cursor-pointer"
                >
                  <OutfitCollage
                    garments={s.garments}
                    size="md"
                    className="transition-all duration-200 group-hover:scale-[1.015] group-hover:border-[#BFB6A7] group-hover:shadow-md"
                  />
                </button>

                {/* Always-visible subtle top-right Thumbs Up / Down */}
                <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLike(s);
                    }}
                    aria-label={`Like ${title}`}
                    title="Like"
                    className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full backdrop-blur-xs border shadow-xs flex items-center justify-center cursor-pointer transition-colors ${
                      liked
                        ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                        : 'bg-[#FAF7F2]/88 text-[#554F47] border-[#DDD4C6] hover:bg-white hover:text-[#464F3E]'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDislike(s);
                    }}
                    aria-label={`Dislike ${title}`}
                    title="Dislike"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full backdrop-blur-xs border border-[#DDD4C6] bg-[#FAF7F2]/88 text-[#554F47] hover:bg-white hover:text-[#9A422B] shadow-xs flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedSuggestion && (
        <OutfitDetailDrawer
          title={selectedSuggestion.title}
          subtitle={`${selectedSuggestion.season.charAt(0).toUpperCase() + selectedSuggestion.season.slice(1)} • ${formatLabel(selectedSuggestion.occasion, FORMALITY_OPTIONS)}`}
          garments={selectedSuggestion.garments}
          badge={selectedSuggestion.isFreshIdea ? 'Fresh Idea' : undefined}
          score={selectedSuggestion.score}
          notes={selectedSuggestion.score.stylingCues.join(' ')}
          isLiked={personalStyle.likedOutfitSignatures.includes(selectedSuggestion.signature)}
          onClose={() => setSelectedSignature(null)}
          onSave={() => void handleSaveSuggestion(selectedSuggestion)}
          onOpenInBuilder={() => {
            const s = selectedSuggestion;
            setSelectedSignature(null);
            onOpenInBuilder(
              s.garments.map((g) => g.id),
              s.title,
              s.season,
            );
          }}
          onExportPng={() => void handleExportSuggestionPng(selectedSuggestion)}
          onLike={() => handleLike(selectedSuggestion)}
          onDislike={() => handleDislike(selectedSuggestion)}
          builderLabel="Open in Builder"
        />
      )}

      {showTrainModal && (
        <TrainMyStyleModal
          garments={garments}
          colorProfile={colorProfile}
          stylePreferences={settings.stylePreferences}
          personalStyle={personalStyle}
          onUpdatePersonalStyle={onUpdatePersonalStyle}
          onClose={() => {
            setDismissed(loadDismissedOutfits());
            setShowTrainModal(false);
          }}
        />
      )}
    </div>
  );
}
