import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { NICHES } from '../data/niches';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { activePaymentGateway } from './paymentGateway';
import {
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

export const PAID_AD_FEE_USD = 19;

export function toUtcDateKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function makeAdId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `ad_${Date.now()}_${rand}`;
}

function makePaymentId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `pay_${Date.now()}_${rand}`;
}

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return null;
}

export function mapAdDoc(id: string, data: Record<string, unknown>): Offer {
  const statusRaw = String(data.status ?? 'active');
  const status: OfferStatus =
    statusRaw === 'pending_payment' ||
    statusRaw === 'queued' ||
    statusRaw === 'expired' ||
    statusRaw === 'hidden'
      ? statusRaw
      : 'active';

  const prevRaw = data.previousStatus;
  const previousStatus: Offer['previousStatus'] =
    prevRaw === 'queued' || prevRaw === 'active' || prevRaw === 'expired'
      ? prevRaw
      : null;

  const paymentStatusRaw = String(data.paymentStatus ?? 'not_required');
  const paymentStatus: Offer['paymentStatus'] =
    paymentStatusRaw === 'pending' || paymentStatusRaw === 'paid'
      ? paymentStatusRaw
      : 'not_required';

  const nicheRaw = String(data.nicheId ?? 'tecnologia') as NicheId;
  const currencyRaw = String(data.currency ?? 'USD') as CurrencyCode;

  return {
    id,
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    price: Number(data.price ?? 0),
    originalPrice:
      typeof data.originalPrice === 'number' ? data.originalPrice : undefined,
    currency: currencyRaw,
    niche: nicheRaw,
    ownerId: String(data.ownerId ?? ''),
    advertiserId: String(data.ownerId ?? ''),
    advertiserName: String(data.advertiserName ?? ''),
    whatsappLink: String(data.whatsappLink ?? ''),
    imageUrl: typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined,
    visualSeed: typeof data.visualSeed === 'number' ? data.visualSeed : 1,
    visualTag: typeof data.visualTag === 'string' ? data.visualTag : undefined,
    status,
    previousStatus,
    scheduledDate: String(data.scheduledDate ?? toUtcDateKey(Date.now())),
    slotNumber:
      typeof data.slotNumber === 'number'
        ? data.slotNumber
        : status === 'pending_payment'
          ? 0
          : 1,
    submittedAt: toMillis(data.submittedAt) ?? Date.now(),
    activatedAt: toMillis(data.activatedAt),
    expiresAt: toMillis(data.expiresAt),
    billingType: data.billingType === 'paid' ? 'paid' : 'free',
    paymentStatus,
    paymentId: typeof data.paymentId === 'string' ? data.paymentId : undefined,
    paymentReference:
      typeof data.paymentReference === 'string' ? data.paymentReference : undefined,
    isUserCreated: true,
  };
}

/**
 * Bootstraps the 6 static /niches documents once when a verified advertiser signs in.
 * Guarded by checking /niches/tecnologia so it runs at most once per project.
 */
export async function ensureNichesBootstrapped(): Promise<void> {
  try {
    const checkSnap = await getDoc(doc(db, 'niches', 'tecnologia'));
    if (checkSnap.exists()) return;

    await Promise.all(
      NICHES.map((niche, index) =>
        setDoc(doc(db, 'niches', niche.id), {
          id: niche.id,
          label: niche.label,
          shortLabel: niche.shortLabel,
          maxSlots: MAX_OFFERS_PER_NICHE,
          tagline: niche.tagline,
          featuredImage: niche.featuredImage,
          tintHex: niche.tintHex,
          sortOrder: index,
          adPriceUsd: PAID_AD_FEE_USD,
        }),
      ),
    );
  } catch (error) {
    // Do not crash app if niches already exist or user is unverified
    console.warn('Skipping niches bootstrap:', error);
  }
}

/**
 * Public read: buyers browse active ads without signing in.
 */
export async function fetchActiveAds(): Promise<Offer[]> {
  const adsPath = 'ads';
  try {
    const q = query(
      collection(db, adsPath),
      where('status', '==', 'active'),
      limit(150),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapAdDoc(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, adsPath);
  }
}

/**
 * Owner-scoped read: returns queued, active, and expired ads for the signed-in advertiser.
 */
export async function fetchMyAds(ownerId: string): Promise<Offer[]> {
  const adsPath = 'ads';
  try {
    const q = query(
      collection(db, adsPath),
      where('ownerId', '==', ownerId),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAdDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => {
        const rank: Record<OfferStatus, number> = {
          pending_payment: 0,
          active: 1,
          queued: 2,
          hidden: 3,
          expired: 4,
        };
        if (rank[a.status] !== rank[b.status]) return rank[a.status] - rank[b.status];
        return b.submittedAt - a.submittedAt;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, adsPath);
  }
}

/**
 * Public read of niche_days counters to compute live availability and next queued date.
 */
export async function fetchNicheDayMap(todayKey: string): Promise<Record<string, number>> {
  const path = 'niche_days';
  try {
    const q = query(
      collection(db, path),
      where('date', '>=', todayKey),
      limit(180),
    );
    const snap = await getDocs(q);
    const map: Record<string, number> = {};
    snap.docs.forEach((d) => {
      const data = d.data() as { count?: unknown };
      map[d.id] = typeof data.count === 'number' ? data.count : 0;
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function computeSlotPreviewFromMap(
  nicheId: NicheId,
  nicheDayMap: Record<string, number>,
  todayKey: string,
): ScheduleSlotPreview {
  const todayId = `${nicheId}_${todayKey}`;
  const todayActiveCount = nicheDayMap[todayId] ?? 0;

  if (todayActiveCount < MAX_OFFERS_PER_NICHE) {
    return {
      niche: nicheId,
      status: 'active',
      scheduledDate: todayKey,
      dayOffset: 0,
      slotNumber: todayActiveCount + 1,
      maxSlots: MAX_OFFERS_PER_NICHE,
      todayActiveCount,
      targetDateCount: todayActiveCount,
    };
  }

  for (let offset = 1; offset <= 60; offset += 1) {
    const dateKey = addDaysToDateKey(todayKey, offset);
    const countForDate = nicheDayMap[`${nicheId}_${dateKey}`] ?? 0;
    if (countForDate < MAX_OFFERS_PER_NICHE) {
      return {
        niche: nicheId,
        status: 'queued',
        scheduledDate: dateKey,
        dayOffset: offset,
        slotNumber: countForDate + 1,
        maxSlots: MAX_OFFERS_PER_NICHE,
        todayActiveCount,
        targetDateCount: countForDate,
      };
    }
  }

  const fallbackDate = addDaysToDateKey(todayKey, 61);
  return {
    niche: nicheId,
    status: 'queued',
    scheduledDate: fallbackDate,
    dayOffset: 61,
    slotNumber: 1,
    maxSlots: MAX_OFFERS_PER_NICHE,
    todayActiveCount,
    targetDateCount: 0,
  };
}

/**
 * Creates a pending payment record in /payments and transitions it to 'paid' (demo checkout).
 * The final consumption ('paid' -> 'consumed') happens atomically inside publishAdAtomically.
 */
export async function createAndConfirmPayment(
  ownerId: string,
  nicheId: NicheId,
  scheduledDate: string,
): Promise<PaymentIntent> {
  const paymentId = makePaymentId();
  const reference = `P24-${Math.floor(100000 + Math.random() * 900000)}`;
  const paymentRef = doc(db, 'payments', paymentId);
  const path = `payments/${paymentId}`;

  try {
    await setDoc(paymentRef, {
      id: paymentId,
      ownerId,
      nicheId,
      scheduledDate,
      amount: PAID_AD_FEE_USD,
      currency: 'USD',
      status: 'pending',
      reference,
      createdAt: serverTimestamp(),
      paidAt: null,
      consumedAt: null,
    });

    await updateDoc(paymentRef, {
      status: 'paid',
      paidAt: serverTimestamp(),
    });

    return {
      id: paymentId,
      ownerId,
      nicheId,
      scheduledDate,
      amount: PAID_AD_FEE_USD,
      currency: 'USD',
      status: 'paid',
      reference,
      createdAt: Date.now(),
      paidAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface AtomicAdInput {
  ownerId: string;
  title: string;
  description: string;
  price: number;
  originalPrice?: number;
  currency: CurrencyCode;
  nicheId: NicheId;
  advertiserName: string;
  whatsappLink: string;
  imageUrl?: string;
  payment?: PaymentIntent | null;
}

/**
 * Atomic transaction guaranteeing NO two concurrent users can claim slot #21:
 * - Reads /users/{uid} (verifies 72h cooldown & free-ad flag)
 * - Scans /niche_days/{nicheId}_{date} inside the transaction until count < 21
 * - Atomically increments /niche_days/{nicheId}_{date}.count (capped at 21 by firestore.rules)
 * - Atomically updates /users/{uid} (hasUsedFreeAd: true, lastAdSubmittedAt: serverTimestamp())
 * - Atomically consumes /payments/{paymentId} if paid
 * - Creates /ads/{adId} with active (24h expiry) or queued status
 */
export async function publishAdAtomically(input: AtomicAdInput): Promise<{
  adId: string;
  slot: ScheduleSlotPreview;
}> {
  const adId = makeAdId();
  const todayKey = toUtcDateKey(Date.now());
  const userRef = doc(db, 'users', input.ownerId);
  const adRef = doc(db, 'ads', adId);

  try {
    return await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('No se encontró el perfil del anunciante.');
      }

      const userData = userSnap.data() as Record<string, unknown>;
      const hasUsedFreeAd = Boolean(userData.hasUsedFreeAd);
      const lastMs = toMillis(userData.lastAdSubmittedAt);

      if (lastMs !== null && Date.now() - lastMs < COOLDOWN_DURATION_MS) {
        const remaining = COOLDOWN_DURATION_MS - (Date.now() - lastMs);
        const totalMinutes = Math.ceil(remaining / 60_000);
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        throw new Error(`Enfriamiento activo. Podrás publicar en ${h}h ${String(m).padStart(2, '0')}m.`);
      }

      let paymentRef = null;
      let paymentReference: string | null = null;
      if (hasUsedFreeAd) {
        if (!input.payment) {
          throw new Error(`Ya utilizaste tu primer anuncio gratuito. Debes confirmar el pago de $${PAID_AD_FEE_USD} USD.`);
        }
        paymentRef = doc(db, 'payments', input.payment.id);
        const paymentSnap = await tx.get(paymentRef);
        if (!paymentSnap.exists()) {
          throw new Error('Orden de pago no encontrada.');
        }
        const paymentData = paymentSnap.data() as Record<string, unknown>;
        if (paymentData.ownerId !== input.ownerId || paymentData.status !== 'paid') {
          throw new Error('El pago no está confirmado o ya fue utilizado.');
        }
        paymentReference = String(paymentData.reference ?? input.payment.reference);
      }

      // Find the first date starting today with count < 21 inside the transaction
      let chosenDate = todayKey;
      let chosenOffset = 0;
      let chosenExistingCount = 0;
      let chosenExists = false;
      let todayActiveCount = 0;

      for (let offset = 0; offset <= 30; offset += 1) {
        const dateKey = addDaysToDateKey(todayKey, offset);
        const ndRef = doc(db, 'niche_days', `${input.nicheId}_${dateKey}`);
        const ndSnap = await tx.get(ndRef);
        const count = ndSnap.exists() ? Number(ndSnap.data().count ?? 0) : 0;

        if (offset === 0) todayActiveCount = count;

        if (count < MAX_OFFERS_PER_NICHE) {
          chosenDate = dateKey;
          chosenOffset = offset;
          chosenExistingCount = count;
          chosenExists = ndSnap.exists();
          break;
        }
      }

      const nextCount = chosenExistingCount + 1;
      const isImmediate = chosenOffset === 0;
      const chosenNicheDayRef = doc(db, 'niche_days', `${input.nicheId}_${chosenDate}`);

      // Commit 1: atomic niche_days slot counter increment
      if (chosenExists) {
        tx.update(chosenNicheDayRef, {
          count: nextCount,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(chosenNicheDayRef, {
          nicheId: input.nicheId,
          date: chosenDate,
          count: 1,
          maxSlots: MAX_OFFERS_PER_NICHE,
          updatedAt: serverTimestamp(),
        });
      }

      // Commit 2: atomic payment consumption (if paid)
      if (paymentRef) {
        tx.update(paymentRef, {
          status: 'consumed',
          consumedAt: serverTimestamp(),
        });
      }

      // Commit 3: atomic user cooldown + free-ad flag update
      tx.update(userRef, {
        hasUsedFreeAd: true,
        lastAdSubmittedAt: serverTimestamp(),
        defaultAdvertiserName: input.advertiserName.slice(0, 40),
        defaultWhatsapp: input.whatsappLink.slice(0, 250),
        updatedAt: serverTimestamp(),
      });

      // Commit 4: create ad document
      const adPayload: Record<string, unknown> = {
        id: adId,
        title: input.title,
        description: input.description,
        price: input.price,
        currency: input.currency,
        nicheId: input.nicheId,
        ownerId: input.ownerId,
        advertiserName: input.advertiserName,
        whatsappLink: input.whatsappLink,
        visualSeed: Math.floor(Math.random() * 9999) + 1,
        visualTag: isImmediate ? 'Hoy' : 'En cola',
        status: isImmediate ? 'active' : 'queued',
        scheduledDate: chosenDate,
        slotNumber: nextCount,
        submittedAt: serverTimestamp(),
        activatedAt: isImmediate ? serverTimestamp() : null,
        expiresAt: isImmediate
          ? Timestamp.fromMillis(Date.now() + OFFER_DURATION_MS)
          : null,
        billingType: hasUsedFreeAd ? 'paid' : 'free',
        paymentStatus: hasUsedFreeAd ? 'paid' : 'not_required',
      };

      if (input.originalPrice && input.originalPrice > input.price) {
        adPayload.originalPrice = input.originalPrice;
      }
      if (input.imageUrl) {
        adPayload.imageUrl = input.imageUrl;
      }
      if (hasUsedFreeAd && input.payment) {
        adPayload.paymentId = input.payment.id;
        adPayload.paymentReference = paymentReference;
      }

      tx.set(adRef, adPayload);

      return {
        adId,
        slot: {
          niche: input.nicheId,
          status: isImmediate ? 'active' : 'queued',
          scheduledDate: chosenDate,
          dayOffset: chosenOffset,
          slotNumber: nextCount,
          maxSlots: MAX_OFFERS_PER_NICHE,
          todayActiveCount,
          targetDateCount: chosenExistingCount,
        },
      };
    });
  } catch (error) {
    if (error instanceof Error && (
      error.message.includes('Enfriamiento activo') ||
      error.message.includes('primer anuncio gratuito') ||
      error.message.includes('Orden de pago') ||
      error.message.includes('perfil del anunciante')
    )) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `ads/${adId}`);
  }
}

/**
 * Creates a 2nd+ paid ad draft in status 'pending_payment' alongside a 'pending' payment order
 * inside a single atomic writeBatch.
 *
 * CRITICAL guarantees enforced by firestore.rules:
 * - slotNumber is 0 (does NOT occupy any of the 21 daily slots in niche_days).
 * - Does NOT touch users/{uid}.lastAdSubmittedAt (does NOT trigger the 72h cooldown).
 * - Invisible to the public buyer feed (only visible to its owner).
 */
export async function createPendingPaymentDraft(
  input: Omit<AtomicAdInput, 'payment'> & { feeAmountUsd?: number },
): Promise<{
  adId: string;
  payment: PaymentIntent;
  offer: Offer;
  slotPreview: ScheduleSlotPreview;
}> {
  const adId = makeAdId();
  const paymentId = makePaymentId();
  const reference = `P24-${Math.floor(100000 + Math.random() * 900000)}`;
  const feeAmount =
    typeof input.feeAmountUsd === 'number' && input.feeAmountUsd >= 1
      ? input.feeAmountUsd
      : PAID_AD_FEE_USD;
  const todayKey = toUtcDateKey(Date.now());
  const nicheDayMap = await fetchNicheDayMap(todayKey);
  const slotPreview = computeSlotPreviewFromMap(input.nicheId, nicheDayMap, todayKey);
  const visualSeed = Math.floor(Math.random() * 9999) + 1;
  const nowMs = Date.now();

  const paymentRef = doc(db, 'payments', paymentId);
  const adRef = doc(db, 'ads', adId);

  const adPayload: Record<string, unknown> = {
    id: adId,
    title: input.title,
    description: input.description,
    price: input.price,
    currency: input.currency,
    nicheId: input.nicheId,
    ownerId: input.ownerId,
    advertiserName: input.advertiserName,
    whatsappLink: input.whatsappLink,
    visualSeed,
    visualTag: 'Pendiente',
    status: 'pending_payment',
    scheduledDate: slotPreview.scheduledDate,
    slotNumber: 0,
    submittedAt: serverTimestamp(),
    activatedAt: null,
    expiresAt: null,
    billingType: 'paid',
    paymentStatus: 'pending',
    paymentId,
    paymentReference: reference,
  };

  if (input.originalPrice && input.originalPrice > input.price) {
    adPayload.originalPrice = input.originalPrice;
  }
  if (input.imageUrl) {
    adPayload.imageUrl = input.imageUrl;
  }

  try {
    const batch = writeBatch(db);
    batch.set(paymentRef, {
      id: paymentId,
      ownerId: input.ownerId,
      nicheId: input.nicheId,
      scheduledDate: slotPreview.scheduledDate,
      amount: feeAmount,
      currency: 'USD',
      status: 'pending',
      reference,
      createdAt: serverTimestamp(),
      paidAt: null,
      consumedAt: null,
    });
    batch.set(adRef, adPayload);
    await batch.commit();

    const payment: PaymentIntent = {
      id: paymentId,
      ownerId: input.ownerId,
      nicheId: input.nicheId,
      scheduledDate: slotPreview.scheduledDate,
      amount: feeAmount,
      currency: 'USD',
      status: 'pending',
      reference,
      createdAt: nowMs,
      paidAt: null,
      consumedAt: null,
    };

    const offer: Offer = {
      id: adId,
      title: input.title,
      description: input.description,
      price: input.price,
      originalPrice:
        input.originalPrice && input.originalPrice > input.price
          ? input.originalPrice
          : undefined,
      currency: input.currency,
      niche: input.nicheId,
      ownerId: input.ownerId,
      advertiserId: input.ownerId,
      advertiserName: input.advertiserName,
      whatsappLink: input.whatsappLink,
      imageUrl: input.imageUrl,
      visualSeed,
      visualTag: 'Pendiente',
      status: 'pending_payment',
      scheduledDate: slotPreview.scheduledDate,
      slotNumber: 0,
      submittedAt: nowMs,
      activatedAt: null,
      expiresAt: null,
      billingType: 'paid',
      paymentStatus: 'pending',
      paymentId,
      paymentReference: reference,
      isUserCreated: true,
    };

    return { adId, payment, offer, slotPreview };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `ads/${adId}`);
  }
}

/**
 * Completes payment for a 'pending_payment' draft via the configured PaymentGatewayAdapter
 * (simulation mode for now) and then executes an atomic Firestore transaction that:
 * 1. Verifies the 72h cooldown and that /payments/{paymentId}.status === 'paid'
 * 2. Scans /niche_days/{nicheId}_{date} for the first day with count < 21
 * 3. Increments /niche_days count (capped at 21 by firestore.rules)
 * 4. Consumes the payment ('paid' -> 'consumed')
 * 5. Updates /users/{uid}.lastAdSubmittedAt = serverTimestamp()
 * 6. Transitions /ads/{adId} from 'pending_payment' -> 'active' (24h expiry) or 'queued'
 */
export async function completePaymentAndReserveSlot(
  offer: Offer,
  feeAmountUsd?: number,
): Promise<{
  adId: string;
  slot: ScheduleSlotPreview;
}> {
  if (!offer.paymentId) {
    throw new Error('Este borrador no tiene una orden de pago asociada.');
  }

  const feeAmount =
    typeof feeAmountUsd === 'number' && feeAmountUsd >= 1
      ? feeAmountUsd
      : PAID_AD_FEE_USD;

  // Step 1: Process payment through gateway adapter (transitions 'pending' -> 'paid')
  await activePaymentGateway.processPayment({
    paymentId: offer.paymentId,
    reference: offer.paymentReference ?? offer.paymentId,
    amount: feeAmount,
    currency: 'USD',
    adTitle: offer.title,
    ownerId: offer.ownerId,
  });

  // Step 2: Atomic slot reservation, payment consumption, cooldown update, and ad activation/queueing
  const todayKey = toUtcDateKey(Date.now());
  const userRef = doc(db, 'users', offer.ownerId);
  const adRef = doc(db, 'ads', offer.id);
  const paymentRef = doc(db, 'payments', offer.paymentId);

  try {
    return await runTransaction(db, async (tx) => {
      const [userSnap, adSnap, paymentSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(adRef),
        tx.get(paymentRef),
      ]);

      if (!userSnap.exists()) {
        throw new Error('No se encontró el perfil del anunciante.');
      }
      if (!adSnap.exists()) {
        throw new Error('El borrador de la oferta ya no existe.');
      }
      if (!paymentSnap.exists()) {
        throw new Error('No se encontró la orden de pago.');
      }

      const adData = adSnap.data() as Record<string, unknown>;
      if (adData.status !== 'pending_payment') {
        throw new Error('Esta oferta ya fue procesada anteriormente.');
      }

      const paymentData = paymentSnap.data() as Record<string, unknown>;
      if (paymentData.ownerId !== offer.ownerId || paymentData.status !== 'paid') {
        throw new Error('El pago no está confirmado o ya fue utilizado.');
      }

      const userData = userSnap.data() as Record<string, unknown>;
      const lastMs = toMillis(userData.lastAdSubmittedAt);
      if (lastMs !== null && Date.now() - lastMs < COOLDOWN_DURATION_MS) {
        const remaining = COOLDOWN_DURATION_MS - (Date.now() - lastMs);
        const totalMinutes = Math.ceil(remaining / 60_000);
        const h = Math.floor(totalMinutes / 60);
        const m = totalMinutes % 60;
        throw new Error(
          `Enfriamiento activo. Podrás reservar cupo en ${h}h ${String(m).padStart(2, '0')}m.`,
        );
      }

      // Scan niche_days inside transaction to guarantee atomic slot #21 allocation
      let chosenDate = todayKey;
      let chosenOffset = 0;
      let chosenExistingCount = 0;
      let chosenExists = false;
      let todayActiveCount = 0;

      for (let offset = 0; offset <= 30; offset += 1) {
        const dateKey = addDaysToDateKey(todayKey, offset);
        const ndRef = doc(db, 'niche_days', `${offer.niche}_${dateKey}`);
        const ndSnap = await tx.get(ndRef);
        const count = ndSnap.exists() ? Number(ndSnap.data().count ?? 0) : 0;

        if (offset === 0) todayActiveCount = count;

        if (count < MAX_OFFERS_PER_NICHE) {
          chosenDate = dateKey;
          chosenOffset = offset;
          chosenExistingCount = count;
          chosenExists = ndSnap.exists();
          break;
        }
      }

      const nextCount = chosenExistingCount + 1;
      const isImmediate = chosenOffset === 0;
      const chosenNicheDayRef = doc(db, 'niche_days', `${offer.niche}_${chosenDate}`);

      if (chosenExists) {
        tx.update(chosenNicheDayRef, {
          count: nextCount,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(chosenNicheDayRef, {
          nicheId: offer.niche,
          date: chosenDate,
          count: 1,
          maxSlots: MAX_OFFERS_PER_NICHE,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(paymentRef, {
        status: 'consumed',
        consumedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        hasUsedFreeAd: true,
        lastAdSubmittedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(adRef, {
        status: isImmediate ? 'active' : 'queued',
        scheduledDate: chosenDate,
        slotNumber: nextCount,
        paymentStatus: 'paid',
        visualTag: isImmediate ? 'Hoy' : 'En cola',
        activatedAt: isImmediate ? serverTimestamp() : null,
        expiresAt: isImmediate
          ? Timestamp.fromMillis(Date.now() + OFFER_DURATION_MS)
          : null,
      });

      return {
        adId: offer.id,
        slot: {
          niche: offer.niche,
          status: isImmediate ? 'active' : 'queued',
          scheduledDate: chosenDate,
          dayOffset: chosenOffset,
          slotNumber: nextCount,
          maxSlots: MAX_OFFERS_PER_NICHE,
          todayActiveCount,
          targetDateCount: chosenExistingCount,
        },
      };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Enfriamiento activo') ||
        error.message.includes('borrador') ||
        error.message.includes('ya fue procesada') ||
        error.message.includes('orden de pago') ||
        error.message.includes('El pago no está confirmado') ||
        error.message.includes('perfil del anunciante'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `ads/${offer.id}`);
  }
}

/**
 * Deletes owner's ad and atomically decrements the niche_days slot counter
 * ONLY when the ad actually occupied a slot ('active' or 'queued').
 * 'pending_payment' drafts and 'expired' ads never decrement niche_days.
 */
export async function deleteAdAtomically(offer: Offer): Promise<void> {
  const adRef = doc(db, 'ads', offer.id);
  const ndRef = doc(db, 'niche_days', `${offer.niche}_${offer.scheduledDate}`);

  try {
    await runTransaction(db, async (tx) => {
      const adSnap = await tx.get(adRef);
      if (!adSnap.exists()) return;

      const liveStatus = String(adSnap.data().status ?? '');
      const occupiesSlot = liveStatus === 'active' || liveStatus === 'queued';

      if (occupiesSlot) {
        const ndSnap = await tx.get(ndRef);
        if (ndSnap.exists()) {
          const currentCount = Number(ndSnap.data().count ?? 0);
          if (currentCount > 0) {
            tx.update(ndRef, {
              count: currentCount - 1,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      tx.delete(adRef);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ads/${offer.id}`);
  }
}

/**
 * Transitions an elapsed active ad to 'expired' (validated by request.time >= expiresAt in rules).
 */
export async function markAdExpired(adId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'ads', adId), {
      status: 'expired',
    });
  } catch {
    // Non-fatal: may already be expired or user unverified
  }
}

/**
 * Fetches payments belonging strictly to the signed-in advertiser.
 */
export async function fetchMyPayments(ownerId: string): Promise<PaymentIntent[]> {
  const path = 'payments';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
