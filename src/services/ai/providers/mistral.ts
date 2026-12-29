import {
  COLOR_PALETTE_PROMPT,
  GARMENT_ANALYSIS_PROMPT,
  type ColorPaletteAIAnalysis,
  type GarmentAIAnalysis,
} from '../prompts';
import type { AIProviderAdapter } from '../types';
import { blobToBase64, extractJsonObject, formatApiError } from '../utils';

interface MistralChatResponse {
  choices?: { message?: { content?: string } }[];
}

async function callMistral(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<MistralChatResponse> {
  const res = await fetch('https://api.mistral.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw formatApiError('Mistral', res.status, await res.text());
  }
  return (await res.json()) as MistralChatResponse;
}

export const mistralProvider: AIProviderAdapter = {
  id: 'mistral',
  label: 'Mistral AI',
  supportsImageEdit: false,

  async analyzeGarment(imageBlob, apiKey, model): Promise<GarmentAIAnalysis> {
    const base64 = await blobToBase64(imageBlob);
    const mime = imageBlob.type || 'image/webp';
    const json = await callMistral(apiKey, {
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
    const imageParts = await Promise.all(
      imageBlobs.map(async (blob) => {
        const mime = blob.type || 'image/jpeg';
        const base64 = await blobToBase64(blob);
        return {
          type: 'image_url',
          image_url: { url: `data:${mime};base64,${base64}` },
        };
      }),
    );
    const json = await callMistral(apiKey, {
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [{ type: 'text', text: COLOR_PALETTE_PROMPT }, ...imageParts],
        },
      ],
    });
    const text = json.choices?.[0]?.message?.content ?? '';
    return extractJsonObject<ColorPaletteAIAnalysis>(text);
  },

  async generateTextJson<T>(prompt: string, apiKey: string, model: string): Promise<T> {
    const json = await callMistral(apiKey, {
      model,
      temperature: 0.35,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    });
    const text = json.choices?.[0]?.message?.content ?? '';
    return extractJsonObject<T>(text);
  },

  async testConnection(apiKey, model): Promise<string> {
    const json = await callMistral(apiKey, {
      model,
      max_tokens: 10,
      messages: [{ role: 'user', content: 'Reply with OK only.' }],
    });
    return json.choices?.[0]?.message?.content ? `Connected (${model})` : 'Connected';
  },
};
