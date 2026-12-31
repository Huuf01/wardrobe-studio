import { useId, useRef } from 'react';
import {
  X,
  Heart,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
  Shirt,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  TEXTURE_OPTIONS,
  VOLUME_FIT_OPTIONS,
  formatLabel,
  type GarmentItem,
} from '../../types/wardrobe';
import type { WardrobeGapRecommendation } from '../../services/styling/gapEngine';
import { buildGapSearchUrls } from '../../services/styling/gapVisualSearch';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { GapGarmentPreview } from './GapGarmentPreview';

function PairThumb({ item }: { item: GarmentItem }) {
  const url = useBlobUrl(item.thumbnailBlob ?? item.originalBlob);
  return (
    <div
      className="w-12 h-12 rounded-xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden shrink-0"
      title={item.name}
    >
      {url ? (
        <img src={url} alt={item.name} className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-[#BEB6AA]">
          <Shirt className="w-4 h-4" />
        </div>
      )}
    </div>
  );
}

interface GapDetailDrawerProps {
  gap: WardrobeGapRecommendation;
  pairedItems: GarmentItem[];
  garmentById?: Map<string, GarmentItem>;
  saved: boolean;
  liked: boolean;
  onClose: () => void;
  onToggleWishlist: () => void;
  onLike: () => void;
  onDislike: () => void;
}

export function GapDetailDrawer({
  gap,
  pairedItems,
  garmentById,
  saved,
  liked,
  onClose,
  onToggleWishlist,
  onLike,
  onDislike,
}: GapDetailDrawerProps) {
  const searchUrls = buildGapSearchUrls(gap);
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

  const unlockedRows =
    garmentById && gap.unlockedOutfits && gap.unlockedOutfits.length > 0
      ? gap.unlockedOutfits
          .map((ids) =>
            ids
              .map((id) => garmentById.get(id))
              .filter((g): g is GarmentItem => Boolean(g)),
          )
          .filter((items) => items.length > 0)
          .slice(0, 3)
      : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#25231E]/40 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <aside
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-md bg-[#FAF7F2] h-full border-l border-[#E3DBD0] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-[#E3DBD0] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.14em] text-[#5E584F]">
              #{gap.rank} • {CATEGORY_MAP[gap.category]?.label}
            </p>
            <h3
              id={titleId}
              className="font-editorial text-2xl font-semibold text-[#25231E] leading-tight mt-0.5"
            >
              {gap.headline}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-[#E9EAE2] border border-[#C9CEC0] text-xs font-semibold text-[#464F3E]">
              +{gap.newOutfitsUnlocked} outfits
            </span>
            <button
              onClick={onClose}
              className="w-8 h-8 rounded-full hover:bg-[#F2ECE3] flex items-center justify-center text-[#554F47] cursor-pointer"
              aria-label="Close details"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="max-w-[260px] mx-auto">
            <GapGarmentPreview
              gapId={gap.id}
              visualTemplateKey={gap.visualTemplateKey}
              category={gap.category}
              subcategory={gap.subcategory}
              recommendedCut={gap.recommendedCut}
              recommendedTexture={gap.recommendedTexture}
              hex={gap.suggestedColor.hex}
              alt={gap.headline}
              className="w-full aspect-square rounded-3xl border border-[#E3DBD0]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
                gap.suggestedColor.source === 'best_color'
                  ? 'bg-[#F6EFE6] border-[#E3D1BA] text-[#7A542B]'
                  : 'bg-white border-[#E3DBD0] text-[#5E574D]'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-black/15"
                style={{ backgroundColor: gap.suggestedColor.hex }}
              />
              {gap.suggestedColor.name}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white border border-[#E3DBD0] text-[#5E574D]">
              {formatLabel(gap.recommendedFit, VOLUME_FIT_OPTIONS)}
              {gap.recommendedCut !== 'na' ? ` / ${gap.recommendedCut.replace('_', ' ')}` : ''}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-white border border-[#E3DBD0] text-[#5E574D]">
              {formatLabel(gap.recommendedTexture, TEXTURE_OPTIONS)}
            </span>
          </div>

          <p className="text-xs text-[#4F4941] bg-white border border-[#E3DBD0] rounded-2xl p-4 leading-relaxed">
            {gap.rationale}
          </p>

          {unlockedRows.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-medium text-[#6A6459]">
                Unlocks These Outfits
              </p>
              <div className="space-y-2">
                {unlockedRows.map((items, idx) => (
                  <div
                    key={`${gap.id}-unlock-${idx}`}
                    className="flex items-center gap-1.5 p-2 rounded-2xl bg-white border border-[#E3DBD0] overflow-x-auto no-scrollbar"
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
                      className="w-11 h-11 rounded-xl border border-[#5F6857]/40 shrink-0"
                    />
                    <span className="text-[10px] text-[#8E8577] shrink-0">+</span>
                    {items.map((p) => (
                      <PairThumb key={`${gap.id}-${idx}-${p.id}`} item={p} />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : pairedItems.length > 0 ? (
            <div className="space-y-2">
              <p className="text-[11px] uppercase tracking-wider font-medium text-[#6A6459]">
                Pairs With
              </p>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                {pairedItems.map((p) => (
                  <PairThumb key={p.id} item={p} />
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-6 py-4 bg-white border-t border-[#E3DBD0] space-y-2.5">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={onToggleWishlist}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer border ${
                saved
                  ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                  : 'bg-[#FAF7F2] text-[#25231E] border-[#DDD4C6] hover:bg-[#F2ECE3]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
              {saved ? 'Saved' : 'Wishlist'}
            </button>
            <a
              href={searchUrls.googleImages}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-parchment inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Examples
            </a>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={searchUrls.pinterest}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#6A6459] hover:text-[#25231E] underline underline-offset-4 px-1"
            >
              Pinterest
            </a>

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                onClick={onLike}
                className={`w-9 h-9 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                  liked
                    ? 'bg-[#5F6857] border-[#5F6857] text-[#FAF7F2]'
                    : 'bg-white border-[#E3DBD0] text-[#6A6459] hover:text-[#464F3E] hover:bg-[#E9EAE2]'
                }`}
                title="Like"
                aria-label="Like suggestion"
              >
                <ThumbsUp className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={onDislike}
                className="w-9 h-9 rounded-full border border-[#E3DBD0] bg-white text-[#6A6459] hover:text-[#9A422B] hover:bg-[#FCF2EE] flex items-center justify-center cursor-pointer"
                title="Dislike and hide"
                aria-label="Dislike suggestion"
              >
                <ThumbsDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
