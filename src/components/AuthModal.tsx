import React, { useState } from 'react';
import { AlertCircle, Loader2, LogIn, Mail, UserPlus, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { mapAuthErrorToSpanish } from '../lib/firebaseErrors';

interface AuthFormProps {
  onSuccess?: () => void;
  title?: string;
  subtitle?: string;
}

export const AuthForm: React.FC<AuthFormProps> = ({
  onSuccess,
  title = 'Acceso para anunciantes',
  subtitle = 'Inicia sesión para publicar ofertas, ver tu cola y gestionar tus anuncios. Los compradores no necesitan cuenta.',
}) => {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      onSuccess?.();
    } catch (err) {
      setError(mapAuthErrorToSpanish(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Completa tu correo y contraseña.');
      return;
    }

    if (mode === 'signup' && password.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
      onSuccess?.();
    } catch (err) {
      setError(mapAuthErrorToSpanish(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-white">
          {title}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">
          {subtitle}
        </p>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleGoogle()}
        className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-[#2D3342] bg-[#1A1D26] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:border-zinc-500 hover:bg-[#222633] disabled:opacity-60"
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
        <span>Continuar con Google</span>
      </button>

      <div className="flex items-center gap-3 text-xs text-zinc-500">
        <span className="h-px flex-1 bg-[#242834]" />
        <span>o con tu correo</span>
        <span className="h-px flex-1 bg-[#242834]" />
      </div>

      <div className="inline-flex w-full rounded-xl border border-[#242834] bg-[#0B0C0F] p-1">
        <button
          type="button"
          onClick={() => {
            setMode('signin');
            setError(null);
          }}
          className={`flex-1 cursor-pointer rounded-lg py-2 text-xs font-medium transition-colors ${
            mode === 'signin'
              ? 'bg-[#1F2430] text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Iniciar sesión
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
          className={`flex-1 cursor-pointer rounded-lg py-2 text-xs font-medium transition-colors ${
            mode === 'signup'
              ? 'bg-[#1F2430] text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Crear cuenta
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        {mode === 'signup' && (
          <div>
            <label
              htmlFor="auth-name"
              className="text-xs font-medium text-zinc-300"
            >
              Nombre o negocio
            </label>
            <input
              id="auth-name"
              type="text"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Ej. Taller Norte"
              className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="text-xs font-medium text-zinc-300"
          >
            Correo electrónico
          </label>
          <div className="relative mt-1.5">
            <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full rounded-xl border border-[#242834] bg-[#0B0C0F] py-2.5 pr-3.5 pl-9 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="text-xs font-medium text-zinc-300"
          >
            Contraseña
          </label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mínimo 6 caracteres"
            className="mt-1.5 w-full rounded-xl border border-[#242834] bg-[#0B0C0F] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-[#FF5A1F] focus:outline-none"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#FF5A1F]/40 bg-[#FF5A1F]/10 p-3 text-xs text-[#FFB49A]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF5A1F]" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#FF5A1F] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#E84B12] disabled:opacity-60"
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : mode === 'signin' ? (
            <LogIn className="h-4 w-4" />
          ) : (
            <UserPlus className="h-4 w-4" />
          )}
          <span>{mode === 'signin' ? 'Entrar con correo' : 'Registrarme gratis'}</span>
        </button>
      </form>
    </div>
  );
};

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="relative w-full rounded-t-3xl border border-[#242834] bg-[#13151B] p-5 shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar acceso"
          className="absolute top-4 right-4 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <AuthForm
          onSuccess={() => {
            onSuccess?.();
            onClose();
          }}
        />
      </div>
    </div>
  );
};
