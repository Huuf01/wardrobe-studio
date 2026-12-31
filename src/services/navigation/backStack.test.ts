import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  __getBackStackSizeForTests,
  __resetBackStackForTests,
  pushBackHandler,
} from './backStack';

function createMockHistory() {
  const entries: unknown[] = [null];
  let index = 0;
  const listeners = new Set<() => void>();

  const mockWindow = {
    history: {
      get state() {
        return entries[index];
      },
      pushState(state: unknown) {
        entries.splice(index + 1);
        entries.push(state);
        index += 1;
      },
      back() {
        if (index <= 0) return;
        index -= 1;
        for (const fn of listeners) fn();
      },
    },
    addEventListener(type: string, fn: () => void) {
      if (type === 'popstate') listeners.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      if (type === 'popstate') listeners.delete(fn);
    },
  };

  return { mockWindow, getIndex: () => index, getLength: () => entries.length };
}

describe('backStack', () => {
  afterEach(() => {
    __resetBackStackForTests();
    vi.unstubAllGlobals();
  });

  it('closes drawer first then returns to previous tab in LIFO order', () => {
    const { mockWindow, getIndex } = createMockHistory();
    vi.stubGlobal('window', mockWindow);

    const calls: string[] = [];
    pushBackHandler(() => calls.push('tab:wardrobe'));
    pushBackHandler(() => calls.push('drawer:close'));

    expect(__getBackStackSizeForTests()).toBe(2);
    expect(getIndex()).toBe(2);

    // 1st Back closes the drawer
    mockWindow.history.back();
    expect(calls).toEqual(['drawer:close']);
    expect(__getBackStackSizeForTests()).toBe(1);

    // 2nd Back returns to the previous tab
    mockWindow.history.back();
    expect(calls).toEqual(['drawer:close', 'tab:wardrobe']);
    expect(__getBackStackSizeForTests()).toBe(0);
    expect(getIndex()).toBe(0);
  });

  it('cleans up history entry on programmatic close without firing onBack', async () => {
    const { mockWindow, getIndex } = createMockHistory();
    vi.stubGlobal('window', mockWindow);

    const onTabBack = vi.fn();
    const onDrawerBack = vi.fn();

    pushBackHandler(onTabBack);
    const disposeDrawer = pushBackHandler(onDrawerBack);

    expect(getIndex()).toBe(2);
    disposeDrawer();
    await Promise.resolve(); // flush queueMicrotask

    expect(onDrawerBack).not.toHaveBeenCalled();
    expect(onTabBack).not.toHaveBeenCalled();
    expect(__getBackStackSizeForTests()).toBe(1);
    expect(getIndex()).toBe(1);

    // Next real Back goes straight to the previous tab
    mockWindow.history.back();
    expect(onTabBack).toHaveBeenCalledTimes(1);
  });

  it('skips history.back() when a new handler is pushed in the same tick as dispose', async () => {
    const { mockWindow, getIndex } = createMockHistory();
    vi.stubGlobal('window', mockWindow);

    const onDrawerBack = vi.fn();
    const onBuilderBack = vi.fn();

    const disposeDrawer = pushBackHandler(onDrawerBack);
    expect(getIndex()).toBe(1);

    // Simulate clicking "Edit" in OutfitDetailDrawer: close drawer & push Builder in same tick
    disposeDrawer();
    pushBackHandler(onBuilderBack);

    await Promise.resolve(); // flush queueMicrotask

    expect(getIndex()).toBe(2);
    expect(onDrawerBack).not.toHaveBeenCalled();
    expect(__getBackStackSizeForTests()).toBe(1);

    mockWindow.history.back();
    expect(onBuilderBack).toHaveBeenCalledTimes(1);
  });
});
