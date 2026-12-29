export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode image for AI request.'));
    reader.readAsDataURL(blob);
  });
}

export async function base64ToBlob(base64: string, mimeType = 'image/png'): Promise<Blob> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    throw new Error('AI response did not contain valid JSON.');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
}

export function formatApiError(providerLabel: string, status: number, bodyText: string): Error {
  let detail = bodyText.slice(0, 220);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === 'string') detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    // Keep truncated raw text
  }
  if (status === 401 || status === 403) {
    return new Error(`${providerLabel} authentication failed (${status}): check your API key.`);
  }
  if (status === 429) {
    return new Error(
      `${providerLabel} quota/rate limit exceeded (429): ${detail} Wait a moment and retry.`,
    );
  }
  return new Error(`${providerLabel} request failed (${status}): ${detail}`);
}
