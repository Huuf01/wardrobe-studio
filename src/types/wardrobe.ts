export type ClothingCategory =
  | 'tshirts_tops'
  | 'shirts'
  | 'mid_layers'
  | 'outerwear'
  | 'pants'
  | 'shorts_skirts'
  | 'dresses'
  | 'shoes'
  | 'bags'
  | 'accessories';

export type VolumeFit =
  | 'fitted'
  | 'tailored'
  | 'regular'
  | 'relaxed'
  | 'oversized';

export type CutLength =
  | 'cropped'
  | 'standard'
  | 'long'
  | 'slim'
  | 'straight'
  | 'tapered'
  | 'wide_leg'
  | 'na';

export type FabricTexture =
  | 'cotton_jersey'
  | 'denim'
  | 'chunky_knit'
  | 'fine_knit'
  | 'linen'
  | 'silk_satin'
  | 'structured_wool'
  | 'leather_suede'
  | 'fleece_sweat'
  | 'synthetic_tech'
  | 'other';

export type GarmentPattern =
  | 'solid'
  | 'striped'
  | 'plaid_check'
  | 'floral'
  | 'graphic'
  | 'textured_ribbed';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type Formality = 'loungewear' | 'casual' | 'smart_casual' | 'formal';

export type ColorUndertone = 'warm' | 'cool' | 'neutral';

export type BottomRise = 'low' | 'mid' | 'high';

export type ImageDisplayMode = 'ai_flatlay' | 'offline_cutout' | 'original';

export interface GarmentColor {
  hex: string;
  name: string;
  undertone: ColorUndertone;
}

export interface GarmentItem {
  id: string;
  name: string;
  category: ClothingCategory;
  subcategory: string;
  volumeFit: VolumeFit;
  cutLength: CutLength;
  rise?: BottomRise;
  texture: FabricTexture;
  pattern: GarmentPattern;
  seasons: Season[];
  formality: Formality;
  colors: GarmentColor[];
  isActive: boolean;
  imageMode: ImageDisplayMode;
  originalBlob: Blob;
  cutoutBlob?: Blob;
  aiFlatlayBlob?: Blob;
  thumbnailBlob: Blob;
  createdAt: number;
  updatedAt: number;
}

export interface PaletteSwatch {
  hex: string;
  name: string;
}

export interface ColorProfile {
  id: 'primary';
  seasonType: string;
  undertone: ColorUndertone;
  contrast: 'low' | 'medium' | 'high';
  chroma: 'muted' | 'medium' | 'bright';
  bestColors: PaletteSwatch[];
  neutrals: PaletteSwatch[];
  avoidColors: PaletteSwatch[];
  summary: string;
  confirmedByUser: boolean;
  updatedAt: number;
}

/** Reserved schema for Phase 2 Outfit Builder & Suggestions */
export interface Outfit {
  id: string;
  name: string;
  garmentIds: string[];
  seasons: Season[];
  occasion: Formality;
  stylingNotes: string;
  createdAt: number;
  updatedAt: number;
}

/** Phase 3 Calendar Planner & Wear Tracking */
export interface PlannedDay {
  date: string; // YYYY-MM-DD (primary key)
  outfitId?: string;
  outfitName: string;
  garmentIds: string[];
  status: 'planned' | 'worn';
  updatedAt: number;
}

export type AIProviderId = 'gemini' | 'openai' | 'claude' | 'mistral' | 'none';
export type ImageEditProviderId = 'gemini' | 'openai' | 'none';
export type CloudProviderId = 'google_drive' | 'onedrive' | 'dropbox' | 'none';

export interface SyncTombstone {
  id: string; // garment.id, outfit.id, or plannedDay.date
  kind: 'garment' | 'outfit' | 'plannedDay';
  deletedAt: number;
}

export type StylePreference =
  | 'classic_balanced'
  | 'smart_casual'
  | 'minimalist'
  | 'streetwear_relaxed'
  | 'hugo_style'
  | 'personal_style';

export interface AISettings {
  primaryProvider: AIProviderId;
  secondaryImageProvider: ImageEditProviderId;
  apiKeys: {
    gemini: string;
    openai: string;
    claude: string;
    mistral: string;
  };
  models: {
    gemini: string;
    geminiImage: string;
    openai: string;
    openaiImage: string;
    claude: string;
    mistral: string;
  };
  aiPaused: boolean;
  autoFlatLayOnUpload: boolean;
  stylePreferences: StylePreference[];
  onboardingCompleted: boolean;
}

export interface CategoryMeta {
  id: ClothingCategory;
  label: string;
  shortLabel: string;
  layer?: 1 | 2 | 3;
  cutKind: 'top' | 'bottom' | 'none';
  subcategories: string[];
  studioPresentation: 'flatlay' | 'profile';
}

export const CATEGORY_LIST: CategoryMeta[] = [
  {
    id: 'tshirts_tops',
    label: 'T-Shirts & Tops',
    shortLabel: 'T-Shirts & Tops',
    layer: 1,
    cutKind: 'top',
    subcategories: ['T-Shirt', 'Long-Sleeve Tee', 'Tank Top', 'Polo', 'Camisole', 'Crop Top', 'Bodysuit'],
    studioPresentation: 'flatlay',
  },
  {
    id: 'shirts',
    label: 'Shirts & Blouses',
    shortLabel: 'Shirts',
    layer: 1,
    cutKind: 'top',
    subcategories: [
      'Button-Down Shirt',
      'Oxford Shirt',
      'Dress Shirt',
      'Blouse',
      'Linen Shirt',
      'Denim Shirt',
      'Flannel Shirt',
      'Overshirt',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'mid_layers',
    label: 'Sweaters, Blazers & Vests',
    shortLabel: 'Mid Layers',
    layer: 2,
    cutKind: 'top',
    subcategories: [
      'Crewneck Sweater',
      'Jumper',
      'Cardigan',
      'Turtleneck',
      'V-Neck Knit',
      'Blazer',
      'Suit Jacket',
      'Vest / Gilet',
      'Waistcoat',
      'Hoodie',
      'Sweatshirt',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'outerwear',
    label: 'Jackets & Coats',
    shortLabel: 'Outerwear',
    layer: 3,
    cutKind: 'top',
    subcategories: [
      'Leather Jacket',
      'Wool Coat',
      'Overcoat',
      'Trench Coat',
      'Denim Jacket',
      'Puffer Jacket',
      'Parka',
      'Bomber Jacket',
      'Raincoat',
      'Windbreaker',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'pants',
    label: 'Pants & Trousers',
    shortLabel: 'Pants',
    cutKind: 'bottom',
    subcategories: ['Jeans', 'Chinos', 'Dress Trousers', 'Cargo Pants', 'Sweatpants', 'Linen Pants', 'Corduroys'],
    studioPresentation: 'flatlay',
  },
  {
    id: 'shorts_skirts',
    label: 'Shorts & Skirts',
    shortLabel: 'Shorts & Skirts',
    cutKind: 'bottom',
    subcategories: ['Denim Shorts', 'Chino Shorts', 'Tailored Shorts', 'Mini Skirt', 'Midi Skirt', 'Maxi Skirt'],
    studioPresentation: 'flatlay',
  },
  {
    id: 'dresses',
    label: 'Dresses & Jumpsuits',
    shortLabel: 'Dresses',
    cutKind: 'top',
    subcategories: ['Casual Dress', 'Midi Dress', 'Maxi Dress', 'Shirt Dress', 'Evening Dress', 'Jumpsuit'],
    studioPresentation: 'flatlay',
  },
  {
    id: 'shoes',
    label: 'Shoes & Footwear',
    shortLabel: 'Shoes',
    cutKind: 'none',
    subcategories: ['Sneakers', 'Loafers', 'Chelsea Boots', 'Ankle Boots', 'Dress Shoes', 'Sandals', 'Heels', 'Flats'],
    studioPresentation: 'profile',
  },
  {
    id: 'bags',
    label: 'Bags',
    shortLabel: 'Bags',
    cutKind: 'none',
    subcategories: ['Tote', 'Crossbody', 'Shoulder Bag', 'Backpack', 'Clutch', 'Weekender'],
    studioPresentation: 'profile',
  },
  {
    id: 'accessories',
    label: 'Accessories',
    shortLabel: 'Accessories',
    cutKind: 'none',
    subcategories: ['Belt', 'Scarf', 'Hat', 'Sunglasses', 'Watch', 'Jewelry', 'Socks', 'Tie'],
    studioPresentation: 'flatlay',
  },
];

export const CATEGORY_MAP: Record<ClothingCategory, CategoryMeta> = CATEGORY_LIST.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<ClothingCategory, CategoryMeta>,
);

export const VOLUME_FIT_OPTIONS: { id: VolumeFit; label: string }[] = [
  { id: 'fitted', label: 'Fitted' },
  { id: 'tailored', label: 'Tailored' },
  { id: 'regular', label: 'Regular' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'oversized', label: 'Oversized / Baggy' },
];

export const TOP_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'cropped', label: 'Cropped' },
  { id: 'standard', label: 'Standard Length' },
  { id: 'long', label: 'Longline' },
];

export const BOTTOM_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'slim', label: 'Slim' },
  { id: 'straight', label: 'Straight' },
  { id: 'tapered', label: 'Tapered' },
  { id: 'wide_leg', label: 'Wide-Leg' },
];

export const TEXTURE_OPTIONS: { id: FabricTexture; label: string }[] = [
  { id: 'cotton_jersey', label: 'Cotton / Jersey' },
  { id: 'denim', label: 'Denim' },
  { id: 'chunky_knit', label: 'Chunky Knit' },
  { id: 'fine_knit', label: 'Fine Knit' },
  { id: 'linen', label: 'Linen' },
  { id: 'silk_satin', label: 'Silk / Satin' },
  { id: 'structured_wool', label: 'Structured Wool' },
  { id: 'leather_suede', label: 'Leather / Suede' },
  { id: 'fleece_sweat', label: 'Fleece / Sweat' },
  { id: 'synthetic_tech', label: 'Technical / Synthetic' },
  { id: 'other', label: 'Other' },
];

export const PATTERN_OPTIONS: { id: GarmentPattern; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'striped', label: 'Striped' },
  { id: 'plaid_check', label: 'Plaid / Check' },
  { id: 'floral', label: 'Floral' },
  { id: 'graphic', label: 'Graphic' },
  { id: 'textured_ribbed', label: 'Textured / Ribbed' },
];

export const SEASON_OPTIONS: { id: Season; label: string }[] = [
  { id: 'spring', label: 'Spring' },
  { id: 'summer', label: 'Summer' },
  { id: 'autumn', label: 'Autumn' },
  { id: 'winter', label: 'Winter' },
];

export const BOTTOM_RISE_OPTIONS: { id: BottomRise; label: string }[] = [
  { id: 'high', label: 'High-Rise' },
  { id: 'mid', label: 'Mid-Rise' },
  { id: 'low', label: 'Low-Rise' },
];

export const FORMALITY_OPTIONS: { id: Formality; label: string }[] = [
  { id: 'loungewear', label: 'Loungewear' },
  { id: 'casual', label: 'Casual' },
  { id: 'smart_casual', label: 'Smart Casual' },
  { id: 'formal', label: 'Formal' },
];

export const STYLE_PREFERENCE_OPTIONS: { id: StylePreference; label: string; description: string }[] = [
  {
    id: 'classic_balanced',
    label: 'Classic Balanced',
    description: 'Balances fitted & relaxed silhouettes with timeless proportions.',
  },
  {
    id: 'smart_casual',
    label: 'Smart Casual',
    description: 'Polished everyday pairings blending structured and soft pieces.',
  },
  {
    id: 'minimalist',
    label: 'Minimalist',
    description: 'Clean tonal outfits built on core neutrals and refined textures.',
  },
  {
    id: 'streetwear_relaxed',
    label: 'Relaxed / Streetwear',
    description: 'Allows intentionally looser silhouettes anchored by structured layers.',
  },
  {
    id: 'hugo_style',
    label: 'Hugo Style',
    description:
      'High-rise 1/3–2/3 proportions, Third Piece Rule, high-low & Wrong Shoe mix, max 3 colors (60–30–10 & Color Sandwich), leather cohesion, fabric-weight balance, and rich texture contrast.',
  },
  {
    id: 'personal_style',
    label: 'Personal Style',
    description:
      'Learns from your Likes, Saves, Wishlist, and Dislikes across Outfits & Gap Analysis ($0, local).',
  },
];

export function formatLabel(
  value: string,
  list: { id: string; label: string }[],
): string {
  return list.find((o) => o.id === value)?.label ?? value.replace(/_/g, ' ');
}

export function getCutOptionsForCategory(category: ClothingCategory) {
  const kind = CATEGORY_MAP[category]?.cutKind ?? 'none';
  if (kind === 'top') return TOP_CUT_OPTIONS;
  if (kind === 'bottom') return BOTTOM_CUT_OPTIONS;
  return [];
}

/** Migrates legacy v1 category IDs ('tops', 'sweaters') to the 3-layer taxonomy. */
export function migrateLegacyCategory(
  rawCategory: string,
  subcategory?: string,
): ClothingCategory {
  const c = rawCategory.trim().toLowerCase();
  const sub = (subcategory ?? '').toLowerCase();
  if (c === 'tops') {
    if (/\b(shirt|blouse|oxford|flannel|overshirt|button)\b/.test(sub) && !/\bt[- ]?shirt\b/.test(sub)) {
      return 'shirts';
    }
    if (/\b(jacket|coat|trench|overcoat|puffer|parka|bomber)\b/.test(sub)) {
      return 'outerwear';
    }
    if (/\b(blazer|vest|gilet|waistcoat|sweater|jumper|cardigan)\b/.test(sub)) {
      return 'mid_layers';
    }
    return 'tshirts_tops';
  }
  if (c === 'sweaters') return 'mid_layers';
  if (c in CATEGORY_MAP) return c as ClothingCategory;
  return 'tshirts_tops';
}
