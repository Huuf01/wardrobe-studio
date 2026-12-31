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
  | 'flared'
  | 'a_line'
  | 'pencil_straight'
  | 'pleated'
  | 'wrap'
  | 'short'
  | 'mid_thigh'
  | 'knee_length'
  | 'mini'
  | 'midi'
  | 'maxi'
  | 'small'
  | 'medium'
  | 'large'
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
  | 'smooth_leather'
  | 'suede_nubuck'
  | 'patent_leather'
  | 'canvas_textile'
  | 'satin_velvet'
  | 'mesh_knit'
  | 'rubber_synthetic'
  | 'cork_raffia'
  | 'other';

export type GarmentPattern =
  | 'solid'
  | 'striped'
  | 'plaid_check'
  | 'animal_print'
  | 'floral'
  | 'polka_dot'
  | 'geometric'
  | 'houndstooth_herringbone'
  | 'graphic'
  | 'textured_ribbed';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type Formality =
  | 'sport'
  | 'loungewear'
  | 'casual'
  | 'smart_casual'
  | 'business'
  | 'formal';

export type ColorUndertone = 'warm' | 'cool' | 'neutral';

export type BottomRise = 'low' | 'mid' | 'high';

export type SleeveLength = 'sleeveless' | 'short' | 'long' | 'na';

export type ThermalWeight = 1 | 2 | 3 | 4 | 5;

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
  sleeveLength?: SleeveLength;
  thermalWeight?: ThermalWeight;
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
    subcategories: [
      'T-Shirt',
      'Long-Sleeve Tee',
      'Tank Top',
      'Polo',
      'Crop Top',
      'Bodysuit',
      'Camisole',
      'Corset / Bustier',
    ],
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
      'Overshirt',
      'Crewneck Sweater',
      'Jumper',
      'Cardigan',
      'Turtleneck',
      'V-Neck Knit',
      'Sweater Vest',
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
    subcategories: [
      'Jeans',
      'Chinos',
      'Tailored Trousers',
      'Cargo Pants',
      'Linen Pants',
      'Corduroys',
      'Sweatpants',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'shorts_skirts',
    label: 'Shorts & Skirts',
    shortLabel: 'Shorts & Skirts',
    cutKind: 'bottom',
    subcategories: [
      'Mini Skirt',
      'Midi Skirt',
      'Maxi Skirt',
      'Skort',
      'Denim Shorts',
      'Bermuda Shorts',
      'Chino Shorts',
      'Tailored Shorts',
      'Sweat Shorts',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'dresses',
    label: 'Dresses & Jumpsuits',
    shortLabel: 'Dresses',
    cutKind: 'top',
    subcategories: [
      'Casual Dress',
      'Shirt Dress',
      'Wrap Dress',
      'Slip Dress',
      'Evening Dress',
      'Jumpsuit',
    ],
    studioPresentation: 'flatlay',
  },
  {
    id: 'shoes',
    label: 'Shoes & Footwear',
    shortLabel: 'Shoes',
    cutKind: 'none',
    subcategories: [
      'Sneakers',
      'Loafers & Moccasins',
      'Flats & Ballerinas',
      'Heels & Pumps',
      'Dress Shoes',
      'Boots',
      'Ankle Boots',
      'Sandals',
    ],
    studioPresentation: 'profile',
  },
  {
    id: 'bags',
    label: 'Bags',
    shortLabel: 'Bags',
    cutKind: 'none',
    subcategories: [
      'Tote',
      'Crossbody',
      'Shoulder Bag',
      'Mini Bag',
      'Backpack',
      'Clutch',
      'Weekender',
    ],
    studioPresentation: 'profile',
  },
  {
    id: 'accessories',
    label: 'Accessories',
    shortLabel: 'Accessories',
    cutKind: 'none',
    subcategories: [
      'Belt',
      'Scarf',
      'Hat / Cap',
      'Sunglasses',
      'Watch',
      'Jewelry',
      'Tie',
      'Socks',
      'Hair Accessory',
    ],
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
  { id: 'standard', label: 'Standard' },
  { id: 'long', label: 'Longline' },
];

export const BOTTOM_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'slim', label: 'Slim' },
  { id: 'straight', label: 'Straight' },
  { id: 'tapered', label: 'Tapered' },
  { id: 'wide_leg', label: 'Wide-Leg' },
  { id: 'flared', label: 'Flared' },
];

export const SKIRT_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'a_line', label: 'A-Line' },
  { id: 'pencil_straight', label: 'Pencil / Straight' },
  { id: 'pleated', label: 'Pleated' },
  { id: 'wrap', label: 'Wrap' },
];

export const SHORTS_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'short', label: 'Short' },
  { id: 'mid_thigh', label: 'Mid-Thigh' },
  { id: 'knee_length', label: 'Knee-Length' },
];

export const DRESS_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'mini', label: 'Mini' },
  { id: 'midi', label: 'Midi' },
  { id: 'maxi', label: 'Maxi' },
];

export const SIZE_SCALE_CUT_OPTIONS: { id: CutLength; label: string }[] = [
  { id: 'small', label: 'Small' },
  { id: 'medium', label: 'Medium' },
  { id: 'large', label: 'Large' },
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

export const SHOE_TEXTURE_OPTIONS: { id: FabricTexture; label: string }[] = [
  { id: 'smooth_leather', label: 'Smooth Leather' },
  { id: 'suede_nubuck', label: 'Suede / Nubuck' },
  { id: 'patent_leather', label: 'Patent Leather' },
  { id: 'canvas_textile', label: 'Canvas / Textile' },
  { id: 'satin_velvet', label: 'Satin / Velvet' },
  { id: 'mesh_knit', label: 'Mesh / Knit' },
  { id: 'rubber_synthetic', label: 'Rubber / Synthetic' },
  { id: 'cork_raffia', label: 'Cork / Raffia' },
];

export const ALL_TEXTURE_OPTIONS: { id: FabricTexture; label: string }[] = [
  ...TEXTURE_OPTIONS,
  ...SHOE_TEXTURE_OPTIONS,
];

export function getTextureOptionsForCategory(
  category: ClothingCategory,
): { id: FabricTexture; label: string }[] {
  return category === 'shoes' ? SHOE_TEXTURE_OPTIONS : TEXTURE_OPTIONS;
}

export const PATTERN_OPTIONS: { id: GarmentPattern; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'striped', label: 'Striped' },
  { id: 'plaid_check', label: 'Tartan / Plaid' },
  { id: 'animal_print', label: 'Animal Print' },
  { id: 'floral', label: 'Floral' },
  { id: 'polka_dot', label: 'Polka Dot' },
  { id: 'geometric', label: 'Geometric' },
  { id: 'houndstooth_herringbone', label: 'Houndstooth / Herringbone' },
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
  { id: 'sport', label: 'Sport' },
  { id: 'loungewear', label: 'Loungewear' },
  { id: 'casual', label: 'Casual' },
  { id: 'smart_casual', label: 'Smart Casual' },
  { id: 'business', label: 'Business' },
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

export function showFitForCategory(category: ClothingCategory): boolean {
  return category !== 'shoes' && category !== 'bags' && category !== 'accessories';
}

export function getCutOptionsForGarment(
  category: ClothingCategory,
  subcategory?: string,
): { id: CutLength; label: string }[] {
  if (
    category === 'tshirts_tops' ||
    category === 'shirts' ||
    category === 'mid_layers' ||
    category === 'outerwear'
  ) {
    return TOP_CUT_OPTIONS;
  }
  if (category === 'pants') return BOTTOM_CUT_OPTIONS;
  if (category === 'shorts_skirts') {
    if (/skirt|skort/i.test(subcategory ?? '')) {
      return SKIRT_CUT_OPTIONS;
    }
    return SHORTS_CUT_OPTIONS;
  }
  if (category === 'dresses') return DRESS_CUT_OPTIONS;
  if (category === 'bags') return SIZE_SCALE_CUT_OPTIONS;
  if (category === 'accessories' && /scarf/i.test(subcategory ?? '')) {
    return SIZE_SCALE_CUT_OPTIONS;
  }
  return [];
}

export function getCutOptionsForCategory(category: ClothingCategory) {
  return getCutOptionsForGarment(category);
}

/** Migrates legacy v1 category IDs ('tops', 'sweaters') to the 3-layer taxonomy. */
export function migrateLegacyCategory(
  rawCategory: string,
  subcategory?: string,
): ClothingCategory {
  const c = rawCategory.trim().toLowerCase();
  const sub = (subcategory ?? '').toLowerCase();
  if (/\b(overshirt|shacket)\b/.test(sub) && (c === 'shirts' || c === 'tops')) {
    return 'mid_layers';
  }
  if (c === 'tops') {
    if (/\b(overshirt|shacket|blazer|vest|gilet|waistcoat|sweater|jumper|cardigan)\b/.test(sub)) {
      return 'mid_layers';
    }
    if (/\b(shirt|blouse|oxford|flannel|button)\b/.test(sub) && !/\bt[- ]?shirt\b/.test(sub)) {
      return 'shirts';
    }
    if (/\b(jacket|coat|trench|overcoat|puffer|parka|bomber)\b/.test(sub)) {
      return 'outerwear';
    }
    return 'tshirts_tops';
  }
  if (c === 'sweaters') return 'mid_layers';
  if (c in CATEGORY_MAP) return c as ClothingCategory;
  return 'tshirts_tops';
}
