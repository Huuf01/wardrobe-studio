import type { WardrobeGapRecommendation } from './gapEngine';
import {
  createEmptyPersonalStyle,
  type PersonalStyleProfile,
} from './personalStyleEngine';

const DISMISSED_KEY = 'wardrobe_studio_dismissed_outfits_v1';
const WISHLIST_KEY = 'wardrobe_studio_gap_wishlist_v1';
const HIDDEN_GAPS_KEY = 'wardrobe_studio_hidden_gaps_v1';
const PERSONAL_STYLE_KEY = 'wardrobe_studio_personal_style_v1';

export function loadDismissedOutfits(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function addDismissedOutfit(signature: string): Set<string> {
  const next = loadDismissedOutfits();
  next.add(signature);
  localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(next)));
  return next;
}

export function resetDismissedOutfits(): Set<string> {
  localStorage.removeItem(DISMISSED_KEY);
  return new Set();
}

export function loadWishlistGaps(): WardrobeGapRecommendation[] {
  try {
    const raw = localStorage.getItem(WISHLIST_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as WardrobeGapRecommendation[];
  } catch {
    return [];
  }
}

export function toggleWishlistGap(gap: WardrobeGapRecommendation): WardrobeGapRecommendation[] {
  const current = loadWishlistGaps();
  const exists = current.some((g) => g.id === gap.id);
  const next = exists ? current.filter((g) => g.id !== gap.id) : [...current, gap];
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
  return next;
}

export function removeWishlistGap(id: string): WardrobeGapRecommendation[] {
  const next = loadWishlistGaps().filter((g) => g.id !== id);
  localStorage.setItem(WISHLIST_KEY, JSON.stringify(next));
  return next;
}

export function loadHiddenGaps(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_GAPS_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function hideGap(id: string): Set<string> {
  const next = loadHiddenGaps();
  next.add(id);
  localStorage.setItem(HIDDEN_GAPS_KEY, JSON.stringify(Array.from(next)));
  return next;
}

export function resetHiddenGaps(): Set<string> {
  localStorage.removeItem(HIDDEN_GAPS_KEY);
  return new Set();
}

export function loadPersonalStyleProfile(): PersonalStyleProfile {
  try {
    const raw = localStorage.getItem(PERSONAL_STYLE_KEY);
    if (!raw) return createEmptyPersonalStyle();
    const parsed = JSON.parse(raw) as Partial<PersonalStyleProfile>;
    if (parsed.version !== 1 || !parsed.weights) return createEmptyPersonalStyle();
    return {
      ...createEmptyPersonalStyle(),
      ...parsed,
      weights: parsed.weights ?? {},
      likedOutfitSignatures: Array.isArray(parsed.likedOutfitSignatures)
        ? parsed.likedOutfitSignatures
        : [],
      likedGapIds: Array.isArray(parsed.likedGapIds) ? parsed.likedGapIds : [],
    };
  } catch {
    return createEmptyPersonalStyle();
  }
}

export function savePersonalStyleProfile(profile: PersonalStyleProfile): void {
  localStorage.setItem(PERSONAL_STYLE_KEY, JSON.stringify(profile));
}

export function resetPersonalStyleProfile(): PersonalStyleProfile {
  localStorage.removeItem(PERSONAL_STYLE_KEY);
  return createEmptyPersonalStyle();
}
