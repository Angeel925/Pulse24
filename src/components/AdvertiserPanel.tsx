import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  ImagePlus,
  Link2,
  Loader2,
  LogOut,
  MailCheck,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NICHE_MAP, NICHES } from '../data/niches';
import {
  CreateDraftResult,
  NewOfferPayload,
  PublishResult,
} from '../hooks/useMarketplace';
import { activePaymentGateway } from '../services/paymentGateway';
import { AdminLifecycleCard } from './AdminLifecycleCard';
import {
  AdvertiserState,
  COOLDOWN_DURATION_MS,
  CurrencyCode,
  MAX_OFFERS_PER_NICHE,
  NicheId,
  OFFER_DURATION_MS,
  Offer,
  OfferStatus,
  PaymentIntent,
  ScheduleSlotPreview,
} from '../types';
import {
  compressImageFile,
  formatCooldownLabel,
  formatCountdownFull,
  formatCountdownShort,
  formatDateKeySpanish,
  formatPrice,
  formatUnlockDate,
  getDiscountPercent,
  isValidImageUrl,
  normalizeWhatsappLink,
} from '../utils/format';
import { AuthForm } from './AuthModal';
import { OfferVisual } from './OfferVisual';

interface AdvertiserPanelProps {
  now: number;
  adFeeAmount: number;
  priceByNiche: Record<NicheId, number>;
  advertiser: AdvertiserState;
  loadingProfile: boolean;
  profileReady: boolean;
  profileError: string | null;
  onRetryLoadProfile: () => void;
  countByNiche: Record<NicheId, number>;
  queuedByNiche: Record<NicheId, number>;
  nextSlotByNiche: Record<NicheId, ScheduleSlotPreview>;
  myOffers: Offer[];
  myPayments: PaymentIntent[];
  cooldownRemainingMs: number;
  isOnCooldown: boolean;
  defaultNiche: NicheId;
  fetchSchedulePreview: (niche: NicheId) => Promise<ScheduleSlotPreview>;
  onCreatePaidDraft: (
    payload: Omit<NewOfferPayload, 'payment'>,
  ) => Promise<CreateDraftResult>;
  onCompleteDraftPayment: (offer: Offer) => Promise<PublishResult>;
  onPublish: (payload: NewOfferPayload) => Promise<PublishResult>;
  onDeleteOffer: (offer: Offer) => Promise<void>;
  onViewOffer: (offer: Offer) => void;
  onGoToNiche: (niche: NicheId) => void;
}

type PanelTab = 'publish' | 'my_ads';
type ImageSourceMode = 'url' | 'upload';
type MyAdsFilter = 'all' | OfferStatus;

export const AdvertiserPanel: React.FC<AdvertiserPanelProps> = ({
  now,
  adFeeAmount,
  priceByNiche,
  advertiser,
  loadingProfile,
  profileReady,
  profileError,
  onRetryLoadProfile,
  countByNiche,
  queuedByNiche,
  nextSlotByNiche,
  myOffers,
  myPayments,
  cooldownRemainingMs,
  isOnCooldown,
  defaultNiche,
  fetchSchedulePreview,
  onCreatePaidDraft,
  onCompleteDraftPayment,
  onPublish,
  onDeleteOffer,
  onViewOffer,
  onGoToNiche,
}) => {
  const {
    user,
    resendVerificationEmail,
    refreshVerificationState,
    signOutUser,
  } = useAuth();

  const titleInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<PanelTab>('publish');
  const [myAdsFilter, setMyAdsFilter] = useState<MyAdsFilter>('all');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const [niche, setNiche] = useState<NicheId>(defaultNiche);
  const [advertiserName, setAdvertiserName] = useState(
    advertiser.defaultAdvertiserName || '',
  );
  const [whatsappInput, setWhatsappInput] = useState(advertiser.defaultWhatsapp || '');
  const [imageMode, setImageMode] = useState<ImageSourceMode>('url');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadedImage, setUploadedImage] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);

  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);
  const [checkingVerification, setCheckingVerification] = useState(false);

  const [livePreview, setLivePreview] = useState<ScheduleSlotPreview>(
    nextSlotByNiche[defaultNiche],
  );
  const [previewLoading, setPreviewLoading] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingPayload, setPendingPayload] = useState<NewOfferPayload | null>(null);
  const [confirmSlot, setConfirmSlot] = useState<ScheduleSlotPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [paymentSummaryDraft, setPaymentSummaryDraft] = useState<{
    offer: Offer;
    slot: ScheduleSlotPreview;
  } | null>(null);
  const [processingPayment, setProcessingPayment] = useState(false);
  const [discardingDraft, setDiscardingDraft] = useState(false);

  const [publishedBanner, setPublishedBanner] = useState<{
    niche: NicheId;
    slot: ScheduleSlotPreview;
    billingType: 'free' | 'paid';
  } | null>(null);

  useEffect(() => {
    if (advertiser.defaultAdvertiserName && !advertiserName) {
      setAdvertiserName(advertiser.defaultAdvertiserName);
    }
    if (advertiser.defaultWhatsapp && !whatsappInput) {
      setWhatsappInput(advertiser.defaultWhatsapp);
    }
  }, [advertiser.defaultAdvertiserName, advertiser.defaultWhatsapp]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setPreviewLoading(true);
    void fetchSchedulePreview(niche).then((preview) => {
      if (!active) return;
      setLivePreview(preview);
      setPreviewLoading(false);
    });
    return () => {
      active = false;
    };
  }, [niche, user, fetchSchedulePreview]);

  // If advertiser is not authenticated, show real Firebase Auth gate (buyers stay unauthenticated)
  if (!user) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-[#242834] bg-[#13151B] p-6 sm:p-7">
        <AuthForm />
      </div>
    );
  }

  const emailVerified = Boolean(user.emailVerified);
  const activeImage = imageMode === 'upload' ? uploadedImage : imageUrl.trim();
  const validPreviewImage =
    activeImage && isValidImageUrl(activeImage) ? activeImage : undefined;

  const currentSlotPreview = livePreview ?? nextSlotByNiche[niche];
  const requiresPayment = advertiser.hasUsedFreeAd;
  const isSuspended = advertiser.suspended;
  const selectedNicheFee = priceByNiche[niche] ?? adFeeAmount;
  const draftPaymentRecord = paymentSummaryDraft
    ? myPayments.find((p) => p.id === paymentSummaryDraft.offer.paymentId)
    : undefined;
  const draftNicheFee = paymentSummaryDraft
    ? (draftPaymentRecord?.amount ??
        priceByNiche[paymentSummaryDraft.offer.niche] ??
        adFeeAmount)
    : selectedNicheFee;

  const cooldownProgress = isOnCooldown
    ? Math.min(
        100,
        Math.max(
          0,
          ((COOLDOWN_DURATION_MS - cooldownRemainingMs) / COOLDOWN_DURATION_MS) * 100,
        ),
      )
    : 100;

  const parsedPrice = Number(price);
  const parsedOriginalPrice = originalPrice.trim() ? Number(originalPrice) : undefined;
  const previewDiscount =
    Number.isFinite(parsedPrice) && parsedPrice > 0
      ? getDiscountPercent(parsedPrice, parsedOriginalPrice)
      : null;

  const pendingCountMine = myOffers.filter((o) => o.status === 'pending_payment').length;
  const queuedCountMine = myOffers.filter((o) => o.status === 'queued').length;
  const activeCountMine = myOffers.filter((o) => o.status === 'active').length;
  const expiredCountMine = myOffers.filter((o) => o.status === 'expired').length;

  const filteredMyOffers = myOffers.filter((offer) =>
    myAdsFilter === 'all' ? true : offer.status === myAdsFilter,
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setIsProcessingImage(true);
    try {
      const compressed = await compressImageFile(file, 720, 0.72);
      setUploadedImage(compressed);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'No se pudo cargar la imagen.',
      );
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleResendVerification = async () => {
    setVerificationMsg(null);
    try {
      await resendVerificationEmail();
      setVerificationMsg('Correo de verificación enviado. Revisa tu bandeja de entrada o spam.');
    } catch {
      setVerificationMsg('No pudimos reenviar el correo ahora. Espera un minuto e intenta de nuevo.');
    }
  };

  const handleCheckVerification = async () => {
    setCheckingVerification(true);
    setVerificationMsg(null);
    try {
      const verified = await refreshVerificationState();
      if (!verified) {
        setVerificationMsg('Aún aparece sin verificar. Abre el enlace del correo y vuelve a intentar.');
      }
    } finally {
      setCheckingVerification(false);
    }
  };

  const handlePrepareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setCheckoutError(null);
    setPublishedBanner(null);

    if (!emailVerified) {
      setFormError('Verifica tu correo electrónico antes de publicar ofertas.');
      return;
    }

    if (isSuspended) {
      setFormError('Tu cuenta se encuentra suspendida temporalmente y no puede publicar.');
      return;
    }

    if (isOnCooldown) {
      setFormError(
        `Enfriamiento activo. Podrás publicar en ${formatCooldownLabel(cooldownRemainingMs)}.`,
      );
      return;
    }

    if (title.trim().length < 5) {
      setFormError('Escribe un título claro de al menos 5 caracteres.');
      return;
    }

    if (description.trim().length < 12) {
      setFormError('Agrega una descripción corta de al menos 12 caracteres.');
      return;
    }

    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Ingresa un precio válido mayor a 0.');
      return;
    }

    if (
      parsedOriginalPrice !== undefined &&
      (!Number.isFinite(parsedOriginalPrice) || parsedOriginalPrice <= parsedPrice)
    ) {
      setFormError('El precio anterior debe ser mayor al precio de oferta.');
      return;
    }

    if (advertiserName.trim().length < 2) {
      setFormError('Indica el nombre de tu tienda o anunciante.');
      return;
    }

    const normalizedWa = normalizeWhatsappLink(whatsappInput);
    if (!normalizedWa) {
      setFormError('Ingresa un número de WhatsApp válido o un enlace completo (https://...).');
      return;
    }

    if (imageMode === 'url' && imageUrl.trim() && !isValidImageUrl(imageUrl)) {
      setFormError('La URL de la imagen debe comenzar con https:// o http://.');
      return;
    }

    const draftPayload: Omit<NewOfferPayload, 'payment'> = {
      title: title.trim(),
      description: description.trim(),
      price: parsedPrice,
      currency,
      originalPrice:
        parsedOriginalPrice && parsedOriginalPrice > parsedPrice
          ? parsedOriginalPrice
          : undefined,
      niche,
      advertiserName: advertiserName.trim(),
      whatsappLink: normalizedWa,
      imageUrl: validPreviewImage,
    };

    // 2nd+ ad: immediately create as 'pending_payment' draft (zero slot taken, no cooldown)
    // and open the dedicated Payment Summary Screen.
    if (requiresPayment) {
      setCreatingDraft(true);
      const draftRes = await onCreatePaidDraft(draftPayload);
      setCreatingDraft(false);

      if (!draftRes.ok || !draftRes.offer || !draftRes.slotPreview) {
        setFormError(draftRes.error ?? 'No se pudo preparar el borrador de pago.');
        return;
      }

      setTitle('');
      setDescription('');
      setPrice('');
      setOriginalPrice('');
      setImageUrl('');
      setUploadedImage('');
      if (fileInputRef.current) fileInputRef.current.value = '';

      setCheckoutError(null);
      setPaymentSummaryDraft({
        offer: draftRes.offer,
        slot: draftRes.slotPreview,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // 1st free ad: show slot confirmation modal
    const freshSlot = await fetchSchedulePreview(niche);
    setPendingPayload(draftPayload);
    setConfirmSlot(freshSlot);
    setConfirmOpen(true);
  };

  const handleConfirmPublish = async () => {
    if (!pendingPayload || !confirmSlot) return;
    setSubmitting(true);
    setCheckoutError(null);

    const result = await onPublish({
      ...pendingPayload,
      payment: null,
    });

    setSubmitting(false);

    if (!result.ok) {
      setCheckoutError(result.error ?? 'No se pudo completar la publicación.');
      return;
    }

    setConfirmOpen(false);
    setPendingPayload(null);

    if (result.slotAssigned) {
      setPublishedBanner({
        niche: pendingPayload.niche,
        slot: result.slotAssigned,
        billingType: 'free',
      });
    }

    setTitle('');
    setDescription('');
    setPrice('');
    setOriginalPrice('');
    setImageUrl('');
    setUploadedImage('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setActiveTab('my_ads');
    setMyAdsFilter('all');
  };

  const handleOpenDraftSummary = async (offer: Offer) => {
    setCheckoutError(null);
    const freshSlot = await fetchSchedulePreview(offer.niche);
    setPaymentSummaryDraft({ offer, slot: freshSlot });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePayAndReserve = async () => {
    if (!paymentSummaryDraft) return;
    setProcessingPayment(true);
    setCheckoutError(null);

    const result = await onCompleteDraftPayment(paymentSummaryDraft.offer);
    setProcessingPayment(false);

    if (!result.ok) {
      setCheckoutError(result.error ?? 'No se pudo procesar el pago.');
      return;
    }

    const paidNiche = paymentSummaryDraft.offer.niche;
    setPaymentSummaryDraft(null);

    if (result.slotAssigned) {
      setPublishedBanner({
        niche: paidNiche,
        slot: result.slotAssigned,
        billingType: 'paid',
      });
    }

    setActiveTab('my_ads');
    setMyAdsFilter(result.slotAssigned?.status === 'queued' ? 'queued' : 'active');
  };

  const handleLeaveDraftPending = () => {
    setCheckoutError(null);
    setPaymentSummaryDraft(null);
    setActiveTab('my_ads');
    setMyAdsFilter('pending_payment');
  };

  const handleDiscardDraft = async () => {
    if (!paymentSummaryDraft) return;
    setDiscardingDraft(true);
    await onDeleteOffer(paymentSummaryDraft.offer);
    setDiscardingDraft(false);
    setCheckoutError(null);
    setPaymentSummaryDraft(null);
    setActiveTab('my_ads');
    setMyAdsFilter('all');
  };

  return (
    <div className="space-y-6">
      {/* Header row with account & segmented panel tabs */}
      <div className="flex flex-col gap-4 border-b border-[#242834] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Panel de anunciantes
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-400">
            <span className="truncate text-zinc-200">{user.email}</span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Secciones del panel"
          className="inline-flex self-start rounded-xl border border-[#242834] bg-[#13151B] p-1 lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!paymentSummaryDraft && activeTab === 'publish'}
            onClick={() => {
              setPaymentSummaryDraft(null);
              setCheckoutError(null);
              setActiveTab('publish');
            }}
            className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors whitespace-nowrap ${
              !paymentSummaryDraft && activeTab === 'publish'
                ? 'bg-[#FF5A1F] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Publicar oferta</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!paymentSummaryDraft && activeTab === 'my_ads'}
            onClick={() => {
              setPaymentSummaryDraft(null);
              setCheckoutError(null);
              setActiveTab('my_ads');
            }}
            className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-colors whitespace-nowrap ${
              !paymentSummaryDraft && activeTab === 'my_ads'
                ? 'bg-[#1F2430] text-white'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <span>Mis anuncios</span>
            <span className="font-mono text-xs tabular-nums opacity-80">
              ({myOffers.length})
            </span>
          </button>
        </div>
      </div>

      {/* Email verification banner for unverified Email/Password signups */}
      {!emailVerified && (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            <div>
              <p className="text-sm font-semibold text-white">
                Verifica tu correo electrónico para publicar
              </p>
              <p className="mt-0.5 text-xs text-amber-100/80">
                Las reglas de seguridad de Firestore requieren un correo verificado. Si usas Google, la verificación es automática.
              </p>
              {verificationMsg && (
                <p className="mt-1 text-xs font-medium text-white">{verificationMsg}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleResendVerification()}
              className="min-h-[38px] cursor-pointer rounded-xl border border-amber-400/40 px-3.5 text-xs font-medium text-amber-100 hover:bg-amber-500/15"
            >
              Reenviar correo
            </button>
            <button
              type="button"
              disabled={checkingVerification}
              onClick={() => void handleCheckVerification()}
              className="min-h-[38px] cursor-pointer rounded-xl bg-amber-400 px-3.5 text-xs font-semibold text-zinc-950 hover:bg-amber-300 disabled:opacity-60"
            >
              {checkingVerification ? 'Comprobando...' : 'Ya lo verifiqué'}
            </button>
          </div>
        </section>
      )}

      {/* Account Status Card backed by Firestore /users/{uid} */}
      <section
        aria-label="Estado de cuenta"
        className="rounded-2xl border border-[#242834] bg-[#13151B] p-5 sm:p-6"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
                loadingProfile || !profileReady
                  ? 'border-[#242834] bg-[#0B0C0F] text-zinc-400'
                  : profileError
                    ? 'border-[#FF5A1F]/40 bg-[#FF5A1F]/10 text-[#FF5A1F]'
                    : isOnCooldown
                      ? 'border-[#FF5A1F]/40 bg-[#FF5A1F]/10 text-[#FF5A1F]'
                      : advertiser.hasUsedFreeAd
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              }`}
            >
              {profileError ? (
                <AlertCircle className="h-6 w-6" />
              ) : loadingProfile || !profileReady ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : isOnCooldown ? (
                <Clock className="h-6 w-6" />
              ) : advertiser.hasUsedFreeAd ? (
                <CreditCard className="h-6 w-6" />
              ) : (
                <ShieldCheck className="h-6 w-6" />
              )}
            </div>

            <div>
              <span className="text-xs font-medium text-zinc-400">
                Estado de cuenta en Firestore
              </span>
              {profileError ? (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                    No pudimos consultar tu perfil en Firebase
                  </h2>
                  <p className="mt-1 text-sm text-[#FFB49A]">{profileError}</p>
                  <button
                    type="button"
                    onClick={onRetryLoadProfile}
                    className="mt-3 inline-flex min-h-[36px] cursor-pointer items-center rounded-xl bg-[#FF5A1F] px-3.5 text-xs font-semibold text-white hover:bg-[#E84B12]"
                  >
                    Reintentar conexión
                  </button>
                </>
              ) : loadingProfile || !profileReady ? (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                    Sincronizando tu estado con Firebase...
                  </h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Verificando tu primer anuncio gratuito y el enfriamiento de 72 horas directamente en Firestore.
                  </p>
                </>
              ) : isSuspended ? (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-[#FF5A1F]">
                    Cuenta suspendida temporalmente
                  </h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Un administrador ha restringido la publicación de ofertas en esta cuenta. Contacta a soporte si crees que es un error.
                  </p>
                </>
              ) : isOnCooldown ? (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                    Podrás publicar en {formatCooldownLabel(cooldownRemainingMs)}
                  </h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Enfriamiento obligatorio de 72 horas verificado en reglas de servidor. Disponible el{' '}
                    <span className="font-medium text-zinc-200">
                      {advertiser.cooldownEndsAt
                        ? formatUnlockDate(advertiser.cooldownEndsAt)
                        : ''}
                    </span>
                    .
                  </p>
                </>
              ) : !advertiser.hasUsedFreeAd ? (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                    Primer anuncio gratuito disponible
                  </h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Tu primera publicación es gratuita y se reserva de forma atómica con transacción en Firestore.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                    Listo para publicar · Tarifa ${selectedNicheFee} USD en {NICHE_MAP[niche].shortLabel}
                  </h2>
                  <p className="mt-1 text-sm text-zinc-400">
                    Ya utilizaste tu primer anuncio gratuito. Debes confirmar el pago antes de reservar cupo o entrar en cola.
                  </p>
                </>
              )}
            </div>
          </div>

          {profileReady && isOnCooldown && (
            <div className="shrink-0 lg:text-right">
              <span className="block text-xs text-zinc-400">Tiempo restante</span>
              <div className="mt-1 font-mono text-2xl font-bold tracking-tight text-[#FF5A1F] tabular-nums sm:text-3xl">
                {formatCountdownFull(cooldownRemainingMs)}
              </div>
            </div>
          )}
        </div>

        {profileReady && isOnCooldown && (
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#242834]">
            <div
              className="h-full rounded-full bg-[#FF5A1F] transition-all duration-500"
              style={{ width: `${Math.max(4, cooldownProgress)}%` }}
            />
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#242834] pt-4 text-xs text-zinc-400">
          <span>
            Anuncio gratuito:{' '}
            <strong
              className={
                !profileReady
                  ? 'text-zinc-500'
                  : advertiser.hasUsedFreeAd
                    ? 'text-zinc-300'
                    : 'text-emerald-400'
              }
            >
              {!profileReady
                ? 'Consultando...'
                : advertiser.hasUsedFreeAd
                  ? 'Utilizado'
                  : 'Disponible'}
            </strong>
          </span>
          <span aria-hidden="true" className="text-zinc-700">·</span>
          <span>
            Pagos registrados: <strong className="font-mono text-zinc-300 tabular-nums">{myPayments.length}</strong>
          </span>
          <span aria-hidden="true" className="text-zinc-700">·</span>
          <span>
            Reserva de cupo #21: <strong className="text-zinc-300">Transacción atómica</strong>
          </span>
        </div>
      </section>

      <AdminLifecycleCard />

      {publishedBanner && (
        <div
          role="status"
          className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${
            publishedBanner.slot.status === 'active'
              ? 'border-emerald-500/35 bg-emerald-500/10'
              : 'border-amber-500/35 bg-amber-500/10'
          }`}
        >
          <div className="flex items-start gap-3">
            {publishedBanner.slot.status === 'active' ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            ) : (
              <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
            )}
            <div>
              <p className="text-sm font-semibold text-white">
                {publishedBanner.slot.status === 'active'
                  ? `Oferta publicada y activa en ${NICHE_MAP[publishedBanner.niche].label} por 24 horas`
                  : `Oferta en cola para el ${formatDateKeySpanish(
                      publishedBanner.slot.scheduledDate,
                      publishedBanner.slot.dayOffset,
                    )}`}
              </p>
              <p className="mt-0.5 text-xs text-zinc-300">
                Guardado en Firestore ({publishedBanner.billingType === 'paid' ? 'Pago registrado' : 'Primer anuncio gratuito'}). Cupo asignado: {publishedBanner.slot.slotNumber}/21.
              </p>
            </div>
          </div>
          {publishedBanner.slot.status === 'active' && (
            <button
              type="button"
              onClick={() => onGoToNiche(publishedBanner.niche)}
              className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 whitespace-nowrap"
            >
              Ver en {NICHE_MAP[publishedBanner.niche].shortLabel}
            </button>
          )}
        </div>
      )}

      {paymentSummaryDraft ? (
        <section
          aria-label="Resumen de pago y reserva de cupo"
          className="mx-auto max-w-2xl space-y-6 rounded-2xl border border-[#242834] bg-[#13151B] p-5 sm:p-7"
        >
          <div className="flex flex-col gap-3 border-b border-[#242834] pb-5 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <button
                type="button"
                disabled={processingPayment || discardingDraft}
                onClick={handleLeaveDraftPending}
                className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white disabled:opacity-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Volver a mis anuncios</span>
              </button>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-white">
                Resumen de pago
              </h2>
              <p className="mt-1 text-sm text-zinc-400">
                Tu oferta quedó guardada como{' '}
                <span className="font-medium text-amber-300">pendiente de pago</span>. Aún no ocupa ninguno de los 21 cupos del día ni activa el enfriamiento de 72 horas.
              </p>
            </div>
            {paymentSummaryDraft.offer.paymentReference && (
              <div className="shrink-0 sm:text-right">
                <span className="block text-[11px] text-zinc-500">Orden</span>
                <span className="font-mono text-xs font-semibold text-zinc-300 tabular-nums">
                  {paymentSummaryDraft.offer.paymentReference}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-start gap-4 rounded-xl border border-[#242834] bg-[#0B0C0F] p-4">
            <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-[#13151B]">
              <OfferVisual
                imageUrl={paymentSummaryDraft.offer.imageUrl}
                title={paymentSummaryDraft.offer.title}
                niche={paymentSummaryDraft.offer.niche}
                visualSeed={paymentSummaryDraft.offer.visualSeed}
                visualTag="Pendiente"
                advertiserName={paymentSummaryDraft.offer.advertiserName}
                msRemaining={OFFER_DURATION_MS}
                discountPercent={null}
                aspectClass="h-full w-full"
                showTimer={false}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
                <span className="font-medium text-zinc-200">
                  {NICHE_MAP[paymentSummaryDraft.offer.niche].label}
                </span>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="truncate">{paymentSummaryDraft.offer.advertiserName}</span>
              </div>
              <h3 className="mt-1 truncate font-display text-base font-semibold text-white">
                {paymentSummaryDraft.offer.title}
              </h3>
              <p className="mt-0.5 font-mono text-sm font-semibold text-zinc-200 tabular-nums">
                {formatPrice(
                  paymentSummaryDraft.offer.price,
                  paymentSummaryDraft.offer.currency,
                )}
              </p>
            </div>
          </div>

          <dl className="divide-y divide-[#242834] border-y border-[#242834] text-sm">
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="text-zinc-400">Nicho elegido</dt>
              <dd className="font-semibold text-white">
                {NICHE_MAP[paymentSummaryDraft.offer.niche].label}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-3.5">
              <dt className="text-zinc-400">Fecha de salida al aire</dt>
              <dd className="text-right">
                <span
                  className={`block font-semibold ${
                    paymentSummaryDraft.slot.status === 'active'
                      ? 'text-emerald-400'
                      : 'text-amber-300'
                  }`}
                >
                  {paymentSummaryDraft.slot.status === 'active'
                    ? 'Hoy (inmediato por 24 horas)'
                    : `En cola · ${formatDateKeySpanish(
                        paymentSummaryDraft.slot.scheduledDate,
                        paymentSummaryDraft.slot.dayOffset,
                      )}`}
                </span>
                <span className="mt-0.5 block font-mono text-xs text-zinc-400 tabular-nums">
                  {paymentSummaryDraft.slot.scheduledDate} · Cupo estimado{' '}
                  {paymentSummaryDraft.slot.slotNumber}/{MAX_OFFERS_PER_NICHE}
                </span>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="text-zinc-400">Estado actual</dt>
              <dd className="font-medium text-amber-300">
                Pendiente de pago · Sin cupo ocupado
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-4">
              <dt className="text-base font-medium text-white">Monto a pagar</dt>
              <dd className="font-mono text-2xl font-bold text-white tabular-nums">
                ${draftNicheFee} USD
              </dd>
            </div>
          </dl>

          <div className="flex items-start gap-3 rounded-xl border border-[#242834] bg-[#0B0C0F] p-4">
            <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-[#FF5A1F]" />
            <div className="text-xs leading-relaxed text-zinc-400">
              <p className="font-semibold text-zinc-200">
                {activePaymentGateway.displayLabel}
              </p>
              <p className="mt-0.5">
                Al pulsar &ldquo;Pagar y reservar cupo&rdquo;, la pasarela en modo prueba confirma el pago en Firestore, consume la orden, asigna atómicamente tu cupo (activo o en cola) y actualiza tu enfriamiento de 72 horas.
              </p>
            </div>
          </div>

          {checkoutError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3.5 text-sm text-[#FFB49A]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
              <span>{checkoutError}</span>
            </div>
          )}

          <div className="space-y-3 pt-1">
            <button
              type="button"
              disabled={
                !profileReady ||
                isSuspended ||
                processingPayment ||
                discardingDraft ||
                !emailVerified ||
                isOnCooldown
              }
              onClick={() => void handlePayAndReserve()}
              className="flex min-h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FF5A1F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#E84B12] disabled:cursor-not-allowed disabled:bg-[#242834] disabled:text-zinc-500"
            >
              {processingPayment ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Procesando pago y reservando cupo...</span>
                </>
              ) : (
                <>
                  <CreditCard className="h-4 w-4" />
                  <span>Pagar y reservar cupo · ${draftNicheFee} USD</span>
                </>
              )}
            </button>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={processingPayment || discardingDraft}
                onClick={handleLeaveDraftPending}
                className="min-h-[42px] flex-1 cursor-pointer rounded-xl border border-[#242834] px-4 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white disabled:opacity-50"
              >
                Dejar pendiente (no ocupa cupo)
              </button>
              <button
                type="button"
                disabled={processingPayment || discardingDraft}
                onClick={() => void handleDiscardDraft()}
                className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#242834] px-4 text-xs font-medium text-zinc-400 hover:border-[#FF5A1F]/50 hover:text-[#FF5A1F] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{discardingDraft ? 'Eliminando...' : 'Descartar borrador'}</span>
              </button>
            </div>
          </div>
        </section>
      ) : activeTab === 'publish' ? (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handlePrepareSubmit(e)}
            className="space-y-5 rounded-2xl border border-[#242834] bg-[#13151B] p-5 sm:p-6 lg:col-span-7"
          >
            <div>
              <h2 className="font-display text-xl font-semibold text-white">
                Publicar nueva oferta
              </h2>
              <p className="mt-1 text-xs text-zinc-400">
                Las fechas se calculan con contadores atómicos por nicho y día (`niche_days`).
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="offer-title" className="text-sm font-medium text-zinc-200">
                    Título de la oferta
                  </label>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {title.length}/70
                  </span>
                </div>
                <input
                  ref={titleInputRef}
                  id="offer-title"
                  type="text"
                  maxLength={70}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Combo brunch para 2 con café de especialidad"
                  className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="offer-description" className="text-sm font-medium text-zinc-200">
                    Descripción corta
                  </label>
                  <span className="font-mono text-xs text-zinc-500 tabular-nums">
                    {description.length}/180
                  </span>
                </div>
                <textarea
                  id="offer-description"
                  rows={3}
                  maxLength={180}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Condiciones, garantía, ubicación o unidades disponibles."
                  className="mt-1.5 w-full resize-none rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="offer-price" className="text-sm font-medium text-zinc-200">
                    Precio oferta
                  </label>
                  <input
                    id="offer-price"
                    type="number"
                    min="0.01"
                    step="any"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="49.00"
                    className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 font-mono text-sm text-white tabular-nums placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="offer-original-price" className="text-sm font-medium text-zinc-400">
                    Antes (opcional)
                  </label>
                  <input
                    id="offer-original-price"
                    type="number"
                    min="0"
                    step="any"
                    value={originalPrice}
                    onChange={(e) => setOriginalPrice(e.target.value)}
                    placeholder="79.00"
                    className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 font-mono text-sm text-white tabular-nums placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="offer-currency" className="text-sm font-medium text-zinc-200">
                    Moneda
                  </label>
                  <select
                    id="offer-currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                    className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white focus:border-[#FF5A1F] focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="MXN">MXN ($)</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="offer-niche" className="text-sm font-medium text-zinc-200">
                  Nicho
                </label>
                <select
                  id="offer-niche"
                  value={niche}
                  onChange={(e) => setNiche(e.target.value as NicheId)}
                  className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white focus:border-[#FF5A1F] focus:outline-none"
                >
                  {NICHES.map((item) => {
                    const count = countByNiche[item.id];
                    const queued = queuedByNiche[item.id];
                    const isFull = count >= MAX_OFFERS_PER_NICHE;
                    return (
                      <option key={item.id} value={item.id}>
                        {item.label} ({count}/{MAX_OFFERS_PER_NICHE} hoy
                        {isFull
                          ? queued > 0
                            ? ` · Cola: ${queued}`
                            : ' · Pasa a cola'
                          : ' · Disponible hoy'}
                        )
                      </option>
                    );
                  })}
                </select>

                <div
                  className={`mt-2.5 rounded-xl border p-3.5 ${
                    currentSlotPreview.status === 'queued'
                      ? 'border-amber-500/35 bg-amber-500/8'
                      : 'border-emerald-500/30 bg-emerald-500/8'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {previewLoading ? (
                      <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-zinc-400" />
                    ) : currentSlotPreview.status === 'queued' ? (
                      <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    )}
                    <div className="text-xs leading-relaxed">
                      {currentSlotPreview.status === 'active' ? (
                        <>
                          <p className="font-semibold text-white">
                            Publicación inmediata · Sale al aire hoy
                          </p>
                          <p className="mt-0.5 text-zinc-300">
                            Cupo estimado{' '}
                            <span className="font-mono tabular-nums">
                              {currentSlotPreview.slotNumber}/{MAX_OFFERS_PER_NICHE}
                            </span>{' '}
                            en {NICHE_MAP[niche].label}. Al confirmar, la transacción atómica garantiza que nadie más tome el mismo lugar.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="font-semibold text-amber-200">
                            Cola automática · Saldrá al aire el{' '}
                            {formatDateKeySpanish(
                              currentSlotPreview.scheduledDate,
                              currentSlotPreview.dayOffset,
                            )}
                          </p>
                          <p className="mt-0.5 text-zinc-300">
                            Hoy está lleno (21/21). Se reservará el cupo{' '}
                            <span className="font-mono tabular-nums">
                              {currentSlotPreview.slotNumber}/{MAX_OFFERS_PER_NICHE}
                            </span>{' '}
                            para la fecha {currentSlotPreview.scheduledDate}.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="offer-advertiser" className="text-sm font-medium text-zinc-200">
                    Nombre del anunciante
                  </label>
                  <input
                    id="offer-advertiser"
                    type="text"
                    maxLength={40}
                    value={advertiserName}
                    onChange={(e) => setAdvertiserName(e.target.value)}
                    placeholder="Ej. Taller Norte"
                    className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="offer-whatsapp" className="text-sm font-medium text-zinc-200">
                    WhatsApp o enlace
                  </label>
                  <input
                    id="offer-whatsapp"
                    type="text"
                    value={whatsappInput}
                    onChange={(e) => setWhatsappInput(e.target.value)}
                    placeholder="+52 55 1234 5678 o wa.me/..."
                    className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-zinc-200">
                    Imagen de la oferta
                  </span>
                  <div className="inline-flex rounded-lg border border-[#242834] bg-[#0B0C0F] p-1">
                    <button
                      type="button"
                      onClick={() => setImageMode('url')}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        imageMode === 'url'
                          ? 'bg-[#1F2430] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>URL</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageMode('upload')}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                        imageMode === 'upload'
                          ? 'bg-[#1F2430] text-white'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Subir foto</span>
                    </button>
                  </div>
                </div>

                {imageMode === 'url' ? (
                  <input
                    type="url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://tu-sitio.com/producto.jpg (opcional)"
                    className="mt-2 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
                  />
                ) : (
                  <div className="mt-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleFileChange(e)}
                      className="sr-only"
                      id="offer-image-file"
                    />
                    {uploadedImage ? (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#242834] bg-[#0B0C0F] p-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <img
                            src={uploadedImage}
                            alt="Vista previa subida"
                            className="h-12 w-16 shrink-0 rounded-lg object-cover"
                          />
                          <span className="truncate text-xs text-zinc-300">
                            Imagen lista para guardar
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedImage('');
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          aria-label="Quitar imagen"
                          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <label
                        htmlFor="offer-image-file"
                        className="flex min-h-[84px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#343A4B] bg-[#0B0C0F] px-4 py-4 text-center transition-colors hover:border-[#FF5A1F]/70 hover:bg-[#101218]"
                      >
                        <ImagePlus className="h-5 w-5 text-zinc-400" />
                        <span className="text-xs font-medium text-zinc-300">
                          {isProcessingImage
                            ? 'Optimizando imagen...'
                            : 'Toca para subir JPG, PNG o WebP'}
                        </span>
                      </label>
                    )}
                    {uploadError && (
                      <p className="mt-1.5 text-xs text-[#FF5A1F]">{uploadError}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3 text-sm text-[#FFB49A]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
                <span>{formError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={
                !profileReady ||
                isSuspended ||
                !emailVerified ||
                isOnCooldown ||
                isProcessingImage ||
                creatingDraft
              }
              className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FF5A1F] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#E84B12] disabled:cursor-not-allowed disabled:bg-[#242834] disabled:text-zinc-500"
            >
              {isSuspended ? (
                <span>Cuenta suspendida</span>
              ) : loadingProfile || !profileReady ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Verificando estado en Firebase...</span>
                </>
              ) : creatingDraft ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Guardando borrador y calculando fecha...</span>
                </>
              ) : isOnCooldown ? (
                <>
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Podrás publicar en {formatCooldownLabel(cooldownRemainingMs)}</span>
                </>
              ) : (
                <>
                  {requiresPayment ? (
                    <CreditCard className="h-4 w-4 shrink-0" />
                  ) : (
                    <Plus className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    {currentSlotPreview.status === 'queued'
                      ? requiresPayment
                        ? `Continuar al pago ($${selectedNicheFee} USD)`
                        : 'Revisar fecha en cola (Gratis)'
                      : requiresPayment
                        ? `Continuar al pago ($${selectedNicheFee} USD)`
                        : 'Publicar primer anuncio gratuito'}
                  </span>
                </>
              )}
            </button>
          </form>

          <aside className="space-y-6 lg:col-span-5">
            <div>
              <span className="mb-3 block text-xs font-medium text-zinc-400">
                Vista previa en el feed público
              </span>
              <div className="overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B]">
                <OfferVisual
                  imageUrl={validPreviewImage}
                  title={title || 'Vista previa de tu oferta'}
                  niche={niche}
                  visualSeed={42}
                  visualTag={NICHE_MAP[niche].shortLabel}
                  advertiserName={advertiserName || 'Tu marca'}
                  msRemaining={OFFER_DURATION_MS - 1000}
                  discountPercent={previewDiscount}
                  isFeatured
                />
                <div className="p-4">
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                    <span className="font-medium text-zinc-300">
                      {NICHE_MAP[niche].shortLabel}
                    </span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    <span className="truncate">{advertiserName || 'Tu tienda'}</span>
                  </div>
                  <h3 className="mt-2 line-clamp-2 font-display text-[17px] leading-snug font-semibold text-white">
                    {title || 'Título de tu oferta por 24 horas'}
                  </h3>
                  <div className="mt-4 flex items-baseline gap-2.5">
                    <span className="font-display text-2xl font-bold text-white tabular-nums">
                      {Number.isFinite(parsedPrice) && parsedPrice > 0
                        ? formatPrice(parsedPrice, currency)
                        : formatPrice(0, currency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-5">
              <h3 className="font-display text-base font-semibold text-white">
                Cupos por nicho hoy
              </h3>
              <ul className="mt-4 space-y-3.5">
                {NICHES.map((item) => {
                  const activeCount = countByNiche[item.id];
                  const queuedCount = queuedByNiche[item.id];
                  const full = activeCount >= MAX_OFFERS_PER_NICHE;
                  const pct = Math.min(100, (activeCount / MAX_OFFERS_PER_NICHE) * 100);
                  return (
                    <li key={item.id}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-zinc-200">{item.label}</span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            full ? 'text-[#FF5A1F]' : 'text-zinc-400'
                          }`}
                        >
                          {activeCount}/{MAX_OFFERS_PER_NICHE}
                          {queuedCount > 0 ? ` · ${queuedCount} cola` : ''}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#242834]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            full ? 'bg-[#FF5A1F]' : 'bg-zinc-300'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </aside>
        </div>
      ) : (
        <section aria-label="Mis anuncios" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'Todos', count: myOffers.length },
                  {
                    id: 'pending_payment',
                    label: 'Pendientes',
                    count: pendingCountMine,
                  },
                  { id: 'active', label: 'Activos', count: activeCountMine },
                  { id: 'queued', label: 'En cola', count: queuedCountMine },
                  { id: 'expired', label: 'Finalizados', count: expiredCountMine },
                ] as { id: MyAdsFilter; label: string; count: number }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMyAdsFilter(tab.id)}
                  className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    myAdsFilter === tab.id
                      ? 'border-[#FF5A1F] bg-[#FF5A1F]/14 text-white'
                      : 'border-[#242834] bg-[#13151B] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono tabular-nums opacity-80">{tab.count}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTab('publish');
                window.setTimeout(() => titleInputRef.current?.focus(), 100);
              }}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#242834] px-3.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white self-start sm:self-auto"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nuevo anuncio</span>
            </button>
          </div>

          {filteredMyOffers.length === 0 ? (
            <div className="rounded-2xl border border-[#242834] bg-[#13151B] px-6 py-12 text-center">
              <p className="font-display text-lg font-semibold text-white">
                {myOffers.length === 0
                  ? 'Aún no tienes anuncios en Firestore'
                  : 'No hay anuncios en este estado'}
              </p>
              <p className="mt-1.5 text-sm text-zinc-400">
                {myOffers.length === 0
                  ? 'Publica tu primer anuncio gratuito para verlo aquí en tiempo real.'
                  : 'Selecciona otro filtro para consultar tus publicaciones.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#242834] overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B]">
              {filteredMyOffers.map((offer) => {
                const isPendingPayment = offer.status === 'pending_payment';
                const isHidden = offer.status === 'hidden';
                const isActive = offer.status === 'active';
                const isQueued = offer.status === 'queued';
                const rowFee =
                  myPayments.find((p) => p.id === offer.paymentId)?.amount ??
                  priceByNiche[offer.niche] ??
                  adFeeAmount;
                const msLeft =
                  isActive && offer.expiresAt !== null
                    ? Math.max(0, offer.expiresAt - now)
                    : 0;

                return (
                  <div
                    key={offer.id}
                    className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span
                          className={`font-semibold ${
                            isPendingPayment
                              ? 'text-amber-300'
                              : isHidden
                                ? 'text-[#FF5A1F]'
                                : isActive
                                  ? 'text-emerald-400'
                                  : isQueued
                                    ? 'text-amber-300'
                                    : 'text-zinc-500'
                          }`}
                        >
                          {isPendingPayment
                            ? 'Pendiente de pago'
                            : isHidden
                              ? 'Oculto por moderación'
                              : isActive
                                ? 'Activo'
                                : isQueued
                                  ? 'En cola'
                                  : 'Finalizado'}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-300">{NICHE_MAP[offer.niche].label}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="font-mono tabular-nums text-zinc-200">
                          {formatPrice(offer.price, offer.currency)}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-400">
                          {isPendingPayment
                            ? `Por pagar ($${rowFee} USD)`
                            : offer.billingType === 'paid'
                              ? `Pagado (${offer.paymentReference ?? 'OK'})`
                              : 'Gratis'}
                        </span>
                      </div>

                      <h3 className="truncate font-display text-base font-semibold text-white">
                        {offer.title}
                      </h3>

                      <p className="font-mono text-xs tabular-nums text-zinc-400">
                        {isPendingPayment && (
                          <span className="text-amber-200/90">
                            Sin cupo ocupado · Orden {offer.paymentReference ?? 'pendiente'}
                          </span>
                        )}
                        {isHidden && (
                          <span className="text-[#FFB49A]">
                            Oculto temporalmente por moderación
                          </span>
                        )}
                        {isActive && (
                          <span className="text-[#FF5A1F]">
                            Expira en {formatCountdownShort(msLeft)} · Cupo {offer.slotNumber}/21
                          </span>
                        )}
                        {isQueued && (
                          <span className="text-amber-200">
                            Programado para: {formatDateKeySpanish(offer.scheduledDate)} ({offer.scheduledDate}) · Cupo {offer.slotNumber}/21
                          </span>
                        )}
                        {!isPendingPayment && !isHidden && !isActive && !isQueued && (
                          <span className="text-zinc-500">
                            Finalizado ({offer.scheduledDate})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {isPendingPayment && (
                        <button
                          type="button"
                          onClick={() => void handleOpenDraftSummary(offer)}
                          className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#FF5A1F] px-3.5 text-xs font-semibold text-white hover:bg-[#E84B12]"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          <span>Pagar y reservar cupo</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onViewOffer(offer)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#242834] px-3.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Ver</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteOffer(offer)}
                        aria-label={`Eliminar ${offer.title}`}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#242834] px-3 text-xs font-medium text-zinc-400 hover:border-[#FF5A1F]/50 hover:text-[#FF5A1F]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {confirmOpen && pendingPayload && confirmSlot && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            if (!submitting) setConfirmOpen(false);
          }}
        >
          <div
            className="w-full rounded-t-3xl border border-[#242834] bg-[#13151B] p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Confirmar fecha de salida
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  La reserva se confirma mediante una transacción atómica en Firestore.
                </p>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                aria-label="Cerrar"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-3 border-y border-[#242834] py-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Nicho</span>
                <span className="font-medium text-white">
                  {NICHE_MAP[pendingPayload.niche].label}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-zinc-400">Estado inicial</span>
                <span
                  className={`font-semibold ${
                    confirmSlot.status === 'active' ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {confirmSlot.status === 'active' ? 'Activo ahora' : 'En cola'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-zinc-400">Sale al aire</span>
                <span className="text-right font-semibold text-white">
                  {formatDateKeySpanish(confirmSlot.scheduledDate, confirmSlot.dayOffset)}
                  <span className="block font-mono text-xs font-normal text-zinc-400">
                    {confirmSlot.scheduledDate} · Cupo {confirmSlot.slotNumber}/21
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-[#242834] pt-2">
                <span className="text-zinc-400">Total</span>
                <span className="font-mono text-base font-bold text-white tabular-nums">
                  {requiresPayment ? `$${adFeeAmount} USD` : '$0 (Primer anuncio gratis)'}
                </span>
              </div>
            </div>

            {requiresPayment && (
              <p className="mt-3 text-xs leading-relaxed text-zinc-400">
                Se creará y confirmará un registro de pago de demostración en `/payments` que se consumirá atómicamente al crear el anuncio.
              </p>
            )}

            {checkoutError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3 text-xs text-[#FFB49A]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
                <span>{checkoutError}</span>
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="min-h-[46px] cursor-pointer rounded-xl border border-[#242834] px-4 text-sm font-medium text-zinc-300 hover:border-zinc-500 hover:text-white disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmPublish()}
                className="flex min-h-[46px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FF5A1F] px-5 text-sm font-semibold text-white hover:bg-[#E84B12] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Reservando cupo...</span>
                  </>
                ) : requiresPayment ? (
                  <>
                    <CreditCard className="h-4 w-4" />
                    <span>Pagar ${adFeeAmount} USD y confirmar</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Confirmar publicación gratis</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
