import type {
  AIProviderId,
  AISettings,
  ClothingCategory,
  ImageEditProviderId,
} from '../../types/wardrobe';
import { unifyFlatLayBackground } from '../image/studioCanvas';
import type { ColorPaletteAIAnalysis, GarmentAIAnalysis } from './prompts';
import { claudeProvider } from './providers/claude';
import { geminiProvider } from './providers/gemini';
import { mistralProvider } from './providers/mistral';
import { openaiProvider } from './providers/openai';
import type { AIProviderAdapter } from './types';

export const PROVIDER_ADAPTERS: Record<Exclude<AIProviderId, 'none'>, AIProviderAdapter> = {
  gemini: geminiProvider,
  openai: openaiProvider,
  claude: claudeProvider,
  mistral: mistralProvider,
};

export const PROVIDER_LIST: {
  id: AIProviderId;
  label: string;
  supportsImageEdit: boolean;
  keyPlaceholder: string;
  docsUrl: string;
}[] = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    supportsImageEdit: true,
    keyPlaceholder: 'AIza...',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT)',
    supportsImageEdit: true,
    keyPlaceholder: 'sk-...',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    supportsImageEdit: false,
    keyPlaceholder: 'sk-ant-...',
    docsUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    supportsImageEdit: false,
    keyPlaceholder: 'Mistral API key...',
    docsUrl: 'https://console.mistral.ai/api-keys/',
  },
  {
    id: 'none',
    label: 'Offline / Manual Only',
    supportsImageEdit: false,
    keyPlaceholder: '',
    docsUrl: '',
  },
];

export function getActiveVisionProvider(settings: AISettings): {
  adapter: AIProviderAdapter;
  apiKey: string;
  model: string;
} | null {
  if (settings.aiPaused || settings.primaryProvider === 'none') return null;
  const id = settings.primaryProvider;
  const apiKey = settings.apiKeys[id]?.trim();
  if (!apiKey) return null;
  return {
    adapter: PROVIDER_ADAPTERS[id],
    apiKey,
    model: settings.models[id],
  };
}

export function getActiveImageEditProvider(settings: AISettings): {
  id: Exclude<ImageEditProviderId, 'none'>;
  adapter: AIProviderAdapter;
  apiKey: string;
  imageModel: string;
} | null {
  if (settings.aiPaused) return null;

  // Prefer primary provider if it supports image editing and has a key
  if (
    (settings.primaryProvider === 'gemini' || settings.primaryProvider === 'openai') &&
    settings.apiKeys[settings.primaryProvider]?.trim()
  ) {
    const id = settings.primaryProvider;
    return {
      id,
      adapter: PROVIDER_ADAPTERS[id],
      apiKey: settings.apiKeys[id].trim(),
      imageModel: id === 'gemini' ? settings.models.geminiImage : settings.models.openaiImage,
    };
  }

  // Otherwise check optional secondary image-edit provider (for Claude / Mistral / Offline primary)
  const sec = settings.secondaryImageProvider;
  if ((sec === 'gemini' || sec === 'openai') && settings.apiKeys[sec]?.trim()) {
    return {
      id: sec,
      adapter: PROVIDER_ADAPTERS[sec],
      apiKey: settings.apiKeys[sec].trim(),
      imageModel: sec === 'gemini' ? settings.models.geminiImage : settings.models.openaiImage,
    };
  }

  return null;
}

export function hasActiveImageEditProvider(settings: AISettings): boolean {
  return getActiveImageEditProvider(settings) !== null;
}

export async function analyzeGarmentWithAI(
  imageBlob: Blob,
  settings: AISettings,
): Promise<GarmentAIAnalysis> {
  const active = getActiveVisionProvider(settings);
  if (!active) throw new Error('No active AI provider configured.');
  return active.adapter.analyzeGarment(imageBlob, active.apiKey, active.model);
}

export async function analyzeSelfiesWithAI(
  imageBlobs: Blob[],
  settings: AISettings,
): Promise<ColorPaletteAIAnalysis> {
  const active = getActiveVisionProvider(settings);
  if (!active) throw new Error('No active AI provider configured.');
  return active.adapter.analyzeSelfies(imageBlobs, active.apiKey, active.model);
}

export async function generateAIFlatLay(
  imageBlob: Blob,
  settings: AISettings,
  category?: ClothingCategory,
): Promise<Blob> {
  const active = getActiveImageEditProvider(settings);
  if (!active || !active.adapter.generateFlatLay) {
    throw new Error('AI Iron & Flat-Lay requires a Gemini or OpenAI API key.');
  }
  const rawBlob = await active.adapter.generateFlatLay(
    imageBlob,
    active.apiKey,
    active.imageModel,
    category,
  );
  if (typeof document === 'undefined') return rawBlob;
  try {
    return await unifyFlatLayBackground(rawBlob);
  } catch {
    return rawBlob;
  }
}

export async function runAIStylistJson<T>(
  prompt: string,
  settings: AISettings,
): Promise<T> {
  const active = getActiveVisionProvider(settings);
  if (!active || !active.adapter.generateTextJson) {
    throw new Error('Connect an AI provider (Gemini, OpenAI, Claude, or Mistral) in Settings first.');
  }
  return active.adapter.generateTextJson<T>(prompt, active.apiKey, active.model);
}

export async function testProviderConnection(
  providerId: Exclude<AIProviderId, 'none'>,
  apiKey: string,
  model: string,
): Promise<string> {
  if (!apiKey.trim()) throw new Error('Please enter an API key first.');
  return PROVIDER_ADAPTERS[providerId].testConnection(apiKey.trim(), model);
}
