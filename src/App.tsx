import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AdvertiserPanel } from './components/AdvertiserPanel';
import { OfferCard } from './components/OfferCard';
import { OfferDetailModal } from './components/OfferDetailModal';
import { NICHE_ICONS } from './components/OfferVisual';
import { isAdminUser } from './config/admin';
import { useAuth } from './context/AuthContext';
import { NICHE_MAP, NICHES } from './data/niches';
import { useMarketplace } from './hooks/useMarketplace';
import { useNow } from './hooks/useNow';
import {
  MAX_OFFERS_PER_NICHE,
  NicheId,
  Offer,
  SortOption,
  ViewMode,
} from './types';

export default function App() {
  const now = useNow(1000);
  const { user, profile } = useAuth();
  const showAdminNav = isAdminUser(user, profile?.role);

  const {
    adFeeAmount,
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
    createPaidDraft,
    completeDraftPayment,
    publishOffer,
    deleteOffer,
  } = useMarketplace(now);

  const [view, setView] = useState<ViewMode>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'buyers',
  );
  const [selectedNiche, setSelectedNiche] = useState<NicheId>('tecnologia');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('expiring');
  const [selectedOffer, setSelectedOffer] = useState<Offer | null>(null);
  const [handledDeepLink, setHandledDeepLink] = useState(false);

  const navigateTo = (nextView: ViewMode) => {
    setView(nextView);
    const targetPath = nextView === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const handlePop = () => {
      setView(window.location.pathname.startsWith('/admin') ? 'admin' : 'buyers');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Open deep-linked offer (?oferta=<id>) automatically once public feed loads
  useEffect(() => {
    if (loading || handledDeepLink) return;
    const params = new URLSearchParams(window.location.search);
    const linkedId = params.get('oferta');
    if (!linkedId) {
      setHandledDeepLink(true);
      return;
    }
    const found = activeOffers.find((item) => item.id === linkedId);
    if (found) {
      setSelectedNiche(found.niche);
      setSelectedOffer(found);
      setView('buyers');
      setHandledDeepLink(true);
    }
  }, [loading, activeOffers, handledDeepLink]);

  const handleCloseOfferModal = () => {
    setSelectedOffer(null);
    if (window.location.search.includes('oferta=')) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('oferta');
      window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
    }
  };

  const totalActiveToday = activeOffers.length;
  const totalCapacity = NICHES.length * MAX_OFFERS_PER_NICHE;

  const currentNicheMeta = NICHE_MAP[selectedNiche];
  const currentNicheCount = Math.min(
    MAX_OFFERS_PER_NICHE,
    countByNiche[selectedNiche],
  );
  const currentNicheQueued = queuedByNiche[selectedNiche];
  const isNicheFull = currentNicheCount >= MAX_OFFERS_PER_NICHE;
  const slotsLeft = Math.max(0, MAX_OFFERS_PER_NICHE - currentNicheCount);
  const fillPercent = Math.min(
    100,
    (currentNicheCount / MAX_OFFERS_PER_NICHE) * 100,
  );

  const filteredOffers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeOffers
      .filter((offer) => offer.niche === selectedNiche)
      .filter((offer) => {
        if (!q) return true;
        return (
          offer.title.toLowerCase().includes(q) ||
          offer.description.toLowerCase().includes(q) ||
          offer.advertiserName.toLowerCase().includes(q)
        );
      });

    list.sort((a, b) => {
      if (sortBy === 'price_asc') return a.price - b.price;
      if (sortBy === 'newest') return b.submittedAt - a.submittedAt;
      return (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity);
    });

    return list.slice(0, MAX_OFFERS_PER_NICHE);
  }, [activeOffers, selectedNiche, searchQuery, sortBy]);

  const openPublishPanel = () => {
    navigateTo('advertiser');
  };

  const handleGoToNiche = (niche: NicheId) => {
    setSelectedNiche(niche);
    setSearchQuery('');
    navigateTo('buyers');
  };

  return (
    <div className="min-h-dvh bg-[#0B0C0F] text-[#F4F4F5] pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-[#1D202A] bg-[#0B0C0F]/92 backdrop-blur-md">
        <div className="mx-auto flex h-[54px] max-w-6xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
          <button
            type="button"
            onClick={() => navigateTo('buyers')}
            className="cursor-pointer font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Pulso<span className="text-[#FF5A1F]">24</span>
          </button>

          <nav
            aria-label="Navegación principal"
            className="hidden items-center gap-7 text-sm font-medium md:flex"
          >
            <button
              type="button"
              onClick={() => navigateTo('buyers')}
              className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'buyers'
                  ? 'border-[#FF5A1F] text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Ofertas hoy
            </button>
            <button
              type="button"
              onClick={() => navigateTo('advertiser')}
              className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                view === 'advertiser'
                  ? 'border-[#FF5A1F] text-white'
                  : 'border-transparent text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Anunciantes
            </button>
            {showAdminNav && (
              <button
                type="button"
                onClick={() => navigateTo('admin')}
                className={`inline-flex cursor-pointer items-center gap-1.5 border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  view === 'admin'
                    ? 'border-[#FF5A1F] text-white'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Admin</span>
              </button>
            )}
          </nav>

          <button
            type="button"
            onClick={openPublishPanel}
            className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#FF5A1F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#E84B12] whitespace-nowrap shrink-0 sm:min-h-[40px] sm:text-sm"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Publicar oferta</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {apiError && (
          <div
            role="alert"
            className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2.5 text-sm text-[#FFB49A]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
              <span>{apiError}</span>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              className="cursor-pointer rounded-xl bg-[#FF5A1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E84B12]"
            >
              Reintentar
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex min-h-[42vh] flex-col items-center justify-center gap-3 text-zinc-400">
            <Loader2 className="h-6 w-6 animate-spin text-[#FF5A1F]" />
            <p className="text-sm">Cargando ofertas activas desde Firestore...</p>
          </div>
        ) : view === 'buyers' ? (
          <div className="space-y-6">
            <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <h1 className="font-display text-[clamp(1.85rem,3.6vw,2.75rem)] leading-[1.08] font-bold tracking-tight text-white">
                  Ofertas frescas que duran 24 horas
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400 sm:text-[15px]">
                  Explora sin iniciar sesión. Máximo 21 anuncios activos diarios por nicho con cupo atómico en Firestore.
                </p>
              </div>
              <div className="shrink-0 sm:text-right">
                <span className="block text-xs text-zinc-400">Mercado hoy</span>
                <span className="mt-0.5 inline-flex items-center gap-1.5 font-mono text-base font-semibold text-white tabular-nums">
                  <Clock className="h-4 w-4 text-[#FF5A1F]" />
                  <span>
                    {totalActiveToday} / {totalCapacity} activas
                  </span>
                </span>
              </div>
            </section>

            <nav
              aria-label="Categorías de ofertas"
              className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0"
            >
              {NICHES.map((item) => {
                const Icon = NICHE_ICONS[item.id];
                const count = Math.min(MAX_OFFERS_PER_NICHE, countByNiche[item.id]);
                const full = count >= MAX_OFFERS_PER_NICHE;
                const active = selectedNiche === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedNiche(item.id);
                      setSearchQuery('');
                    }}
                    className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#FF5A1F] bg-[#FF5A1F]/14 text-white'
                        : 'border-[#242834] bg-[#13151B] text-zinc-300 hover:border-[#343A4B] hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-[#FF5A1F]' : 'text-zinc-400'
                      }`}
                    />
                    <span>{item.label}</span>
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        full
                          ? 'font-semibold text-[#FF5A1F]'
                          : active
                            ? 'text-zinc-200'
                            : 'text-zinc-500'
                      }`}
                    >
                      {count}/{MAX_OFFERS_PER_NICHE}
                    </span>
                  </button>
                );
              })}
            </nav>

            <section className="space-y-4 border-y border-[#1F232E] py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h2 className="font-display text-lg font-semibold text-white">
                      {currentNicheCount} / {MAX_OFFERS_PER_NICHE} ofertas activas hoy
                    </h2>
                    <span className="text-sm text-zinc-400">
                      en {currentNicheMeta.label}
                    </span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    <span
                      className={`text-xs font-medium ${
                        isNicheFull ? 'text-[#FF5A1F]' : 'text-emerald-400'
                      }`}
                    >
                      {isNicheFull
                        ? currentNicheQueued > 0
                          ? `Cupo lleno (${currentNicheQueued} en cola)`
                          : 'Cupo lleno hoy'
                        : `${slotsLeft} ${slotsLeft === 1 ? 'cupo libre' : 'cupos libres'}`}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-[#1F232E]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isNicheFull ? 'bg-[#FF5A1F]' : 'bg-zinc-200'
                      }`}
                      style={{ width: `${fillPercent}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={`Buscar en ${currentNicheMeta.shortLabel}...`}
                      aria-label={`Buscar ofertas en ${currentNicheMeta.label}`}
                      className="min-h-[40px] w-full rounded-xl border border-[#242834] bg-[#13151B] pr-9 pl-9 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none sm:w-56"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Limpiar búsqueda"
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer text-zinc-500 hover:text-white"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <select
                    aria-label="Ordenar ofertas"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="min-h-[40px] cursor-pointer rounded-xl border border-[#242834] bg-[#13151B] px-3 text-sm text-zinc-200 focus:border-[#FF5A1F] focus:outline-none"
                  >
                    <option value="expiring">Expiran pronto</option>
                    <option value="price_asc">Menor precio</option>
                    <option value="newest">Más recientes</option>
                  </select>
                </div>
              </div>
            </section>

            {filteredOffers.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#2F3547] bg-[#13151B] px-6 py-16 text-center">
                {(() => {
                  const EmptyIcon = NICHE_ICONS[selectedNiche];
                  return (
                    <div
                      className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-white/10 bg-[#0B0C0F]"
                      style={{
                        boxShadow: `0 16px 36px -14px ${currentNicheMeta.tintHex}66`,
                      }}
                    >
                      <EmptyIcon className="h-7 w-7 text-[#FF5A1F]" />
                    </div>
                  );
                })()}
                <h3 className="mx-auto mt-5 max-w-md font-display text-xl font-bold tracking-tight text-white">
                  {searchQuery
                    ? 'No encontramos coincidencias'
                    : 'Sé el primero en publicar en este nicho hoy - ¡Tu primer anuncio es gratis!'}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
                  {searchQuery
                    ? 'Prueba con otra palabra clave o cambia de nicho.'
                    : `${currentNicheMeta.label} tiene ${MAX_OFFERS_PER_NICHE} cupos disponibles ahora mismo. Tu oferta aparecerá al instante durante 24 horas con contacto directo por WhatsApp.`}
                </p>
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-5 inline-flex min-h-[42px] cursor-pointer items-center rounded-xl border border-[#242834] px-5 text-sm font-medium text-zinc-200 hover:border-zinc-500 hover:text-white"
                  >
                    Limpiar búsqueda
                  </button>
                ) : (
                  <div className="mt-6 flex flex-col items-center gap-2.5">
                    <button
                      type="button"
                      onClick={openPublishPanel}
                      className="inline-flex min-h-[46px] cursor-pointer items-center gap-2 rounded-xl bg-[#FF5A1F] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#E84B12]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Publicar oferta gratis</span>
                    </button>
                    <span className="font-mono text-xs text-zinc-500 tabular-nums">
                      0 / {MAX_OFFERS_PER_NICHE} ofertas hoy · Activa por 24 horas
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <section
                aria-label={`Ofertas activas en ${currentNicheMeta.label}`}
                className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
              >
                {filteredOffers.map((offer, index) => (
                  <OfferCard
                    key={offer.id}
                    offer={offer}
                    now={now}
                    onSelect={setSelectedOffer}
                    isFeatured={index < 3}
                  />
                ))}
              </section>
            )}
          </div>
        ) : view === 'admin' ? (
          <AdminDashboard
            now={now}
            countByNiche={countByNiche}
            queuedByNiche={queuedByNiche}
            nextSlotByNiche={nextSlotByNiche}
            priceByNiche={priceByNiche}
            onViewOffer={setSelectedOffer}
            onExitAdmin={() => navigateTo('buyers')}
          />
        ) : (
          <AdvertiserPanel
            now={now}
            adFeeAmount={adFeeAmount}
            priceByNiche={priceByNiche}
            advertiser={advertiser}
            loadingProfile={loadingProfile}
            profileReady={profileReady}
            profileError={profileError}
            onRetryLoadProfile={retryLoadProfile}
            countByNiche={countByNiche}
            queuedByNiche={queuedByNiche}
            nextSlotByNiche={nextSlotByNiche}
            myOffers={myOffers}
            myPayments={myPayments}
            cooldownRemainingMs={cooldownRemainingMs}
            isOnCooldown={isOnCooldown}
            defaultNiche={selectedNiche}
            fetchSchedulePreview={fetchSchedulePreview}
            onCreatePaidDraft={createPaidDraft}
            onCompleteDraftPayment={completeDraftPayment}
            onPublish={publishOffer}
            onDeleteOffer={deleteOffer}
            onViewOffer={setSelectedOffer}
            onGoToNiche={handleGoToNiche}
          />
        )}
      </main>

      <footer className="mt-12 border-t border-[#1D202A]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-zinc-500 sm:flex-row sm:items-center sm:px-6">
          <p className="font-display text-sm font-semibold text-zinc-300">
            Pulso<span className="text-[#FF5A1F]">24</span>
          </p>
          <p>
            Persistido en Firebase Firestore · Autenticación para anunciantes · Cupo atómico de 21/día
          </p>
        </div>
      </footer>

      <nav
        aria-label="Navegación móvil"
        className="fixed right-0 bottom-0 left-0 z-30 border-t border-[#1D202A] bg-[#0B0C0F]/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div
          className={`grid h-14 items-center ${
            showAdminNav ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateTo('buyers')}
            className={`flex h-full cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              view === 'buyers' ? 'text-[#FF5A1F]' : 'text-zinc-400'
            }`}
          >
            <LayoutGrid className="h-5 w-5" />
            <span>Ofertas</span>
          </button>
          <button
            type="button"
            onClick={() => navigateTo('advertiser')}
            className={`flex h-full cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              view === 'advertiser' ? 'text-[#FF5A1F]' : 'text-zinc-400'
            }`}
          >
            <Store className="h-5 w-5" />
            <span>Anunciantes</span>
          </button>
          {showAdminNav && (
            <button
              type="button"
              onClick={() => navigateTo('admin')}
              className={`flex h-full cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                view === 'admin' ? 'text-[#FF5A1F]' : 'text-zinc-400'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
              <span>Admin</span>
            </button>
          )}
        </div>
      </nav>

      <OfferDetailModal
        offer={selectedOffer}
        now={now}
        onClose={handleCloseOfferModal}
      />
    </div>
  );
}
