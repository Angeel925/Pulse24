import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FastForward,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../config/admin';
import { NICHE_MAP } from '../data/niches';
import { extractFriendlyFirestoreError } from '../lib/firebaseErrors';
import {
  LifecycleRunReport,
  runAdLifecycleJob,
} from '../services/adLifecycle';

/**
 * Admin/Test-only control panel for running the ad lifecycle automation
 * (expiration + FIFO queue promotion up to 21 active ads per niche) and
 * simulating a 24-hour clock jump.
 *
 * Hidden for regular users and strictly enforced by `isAdmin()` in `firestore.rules`.
 */
export const AdminLifecycleCard: React.FC = () => {
  const { user, profile } = useAuth();
  const [runningMode, setRunningMode] = useState<'live' | 'simulate_24h' | null>(null);
  const [report, setReport] = useState<LifecycleRunReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isAdminUser(user, profile?.role)) {
    return null;
  }

  const handleRun = async (simulateAdvance24h: boolean) => {
    const mode = simulateAdvance24h ? 'simulate_24h' : 'live';
    setRunningMode(mode);
    setError(null);
    try {
      const result = await runAdLifecycleJob({ simulateAdvance24h });
      setReport(result);
    } catch (err) {
      setError(extractFriendlyFirestoreError(err));
    } finally {
      setRunningMode(null);
    }
  };

  return (
    <section
      aria-label="Automatización del ciclo de vida (solo administrador)"
      className="rounded-2xl border border-dashed border-amber-500/35 bg-amber-500/5 p-5"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-amber-300">
            <span className="font-semibold">Modo prueba / Admin</span>
            <span aria-hidden="true" className="text-amber-500/50">·</span>
            <span className="text-zinc-400">Automatización temporal</span>
          </div>
          <h3 className="mt-1 font-display text-base font-semibold text-white">
            Ciclo de vida de anuncios (expiración y cola)
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-zinc-400">
            Expira los anuncios activos vencidos y promueve los más antiguos en cola (hasta 21 activos por nicho) con nuevas 24 horas en Firestore.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void handleRun(false)}
            className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[#242834] bg-[#13151B] px-3.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {runningMode === 'live' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Ejecutar ciclo ahora</span>
          </button>

          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => void handleRun(true)}
            className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {runningMode === 'simulate_24h' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FastForward className="h-3.5 w-3.5" />
            )}
            <span>Simular avance de 24h</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3 text-xs text-[#FFB49A]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
          <span>{error}</span>
        </div>
      )}

      {report && (
        <div
          role="status"
          className="mt-4 space-y-3 border-t border-amber-500/20 pt-4 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-300">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {report.mode === 'simulate_24h'
                  ? 'Avance de 24h simulado en Firestore'
                  : 'Ciclo ejecutado en Firestore'}
              </span>
            </span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>
              Expirados:{' '}
              <strong className="font-mono text-white tabular-nums">
                {report.expiredTotal}
              </strong>
            </span>
            <span aria-hidden="true" className="text-zinc-600">·</span>
            <span>
              Activados desde cola:{' '}
              <strong className="font-mono text-emerald-400 tabular-nums">
                {report.promotedTotal}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {report.niches.map((item) => (
              <div
                key={item.nicheId}
                className="rounded-xl border border-[#242834] bg-[#0B0C0F] px-3 py-2"
              >
                <span className="block truncate font-medium text-zinc-200">
                  {NICHE_MAP[item.nicheId].shortLabel}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-zinc-400 tabular-nums">
                  {item.activeAfter}/21 act · {item.queuedRemaining} cola
                </span>
                {(item.expired > 0 || item.promoted > 0) && (
                  <span className="mt-0.5 block font-mono text-[11px] tabular-nums">
                    <span className="text-[#FF5A1F]">-{item.expired}</span>
                    {' / '}
                    <span className="text-emerald-400">+{item.promoted}</span>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
