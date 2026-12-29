import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { OutfitSuggestionsView } from './OutfitSuggestionsView';
import type { AISettings, GarmentItem } from '../../types/wardrobe';
import { createEmptyPersonalStyle } from '../../services/styling/personalStyleEngine';

// Stub object URLs for jsdom
if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = vi.fn(() => 'blob:mock-url');
}
if (typeof URL.revokeObjectURL !== 'function') {
  URL.revokeObjectURL = vi.fn();
}

const SETTINGS: AISettings = {
  primaryProvider: 'gemini',
  secondaryImageProvider: 'none',
  apiKeys: { gemini: 'test-key', openai: '', claude: '', mistral: '' },
  models: {
    gemini: 'gemini-3.5-flash-lite',
    geminiImage: 'gemini-nano-banana-3',
    openai: 'gpt-4o-mini',
    openaiImage: 'gpt-image-1',
    claude: 'claude-sonnet-4',
    mistral: 'pixtral-12b-2409',
  },
  aiPaused: false,
  autoFlatLayOnUpload: false,
  onboardingCompleted: true,
  stylePreferences: ['classic_balanced'],
};

function makeGarment(id: string, name: string, category: GarmentItem['category']): GarmentItem {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
  return {
    id,
    name,
    category,
    subcategory: name,
    volumeFit: 'regular',
    cutLength: 'standard',
    texture: 'cotton_jersey',
    pattern: 'solid',
    seasons: ['autumn'],
    formality: 'smart_casual',
    colors: [{ hex: '#3B4B6B', name: 'Slate Blue', undertone: 'cool' }],
    isActive: true,
    imageMode: 'original',
    originalBlob: blob,
    thumbnailBlob: blob,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('OutfitSuggestionsView', () => {
  const garments = [
    makeGarment('top-1', 'Oxford Shirt', 'shirts'),
    makeGarment('bot-1', 'Dark Jeans', 'pants'),
    makeGarment('shoe-1', 'Brown Loafers', 'shoes'),
  ];

  it('omits Enhance with AI Stylist button even when AI is configured', () => {
    render(
      <OutfitSuggestionsView
        garments={garments}
        colorProfile={null}
        settings={SETTINGS}
        personalStyle={createEmptyPersonalStyle()}
        onUpdatePersonalStyle={vi.fn()}
        onOpenInBuilder={vi.fn()}
        onSavedToast={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Enhance with AI Stylist/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Train My Style/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Shuffle/i })).toBeTruthy();
  });

  it('opens OutfitDetailDrawer with role=dialog and closes on Escape', () => {
    render(
      <OutfitSuggestionsView
        garments={garments}
        colorProfile={null}
        settings={SETTINGS}
        personalStyle={createEmptyPersonalStyle()}
        onUpdatePersonalStyle={vi.fn()}
        onOpenInBuilder={vi.fn()}
        onSavedToast={vi.fn()}
      />,
    );

    const card = screen.getByRole('button', { name: /— score/i });
    fireEvent.click(card);

    expect(screen.getByRole('dialog')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
