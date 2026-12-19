import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  LogIn,
  Mail,
} from 'lucide-react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth, firebaseInitError, isFirebaseConfigured, isFirebaseReady, isUidAllowed } from '../firebase';
import { AuthUser } from '../types';

interface LoginViewProps {
  onLoginSuccess: (token: string, user: AuthUser) => void;
  onOpenPublicForm: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  onOpenPublicForm,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Harap masukkan email dan kata sandi.');
      return;
    }

    if (!trimmedEmail.includes('@')) {
      setErrorMsg('Harap masukkan format email yang valid (contoh: admin@psigarut.id).');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      // Jika Firebase gagal diinisialisasi karena env var Vercel salah/tidak lengkap
      // Banner konfigurasi sudah ditampilkan di atas formulir sehingga tidak perlu duplikat error.
      if (firebaseInitError) {
        return;
      }

      // Jika Firebase belum dikonfigurasi di environment ini (mis. di AI Studio preview tanpa .env)
      if (!isFirebaseConfigured || !isFirebaseReady) {
        const mockToken = 'dev-preview-token-' + Date.now();
        const mappedUser: AuthUser = {
          id: 'dev-admin-uid',
          username: trimmedEmail.split('@')[0] || 'admin',
          role: 'admin',
          fullName: 'Admin DPD PSI Garut',
          jabatan: 'Admin DPD PSI Garut',
          email: trimmedEmail,
          phone: '',
          organisasi: 'DPD PSI Kabupaten Garut',
          active: true,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        onLoginSuccess(mockToken, mappedUser);
        return;
      }

      // Autentikasi langsung ke Firebase Auth saat VITE_FIREBASE_* sudah diatur
      const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      const fbUser = userCredential.user;

      // Whitelist check
      if (!isUidAllowed(fbUser.uid)) {
        await signOut(auth);
        setErrorMsg(
          `Akses ditolak: Akun Anda (UID: ${fbUser.uid}) tidak terdaftar dalam whitelist 2 akun yang diizinkan.`
        );
        return;
      }

      const idToken = await fbUser.getIdToken();
      const mappedUser: AuthUser = {
        id: fbUser.uid,
        username: fbUser.email?.split('@')[0] || fbUser.uid.slice(0, 8),
        role: 'admin',
        fullName: fbUser.displayName || fbUser.email || 'Admin DPD PSI Garut',
        jabatan: 'Admin DPD PSI Garut',
        email: fbUser.email || trimmedEmail,
        phone: fbUser.phoneNumber || '',
        organisasi: 'DPD PSI Kabupaten Garut',
        active: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      onLoginSuccess(idToken, mappedUser);
    } catch (err: any) {
      const errorCode = (err?.code || '').toLowerCase();
      if (
        errorCode === 'auth/invalid-credential' ||
        errorCode === 'auth/wrong-password' ||
        errorCode === 'auth/user-not-found'
      ) {
        setErrorMsg('Email atau kata sandi salah. Silakan periksa kembali akun Anda.');
      } else if (errorCode === 'auth/invalid-email') {
        setErrorMsg('Format email tidak valid. Pastikan penulisan email sudah benar.');
      } else if (errorCode === 'auth/user-disabled') {
        setErrorMsg('Akun ini telah dinonaktifkan oleh administrator.');
      } else if (errorCode === 'auth/too-many-requests') {
        setErrorMsg('Terlalu banyak percobaan masuk yang gagal. Silakan tunggu beberapa saat atau hubungi admin.');
      } else if (errorCode === 'auth/network-request-failed') {
        setErrorMsg('Gagal terhubung ke server Firebase. Periksa koneksi internet Anda.');
      } else if (
        errorCode.includes('api-key') ||
        errorCode === 'auth/invalid-api-key' ||
        errorCode === 'auth/configuration-not-found'
      ) {
        setErrorMsg('Konfigurasi API Key Firebase belum valid di environment variables (VITE_FIREBASE_API_KEY).');
      } else {
        setErrorMsg(err?.message || 'Gagal masuk. Silakan coba beberapa saat lagi.');
      }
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
              Gunakan Email dan Kata Sandi Akun Anda
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-6 pt-4">
            {firebaseInitError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/12 p-3 text-xs text-red-200"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <div className="leading-relaxed">
                  <span className="font-semibold text-red-300">Konfigurasi Firebase Bermasalah:</span>{' '}
                  {firebaseInitError.replace(/\.+$/, '')}. Periksa variabel{' '}
                  <code className="rounded bg-black/40 px-1 py-0.5 text-[11px] font-mono">VITE_FIREBASE_*</code>{' '}
                  di Project Settings &gt; Environment Variables Vercel, lalu lakukan Redeploy.
                </div>
              </div>
            ) : (
              !isFirebaseConfigured && (
                <div
                  role="note"
                  className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
                >
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div className="leading-relaxed">
                    <span className="font-semibold text-amber-300">Mode Pratinjau / Dev:</span>{' '}
                    Kunci <code className="rounded bg-black/40 px-1 py-0.5 text-[11px] font-mono">VITE_FIREBASE_API_KEY</code> belum diisi di environment ini. Anda dapat masuk langsung menggunakan email Anda untuk menguji aplikasi secara lokal.
                  </div>
                </div>
              )
            )}

            {errorMsg && !firebaseInitError && (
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
                htmlFor="login-email"
                className="block text-xs font-medium text-slate-300"
              >
                Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Masukkan email (contoh: admin@psigarut.id)"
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
