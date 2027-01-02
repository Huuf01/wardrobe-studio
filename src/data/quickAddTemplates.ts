import type {
  ClothingCategory,
  CutLength,
  FabricTexture,
  Formality,
  GarmentColor,
  Season,
  SleeveLength,
  ThermalWeight,
  VolumeFit,
} from '../types/wardrobe';
import { inferUndertone, nearestColorName } from '../services/color/cielab';
import { recolorGarmentImageData } from '../services/image/recolorTemplate';
import {
  compressCanvasToWebP,
  makeThumbnailBlob,
  STUDIO_BG_HEX,
  STUDIO_OUTPUT_SIZE,
  THUMBNAIL_SIZE,
} from '../services/image/studioCanvas';

export interface QuickAddTemplate {
  id: string;
  label: string;
  file: string;
  category: ClothingCategory;
  subcategory: string;
  volumeFit: VolumeFit;
  cutLength: CutLength;
  sleeveLength: SleeveLength;
  thermalWeight: ThermalWeight;
  texture: FabricTexture;
  seasons: Season[];
  formality: Formality;
  defaultColorHex: string;
  clearInteriorWhitePockets?: boolean;
}

export const QUICK_ADD_SWATCHES: { hex: string; name: string }[] = [
  { hex: '#FAF8F4', name: 'Crisp White' },
  { hex: '#E8DFD1', name: 'Warm Cream' },
  { hex: '#C6B9A6', name: 'Oatmeal Beige' },
  { hex: '#9E9991', name: 'Stone Gray' },
  { hex: '#4F5258', name: 'Charcoal' },
  { hex: '#232325', name: 'Jet Black' },
  { hex: '#24314B', name: 'Classic Navy' },
  { hex: '#5E7C9E', name: 'Sky Blue' },
  { hex: '#5F6857', name: 'Sage Olive' },
  { hex: '#3D4F3E', name: 'Forest Green' },
  { hex: '#8A5A44', name: 'Camel Brown' },
  { hex: '#5A3A2E', name: 'Espresso' },
  { hex: '#8D3B3F', name: 'Burgundy' },
  { hex: '#C57F6E', name: 'Terracotta' },
  { hex: '#D8B8B3', name: 'Dusty Rose' },
  { hex: '#C9A86A', name: 'Soft Ochre' },
];

export const QUICK_ADD_TEMPLATES: QuickAddTemplate[] = [
  {
    id: 'fitted-tee',
    label: 'Fitted T-Shirt',
    file: 'fitted-base-tee.png',
    category: 'tshirts_tops',
    subcategory: 'T-Shirt',
    volumeFit: 'fitted',
    cutLength: 'standard',
    sleeveLength: 'short',
    thermalWeight: 1,
    texture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    defaultColorHex: '#FAF8F4',
  },
  {
    id: 'oxford-shirt',
    label: 'Oxford Shirt',
    file: 'crisp-oxford-shirt.png',
    category: 'shirts',
    subcategory: 'Oxford Shirt',
    volumeFit: 'regular',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 2,
    texture: 'cotton_jersey',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    defaultColorHex: '#5E7C9E',
  },
  {
    id: 'linen-shirt',
    label: 'Linen Shirt',
    file: 'linen-summer-shirt.png',
    category: 'shirts',
    subcategory: 'Linen Shirt',
    volumeFit: 'relaxed',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 1,
    texture: 'linen',
    seasons: ['spring', 'summer'],
    formality: 'smart_casual',
    defaultColorHex: '#E8DFD1',
  },
  {
    id: 'fine-knit',
    label: 'Fine Knit Sweater',
    file: 'accent-fine-knit.png',
    category: 'mid_layers',
    subcategory: 'Crewneck Sweater',
    volumeFit: 'tailored',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 3,
    texture: 'fine_knit',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    defaultColorHex: '#5F6857',
  },
  {
    id: 'chunky-knit',
    label: 'Chunky Knit',
    file: 'chunky-knit.png',
    category: 'mid_layers',
    subcategory: 'Chunky Sweater',
    volumeFit: 'relaxed',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 4,
    texture: 'chunky_knit',
    seasons: ['autumn', 'winter'],
    formality: 'casual',
    defaultColorHex: '#C6B9A6',
  },
  {
    id: 'blazer',
    label: 'Structured Blazer',
    file: 'structured-blazer.png',
    category: 'mid_layers',
    subcategory: 'Blazer',
    volumeFit: 'tailored',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 3,
    texture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'business',
    defaultColorHex: '#24314B',
  },
  {
    id: 'leather-jacket',
    label: 'Leather Jacket',
    file: 'leather-jacket.png',
    category: 'outerwear',
    subcategory: 'Leather Jacket',
    volumeFit: 'tailored',
    cutLength: 'standard',
    sleeveLength: 'long',
    thermalWeight: 4,
    texture: 'leather_suede',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'smart_casual',
    defaultColorHex: '#232325',
  },
  {
    id: 'wool-overcoat',
    label: 'Wool Overcoat',
    file: 'wool-overcoat.png',
    category: 'outerwear',
    subcategory: 'Wool Coat',
    volumeFit: 'regular',
    cutLength: 'long',
    sleeveLength: 'long',
    thermalWeight: 5,
    texture: 'structured_wool',
    seasons: ['autumn', 'winter'],
    formality: 'business',
    defaultColorHex: '#8A5A44',
  },
  {
    id: 'slim-chinos',
    label: 'Slim Chinos',
    file: 'slim-chinos.png',
    category: 'pants',
    subcategory: 'Chinos',
    volumeFit: 'tailored',
    cutLength: 'slim',
    sleeveLength: 'na',
    thermalWeight: 2,
    texture: 'cotton_jersey',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    defaultColorHex: '#C6B9A6',
  },
  {
    id: 'dark-denim',
    label: 'Straight Jeans',
    file: 'straight-dark-denim.png',
    category: 'pants',
    subcategory: 'Jeans',
    volumeFit: 'regular',
    cutLength: 'straight',
    sleeveLength: 'na',
    thermalWeight: 3,
    texture: 'denim',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    defaultColorHex: '#24314B',
  },
  {
    id: 'tailored-trousers',
    label: 'Tailored Trousers',
    file: 'tailored-trousers.png',
    category: 'pants',
    subcategory: 'Tailored Trousers',
    volumeFit: 'tailored',
    cutLength: 'straight',
    sleeveLength: 'na',
    thermalWeight: 3,
    texture: 'structured_wool',
    seasons: ['spring', 'autumn', 'winter'],
    formality: 'business',
    defaultColorHex: '#4F5258',
  },
  {
    id: 'clean-sneakers',
    label: 'Clean Sneakers',
    file: 'clean-sneakers.png',
    category: 'shoes',
    subcategory: 'Low-Top Sneakers',
    volumeFit: 'regular',
    cutLength: 'na',
    sleeveLength: 'na',
    thermalWeight: 2,
    texture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'casual',
    defaultColorHex: '#FAF8F4',
  },
  {
    id: 'leather-loafers',
    label: 'Leather Loafers',
    file: 'leather-loafers.png',
    category: 'shoes',
    subcategory: 'Loafers & Moccasins',
    volumeFit: 'regular',
    cutLength: 'na',
    sleeveLength: 'na',
    thermalWeight: 2,
    texture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn'],
    formality: 'smart_casual',
    defaultColorHex: '#5A3A2E',
  },
  {
    id: 'structured-tote',
    label: 'Structured Tote',
    file: 'structured-tote.png',
    category: 'bags',
    subcategory: 'Tote Bag',
    volumeFit: 'regular',
    cutLength: 'large',
    sleeveLength: 'na',
    thermalWeight: 1,
    texture: 'smooth_leather',
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    formality: 'smart_casual',
    defaultColorHex: '#5A3A2E',
    clearInteriorWhitePockets: true,
  },
];

export function getQuickAddTemplateSrc(file: string): string {
  return `${import.meta.env.BASE_URL}gap-templates/${file}`;
}

async function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load template image: ${src}`));
    img.src = src;
  });
}

export function buildColorMeta(hex: string, customName?: string): GarmentColor {
  const clean = hex.toUpperCase();
  return {
    hex: clean,
    name: customName || nearestColorName(clean),
    undertone: inferUndertone(clean),
  };
}

/**
 * Loads a studio garment template from public/, recolors it to `hexColor` on a #F2ECE3 card
 * (preserving every fold/shadow), and returns compressed WebP blobs for IndexedDB storage.
 */
export async function renderRecoloredTemplateBlobs(
  template: QuickAddTemplate,
  hexColor: string,
  size = STUDIO_OUTPUT_SIZE,
): Promise<{ originalBlob: Blob; cutoutBlob: Blob; thumbnailBlob: Blob }> {
  const img = await loadImageElement(getQuickAddTemplateSrc(template.file));
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.drawImage(img, (size - drawW) / 2, (size - drawH) / 2, drawW, drawH);

  const imageData = ctx.getImageData(0, 0, size, size);
  recolorGarmentImageData(imageData.data, size, size, hexColor, STUDIO_BG_HEX, {
    clearInteriorWhitePockets: template.clearInteriorWhitePockets,
  });
  ctx.putImageData(imageData, 0, 0);

  const cutoutBlob = await compressCanvasToWebP(canvas, 0.9);
  const thumbnailBlob = await makeThumbnailBlob(cutoutBlob, THUMBNAIL_SIZE);
  return {
    originalBlob: cutoutBlob,
    cutoutBlob,
    thumbnailBlob,
  };
}
