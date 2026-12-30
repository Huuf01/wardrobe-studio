import type { FabricTexture } from '../../types/wardrobe';
import type { WardrobeGapRecommendation } from './gapEngine';

const TEXTURE_QUERY_LABEL: Record<FabricTexture, string> = {
  cotton_jersey: 'cotton',
  denim: 'denim',
  chunky_knit: 'chunky knit',
  fine_knit: 'fine knit',
  linen: 'linen',
  silk_satin: 'silk',
  structured_wool: 'wool',
  leather_suede: 'leather',
  fleece_sweat: 'fleece',
  synthetic_tech: 'technical',
  smooth_leather: 'smooth leather',
  suede_nubuck: 'suede',
  patent_leather: 'patent leather',
  canvas_textile: 'canvas',
  satin_velvet: 'satin',
  mesh_knit: 'mesh',
  rubber_synthetic: 'rubber',
  cork_raffia: 'cork',
  other: '',
};

/**
 * Builds a clean visual search query for a wardrobe gap recommendation
 * (zero tokens, zero paid API calls).
 */
export function buildGapSearchQuery(gap: WardrobeGapRecommendation): string {
  const parts: string[] = [
    gap.suggestedColor.name,
    gap.recommendedFit,
  ];
  if (gap.recommendedCut && gap.recommendedCut !== 'na' && gap.recommendedCut !== 'standard') {
    parts.push(gap.recommendedCut.replace(/_/g, ' '));
  }
  const tex = TEXTURE_QUERY_LABEL[gap.recommendedTexture];
  if (tex && !gap.subcategory.toLowerCase().includes(tex)) {
    parts.push(tex);
  }
  parts.push(gap.subcategory);
  parts.push('flat lay');

  return parts
    .join(' ')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildGapSearchUrls(gap: WardrobeGapRecommendation): {
  googleImages: string;
  pinterest: string;
} {
  const q = encodeURIComponent(buildGapSearchQuery(gap));
  return {
    googleImages: `https://www.google.com/search?tbm=isch&q=${q}`,
    pinterest: `https://www.pinterest.com/search/pins/?q=${q}`,
  };
}
