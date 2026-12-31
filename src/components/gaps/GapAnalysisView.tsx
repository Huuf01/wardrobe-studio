import { useMemo, useState } from 'react';
import {
  Sparkles,
  Heart,
  ThumbsUp,
  ThumbsDown,
  RotateCcw,
  Loader2,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import {
  SEASON_OPTIONS,
  TEXTURE_OPTIONS,
  VOLUME_FIT_OPTIONS,
  formatLabel,
  type AISettings,
  type ColorProfile,
  type GarmentItem,
  type Season,
} from '../../types/wardrobe';
import {
  analyzeWardrobeGaps,
  type WardrobeGapRecommendation,
} from '../../services/styling/gapEngine';
import {
  recordGapFeedback,
  type PersonalStyleProfile,
} from '../../services/styling/personalStyleEngine';
import {
  hideGap,
  loadHiddenGaps,
  loadWishlistGaps,
  removeWishlistGap,
  resetHiddenGaps,
  toggleWishlistGap,
} from '../../services/styling/storage';
import {
  buildShoppingBriefPrompt,
  type ShoppingBriefResponse,
} from '../../services/styling/stylistPrompts';
import { getActiveVisionProvider, runAIStylistJson } from '../../services/ai';
import { GapGarmentPreview } from './GapGarmentPreview';
import { GapDetailDrawer } from './GapDetailDrawer';

interface GapAnalysisViewProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  settings: AISettings;
  personalStyle: PersonalStyleProfile;
  onUpdatePersonalStyle: (next: PersonalStyleProfile) => void;
}

export function GapAnalysisView({
  garments,
  colorProfile,
  settings,
  personalStyle,
  onUpdatePersonalStyle,
}: GapAnalysisViewProps) {
  const [seasonFilter, setSeasonFilter] = useState<Season | 'all'>('all');
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => loadHiddenGaps());
  const [wishlist, setWishlist] = useState<WardrobeGapRecommendation[]>(() =>
    loadWishlistGaps(),
  );
  const [selectedGapId, setSelectedGapId] = useState<string | null>(null);
  const [showWishlist, setShowWishlist] = useState(false);
  const [brief, setBrief] = useState<ShoppingBriefResponse | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const activeAI = getActiveVisionProvider(settings);

  const gaps = useMemo(
    () =>
      analyzeWardrobeGaps(garments, colorProfile, settings.stylePreferences, {
        season: seasonFilter,
        hiddenIds,
        limit: 10,
        personalStyle,
      }),
    [garments, colorProfile, settings.stylePreferences, seasonFilter, hiddenIds, personalStyle],
  );

  const selectedGap = useMemo(
    () => (selectedGapId ? gaps.find((g) => g.id === selectedGapId) ?? null : null),
    [selectedGapId, gaps],
  );

  const garmentById = useMemo(
    () => new Map(garments.map((g) => [g.id, g])),
    [garments],
  );

  const handleToggleWishlist = (gap: WardrobeGapRecommendation) => {
    const alreadySaved = wishlist.some((w) => w.id === gap.id);
    setWishlist(toggleWishlistGap(gap));
    if (!alreadySaved) {
      onUpdatePersonalStyle(recordGapFeedback(personalStyle, gap, 'wishlist'));
    }
  };

  const handleLikeGap = (gap: WardrobeGapRecommendation) => {
    onUpdatePersonalStyle(recordGapFeedback(personalStyle, gap, 'like'));
  };

  const handleDislikeGap = (gap: WardrobeGapRecommendation) => {
    onUpdatePersonalStyle(recordGapFeedback(personalStyle, gap, 'dislike'));
    setHiddenIds(hideGap(gap.id));
    if (selectedGapId === gap.id) {
      setSelectedGapId(null);
    }
  };

  const handleResetHidden = () => {
    setHiddenIds(resetHiddenGaps());
  };

  const handleGenerateBrief = async () => {
    if (!activeAI || gaps.length === 0) return;
    setLoadingBrief(true);
    setBriefError(null);
    try {
      const prompt = buildShoppingBriefPrompt(
        gaps,
        colorProfile,
        settings.stylePreferences,
        personalStyle,
      );
      const res = await runAIStylistJson<ShoppingBriefResponse>(prompt, settings);
      setBrief(res);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Failed to generate AI shopping brief.');
    } finally {
      setLoadingBrief(false);
    }
  };

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none">
          Gap Analysis
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowWishlist((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-xs font-medium cursor-pointer ${
              showWishlist
                ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                : 'bg-white text-[#3E3A34] border-[#E3DBD0] hover:bg-[#F5F2EC]'
            }`}
          >
            <Heart className="w-3.5 h-3.5" />
            Wishlist ({wishlist.length})
          </button>
          {activeAI && gaps.length > 0 && (
            <button
              onClick={() => void handleGenerateBrief()}
              disabled={loadingBrief}
              className="btn-sage inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-50 cursor-pointer"
            >
              {loadingBrief ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              AI Shopping Brief
            </button>
          )}
        </div>
      </div>

      {/* Season Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex max-w-full p-1 rounded-full bg-[#EFE9DF] border border-[#E3DBD0] overflow-x-auto no-scrollbar">
          <button
            onClick={() => setSeasonFilter('all')}
            className={`px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
              seasonFilter === 'all'
                ? 'bg-white text-[#1F1D1A] shadow-xs'
                : 'text-[#686259] hover:text-[#1F1D1A]'
            }`}
          >
            All Year
          </button>
          {SEASON_OPTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => setSeasonFilter(s.id)}
              className={`px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap ${
                seasonFilter === s.id
                  ? 'bg-white text-[#1F1D1A] shadow-xs'
                  : 'text-[#686259] hover:text-[#1F1D1A]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {hiddenIds.size > 0 && (
          <button
            onClick={handleResetHidden}
            className="inline-flex items-center gap-1.5 text-xs text-[#686259] hover:text-[#1F1D1A] underline underline-offset-4 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset hidden ({hiddenIds.size})
          </button>
        )}
      </div>

      {/* AI Shopping Brief Card */}
      {briefError && (
        <div className="flex items-center gap-2 text-xs text-[#9A422B] bg-[#FCF2EE] border border-[#E9C9BE] rounded-xl px-4 py-3">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {briefError}
        </div>
      )}
      {brief && (
        <div className="bg-[#F6F2EA] border border-[#E1D4BF] rounded-3xl p-5 space-y-2">
          <p className="text-[11px] uppercase tracking-[0.14em] text-[#6E5438] font-semibold">
            AI Shopping Brief
          </p>
          <p className="text-sm text-[#1F1D1A] leading-relaxed">{brief.summary}</p>
          <p className="text-xs text-[#4F4941]">
            <strong>Top priority:</strong> {brief.topPriority}
          </p>
          <p className="text-xs text-[#4F4941]">
            <strong>Tip:</strong> {brief.stylingTip}
          </p>
        </div>
      )}

      {/* Collapsible Wishlist */}
      {showWishlist && (
        <div className="bg-white rounded-3xl border border-[#E3DBD0] p-5 space-y-3">
          <h3 className="font-editorial text-2xl font-semibold">Wishlist</h3>
          {wishlist.length === 0 ? (
            <p className="text-xs text-[#686259]">No saved items yet.</p>
          ) : (
            <div className="divide-y divide-[#F0ECE4]">
              {wishlist.map((w) => (
                <div key={w.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-6 h-6 rounded-full border border-black/15 shrink-0"
                      style={{ backgroundColor: w.suggestedColor.hex }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{w.headline}</p>
                      <p className="text-[11px] text-[#686259]">
                        {formatLabel(w.recommendedFit, VOLUME_FIT_OPTIONS)} •{' '}
                        {formatLabel(w.recommendedTexture, TEXTURE_OPTIONS)} • +
                        {w.newOutfitsUnlocked} outfits
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setWishlist(removeWishlistGap(w.id))}
                    aria-label={`Remove ${w.headline} from wishlist`}
                    className="p-1.5 rounded-lg text-[#5E584F] hover:text-[#9A422B] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ultra-Minimal Visual Grid */}
      {gaps.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0D7] p-10 text-center space-y-2.5">
          <p className="text-sm text-[#5E574D]">
            No gap recommendations match this view.
          </p>
          {hiddenIds.size > 0 && (
            <button
              type="button"
              onClick={handleResetHidden}
              className="text-xs font-medium text-[#25231E] underline underline-offset-4 cursor-pointer"
            >
              Reset hidden suggestions ({hiddenIds.size})
            </button>
          )}
        </div>
      ) : (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 md:gap-4">
        {gaps.map((gap) => {
          const liked = personalStyle.likedGapIds.includes(gap.id);
          return (
            <div
              key={gap.id}
              className="group bg-white rounded-2xl border border-[#EAE4DA] overflow-hidden studio-card-shadow hover:border-[#CBC2B3] transition-all flex flex-col"
            >
              <div className="relative aspect-square bg-[#F2ECE3] overflow-hidden w-full">
                <button
                  type="button"
                  onClick={() => setSelectedGapId(gap.id)}
                  className="block w-full h-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5F6857]"
                  aria-label={`${gap.headline} (+${gap.newOutfitsUnlocked} outfits)`}
                >
                  <GapGarmentPreview
                    gapId={gap.id}
                    visualTemplateKey={gap.visualTemplateKey}
                    category={gap.category}
                    subcategory={gap.subcategory}
                    recommendedCut={gap.recommendedCut}
                    recommendedTexture={gap.recommendedTexture}
                    hex={gap.suggestedColor.hex}
                    alt={gap.headline}
                    hideSwatchDot
                    className="w-full h-full"
                  />
                </button>
                <span className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-[#EEF3EC]/95 border border-[#C9D8C3] text-[10px] font-semibold text-[#34502A] backdrop-blur-xs">
                  +{gap.newOutfitsUnlocked} outfits
                </span>

                {/* Always-visible subtle bottom-right Thumbs Up / Down inside preview bounds */}
                <div className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLikeGap(gap);
                    }}
                    aria-label={`Like ${gap.headline}`}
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
                      handleDislikeGap(gap);
                    }}
                    aria-label={`Dislike ${gap.headline}`}
                    title="Dislike"
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full backdrop-blur-xs border border-[#DDD4C6] bg-[#FAF7F2]/88 text-[#554F47] hover:bg-white hover:text-[#9A422B] shadow-xs flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedGapId(gap.id)}
                className="px-3.5 py-2.5 text-left flex-1 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#5F6857]"
              >
                <h3 className="text-sm font-medium text-[#1F1D1A] line-clamp-2 min-h-[2.5rem] leading-snug">
                  {gap.headline}
                </h3>
              </button>
            </div>
          );
        })}
      </div>
      )}

      {selectedGap && (
        <GapDetailDrawer
          gap={selectedGap}
          pairedItems={selectedGap.pairsWithIds
            .map((id) => garmentById.get(id))
            .filter((g): g is GarmentItem => Boolean(g))}
          garmentById={garmentById}
          saved={wishlist.some((w) => w.id === selectedGap.id)}
          liked={personalStyle.likedGapIds.includes(selectedGap.id)}
          onClose={() => setSelectedGapId(null)}
          onToggleWishlist={() => handleToggleWishlist(selectedGap)}
          onLike={() => handleLikeGap(selectedGap)}
          onDislike={() => handleDislikeGap(selectedGap)}
        />
      )}
    </div>
  );
}
