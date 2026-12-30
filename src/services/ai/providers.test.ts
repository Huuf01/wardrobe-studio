import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROVIDER_ADAPTERS, getActiveImageEditProvider } from './index';
import { normalizeGarmentAIAnalysis } from './normalize';
import { buildFlatLayPrompt } from './prompts';
import { DEFAULT_AI_SETTINGS, loadAISettings } from './settings';
import { extractJsonObject } from './utils';

const MOCK_ANALYSIS = {
  name: 'Navy Wool Overcoat',
  category: 'outerwear',
  subcategory: 'Wool Coat',
  volumeFit: 'tailored',
  cutLength: 'long',
  texture: 'structured_wool',
  pattern: 'solid',
  seasons: ['autumn', 'winter'],
  formality: 'smart_casual',
  colors: [{ hex: '#1E2C45', name: 'Navy', undertone: 'cool' }],
};

describe('Multi-provider AI adapter', () => {
  const dummyBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('declares accurate image-edit capability flags', () => {
    expect(PROVIDER_ADAPTERS.gemini.supportsImageEdit).toBe(true);
    expect(PROVIDER_ADAPTERS.openai.supportsImageEdit).toBe(true);
    expect(PROVIDER_ADAPTERS.claude.supportsImageEdit).toBe(false);
    expect(PROVIDER_ADAPTERS.mistral.supportsImageEdit).toBe(false);
  });

  it('extracts JSON safely even when wrapped in markdown fences', () => {
    const raw = '```json\n{"seasonType":"Soft Autumn","undertone":"warm"}\n```';
    const parsed = extractJsonObject<{ seasonType: string; undertone: string }>(raw);
    expect(parsed.seasonType).toBe('Soft Autumn');
  });

  it('parses Gemini garment analysis response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(MOCK_ANALYSIS) }] } },
          ],
        }),
        { status: 200 },
      ),
    );
    const res = await PROVIDER_ADAPTERS.gemini.analyzeGarment(dummyBlob, 'test-key', 'gemini-3.5-flash-lite');
    expect(res.name).toBe('Navy Wool Overcoat');
    expect(res.category).toBe('outerwear');
  });

  it('auto-migrates retired Gemini model IDs from localStorage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    localStorage.setItem(
      'wardrobe_studio_settings_v1',
      JSON.stringify({
        models: {
          gemini: 'gemini-2.5-flash',
          geminiImage: 'gemini-2.5-flash-image',
        },
      }),
    );
    const loaded = loadAISettings();
    expect(loaded.models.gemini).toBe('gemini-3.5-flash-lite');
    expect(loaded.models.geminiImage).toBe('gemini-nano-banana-3');

    localStorage.setItem(
      'wardrobe_studio_settings_v1',
      JSON.stringify({
        models: {
          geminiImage: 'gemini-3.1-flash-image-preview',
        },
        stylePreferences: ['classic_balanced', 'hugo_style'],
      }),
    );
    const migrated = loadAISettings();
    expect(migrated.models.geminiImage).toBe('gemini-nano-banana-3');
    expect(migrated.stylePreferences).toEqual(['classic_balanced']);

    localStorage.setItem(
      'wardrobe_studio_settings_v1',
      JSON.stringify({
        stylePreferences: ['hugo_style'],
      }),
    );
    expect(loadAISettings().stylePreferences).toEqual(['classic_balanced']);
    vi.unstubAllGlobals();
  });

  it('parses OpenAI garment analysis response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(MOCK_ANALYSIS) } }],
        }),
        { status: 200 },
      ),
    );
    const res = await PROVIDER_ADAPTERS.openai.analyzeGarment(dummyBlob, 'sk-test', 'gpt-4o-mini');
    expect(res.subcategory).toBe('Wool Coat');
  });

  it('parses Claude garment analysis response and sends browser-access header', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: JSON.stringify(MOCK_ANALYSIS) }],
        }),
        { status: 200 },
      ),
    );
    const res = await PROVIDER_ADAPTERS.claude.analyzeGarment(dummyBlob, 'sk-ant', 'claude-sonnet-4-20250514');
    expect(res.texture).toBe('structured_wool');
    const [, init] = fetchSpy.mock.calls[0];
    expect((init?.headers as Record<string, string>)['anthropic-dangerous-direct-browser-access']).toBe('true');
  });

  it('parses Mistral garment analysis response and hits api.mistral.ai', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(MOCK_ANALYSIS) } }],
        }),
        { status: 200 },
      ),
    );
    const res = await PROVIDER_ADAPTERS.mistral.analyzeGarment(dummyBlob, 'mis-key', 'pixtral-large-latest');
    expect(res.name).toBe('Navy Wool Overcoat');
    expect(fetchSpy.mock.calls[0][0]).toBe('https://api.mistral.ai/v1/chat/completions');
    expect(PROVIDER_ADAPTERS.mistral.supportsImageEdit).toBe(false);
  });

  it('falls back to secondary image-edit provider when primary is Mistral or Claude', () => {
    const settings = {
      ...DEFAULT_AI_SETTINGS,
      primaryProvider: 'mistral' as const,
      secondaryImageProvider: 'gemini' as const,
      apiKeys: {
        ...DEFAULT_AI_SETTINGS.apiKeys,
        mistral: 'mis-key',
        gemini: 'gem-key',
      },
    };
    const editProvider = getActiveImageEditProvider(settings);
    expect(editProvider?.id).toBe('gemini');

    const paused = getActiveImageEditProvider({ ...settings, aiPaused: true });
    expect(paused).toBeNull();
  });

  it('formats API error messages clearly on auth failure', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'Invalid key' } }), { status: 401 }),
    );
    await expect(
      PROVIDER_ADAPTERS.mistral.testConnection('bad-key', 'pixtral-large-latest'),
    ).rejects.toThrow(/Mistral authentication failed \(401\)/);
  });

  it('normalizes leather jackets misclassified as t-shirts / cotton into outerwear / leather_suede', () => {
    const fixed = normalizeGarmentAIAnalysis({
      name: 'Black Leather Jacket',
      category: 'tops' as never,
      subcategory: 'T-Shirt',
      texture: 'cotton_jersey',
    });
    expect(fixed.category).toBe('outerwear');
    expect(fixed.subcategory).toBe('Leather Jacket');
    expect(fixed.texture).toBe('leather_suede');
  });

  it('normalizes blazers and oxford shirts into the right 3-layer categories', () => {
    expect(
      normalizeGarmentAIAnalysis({
        name: 'Navy Wool Blazer',
        category: 'tops' as never,
        subcategory: 'Blazer',
        texture: 'structured_wool',
      }).category,
    ).toBe('mid_layers');

    expect(
      normalizeGarmentAIAnalysis({
        name: 'White Oxford Button-Down Shirt',
        category: 'tops' as never,
        subcategory: 'Oxford Shirt',
        texture: 'cotton_jersey',
      }).category,
    ).toBe('shirts');
  });

  it('normalizes overshirts/shackets into mid_layers and shoes into shoe-specific textures', () => {
    const overshirt = normalizeGarmentAIAnalysis({
      name: 'Grey Wool Overshirt',
      category: 'shirts',
      subcategory: 'Overshirt',
      texture: 'structured_wool',
    });
    expect(overshirt.category).toBe('mid_layers');
    expect(overshirt.subcategory).toBe('Overshirt');

    const beigeOvershirt = normalizeGarmentAIAnalysis({
      name: 'Beige Linen Overshirt',
      category: 'shirts',
      subcategory: 'Linen Shirt',
      texture: 'linen',
    });
    expect(beigeOvershirt.category).toBe('mid_layers');

    const suedeBoots = normalizeGarmentAIAnalysis({
      name: 'Brown Suede Ankle Boots',
      category: 'shoes',
      subcategory: 'Ankle Boots',
      texture: 'leather_suede',
    });
    expect(suedeBoots.texture).toBe('suede_nubuck');
  });

  it('includes ironing/stain-removal rules, permanent-character preservation, and shoe cleaning in buildFlatLayPrompt', () => {
    const shirtPrompt = buildFlatLayPrompt('shirts');
    expect(shirtPrompt).toMatch(/wrinkles|creases/i);
    expect(shirtPrompt).toMatch(/fading|rips|missing buttons/i);
    expect(shirtPrompt).not.toMatch(/FOOTWEAR CLEANING/i);

    const shoePrompt = buildFlatLayPrompt('shoes');
    expect(shoePrompt).toMatch(/FOOTWEAR CLEANING/i);
    expect(shoePrompt).toMatch(/scuff|sole grime|footbed/i);
  });

  describe.each([
    { id: 'gemini' as const, label: 'Gemini', model: 'gemini-3.5-flash-lite' },
    { id: 'openai' as const, label: 'OpenAI', model: 'gpt-4o-mini' },
    { id: 'claude' as const, label: 'Claude', model: 'claude-sonnet-4-20250514' },
    { id: 'mistral' as const, label: 'Mistral', model: 'pixtral-large-latest' },
  ])('$label error handling', ({ id, label, model }) => {
    const adapter = PROVIDER_ADAPTERS[id];

    const wrapSuccess = (text: string) => {
      if (id === 'gemini') {
        return { candidates: [{ content: { parts: [{ text }] } }] };
      }
      if (id === 'claude') {
        return { content: [{ type: 'text', text }] };
      }
      return { choices: [{ message: { content: text } }] };
    };

    it('rejects clearly on 401 and 403 invalid API key', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'bad', model)).rejects.toThrow(
        new RegExp(`${label} authentication failed \\(401\\)`, 'i'),
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'bad', model)).rejects.toThrow(
        new RegExp(`${label} authentication failed \\(403\\)`, 'i'),
      );
    });

    it('rejects clearly with retry hint on 429 quota/rate limit', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        new RegExp(`${label}.*429.*retry`, 'i'),
      );
    });

    it('rejects cleanly on 500 and 503 server outages', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response('Internal Server Error', { status: 500 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        new RegExp(`${label} request failed \\(500\\)`, 'i'),
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Service unavailable' }), { status: 503 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        new RegExp(`${label} request failed \\(503\\)`, 'i'),
      );
    });

    it('rejects cleanly when network is offline', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        /Failed to fetch/,
      );
    });

    it('rejects cleanly on non-JSON and truncated JSON output', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(wrapSuccess('Sorry, I cannot process this image.')), {
          status: 200,
        }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        /did not contain valid JSON/i,
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(wrapSuccess('{ "name": "Unfinished')), { status: 200 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(
        /did not contain valid JSON/i,
      );

      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify(wrapSuccess('{ "name": "Bad, }')), { status: 200 }),
      );
      await expect(adapter.analyzeGarment(dummyBlob, 'key', model)).rejects.toThrow(SyntaxError);
    });
  });
});
