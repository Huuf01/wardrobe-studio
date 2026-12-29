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

interface GeminiResponse {
  candidates?: {
    content?: {
      parts?: {
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }[];
    };
  }[];
}

function endpoint(model: string, apiKey: string) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
}

async function callGemini(model: string, apiKey: string, body: Record<string, unknown>): Promise<GeminiResponse> {
  const res = await fetch(endpoint(model, apiKey), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw formatApiError('Gemini', res.status, await res.text());
  }
  return (await res.json()) as GeminiResponse;
}

export const geminiProvider: AIProviderAdapter = {
  id: 'gemini',
  label: 'Google Gemini',
  supportsImageEdit: true,

  async analyzeGarment(imageBlob, apiKey, model): Promise<GarmentAIAnalysis> {
    const base64 = await blobToBase64(imageBlob);
    const json = await callGemini(model, apiKey, {
      contents: [
        {
          parts: [
            { text: GARMENT_ANALYSIS_PROMPT },
            { inline_data: { mime_type: imageBlob.type || 'image/webp', data: base64 } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    });
    const text = json.candidates?.[0]?.content?.parts?.find((p) => p.text)?.text ?? '';
    return extractJsonObject<GarmentAIAnalysis>(text);
  },

  async analyzeSelfies(imageBlobs, apiKey, model): Promise<ColorPaletteAIAnalysis> {
    const imageParts = await Promise.all(
      imageBlobs.map(async (blob) => ({
        inline_data: {
          mime_type: blob.type || 'image/jpeg',
          data: await blobToBase64(blob),
        },
      })),
    );
    const json = await callGemini(model, apiKey, {
      contents: [
        {
          parts: [{ text: COLOR_PALETTE_PROMPT }, ...imageParts],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
      },
    });
    const text = json.candidates?.[0]?.content?.parts?.find((p) => p.text)?.text ?? '';
    return extractJsonObject<ColorPaletteAIAnalysis>(text);
  },

  async generateFlatLay(
    imageBlob: Blob,
    apiKey: string,
    imageModel: string,
    category?: ClothingCategory,
  ): Promise<Blob> {
    const base64 = await blobToBase64(imageBlob);
    const json = await callGemini(imageModel, apiKey, {
      contents: [
        {
          parts: [
            { text: buildFlatLayPrompt(category) },
            { inline_data: { mime_type: imageBlob.type || 'image/webp', data: base64 } },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
        imageConfig: {
          aspectRatio: '1:1',
          imageSize: '1K',
        },
      },
    });

    const parts = json.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const img = part.inlineData ?? part.inline_data;
      if (img?.data) {
        const mime =
          (part.inlineData?.mimeType ?? part.inline_data?.mime_type) || 'image/png';
        return base64ToBlob(img.data, mime);
      }
    }
    throw new Error('Gemini did not return an edited flat-lay image.');
  },

  async generateTextJson<T>(prompt: string, apiKey: string, model: string): Promise<T> {
    const json = await callGemini(model, apiKey, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    });
    const text = json.candidates?.[0]?.content?.parts?.find((p) => p.text)?.text ?? '';
    return extractJsonObject<T>(text);
  },

  async testConnection(apiKey, model): Promise<string> {
    const json = await callGemini(model, apiKey, {
      contents: [{ parts: [{ text: 'Reply with OK only.' }] }],
      generationConfig: { maxOutputTokens: 10 },
    });
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text ? `Connected (${model})` : 'Connected';
  },
};
