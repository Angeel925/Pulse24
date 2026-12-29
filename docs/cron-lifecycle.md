# Automatización del ciclo de vida (Cron Job / Cloud Function)

Este proyecto utiliza **Firebase Starter Tier** (administrado por AI Studio), donde el servidor de Node no tiene permisos IAM para `firebase-admin`. Por eso, el motor real de ciclo de vida corre hoy desde `/src/services/adLifecycle.ts` usando transacciones atómicas de Firestore protegidas por `isAdmin()` en `firestore.rules`.

Cuando actualices el proyecto a plan **Blaze** (con Cloud Billing e IAM propio), puedes desplegar la función programada o el endpoint HTTP protegido usando este contrato:

## 1. Función programada (Firebase Cloud Functions v2)

```ts
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onRequest } from 'firebase-functions/v2/https';
import { timingSafeEqual } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';

const PROJECT_ID = 'axiomatic-alliance-ftpdm';
const DATABASE_ID = 'ai-studio-pulso24-89ba66dd-fe25-4044-bcfc-353342984ce3';
const NICHES = ['tecnologia', 'comida', 'moda', 'vehiculos', 'servicios', 'hogar'] as const;
const MAX_SLOTS = 21;
const DAY_MS = 24 * 60 * 60 * 1000;

const app = getApps().length ? getApps()[0] : initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(app, DATABASE_ID);

async function runLifecycle() {
  const nowMs = Date.now();
  const todayKey = new Date(nowMs).toISOString().slice(0, 10);

  // 1. Expirar anuncios activos con expiresAt <= ahora
  const activeSnap = await db
    .collection('ads')
    .where('status', '==', 'active')
    .where('expiresAt', '<=', Timestamp.fromMillis(nowMs))
    .get();

  if (!activeSnap.empty) {
    const batch = db.batch();
    activeSnap.docs.forEach((d) => batch.update(d.ref, { status: 'expired' }));
    await batch.commit();
  }

  // 2. Por cada nicho, activar anuncios en cola hasta llegar a 21 activos
  for (const nicheId of NICHES) {
    await db.runTransaction(async (tx) => {
      const currentActive = await tx.get(
        db.collection('ads').where('nicheId', '==', nicheId).where('status', '==', 'active'),
      );
      const slotsOpen = Math.max(0, MAX_SLOTS - currentActive.size);
      if (slotsOpen === 0) return;

      const queuedSnap = await tx.get(
        db
          .collection('ads')
          .where('nicheId', '==', nicheId)
          .where('status', '==', 'queued')
          .where('scheduledDate', '<=', todayKey),
      );

      const oldestFirst = queuedSnap.docs
        .sort((a, b) => (a.data().submittedAt?.toMillis() ?? 0) - (b.data().submittedAt?.toMillis() ?? 0))
        .slice(0, slotsOpen);

      let slot = currentActive.size;
      for (const docSnap of oldestFirst) {
        slot += 1;
        tx.update(docSnap.ref, {
          status: 'active',
          scheduledDate: todayKey,
          slotNumber: slot,
          visualTag: 'Hoy',
          activatedAt: Timestamp.fromMillis(nowMs),
          expiresAt: Timestamp.fromMillis(nowMs + DAY_MS),
        });
      }

      tx.set(
        db.doc(`niche_days/${nicheId}_${todayKey}`),
        { nicheId, date: todayKey, count: slot, maxSlots: MAX_SLOTS, updatedAt: Timestamp.fromMillis(nowMs) },
        { merge: true },
      );
    });
  }
}

// Ejecución automática cada hora (cambia a '0 0 * * *' para medianoche UTC)
export const pulso24LifecycleCron = onSchedule('0 * * * *', async () => {
  await runLifecycle();
});

// Endpoint HTTP protegido con CRON_SECRET (comparación en tiempo constante)
export const pulso24LifecycleHttp = onRequest({ secrets: ['CRON_SECRET'] }, async (req, res) => {
  const expected = process.env.CRON_SECRET ?? '';
  const provided = req.header('x-cron-secret') ?? '';
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);

  if (!expected || a.length !== b.length || !timingSafeEqual(a, b)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  await runLifecycle();
  res.status(200).json({ ok: true });
});
```

## 2. Configuraciones de Cron

- **Cada hora**: `0 * * * *`
- **A medianoche UTC**: `0 0 * * *`
- **Header requerido** (si usas el endpoint HTTP): `x-cron-secret: <CRON_SECRET>`
