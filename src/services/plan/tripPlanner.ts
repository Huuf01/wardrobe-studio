import type {
  ColorProfile,
  Formality,
  GarmentItem,
  Season,
  StylePreference,
} from '../../types/wardrobe';
import {
  generateSeasonalSuggestions,
  scoreOutfit,
  sortByLayer,
} from '../styling/rulesEngine';

export type TripClimate = 'warm' | 'mild' | 'cold' | 'rainy';
export type TripOccasion = 'casual' | 'work' | 'dinner' | 'active';
export type TripOccasionCounts = Record<TripOccasion, number>;

export interface TripPackingItem {
  garmentId: string;
  packed: boolean;
}

export interface TripDayPlan {
  day: number;
  occasion: TripOccasion;
  label: string;
  garmentIds: string[];
  score: number;
}

export interface SavedTrip {
  id: string;
  name: string;
  days: number;
  climate: TripClimate;
  occasions: TripOccasionCounts;
  packingList: TripPackingItem[];
  dayPlans: TripDayPlan[];
  warnings: string[];
  createdAt: number;
  updatedAt: number;
}

export const TRIP_STORAGE_KEY = 'wardrobe_studio_trips_v1';

export const TRIP_OCCASION_META: {
  id: TripOccasion;
  label: string;
  formalities: Formality[];
}[] = [
  { id: 'casual', label: 'Casual / Sightseeing', formalities: ['casual', 'smart_casual'] },
  { id: 'work', label: 'Business / Work', formalities: ['business', 'smart_casual'] },
  { id: 'dinner', label: 'Dinner / Going Out', formalities: ['formal', 'smart_casual', 'business'] },
  { id: 'active', label: 'Active / Hiking', formalities: ['sport', 'loungewear', 'casual'] },
];

export const TRIP_CLIMATE_META: { id: TripClimate; label: string; season: Season }[] = [
  { id: 'warm', label: 'Warm', season: 'summer' },
  { id: 'mild', label: 'Mild', season: 'spring' },
  { id: 'cold', label: 'Cold', season: 'winter' },
  { id: 'rainy', label: 'Rainy', season: 'autumn' },
];

export function loadSavedTrips(): SavedTrip[] {
  try {
    const raw = localStorage.getItem(TRIP_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedTrip[]) : [];
  } catch {
    return [];
  }
}

export function saveSavedTrips(trips: SavedTrip[]): void {
  try {
    localStorage.setItem(TRIP_STORAGE_KEY, JSON.stringify(trips));
  } catch {
    // Ignore storage errors
  }
}

function isBaseTop(g: GarmentItem): boolean {
  return g.category === 'tshirts_tops' || g.category === 'shirts';
}

function isReusableLayer(g: GarmentItem): boolean {
  return (
    g.category === 'pants' ||
    g.category === 'shorts_skirts' ||
    g.category === 'outerwear' ||
    g.category === 'mid_layers' ||
    g.category === 'shoes' ||
    g.category === 'bags' ||
    g.category === 'accessories'
  );
}

function isOpenShoe(g: GarmentItem): boolean {
  if (g.category !== 'shoes') return false;
  return /\b(sandals?|slides?|open[- ]toe|flip[- ]flops?|mules?)\b/i.test(
    `${g.name} ${g.subcategory}`,
  );
}

export interface GenerateTripInput {
  name: string;
  climate: TripClimate;
  occasions: TripOccasionCounts;
  stylePreferences?: StylePreference[];
}

/**
 * Generates a minimal, re-wearable capsule packing list + day-by-day outfit schedule
 * using Tela's local rulesEngine (0 AI tokens, 100% offline).
 *
 * Optimizer awards a reuse bonus to outerwear, mid-layers, bottoms, shoes, and bags
 * already packed so you pack light, while favoring fresh base tops across days.
 */
export function generateTripPlan(
  garments: GarmentItem[],
  colorProfile: ColorProfile | null,
  input: GenerateTripInput,
): SavedTrip {
  const now = Date.now();
  const active = garments.filter((g) => g.isActive);
  const season =
    TRIP_CLIMATE_META.find((c) => c.id === input.climate)?.season ?? 'spring';
  const stylePreferences = input.stylePreferences ?? ['classic_balanced'];

  const slots: TripOccasion[] = [];
  for (const occ of TRIP_OCCASION_META) {
    const count = Math.max(0, Math.floor(input.occasions[occ.id] ?? 0));
    for (let i = 0; i < count; i++) slots.push(occ.id);
  }

  const totalDays = slots.length;
  const warnings: string[] = [];

  if (totalDays === 0) {
    warnings.push('Add at least one day to generate a packing list.');
  }
  if (active.length < 2 && totalDays > 0) {
    warnings.push('Add more garments to your closet to build complete trip outfits.');
  }

  let climatePool = active;
  if (input.climate === 'rainy' || input.climate === 'cold') {
    const closed = active.filter((g) => !isOpenShoe(g));
    if (closed.length >= 2) climatePool = closed;
  }

  const packedSet = new Set<string>();
  const topUsageCount = new Map<string, number>();
  const dayPlans: TripDayPlan[] = [];
  const usedSignatures = new Set<string>();

  for (let i = 0; i < slots.length; i++) {
    const occasion = slots[i];
    const meta = TRIP_OCCASION_META.find((m) => m.id === occasion)!;

    // Filter pool matching requested formality (fallback to full climate pool if sparse)
    const strictPool = climatePool.filter((g) => meta.formalities.includes(g.formality));
    const pool = strictPool.length >= 3 ? strictPool : climatePool;

    if (strictPool.length < 3 && active.length >= 2) {
      const msg = `Limited ${meta.label.toLowerCase()} pieces — reused versatile closet items.`;
      if (!warnings.includes(msg)) warnings.push(msg);
    }

    const candidates = generateSeasonalSuggestions(pool, {
      season,
      colorProfile,
      stylePreferences,
      occasion: meta.formalities[0],
      limit: 18,
    });

    if (candidates.length === 0) {
      if (active.length > 0) {
        const fallback = sortByLayer(pool.slice(0, Math.min(3, pool.length)));
        fallback.forEach((g) => packedSet.add(g.id));
        dayPlans.push({
          day: i + 1,
          occasion,
          label: `${meta.label}`,
          garmentIds: fallback.map((g) => g.id),
          score: scoreOutfit(fallback, colorProfile, stylePreferences, season).total,
        });
      }
      continue;
    }

    let best = candidates[0];
    let bestObjective = -Infinity;

    for (const cand of candidates) {
      let obj = cand.score.total;

      for (const g of cand.garments) {
        if (isReusableLayer(g) && packedSet.has(g.id)) {
          obj += 14; // Strong packing-light incentive for bottoms, outerwear, shoes, bags
        }
        if (isBaseTop(g)) {
          const uses = topUsageCount.get(g.id) ?? 0;
          obj -= uses * 8; // Rotate base tops for freshness
        }
      }

      if (usedSignatures.has(cand.signature)) {
        obj -= 12; // Prefer varied daily combinations
      }

      if (obj > bestObjective) {
        bestObjective = obj;
        best = cand;
      }
    }

    usedSignatures.add(best.signature);
    for (const g of best.garments) {
      packedSet.add(g.id);
      if (isBaseTop(g)) {
        topUsageCount.set(g.id, (topUsageCount.get(g.id) ?? 0) + 1);
      }
    }

    dayPlans.push({
      day: i + 1,
      occasion,
      label: meta.label,
      garmentIds: best.garments.map((g) => g.id),
      score: best.score.total,
    });
  }

  const packingList: TripPackingItem[] = Array.from(packedSet).map((garmentId) => ({
    garmentId,
    packed: false,
  }));

  return {
    id: crypto.randomUUID(),
    name: input.name.trim() || `${totalDays}-Day Trip`,
    days: totalDays,
    climate: input.climate,
    occasions: { ...input.occasions },
    packingList,
    dayPlans,
    warnings,
    createdAt: now,
    updatedAt: now,
  };
}
