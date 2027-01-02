import { useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudRain,
  Shuffle,
  Snowflake,
  Sun,
  X,
} from 'lucide-react';
import type {
  ColorProfile,
  Formality,
  GarmentItem,
  PlannedDay,
  StylePreference,
} from '../../types/wardrobe';
import { savePlannedDay } from '../../db/database';
import {
  pickMorningOutfits,
  setMorningDismissedDate,
} from '../../services/plan/morningPicker';
import type { TomorrowForecast } from '../../services/plan/weatherService';
import { formatLocalDate } from '../../services/plan/wearStats';
import { useDialogA11y } from '../../hooks/useDialogA11y';
import { OutfitCollage } from '../outfits/OutfitCollage';

const FORMALITY_PILLS: { id: Formality | 'any'; label: string }[] = [
  { id: 'any', label: 'Any' },
  { id: 'casual', label: 'Casual' },
  { id: 'smart_casual', label: 'Smart' },
  { id: 'business', label: 'Work' },
  { id: 'formal', label: 'Formal' },
];

interface MorningOutfitOverlayProps {
  garments: GarmentItem[];
  plannedDays: PlannedDay[];
  colorProfile: ColorProfile | null;
  stylePreferences: StylePreference[];
  todayWeather: TomorrowForecast | null;
  onClose: () => void;
  onWorn: (msg: string) => void;
}

export function MorningOutfitOverlay({
  garments,
  plannedDays,
  colorProfile,
  stylePreferences,
  todayWeather,
  onClose,
  onWorn,
}: MorningOutfitOverlayProps) {
  const todayStr = formatLocalDate(new Date());
  const [formality, setFormality] = useState<Formality | 'any'>('any');
  const [pickIdx, setPickIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleSkip = () => {
    setMorningDismissedDate(todayStr);
    onClose();
  };

  useDialogA11y({ open: true, onClose: handleSkip, containerRef: dialogRef });

  const picks = useMemo(
    () =>
      pickMorningOutfits(garments, plannedDays, colorProfile, stylePreferences, {
        todayStr,
        formality,
        weatherCondition: todayWeather?.condition,
        tempMaxC: todayWeather?.tempMaxC,
        limit: 8,
      }),
    [garments, plannedDays, colorProfile, stylePreferences, todayStr, formality, todayWeather],
  );

  const activePick = picks.length > 0 ? picks[pickIdx % picks.length] : null;

  const WeatherIcon =
    todayWeather?.condition === 'rainy'
      ? CloudRain
      : todayWeather?.condition === 'cold'
        ? Snowflake
        : todayWeather?.condition === 'warm'
          ? Sun
          : Cloud;

  const handleWearToday = async () => {
    if (!activePick) return;
    setSaving(true);
    try {
      await savePlannedDay({
        date: todayStr,
        outfitName: activePick.title,
        garmentIds: activePick.garments.map((g) => g.id),
        status: 'worn',
        updatedAt: Date.now(),
      });
      setMorningDismissedDate(todayStr);
      onWorn(`Logged "${activePick.title}" for today.`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#25231E]/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={handleSkip}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-[#FAF7F2] rounded-3xl border border-[#E3DBD0] shadow-2xl p-5 sm:p-6 space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#5F6857] font-medium">
              Good morning
            </p>
            <h2 id={titleId} className="font-editorial text-3xl font-semibold leading-tight text-[#25231E]">
              What to Wear Today
            </h2>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            aria-label="Close morning suggestion"
            className="p-2 rounded-full text-[#5E584F] hover:bg-[#ECE5DA] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Weather & Formality */}
        <div className="space-y-2.5">
          {todayWeather && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-[#E5E0D7] text-xs text-[#554F47]">
              <WeatherIcon className="w-3.5 h-3.5 text-[#5F6857]" />
              <span>
                {todayWeather.cityName} · {todayWeather.tempMinC}°–{todayWeather.tempMaxC}°C
              </span>
            </div>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {FORMALITY_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setFormality(pill.id);
                  setPickIdx(0);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  formality === pill.id
                    ? 'bg-[#5F6857] text-[#FAF7F2]'
                    : 'bg-white border border-[#E5E0D7] text-[#554F47] hover:bg-[#F3ECE2]'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* Outfit Collage */}
        {activePick ? (
          <div className="space-y-3">
            <div className="bg-[#F2ECE3] rounded-2xl border border-[#E3DBD0] p-3 overflow-hidden">
              <OutfitCollage garments={activePick.garments} />
            </div>
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-sm text-[#25231E] truncate">
                  {activePick.title}
                </div>
                <div className="text-[#686259] truncate">
                  {activePick.garments.map((g) => g.name).join(' · ')}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#EEF3EC] text-[#384F30] font-medium shrink-0">
                {activePick.score.total}/100
              </span>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-[#E5E0D7] p-6 text-center text-sm text-[#686259]">
            Add a top, bottom, and shoes to unlock daily outfit picks.
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={picks.length <= 1}
            onClick={() => setPickIdx((i) => i + 1)}
            className="btn-parchment inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium cursor-pointer disabled:opacity-45"
          >
            <Shuffle className="w-3.5 h-3.5" />
            Shuffle
          </button>
          <button
            type="button"
            disabled={!activePick || saving}
            onClick={() => void handleWearToday()}
            className="btn-sage inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium cursor-pointer disabled:opacity-45 flex-1"
          >
            <Check className="w-3.5 h-3.5" />
            Wear Today
          </button>
        </div>

        <button
          type="button"
          onClick={handleSkip}
          className="w-full text-center text-[11px] text-[#766E63] hover:text-[#25231E] cursor-pointer"
        >
          Skip for today (won&rsquo;t show again until tomorrow morning)
        </button>
      </div>
    </div>
  );
}
