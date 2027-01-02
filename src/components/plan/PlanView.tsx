import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Sun,
  Cloud,
  Snowflake,
  RefreshCw,
  Check,
  X,
  Trash2,
  Shirt,
  MapPin,
  Loader2,
} from 'lucide-react';
import type {
  AISettings,
  ColorProfile,
  GarmentItem,
  Outfit,
  PlannedDay,
} from '../../types/wardrobe';
import {
  deletePlannedDay,
  savePlannedDay,
  togglePlannedDayStatus,
} from '../../db/database';
import {
  fetchTomorrowWeather,
  geocodeCity,
  loadWeatherStore,
  type SavedWeatherLocation,
  type TomorrowForecast,
} from '../../services/plan/weatherService';
import {
  computeWearStats,
  formatLocalDate,
  isDateTodayOrPast,
  pickWeatherOutfits,
} from '../../services/plan/wearStats';
import { useBlobUrl } from '../../hooks/useBlobUrl';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { OutfitCollage } from '../outfits/OutfitCollage';
import { TripPlannerView } from './TripPlannerView';

interface PlanViewProps {
  garments: GarmentItem[];
  outfits: Outfit[];
  plannedDays: PlannedDay[];
  colorProfile: ColorProfile | null;
  settings: AISettings;
  onSavedToast: (msg: string) => void;
  onOpenMorningOverlay?: () => void;
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function DayCircleThumb({ item }: { item: GarmentItem }) {
  const url = useBlobUrl(item.thumbnailBlob ?? item.originalBlob);
  if (!url) {
    return (
      <div className="w-full h-full rounded-full bg-[#ECE5DA] flex items-center justify-center text-[#8C8477]">
        <Shirt className="w-3.5 h-3.5" />
      </div>
    );
  }
  return <img src={url} alt={item.name} className="w-full h-full object-cover rounded-full" />;
}

export function PlanView({
  garments,
  outfits,
  plannedDays,
  colorProfile,
  settings,
  onSavedToast,
  onOpenMorningOverlay,
}: PlanViewProps) {
  const [subTab, setSubTab] = useState<'calendar' | 'trips'>('calendar');
  const todayStr = formatLocalDate(new Date());
  const tomorrow = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return formatLocalDate(d);
  }, []);

  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [showNeverWorn, setShowNeverWorn] = useState(false);
  const dayModalTitleId = useId();
  const dayModalRef = useRef<HTMLDivElement>(null);
  const fetchedLocationKeyRef = useRef<string | null>(null);
  useDialogA11y({
    open: Boolean(selectedDate),
    onClose: () => setSelectedDate(null),
    containerRef: dayModalRef,
  });

  const garmentById = useMemo(
    () => new Map(garments.map((g) => [g.id, g])),
    [garments],
  );

  // Weather state (Open-Meteo free API, no key, cached locally)
  const initialWeather = useMemo(() => loadWeatherStore(), []);
  const [location, setLocation] = useState<SavedWeatherLocation | null>(initialWeather.location);
  const [forecast, setForecast] = useState<TomorrowForecast | null>(initialWeather.forecast);
  const [cityInput, setCityInput] = useState(initialWeather.location?.name ?? '');
  const [editingCity, setEditingCity] = useState(!initialWeather.location);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  // Refresh cached forecast once per day automatically when location exists
  useEffect(() => {
    if (!location) return;
    const isFresh =
      forecast &&
      forecast.date === tomorrow &&
      Date.now() - forecast.fetchedAt < 6 * 60 * 60 * 1000;
    if (isFresh) return;

    const locKey = `${location.name}:${tomorrow}`;
    if (fetchedLocationKeyRef.current === locKey) return;
    fetchedLocationKeyRef.current = locKey;

    let cancelled = false;
    setWeatherLoading(true);
    fetchTomorrowWeather(location)
      .then((res) => {
        if (!cancelled) {
          setForecast(res);
          setWeatherError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setWeatherError(err instanceof Error ? err.message : 'Weather unavailable.');
        }
      })
      .finally(() => {
        if (!cancelled) setWeatherLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location, tomorrow, forecast]);

  const plannedMap = useMemo(() => {
    const map = new Map<string, PlannedDay>();
    for (const d of plannedDays) map.set(d.date, d);
    return map;
  }, [plannedDays]);

  const stats = useMemo(
    () => computeWearStats(garments, plannedDays),
    [garments, plannedDays],
  );

  const weatherOutfits = useMemo(() => {
    if (!forecast) return [];
    return pickWeatherOutfits(
      garments,
      outfits,
      forecast.condition,
      forecast.tempMaxC,
      colorProfile,
      settings.stylePreferences,
    );
  }, [garments, outfits, forecast, colorProfile, settings.stylePreferences]);

  // Build Monday-first month grid
  const calendarCells = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: { dateStr: string | null; dayNum: number | null }[] = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ dateStr: ds, dayNum: d });
    }
    return cells;
  }, [viewDate]);

  const monthLabel = viewDate.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const handleSaveCity = async (e: React.FormEvent) => {
    e.preventDefault();
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const loc = await geocodeCity(cityInput);
      setLocation(loc);
      setCityInput(loc.name);
      const fc = await fetchTomorrowWeather(loc);
      setForecast(fc);
      setEditingCity(false);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Could not fetch weather.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleRefreshWeather = async () => {
    if (!location) return;
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const fc = await fetchTomorrowWeather(location);
      setForecast(fc);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Weather refresh failed.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleAssignOutfitToDate = async (
    dateStr: string,
    outfitName: string,
    garmentIds: string[],
    outfitId?: string,
  ) => {
    const existing = plannedMap.get(dateStr);
    if (
      existing &&
      !window.confirm(`Replace "${existing.outfitName}" on ${dateStr} with "${outfitName}"?`)
    ) {
      return;
    }
    const autoStatus: 'worn' | 'planned' = isDateTodayOrPast(dateStr, todayStr)
      ? 'worn'
      : 'planned';
    try {
      await savePlannedDay({
        date: dateStr,
        outfitId,
        outfitName,
        garmentIds,
        status: autoStatus,
        updatedAt: Date.now(),
      });
      onSavedToast(
        autoStatus === 'worn'
          ? `Logged "${outfitName}" as worn on ${dateStr}.`
          : `Planned "${outfitName}" for ${dateStr}.`,
      );
    } catch (err) {
      onSavedToast(err instanceof Error ? err.message : 'Failed to save planned day.');
    }
  };

  const selectedEntry = selectedDate ? plannedMap.get(selectedDate) : undefined;

  const WeatherIcon =
    forecast?.condition === 'rainy'
      ? CloudRain
      : forecast?.condition === 'cold'
        ? Snowflake
        : forecast?.condition === 'warm'
          ? Sun
          : Cloud;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Left-aligned Editorial Header + Calendar / Trips Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h2 className="font-editorial text-3xl md:text-4xl font-semibold leading-none text-[#25231E]">
            Plan
          </h2>
          <div className="inline-flex p-1 rounded-full bg-[#F3ECE2] border border-[#DDD4C6]">
            <button
              type="button"
              onClick={() => setSubTab('calendar')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                subTab === 'calendar'
                  ? 'bg-[#5F6857] text-[#FAF7F2]'
                  : 'text-[#554F47] hover:text-[#25231E]'
              }`}
            >
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setSubTab('trips')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                subTab === 'trips'
                  ? 'bg-[#5F6857] text-[#FAF7F2]'
                  : 'text-[#554F47] hover:text-[#25231E]'
              }`}
            >
              Trips &amp; Packing
            </button>
          </div>
        </div>
        {onOpenMorningOverlay && (
          <button
            type="button"
            onClick={onOpenMorningOverlay}
            className="btn-parchment px-4 py-2 text-xs font-medium cursor-pointer shrink-0"
          >
            Today&rsquo;s Outfit
          </button>
        )}
      </div>

      {subTab === 'trips' ? (
        <TripPlannerView
          garments={garments}
          colorProfile={colorProfile}
          stylePreferences={settings.stylePreferences}
          onSavedToast={onSavedToast}
        />
      ) : (
      <>
      {/* Monthly Calendar Card */}
      <section className="bg-white rounded-3xl border border-[#E3DBD0] p-5 md:p-6 space-y-4 studio-card-shadow">
        <div className="flex items-center justify-between">
          <h3 className="font-editorial text-3xl font-semibold text-[#25231E]">
            {monthLabel}
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))
              }
              className="w-8 h-8 rounded-full bg-[#F3ECE2] border border-[#DDD4C6] flex items-center justify-center text-[#25231E] hover:bg-[#EAE1D3] cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() =>
                setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1))
              }
              className="w-8 h-8 rounded-full bg-[#F3ECE2] border border-[#DDD4C6] flex items-center justify-center text-[#25231E] hover:bg-[#EAE1D3] cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 text-center text-xs font-medium text-[#5E584F] pb-1">
          {WEEKDAYS.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-7 gap-y-2 gap-x-1">
          {calendarCells.map((cell, idx) => {
            if (!cell.dateStr || !cell.dayNum) {
              return <div key={`empty-${idx}`} className="aspect-square" />;
            }
            const entry = plannedMap.get(cell.dateStr);
            const isToday = cell.dateStr === todayStr;
            const isSelected = cell.dateStr === selectedDate;
            const leadGarment = entry
              ? entry.garmentIds.map((id) => garmentById.get(id)).find(Boolean)
              : undefined;

            return (
              <button
                key={cell.dateStr}
                onClick={() => setSelectedDate(cell.dateStr)}
                className="flex flex-col items-center justify-center gap-0.5 py-0.5 cursor-pointer group"
                title={
                  entry
                    ? `${entry.outfitName} (${entry.status})`
                    : `Plan outfit for ${cell.dateStr}`
                }
              >
                <div
                  className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-sm transition-all ${
                    entry
                      ? entry.status === 'worn'
                        ? 'ring-2 ring-[#5F6857] bg-[#F2ECE3]'
                        : 'ring-2 ring-dashed ring-[#A5A99C] bg-[#F5F2EB]'
                      : isToday
                        ? 'bg-[#E9EAE2] ring-2 ring-[#5F6857] font-semibold text-[#25231E]'
                        : 'text-[#3A3731] hover:bg-[#F2ECE3]'
                  } ${isSelected ? 'scale-105 shadow-md' : ''}`}
                >
                  {leadGarment ? (
                    <DayCircleThumb item={leadGarment} />
                  ) : (
                    <span>{cell.dayNum}</span>
                  )}
                  {entry && (
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center text-[7px] ${
                        entry.status === 'worn'
                          ? 'bg-[#5F6857] text-white'
                          : 'bg-[#DDD4C6] text-[#554F47]'
                      }`}
                    >
                      {entry.status === 'worn' ? <Check className="w-2 h-2" strokeWidth={3} /> : ''}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Tomorrow Weather Card (Open-Meteo Free, No Key) */}
      <section className="bg-[#E9EAE2] rounded-3xl border border-[#D4D7CB] p-4 sm:p-5 space-y-3.5">
        {editingCity || !location ? (
          <form onSubmit={(e) => void handleSaveCity(e)} className="space-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-[#5F6857] shrink-0" aria-hidden="true" />
              <input
                type="text"
                aria-label="City for tomorrow's weather"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="City"
                className="flex-1 min-w-0 px-3.5 py-2 rounded-full bg-white border border-[#D4D7CB] text-sm focus:border-[#5F6857] focus-visible:ring-2 focus-visible:ring-[#25231E]"
              />
              <button
                type="submit"
                disabled={weatherLoading}
                className="btn-sage px-4 py-2 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {weatherLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save
              </button>
              {location && (
                <button
                  type="button"
                  onClick={() => setEditingCity(false)}
                  aria-label="Cancel city edit"
                  className="btn-parchment w-8 h-8 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {weatherError && <p className="text-xs text-[#9A422B]">{weatherError}</p>}
          </form>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <WeatherIcon className="w-5 h-5 text-[#5F6857] mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-semibold text-[#25231E]">
                    {forecast
                      ? `${forecast.label} · ${forecast.tempMaxC}°C`
                      : `Weather for ${location.name}`}
                  </h3>
                  <p className="text-xs text-[#555248] mt-0.5">
                    {forecast
                      ? `${location.name} (${forecast.tempMinC}°–${forecast.tempMaxC}°C, ${forecast.precipitationProb}% rain) — Here are 3 outfits that work.`
                      : weatherLoading
                        ? 'Checking tomorrow’s forecast…'
                        : 'Refresh to load tomorrow’s forecast.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => void handleRefreshWeather()}
                  disabled={weatherLoading}
                  className="w-8 h-8 rounded-full bg-white/70 border border-[#D4D7CB] flex items-center justify-center text-[#555248] hover:bg-white cursor-pointer"
                  title="Refresh weather"
                  aria-label="Refresh weather"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => setEditingCity(true)}
                  className="px-2.5 py-1 rounded-full bg-white/70 border border-[#D4D7CB] text-[11px] text-[#555248] hover:bg-white cursor-pointer"
                >
                  City
                </button>
              </div>
            </div>

            {weatherError && <p className="text-xs text-[#9A422B]">{weatherError}</p>}

            {forecast && weatherOutfits.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {weatherOutfits.map((s) => (
                  <button
                    key={s.signature}
                    onClick={() =>
                      void handleAssignOutfitToDate(
                        tomorrow,
                        s.title,
                        s.garments.map((g) => g.id),
                      )
                    }
                    className="bg-white/90 hover:bg-white rounded-2xl border border-[#DCE0D5] p-2.5 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5"
                  >
                    <OutfitCollage garments={s.garments} size="sm" />
                    <div className="px-0.5">
                      <p className="text-xs font-medium text-[#25231E] line-clamp-2 leading-snug">{s.title}</p>
                      <p className="text-[10px] text-[#5F6857] font-medium mt-0.5">
                        + Plan for tomorrow
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* 3 Wear-Tracking Stat Tiles (No Cost per Wear) */}
      <section className="grid grid-cols-3 gap-3">
        <div className="bg-[#F2ECE3] rounded-2xl border border-[#E3DBD0] p-4 text-center">
          <p className="text-[11px] font-medium text-[#6A6459]">Most worn</p>
          <p className="text-sm font-semibold text-[#25231E] mt-1 line-clamp-1">
            {stats.mostWorn ? stats.mostWorn.garment.name : '—'}
          </p>
          <p className="text-[11px] text-[#5E584F] mt-0.5">
            {stats.mostWorn
              ? `${stats.mostWorn.count} wear${stats.mostWorn.count === 1 ? '' : 's'}`
              : 'No logs yet'}
          </p>
        </div>

        <div className="bg-[#F2ECE3] rounded-2xl border border-[#E3DBD0] p-4 text-center">
          <p className="text-[11px] font-medium text-[#5E584F]">Closet utilization</p>
          <p className="text-xl font-editorial font-semibold text-[#25231E] mt-0.5">
            {stats.utilizationPct}%
          </p>
          <p className="text-[11px] text-[#5E584F]">
            {stats.totalWornDays} day{stats.totalWornDays === 1 ? '' : 's'} logged
          </p>
        </div>

        <button
          onClick={() => setShowNeverWorn((v) => !v)}
          className="bg-[#F2ECE3] hover:bg-[#EAE1D3] rounded-2xl border border-[#E3DBD0] p-4 text-center transition-colors cursor-pointer"
        >
          <p className="text-[11px] font-medium text-[#6A6459]">Never worn</p>
          <p className="text-xl font-editorial font-semibold text-[#25231E] mt-0.5">
            {stats.neverWorn.length} item{stats.neverWorn.length === 1 ? '' : 's'}
          </p>
          <p className="text-[11px] text-[#5F6857] underline underline-offset-2">
            {showNeverWorn ? 'Hide list' : 'View list'}
          </p>
        </button>
      </section>

      {/* Expandable Never Worn Drawer */}
      {showNeverWorn && (
        <section className="bg-white rounded-3xl border border-[#E3DBD0] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-editorial text-2xl font-semibold">
              Never Worn ({stats.neverWorn.length})
            </h3>
            <button
              onClick={() => setShowNeverWorn(false)}
              aria-label="Close never worn list"
              className="p-1.5 rounded-full hover:bg-[#F2ECE3] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {stats.neverWorn.length === 0 ? (
            <p className="text-xs text-[#6A6459]">
              Every active piece in your closet has been logged at least once!
            </p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {stats.neverWorn.slice(0, 15).map((g) => (
                <div key={g.id} className="space-y-1">
                  <div className="aspect-square rounded-xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden">
                    <DayCircleThumb item={g} />
                  </div>
                  <p className="text-[10px] text-[#554F47] truncate text-center">{g.name}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Selected Day Assignment Modal */}
      {selectedDate && (
        <div
          className="fixed inset-0 z-50 bg-[#25231E]/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedDate(null)}
        >
          <div
            ref={dayModalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dayModalTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#FAF7F2] rounded-3xl border border-[#E3DBD0] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-white border-b border-[#E3DBD0] flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#5E584F]">
                  {isDateTodayOrPast(selectedDate, todayStr) ? 'Today / Past • Auto-Worn' : 'Upcoming • Planned'}
                </p>
                <h3 id={dayModalTitleId} className="font-editorial text-2xl font-semibold">
                  {selectedDate}
                </h3>
              </div>
              <button
                onClick={() => setSelectedDate(null)}
                aria-label="Close day modal"
                className="p-1.5 rounded-full hover:bg-[#F2ECE3] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[65vh] overflow-y-auto">
              {selectedEntry && (
                <div className="bg-white rounded-2xl border border-[#E3DBD0] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-[#25231E]">
                        {selectedEntry.outfitName}
                      </p>
                      <p className="text-[11px] text-[#5E584F] capitalize mt-0.5">
                        Status: {selectedEntry.status}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        if (!window.confirm(`Remove "${selectedEntry.outfitName}" from ${selectedDate}?`)) {
                          return;
                        }
                        void deletePlannedDay(selectedDate).catch((err) =>
                          onSavedToast(
                            err instanceof Error ? err.message : 'Failed to remove planned day.',
                          ),
                        );
                      }}
                      aria-label="Delete planned outfit"
                      className="p-1.5 rounded-full text-[#5E584F] hover:text-[#9A422B] hover:bg-[#FCF2EE] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() =>
                        void togglePlannedDayStatus(
                          selectedDate,
                          selectedEntry.status === 'worn' ? 'planned' : 'worn',
                        ).catch((err) =>
                          onSavedToast(
                            err instanceof Error ? err.message : 'Failed to update status.',
                          ),
                        )
                      }
                      className={
                        selectedEntry.status === 'worn'
                          ? 'btn-parchment px-4 py-1.5 text-xs font-medium cursor-pointer'
                          : 'btn-sage px-4 py-1.5 text-xs font-medium cursor-pointer'
                      }
                    >
                      {selectedEntry.status === 'worn' ? 'Switch to Planned' : 'Mark as Worn'}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-[#6A6459]">
                  Assign a Saved Outfit
                </p>
                {outfits.length === 0 ? (
                  <p className="text-xs text-[#7D766B] bg-white rounded-xl border border-[#E3DBD0] p-4">
                    No saved outfits yet. Save a look in the <strong>Outfits</strong> tab first!
                  </p>
                ) : (
                  <div className="space-y-2">
                    {outfits.map((o) => {
                      const outfitGarments = o.garmentIds
                        .map((id) => garmentById.get(id))
                        .filter((g): g is GarmentItem => Boolean(g));
                      return (
                        <button
                          key={o.id}
                          onClick={() => {
                            void handleAssignOutfitToDate(selectedDate, o.name, o.garmentIds, o.id);
                            setSelectedDate(null);
                          }}
                          className="w-full text-left bg-white hover:bg-[#F2ECE3] rounded-2xl border border-[#E3DBD0] p-2.5 flex items-center gap-3 cursor-pointer"
                        >
                          <div className="w-14 shrink-0">
                            <OutfitCollage garments={outfitGarments} size="sm" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">{o.name}</p>
                            <p className="text-[11px] text-[#7D766B] capitalize">
                              {o.garmentIds.length} pieces • {o.occasion.replace('_', ' ')}
                            </p>
                          </div>
                          <span className="btn-sage px-3 py-1 text-[11px] shrink-0">Assign</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  );
}
