import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan yang tidak terduga pada aplikasi.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application render error caught by ErrorBoundary:', error, info);
  }

  handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#080C17] px-4 py-10 text-slate-100">
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-[#0D1322] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
                <AlertCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold text-white">
                  Aplikasi Mengalami Kendala
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Terjadi error saat memuat antarmuka. Silakan muat ulang halaman atau periksa
                  konfigurasi environment variables di Vercel.
                </p>
              </div>
            </div>

            {this.state.errorMessage && (
              <div className="mt-4 overflow-x-auto rounded-lg border border-white/[0.08] bg-[#080C17] p-3 font-mono text-[11px] leading-relaxed text-red-300">
                {this.state.errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Muat Ulang Halaman</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
