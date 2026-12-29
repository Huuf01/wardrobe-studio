import type { AISettings } from '../../types/wardrobe';

const STORAGE_KEY = 'wardrobe_studio_settings_v1';

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.5-flash-lite',
  geminiImage: 'gemini-nano-banana-3',
  openai: 'gpt-4o-mini',
  openaiImage: 'gpt-image-1',
  claude: 'claude-sonnet-4-20250514',
  mistral: 'pixtral-large-latest',
};

export const DEFAULT_AI_SETTINGS: AISettings = {
  primaryProvider: 'none',
  secondaryImageProvider: 'none',
  apiKeys: {
    gemini: '',
    openai: '',
    claude: '',
    mistral: '',
  },
  models: { ...DEFAULT_MODELS },
  aiPaused: false,
  autoFlatLayOnUpload: false,
  stylePreferences: ['classic_balanced'],
  onboardingCompleted: false,
};

export function loadAISettings(): AISettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_AI_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    const models = {
      ...DEFAULT_MODELS,
      ...(parsed.models ?? {}),
    };
    if (models.gemini === 'gemini-2.5-flash') {
      models.gemini = DEFAULT_MODELS.gemini;
    }
    if (
      models.geminiImage === 'gemini-2.5-flash-image' ||
      models.geminiImage === 'gemini-3.1-flash-image-preview'
    ) {
      models.geminiImage = DEFAULT_MODELS.geminiImage;
    }
    return {
      ...DEFAULT_AI_SETTINGS,
      ...parsed,
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        ...(parsed.apiKeys ?? {}),
      },
      models,
      stylePreferences:
        Array.isArray(parsed.stylePreferences) && parsed.stylePreferences.length > 0
          ? [parsed.stylePreferences[parsed.stylePreferences.length - 1]]
          : ['classic_balanced'],
    };
  } catch {
    return structuredClone(DEFAULT_AI_SETTINGS);
  }
}

export function saveAISettings(settings: AISettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
