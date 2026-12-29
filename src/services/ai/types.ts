import type { AIProviderId, ClothingCategory } from '../../types/wardrobe';
import type { ColorPaletteAIAnalysis, GarmentAIAnalysis } from './prompts';

export interface AIProviderAdapter {
  id: Exclude<AIProviderId, 'none'>;
  label: string;
  supportsImageEdit: boolean;
  analyzeGarment(imageBlob: Blob, apiKey: string, model: string): Promise<GarmentAIAnalysis>;
  analyzeSelfies(imageBlobs: Blob[], apiKey: string, model: string): Promise<ColorPaletteAIAnalysis>;
  generateFlatLay?(
    imageBlob: Blob,
    apiKey: string,
    imageModel: string,
    category?: ClothingCategory,
  ): Promise<Blob>;
  generateTextJson?<T>(prompt: string, apiKey: string, model: string): Promise<T>;
  testConnection(apiKey: string, model: string): Promise<string>;
}
