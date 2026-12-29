import {
  COLOR_PALETTE_PROMPT,
  GARMENT_ANALYSIS_PROMPT,
  type ColorPaletteAIAnalysis,
  type GarmentAIAnalysis,
} from '../prompts';
import type { AIProviderAdapter } from '../types';
import { blobToBase64, extractJsonObject, formatApiError } from '../utils';

interface ClaudeResponse {
  content?: { type?: string; text?: string }[];
}

function claudeMimeType(blob: Blob): 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' {
  if (blob.type === 'image/png') return 'image/png';
  if (blob.type === 'image/gif') return 'image/gif';
  if (blob.type === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

async function callClaude(apiKey: string, body: Record<string, unknown>): Promise<ClaudeResponse> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw formatApiError('Claude', res.status, await res.text());
  }
  return (await res.json()) as ClaudeResponse;
}

export const claudeProvider: AIProviderAdapter = {
  id: 'claude',
  label: 'Anthropic Claude',
  supportsImageEdit: false,

  async analyzeGarment(imageBlob, apiKey, model): Promise<GarmentAIAnalysis> {
    const base64 = await blobToBase64(imageBlob);
    const json = await callClaude(apiKey, {
      model,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: claudeMimeType(imageBlob),
                data: base64,
              },
            },
            { type: 'text', text: GARMENT_ANALYSIS_PROMPT },
          ],
        },
      ],
    });
    const text = json.content?.find((c) => c.type === 'text')?.text ?? '';
    return extractJsonObject<GarmentAIAnalysis>(text);
  },

  async analyzeSelfies(imageBlobs, apiKey, model): Promise<ColorPaletteAIAnalysis> {
    const imageBlocks = await Promise.all(
      imageBlobs.map(async (blob) => ({
        type: 'image',
        source: {
          type: 'base64',
          media_type: claudeMimeType(blob),
          data: await blobToBase64(blob),
        },
      })),
    );
    const json = await callClaude(apiKey, {
      model,
      max_tokens: 1400,
      messages: [
        {
          role: 'user',
          content: [...imageBlocks, { type: 'text', text: COLOR_PALETTE_PROMPT }],
        },
      ],
    });
    const text = json.content?.find((c) => c.type === 'text')?.text ?? '';
    return extractJsonObject<ColorPaletteAIAnalysis>(text);
  },

  async generateTextJson<T>(prompt: string, apiKey: string, model: string): Promise<T> {
    const json = await callClaude(apiKey, {
      model,
      max_tokens: 1800,
      messages: [{ role: 'user', content: prompt }],
    });
    const text = json.content?.find((c) => c.type === 'text')?.text ?? '';
    return extractJsonObject<T>(text);
  },

  async testConnection(apiKey, model): Promise<string> {
    const json = await callClaude(apiKey, {
      model,
      max_tokens: 10,
      messages: [{ role: 'user', content: 'Reply with OK only.' }],
    });
    return json.content?.[0]?.text ? `Connected (${model})` : 'Connected';
  },
};
