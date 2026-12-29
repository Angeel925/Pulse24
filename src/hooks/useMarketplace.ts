import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Timestamp,
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { NICHES } from '../data/niches';
import { db } from '../lib/firebase';
import { extractFriendlyFirestoreError } from '../lib/firebaseErrors';
import {
  PAID_AD_FEE_USD,
  completePaymentAndReserveSlot,
  computeSlotPreviewFromMap,
  createAndConfirmPayment,
  createPendingPaymentDraft,
  deleteAdAtomically,
  ensureNichesBootstrapped,
  fetchActiveAds,
  fetchMyAds,
  fetchMyPayments,
  fetchNicheDayMap,
  mapAdDoc,
  markAdExpired,
  publishAdAtomically,
  toUtcDateKey,
} from '../services/firestoreAds';
import {
  AdvertiserState,
  COOLDOWN_DURATION_MS,
  CurrencyCode,
  NicheId,
  Offer,
  OfferStatus,
  PaymentIntent,
  ScheduleSlotPreview,
} from '../types';

export interface NewOfferPayload {
  title: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  originalPrice?: number;
  niche: NicheId;
  advertiserName: string;
  whatsappLink: string;
  imageUrl?: string;
  payment?: PaymentIntent | null;
}

export interface PublishResult {
  ok: boolean;
  error?: string;
  offerId?: string;
  slotAssigned?: ScheduleSlotPreview;
}

export interface CreateDraftResult {
  ok: boolean;
  error?: string;
  offer?: Offer;
  payment?: PaymentIntent;
  slotPreview?: ScheduleSlotPreview;
}

const EMPTY_COUNTS: Record<NicheId, number> = {
  tecnologia: 0,
  comida: 0,
  moda: 0,
  vehiculos: 0,
  servicios: 0,
  hogar: 0,
};

const DEFAULT_PRICES: Record<NicheId, number> = {
  tecnologia: PAID_AD_FEE_USD,
  comida: PAID_AD_FEE_USD,
  moda: PAID_AD_FEE_USD,
  vehiculos: PAID_AD_FEE_USD,
  servicios: PAID_AD_FEE_USD,
  hogar: PAID_AD_FEE_USD,
};

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return null;
}

function sortMyOffers(items: Offer[]): Offer[] {
  const rank: Record<OfferStatus, number> = {
    pending_payment: 0,
    active: 1,
    queued: 2,
    hidden: 3,
    expired: 4,
  };
  return items.sort((a, b) => {
    if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
    return b.submittedAt - a.submittedAt;
  });
}

export function useMarketplace(now: number) {
  const { authReady, user, profile, loadingProfile, profileError, retryLoadProfile } =
    useAuth();
  const [rawActiveAds, setRawActiveAds] = useState<Offer[]>([]);
  const [myOffers, setMyOffers] = useState<Offer[]>([]);
  const [myPayments, setMyPayments] = useState<PaymentIntent[]>([]);
  const [nicheDayMap, setNicheDayMap] = useState<Record<string, number>>({});
  const [priceByNiche, setPriceByNiche] = useState<Record<NicheId, number>>(DEFAULT_PRICES);
  const [loadingAds, setLoadingAds] = useState<boolean>(true);
  const [loadingCounters, setLoadingCounters] = useState<boolean>(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const todayDate = toUtcDateKey(now);
  const loading = loadingAds || loadingCounters;
  const profileReady = Boolean(user && profile && !loadingProfile && !profileError);

  const refreshPublic = useCallback(async () => {
    try {
      const [ads, dayMap] = await Promise.all([
        fetchActiveAds(),
        fetchNicheDayMap(toUtcDateKey(Date.now())),
      ]);
      setRawActiveAds(ads);
      setNicheDayMap(dayMap);
      setApiError(null);
    } catch (error) {
      setApiError(extractFriendlyFirestoreError(error));
    } finally {
      setLoadingAds(false);
      setLoadingCounters(false);
    }
  }, []);

  const refreshPrivate = useCallback(async (uid: string) => {
    try {
      const [mine, payments] = await Promise.all([
        fetchMyAds(uid),
        fetchMyPayments(uid),
      ]);
      setMyOffers(mine);
      setMyPayments(payments);
    } catch (error) {
      console.error('Error loading advertiser data:', error);
    }
  }, []);

  const refresh = useCallback(async () => {
    await refreshPublic();
    if (user?.uid) {
      await refreshPrivate(user.uid);
    }
  }, [refreshPublic, refreshPrivate, user?.uid]);

  // Real-time public active feed (no authentication required)
  useEffect(() => {
    const q = query(
      collection(db, 'ads'),
      where('status', '==', 'active'),
      limit(150),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRawActiveAds(
          snap.docs.map((d) => mapAdDoc(d.id, d.data() as Record<string, unknown>)),
        );
        setApiError(null);
        setLoadingAds(false);
      },
      (error) => {
        console.error('Error listening to active ads:', error);
        setApiError(extractFriendlyFirestoreError(error));
        setLoadingAds(false);
      },
    );
    return unsub;
  }, []);

  // Real-time daily slot counters (re-subscribes if UTC day rolls over)
  useEffect(() => {
    const q = query(
      collection(db, 'niche_days'),
      where('date', '>=', todayDate),
      limit(180),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, number> = {};
        snap.docs.forEach((d) => {
          const data = d.data() as { count?: unknown };
          map[d.id] = typeof data.count === 'number' ? data.count : 0;
        });
        setNicheDayMap(map);
        setLoadingCounters(false);
      },
      (error) => {
        console.error('Error listening to niche_days:', error);
        setLoadingCounters(false);
      },
    );
    return unsub;
  }, [todayDate]);

  // Real-time dynamic pricing per niche
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'niches'),
      (snap) => {
        const next: Record<NicheId, number> = { ...DEFAULT_PRICES };
        snap.docs.forEach((d) => {
          const data = d.data() as { adPriceUsd?: unknown };
          if (d.id in next && typeof data.adPriceUsd === 'number' && data.adPriceUsd >= 1) {
            next[d.id as NicheId] = data.adPriceUsd;
          }
        });
        setPriceByNiche(next);
      },
      (error) => {
        console.error('Error listening to niches pricing:', error);
      },
    );
    return unsub;
  }, []);

  // Real-time owner ads & payments listeners + one-time /niches bootstrap
  useEffect(() => {
    if (!authReady) return;
    if (!user?.uid) {
      setMyOffers([]);
      setMyPayments([]);
      return;
    }

    if (user.emailVerified) {
      void ensureNichesBootstrapped();
    }

    const adsQuery = query(
      collection(db, 'ads'),
      where('ownerId', '==', user.uid),
      limit(100),
    );
    const unsubAds = onSnapshot(
      adsQuery,
      (snap) => {
        const mapped = snap.docs.map((d) =>
          mapAdDoc(d.id, d.data() as Record<string, unknown>),
        );
        setMyOffers(sortMyOffers(mapped));
      },
      (error) => {
        console.error('Error listening to owner ads:', error);
      },
    );

    const paymentsQuery = query(
      collection(db, 'payments'),
      where('ownerId', '==', user.uid),
      limit(50),
    );
    const unsubPayments = onSnapshot(
      paymentsQuery,
      (snap) => {
        const list: PaymentIntent[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? ''),
            nicheId: String(data.nicheId ?? 'tecnologia') as NicheId,
            scheduledDate: String(data.scheduledDate ?? ''),
            amount: Number(data.amount ?? PAID_AD_FEE_USD),
            currency: 'USD',
            status: (data.status === 'consumed' || data.status === 'paid'
              ? data.status
              : 'pending') as PaymentIntent['status'],
            reference: String(data.reference ?? ''),
            createdAt: toMillis(data.createdAt) ?? Date.now(),
            paidAt: toMillis(data.paidAt),
            consumedAt: toMillis(data.consumedAt),
          };
        });
        setMyPayments(list);
      },
      (error) => {
        console.error('Error listening to owner payments:', error);
      },
    );

    return () => {
      unsubAds();
      unsubPayments();
    };
  }, [authReady, user?.uid, user?.emailVerified]);

  // Filter strictly active ads for buyers (expired ads drop out automatically)
  const activeOffers = useMemo(
    () =>
      rawActiveAds.filter(
        (offer) =>
          offer.status === 'active' &&
          offer.expiresAt !== null &&
          offer.expiresAt > now,
      ),
    [rawActiveAds, now],
  );

  // Trigger clean server-validated status transition when an active ad expires while verified user is browsing
  useEffect(() => {
    if (!user?.emailVerified) return;
    const elapsed = rawActiveAds.filter(
      (offer) =>
        offer.status === 'active' &&
        offer.expiresAt !== null &&
        offer.expiresAt <= now,
    );
    if (elapsed.length === 0) return;

    elapsed.forEach((offer) => {
      void markAdExpired(offer.id);
    });
  }, [rawActiveAds, now, user?.emailVerified]);

  const countByNiche = useMemo<Record<NicheId, number>>(() => {
    const out = { ...EMPTY_COUNTS };
    for (const niche of NICHES) {
      const todayKey = `${niche.id}_${todayDate}`;
      const fromCounter = nicheDayMap[todayKey] ?? 0;
      const fromLiveAds = activeOffers.filter((a) => a.niche === niche.id).length;
      out[niche.id] = Math.max(fromCounter, fromLiveAds);
    }
    return out;
  }, [nicheDayMap, activeOffers, todayDate]);

  const queuedByNiche = useMemo<Record<NicheId, number>>(() => {
    const out = { ...EMPTY_COUNTS };
    for (const [key, count] of Object.entries(nicheDayMap)) {
      const [nicheId, dateKey] = key.split('_');
      if (dateKey && dateKey > todayDate && nicheId in out) {
        out[nicheId as NicheId] += count;
      }
    }
    return out;
  }, [nicheDayMap, todayDate]);

  const nextSlotByNiche = useMemo<Record<NicheId, ScheduleSlotPreview>>(() => {
    const out = {} as Record<NicheId, ScheduleSlotPreview>;
    for (const niche of NICHES) {
      out[niche.id] = computeSlotPreviewFromMap(niche.id, nicheDayMap, todayDate);
    }
    return out;
  }, [nicheDayMap, todayDate]);

  const cooldownEndsAt =
    profile?.lastAdSubmittedAt != null
      ? profile.lastAdSubmittedAt + COOLDOWN_DURATION_MS
      : null;

  const cooldownRemainingMs =
    cooldownEndsAt !== null && cooldownEndsAt > now ? cooldownEndsAt - now : 0;

  const isOnCooldown = cooldownRemainingMs > 0;

  const isSuspended = Boolean(profile?.suspended);

  const advertiser: AdvertiserState = {
    id: user?.uid ?? '',
    email: user?.email ?? '',
    displayName: profile?.displayName ?? user?.displayName ?? '',
    hasUsedFreeAd: profile?.hasUsedFreeAd ?? false,
    lastAdSubmittedAt: profile?.lastAdSubmittedAt ?? null,
    cooldownEndsAt: isOnCooldown ? cooldownEndsAt : null,
    cooldownRemainingMs,
    canPublish:
      profileReady && !isSuspended && Boolean(user?.emailVerified) && !isOnCooldown,
    defaultAdvertiserName: profile?.defaultAdvertiserName ?? '',
    defaultWhatsapp: profile?.defaultWhatsapp ?? '',
    role: profile?.role ?? 'user',
    suspended: isSuspended,
  };

  const fetchSchedulePreview = useCallback(
    async (nicheId: NicheId): Promise<ScheduleSlotPreview> => {
      const currentToday = toUtcDateKey(Date.now());
      try {
        const freshMap = await fetchNicheDayMap(currentToday);
        setNicheDayMap(freshMap);
        return computeSlotPreviewFromMap(nicheId, freshMap, currentToday);
      } catch {
        return computeSlotPreviewFromMap(nicheId, nicheDayMap, currentToday);
      }
    },
    [nicheDayMap],
  );

  const createPayment = useCallback(
    async (
      nicheId: NicheId,
      scheduledDate: string,
    ): Promise<
      | { ok: true; payment: PaymentIntent }
      | { ok: false; error: string }
    > => {
      if (!user?.uid) {
        return { ok: false, error: 'Inicia sesión para completar el pago.' };
      }
      try {
        const payment = await createAndConfirmPayment(
          user.uid,
          nicheId,
          scheduledDate,
        );
        return { ok: true, payment };
      } catch (error) {
        return { ok: false, error: extractFriendlyFirestoreError(error) };
      }
    },
    [user?.uid],
  );

  const publishOffer = useCallback(
    async (payload: NewOfferPayload): Promise<PublishResult> => {
      if (!user?.uid) {
        return { ok: false, error: 'Inicia sesión para publicar una oferta.' };
      }
      if (!profileReady) {
        return { ok: false, error: 'Cargando el estado de tu cuenta desde Firebase. Intenta en un momento.' };
      }
      if (!user.emailVerified) {
        return {
          ok: false,
          error: 'Verifica tu correo electrónico antes de publicar.',
        };
      }

      try {
        const result = await publishAdAtomically({
          ownerId: user.uid,
          title: payload.title,
          description: payload.description,
          price: payload.price,
          originalPrice: payload.originalPrice,
          currency: payload.currency,
          nicheId: payload.niche,
          advertiserName: payload.advertiserName,
          whatsappLink: payload.whatsappLink,
          imageUrl: payload.imageUrl,
          payment: payload.payment,
        });

        return {
          ok: true,
          offerId: result.adId,
          slotAssigned: result.slot,
        };
      } catch (error) {
        return {
          ok: false,
          error: extractFriendlyFirestoreError(error),
        };
      }
    },
    [user?.uid, user?.emailVerified, profileReady],
  );

  const createPaidDraft = useCallback(
    async (payload: Omit<NewOfferPayload, 'payment'>): Promise<CreateDraftResult> => {
      if (!user?.uid) {
        return { ok: false, error: 'Inicia sesión para crear tu oferta.' };
      }
      if (!profileReady) {
        return { ok: false, error: 'Cargando el estado de tu cuenta desde Firebase. Intenta en un momento.' };
      }
      if (isSuspended) {
        return { ok: false, error: 'Tu cuenta se encuentra suspendida temporalmente.' };
      }
      if (!user.emailVerified) {
        return {
          ok: false,
          error: 'Verifica tu correo electrónico antes de publicar.',
        };
      }

      try {
        const result = await createPendingPaymentDraft({
          ownerId: user.uid,
          title: payload.title,
          description: payload.description,
          price: payload.price,
          originalPrice: payload.originalPrice,
          currency: payload.currency,
          nicheId: payload.niche,
          advertiserName: payload.advertiserName,
          whatsappLink: payload.whatsappLink,
          imageUrl: payload.imageUrl,
          feeAmountUsd: priceByNiche[payload.niche] ?? PAID_AD_FEE_USD,
        });

        return {
          ok: true,
          offer: result.offer,
          payment: result.payment,
          slotPreview: result.slotPreview,
        };
      } catch (error) {
        return {
          ok: false,
          error: extractFriendlyFirestoreError(error),
        };
      }
    },
    [user?.uid, user?.emailVerified, profileReady, isSuspended, priceByNiche],
  );

  const completeDraftPayment = useCallback(
    async (offer: Offer): Promise<PublishResult> => {
      if (!user?.uid) {
        return { ok: false, error: 'Inicia sesión para completar el pago.' };
      }
      if (!profileReady) {
        return { ok: false, error: 'Cargando el estado de tu cuenta desde Firebase. Intenta en un momento.' };
      }
      if (isSuspended) {
        return { ok: false, error: 'Tu cuenta se encuentra suspendida temporalmente.' };
      }
      if (!user.emailVerified) {
        return {
          ok: false,
          error: 'Verifica tu correo electrónico antes de pagar.',
        };
      }

      try {
        const matchingPayment = myPayments.find((p) => p.id === offer.paymentId);
        const result = await completePaymentAndReserveSlot(
          offer,
          matchingPayment?.amount ?? priceByNiche[offer.niche] ?? PAID_AD_FEE_USD,
        );
        return {
          ok: true,
          offerId: result.adId,
          slotAssigned: result.slot,
        };
      } catch (error) {
        return {
          ok: false,
          error: extractFriendlyFirestoreError(error),
        };
      }
    },
    [user?.uid, user?.emailVerified, profileReady, isSuspended, myPayments, priceByNiche],
  );

  const deleteOffer = useCallback(
    async (offer: Offer) => {
      try {
        await deleteAdAtomically(offer);
      } catch (error) {
        setApiError(extractFriendlyFirestoreError(error));
      }
    },
    [],
  );

  return {
    todayDate,
    adFeeAmount: PAID_AD_FEE_USD,
    loading,
    loadingProfile,
    profileReady,
    profileError,
    retryLoadProfile,
    apiError,
    activeOffers,
    myOffers,
    myPayments,
    priceByNiche,
    countByNiche,
    queuedByNiche,
    nextSlotByNiche,
    advertiser,
    cooldownRemainingMs,
    isOnCooldown,
    refresh,
    fetchSchedulePreview,
    createPayment,
    createPaidDraft,
    completeDraftPayment,
    publishOffer,
    deleteOffer,
  };
}
