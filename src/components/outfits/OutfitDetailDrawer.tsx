import { useId, useRef } from 'react';
import {
  X,
  Bookmark,
  SlidersHorizontal,
  ThumbsUp,
  ThumbsDown,
  Download,
  Trash2,
  Shirt,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  type GarmentItem,
} from '../../types/wardrobe';
import type { OutfitScoreBreakdown } from '../../services/styling/rulesEngine';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { OutfitCollage } from './OutfitCollage';

function PieceRowThumb({ item }: { item: GarmentItem }) {
  const url = useBlobUrl(item.thumbnailBlob ?? item.originalBlob);
  return (
    <div className="w-11 h-11 rounded-xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden shrink-0 flex items-center justify-center">
      {url ? (
        <img src={url} alt={item.name} className="w-full h-full object-cover" />
      ) : (
        <Shirt className="w-4 h-4 text-[#9C9486]" />
      )}
    </div>
  );
}

export interface OutfitDetailDrawerProps {
  title: string;
  subtitle: string;
  garments: GarmentItem[];
  badge?: string;
  score?: OutfitScoreBreakdown;
  notes?: string;
  isLiked?: boolean;
  onClose: () => void;
  onSave?: () => void;
  onOpenInBuilder: () => void;
  onExportPng: () => void;
  onLike?: () => void;
  onDislike?: () => void;
  onDelete?: () => void;
  builderLabel?: string;
}

export function OutfitDetailDrawer({
  title,
  subtitle,
  garments,
  badge,
  score,
  notes,
  isLiked,
  onClose,
  onSave,
  onOpenInBuilder,
  onExportPng,
  onLike,
  onDislike,
  onDelete,
  builderLabel = 'Open in Builder',
}: OutfitDetailDrawerProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y({ open: true, onClose, containerRef: dialogRef });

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
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[10px] uppercase tracking-[0.14em] text-[#5E584F]">
                {subtitle}
              </p>
              {badge && (
                <span className="px-2 py-0.5 rounded-full bg-[#F4F0E8] border border-[#DFD2BE] text-[10px] font-medium text-[#6B4E2C]">
                  {badge}
                </span>
              )}
            </div>
            <h3
              id={titleId}
              className="font-editorial text-2xl font-semibold text-[#25231E] leading-tight mt-0.5"
            >
              {title}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {score && (
              <span className="px-2.5 py-1 rounded-full bg-[#E9EAE2] border border-[#C9CEC0] text-xs font-semibold text-[#464F3E]">
                {score.total}
              </span>
            )}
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
        <div className="flex-1 overflow-y-auto p-6 pb-8 space-y-5">
          <div className="max-w-[290px] mx-auto">
            <OutfitCollage garments={garments} size="lg" />
          </div>

          {score && (
            <div className="bg-white rounded-2xl border border-[#E3DBD0] p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Proportions', value: score.proportions },
                  { label: 'Texture', value: score.texture },
                  { label: 'Palette', value: score.palette },
                  { label: 'Cohesion', value: score.cohesion },
                ].map((bar) => (
                  <div key={bar.label} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#5E574D]">
                      <span>{bar.label}</span>
                      <span className="font-semibold">{bar.value}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#EFE9DF] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          bar.value >= 80
                            ? 'bg-[#5F6857]'
                            : bar.value >= 60
                              ? 'bg-[#94631E]'
                              : 'bg-[#B8593E]'
                        }`}
                        style={{ width: `${bar.value}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
              {score.missingSlots.length > 0 && (
                <p className="text-[11px] text-[#5E584F]">
                  Missing: {score.missingSlots.join(', ')}
                </p>
              )}
            </div>
          )}

          {notes && (
            <div className="text-xs text-[#4F4941] bg-white border border-[#E3DBD0] rounded-2xl p-4 leading-relaxed">
              <span className="font-medium text-[#5F6857]">Styling cue: </span>
              {notes}
            </div>
          )}

          <div className="space-y-2.5">
            <p className="text-[11px] uppercase tracking-wider font-medium text-[#6A6459]">
              Pieces ({garments.length})
            </p>
            <div className="space-y-2">
              {garments.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center gap-3 p-2.5 rounded-2xl bg-white border border-[#E3DBD0]"
                >
                  <PieceRowThumb item={g} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#25231E] truncate">{g.name}</p>
                    <p className="text-[11px] text-[#5E584F] truncate">
                      {CATEGORY_MAP[g.category]?.shortLabel ?? g.category} • {g.subcategory}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky Action Footer */}
        <div className="px-6 py-4 bg-white border-t border-[#E3DBD0] space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {onSave && (
              <button
                onClick={onSave}
                className="flex-1 btn-sage inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save Outfit
              </button>
            )}
            <button
              onClick={onOpenInBuilder}
              className={`${
                onSave ? 'btn-parchment' : 'flex-1 btn-sage'
              } inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium cursor-pointer`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {builderLabel}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onExportPng}
              className="btn-parchment inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export PNG
            </button>

            <div className="flex items-center gap-1 ml-auto">
              {onLike && (
                <button
                  onClick={onLike}
                  className={`inline-flex items-center gap-1 px-3 py-2 rounded-full border text-xs transition-colors cursor-pointer ${
                    isLiked
                      ? 'bg-[#E9EAE2] border-[#C9CEC0] text-[#464F3E]'
                      : 'bg-white border-[#E3DBD0] text-[#6A6459] hover:text-[#464F3E] hover:bg-[#E9EAE2]'
                  }`}
                  title="Like this outfit"
                  aria-label="Like outfit"
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
              )}
              {onDislike && (
                <button
                  onClick={onDislike}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[#E3DBD0] bg-white text-xs text-[#6A6459] hover:text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer"
                  title="Dislike and hide"
                  aria-label="Dislike outfit"
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              )}
              {onDelete && (
                <button
                  onClick={onDelete}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-full border border-[#E6CFC6] bg-white text-xs text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer"
                  title="Delete saved outfit"
                  aria-label="Delete outfit"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
