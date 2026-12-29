import React, { useState } from 'react';
import {
  Briefcase,
  Car,
  Clock,
  Cpu,
  Home,
  Shirt,
  Utensils,
} from 'lucide-react';
import { NICHE_MAP } from '../data/niches';
import { NicheId } from '../types';
import { formatCountdownShort, isUrgentOffer } from '../utils/format';

export const NICHE_ICONS: Record<NicheId, React.ComponentType<{ className?: string }>> = {
  tecnologia: Cpu,
  comida: Utensils,
  moda: Shirt,
  vehiculos: Car,
  servicios: Briefcase,
  hogar: Home,
};

const STUDIO_ANGLES = [
  '135deg',
  '155deg',
  '120deg',
  '165deg',
  '210deg',
  '190deg',
];

const STUDIO_GLOW_POS = [
  '78% 22%',
  '22% 28%',
  '72% 35%',
  '30% 18%',
  '82% 30%',
  '18% 40%',
];

interface OfferVisualProps {
  imageUrl?: string;
  title: string;
  niche: NicheId;
  visualSeed: number;
  visualTag?: string;
  advertiserName: string;
  msRemaining: number;
  discountPercent?: number | null;
  aspectClass?: string;
  showTimer?: boolean;
  isFeatured?: boolean;
}

export const OfferVisual: React.FC<OfferVisualProps> = ({
  imageUrl,
  title,
  niche,
  visualSeed,
  visualTag,
  advertiserName,
  msRemaining,
  discountPercent,
  aspectClass = 'aspect-[4/3]',
  showTimer = true,
  isFeatured = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const nicheMeta = NICHE_MAP[niche];
  const Icon = NICHE_ICONS[niche];

  const showImage = Boolean(imageUrl) && !imgFailed;
  const urgent = isUrgentOffer(msRemaining);
  const expired = msRemaining <= 0;
  const angle = STUDIO_ANGLES[Math.abs(visualSeed) % STUDIO_ANGLES.length];
  const glowPos = STUDIO_GLOW_POS[Math.abs(visualSeed * 3) % STUDIO_GLOW_POS.length];
  const patternIndex = Math.abs(visualSeed) % 3;

  const initials = advertiserName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#171A22] ${aspectClass}`}
    >
      {showImage ? (
        <img
          src={imageUrl}
          alt={title}
          referrerPolicy="no-referrer"
          loading={isFeatured ? 'eager' : 'lazy'}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      ) : (
        <div
          className="relative flex h-full w-full flex-col justify-between p-4 transition-transform duration-300 ease-out group-hover:scale-[1.02]"
          style={{
            background: `radial-gradient(circle at ${glowPos}, ${nicheMeta.tintHex}2E 0%, transparent 58%), linear-gradient(${angle}, #1C202A 0%, #111319 65%, #0D0F14 100%)`,
          }}
        >
          {/* Subtle architectural line pattern */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
            xmlns="http://www.w3.org/2000/svg"
          >
            {patternIndex === 0 && (
              <>
                <circle cx="82%" cy="28%" r="72" fill="none" stroke="white" strokeWidth="1" />
                <circle cx="82%" cy="28%" r="112" fill="none" stroke="white" strokeWidth="1" />
              </>
            )}
            {patternIndex === 1 && (
              <>
                <line x1="0" y1="70%" x2="100%" y2="25%" stroke="white" strokeWidth="1" />
                <line x1="0" y1="88%" x2="100%" y2="43%" stroke="white" strokeWidth="1" />
              </>
            )}
            {patternIndex === 2 && (
              <>
                <rect x="64%" y="12%" width="96" height="96" rx="14" fill="none" stroke="white" strokeWidth="1" transform="rotate(14 190 60)" />
                <rect x="70%" y="22%" width="68" height="68" rx="10" fill="none" stroke="white" strokeWidth="1" transform="rotate(14 190 60)" />
              </>
            )}
          </svg>

          {/* Quiet top row inside studio tile */}
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-medium tracking-wide text-zinc-400">
              {visualTag || nicheMeta.shortLabel}
            </span>
            <span className="font-mono text-[11px] font-medium text-zinc-500">
              {initials || 'P24'}
            </span>
          </div>

          {/* Center domain icon anchor */}
          <div className="relative z-10 my-auto flex items-center justify-center">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-black/25 backdrop-blur-sm"
              style={{
                boxShadow: `0 12px 32px -12px ${nicheMeta.tintHex}55`,
              }}
            >
              <Icon className="h-7 w-7 text-zinc-100" />
            </div>
          </div>

          {/* Spacer for bottom scrim timer */}
          <div className="h-5" />
        </div>
      )}

      {/* Measured contrast scrim for timer legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/45 to-transparent"
      />

      {/* Quiet discount figure in top-right when available */}
      {discountPercent && (
        <div className="pointer-events-none absolute top-3 right-3 rounded-md bg-black/75 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-white backdrop-blur-sm">
          -{discountPercent}%
        </div>
      )}

      {/* Countdown timer overlay */}
      {showTimer && (
        <div className="absolute inset-x-3 bottom-2.5 flex items-center justify-between gap-2">
          <div
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs font-semibold tabular-nums backdrop-blur-sm ${
              expired
                ? 'bg-zinc-900/85 text-zinc-400'
                : urgent
                  ? 'bg-[#FF5A1F] text-white'
                  : 'bg-black/75 text-zinc-100'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">
              {expired ? 'Expirada' : `Expira en ${formatCountdownShort(msRemaining)}`}
            </span>
          </div>
          {showImage && (
            <span className="hidden text-[11px] font-medium text-white/80 drop-shadow sm:inline">
              Destacada
            </span>
          )}
        </div>
      )}
    </div>
  );
};
