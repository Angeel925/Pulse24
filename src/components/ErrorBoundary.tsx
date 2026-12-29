import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[#0B0C0F] p-6 text-zinc-100">
          <div className="max-w-md rounded-2xl border border-[#242834] bg-[#13151B] p-6 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-[#FF5A1F]" />
            <h1 className="mt-4 font-display text-xl font-bold text-white">
              Algo salió mal
            </h1>
            <p className="mt-2 text-sm text-zinc-400">
              No pudimos completar esta operación. Recarga la página para volver a intentarlo.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl bg-[#FF5A1F] px-5 text-sm font-semibold text-white hover:bg-[#E84B12]"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Recargar</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
