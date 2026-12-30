import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QuickGuideModal } from './QuickGuideModal';

describe('QuickGuideModal (Tela minimal 5-slide animated guide)', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders Slide 1 with Tela branding and switches between iPhone and Android instructions', () => {
    render(<QuickGuideModal mode="first_run" onClose={vi.fn()} />);

    expect(screen.getByText('Install Tela')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'iPhone' }));
    expect(screen.getByText(/Add to Home/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Android' }));
    expect(screen.getByText(/Install app/i)).toBeInTheDocument();
  });

  it('advances across all 5 slides and finishes with Start in first_run mode', () => {
    const onClose = vi.fn();
    render(<QuickGuideModal mode="first_run" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Cloud & AI')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Clean Photos')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Palette & Outfits')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Plan & Gaps')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes immediately via Skip or Escape key', () => {
    const onClose = vi.fn();
    render(<QuickGuideModal mode="replay" onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /Skip/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
