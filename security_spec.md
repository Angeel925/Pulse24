# Especificación de Seguridad — Pulso24

## 1. Invariantes de datos

1. **Aislamiento de PII (`users`)**: Solo el propietario autenticado (`request.auth.uid == userId`) puede leer o actualizar su propio perfil. Prohibido `list` sobre `/users`.
2. **Lectura pública controlada (`niches`, `niche_days`, `ads` activos)**: Los compradores sin sesión pueden leer el catálogo de nichos, los cupos por día y exclusivamente los anuncios con `status == 'active'`. Los anuncios `queued` y `expired` solo son visibles por su `ownerId`.
3. **Primer anuncio gratuito y enfriamiento de 72 horas**:
   - Al crear `/users/{uid}`, `hasUsedFreeAd` debe ser `false` y `lastAdSubmittedAt` debe ser `null`.
   - Ningún cliente puede resetear `hasUsedFreeAd` a `false` ni retroceder `lastAdSubmittedAt`.
   - Al crear un anuncio en `/ads/{adId}`, la misma transacción debe actualizar `/users/{uid}` con `hasUsedFreeAd: true` y `lastAdSubmittedAt == request.time`, cumpliendo `request.time >= old.lastAdSubmittedAt + 72h` (o `old.lastAdSubmittedAt == null`).
4. **Asignación atómica del cupo #21 (`niche_days/{nicheId}_{date}`)**:
   - Cada documento `niche_days/{nicheId}_{date}` mantiene `count` en `[0, 21]` y `maxSlots == 21`.
   - Toda creación en `/ads/{adId}` verifica mediante `getAfter()` que `niche_days/{nicheId}_{scheduledDate}` se incrementó atómicamente con `count <= 21` y `updatedAt == request.time`.
   - Si dos transacciones concurrentes intentan tomar el cupo #21, Firestore aborta y reintenta la segunda, que lee `count == 21` y programa automáticamente el anuncio en el siguiente día libre (`queued`).
5. **Integridad de pagos (`payments`)**:
   - Si `users/{uid}.hasUsedFreeAd == true`, todo nuevo anuncio exige `billingType == 'paid'`, `paymentStatus == 'paid'` y una transición atómica `paid -> consumed` en `/payments/{paymentId}` mediante `getAfter()`.
   - Estado terminal `consumed` bloqueado contra modificaciones futuras; eliminación prohibida.
6. **Integridad temporal**: Todos los sellos de tiempo (`createdAt`, `updatedAt`, `submittedAt`, `activatedAt`, `paidAt`, `consumedAt`) se validan estrictamente contra `request.time`, y `expiresAt == request.time + 24h` cuando `status == 'active'`.

## 2. Payloads maliciosos ("Dirty Dozen")

1. Lectura de perfil ajeno `GET /users/victim-uid` → `PERMISSION_DENIED`.
2. Creación de perfil con `hasUsedFreeAd: false` y campo fantasma `isAdmin: true` → `PERMISSION_DENIED`.
3. Actualización de perfil para revertir `hasUsedFreeAd` de `true` a `false` → `PERMISSION_DENIED`.
4. Publicación de anuncio con `ownerId` suplantado → `PERMISSION_DENIED`.
5. Publicación de segundo anuncio antes de 72 horas desde `lastAdSubmittedAt` → `PERMISSION_DENIED`.
6. Publicación de segundo anuncio con `billingType: 'free'` cuando `hasUsedFreeAd == true` → `PERMISSION_DENIED`.
7. Publicación de anuncio `active` con `expiresAt` manipulado a +30 días → `PERMISSION_DENIED`.
8. Publicación de anuncio sin incrementar `niche_days/{nicheId}_{date}` en la misma transacción → `PERMISSION_DENIED`.
9. Incremento de `niche_days.count` de `21` a `22` → `PERMISSION_DENIED`.
10. Reutilización de un `paymentId` con estado `consumed` → `PERMISSION_DENIED`.
11. Consulta `list` de anuncios `queued` pertenecientes a otro anunciante → `PERMISSION_DENIED`.
12. Inyección de ID con caracteres inválidos o > 128 chars en `/ads/{adId}` → `PERMISSION_DENIED`.
