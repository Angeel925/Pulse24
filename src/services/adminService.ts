import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { NICHE_MAP, NICHES } from '../data/niches';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  DEFAULT_PAID_AD_FEE_USD,
  NicheId,
  Offer,
  UserRole,
} from '../types';

/**
 * Hides an active or queued ad from the public feed (moderation action).
 * Saves `previousStatus` so it can be approved/restored later.
 */
export async function hideAdForModeration(offer: Offer): Promise<void> {
  if (offer.status !== 'active' && offer.status !== 'queued') {
    throw new Error('Solo se pueden ocultar anuncios activos o en cola.');
  }
  const adRef = doc(db, 'ads', offer.id);
  try {
    await updateDoc(adRef, {
      status: 'hidden',
      previousStatus: offer.status,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ads/${offer.id}`);
  }
}

/**
 * Approves/restores a hidden ad back to its previous lifecycle status
 * (`active` if it has not expired yet, `expired` if its 24h window passed, or `queued`).
 */
export async function approveHiddenAd(offer: Offer): Promise<void> {
  if (offer.status !== 'hidden') {
    throw new Error('El anuncio no está oculto.');
  }
  const fallback =
    offer.expiresAt !== null && offer.expiresAt > Date.now()
      ? 'active'
      : offer.expiresAt !== null
        ? 'expired'
        : 'queued';
  let nextStatus = offer.previousStatus ?? fallback;
  if (nextStatus === 'active' && offer.expiresAt !== null && offer.expiresAt <= Date.now()) {
    nextStatus = 'expired';
  }

  const adRef = doc(db, 'ads', offer.id);
  try {
    await updateDoc(adRef, {
      status: nextStatus,
      previousStatus: null,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ads/${offer.id}`);
  }
}

/**
 * Updates the dynamic ad fee (USD) for a specific niche in `/niches/{nicheId}`.
 * Creates the niche doc with default metadata if it hasn't been bootstrapped yet.
 */
export async function updateNicheAdPrice(
  nicheId: NicheId,
  adPriceUsd: number,
): Promise<void> {
  const cleanPrice = Math.round(adPriceUsd * 100) / 100;
  if (!Number.isFinite(cleanPrice) || cleanPrice < 1 || cleanPrice > 10000) {
    throw new Error('El precio debe estar entre $1 y $10,000 USD.');
  }

  const nicheRef = doc(db, 'niches', nicheId);
  try {
    const snap = await getDoc(nicheRef);
    if (!snap.exists()) {
      const meta = NICHE_MAP[nicheId];
      const sortOrder = NICHES.findIndex((n) => n.id === nicheId);
      await setDoc(nicheRef, {
        id: meta.id,
        label: meta.label,
        shortLabel: meta.shortLabel,
        maxSlots: meta.maxSlots,
        tagline: meta.tagline,
        featuredImage: meta.featuredImage,
        tintHex: meta.tintHex,
        sortOrder: sortOrder >= 0 ? sortOrder : 0,
        adPriceUsd: cleanPrice,
      });
      return;
    }

    await updateDoc(nicheRef, {
      adPriceUsd: cleanPrice,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `niches/${nicheId}`);
  }
}

/**
 * Manually resets an advertiser's 72-hour cooldown (`lastAdSubmittedAt = null`).
 */
export async function resetUserCooldown(uid: string): Promise<void> {
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      lastAdSubmittedAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Suspends or reactivates an advertiser account.
 * Suspended users are blocked server-side in `firestore.rules`.
 */
export async function setUserSuspended(uid: string, suspended: boolean): Promise<void> {
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      suspended,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Grants or revokes admin role (`role: 'admin' | 'user'`) in `/users/{uid}`.
 */
export async function setUserRole(uid: string, role: UserRole): Promise<void> {
  const userRef = doc(db, 'users', uid);
  try {
    await updateDoc(userRef, {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export function resolveNichePrice(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1) {
    return raw;
  }
  return DEFAULT_PAID_AD_FEE_USD;
}
