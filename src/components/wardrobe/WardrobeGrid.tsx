import { useMemo, useState } from 'react';
import { Plus, Search, SlidersHorizontal, Shirt, Archive } from 'lucide-react';
import {
  CATEGORY_LIST,
  CATEGORY_MAP,
  SEASON_OPTIONS,
  TEXTURE_OPTIONS,
  VOLUME_FIT_OPTIONS,
  type ClothingCategory,
  type ColorProfile,
  type FabricTexture,
  type GarmentItem,
  type Season,
  type VolumeFit,
} from '../../types/wardrobe';
import {
  evaluatePaletteMatch,
  type PaletteMatchTier,
} from '../../services/color/cielab';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { getActiveGarmentBlob } from '../../db/database';

interface WardrobeGridProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  onSelectGarment: (item: GarmentItem) => void;
  onOpenAdd: () => void;
}

function GarmentCard({
  item,
  colorProfile,
  onClick,
}: {
  item: GarmentItem;
  colorProfile: ColorProfile | null;
  onClick: () => void;
}) {
  const thumbUrl = useBlobUrl(item.thumbnailBlob ?? getActiveGarmentBlob(item));
  const match = useMemo(
    () => evaluatePaletteMatch(item.colors, colorProfile),
    [item.colors, colorProfile],
  );

  const matchBadgeStyle: Record<PaletteMatchTier, string> = {
    great_match: 'bg-[#EEF3EC]/95 text-[#34502A] border-[#C9D8C3]',
    neutral: 'bg-[#F5F2EC]/95 text-[#5E574D] border-[#DED7CB]',
    outside_palette: 'bg-[#F8EFE9]/95 text-[#8A5038] border-[#E6CEC0]',
    no_palette: '',
  };

  return (
    <button
      onClick={onClick}
      className={`group text-left rounded-2xl border border-[#EAE4DA] overflow-hidden studio-card-shadow hover:border-[#CBC2B3] transition-all cursor-pointer flex flex-col ${
        item.isActive ? 'bg-white' : 'bg-[#F5F2EC]'
      }`}
    >
      <div className="relative aspect-square bg-[#F2ECE3] overflow-hidden">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={item.name}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#B8B0A3]">
            <Shirt className="w-10 h-10" strokeWidth={1.25} />
          </div>
        )}

        {/* Top-left Status badge */}
        {!item.isActive && (
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#1F1D1A]/80 text-[#FAF9F6] backdrop-blur-xs">
              <Archive className="w-2.5 h-2.5" />
              Inactive
            </span>
          </div>
        )}

        {/* Bottom-right Palette Match dot/pill */}
        {colorProfile && match.tier !== 'no_palette' && (
          <span
            className={`absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] font-medium border backdrop-blur-xs ${matchBadgeStyle[match.tier]}`}
            title={
              match.matchedSwatchName
                ? `Nearest palette swatch: ${match.matchedSwatchName}`
                : 'Outside your saved palette'
            }
          >
            {match.tier === 'great_match'
              ? 'Great'
              : match.tier === 'neutral'
                ? 'Neutral'
                : 'Off-Palette'}
          </span>
        )}
      </div>

      <div className="px-3.5 py-2.5">
        <h3 className="text-sm font-medium text-[#1F1D1A] line-clamp-2 leading-snug">
          {item.name}
        </h3>
      </div>
    </button>
  );
}

export function WardrobeGrid({
  garments,
  colorProfile,
  onSelectGarment,
  onOpenAdd,
}: WardrobeGridProps) {
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [categoryFilter, setCategoryFilter] = useState<ClothingCategory | 'all'>('all');
  const [seasonFilter, setSeasonFilter] = useState<Season | 'all'>('all');
  const [fitFilter, setFitFilter] = useState<VolumeFit | 'all'>('all');
  const [textureFilter, setTextureFilter] = useState<FabricTexture | 'all'>('all');
  const [paletteFilter, setPaletteFilter] = useState<PaletteMatchTier | 'all'>('all');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return garments.filter((item) => {
      if (statusFilter === 'active' && !item.isActive) return false;
      if (statusFilter === 'inactive' && item.isActive) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (seasonFilter !== 'all' && !item.seasons.includes(seasonFilter)) return false;
      if (fitFilter !== 'all' && item.volumeFit !== fitFilter) return false;
      if (textureFilter !== 'all' && item.texture !== textureFilter) return false;
      if (paletteFilter !== 'all' && colorProfile) {
        const res = evaluatePaletteMatch(item.colors, colorProfile);
        if (res.tier !== paletteFilter) return false;
      }
      if (q) {
        const haystack = [
          item.name,
          item.subcategory,
          CATEGORY_MAP[item.category]?.label,
          ...item.colors.map((c) => c.name),
          item.texture,
          item.volumeFit,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    garments,
    statusFilter,
    categoryFilter,
    seasonFilter,
    fitFilter,
    textureFilter,
    paletteFilter,
    search,
    colorProfile,
  ]);

  const activeCount = garments.filter((g) => g.isActive).length;
  const inactiveCount = garments.length - activeCount;

  const categoryCounts = useMemo(() => {
    const counts = new Map<ClothingCategory, number>();
    for (const g of garments) {
      if (statusFilter === 'active' && !g.isActive) continue;
      if (statusFilter === 'inactive' && g.isActive) continue;
      counts.set(g.category, (counts.get(g.category) ?? 0) + 1);
    }
    return counts;
  }, [garments, statusFilter]);

  const extraFilterCount = [
    seasonFilter !== 'all',
    fitFilter !== 'all',
    textureFilter !== 'all',
    paletteFilter !== 'all',
  ].filter(Boolean).length;

  const clearFilters = () => {
    setCategoryFilter('all');
    setSeasonFilter('all');
    setFitFilter('all');
    setTextureFilter('all');
    setPaletteFilter('all');
    setSearch('');
  };

  if (garments.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-12 text-center space-y-5">
        <div className="w-16 h-16 rounded-3xl bg-[#F2EFE9] border border-[#E5E0D7] mx-auto flex items-center justify-center text-[#8B6F4E]">
          <Shirt className="w-8 h-8" strokeWidth={1.5} />
        </div>
        <div>
          <h2 className="font-editorial text-3xl font-semibold">Your closet is ready</h2>
          <p className="text-sm text-[#686259] mt-2 max-w-md mx-auto">
            Upload photos of your clothes to start building your catalog.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            onClick={onOpenAdd}
            className="btn-sage inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add First Garment
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none">
            Wardrobe
          </h2>
        </div>

        {/* Status Segmented Toggle */}
        <div className="inline-flex p-1 rounded-xl bg-[#EFECE6] border border-[#E5E0D7] self-start sm:self-auto">
          {(
            [
              { id: 'active', label: `Active (${activeCount})` },
              { id: 'inactive', label: `Inactive (${inactiveCount})` },
              { id: 'all', label: `All (${garments.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-[#1F1D1A] shadow-xs'
                  : 'text-[#686259] hover:text-[#1F1D1A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Search + Filter Trigger */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5E584F] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search wardrobe"
            placeholder="Search wardrobe…"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-[#E5E0D7] text-sm focus:border-[#1F1D1A] focus-visible:ring-2 focus-visible:ring-[#25231E]"
          />
        </div>
        <button
          onClick={() => setShowFilters((v) => !v)}
          className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors cursor-pointer ${
            showFilters || extraFilterCount > 0
              ? 'bg-[#1F1D1A] text-[#FAF9F6] border-[#1F1D1A]'
              : 'bg-white text-[#3E3A34] border-[#E5E0D7] hover:bg-[#F5F2EC]'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Filters{extraFilterCount > 0 ? ` (${extraFilterCount})` : ''}</span>
        </button>
      </div>

      {/* Category Chips */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <button
          onClick={() => setCategoryFilter('all')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer ${
            categoryFilter === 'all'
              ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
              : 'bg-white text-[#5E574D] border-[#E3DBD0] hover:border-[#B4B9AA]'
          }`}
        >
          All Categories
        </button>
        {CATEGORY_LIST.map((cat) => {
          const count = categoryCounts.get(cat.id) ?? 0;
          if (count === 0 && categoryFilter !== cat.id) return null;
          return (
            <button
              key={cat.id}
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer ${
                categoryFilter === cat.id
                  ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                  : 'bg-white text-[#5E574D] border-[#E3DBD0] hover:border-[#B4B9AA]'
              }`}
            >
              {cat.shortLabel} ({count})
            </button>
          );
        })}
      </div>

      {/* Expandable Attribute Filters */}
      {showFilters && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4 rounded-2xl bg-white border border-[#E5E0D7]">
          <div>
            <label
              htmlFor="filter-season"
              className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
            >
              Season
            </label>
            <select
              id="filter-season"
              value={seasonFilter}
              onChange={(e) => setSeasonFilter(e.target.value as Season | 'all')}
              className="w-full px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
            >
              <option value="all">All Seasons</option>
              {SEASON_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-fit"
              className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
            >
              Fit / Volume
            </label>
            <select
              id="filter-fit"
              value={fitFilter}
              onChange={(e) => setFitFilter(e.target.value as VolumeFit | 'all')}
              className="w-full px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
            >
              <option value="all">All Fits</option>
              {VOLUME_FIT_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-texture"
              className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
            >
              Texture / Fabric
            </label>
            <select
              id="filter-texture"
              value={textureFilter}
              onChange={(e) => setTextureFilter(e.target.value as FabricTexture | 'all')}
              className="w-full px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs"
            >
              <option value="all">All Textures</option>
              {TEXTURE_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="filter-palette"
              className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
            >
              Palette Match
            </label>
            <select
              id="filter-palette"
              value={paletteFilter}
              onChange={(e) =>
                setPaletteFilter(e.target.value as PaletteMatchTier | 'all')
              }
              disabled={!colorProfile}
              className="w-full px-3 py-2 rounded-lg bg-[#FAF9F6] border border-[#E5E0D7] text-xs disabled:opacity-50"
            >
              <option value="all">
                {colorProfile ? 'All Matches' : 'Set palette first'}
              </option>
              <option value="great_match">Great</option>
              <option value="neutral">Core Neutral</option>
              <option value="outside_palette">Outside Palette</option>
            </select>
          </div>
        </div>
      )}

      {/* Results Grid */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center bg-white rounded-2xl border border-[#EAE4DA] space-y-3">
          <p className="text-sm text-[#686259]">No garments match your current filters.</p>
          <button
            onClick={clearFilters}
            className="text-xs font-medium text-[#1F1D1A] underline underline-offset-4 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((item) => (
            <GarmentCard
              key={item.id}
              item={item}
              colorProfile={colorProfile}
              onClick={() => onSelectGarment(item)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
