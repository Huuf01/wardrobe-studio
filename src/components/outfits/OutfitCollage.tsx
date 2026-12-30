import type { ReactNode } from 'react';
import { Shirt } from 'lucide-react';
import type { GarmentItem } from '../../types/wardrobe';
import { useTransparentCutout } from '../../services/image/transparentCutout';
import { computeCollageLayout, type CollageLayerItem } from './collageLayout';

export type OutfitCollageSize = 'sm' | 'md' | 'lg';

interface OutfitCollageProps {
  garments: GarmentItem[];
  size?: OutfitCollageSize;
  className?: string;
  emptyState?: ReactNode;
}

const RADIUS_CLASS: Record<OutfitCollageSize, string> = {
  sm: 'rounded-xl',
  md: 'rounded-2xl',
  lg: 'rounded-3xl',
};

function CollageLayer({
  layer,
  size,
}: {
  layer: CollageLayerItem;
  size: OutfitCollageSize;
}) {
  const cutout = useTransparentCutout(layer.garment);
  const clipPath = layer.clipInset
    ? `inset(${layer.clipInset[0]}% ${layer.clipInset[1]}% ${layer.clipInset[2]}% ${layer.clipInset[3]}%)`
    : undefined;

  // Align single centered garments (not split left/right multi-top layers) along their
  // true horizontal center-of-mass so tops sit dead-center above trousers.
  const canCentroidAlign =
    cutout?.isTransparent &&
    !layer.clipInset &&
    (layer.slot === 'outerwear' ||
      layer.slot === 'mid_layers' ||
      layer.slot === 'base_top' ||
      layer.slot === 'bottom' ||
      layer.slot === 'dress' ||
      layer.slot === 'shoes');
  const shiftPct = canCentroidAlign
    ? Math.max(-12, Math.min(12, (0.5 - cutout.centroidX) * 100))
    : 0;

  return (
    <div
      style={{
        left: `${layer.x}%`,
        top: `${layer.y}%`,
        width: `${layer.width}%`,
        height: `${layer.height}%`,
        zIndex: layer.zIndex,
        clipPath,
        WebkitClipPath: clipPath,
      }}
      className="absolute pointer-events-none select-none flex items-center justify-center"
    >
      {cutout ? (
        cutout.isTransparent ? (
          <img
            src={cutout.url}
            alt={layer.garment.name}
            draggable={false}
            style={shiftPct !== 0 ? { transform: `translateX(${shiftPct.toFixed(2)}%)` } : undefined}
            className={`w-full h-full object-contain ${
              size === 'sm'
                ? 'drop-shadow-[0_2px_4px_rgba(37,35,30,0.08)]'
                : 'drop-shadow-[0_4px_8px_rgba(37,35,30,0.09)]'
            }`}
          />
        ) : (
          <div className="w-[88%] h-[88%] rounded-xl overflow-hidden border border-[#E3DBD0] bg-[#FAF7F2] shadow-xs">
            <img
              src={cutout.url}
              alt={layer.garment.name}
              draggable={false}
              className="w-full h-full object-cover"
            />
          </div>
        )
      ) : (
        <div
          className="w-10 h-10 rounded-full bg-[#E6DED2]/70 animate-pulse"
          aria-hidden="true"
        />
      )}
    </div>
  );
}

/**
 * Reusable 2D Split-Layer "paper-doll" lookbook collage card on warm soft sand (#F2ECE3).
 * Uses true client-side transparent cutouts cached in an LRU store ($0 AI cost).
 */
export function OutfitCollage({
  garments,
  size = 'md',
  className = '',
  emptyState,
}: OutfitCollageProps) {
  const layout = computeCollageLayout(garments);

  return (
    <div
      className={`relative isolate z-0 shrink-0 w-full aspect-[3/4] bg-[#F2ECE3] border border-[#E3DBD0] overflow-hidden ${RADIUS_CLASS[size]} ${className}`}
    >
      {layout.layers.length === 0 ? (
        <div className="w-full h-full flex flex-col items-center justify-center text-center p-4 text-[#5E584F]">
          {emptyState ?? (
            <>
              <Shirt className="w-7 h-7 opacity-50 mb-1.5" />
              <span className="text-xs">No pieces selected</span>
            </>
          )}
        </div>
      ) : (
        <>
          {layout.layers.map((layer) => (
            <CollageLayer
              key={`${layer.slot}-${layer.garment.id}`}
              layer={layer}
              size={size}
            />
          ))}

          {layout.seams.map((seam, idx) => (
            <div
              key={`seam-${idx}`}
              style={{
                left: `${seam.x}%`,
                top: `${seam.y}%`,
                height: `${seam.height}%`,
              }}
              className="absolute w-px -translate-x-1/2 bg-[#25231E]/18 pointer-events-none z-40"
              aria-hidden="true"
            />
          ))}
        </>
      )}
    </div>
  );
}
