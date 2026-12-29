import type {
  ColorProfile,
  GarmentItem,
  Outfit,
  PlannedDay,
  StylePreference,
} from '../../types/wardrobe';
import {
  generateSeasonalSuggestions,
  scoreOutfit,
  sortByLayer,
  type SuggestedOutfit,
} from '../styling/rulesEngine';
import { weatherToSeason, type WeatherCondition } from './weatherService';

export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDateTodayOrPast(dateStr: string, todayStr = formatLocalDate(new Date())): boolean {
  return dateStr <= todayStr;
}

export interface WearStatsResult {
  mostWorn: { garment: GarmentItem; count: number } | null;
  neverWorn: GarmentItem[];
  utilizationPct: number;
  totalWornDays: number;
  wearCounts: Record<string, number>;
}

/**
 * Computes wear frequency strictly from days marked 'worn'
 * (future 'planned' outfits do not inflate wear stats).
 */
export function computeWearStats(
  garments: GarmentItem[],
  plannedDays: PlannedDay[],
): WearStatsResult {
  const active = garments.filter((g) => g.isActive);
  const activeIds = new Set(active.map((g) => g.id));
  const wearCounts: Record<string, number> = {};
  let totalWornDays = 0;

  for (const day of plannedDays) {
    if (day.status !== 'worn') continue;
    totalWornDays += 1;
    const uniqueInDay = new Set(day.garmentIds);
    for (const gid of uniqueInDay) {
      if (!activeIds.has(gid)) continue;
      wearCounts[gid] = (wearCounts[gid] ?? 0) + 1;
    }
  }

  let mostWorn: { garment: GarmentItem; count: number } | null = null;
  const neverWorn: GarmentItem[] = [];
  let wornUniqueCount = 0;

  for (const g of active) {
    const count = wearCounts[g.id] ?? 0;
    if (count > 0) {
      wornUniqueCount += 1;
      if (!mostWorn || count > mostWorn.count) {
        mostWorn = { garment: g, count };
      }
    } else {
      neverWorn.push(g);
    }
  }

  const utilizationPct =
    active.length === 0 ? 0 : Math.round((wornUniqueCount / active.length) * 100);

  return {
    mostWorn,
    neverWorn,
    utilizationPct,
    totalWornDays,
    wearCounts,
  };
}

function isOpenShoe(g: GarmentItem): boolean {
  if (g.category !== 'shoes') return false;
  return /\b(sandals?|slides?|open[- ]toe|flip[- ]flops?|mules?)\b/i.test(`${g.name} ${g.subcategory}`);
}

/**
 * Returns up to 3 weather-appropriate outfits drawn from saved outfits first,
 * topped up with generated seasonal suggestions filtered for tomorrow's weather.
 */
export function pickWeatherOutfits(
  garments: GarmentItem[],
  savedOutfits: Outfit[],
  condition: WeatherCondition,
  tempMaxC: number,
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
): SuggestedOutfit[] {
  const active = garments.filter((g) => g.isActive);
  const season = weatherToSeason(condition, tempMaxC);
  const picks: SuggestedOutfit[] = [];
  const usedSigs = new Set<string>();

  const fitsWeather = (items: GarmentItem[]): boolean => {
    if (condition === 'rainy') {
      if (items.some(isOpenShoe)) return false;
    }
    if (condition === 'cold') {
      if (items.some(isOpenShoe)) return false;
      const hasOuterOrMid = items.some(
        (g) => g.category === 'outerwear' || g.category === 'mid_layers',
      );
      const closetHasOuterOrMid = active.some(
        (g) => g.category === 'outerwear' || g.category === 'mid_layers',
      );
      if (closetHasOuterOrMid && !hasOuterOrMid) return false;
    }
    return true;
  };

  // Prefer weather-ready saved outfits first
  const activeById = new Map(active.map((g) => [g.id, g]));
  for (const outfit of savedOutfits) {
    if (picks.length >= 3) break;
    const items = outfit.garmentIds
      .map((id) => activeById.get(id))
      .filter((g): g is GarmentItem => Boolean(g));
    if (items.length < 2) continue;
    if (!fitsWeather(items)) continue;
    const sig = items.map((g) => g.id).sort().join('|');
    if (usedSigs.has(sig)) continue;
    usedSigs.add(sig);
    picks.push({
      signature: sig,
      garments: sortByLayer(items),
      score: scoreOutfit(items, colorProfile, stylePreferences, season),
      season,
      occasion: outfit.occasion,
      title: outfit.name,
    });
  }

  // Fill remaining slots from generated seasonal suggestions
  if (picks.length < 3) {
    const weatherPool =
      condition === 'rainy' || condition === 'cold'
        ? active.filter((g) => !isOpenShoe(g))
        : active;
    const generated = generateSeasonalSuggestions(weatherPool, {
      season,
      colorProfile,
      stylePreferences,
      limit: 12,
    });
    for (const s of generated) {
      if (picks.length >= 3) break;
      if (usedSigs.has(s.signature)) continue;
      if (!fitsWeather(s.garments)) continue;
      usedSigs.add(s.signature);
      picks.push(s);
    }
  }

  return picks;
}
