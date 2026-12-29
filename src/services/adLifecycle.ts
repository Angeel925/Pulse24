import {
  Timestamp,
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { NICHES } from '../data/niches';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { MAX_OFFERS_PER_NICHE, NicheId, OFFER_DURATION_MS } from '../types';
import { addDaysToDateKey, toUtcDateKey } from './firestoreAds';

export interface NicheLifecycleSummary {
  nicheId: NicheId;
  expired: number;
  promoted: number;
  activeAfter: number;
  queuedRemaining: number;
}

export interface LifecycleRunReport {
  mode: 'live' | 'simulate_24h';
  executedAt: number;
  todayKey: string;
  queueCutoffDate: string;
  expiredTotal: number;
  promotedTotal: number;
  niches: NicheLifecycleSummary[];
}

interface RawAdRecord {
  id: string;
  nicheId: NicheId;
  status: string;
  scheduledDate: string;
  submittedAtMs: number;
  expiresAtMs: number | null;
}

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return null;
}

/**
 * Executes the Pulso24 ad lifecycle job atomically per niche inside Firestore:
 * 1. Expiration: finds all `active` ads with `expiresAt <= effectiveNow` and marks them `expired`.
 * 2. Queue promotion: for each niche, counts remaining `active` ads. If `< 21`, fetches `queued`
 *    ads with `scheduledDate <= queueCutoffDate` (sorted oldest-first by `submittedAt`) and
 *    activates them up to 21 with `activatedAt = serverTimestamp()` and `expiresAt = now + 24h`.
 * 3. Updates `niche_days/{nicheId}_{date}` counts inside the same transaction so slot #21 limits
 *    stay strictly accurate.
 *
 * Authorization: Protected by `firestore.rules` (`isAdmin()`).
 */
export async function runAdLifecycleJob(options?: {
  simulateAdvance24h?: boolean;
}): Promise<LifecycleRunReport> {
  const simulateAdvance24h = Boolean(options?.simulateAdvance24h);
  const nowMs = Date.now();
  const effectiveNowMs = simulateAdvance24h ? nowMs + OFFER_DURATION_MS : nowMs;
  const todayKey = toUtcDateKey(nowMs);
  const queueCutoffDate = simulateAdvance24h
    ? addDaysToDateKey(todayKey, 1)
    : todayKey;

  try {
    const [activeSnap, queuedSnap] = await Promise.all([
      getDocs(query(collection(db, 'ads'), where('status', '==', 'active'))),
      getDocs(query(collection(db, 'ads'), where('status', '==', 'queued'))),
    ]);

    const activeByNiche: Record<NicheId, RawAdRecord[]> = {
      tecnologia: [],
      comida: [],
      moda: [],
      vehiculos: [],
      servicios: [],
      hogar: [],
    };
    const queuedByNiche: Record<NicheId, RawAdRecord[]> = {
      tecnologia: [],
      comida: [],
      moda: [],
      vehiculos: [],
      servicios: [],
      hogar: [],
    };

    activeSnap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const nicheId = String(data.nicheId ?? '') as NicheId;
      if (!(nicheId in activeByNiche)) return;
      activeByNiche[nicheId].push({
        id: d.id,
        nicheId,
        status: String(data.status ?? ''),
        scheduledDate: String(data.scheduledDate ?? todayKey),
        submittedAtMs: toMillis(data.submittedAt) ?? 0,
        expiresAtMs: toMillis(data.expiresAt),
      });
    });

    queuedSnap.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      const nicheId = String(data.nicheId ?? '') as NicheId;
      if (!(nicheId in queuedByNiche)) return;
      queuedByNiche[nicheId].push({
        id: d.id,
        nicheId,
        status: String(data.status ?? ''),
        scheduledDate: String(data.scheduledDate ?? todayKey),
        submittedAtMs: toMillis(data.submittedAt) ?? 0,
        expiresAtMs: toMillis(data.expiresAt),
      });
    });

    const nichesReport: NicheLifecycleSummary[] = [];
    let expiredTotal = 0;
    let promotedTotal = 0;

    for (const niche of NICHES) {
      const nicheId = niche.id;
      const actives = activeByNiche[nicheId];
      const queuedAll = queuedByNiche[nicheId];

      const toExpire = actives.filter(
        (ad) => ad.expiresAtMs !== null && ad.expiresAtMs <= effectiveNowMs,
      );
      const remainingActiveCount = actives.length - toExpire.length;
      const slotsOpen = Math.max(0, MAX_OFFERS_PER_NICHE - remainingActiveCount);

      const eligibleQueued = queuedAll
        .filter((ad) => ad.scheduledDate <= queueCutoffDate)
        .sort((a, b) => a.submittedAtMs - b.submittedAtMs)
        .slice(0, slotsOpen);

      if (toExpire.length === 0 && eligibleQueued.length === 0) {
        nichesReport.push({
          nicheId,
          expired: 0,
          promoted: 0,
          activeAfter: actives.length,
          queuedRemaining: queuedAll.length,
        });
        continue;
      }

      const result = await runTransaction(db, async (tx) => {
        // Gather all affected niche_days document IDs (always include todayKey)
        const affectedDates = new Set<string>([todayKey]);
        toExpire.forEach((ad) => affectedDates.add(ad.scheduledDate));
        eligibleQueued.forEach((ad) => affectedDates.add(ad.scheduledDate));

        const ndRefs = new Map<string, ReturnType<typeof doc>>();
        const ndCounts = new Map<string, number>();
        const ndExists = new Map<string, boolean>();

        for (const dateKey of affectedDates) {
          const ndId = `${nicheId}_${dateKey}`;
          const ndRef = doc(db, 'niche_days', ndId);
          ndRefs.set(dateKey, ndRef);
        }

        // Read all niche_days and candidate ad docs BEFORE any writes (Firestore rule requirement)
        const [ndSnaps, expireSnaps, promoteSnaps] = await Promise.all([
          Promise.all(
            Array.from(affectedDates).map(async (dateKey) => ({
              dateKey,
              snap: await tx.get(ndRefs.get(dateKey)!),
            })),
          ),
          Promise.all(toExpire.map((ad) => tx.get(doc(db, 'ads', ad.id)))),
          Promise.all(eligibleQueued.map((ad) => tx.get(doc(db, 'ads', ad.id)))),
        ]);

        ndSnaps.forEach(({ dateKey, snap }) => {
          ndExists.set(dateKey, snap.exists());
          ndCounts.set(
            dateKey,
            snap.exists() ? Number((snap.data() as { count?: unknown }).count ?? 0) : 0,
          );
        });

        let expiredCount = 0;
        for (const snap of expireSnaps) {
          if (!snap.exists()) continue;
          const data = snap.data() as Record<string, unknown>;
          if (data.status !== 'active') continue;
          const expMs = toMillis(data.expiresAt);
          if (expMs === null || expMs > effectiveNowMs) continue;

          tx.update(snap.ref, { status: 'expired' });
          expiredCount += 1;

          const adDate = String(data.scheduledDate ?? todayKey);
          const current = ndCounts.get(adDate) ?? 0;
          if (current > 0) {
            ndCounts.set(adDate, current - 1);
          }
        }

        let promotedCount = 0;
        let nextSlotCursor = Math.min(MAX_OFFERS_PER_NICHE, remainingActiveCount);

        for (const snap of promoteSnaps) {
          if (!snap.exists()) continue;
          const data = snap.data() as Record<string, unknown>;
          if (data.status !== 'queued') continue;
          const oldDate = String(data.scheduledDate ?? todayKey);
          if (oldDate > queueCutoffDate) continue;
          if (nextSlotCursor >= MAX_OFFERS_PER_NICHE) break;

          nextSlotCursor += 1;
          promotedCount += 1;

          tx.update(snap.ref, {
            status: 'active',
            scheduledDate: todayKey,
            slotNumber: nextSlotCursor,
            visualTag: 'Hoy',
            activatedAt: serverTimestamp(),
            expiresAt: Timestamp.fromMillis(nowMs + OFFER_DURATION_MS),
          });

          // Move counter from old scheduledDate into todayKey
          if (oldDate !== todayKey) {
            const oldCount = ndCounts.get(oldDate) ?? 0;
            if (oldCount > 0) {
              ndCounts.set(oldDate, oldCount - 1);
            }
            const todayCount = ndCounts.get(todayKey) ?? 0;
            ndCounts.set(todayKey, Math.min(MAX_OFFERS_PER_NICHE, todayCount + 1));
          }
        }

        // Persist updated niche_days counts inside the same atomic transaction
        const newTodayCount = Math.min(
          MAX_OFFERS_PER_NICHE,
          Math.max(0, ndCounts.get(todayKey) ?? 0, nextSlotCursor),
        );
        ndCounts.set(todayKey, newTodayCount);

        for (const dateKey of affectedDates) {
          const ref = ndRefs.get(dateKey)!;
          const finalCount = Math.min(
            MAX_OFFERS_PER_NICHE,
            Math.max(0, ndCounts.get(dateKey) ?? 0),
          );
          if (ndExists.get(dateKey)) {
            tx.update(ref, {
              count: finalCount,
              updatedAt: serverTimestamp(),
            });
          } else if (finalCount > 0) {
            tx.set(ref, {
              nicheId,
              date: dateKey,
              count: finalCount,
              maxSlots: MAX_OFFERS_PER_NICHE,
              updatedAt: serverTimestamp(),
            });
          }
        }

        return {
          expired: expiredCount,
          promoted: promotedCount,
          activeAfter: Math.max(0, actives.length - expiredCount + promotedCount),
          queuedRemaining: Math.max(0, queuedAll.length - promotedCount),
        };
      });

      expiredTotal += result.expired;
      promotedTotal += result.promoted;
      nichesReport.push({ nicheId, ...result });
    }

    return {
      mode: simulateAdvance24h ? 'simulate_24h' : 'live',
      executedAt: nowMs,
      todayKey,
      queueCutoffDate,
      expiredTotal,
      promotedTotal,
      niches: nichesReport,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'ads');
  }
}
