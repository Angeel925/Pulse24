import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import { NICHE_MAP } from '../data/niches';
import { Offer } from '../types';
import {
  buildContactUrl,
  formatCountdownFull,
  formatPrice,
  getDiscountPercent,
  isUrgentOffer,
  shareOffer,
} from '../utils/format';
import { OfferVisual } from './OfferVisual';

interface OfferDetailModalProps {
  offer: Offer | null;
  now: number;
  onClose: () => void;
}

export const OfferDetailModal: React.FC<OfferDetailModalProps> = ({
  offer,
  now,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [offer?.id]);

  useEffect(() => {
    if (!offer) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [offer, onClose]);

  if (!offer) return null;

  const nicheMeta = NICHE_MAP[offer.niche];
  const msRemaining =
    offer.status === 'active' && offer.expiresAt !== null
      ? Math.max(0, offer.expiresAt - now)
      : 0;
  const urgent = offer.status === 'active' && isUrgentOffer(msRemaining);
  const isPendingPayment = offer.status === 'pending_payment';
  const isHidden = offer.status === 'hidden';
  const expired =
    offer.status === 'expired' || (offer.status === 'active' && msRemaining <= 0);
  const isQueued = offer.status === 'queued';
  const discount = getDiscountPercent(offer.price, offer.originalPrice);
  const contactUrl = buildContactUrl(offer);
  const isWhatsapp = /wa\.me\/|api\.whatsapp\.com/i.test(offer.whatsappLink);

  const handleShare = async () => {
    const outcome = await shareOffer(offer);
    if (outcome === 'copied') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offer-modal-title"
      onClick={onClose}
    >
      <div
        className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-[#242834] bg-[#13151B] shadow-2xl sm:max-w-xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag affordance */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <div className="h-1.5 w-10 rounded-full bg-zinc-700" />
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar detalle"
          className="absolute top-3.5 right-3.5 z-20 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-black/70 text-zinc-200 backdrop-blur-sm transition-colors hover:bg-black hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <OfferVisual
          imageUrl={offer.imageUrl}
          title={offer.title}
          niche={offer.niche}
          visualSeed={offer.visualSeed}
          visualTag={offer.visualTag}
          advertiserName={offer.advertiserName}
          msRemaining={msRemaining}
          discountPercent={discount}
          aspectClass="aspect-[16/10]"
          showTimer={false}
          isFeatured
        />

        <div className="p-5 sm:p-6">
          {/* Unboxed metadata row */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-400">
            <span className="font-semibold text-zinc-200">{nicheMeta.label}</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>Publicado por {offer.advertiserName}</span>
            {offer.isUserCreated && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span
                  className={
                    isPendingPayment
                      ? 'text-amber-300'
                      : isHidden
                        ? 'text-[#FF5A1F]'
                        : isQueued
                          ? 'text-amber-300'
                          : expired
                            ? 'text-zinc-500'
                            : 'text-[#FF5A1F]'
                  }
                >
                  {isPendingPayment
                    ? 'Pendiente de pago · Sin cupo ocupado'
                    : isHidden
                      ? 'Oculto por moderación'
                      : isQueued
                        ? 'En cola'
                        : expired
                          ? 'Finalizado'
                          : 'Activo'}
                </span>
              </>
            )}
          </div>

          <h2
            id="offer-modal-title"
            className="mt-2 font-display text-2xl leading-tight font-bold text-white"
          >
            {offer.title}
          </h2>

          <p className="mt-3 text-[15px] leading-relaxed text-zinc-300">
            {offer.description}
          </p>

          {/* Price + Live countdown strip */}
          <div className="mt-6 flex flex-col gap-4 border-y border-[#242834] py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="block text-xs text-zinc-400">Precio de la oferta</span>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-bold tracking-tight text-white tabular-nums">
                  {formatPrice(offer.price, offer.currency)}
                </span>
                {offer.originalPrice && offer.originalPrice > offer.price && (
                  <span className="font-mono text-sm text-zinc-500 line-through tabular-nums">
                    {formatPrice(offer.originalPrice, offer.currency)}
                  </span>
                )}
              </div>
            </div>

            <div className="sm:text-right">
              <span className="block text-xs text-zinc-400">
                {isPendingPayment
                  ? 'Estado de reserva'
                  : isQueued
                    ? 'Fecha programada'
                    : expired
                      ? 'Estado'
                      : 'Tiempo restante'}
              </span>
              <div
                className={`mt-1 inline-flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums ${
                  isPendingPayment
                    ? 'text-amber-300'
                    : isQueued
                      ? 'text-amber-300'
                      : expired
                        ? 'text-zinc-500'
                        : urgent
                          ? 'text-[#FF5A1F]'
                          : 'text-zinc-100'
                }`}
              >
                <Clock className="h-4 w-4 shrink-0" />
                <span>
                  {isPendingPayment
                    ? 'Sin cupo ocupado'
                    : isHidden
                      ? 'Oculto del feed'
                      : isQueued
                        ? offer.scheduledDate
                        : expired
                          ? 'Finalizado'
                          : formatCountdownFull(msRemaining)}
                </span>
              </div>
            </div>
          </div>

          {/* Primary actions */}
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <a
              href={contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#15803D]"
            >
              {isWhatsapp ? (
                <MessageCircle className="h-4 w-4 shrink-0" />
              ) : (
                <ExternalLink className="h-4 w-4 shrink-0" />
              )}
              <span>{isWhatsapp ? 'Contactar por WhatsApp' : 'Abrir enlace de contacto'}</span>
            </a>

            <button
              type="button"
              onClick={handleShare}
              className="flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#242834] bg-[#1A1D26] px-5 py-3 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white whitespace-nowrap"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />}
              <span>{copied ? 'Copiado' : 'Compartir'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
