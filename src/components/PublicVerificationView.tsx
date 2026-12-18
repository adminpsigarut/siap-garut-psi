import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  ShieldCheck,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { PublicPortalSettings, PublicSubmissionDto } from '../types';
import { formatFileSize } from '../utils/formatters';

interface PublicVerificationViewProps {
  isAdminPreview?: boolean;
  onExitPreview?: () => void;
  onSubmissionSuccess?: (submission: PublicSubmissionDto) => void;
}

export const PublicVerificationView: React.FC<PublicVerificationViewProps> = ({
  isAdminPreview = false,
  onExitPreview,
  onSubmissionSuccess,
}) => {
  const [settings, setSettings] = useState<PublicPortalSettings>({
    enabled: true,
    title: 'Verifasi Anggota PSI Kabupaten Garut',
    description:
      'Unggah foto/PDF KTP, Surat Pernyataan Anggota (SPA), dan Video Verifikasi Anda. Data akan otomatis diekstrak dan masuk ke database anggota PSI Kabupaten Garut.',
  });
  const [loadingSettings, setLoadingSettings] = useState(true);

  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [spaFile, setSpaFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);

  const [ktpPreviewUrl, setKtpPreviewUrl] = useState<string>('');
  const [spaPreviewUrl, setSpaPreviewUrl] = useState<string>('');
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedSubmission, setCompletedSubmission] = useState<PublicSubmissionDto | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/public/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicPortalSettings | null) => {
        if (active && data) {
          setSettings(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSettings(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    document.title = settings.title || 'Verifasi Anggota PSI Kabupaten Garut';
  }, [settings.title]);

  useEffect(() => {
    if (!ktpFile || !ktpFile.type.startsWith('image/')) {
      setKtpPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(ktpFile);
    setKtpPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [ktpFile]);

  useEffect(() => {
    if (!spaFile || !spaFile.type.startsWith('image/')) {
      setSpaPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(spaFile);
    setSpaPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [spaFile]);

  useEffect(() => {
    if (!videoFile) {
      setVideoPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videoFile]);

  const handleReset = () => {
    setKtpFile(null);
    setSpaFile(null);
    setVideoFile(null);
    setErrorMsg(null);
    setUploadProgress(0);
    setStageText('');
    setCompletedSubmission(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!ktpFile || !spaFile || !videoFile) {
      setErrorMsg('Harap lengkapi ketiga file wajib: KTP, SPA, dan Video Verifikasi.');
      return;
    }

    setSubmitting(true);
    setUploadProgress(0);
    setStageText('Mengunggah KTP, SPA, dan Video...');

    const formData = new FormData();
    formData.append('ktp', ktpFile, ktpFile.name);
    formData.append('spa', spaFile, spaFile.name);
    formData.append('video', videoFile, videoFile.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/public/verify', true);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        setUploadProgress(pct);
        if (pct >= 98) {
          setStageText('Membaca & mengekstrak data dari KTP dan SPA secara otomatis...');
        }
      }
    };

    xhr.onload = () => {
      setSubmitting(false);
      let parsed: { ok?: boolean; submission?: PublicSubmissionDto; error?: string } | null = null;
      try {
        parsed = JSON.parse(xhr.responseText || '{}');
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.ok && parsed.submission) {
        setUploadProgress(100);
        setCompletedSubmission(parsed.submission);
        onSubmissionSuccess?.(parsed.submission);
      } else {
        setErrorMsg(
          parsed?.error ||
            'Gagal memproses verifikasi. Pastikan foto/PDF KTP & SPA jelas terbaca lalu coba lagi.'
        );
      }
    };

    xhr.onerror = () => {
      setSubmitting(false);
      setErrorMsg('Koneksi terputus saat mengunggah berkas. Periksa internet Anda lalu coba lagi.');
    };

    xhr.send(formData);
  };

  const canSubmit = Boolean(ktpFile && spaFile && videoFile && !submitting);

  return (
    <div className="min-h-screen bg-[#080C17] text-slate-100">
      {isAdminPreview && onExitPreview && (
        <div className="sticky top-0 z-30 border-b border-red-500/25 bg-[#0A0F1D]/95 px-4 py-2.5 backdrop-blur-xs">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <span className="text-xs text-slate-300">
              Mode Pratinjau Link Publik · <strong className="text-white">{settings.title}</strong>
            </span>
            <button
              type="button"
              onClick={onExitPreview}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:border-red-500/50 hover:text-red-300"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kembali ke Portal Admin</span>
            </button>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero Banner matching PSI Crimson-Navy Visual System */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#8B0B13] via-[#9E1018] to-[#5E0A11] px-6 py-7 shadow-xl sm:px-8">
          <div className="pointer-events-none absolute -top-14 -right-14 h-48 w-48 rounded-full bg-white/[0.06]" />
          <div className="relative flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <ShieldCheck className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-red-200/90">
                Portal Verifikasi Publik
              </p>
              <h1 className="mt-1 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                {settings.title}
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-red-100/90 sm:text-sm">
                {settings.description}
              </p>
            </div>
          </div>
        </div>

        {loadingSettings ? (
          <div className="mt-6 rounded-2xl border border-white/[0.08] bg-[#0D1322] p-10 text-center text-xs text-slate-400">
            Memuat formulir verifikasi...
          </div>
        ) : !settings.enabled ? (
          <div className="mt-6 rounded-2xl border border-amber-500/25 bg-[#0D1322] p-8 text-center">
            <AlertCircle className="mx-auto h-10 w-10 text-amber-400" />
            <h2 className="mt-3 font-display text-base font-semibold text-white">
              Formulir Sedang Ditutup Sementara
            </h2>
            <p className="mt-1.5 text-xs text-slate-400">
              Penerimaan unggahan berkas melalui tautan ini sedang dinonaktifkan oleh admin. Silakan hubungi pengurus PSI Kabupaten Garut.
            </p>
          </div>
        ) : completedSubmission ? (
          /* Success Confirmation Card */
          <div className="mt-6 rounded-2xl border border-emerald-500/30 bg-[#0D1322] p-6 sm:p-8">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Berkas Verifikasi Berhasil Dikirim!
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  KTP, SPA, dan Video Verifikasi Anda telah diterima dan data identitas berhasil terekstrak otomatis ke sistem Kelola Anggota.
                </p>
              </div>
            </div>

            <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#080C17] p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Ringkasan Data Terekstrak
              </p>
              <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Nama Lengkap</dt>
                  <dd className="mt-0.5 font-semibold text-white">
                    {completedSubmission.record.nama || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">ID Anggota</dt>
                  <dd className="mt-0.5 font-mono text-slate-200 tabular-nums">
                    {completedSubmission.record.nomorAnggota || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">NIK</dt>
                  <dd className="mt-0.5 font-mono text-slate-200 tabular-nums">
                    {completedSubmission.record.nik || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Telepon</dt>
                  <dd className="mt-0.5 font-mono text-slate-200 tabular-nums">
                    {completedSubmission.record.nomorTelepon || '-'}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-slate-500">Alamat (RT/RW)</dt>
                  <dd className="mt-0.5 text-slate-200">
                    {completedSubmission.record.alamat || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Kecamatan</dt>
                  <dd className="mt-0.5 text-slate-200">
                    {completedSubmission.record.kecamatan || '-'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Desa/Kelurahan</dt>
                  <dd className="mt-0.5 text-slate-200">
                    {completedSubmission.record.desaKelurahan || '-'}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-white/[0.06] pt-3 text-[11px] text-emerald-400">
                <span>✓ KTP tersimpan</span>
                <span>·</span>
                <span>✓ SPA tersimpan</span>
                <span>·</span>
                <span>✓ Video Verifikasi tersimpan</span>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
              {isAdminPreview && onExitPreview && (
                <button
                  type="button"
                  onClick={onExitPreview}
                  className="rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2.5 text-xs font-medium text-slate-200 hover:bg-[#1B2438]"
                >
                  Lihat di Kelola Anggota
                </button>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg bg-red-600 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                Kirim Verifikasi Anggota Lainnya
              </button>
            </div>
          </div>
        ) : (
          /* Public Upload Form (KTP + SPA + Video) */
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            {errorMsg && (
              <div className="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/12 px-4 py-3 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1. Upload KTP */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
                    <CreditCard className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      1. Unggah KTP <span className="text-red-400">*</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      Foto KTP jelas terbaca (JPG, PNG, WEBP) atau file PDF
                    </p>
                  </div>
                </div>
                {ktpFile && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setKtpFile(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.06] hover:text-red-400"
                    aria-label="Hapus file KTP"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {ktpFile ? (
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                  {ktpPreviewUrl ? (
                    <img
                      src={ktpPreviewUrl}
                      alt="Pratinjau KTP"
                      className="h-14 w-20 rounded border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#131B2E] text-red-400">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-white">{ktpFile.name}</p>
                    <p className="mt-0.5 text-[11px] text-emerald-400 tabular-nums">
                      Siap diunggah · {formatFileSize(ktpFile.size)}
                    </p>
                  </div>
                </div>
              ) : (
                <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.15] bg-[#080C17] px-4 py-6 text-center transition-colors hover:border-red-500/50">
                  <Upload className="h-5 w-5 text-slate-400" />
                  <span className="mt-2 text-xs font-medium text-slate-200">
                    Pilih File KTP (Foto atau PDF)
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
                    disabled={submitting}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setKtpFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* 2. Upload SPA */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      2. Unggah SPA (Surat Pernyataan Anggota) <span className="text-red-400">*</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      File PDF atau foto dokumen SPA yang sudah ditandatangani
                    </p>
                  </div>
                </div>
                {spaFile && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setSpaFile(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.06] hover:text-red-400"
                    aria-label="Hapus file SPA"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {spaFile ? (
                <div className="mt-4 flex items-center gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                  {spaPreviewUrl ? (
                    <img
                      src={spaPreviewUrl}
                      alt="Pratinjau SPA"
                      className="h-14 w-12 rounded border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#131B2E] text-red-400">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-white">{spaFile.name}</p>
                    <p className="mt-0.5 text-[11px] text-emerald-400 tabular-nums">
                      Siap diunggah · {formatFileSize(spaFile.size)}
                    </p>
                  </div>
                </div>
              ) : (
                <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.15] bg-[#080C17] px-4 py-6 text-center transition-colors hover:border-red-500/50">
                  <Upload className="h-5 w-5 text-slate-400" />
                  <span className="mt-2 text-xs font-medium text-slate-200">
                    Pilih File SPA (PDF atau Foto)
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
                    disabled={submitting}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setSpaFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* 3. Upload Video Verifikasi */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
                    <Video className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      3. Unggah Video Verifikasi <span className="text-red-400">*</span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      Rekaman video pernyataan keanggotaan (MP4, MOV, atau WEBM)
                    </p>
                  </div>
                </div>
                {videoFile && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setVideoFile(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.06] hover:text-red-400"
                    aria-label="Hapus file video"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {videoFile ? (
                <div className="mt-4 space-y-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] p-3">
                  {videoPreviewUrl && (
                    <video
                      src={videoPreviewUrl}
                      controls
                      className="max-h-60 w-full rounded-lg bg-black"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-white">{videoFile.name}</span>
                    <span className="shrink-0 text-[11px] text-emerald-400 tabular-nums">
                      {formatFileSize(videoFile.size)}
                    </span>
                  </div>
                </div>
              ) : (
                <label className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.15] bg-[#080C17] px-4 py-6 text-center transition-colors hover:border-red-500/50">
                  <Video className="h-5 w-5 text-slate-400" />
                  <span className="mt-2 text-xs font-medium text-slate-200">
                    Pilih atau Rekam Video Verifikasi (MP4, MOV, WEBM)
                  </span>
                  <input
                    type="file"
                    accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.3gp"
                    disabled={submitting}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setVideoFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Upload Progress Bar when Submitting */}
            {submitting && (
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 text-slate-200">
                    <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                    <span>{stageText}</span>
                  </span>
                  <span className="font-mono text-red-400 tabular-nums">{uploadProgress}%</span>
                </div>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#1B2438]">
                  <div
                    className="h-full rounded-full bg-red-500 transition-all duration-300"
                    style={{ width: `${Math.max(8, uploadProgress)}%` }}
                  />
                </div>
              </div>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={!canSubmit}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Memproses Verifikasi...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  <span>Kirim Berkas Verifikasi Anggota</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
