interface BackEntry {
  id: number;
  onBack: () => void;
  poppedByBrowser: boolean;
}

const stack: BackEntry[] = [];
let nextId = 1;
let ignoreNextPopCount = 0;
let listenerInstalled = false;

function handlePopState(): void {
  if (ignoreNextPopCount > 0) {
    ignoreNextPopCount -= 1;
    return;
  }

  const entry = stack.pop();
  if (!entry) return;

  entry.poppedByBrowser = true;
  entry.onBack();
}

function ensureListener(): void {
  if (listenerInstalled || typeof window === 'undefined') return;
  window.addEventListener('popstate', handlePopState);
  listenerInstalled = true;
}

/**
 * Registers a LIFO Back-button handler backed by the browser History API.
 * Keeps the current URL untouched so OAuth callbacks and GitHub Pages base paths are safe.
 * Returns a dispose function to clean up when closed programmatically or unmounted.
 */
export function pushBackHandler(onBack: () => void): () => void {
  if (typeof window === 'undefined' || !window.history) {
    return () => {};
  }

  ensureListener();

  const id = nextId++;
  const entry: BackEntry = { id, onBack, poppedByBrowser: false };
  stack.push(entry);

  const prevState =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};

  try {
    window.history.pushState({ ...prevState, __telaBackId: id }, '');
  } catch {
    // Some restricted sandboxes disallow pushState; keep handler gracefully non-fatal
  }

  let disposed = false;

  return () => {
    if (disposed) return;
    disposed = true;

    const idx = stack.indexOf(entry);
    if (idx !== -1) {
      stack.splice(idx, 1);
    }

    if (entry.poppedByBrowser) return;

    queueMicrotask(() => {
      if (typeof window === 'undefined' || !window.history) return;
      const state = window.history.state as { __telaBackId?: number } | null;
      if (state?.__telaBackId === id) {
        ignoreNextPopCount += 1;
        window.history.back();
      }
    });
  };
}

export function __getBackStackSizeForTests(): number {
  return stack.length;
}

export function __resetBackStackForTests(): void {
  stack.length = 0;
  nextId = 1;
  ignoreNextPopCount = 0;
  if (listenerInstalled && typeof window !== 'undefined') {
    window.removeEventListener('popstate', handlePopState);
    listenerInstalled = false;
  }
}
