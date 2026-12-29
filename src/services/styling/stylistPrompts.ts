import type {
  ColorProfile,
  GarmentItem,
  StylePreference,
} from '../../types/wardrobe';
import type { WardrobeGapRecommendation } from './gapEngine';
import {
  summarizePersonalStyle,
  type PersonalStyleProfile,
} from './personalStyleEngine';
import type { OutfitScoreBreakdown } from './rulesEngine';

function formatStyleGuidelines(
  stylePreferences: StylePreference[],
  personalStyle?: PersonalStyleProfile | null,
): string {
  const parts: string[] = [`Style Preferences: ${stylePreferences.join(', ')}.`];
  if (stylePreferences.includes('personal_style') && personalStyle) {
    const summary = summarizePersonalStyle(personalStyle);
    if (summary.promptLine) {
      parts.push(`Learned Personal Style: ${summary.promptLine}.`);
    }
  }
  if (!stylePreferences.includes('hugo_style')) return parts.join('\n');
  return `${parts.join('\n')}
Hugo Style Rules (MUST follow):
- Pants are preferably high-rise to protect the 1/3–2/3 Rule of Thirds (pair with cropped/standard tops or a clean tuck; avoid untucked longline tops hiding the waistband).
- Third Piece Rule: go beyond a bare top + bottom + shoes by adding a deliberate L2 layer, L3 coat/jacket, bag, or accessory (especially outside summer).
- High-low & Two-Way "Wrong Shoe Theory": reward jeans paired with dress shoes/loafers AND tailored trousers paired with clean minimalist sneakers.
- Strict color cap: max 3 main colors per outfit, balanced via the 60–30–10 ratio (anchored by core neutrals + at most 1 accent color).
- Sandwich Method: repeat an upper-layer color in the shoes or bag across a contrasting bottom when possible.
- Leather cohesion: keep leather/suede tones aligned across shoes, bag, and jacket (avoid clashing warm cognac leather with stark black leather).
- Rich texture mixing & fabric-weight balance: mix fabrics heavily (essential in monochrome looks), while avoiding heavy winter wool/leather directly over wispy summer linen/silk without a bridging layer.`;
}

function summarizeGarment(g: GarmentItem): string {
  const color = g.colors[0] ? `${g.colors[0].name} (${g.colors[0].hex})` : 'unknown color';
  return `${g.name} [${g.category} / ${g.subcategory}, fit=${g.volumeFit}, cut=${g.cutLength}, texture=${g.texture}, pattern=${g.pattern}, color=${color}, formality=${g.formality}]`;
}

export interface OutfitCritiqueResponse {
  headline: string;
  strengths: string[];
  adjustments: string[];
  howToWear: string[];
}

export function buildCritiqueOutfitPrompt(
  garments: GarmentItem[],
  score: OutfitScoreBreakdown,
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  personalStyle?: PersonalStyleProfile | null,
): string {
  const paletteLine = colorProfile
    ? `User Color Palette: ${colorProfile.seasonType} (${colorProfile.undertone} undertone).`
    : 'User Color Palette: not saved yet.';

  return `You are an advanced personal stylist reviewing a user's manually built outfit.
${paletteLine}
${formatStyleGuidelines(stylePreferences, personalStyle)}
Rule-engine scores: total=${score.total}/100, proportions=${score.proportions}, texture=${score.texture}, palette=${score.palette}, cohesion=${score.cohesion}.
Garments:
${garments.map((g) => `- ${summarizeGarment(g)}`).join('\n')}

Give honest, constructive, fashion-forward feedback covering silhouette/proportion balance (especially avoiding unintentional baggy-on-baggy unless relaxed style is intended), texture contrast, color harmony, and practical wearing tips.

Return ONLY strict JSON:
{
  "headline": "Short 5-8 word verdict",
  "strengths": ["1-2 concise strengths"],
  "adjustments": ["1-2 constructive improvements (or empty array if already strong)"],
  "howToWear": ["2 practical wearing cues like tucking, open layering, cuffing, waist definition"]
}`;
}

export interface ShoppingBriefResponse {
  summary: string;
  topPriority: string;
  stylingTip: string;
}

export function buildShoppingBriefPrompt(
  gaps: WardrobeGapRecommendation[],
  colorProfile: ColorProfile | null,
  stylePreferences: StylePreference[],
  personalStyle?: PersonalStyleProfile | null,
): string {
  const paletteLine = colorProfile
    ? `User Color Palette: ${colorProfile.seasonType} (${colorProfile.undertone} undertone, ${colorProfile.contrast} contrast).`
    : 'User Color Palette: not saved yet.';

  return `You are a thoughtful capsule-wardrobe strategist writing a concise shopping brief based on a user's wardrobe gap analysis.
${paletteLine}
${formatStyleGuidelines(stylePreferences, personalStyle)}
Top Missing Pieces:
${gaps
  .map(
    (g) =>
      `#${g.rank} ${g.headline} (color=${g.suggestedColor.name} ${g.suggestedColor.hex}, fit=${g.recommendedFit}, cut=${g.recommendedCut}, texture=${g.recommendedTexture}, unlocks=+${g.newOutfitsUnlocked} outfits) — ${g.rationale}`,
  )
  .join('\n')}

Return ONLY strict JSON:
{
  "summary": "2 concise sentences summarizing the wardrobe's main structural or color opportunity.",
  "topPriority": "1 clear sentence naming the single highest-impact first purchase and why.",
  "stylingTip": "1 practical tip on fabric/fit to look for when shopping secondhand or in-store."
}`;
}
