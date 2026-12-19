import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  FolderUp,
  Link2,
  Loader2,
  Settings,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { PublicPortalSettings, PublicSubmissionDto } from '../types';
import { formatFileSize } from '../utils/formatters';

interface MemberInputModalProps {
  open: boolean;
  authToken: string;
  publicSettings: PublicPortalSettings;
  onClose: () => void;
  onKtpSpaSuccess: (submission: PublicSubmissionDto, pageCount: number) => void;
  onUploadBulkFiles: (files: FileList | File[]) => void;
  onOpenPublicPreview: () => void;
  onOpenSettingsGeneral?: () => void;
}

export const MemberInputModal: React.FC<MemberInputModalProps> = ({
  open,
  authToken,
  publicSettings,
  onClose,
  onKtpSpaSuccess,
  onUploadBulkFiles,
  onOpenPublicPreview,
  onOpenSettingsGeneral,
}) => {
  const [mode, setMode] = useState<'ktp_spa' | 'public_link'>('ktp_spa');
  const [ktpFile, setKtpFile] = useState<File | null>(null);
  const [spaFile, setSpaFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!open) return null;

  const publicUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=verifikasi`
      : '/?mode=verifikasi';

  const handleCopyPublicUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExtractPair = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!ktpFile && !spaFile) {
      setErrorMsg('Pilih minimal file KTP atau SPA untuk diekstrak.');
      return;
    }

    setExtracting(true);
    try {
      const formData = new FormData();
      if (ktpFile) formData.append('ktp', ktpFile, ktpFile.name);
      if (spaFile) formData.append('spa', spaFile, spaFile.name);
      if (videoFile) formData.append('video', videoFile, videoFile.name);

      const res = await fetch('/api/extract-ktp-spa', {
        method: 'POST',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
        body: formData,
      });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        submission?: PublicSubmissionDto;
        pageCount?: number;
        error?: string;
      } | null = null;
      try {
        data = JSON.parse(raw);
      } catch {
        data = null;
      }

      if (!res.ok || !data?.ok || !data.submission) {
        throw new Error(
          data?.error || 'Gagal mengekstrak KTP/SPA. Pastikan dokumen jelas terbaca.'
        );
      }

      onKtpSpaSuccess(data.submission, data.pageCount || 1);
      setKtpFile(null);
      setSpaFile(null);
      setVideoFile(null);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekstrak berkas.');
    } finally {
      setExtracting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="member-input-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div>
            <h2
              id="member-input-title"
              className="font-display text-lg font-semibold text-white"
            >
              Input Anggota Baru
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Pilih cara input: unggah KTP &amp; SPA langsung atau bagikan link verifikasi publik
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
            aria-label="Tutup modal input anggota"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2-Way Mode Selector */}
        <div className="border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setMode('ktp_spa');
                setErrorMsg(null);
              }}
              className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                mode === 'ktp_spa'
                  ? 'border-red-500/50 bg-red-500/12 text-white'
                  : 'border-white/[0.08] bg-[#0D1322] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Upload className={`h-4 w-4 shrink-0 ${mode === 'ktp_spa' ? 'text-red-400' : ''}`} />
              <div className="min-w-0">
                <p className="text-xs font-semibold">1. Unggah KTP &amp; SPA</p>
                <p className="truncate text-[11px] text-slate-400">
                  Ekstrak otomatis ke Kelola Anggota
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('public_link');
                setErrorMsg(null);
              }}
              className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                mode === 'public_link'
                  ? 'border-red-500/50 bg-red-500/12 text-white'
                  : 'border-white/[0.08] bg-[#0D1322] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Link2 className={`h-4 w-4 shrink-0 ${mode === 'public_link' ? 'text-red-400' : ''}`} />
              <div className="min-w-0">
                <p className="text-xs font-semibold">2. Link Publik Verifikasi</p>
                <p className="truncate text-[11px] text-slate-400">
                  Anggota unggah KTP, SPA &amp; Video sendiri
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {mode === 'ktp_spa' ? (
            <div className="space-y-5">
              {errorMsg && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Option 1A: Paired KTP + SPA (+ optional Video) for 1 Member */}
              <form onSubmit={handleExtractPair} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* KTP Slot */}
                  <div className="rounded-xl border border-white/[0.08] bg-[#080C17] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-white">
                        <CreditCard className="h-3.5 w-3.5 text-blue-400" />
                        <span>File KTP</span>
                      </span>
                      {ktpFile && (
                        <button
                          type="button"
                          onClick={() => setKtpFile(null)}
                          className="text-slate-500 hover:text-red-400"
                          aria-label="Hapus KTP"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {ktpFile ? (
                      <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2">
                        <p className="truncate text-xs font-medium text-white">{ktpFile.name}</p>
                        <p className="mt-0.5 text-[11px] text-emerald-400 tabular-nums">
                          {formatFileSize(ktpFile.size)}
                        </p>
                      </div>
                    ) : (
                      <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.15] px-3 py-5 text-center transition-colors hover:border-red-500/50">
                        <Upload className="h-4 w-4 text-slate-400" />
                        <span className="mt-1.5 text-xs text-slate-300">Pilih KTP (Foto/PDF)</span>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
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

                  {/* SPA Slot */}
                  <div className="rounded-xl border border-white/[0.08] bg-[#080C17] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-white">
                        <FileText className="h-3.5 w-3.5 text-red-400" />
                        <span>File SPA</span>
                      </span>
                      {spaFile && (
                        <button
                          type="button"
                          onClick={() => setSpaFile(null)}
                          className="text-slate-500 hover:text-red-400"
                          aria-label="Hapus SPA"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {spaFile ? (
                      <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2">
                        <p className="truncate text-xs font-medium text-white">{spaFile.name}</p>
                        <p className="mt-0.5 text-[11px] text-emerald-400 tabular-nums">
                          {formatFileSize(spaFile.size)}
                        </p>
                      </div>
                    ) : (
                      <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.15] px-3 py-5 text-center transition-colors hover:border-red-500/50">
                        <Upload className="h-4 w-4 text-slate-400" />
                        <span className="mt-1.5 text-xs text-slate-300">Pilih SPA (PDF/Foto)</span>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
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
                </div>

                {/* Optional Video Slot */}
                <div className="rounded-xl border border-white/[0.08] bg-[#080C17] px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Video className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                      <span className="truncate text-xs text-slate-300">
                        {videoFile
                          ? `${videoFile.name} (${formatFileSize(videoFile.size)})`
                          : 'Video Verifikasi (Opsional)'}
                      </span>
                    </div>
                    {videoFile ? (
                      <button
                        type="button"
                        onClick={() => setVideoFile(null)}
                        className="text-xs text-slate-400 hover:text-red-400"
                      >
                        Hapus
                      </button>
                    ) : (
                      <label className="cursor-pointer rounded-md border border-white/[0.1] bg-[#131B2E] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-white/25 hover:text-white">
                        Pilih Video
                        <input
                          type="file"
                          accept="video/*,.mp4,.mov,.webm,.mkv,.m4v,.3gp"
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
                </div>

                <button
                  type="submit"
                  disabled={(!ktpFile && !spaFile) || extracting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-45"
                >
                  {extracting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Mengekstrak Data KTP &amp; SPA...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>Ekstrak &amp; Simpan ke Kelola Anggota</span>
                    </>
                  )}
                </button>
              </form>

              {/* Option 1B: Bulk Unlimited Multi-File / Folder Extraction */}
              <div className="rounded-xl border border-dashed border-white/[0.14] bg-[#0A0F1D] p-4">
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Unggah Massal Tanpa Batas (Banyak File / Folder)
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Punya puluhan atau ratusan file SPA/KTP? Ekstrak paralel super cepat sekaligus.
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/50 hover:text-red-300">
                      <FolderUp className="h-3.5 w-3.5" />
                      <span>Pilih Folder</span>
                      <input
                        type="file"
                        multiple
                        {...({
                          webkitdirectory: '',
                          directory: '',
                        } as React.InputHTMLAttributes<HTMLInputElement>)}
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            onUploadBulkFiles(e.target.files);
                            e.target.value = '';
                            onClose();
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                    <label className="cursor-pointer rounded-lg border border-red-500/35 bg-red-500/12 px-3 py-2 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/22">
                      Banyak File
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.xls,.csv,.txt,.md,.json"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            onUploadBulkFiles(e.target.files);
                            e.target.value = '';
                            onClose();
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Cara 2: Public Link Panel */
            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-[#080C17] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-red-400">
                  Link Verifikasi Publik
                </p>
                <h3 className="mt-1 font-display text-base font-bold text-white">
                  {publicSettings.title || 'Verifasi Anggota PSI Kabupaten Garut'}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Bagikan tautan ini kepada calon/anggota agar mereka dapat mengunggah KTP, SPA, dan Video Verifikasi secara mandiri. Data akan otomatis terekstrak dan muncul di menu Kelola Anggota.
                </p>

                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <div className="flex min-w-0 flex-1 items-center rounded-lg border border-white/[0.1] bg-[#0D1322] px-3 py-2.5">
                    <span className="truncate font-mono text-xs text-slate-200 select-all">
                      {publicUrl}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyPublicUrl()}
                    className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-700"
                  >
                    {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedUrl ? 'Link Tersalin' : 'Salin Link'}</span>
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublicPreview();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-red-500/50 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-red-400" />
                    <span>Buka Halaman Publik</span>
                  </button>
                  {onOpenSettingsGeneral && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettingsGeneral();
                      }}
                      className="flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#0D1322] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
                    >
                      <Settings className="h-3.5 w-3.5 text-slate-400" />
                      <span>Atur di Menu Pengaturan</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
