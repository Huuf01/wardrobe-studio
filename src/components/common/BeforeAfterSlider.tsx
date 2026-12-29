import { useCallback, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useBlobUrl } from '../../hooks/useBlobUrl';

interface BeforeAfterSliderProps {
  originalBlob: Blob;
  cleanedBlob: Blob;
  cleanedLabel?: string;
  alt: string;
}

/**
 * Interactive draggable < > Before / After split-screen slider
 * comparing the raw uploaded photo against the cleaned cutout or AI flat-lay.
 * Works smoothly on both mouse drag and mobile touch.
 */
export function BeforeAfterSlider({
  originalBlob,
  cleanedBlob,
  cleanedLabel = 'Cleaned',
  alt,
}: BeforeAfterSliderProps) {
  const [splitPct, setSplitPct] = useState(50);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const originalUrl = useBlobUrl(originalBlob);
  const cleanedUrl = useBlobUrl(cleanedBlob);

  const updateFromClientX = useCallback((clientX: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(4, Math.min(96, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative w-full h-full aspect-square rounded-2xl bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden select-none touch-none cursor-ew-resize studio-card-shadow"
        role="slider"
        aria-label={`Before and after comparison for ${alt}`}
        aria-valuemin={4}
        aria-valuemax={96}
        aria-valuenow={Math.round(splitPct)}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setSplitPct((v) => Math.max(4, v - 5));
          if (e.key === 'ArrowRight') setSplitPct((v) => Math.min(96, v + 5));
          if (e.key === 'Home') setSplitPct(4);
          if (e.key === 'End') setSplitPct(96);
        }}
      >
        {/* Right (Underlay): Cleaned Cutout / AI Flat-Lay */}
        {cleanedUrl && (
          <img
            src={cleanedUrl}
            alt={`${alt} (${cleanedLabel})`}
            draggable={false}
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />
        )}

        {/* Left (Clipped Overlay): Original Photo */}
        {originalUrl && (
          <div
            className="absolute inset-0 overflow-hidden pointer-events-none bg-[#F2ECE3]"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <img
              src={originalUrl}
              alt={`${alt} (Original)`}
              draggable={false}
              className="w-full h-full object-contain"
            />
          </div>
        )}

        {/* Labels */}
        <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-[#25231E]/85 text-[#FAF7F2] text-[10px] font-medium backdrop-blur-xs pointer-events-none">
          Original
        </span>
        <span className="absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-[#3E4538]/95 text-[#FAF7F2] text-[10px] font-medium backdrop-blur-xs pointer-events-none">
          {cleanedLabel}
        </span>

        {/* Divider Line + Draggable < > Handle */}
        <div
          className="absolute inset-y-0 w-0.5 bg-[#FAF7F2] shadow-[0_0_8px_rgba(37,35,30,0.28)] pointer-events-none"
          style={{ left: `${splitPct}%` }}
        >
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#F3ECE2] border border-[#DDD4C6] shadow-md flex items-center justify-center text-[#25231E]">
            <ChevronLeft className="w-3.5 h-3.5 -mr-0.5" />
            <ChevronRight className="w-3.5 h-3.5 -ml-0.5" />
          </div>
        </div>
      </div>

      <p className="text-center text-xs text-[#6A6459]">
        Kept true to your garment&apos;s real color and fit.
      </p>
    </div>
  );
}
