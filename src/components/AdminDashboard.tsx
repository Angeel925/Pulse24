import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Timestamp,
  collection,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../config/admin';
import { NICHE_MAP, NICHES } from '../data/niches';
import { db } from '../lib/firebase';
import { extractFriendlyFirestoreError } from '../lib/firebaseErrors';
import {
  approveHiddenAd,
  hideAdForModeration,
  resetUserCooldown,
  setUserSuspended,
  updateNicheAdPrice,
} from '../services/adminService';
import { deleteAdAtomically, mapAdDoc } from '../services/firestoreAds';
import {
  AdminUserRecord,
  COOLDOWN_DURATION_MS,
  MAX_OFFERS_PER_NICHE,
  NicheId,
  Offer,
  PaymentIntent,
  ScheduleSlotPreview,
} from '../types';
import {
  formatCooldownLabel,
  formatCountdownShort,
  formatDateKeySpanish,
  formatPrice,
} from '../utils/format';
import { AdminLifecycleCard } from './AdminLifecycleCard';
import { AuthForm } from './AuthModal';

type AdminTab = 'overview' | 'moderation' | 'users_pricing';
type ModerationFilter = 'active_and_queued' | 'active' | 'queued' | 'hidden' | 'all';

interface AdminDashboardProps {
  now: number;
  countByNiche: Record<NicheId, number>;
  queuedByNiche: Record<NicheId, number>;
  nextSlotByNiche: Record<NicheId, ScheduleSlotPreview>;
  priceByNiche: Record<NicheId, number>;
  onViewOffer: (offer: Offer) => void;
  onExitAdmin: () => void;
}

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return null;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  now,
  countByNiche,
  queuedByNiche,
  nextSlotByNiche,
  priceByNiche,
  onViewOffer,
  onExitAdmin,
}) => {
  const { user, profile, authReady, loadingProfile } = useAuth();
  const isAdmin = isAdminUser(user, profile?.role);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [allAds, setAllAds] = useState<Offer[]>([]);
  const [allUsers, setAllUsers] = useState<AdminUserRecord[]>([]);
  const [allPayments, setAllPayments] = useState<PaymentIntent[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Moderation filters
  const [modFilter, setModFilter] = useState<ModerationFilter>('active_and_queued');
  const [modNiche, setModNiche] = useState<NicheId | 'all'>('all');
  const [modSearch, setModSearch] = useState('');

  // Editable prices per niche
  const [priceDrafts, setPriceDrafts] = useState<Record<NicheId, string>>(() => ({
    tecnologia: String(priceByNiche.tecnologia),
    comida: String(priceByNiche.comida),
    moda: String(priceByNiche.moda),
    vehiculos: String(priceByNiche.vehiculos),
    servicios: String(priceByNiche.servicios),
    hogar: String(priceByNiche.hogar),
  }));

  useEffect(() => {
    setPriceDrafts({
      tecnologia: String(priceByNiche.tecnologia),
      comida: String(priceByNiche.comida),
      moda: String(priceByNiche.moda),
      vehiculos: String(priceByNiche.vehiculos),
      servicios: String(priceByNiche.servicios),
      hogar: String(priceByNiche.hogar),
    });
  }, [
    priceByNiche.tecnologia,
    priceByNiche.comida,
    priceByNiche.moda,
    priceByNiche.vehiculos,
    priceByNiche.servicios,
    priceByNiche.hogar,
  ]);

  // Real-time admin listeners (only attach when verified admin is active)
  useEffect(() => {
    if (!isAdmin) return;
    setLoadingData(true);

    let adsLoaded = false;
    let usersLoaded = false;
    let paymentsLoaded = false;
    const markDone = () => {
      if (adsLoaded && usersLoaded && paymentsLoaded) setLoadingData(false);
    };

    const unsubAds = onSnapshot(
      query(collection(db, 'ads'), limit(400)),
      (snap) => {
        const list = snap.docs
          .map((d) => mapAdDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.submittedAt - a.submittedAt);
        setAllAds(list);
        adsLoaded = true;
        markDone();
      },
      (error) => {
        console.error('Admin ads listener error:', error);
        setActionError(extractFriendlyFirestoreError(error));
        adsLoaded = true;
        markDone();
      },
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(300)),
      (snap) => {
        const list: AdminUserRecord[] = snap.docs
          .map((d) => {
            const data = d.data() as Record<string, unknown>;
            return {
              uid: d.id,
              email: String(data.email ?? ''),
              displayName: String(data.displayName ?? ''),
              role: (data.role === 'admin' ? 'admin' : 'user') as AdminUserRecord['role'],
              suspended: Boolean(data.suspended),
              hasUsedFreeAd: Boolean(data.hasUsedFreeAd),
              lastAdSubmittedAt: toMillis(data.lastAdSubmittedAt),
              createdAt: toMillis(data.createdAt),
            };
          })
          .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        setAllUsers(list);
        usersLoaded = true;
        markDone();
      },
      (error) => {
        console.error('Admin users listener error:', error);
        setActionError(extractFriendlyFirestoreError(error));
        usersLoaded = true;
        markDone();
      },
    );

    const unsubPayments = onSnapshot(
      query(collection(db, 'payments'), limit(300)),
      (snap) => {
        const list: PaymentIntent[] = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? ''),
            nicheId: String(data.nicheId ?? 'tecnologia') as NicheId,
            scheduledDate: String(data.scheduledDate ?? ''),
            amount: Number(data.amount ?? 19),
            currency: 'USD',
            status: (data.status === 'consumed' || data.status === 'paid'
              ? data.status
              : 'pending') as PaymentIntent['status'],
            reference: String(data.reference ?? ''),
            createdAt: toMillis(data.createdAt) ?? 0,
            paidAt: toMillis(data.paidAt),
            consumedAt: toMillis(data.consumedAt),
          };
        });
        setAllPayments(list);
        paymentsLoaded = true;
        markDone();
      },
      (error) => {
        console.error('Admin payments listener error:', error);
        setActionError(extractFriendlyFirestoreError(error));
        paymentsLoaded = true;
        markDone();
      },
    );

    return () => {
      unsubAds();
      unsubUsers();
      unsubPayments();
    };
  }, [isAdmin]);

  const showSuccess = (msg: string) => {
    setActionError(null);
    setActionSuccess(msg);
    window.setTimeout(() => {
      setActionSuccess((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  // Metrics for Tab 1
  const freeAdsUsed = useMemo(
    () => allUsers.filter((u) => u.hasUsedFreeAd).length,
    [allUsers],
  );
  const completedPayments = useMemo(
    () => allPayments.filter((p) => p.status === 'paid' || p.status === 'consumed'),
    [allPayments],
  );
  const totalRevenueUsd = useMemo(
    () => completedPayments.reduce((acc, p) => acc + p.amount, 0),
    [completedPayments],
  );
  const totalActiveToday = useMemo(
    () => NICHES.reduce((acc, n) => acc + Math.min(MAX_OFFERS_PER_NICHE, countByNiche[n.id]), 0),
    [countByNiche],
  );
  const totalQueuedAll = useMemo(
    () => NICHES.reduce((acc, n) => acc + queuedByNiche[n.id], 0),
    [queuedByNiche],
  );

  // Filtered ads for Tab 2
  const moderatedAds = useMemo(() => {
    const q = modSearch.trim().toLowerCase();
    return allAds.filter((offer) => {
      if (modNiche !== 'all' && offer.niche !== modNiche) return false;
      if (modFilter === 'active_and_queued') {
        if (offer.status !== 'active' && offer.status !== 'queued') return false;
      } else if (modFilter !== 'all' && offer.status !== modFilter) {
        return false;
      }
      if (!q) return true;
      return (
        offer.title.toLowerCase().includes(q) ||
        offer.advertiserName.toLowerCase().includes(q) ||
        offer.description.toLowerCase().includes(q)
      );
    });
  }, [allAds, modFilter, modNiche, modSearch]);

  const modCounts = useMemo(
    () => ({
      active: allAds.filter((a) => a.status === 'active').length,
      queued: allAds.filter((a) => a.status === 'queued').length,
      hidden: allAds.filter((a) => a.status === 'hidden').length,
    }),
    [allAds],
  );

  // Auth & Role Gate
  if (!authReady || (user && loadingProfile)) {
    return (
      <div className="flex min-h-[45vh] flex-col items-center justify-center gap-3 text-zinc-400">
        <Loader2 className="h-6 w-6 animate-spin text-[#FF5A1F]" />
        <p className="text-sm">Verificando credenciales de administrador...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <button
          type="button"
          onClick={onExitAdmin}
          className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Volver a ofertas</span>
        </button>
        <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-6 sm:p-7">
          <div className="mb-4 flex items-center gap-2 text-xs font-semibold text-amber-300">
            <ShieldCheck className="h-4 w-4" />
            <span>Acceso privado `/admin`</span>
          </div>
          <AuthForm />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#FF5A1F]/35 bg-[#13151B] p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 text-[#FF5A1F]">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-white">
          Acceso restringido
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          Esta sección requiere una cuenta verificada con{' '}
          <code className="rounded bg-[#0B0C0F] px-1.5 py-0.5 font-mono text-xs text-zinc-200">
            role: &quot;admin&quot;
          </code>{' '}
          en Firestore. Tu sesión actual ({user.email}) no tiene permisos de administración.
        </p>
        <button
          type="button"
          onClick={onExitAdmin}
          className="mt-6 inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#FF5A1F] px-5 text-sm font-semibold text-white hover:bg-[#E84B12]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver a ofertas</span>
        </button>
      </div>
    );
  }

  // Action handlers
  const handleToggleHide = async (offer: Offer) => {
    setBusyKey(`mod_${offer.id}`);
    setActionError(null);
    try {
      if (offer.status === 'hidden') {
        await approveHiddenAd(offer);
        showSuccess(`Anuncio aprobado y restaurado: "${offer.title}".`);
      } else {
        await hideAdForModeration(offer);
        showSuccess(`Anuncio ocultado del feed público: "${offer.title}".`);
      }
    } catch (err) {
      setActionError(extractFriendlyFirestoreError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteAd = async (offer: Offer) => {
    setBusyKey(`del_${offer.id}`);
    setActionError(null);
    try {
      await deleteAdAtomically(offer);
      showSuccess(
        offer.status === 'active' || offer.status === 'queued'
          ? `Anuncio eliminado y cupo liberado en ${NICHE_MAP[offer.niche].label}.`
          : 'Anuncio eliminado correctamente.',
      );
    } catch (err) {
      setActionError(extractFriendlyFirestoreError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveNichePrice = async (nicheId: NicheId) => {
    const parsed = Number(priceDrafts[nicheId]);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10000) {
      setActionError('Ingresa un precio válido entre $1 y $10,000 USD.');
      return;
    }
    setBusyKey(`price_${nicheId}`);
    setActionError(null);
    try {
      await updateNicheAdPrice(nicheId, parsed);
      showSuccess(`Tarifa de ${NICHE_MAP[nicheId].label} actualizada a $${parsed} USD.`);
    } catch (err) {
      setActionError(extractFriendlyFirestoreError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleResetCooldown = async (target: AdminUserRecord) => {
    setBusyKey(`cd_${target.uid}`);
    setActionError(null);
    try {
      await resetUserCooldown(target.uid);
      showSuccess(`Enfriamiento de 72h reiniciado para ${target.email}.`);
    } catch (err) {
      setActionError(extractFriendlyFirestoreError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSuspend = async (target: AdminUserRecord) => {
    setBusyKey(`susp_${target.uid}`);
    setActionError(null);
    try {
      await setUserSuspended(target.uid, !target.suspended);
      showSuccess(
        !target.suspended
          ? `Cuenta suspendida: ${target.email}.`
          : `Cuenta reactivada: ${target.email}.`,
      );
    } catch (err) {
      setActionError(extractFriendlyFirestoreError(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Tabs */}
      <div className="flex flex-col gap-4 border-b border-[#242834] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <button
            type="button"
            onClick={onExitAdmin}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver al feed público</span>
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Administración
            </h1>
            <span className="font-mono text-xs text-zinc-500">/admin</span>
          </div>
          <p className="mt-1 text-xs text-zinc-400">
            Sesión verificada con rol <strong className="text-emerald-400">admin</strong> · {user.email}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Secciones de administración"
          className="flex flex-wrap gap-1 rounded-xl border border-[#242834] bg-[#13151B] p-1"
        >
          {(
            [
              { id: 'overview', label: 'Resumen del día' },
              { id: 'moderation', label: 'Moderación' },
              { id: 'users_pricing', label: 'Anunciantes y precios' },
            ] as { id: AdminTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`min-h-[38px] cursor-pointer rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                tab === item.id
                  ? 'bg-[#FF5A1F] text-white'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feedback banners */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3.5 text-sm text-[#FFB49A]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-sm text-emerald-200"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {loadingData ? (
        <div className="flex min-h-[36vh] flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-[#FF5A1F]" />
          <p className="text-sm">Cargando datos administrativos desde Firestore...</p>
        </div>
      ) : tab === 'overview' ? (
        <div className="space-y-6">
          {/* Quick KPI strip */}
          <section
            aria-label="Métricas rápidas"
            className="grid grid-cols-2 gap-4 lg:grid-cols-4"
          >
            <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-5">
              <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>Gratuitos usados</span>
              </span>
              <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
                {freeAdsUsed}
              </p>
              <span className="mt-1 block text-[11px] text-zinc-500">
                de {allUsers.length} cuentas
              </span>
            </div>

            <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-5">
              <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                <CheckCircle2 className="h-3.5 w-3.5 text-amber-300" />
                <span>Anuncios pagados</span>
              </span>
              <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
                {completedPayments.length}
              </p>
              <span className="mt-1 block text-[11px] text-zinc-500">
                órdenes confirmadas
              </span>
            </div>

            <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-5">
              <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                <DollarSign className="h-3.5 w-3.5 text-[#FF5A1F]" />
                <span>Ingresos totales</span>
              </span>
              <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
                ${totalRevenueUsd.toLocaleString('es-MX', { maximumFractionDigits: 2 })}
              </p>
              <span className="mt-1 block text-[11px] text-zinc-500">
                USD registrados
              </span>
            </div>

            <div className="rounded-2xl border border-[#242834] bg-[#13151B] p-5">
              <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Clock className="h-3.5 w-3.5 text-zinc-300" />
                <span>Activos hoy</span>
              </span>
              <p className="mt-2 font-mono text-3xl font-bold text-white tabular-nums">
                {totalActiveToday}
                <span className="text-lg font-normal text-zinc-500">/{NICHES.length * MAX_OFFERS_PER_NICHE}</span>
              </p>
              <span className="mt-1 block text-[11px] text-zinc-500">
                {totalQueuedAll} en cola global
              </span>
            </div>
          </section>

          {/* Niches daily capacity table */}
          <section className="overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B]">
            <div className="border-b border-[#242834] px-5 py-4">
              <h2 className="font-display text-lg font-semibold text-white">
                Estado diario por nicho
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Ocupación actual, cola automática y días de espera antes del próximo cupo libre.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-[#242834] bg-[#0F1117] text-xs font-medium text-zinc-400">
                  <tr>
                    <th className="px-5 py-3">Nicho</th>
                    <th className="px-5 py-3">Cupos activos hoy</th>
                    <th className="px-5 py-3 text-right">En cola</th>
                    <th className="px-5 py-3 text-right">Días de espera</th>
                    <th className="px-5 py-3 text-right">Tarifa actual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242834]">
                  {NICHES.map((niche) => {
                    const activeCount = Math.min(MAX_OFFERS_PER_NICHE, countByNiche[niche.id]);
                    const queuedCount = queuedByNiche[niche.id];
                    const waitDays = nextSlotByNiche[niche.id]?.dayOffset ?? 0;
                    const isFull = activeCount >= MAX_OFFERS_PER_NICHE;
                    const pct = Math.min(100, (activeCount / MAX_OFFERS_PER_NICHE) * 100);

                    return (
                      <tr key={niche.id} className="hover:bg-[#171A22]">
                        <td className="px-5 py-3.5 font-medium text-white">
                          {niche.label}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <span
                              className={`w-12 font-mono text-xs font-semibold tabular-nums ${
                                isFull ? 'text-[#FF5A1F]' : 'text-zinc-200'
                              }`}
                            >
                              {activeCount}/{MAX_OFFERS_PER_NICHE}
                            </span>
                            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[#242834]">
                              <div
                                className={`h-full rounded-full ${
                                  isFull ? 'bg-[#FF5A1F]' : 'bg-emerald-400'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-zinc-200">
                          {queuedCount}
                        </td>
                        <td className="px-5 py-3.5 text-right text-xs">
                          {waitDays === 0 ? (
                            <span className="font-medium text-emerald-400">
                              Disponible hoy
                            </span>
                          ) : (
                            <span className="font-mono font-semibold text-amber-300 tabular-nums">
                              {waitDays} {waitDays === 1 ? 'día' : 'días'}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-white tabular-nums">
                          ${priceByNiche[niche.id]} USD
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <AdminLifecycleCard />
        </div>
      ) : tab === 'moderation' ? (
        <section aria-label="Moderación de anuncios" className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'active_and_queued', label: 'Activos y en cola', count: modCounts.active + modCounts.queued },
                  { id: 'active', label: 'Activos', count: modCounts.active },
                  { id: 'queued', label: 'En cola', count: modCounts.queued },
                  { id: 'hidden', label: 'Ocultos', count: modCounts.hidden },
                  { id: 'all', label: 'Todos', count: allAds.length },
                ] as { id: ModerationFilter; label: string; count: number }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setModFilter(f.id)}
                  className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium whitespace-nowrap ${
                    modFilter === f.id
                      ? 'border-[#FF5A1F] bg-[#FF5A1F]/14 text-white'
                      : 'border-[#242834] bg-[#13151B] text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className="font-mono tabular-nums opacity-80">{f.count}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                <input
                  type="search"
                  value={modSearch}
                  onChange={(e) => setModSearch(e.target.value)}
                  placeholder="Buscar título o anunciante..."
                  className="min-h-[38px] w-full rounded-xl border border-[#242834] bg-[#13151B] pr-3 pl-9 text-xs text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none sm:w-52"
                />
              </div>
              <select
                aria-label="Filtrar por nicho"
                value={modNiche}
                onChange={(e) => setModNiche(e.target.value as NicheId | 'all')}
                className="min-h-[38px] rounded-xl border border-[#242834] bg-[#13151B] px-3 text-xs text-zinc-200 focus:border-[#FF5A1F] focus:outline-none"
              >
                <option value="all">Todos los nichos</option>
                {NICHES.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {moderatedAds.length === 0 ? (
            <div className="rounded-2xl border border-[#242834] bg-[#13151B] px-6 py-14 text-center">
              <p className="font-display text-lg font-semibold text-white">
                No hay anuncios para este filtro
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                Cambia el filtro de estado o de nicho para revisar otras publicaciones.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#242834] overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B]">
              {moderatedAds.map((offer) => {
                const isHidden = offer.status === 'hidden';
                const isActive = offer.status === 'active';
                const isQueued = offer.status === 'queued';
                const canToggleVisibility = isActive || isQueued || isHidden;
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-semibold ${
                            isActive
                              ? 'text-emerald-400'
                              : isQueued
                                ? 'text-amber-300'
                                : isHidden
                                  ? 'text-[#FF5A1F]'
                                  : 'text-zinc-500'
                          }`}
                        >
                          {isActive
                            ? 'Activo'
                            : isQueued
                              ? 'En cola'
                              : isHidden
                                ? 'Oculto'
                                : offer.status === 'pending_payment'
                                  ? 'Pendiente de pago'
                                  : 'Finalizado'}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-300">{NICHE_MAP[offer.niche].label}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="truncate text-zinc-400">{offer.advertiserName}</span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="font-mono text-zinc-200 tabular-nums">
                          {formatPrice(offer.price, offer.currency)}
                        </span>
                      </div>

                      <h3 className="truncate font-display text-base font-semibold text-white">
                        {offer.title}
                      </h3>

                      <p className="font-mono text-xs text-zinc-400 tabular-nums">
                        {isActive && `Expira en ${formatCountdownShort(msLeft)} · Cupo ${offer.slotNumber}/21`}
                        {isQueued && `Cola para ${formatDateKeySpanish(offer.scheduledDate)} · Cupo ${offer.slotNumber}/21`}
                        {isHidden && `Oculto del feed público (antes: ${offer.previousStatus ?? 'activo'})`}
                        {!isActive && !isQueued && !isHidden && offer.scheduledDate}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {canToggleVisibility && (
                        <button
                          type="button"
                          disabled={busyKey === `mod_${offer.id}`}
                          onClick={() => void handleToggleHide(offer)}
                          className={`inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold disabled:opacity-50 ${
                            isHidden
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                          }`}
                        >
                          {busyKey === `mod_${offer.id}` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isHidden ? (
                            <Eye className="h-3.5 w-3.5" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" />
                          )}
                          <span>{isHidden ? 'Aprobar' : 'Ocultar'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onViewOffer(offer)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#242834] px-3 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Ver</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `del_${offer.id}`}
                        onClick={() => void handleDeleteAd(offer)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#242834] px-3 text-xs font-medium text-zinc-400 hover:border-[#FF5A1F]/50 hover:text-[#FF5A1F] disabled:opacity-50"
                      >
                        {busyKey === `del_${offer.id}` ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {/* Dynamic Pricing per Niche */}
          <section className="rounded-2xl border border-[#242834] bg-[#13151B] p-5 sm:p-6">
            <div className="mb-5">
              <h2 className="font-display text-lg font-semibold text-white">
                Precio por anuncio según nicho (USD)
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Ajusta la tarifa en nichos con mucha cola. Los cambios se aplican al instante en el formulario y en las reglas de seguridad de Firestore.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {NICHES.map((niche) => {
                const activeCount = countByNiche[niche.id];
                const queuedCount = queuedByNiche[niche.id];
                const isSaving = busyKey === `price_${niche.id}`;
                return (
                  <div
                    key={niche.id}
                    className="rounded-xl border border-[#242834] bg-[#0B0C0F] p-4"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-white">{niche.label}</span>
                      <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        {activeCount}/21 hoy · {queuedCount} cola
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <div className="relative flex-1">
                        <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-xs text-zinc-500">
                          $
                        </span>
                        <input
                          type="number"
                          min="1"
                          max="10000"
                          step="1"
                          aria-label={`Precio USD para ${niche.label}`}
                          value={priceDrafts[niche.id]}
                          onChange={(e) =>
                            setPriceDrafts((prev) => ({
                              ...prev,
                              [niche.id]: e.target.value,
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#242834] bg-[#13151B] pr-3 pl-7 font-mono text-sm text-white tabular-nums focus:border-[#FF5A1F] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => void handleSaveNichePrice(niche.id)}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#FF5A1F] px-3.5 text-xs font-semibold text-white hover:bg-[#E84B12] disabled:opacity-50"
                      >
                        {isSaving ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span>Guardar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Registered Advertisers Table */}
          <section className="overflow-hidden rounded-2xl border border-[#242834] bg-[#13151B]">
            <div className="flex items-center justify-between border-b border-[#242834] px-5 py-4">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
                  <Users className="h-4 w-4 text-zinc-400" />
                  <span>Anunciantes ({allUsers.length})</span>
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Reinicia el enfriamiento de 72 horas o suspende cuentas que abusen del sistema.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-[#242834] bg-[#0F1117] text-xs font-medium text-zinc-400">
                  <tr>
                    <th className="px-5 py-3">Usuario</th>
                    <th className="px-5 py-3">Rol</th>
                    <th className="px-5 py-3">Gratis</th>
                    <th className="px-5 py-3">Cooldown 72h</th>
                    <th className="px-5 py-3">Estado</th>
                    <th className="px-5 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#242834]">
                  {allUsers.map((account) => {
                    const cooldownRemaining =
                      account.lastAdSubmittedAt !== null
                        ? Math.max(0, account.lastAdSubmittedAt + COOLDOWN_DURATION_MS - now)
                        : 0;
                    const isSelf = account.uid === user.uid;

                    return (
                      <tr key={account.uid} className="hover:bg-[#171A22]">
                        <td className="px-5 py-3.5">
                          <span className="block font-medium text-white">
                            {account.displayName || 'Sin nombre'}
                          </span>
                          <span className="block text-xs text-zinc-400">
                            {account.email}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <span
                            className={
                              account.role === 'admin'
                                ? 'font-semibold text-emerald-400'
                                : 'text-zinc-400'
                            }
                          >
                            {account.role}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <span
                            className={
                              account.hasUsedFreeAd
                                ? 'text-zinc-400'
                                : 'font-medium text-emerald-400'
                            }
                          >
                            {account.hasUsedFreeAd ? 'Usado' : 'Disponible'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-xs tabular-nums">
                          {cooldownRemaining > 0 ? (
                            <span className="text-[#FF5A1F]">
                              {formatCooldownLabel(cooldownRemaining)}
                            </span>
                          ) : (
                            <span className="text-zinc-500">Sin cooldown</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <span
                            className={
                              account.suspended
                                ? 'font-semibold text-[#FF5A1F]'
                                : 'text-emerald-400'
                            }
                          >
                            {account.suspended ? 'Suspendido' : 'Activo'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              disabled={
                                cooldownRemaining <= 0 ||
                                busyKey === `cd_${account.uid}`
                              }
                              onClick={() => void handleResetCooldown(account)}
                              className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border border-[#242834] px-2.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                            >
                              {busyKey === `cd_${account.uid}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>Resetear 72h</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSelf || busyKey === `susp_${account.uid}`}
                              onClick={() => void handleToggleSuspend(account)}
                              className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg border px-2.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap ${
                                account.suspended
                                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'border-[#FF5A1F]/40 bg-[#FF5A1F]/10 text-[#FFB49A] hover:bg-[#FF5A1F]/20'
                              }`}
                            >
                              {busyKey === `susp_${account.uid}` ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Ban className="h-3.5 w-3.5" />
                              )}
                              <span>{account.suspended ? 'Reactivar' : 'Suspender'}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
