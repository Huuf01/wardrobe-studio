import type { ClothingCategory } from '../../../types/wardrobe';
import {
  buildFlatLayPrompt,
  COLOR_PALETTE_PROMPT,
  GARMENT_ANALYSIS_PROMPT,
  type ColorPaletteAIAnalysis,
  type GarmentAIAnalysis,
} from '../prompts';
import type { AIProviderAdapter } from '../types';
import { base64ToBlob, blobToBase64, extractJsonObject, formatApiError } from '../utils';

interface OpenAIChatResponse {
  choices?: { message?: { content?: string } }[];
}

interface OpenAIImageEditResponse {
  data?: { b64_json?: string; url?: string }[];
}

async function callOpenAIChat(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<OpenAIChatResponse> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw formatApiError('OpenAI', res.status, await res.text());
  }
  return (await res.json()) as OpenAIChatResponse;
}

export const openaiProvider: AIProviderAdapter = {
  id: 'openai',
  label: 'OpenAI (ChatGPT)',
  supportsImageEdit: true,

  async analyzeGarment(imageBlob, apiKey, model): Promise<GarmentAIAnalysis> {
    const base64 = await blobToBase64(imageBlob);
    const mime = imageBlob.type || 'image/webp';
    const json = await callOpenAIChat(apiKey, {
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: GARMENT_ANALYSIS_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ],
    });
    const text = json.choices?.[0]?.message?.content ?? '';
    return extractJsonObject<GarmentAIAnalysis>(text);
  },

  async analyzeSelfies(imageBlobs, apiKey, model): Promise<ColorPaletteAIAnalysis> {
    const contentParts = await Promise.all(
      imageBlobs.map(async (blob) => {
        const mime = blob.type || 'image/jpeg';
        const base64 = await blobToBase64(blob);
        return {
          type: 'image_url',
          image_url: { url: `data:${mime};base64,${base64}` },
        };
      }),
    );

    const json = await callOpenAIChat(apiKey, {
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: COLOR_PALETTE_PROMPT }, ...contentParts],
        },
      ],
    });
    const text = json.choices?.[0]?.message?.content ?? '';
    return extractJsonObject<ColorPaletteAIAnalysis>(text);
  },

  async generateFlatLay(
    imageBlob: Blob,
    apiKey: string,
    imageModel: string,
    category?: ClothingCategory,
  ): Promise<Blob> {
    const form = new FormData();
    form.append('model', imageModel);
    form.append('prompt', buildFlatLayPrompt(category));
    form.append('size', '1024x1024');
    form.append('image', imageBlob, 'garment.png');

    const res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: form,
    });
    if (!res.ok) {
      throw formatApiError('OpenAI Image Edit', res.status, await res.text());
    }
    const json = (await res.json()) as OpenAIImageEditResponse;
    const item = json.data?.[0];
    if (item?.b64_json) {
      return base64ToBlob(item.b64_json, 'image/png');
    }
    if (item?.url) {
      const imgRes = await fetch(item.url);
      if (!imgRes.ok) throw new Error('Failed to fetch generated image from OpenAI.');
      return imgRes.blob();
    }
    throw new Error('OpenAI did not return an edited flat-lay image.');
  },

  async generateTextJson<T>(prompt: string, apiKey: string, model: string): Promise<T> {
    const json = await callOpenAIChat(apiKey, {
      model,
      temperature: 0.35,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    });
    const text = json.choices?.[0]?.message?.content ?? '';
    return extractJsonObject<T>(text);
  },

  async testConnection(apiKey, model): Promise<string> {
    const json = await callOpenAIChat(apiKey, {
      model,
      max_tokens: 10,
      messages: [{ role: 'user', content: 'Reply with OK only.' }],
    });
    return json.choices?.[0]?.message?.content ? `Connected (${model})` : 'Connected';
  },
};
