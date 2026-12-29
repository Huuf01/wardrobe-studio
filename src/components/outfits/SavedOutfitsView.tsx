import { useMemo, useState } from 'react';
import {
  FORMALITY_OPTIONS,
  SEASON_OPTIONS,
  formatLabel,
  type Formality,
  type GarmentItem,
  type Outfit,
  type Season,
} from '../../types/wardrobe';
import { deleteOutfit } from '../../db/database';
import { exportLookbookPng } from '../../services/styling/lookbookExport';
import { triggerDownload } from '../../services/backup/zipBackup';
import { OutfitCollage } from './OutfitCollage';
import { OutfitDetailDrawer } from './OutfitDetailDrawer';

interface SavedOutfitsViewProps {
  outfits: Outfit[];
  garments: GarmentItem[];
  onEditInBuilder: (outfit: Outfit) => void;
  onSavedToast: (msg: string) => void;
}

export function SavedOutfitsView({
  outfits,
  garments,
  onEditInBuilder,
  onSavedToast,
}: SavedOutfitsViewProps) {
  const [seasonFilter, setSeasonFilter] = useState<Season | 'all'>('all');
  const [occasionFilter, setOccasionFilter] = useState<Formality | 'all'>('all');
  const [selectedOutfitId, setSelectedOutfitId] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      outfits.filter((o) => {
        if (seasonFilter !== 'all' && !o.seasons.includes(seasonFilter)) return false;
        if (occasionFilter !== 'all' && o.occasion !== occasionFilter) return false;
        return true;
      }),
    [outfits, seasonFilter, occasionFilter],
  );

  const selectedOutfit = useMemo(
    () => (selectedOutfitId ? filtered.find((o) => o.id === selectedOutfitId) ?? null : null),
    [selectedOutfitId, filtered],
  );

  const garmentById = useMemo(
    () => new Map(garments.map((g) => [g.id, g])),
    [garments],
  );

  const selectedItems = useMemo(
    () =>
      selectedOutfit
        ? selectedOutfit.garmentIds
            .map((id) => garmentById.get(id))
            .filter((g): g is GarmentItem => Boolean(g))
        : [],
    [selectedOutfit, garmentById],
  );

  const handleExport = async (outfit: Outfit, items: GarmentItem[]) => {
    const subtitle = `${outfit.seasons.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' / ')} • ${formatLabel(outfit.occasion, FORMALITY_OPTIONS)}`;
    const blob = await exportLookbookPng(outfit.name, subtitle, items);
    const slug = outfit.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    triggerDownload(blob, `lookbook-${slug}.png`);
    onSavedToast(`Exported "${outfit.name}" as PNG.`);
  };

  if (outfits.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#E5E0D7] p-10 text-center space-y-2">
        <h3 className="font-editorial text-2xl font-semibold">No saved outfits yet</h3>
        <p className="text-sm text-[#686259]">
          Save your favorite combinations from 4-Season Suggestions or the Outfit Builder.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <select
          value={seasonFilter}
          onChange={(e) => setSeasonFilter(e.target.value as Season | 'all')}
          aria-label="Filter saved outfits by season"
          className="px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-xs"
        >
          <option value="all">All Seasons</option>
          {SEASON_OPTIONS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={occasionFilter}
          onChange={(e) => setOccasionFilter(e.target.value as Formality | 'all')}
          aria-label="Filter saved outfits by occasion"
          className="px-3 py-2 rounded-xl bg-white border border-[#E5E0D7] text-xs"
        >
          <option value="all">All Occasions</option>
          {FORMALITY_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E5E0D7] p-10 text-center space-y-2">
          <p className="text-sm text-[#5E574D]">No saved outfits match these filters.</p>
          <button
            type="button"
            onClick={() => {
              setSeasonFilter('all');
              setOccasionFilter('all');
            }}
            className="text-xs font-medium text-[#25231E] underline underline-offset-4 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 md:gap-4">
          {filtered.map((outfit) => {
            const items = outfit.garmentIds
              .map((id) => garmentById.get(id))
              .filter((g): g is GarmentItem => Boolean(g));
            return (
              <button
                key={outfit.id}
                type="button"
                onClick={() => setSelectedOutfitId(outfit.id)}
                aria-label={outfit.name}
                className="group block w-full text-left rounded-2xl focus-visible:ring-2 focus-visible:ring-[#25231E] cursor-pointer"
              >
                <OutfitCollage
                  garments={items}
                  size="md"
                  className="transition-all duration-200 group-hover:scale-[1.015] group-hover:border-[#BFB6A7] group-hover:shadow-md"
                />
              </button>
            );
          })}
        </div>
      )}

      {selectedOutfit && (
        <OutfitDetailDrawer
          title={selectedOutfit.name}
          subtitle={`${selectedOutfit.seasons.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' • ')} • ${formatLabel(selectedOutfit.occasion, FORMALITY_OPTIONS)}`}
          garments={selectedItems}
          notes={selectedOutfit.stylingNotes || undefined}
          onClose={() => setSelectedOutfitId(null)}
          onOpenInBuilder={() => {
            const target = selectedOutfit;
            setSelectedOutfitId(null);
            onEditInBuilder(target);
          }}
          onExportPng={() => void handleExport(selectedOutfit, selectedItems)}
          onDelete={() => {
            if (window.confirm(`Delete saved outfit "${selectedOutfit.name}"?`)) {
              void deleteOutfit(selectedOutfit.id);
              setSelectedOutfitId(null);
            }
          }}
          builderLabel="Edit in Builder"
        />
      )}
    </div>
  );
}
