import {
  CATEGORY_MAP,
  type ClothingCategory,
  type CutLength,
  type FabricTexture,
  type Formality,
  type GarmentColor,
  type GarmentPattern,
  type Season,
  type SleeveLength,
  type ThermalWeight,
  type VolumeFit,
} from '../../types/wardrobe';

export interface GarmentAIAnalysis {
  name: string;
  category: ClothingCategory;
  subcategory: string;
  volumeFit: VolumeFit;
  cutLength: CutLength;
  sleeveLength?: SleeveLength;
  thermalWeight?: ThermalWeight;
  texture: FabricTexture;
  pattern: GarmentPattern;
  seasons: Season[];
  formality: Formality;
  colors: GarmentColor[];
}

export interface ColorPaletteAIAnalysis {
  seasonType: string;
  undertone: 'warm' | 'cool' | 'neutral';
  contrast: 'low' | 'medium' | 'high';
  chroma: 'muted' | 'medium' | 'bright';
  bestColors: { hex: string; name: string }[];
  neutrals: { hex: string; name: string }[];
  avoidColors: { hex: string; name: string }[];
  summary: string;
}

export const GARMENT_ANALYSIS_PROMPT = `Analyze this garment photograph for a personal wardrobe catalog.
Do NOT guess clothing sizes and do NOT include condition or damage metadata fields.

Use this EXACT 3-layer taxonomy for upper-body clothing:
- "tshirts_tops" = Layer 1 casual/knit base tops (T-shirts, long-sleeve tees, tank tops, polos, crop tops, bodysuits, camisoles, corsets/bustiers).
- "shirts" = Layer 1 woven collared/buttoned shirts and blouses worn next to the skin (button-down shirt, Oxford shirt, dress shirt, blouse, linen shirt, denim shirt, flannel shirt). Do NOT put overshirts or shackets here.
- "mid_layers" = Layer 2 indoor/transitional layering pieces worn OVER a base shirt or tee (overshirts, shackets, crewneck sweaters, jumpers, cardigans, turtlenecks, V-neck knits, sweater vests, blazers, suit jackets, vests/gilets, waistcoats, hoodies, sweatshirts).
- "outerwear" = Layer 3 outdoor jackets & coats (leather jackets, denim jackets, wool coats, overcoats, trench coats, puffer jackets, parkas, bomber jackets, raincoats, windbreakers).
NEVER classify a jacket, coat, blazer, overshirt, or shacket as "tshirts_tops" or "shirts".

Inspect the ACTUAL material carefully:
- Apparel: "cotton_jersey", "denim", "chunky_knit", "fine_knit", "linen", "silk_satin", "structured_wool", "leather_suede", "fleece_sweat", "synthetic_tech", "other".
- Smooth or grained hide with subtle sheen, structured seams, lapels, or heavy buttons/zippers = "leather_suede" (NEVER "cotton_jersey").
- Heavy indigo/twill weave with topstitching or rivets = "denim".
- Visible yarn loops/ribbing = "chunky_knit" or "fine_knit".
- Heavy felted wool/tweed = "structured_wool".
- Woven airy slub = "linen".
- Soft jersey/poplin/oxford cotton = "cotton_jersey".
- Shoes ("category": "shoes"): use one of "smooth_leather", "suede_nubuck", "patent_leather", "canvas_textile", "satin_velvet", "mesh_knit", "rubber_synthetic", "cork_raffia".

Return ONLY a strict JSON object with these exact keys:
{
  "name": "Short descriptive title (e.g. Black Leather Jacket, White Oxford Shirt, Grey Wool Overshirt)",
  "category": one of ["tshirts_tops","shirts","mid_layers","outerwear","pants","shorts_skirts","dresses","shoes","bags","accessories"],
  "subcategory": "Specific type matching the category (e.g. Overshirt, Leather Jacket, Oxford Shirt, Crewneck Sweater, Blazer, Tailored Trousers, Mini Skirt, Loafers & Moccasins)",
  "volumeFit": one of ["fitted","tailored","regular","relaxed","oversized"],
  "cutLength": one of ["cropped","standard","long","slim","straight","tapered","wide_leg","flared","a_line","pencil_straight","pleated","wrap","short","mid_thigh","knee_length","mini","midi","maxi","small","medium","large","na"],
  "sleeveLength": one of ["sleeveless","short","long","na"],
  "thermalWeight": integer 1 (ultralight linen/silk/tank) to 5 (heavy wool coat/puffer),
  "texture": one of ["cotton_jersey","denim","chunky_knit","fine_knit","linen","silk_satin","structured_wool","leather_suede","fleece_sweat","synthetic_tech","smooth_leather","suede_nubuck","patent_leather","canvas_textile","satin_velvet","mesh_knit","rubber_synthetic","cork_raffia","other"],
  "pattern": one of ["solid","striped","plaid_check","animal_print","floral","polka_dot","geometric","houndstooth_herringbone","graphic","textured_ribbed"],
  "seasons": array containing 1 to 4 of ["spring","summer","autumn","winter"],
  "formality": one of ["sport","loungewear","casual","smart_casual","business","formal"],
  "colors": array of 1 to 3 objects [{"hex":"#RRGGBB","name":"Human Color Name","undertone":"warm"|"cool"|"neutral"}] matching the TRUE real-world garment colors (ignore background).
}`;

export const COLOR_PALETTE_PROMPT = `You are a certified 12-season personal color analyst. Carefully analyze ALL 3 to 5 provided photos of the person together (across different daylight angles) for skin undertone, eye/hair contrast, and chroma.
Choose the best matching season from:
Light Spring, True Spring, Bright Spring, Light Summer, True Summer, Soft Summer, Soft Autumn, True Autumn, Deep Autumn, Deep Winter, True Winter, Bright Winter.

Include a COMPREHENSIVE, shade-rich palette covering light, medium, and deep variations — including flattering denim/indigo/navy shades in the neutrals!

Return ONLY a strict JSON object with these exact keys:
{
  "seasonType": "One of the 12 season names above",
  "undertone": "warm" | "cool" | "neutral",
  "contrast": "low" | "medium" | "high",
  "chroma": "muted" | "medium" | "bright",
  "bestColors": [{"hex":"#RRGGBB","name":"Name"}] (EXACTLY 16 flattering accent/main colors spanning light, medium, and deep shades of the season's families),
  "neutrals": [{"hex":"#RRGGBB","name":"Name"}] (EXACTLY 9 core neutrals spanning lights, mediums, darks, and season-appropriate denim/navy/indigo shades),
  "avoidColors": [{"hex":"#RRGGBB","name":"Name"}] (EXACTLY 5 colors likely to clash or wash out),
  "summary": "2–3 concise sentences explaining why this season fits their undertone, contrast, and chroma across the photos."
}`;

export function buildFlatLayPrompt(category?: ClothingCategory): string {
  const presentation = category ? CATEGORY_MAP[category]?.studioPresentation : 'flatlay';
  const framing =
    presentation === 'profile'
      ? 'Present this exact item cleanly on a completely flat, uniform solid warm soft-sand background (#F2ECE3) in a crisp upright side-profile or 3/4 e-commerce product angle.'
      : 'Lay this exact garment flat, neatly steamed/ironed, centered, upright vertically (collar/waistband at the top, hem/cuffs at the bottom), top-down e-commerce flat-lay on a completely flat, uniform solid warm soft-sand background (#F2ECE3).';

  const footwearRule =
    category === 'shoes'
      ? '\n- FOOTWEAR CLEANING: Thoroughly remove surface dirt, mud, scuff marks, sole grime, and darkened footbed/insole staining so the shoes look crisp, clean, and well-maintained rather than dirty or worn down, while preserving their exact silhouette, color, stitching, and material.'
      : '';

  return `${framing}
Strict rules:
- COMPLETELY SHADOWLESS: NO drop shadow, NO cast shadow, NO contact shadow, NO floor gradient, NO vignette. Background must be pure flat #F2ECE3 edge-to-edge.
- NO human model, NO hands, NO mannequin, NO hanger, NO props, NO text overlays.
- Always orient the garment upright (never sideways or upside down).
- IRONED & CLEAN: Steam/iron out ALL wrinkles, creases, and messy folds so the item looks freshly pressed and smooth like an e-commerce catalog photo. Remove temporary dirt, stains, lint, and dust.
- KEEP PERMANENT CHARACTER: Preserve the EXACT real-world fabric hue, saturation, pattern, texture, hardware, stitching, and logos, PLUS authentic permanent features such as natural color fading/patina, rips/tears, or missing buttons.${footwearRule}`;
}
