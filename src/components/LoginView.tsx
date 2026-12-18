import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
  User,
} from 'lucide-react';
import { AuthUser } from '../types';

interface LoginViewProps {
  onLoginSuccess: (token: string, user: AuthUser) => void;
  onOpenPublicForm: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  onOpenPublicForm,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setErrorMsg('Harap masukkan username dan password.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password }),
      });

      const contentType = resp.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? ((await resp.json()) as {
            ok?: boolean;
            token?: string;
            user?: AuthUser;
            error?: string;
          })
        : { error: `Server mengembalikan respons tidak valid (HTTP ${resp.status}).` };

      if (!resp.ok || !payload.token || !payload.user) {
        setErrorMsg(payload.error || 'Username atau password salah.');
        return;
      }

      onLoginSuccess(payload.token, payload.user);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menghubungi server. Coba beberapa saat lagi.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#080C17] px-4 py-10 text-slate-100">
      {/* Subtle ambient radial crimson accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-red-600/12 blur-[120px]"
      />

      <div className="relative w-full max-w-md">
        {/* Unified Single Login Container */}
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0D1322] shadow-2xl">
          {/* Brand Header Section */}
          <div className="p-6 pb-2 text-center">
            <div className="flex items-center justify-center">
              <img
                src="/assets/aistudio/24Artboard_25_300x_65d44add.png"
                alt="Logo PSI"
                className="h-14 w-auto select-none object-contain"
              />
            </div>
            <h1 className="mt-4 font-display text-xl font-bold tracking-tight text-white">
              LOGIN SIAP PSI GARUT
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Gunakan Username atau Email dan Kata Sandi Akun Anda
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6 pt-4">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-username"
                className="block text-xs font-medium text-slate-300"
              >
                Username
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Masukkan username"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#080C17] py-2.5 pr-3 pl-9 text-sm text-white placeholder:text-slate-500 focus:border-red-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#080C17] py-2.5 pr-10 pl-9 text-sm text-white placeholder:text-slate-500 focus:border-red-500/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>Masuk</span>
                </>
              )}
            </button>
          </form>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] bg-[#0A0F1D] px-6 py-3.5 text-xs text-slate-400">
            <span>Calon anggota ingin verifikasi?</span>
            <button
              type="button"
              onClick={onOpenPublicForm}
              className="inline-flex items-center gap-1 font-medium text-red-400 transition-colors hover:text-red-300"
            >
              <span>Buka Formulir Publik</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-slate-400">
          Sistem Informasi Administrasi Partai - PSI Kabupaten Garut
        </p>
      </div>
    </div>
  );
};
