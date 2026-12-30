import { STYLE_PREFERENCE_OPTIONS, type AISettings, type StylePreference } from '../../types/wardrobe';

const STORAGE_KEY = 'wardrobe_studio_settings_v1';
const VALID_STYLE_PREFS = new Set<StylePreference>(
  STYLE_PREFERENCE_OPTIONS.map((o) => o.id),
);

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
      stylePreferences: (() => {
        const valid = Array.isArray(parsed.stylePreferences)
          ? parsed.stylePreferences.filter((p): p is StylePreference =>
              VALID_STYLE_PREFS.has(p as StylePreference),
            )
          : [];
        return valid.length > 0 ? [valid[valid.length - 1]] : ['classic_balanced'];
      })(),
    };
  } catch {
    return structuredClone(DEFAULT_AI_SETTINGS);
  }
}

export function saveAISettings(settings: AISettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}
