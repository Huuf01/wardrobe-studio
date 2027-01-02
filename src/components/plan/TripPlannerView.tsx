import { useMemo, useState } from 'react';
import {
  Check,
  Luggage,
  Minus,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  TRIP_CLIMATE_META,
  TRIP_OCCASION_META,
  generateTripPlan,
  loadSavedTrips,
  saveSavedTrips,
  type SavedTrip,
  type TripClimate,
  type TripOccasionCounts,
} from '../../services/plan/tripPlanner';
import {
  CATEGORY_MAP,
  type ColorProfile,
  type GarmentItem,
  type StylePreference,
} from '../../types/wardrobe';
import { useBlobUrl } from '../../hooks/useBlobUrl';

function TripItemThumb({ item }: { item: GarmentItem | undefined }) {
  const url = useBlobUrl(item?.thumbnailBlob ?? item?.originalBlob);
  if (!item || !url) {
    return <div className="w-9 h-9 rounded-lg bg-[#ECE5DA] shrink-0" />;
  }
  return (
    <img
      src={url}
      alt={item.name}
      className="w-9 h-9 rounded-lg object-cover bg-[#F2ECE3] border border-[#E3DBD0] shrink-0"
    />
  );
}

interface TripPlannerViewProps {
  garments: GarmentItem[];
  colorProfile: ColorProfile | null;
  stylePreferences: StylePreference[];
  onSavedToast: (msg: string) => void;
}

const DEFAULT_OCCASIONS: TripOccasionCounts = {
  casual: 6,
  work: 1,
  dinner: 1,
  active: 2,
};

export function TripPlannerView({
  garments,
  colorProfile,
  stylePreferences,
  onSavedToast,
}: TripPlannerViewProps) {
  const [trips, setTrips] = useState<SavedTrip[]>(() => loadSavedTrips());
  const [activeTripId, setActiveTripId] = useState<string | null>(() => {
    const existing = loadSavedTrips();
    return existing[0]?.id ?? null;
  });
  const [creating, setCreating] = useState(() => loadSavedTrips().length === 0);

  const [tripName, setTripName] = useState('10-Day City & Trail Trip');
  const [climate, setClimate] = useState<TripClimate>('mild');
  const [occasions, setOccasions] = useState<TripOccasionCounts>(DEFAULT_OCCASIONS);

  const garmentById = useMemo(
    () => new Map(garments.map((g) => [g.id, g])),
    [garments],
  );

  const totalDays =
    occasions.casual + occasions.work + occasions.dinner + occasions.active;

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null,
    [trips, activeTripId],
  );

  const updateTrips = (next: SavedTrip[]) => {
    setTrips(next);
    saveSavedTrips(next);
  };

  const handleCreateTrip = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalDays <= 0) return;
    const plan = generateTripPlan(garments, colorProfile, {
      name: tripName,
      climate,
      occasions,
      stylePreferences,
    });
    const next = [plan, ...trips];
    updateTrips(next);
    setActiveTripId(plan.id);
    setCreating(false);
    onSavedToast(`Packed ${plan.packingList.length} items for "${plan.name}".`);
  };

  const handleTogglePacked = (tripId: string, garmentId: string) => {
    const next = trips.map((t) => {
      if (t.id !== tripId) return t;
      return {
        ...t,
        updatedAt: Date.now(),
        packingList: t.packingList.map((p) =>
          p.garmentId === garmentId ? { ...p, packed: !p.packed } : p,
        ),
      };
    });
    updateTrips(next);
  };

  const handleDeleteTrip = (tripId: string) => {
    const next = trips.filter((t) => t.id !== tripId);
    updateTrips(next);
    setActiveTripId(next[0]?.id ?? null);
    if (next.length === 0) setCreating(true);
  };

  const packedCount = activeTrip
    ? activeTrip.packingList.filter((p) => p.packed).length
    : 0;
  const totalPackedItems = activeTrip ? activeTrip.packingList.length : 0;

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {trips.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTripId(t.id);
                setCreating(false);
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
                !creating && activeTrip?.id === t.id
                  ? 'bg-[#5F6857] text-[#FAF7F2]'
                  : 'bg-white border border-[#E5E0D7] text-[#554F47] hover:bg-[#F3ECE2]'
              }`}
            >
              {t.name} ({t.days}d)
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="btn-parchment inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {creating ? 'Cancel' : 'New Trip'}
        </button>
      </div>

      {/* Create Form */}
      {creating && (
        <form
          onSubmit={handleCreateTrip}
          className="bg-white rounded-3xl border border-[#E5E0D7] p-5 sm:p-6 space-y-5 studio-card-shadow"
        >
          <div className="flex items-center gap-2">
            <Luggage className="w-5 h-5 text-[#5F6857]" />
            <h3 className="font-editorial text-2xl font-semibold text-[#25231E]">
              Plan a Trip Capsule
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="trip-name"
                className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1"
              >
                Trip Name
              </label>
              <input
                id="trip-name"
                type="text"
                value={tripName}
                onChange={(e) => setTripName(e.target.value)}
                placeholder="e.g. Lisbon Work & Hike"
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF9F6] border border-[#DED8CE] text-sm text-[#25231E]"
              />
            </div>

            <div>
              <span className="text-[11px] uppercase tracking-wider text-[#5E584F] block mb-1">
                Expected Weather
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {TRIP_CLIMATE_META.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setClimate(c.id)}
                    className={`py-2 rounded-xl text-xs font-medium cursor-pointer border transition-colors ${
                      climate === c.id
                        ? 'bg-[#5F6857] text-[#FAF7F2] border-[#5F6857]'
                        : 'bg-[#FAF9F6] text-[#554F47] border-[#E5E0D7] hover:bg-[#F3ECE2]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-wider text-[#5E584F]">
                Outfits by Occasion
              </span>
              <span className="text-xs font-medium text-[#5F6857]">
                Total: {totalDays} day{totalDays === 1 ? '' : 's'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {TRIP_OCCASION_META.map((occ) => (
                <div
                  key={occ.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#FAF9F6] border border-[#E5E0D7]"
                >
                  <span className="text-xs font-medium text-[#25231E]">{occ.label}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Decrease ${occ.label}`}
                      onClick={() =>
                        setOccasions((prev) => ({
                          ...prev,
                          [occ.id]: Math.max(0, prev[occ.id] - 1),
                        }))
                      }
                      className="w-7 h-7 rounded-full bg-white border border-[#DED8CE] flex items-center justify-center text-[#554F47] hover:bg-[#F3ECE2] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-5 text-center text-sm font-medium tabular-nums">
                      {occasions[occ.id]}
                    </span>
                    <button
                      type="button"
                      aria-label={`Increase ${occ.label}`}
                      onClick={() =>
                        setOccasions((prev) => ({
                          ...prev,
                          [occ.id]: Math.min(20, prev[occ.id] + 1),
                        }))
                      }
                      className="w-7 h-7 rounded-full bg-white border border-[#DED8CE] flex items-center justify-center text-[#554F47] hover:bg-[#F3ECE2] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={totalDays === 0}
            className="btn-sage w-full py-3 text-sm font-medium cursor-pointer disabled:opacity-45"
          >
            Generate Minimal Packing List &amp; Outfits
          </button>
        </form>
      )}

      {/* Active Trip View */}
      {!creating && activeTrip && (
        <div className="space-y-5">
          {/* Summary */}
          <div className="bg-white rounded-3xl border border-[#E5E0D7] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-editorial text-2xl font-semibold text-[#25231E]">
                {activeTrip.name}
              </h3>
              <p className="text-xs text-[#686259] mt-0.5">
                {activeTrip.days} days · {activeTrip.climate} weather ·{' '}
                <strong>{totalPackedItems} items</strong> packed (reuses bottoms, layers &amp; shoes)
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="text-xs font-medium text-[#5F6857]">
                  {packedCount} / {totalPackedItems} packed
                </div>
                <div className="w-28 h-1.5 rounded-full bg-[#EFECE6] overflow-hidden mt-1">
                  <div
                    className="h-full bg-[#5F6857] rounded-full transition-all"
                    style={{
                      width: `${totalPackedItems === 0 ? 0 : Math.round((packedCount / totalPackedItems) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteTrip(activeTrip.id)}
                aria-label="Delete trip"
                className="p-2 rounded-xl border border-[#E6CFC6] text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeTrip.warnings.length > 0 && (
            <div className="bg-[#FCF8EE] border border-[#E8DEC4] rounded-2xl px-4 py-3 text-xs text-[#6E5C2E] space-y-1">
              {activeTrip.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          {/* Suitcase Checklist */}
          <div className="bg-white rounded-3xl border border-[#E5E0D7] p-5 space-y-3">
            <h4 className="font-editorial text-xl font-semibold text-[#25231E]">
              Suitcase Checklist
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeTrip.packingList.map((entry) => {
                const g = garmentById.get(entry.garmentId);
                return (
                  <button
                    key={entry.garmentId}
                    type="button"
                    onClick={() => handleTogglePacked(activeTrip.id, entry.garmentId)}
                    className={`flex items-center gap-3 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      entry.packed
                        ? 'bg-[#EEF3EC] border-[#C9D8C3]'
                        : 'bg-[#FAF9F6] border-[#E5E0D7] hover:bg-[#F3ECE2]'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                        entry.packed
                          ? 'bg-[#5F6857] border-[#5F6857] text-white'
                          : 'bg-white border-[#CBBFA8]'
                      }`}
                    >
                      {entry.packed && <Check className="w-3 h-3" />}
                    </span>
                    <TripItemThumb item={g} />
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-medium truncate ${
                          entry.packed ? 'line-through text-[#5E584F]' : 'text-[#25231E]'
                        }`}
                      >
                        {g?.name ?? 'Removed item'}
                      </div>
                      <div className="text-[10px] text-[#766E63]">
                        {g ? CATEGORY_MAP[g.category]?.label : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Day-by-Day Outfits */}
          <div className="bg-white rounded-3xl border border-[#E5E0D7] p-5 space-y-3">
            <h4 className="font-editorial text-xl font-semibold text-[#25231E]">
              Day-by-Day Outfit Schedule
            </h4>
            <div className="divide-y divide-[#EFECE6]">
              {activeTrip.dayPlans.map((dp) => (
                <div key={dp.day} className="py-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <div className="w-28 shrink-0">
                    <div className="text-xs font-semibold text-[#25231E]">Day {dp.day}</div>
                    <div className="text-[10px] text-[#5F6857] font-medium">{dp.label}</div>
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-1 min-w-0">
                    {dp.garmentIds.map((gid) => (
                      <TripItemThumb key={gid} item={garmentById.get(gid)} />
                    ))}
                  </div>
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-[#FAF9F6] border border-[#E5E0D7] text-[#554F47] shrink-0">
                    {dp.score}/100
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
