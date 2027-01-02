/**
 * Pluggable Background Removal Adapter Seam.
 *
 * On the Web PWA (today), returns `isAvailable() === false` so uploads stay instant
 * (<0.1s) with zero heavy ONNX model downloads or iOS Safari WebGPU OOM crashes.
 *
 * When wrapped in Capacitor (Option B-Store), a single native plugin file can call
 * `registerBackgroundRemover(...)` using Apple Vision (`VNGenerateForegroundInstanceMaskRequest`)
 * on iOS 17+ and Google ML Kit Subject Segmentation on Android — $0 cost, 0 MB download,
 * ~200ms execution — without modifying any UI components.
 */

export interface BackgroundRemovalOutput {
  /** Transparent PNG/WebP foreground cutout blob with alpha channel. */
  blob: Blob;
  /** Adapter identifier for diagnostics. */
  provider: string;
}

export interface BackgroundRemoverAdapter {
  readonly id: string;
  isAvailable(): Promise<boolean> | boolean;
  removeBackground(sourceBlob: Blob): Promise<BackgroundRemovalOutput>;
}

const webFallbackAdapter: BackgroundRemoverAdapter = {
  id: 'web-none',
  isAvailable: () => false,
  async removeBackground() {
    throw new Error(
      'Native on-device background removal is not available in the browser PWA.',
    );
  },
};

let activeAdapter: BackgroundRemoverAdapter = webFallbackAdapter;

export function registerBackgroundRemover(adapter: BackgroundRemoverAdapter): void {
  activeAdapter = adapter;
}

export function resetBackgroundRemover(): void {
  activeAdapter = webFallbackAdapter;
}

export function getActiveBackgroundRemover(): BackgroundRemoverAdapter {
  return activeAdapter;
}

export async function isBackgroundRemovalAvailable(): Promise<boolean> {
  try {
    return await activeAdapter.isAvailable();
  } catch {
    return false;
  }
}
