import type {
  ColorProfile,
  Formality,
  GarmentItem,
  PlannedDay,
  StylePreference,
} from '../../types/wardrobe';
import {
  generateSeasonalSuggestions,
  type SuggestedOutfit,
} from '../styling/rulesEngine';
import { weatherToSeason, type WeatherCondition } from './weatherService';
import { formatLocalDate } from './wearStats';

export const MORNING_DISMISSED_KEY = 'wardrobe_studio_morning_dismissed_v1';

export function getMorningDismissedDate(): string | null {
  try {
    return localStorage.getItem(MORNING_DISMISSED_KEY);
  } catch {
    return null;
  }
}

export function setMorningDismissedDate(dateStr: string): void {
  try {
    localStorage.setItem(MORNING_DISMISSED_KEY, dateStr);
  } catch {
    // Ignore storage errors
  }
}

export interface MorningOverlayCheckInput {
  now: Date;
  onboardingCompleted: boolean;
  garmentsCount: number;
  todayPlanned: boolean;
  dismissedDate: string | null;
}

/**
 * Shows the "What to Wear Today" overlay strictly in the morning (before 12:00 noon),
 * once per day until worn or dismissed, and only when the user has a usable closet.
 */
export function shouldShowMorningOverlay(input: MorningOverlayCheckInput): boolean {
  if (!input.onboardingCompleted) return false;
  if (input.garmentsCount < 2) return false;
  if (input.todayPlanned) return false;
  if (input.now.getHours() >= 12) return false;
  const todayStr = formatLocalDate(input.now);
  return input.dismissedDate !== todayStr;
}

function daysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00`).getTime();
  const b = new Date(`${dateB}T00:00:00`).getTime();
  return Math.round(Math.abs(a - b) / (24 * 60 * 60 * 1000));
}

function isOpenShoe(g: GarmentItem): boolean {
  if (g.category !== 'shoes') return false;
  return /\b(sandals?|slides?|open[- ]toe|flip[- ]flops?|mules?)\b/i.test(
    `${g.name} ${g.subcategory}`,
  );
}

export interface MorningPickerOptions {
  todayStr: string;
  formality?: Formality | 'any';
  weatherCondition?: WeatherCondition;
  tempMaxC?: number;
  limit?: number;
}

/**
 * Picks ready-to-wear outfits for today, matching weather and formality while
 * deprioritizing garments worn in the last 3 days so suggestions feel fresh.
 */
export function pickMorningOutfits(
  garments: GarmentItem[],
  plannedDays: PlannedDay[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  options: MorningPickerOptions,
): SuggestedOutfit[] {
  const active = garments.filter((g) => g.isActive);
  if (active.length < 2) return [];

  const season =
    options.weatherCondition && typeof options.tempMaxC === 'number'
      ? weatherToSeason(options.weatherCondition, options.tempMaxC)
      : 'spring';

  // Find garments worn in the past 3 days
  const recentlyWorn = new Set<string>();
  for (const day of plannedDays) {
    if (day.status !== 'worn') continue;
    if (day.date < options.todayStr && daysBetween(day.date, options.todayStr) <= 3) {
      for (const gid of day.garmentIds) {
        recentlyWorn.add(gid);
      }
    }
  }

  let pool = active;
  if (options.weatherCondition === 'rainy' || options.weatherCondition === 'cold') {
    const closed = pool.filter((g) => !isOpenShoe(g));
    if (closed.length >= 2) pool = closed;
  }

  const requireOuterwear =
    options.weatherCondition === 'rainy' && pool.some((g) => g.category === 'outerwear');
  const formality = options.formality && options.formality !== 'any' ? options.formality : undefined;
  let candidates = generateSeasonalSuggestions(pool, {
    season,
    colorProfile,
    stylePreferences,
    limit: 20,
    requireOuterwear,
    ...(formality ? { occasion: formality } : {}),
  });

  if (candidates.length === 0 && formality) {
    // Graceful fallback if closet has no strict match for that formality
    candidates = generateSeasonalSuggestions(pool, {
      season,
      colorProfile,
      stylePreferences,
      limit: 24,
      requireOuterwear,
    });
  }

  // Prioritize/require outerwear on rainy days when the closet has a coat or jacket
  if (requireOuterwear) {
    const withOuterwear = candidates.filter((c) =>
      c.garments.some((g) => g.category === 'outerwear'),
    );
    if (withOuterwear.length > 0) {
      candidates = withOuterwear;
    }
  }

  // Re-rank gently to favor outfits without garments worn in the last 3 days
  const ranked = candidates
    .map((c) => {
      const repeatCount = c.garments.filter((g) => recentlyWorn.has(g.id)).length;
      const adjustedScore = c.score.total - repeatCount * 10;
      return { outfit: c, adjustedScore };
    })
    .sort((a, b) => b.adjustedScore - a.adjustedScore);

  return ranked.slice(0, options.limit ?? 8).map((r) => r.outfit);
}
