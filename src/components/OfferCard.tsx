import React, { useState } from 'react';
import { Check, ExternalLink, MessageCircle, Share2 } from 'lucide-react';
import { NICHE_MAP } from '../data/niches';
import { Offer } from '../types';
import {
  buildContactUrl,
  formatPrice,
  getDiscountPercent,
  shareOffer,
} from '../utils/format';
import { OfferVisual } from './OfferVisual';

interface OfferCardProps {
  offer: Offer;
  now: number;
  onSelect: (offer: Offer) => void;
  isFeatured?: boolean;
}

export const OfferCard: React.FC<OfferCardProps> = ({
  offer,
  now,
  onSelect,
  isFeatured = false,
}) => {
  const [copied, setCopied] = useState(false);
  const nicheMeta = NICHE_MAP[offer.niche];
  const msRemaining = offer.expiresAt !== null ? Math.max(0, offer.expiresAt - now) : 0;
  const discount = getDiscountPercent(offer.price, offer.originalPrice);
  const contactUrl = buildContactUrl(offer);
  const isWhatsapp = /wa\.me\/|api\.whatsapp\.com/i.test(offer.whatsappLink);

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const outcome = await shareOffer(offer);
    if (outcome === 'copied') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <article
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B] transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-[#343A4B]"
    >
      <button
        type="button"
        onClick={() => onSelect(offer)}
        className="block w-full cursor-pointer text-left focus-visible:outline-offset-[-2px]"
        aria-label={`Ver detalles de ${offer.title}`}
      >
        <OfferVisual
          imageUrl={offer.imageUrl}
          title={offer.title}
          niche={offer.niche}
          visualSeed={offer.visualSeed}
          visualTag={offer.visualTag}
          advertiserName={offer.advertiserName}
          msRemaining={msRemaining}
          discountPercent={discount}
          isFeatured={isFeatured}
        />
      </button>

      <div className="flex flex-1 flex-col p-4">
        {/* Quiet unboxed metadata line */}
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-zinc-400">
          <span className="shrink-0 font-medium text-zinc-300">{nicheMeta.shortLabel}</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className="truncate">{offer.advertiserName}</span>
        </div>

        <button
          type="button"
          onClick={() => onSelect(offer)}
          className="mt-2 cursor-pointer text-left focus-visible:outline-offset-2"
        >
          <h3 className="line-clamp-2 font-display text-[17px] leading-snug font-semibold text-zinc-100 transition-colors group-hover:text-white">
            {offer.title}
          </h3>
        </button>

        {/* Price baseline aligned at bottom */}
        <div className="mt-auto pt-4">
          <div className="flex items-baseline gap-2.5">
            <span className="font-display text-2xl font-bold tracking-tight text-white tabular-nums">
              {formatPrice(offer.price, offer.currency)}
            </span>
            {offer.originalPrice && offer.originalPrice > offer.price && (
              <span className="font-mono text-xs text-zinc-500 line-through tabular-nums">
                {formatPrice(offer.originalPrice, offer.currency)}
              </span>
            )}
          </div>

          <div className="mt-3.5 flex items-center gap-2">
            <a
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1E222D] px-4 py-2 text-sm font-semibold text-zinc-100 transition-colors duration-150 hover:bg-[#16A34A] hover:text-white whitespace-nowrap"
            >
              {isWhatsapp ? (
                <MessageCircle className="h-4 w-4 shrink-0" />
              ) : (
                <ExternalLink className="h-4 w-4 shrink-0" />
              )}
              <span>{isWhatsapp ? 'WhatsApp' : 'Ver enlace'}</span>
            </a>

            <button
              type="button"
              onClick={() => onSelect(offer)}
              className="flex min-h-[42px] cursor-pointer items-center justify-center rounded-xl border border-[#242834] px-3.5 text-sm font-medium text-zinc-300 transition-colors duration-150 hover:border-zinc-500 hover:text-white whitespace-nowrap"
            >
              Detalles
            </button>

            <button
              type="button"
              onClick={(e) => void handleShare(e)}
              aria-label={copied ? 'Enlace copiado' : `Compartir ${offer.title}`}
              title={copied ? 'Enlace copiado' : 'Compartir oferta'}
              className={`flex h-[42px] w-[42px] shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors duration-150 ${
                copied
                  ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-400'
                  : 'border-[#242834] text-zinc-400 hover:border-zinc-500 hover:text-white'
              }`}
            >
              {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
