import { useEffect, useId, useState } from 'react';
import type {
  ClothingCategory,
  CutLength,
  FabricTexture,
} from '../../types/wardrobe';
import { renderTintedTemplateDataUrl } from '../../services/image/recolorTemplate';

interface GapGarmentPreviewProps {
  gapId: string;
  visualTemplateKey?: string;
  category: ClothingCategory;
  subcategory: string;
  recommendedCut: CutLength;
  recommendedTexture: FabricTexture;
  hex: string;
  alt: string;
  className?: string;
  hideSwatchDot?: boolean;
}

function shadeHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '#888888';
  const r = Math.max(0, Math.min(255, ((num >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (num & 255) + amount));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

type SilhouetteKind =
  | 'overcoat'
  | 'leather_jacket'
  | 'blazer'
  | 'sweater'
  | 'shirt'
  | 'tshirt'
  | 'trousers'
  | 'skirt'
  | 'dress'
  | 'loafer'
  | 'sneaker'
  | 'tote'
  | 'belt'
  | 'scarf';

function pickSilhouette(category: ClothingCategory, subcategory: string): SilhouetteKind {
  const sub = subcategory.toLowerCase();
  if (category === 'outerwear') {
    if (sub.includes('leather') || sub.includes('bomber') || sub.includes('denim jacket')) {
      return 'leather_jacket';
    }
    return 'overcoat';
  }
  if (category === 'mid_layers') {
    if (sub.includes('blazer') || sub.includes('suit jacket') || sub.includes('waistcoat')) {
      return 'blazer';
    }
    return 'sweater';
  }
  if (category === 'shirts') return 'shirt';
  if (category === 'tshirts_tops') return 'tshirt';
  if (category === 'dresses') return 'dress';
  if (category === 'shorts_skirts' && (sub.includes('skirt') || sub.includes('skort'))) {
    return 'skirt';
  }
  if (category === 'pants' || category === 'shorts_skirts') return 'trousers';
  if (category === 'shoes') {
    if (sub.includes('sneaker')) return 'sneaker';
    return 'loafer';
  }
  if (category === 'bags') return 'tote';
  if (category === 'accessories') {
    if (sub.includes('belt')) return 'belt';
    if (sub.includes('scarf')) return 'scarf';
  }
  return 'sweater';
}

export function GapGarmentPreview({
  gapId,
  visualTemplateKey,
  category,
  subcategory,
  recommendedCut,
  recommendedTexture,
  hex,
  alt,
  className = 'w-28 h-28 sm:w-32 sm:h-32 rounded-2xl border border-[#E5E0D7] shrink-0',
  hideSwatchDot = false,
}: GapGarmentPreviewProps) {
  const gradId = useId().replace(/:/g, '');
  const templateKey = visualTemplateKey ?? gapId.replace(/^gap-/, '');
  const isSvgOnly = templateKey.startsWith('svg-');
  const [tintedUrl, setTintedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (isSvgOnly) {
      setTintedUrl(null);
      return;
    }
    let active = true;
    setTintedUrl(null);
    renderTintedTemplateDataUrl(templateKey, hex, '#F2ECE3')
      .then((url) => {
        if (active) setTintedUrl(url);
      })
      .catch(() => {
        if (active) setTintedUrl(null);
      });
    return () => {
      active = false;
    };
  }, [templateKey, hex, isSvgOnly]);

  const kind = pickSilhouette(category, subcategory);
  const dark = shadeHex(hex, -28);
  const light = shadeHex(hex, 22);
  const stroke = shadeHex(hex, -44);

  const sub = subcategory.toLowerCase();
  const isDenim = recommendedTexture === 'denim' || sub.includes('jean');
  const isChunky = recommendedTexture === 'chunky_knit';
  const isLeather = recommendedTexture === 'leather_suede';

  return (
    <div
      className={`relative bg-[#F2ECE3] overflow-hidden flex items-center justify-center ${className}`}
      title={alt}
      aria-label={alt}
    >
      {tintedUrl ? (
        <img
          src={tintedUrl}
          alt={alt}
          className="w-full h-full object-contain p-1"
          loading="lazy"
        />
      ) : (
      <svg
        viewBox="0 0 160 160"
        className="w-full h-full drop-shadow-[0_6px_8px_rgba(31,29,26,0.16)]"
        role="img"
        aria-label={alt}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={light} />
            <stop offset="55%" stopColor={hex} />
            <stop offset="100%" stopColor={dark} />
          </linearGradient>
        </defs>

        {kind === 'overcoat' && (
          <g>
            <path
              d="M62 20 L80 42 L98 20 L118 32 L134 94 L118 99 L110 64 L115 142 L45 142 L50 64 L42 99 L26 94 L42 32 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M62 20 L80 54 L66 62 L56 38 Z" fill={dark} fillOpacity="0.45" />
            <path d="M98 20 L80 54 L94 62 L104 38 Z" fill={dark} fillOpacity="0.45" />
            {[70, 89, 108].map((y) => (
              <g key={y} fill="#2B2822" opacity="0.85">
                <circle cx="72" cy={y} r="2.2" />
                <circle cx="88" cy={y} r="2.2" />
              </g>
            ))}
          </g>
        )}

        {kind === 'leather_jacket' && (
          <g>
            <path
              d="M60 28 L80 44 L100 28 L120 40 L138 96 L122 102 L112 68 L110 126 L50 126 L48 68 L38 102 L22 96 L40 40 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            {/* Lapels */}
            <path d="M60 28 L76 58 L58 66 L50 42 Z" fill={light} fillOpacity={isLeather ? '0.28' : '0.18'} stroke={stroke} strokeWidth="0.9" />
            <path d="M100 28 L84 58 L102 66 L110 42 Z" fill={light} fillOpacity={isLeather ? '0.28' : '0.18'} stroke={stroke} strokeWidth="0.9" />
            {/* Zipper */}
            <line x1="80" y1="48" x2="80" y2="124" stroke="#B7B2A8" strokeWidth="1.6" strokeDasharray="2 1.5" />
            {isLeather && (
              <path d="M44 46 L52 92" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="3" strokeLinecap="round" />
            )}
          </g>
        )}

        {kind === 'blazer' && (
          <g>
            <path
              d="M62 26 L80 56 L98 26 L118 38 L134 102 L118 106 L110 68 L112 134 L48 134 L50 68 L42 106 L26 102 L42 38 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M62 26 L80 72 L64 78 L54 44 Z" fill={dark} fillOpacity="0.4" stroke={stroke} strokeWidth="0.8" />
            <path d="M98 26 L80 72 L96 78 L106 44 Z" fill={dark} fillOpacity="0.4" stroke={stroke} strokeWidth="0.8" />
            <circle cx="80" cy="86" r="2.5" fill="#2B2822" />
            <circle cx="80" cy="100" r="2.5" fill="#2B2822" />
          </g>
        )}

        {kind === 'sweater' && (
          <g>
            <path
              d="M58 32 Q80 42 102 32 L122 42 L138 86 L122 92 L112 64 L112 128 L48 128 L48 64 L38 92 L22 86 L38 42 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <line x1="49" y1="120" x2="111" y2="120" stroke={stroke} strokeOpacity="0.45" strokeWidth="1.4" />
            {isChunky && (
              <g stroke="#000000" strokeOpacity="0.1" strokeWidth="1.2">
                {[52, 66, 80, 94, 108].map((y) => (
                  <line key={y} x1="50" y1={y} x2="110" y2={y} />
                ))}
              </g>
            )}
          </g>
        )}

        {kind === 'shirt' && (
          <g>
            <path
              d="M64 26 L80 34 L96 26 L118 38 L136 86 L120 92 L110 64 L108 132 L52 132 L50 64 L40 92 L24 86 L42 38 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M64 26 L80 36 L68 48 Z" fill={dark} fillOpacity="0.28" stroke={stroke} strokeWidth="1" />
            <path d="M96 26 L80 36 L92 48 Z" fill={dark} fillOpacity="0.28" stroke={stroke} strokeWidth="1" />
            <line x1="80" y1="36" x2="80" y2="131" stroke={stroke} strokeOpacity="0.5" strokeWidth="1.1" />
            {[50, 66, 82, 98, 114].map((y) => (
              <circle key={y} cx="80" cy={y} r="1.6" fill="#E9E4DC" stroke={stroke} strokeWidth="0.6" />
            ))}
          </g>
        )}

        {kind === 'tshirt' && (
          <g>
            <path
              d="M60 32 Q80 44 100 32 L122 44 L134 68 L114 78 L108 62 L108 128 L52 128 L52 62 L46 78 L26 68 L38 44 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M60 32 Q80 46 100 32" fill="none" stroke={stroke} strokeWidth="2" strokeOpacity="0.55" />
          </g>
        )}

        {kind === 'trousers' && (() => {
          const outerLeft = recommendedCut === 'wide_leg' ? 42 : recommendedCut === 'slim' || recommendedCut === 'tapered' ? 56 : 50;
          const outerRight = 160 - outerLeft;
          return (
            <g>
              <path
                d={`M54 22 L106 22 L${outerRight} 140 L88 140 L80 62 L72 140 L${outerLeft} 140 Z`}
                fill={`url(#${gradId})`}
                stroke={stroke}
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
              <line x1="54" y1="32" x2="106" y2="32" stroke={stroke} strokeWidth="1.4" />
              {isDenim ? (
                <line x1="80" y1="32" x2="80" y2="56" stroke="#C9A86A" strokeWidth="1.3" strokeOpacity="0.7" />
              ) : (
                <g stroke="#FFFFFF" strokeOpacity="0.18" strokeWidth="1">
                  <line x1="66" y1="40" x2={(outerLeft + 72) / 2} y2="136" />
                  <line x1="94" y1="40" x2={(outerRight + 88) / 2} y2="136" />
                </g>
              )}
            </g>
          );
        })()}

        {kind === 'loafer' && (
          <g>
            <path
              d="M24 88 Q32 66 54 64 L74 72 Q92 80 122 84 Q142 87 142 100 Q140 108 124 108 L28 108 Q22 104 24 88 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.5"
            />
            <rect x="26" y="106" width="114" height="6" rx="2" fill="#2A211B" />
            <rect x="26" y="110" width="28" height="6" rx="1.5" fill="#2A211B" />
            <rect x="74" y="76" width="18" height="16" rx="3" fill={dark} fillOpacity="0.55" stroke={stroke} strokeWidth="1" />
          </g>
        )}

        {kind === 'sneaker' && (
          <g>
            <path
              d="M26 88 L36 62 L56 72 Q82 78 122 84 Q140 88 140 100 L26 100 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <rect x="24" y="99" width="118" height="12" rx="4" fill="#F8F7F4" stroke="#D8D2C8" strokeWidth="1.2" />
            <path d="M64 76 L88 84" stroke="#FFFFFF" strokeOpacity="0.7" strokeWidth="2.5" strokeLinecap="round" />
          </g>
        )}

        {kind === 'tote' && (
          <g>
            <path
              d="M58 58 C58 24, 102 24, 102 58"
              fill="none"
              stroke={dark}
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path
              d="M40 56 L120 56 L112 132 L48 132 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <circle cx="80" cy="66" r="2.2" fill="#C9A86A" />
          </g>
        )}

        {kind === 'skirt' && (
          <g>
            <path
              d="M54 28 L106 28 L124 134 L36 134 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <rect x="53" y="25" width="54" height="8" rx="2" fill={dark} fillOpacity="0.35" stroke={stroke} strokeWidth="1" />
            {recommendedCut === 'pleated' && (
              <g stroke={stroke} strokeOpacity="0.28" strokeWidth="1">
                <line x1="65" y1="34" x2="54" y2="132" />
                <line x1="80" y1="34" x2="80" y2="132" />
                <line x1="95" y1="34" x2="106" y2="132" />
              </g>
            )}
          </g>
        )}

        {kind === 'dress' && (
          <g>
            <path
              d="M60 20 L68 42 L92 42 L100 20 L108 24 L98 64 L118 140 L42 140 L62 64 L52 24 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <line x1="61" y1="64" x2="99" y2="64" stroke={stroke} strokeOpacity="0.45" strokeWidth="1.4" />
          </g>
        )}

        {kind === 'belt' && (
          <g>
            <ellipse cx="80" cy="82" rx="50" ry="22" fill="none" stroke={`url(#${gradId})`} strokeWidth="12" />
            <ellipse cx="80" cy="82" rx="50" ry="22" fill="none" stroke={stroke} strokeWidth="1.2" opacity="0.55" />
            <rect x="70" y="96" width="20" height="16" rx="3" fill="none" stroke="#B7A98B" strokeWidth="3.5" />
          </g>
        )}

        {kind === 'scarf' && (
          <g>
            <path
              d="M46 38 Q80 24 114 38 Q124 58 106 68 L98 136 L76 136 L82 72 L62 72 L56 126 L36 126 L44 64 Q36 52 46 38 Z"
              fill={`url(#${gradId})`}
              stroke={stroke}
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            <path d="M46 64 Q80 78 110 62" fill="none" stroke={dark} strokeOpacity="0.3" strokeWidth="2" />
          </g>
        )}
      </svg>
      )}

      {/* Tiny swatch dot for exact palette color reference */}
      {!hideSwatchDot && (
        <span
          className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 rounded-full border border-black/15 shadow-xs"
          style={{ backgroundColor: hex }}
          title={hex}
        />
      )}
    </div>
  );
}
