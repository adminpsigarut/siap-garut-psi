import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  Link2,
  RefreshCw,
  Settings,
  Share2,
  Shield,
  SlidersHorizontal,
  Upload,
  UserCircle2,
} from 'lucide-react';
import {
  AuthUser,
  ExportOptions,
  ExtractedRecord,
  OrganizationItem,
  PengurusItem,
  PublicPortalSettings,
  SettingsSubTab,
  UploadedDocument,
} from '../types';
import { DocumentsView } from './DocumentsView';
import {
  AccessManagementSection,
  AdminProfileSection,
} from './AdminProfileAccessTabs';
import { ResetBackupTab, RestoredWorkspacePayload } from './ResetBackupTab';

interface PengaturanViewProps {
  activeSubTab: SettingsSubTab;
  onChangeSubTab: (subTab: SettingsSubTab) => void;
  exportImportSection?: 'export' | 'import';
  onChangeExportImportSection?: (section: 'export' | 'import') => void;
  // Admin Auth & Profile
  currentUser: AuthUser;
  authToken: string;
  onProfileUpdated: (token: string, user: AuthUser) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  // General & WebApp Settings
  options: ExportOptions;
  onUpdateOptions: (patch: Partial<ExportOptions>) => void;
  concurrency: number;
  onChangeConcurrency: (val: number) => void;
  // Public Verification Link Settings
  publicSettings: PublicPortalSettings;
  onSavePublicSettings: (patch: Partial<PublicPortalSettings>) => Promise<void>;
  publicSubmissionCount: number;
  isSyncingPublic: boolean;
  onSyncPublicSubmissions: () => void;
  onOpenPublicPreview: () => void;
  // Embedded Impor & Ekspor props
  documents: UploadedDocument[];
  records: ExtractedRecord[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  focusedDocId: string | null;
  focusedPage: number;
  isDownloadingFailed: boolean;
  onSelectDoc: (docId: string, page?: number) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onReExtractDocument: (docId: string) => void;
  onRemoveDocument: (docId: string) => void;
  onDownloadFailedFiles: () => void;
  onDownloadSingleDocument: (docId: string) => void;
  onOpenSpreadsheetPreview: (
    recordsToExport: ExtractedRecord[],
    initialFormat?: 'xlsx' | 'csv' | 'json'
  ) => void;
  onOpenBulkPdfExport: (recordsToExport: ExtractedRecord[]) => void;
  onLoadSamplePdf: () => void;
  onRestoreWorkspace: (payload: RestoredWorkspacePayload) => Promise<void>;
  onResetAllData: (resetOtherAccounts: boolean) => Promise<void>;
}

export const PengaturanView: React.FC<PengaturanViewProps> = ({
  activeSubTab,
  onChangeSubTab,
  exportImportSection = 'export',
  onChangeExportImportSection,
  currentUser,
  authToken,
  onProfileUpdated,
  onNotify,
  options,
  onUpdateOptions,
  concurrency,
  onChangeConcurrency,
  publicSettings,
  onSavePublicSettings,
  publicSubmissionCount,
  isSyncingPublic,
  onSyncPublicSubmissions,
  onOpenPublicPreview,
  documents,
  records,
  organizations,
  pengurus,
  focusedDocId,
  focusedPage,
  isDownloadingFailed,
  onSelectDoc,
  onUploadFiles,
  onReExtractDocument,
  onRemoveDocument,
  onDownloadFailedFiles,
  onDownloadSingleDocument,
  onOpenSpreadsheetPreview,
  onOpenBulkPdfExport,
  onLoadSamplePdf,
  onRestoreWorkspace,
  onResetAllData,
}) => {
  const [localExportImportSection, setLocalExportImportSection] = useState<'export' | 'import'>(
    exportImportSection
  );
  const activeExportImportSection = onChangeExportImportSection
    ? exportImportSection
    : localExportImportSection;
  const setExportImportSection = (section: 'export' | 'import') => {
    if (onChangeExportImportSection) {
      onChangeExportImportSection(section);
    } else {
      setLocalExportImportSection(section);
    }
  };
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedShareMsg, setCopiedShareMsg] = useState(false);
  const [titleDraft, setTitleDraft] = useState(publicSettings.title);
  const [descDraft, setDescDraft] = useState(publicSettings.description);
  const [savingPortal, setSavingPortal] = useState(false);
  const [exportKecamatan, setExportKecamatan] = useState<string>('all');
  const [exportDesa, setExportDesa] = useState<string>('all');

  const docsById = useMemo(() => {
    const map: Record<string, UploadedDocument> = {};
    for (const d of documents) map[d.id] = d;
    return map;
  }, [documents]);

  const exportKecamatanOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const rec of records) {
      const val = rec.kecamatan.trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, val);
    }
    return Array.from(byKey.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [records]);

  const activeExportKecamatan = exportKecamatanOptions.some((o) => o.value === exportKecamatan)
    ? exportKecamatan
    : 'all';

  const exportDesaOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const rec of records) {
      if (
        activeExportKecamatan !== 'all' &&
        rec.kecamatan.trim().toLowerCase() !== activeExportKecamatan
      ) {
        continue;
      }
      const val = rec.desaKelurahan.trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (!byKey.has(key)) byKey.set(key, val);
    }
    return Array.from(byKey.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [records, activeExportKecamatan]);

  const activeExportDesa = exportDesaOptions.some((o) => o.value === exportDesa)
    ? exportDesa
    : 'all';

  const filteredExportRecords = useMemo(() => {
    return records.filter((rec) => {
      if (
        activeExportKecamatan !== 'all' &&
        rec.kecamatan.trim().toLowerCase() !== activeExportKecamatan
      ) {
        return false;
      }
      if (
        activeExportDesa !== 'all' &&
        rec.desaKelurahan.trim().toLowerCase() !== activeExportDesa
      ) {
        return false;
      }
      return true;
    });
  }, [records, activeExportKecamatan, activeExportDesa]);

  const exportablePdfCount = useMemo(() => {
    return filteredExportRecords.filter((r) => {
      const d = docsById[r.sourceFileId];
      return d?.kind === 'pdf' && Boolean(d.arrayBuffer || d.sourceFile || d.remoteUrl);
    }).length;
  }, [filteredExportRecords, docsById]);

  useEffect(() => {
    setTitleDraft(publicSettings.title);
    setDescDraft(publicSettings.description);
  }, [publicSettings.title, publicSettings.description]);

  const publicUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=verifikasi`
      : '/?mode=verifikasi';

  const copyText = async (text: string, which: 'url' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else {
        setCopiedShareMsg(true);
        setTimeout(() => setCopiedShareMsg(false), 2000);
      }
    } catch {
      // Clipboard fallback ignored if restricted
    }
  };

  const handleSavePortalMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPortal(true);
    try {
      await onSavePublicSettings({
        title: titleDraft.trim() || 'Verifasi Anggota PSI Kabupaten Garut',
        description: descDraft.trim(),
      });
    } finally {
      setSavingPortal(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-navigation bar inside Pengaturan */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.08] bg-[#0D1322] p-2">
        <button
          type="button"
          onClick={() => onChangeSubTab('profile')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeSubTab === 'profile'
              ? 'bg-[#182238] text-red-400'
              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
          }`}
        >
          <UserCircle2 className="h-3.5 w-3.5" />
          <span>Profil Admin</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeSubTab('access')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeSubTab === 'access'
              ? 'bg-[#182238] text-red-400'
              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          <span>Akses</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeSubTab('general')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeSubTab === 'general'
              ? 'bg-[#182238] text-red-400'
              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Umum &amp; Link Publik</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeSubTab('export_import')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeSubTab === 'export_import'
              ? 'bg-[#182238] text-red-400'
              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
          <span>Ekspor/Impor</span>
        </button>

        <button
          type="button"
          onClick={() => onChangeSubTab('backup_reset')}
          className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
            activeSubTab === 'backup_reset'
              ? 'bg-[#182238] text-red-400'
              : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
          }`}
        >
          <DatabaseBackup className="h-3.5 w-3.5" />
          <span>Reset &amp; Backup</span>
        </button>
      </div>

      {/* Sub-tab: Profil Admin */}
      {activeSubTab === 'profile' && (
        <AdminProfileSection
          currentUser={currentUser}
          authToken={authToken}
          onProfileUpdated={onProfileUpdated}
          onNotify={onNotify}
        />
      )}

      {/* Sub-tab: Akses (Kelola Akun Ketua & Admin) */}
      {activeSubTab === 'access' && (
        <AccessManagementSection
          currentUser={currentUser}
          authToken={authToken}
          onNotify={onNotify}
        />
      )}

      {/* Sub-tab: General WebApp Settings & Public Verification Link */}
      {activeSubTab === 'general' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left/Primary Column: Public Verification Link Card */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
                    <Link2 className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-semibold text-white">
                      {publicSettings.title || 'Verifasi Anggota PSI Kabupaten Garut'}
                    </h2>
                    <p className="text-xs text-slate-400">
                      Link publik unggah KTP, SPA, dan Video Verifikasi otomatis masuk ke Kelola Anggota
                    </p>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <span
                    className={
                      publicSettings.enabled ? 'font-medium text-emerald-400' : 'text-slate-500'
                    }
                  >
                    {publicSettings.enabled ? 'Link Aktif' : 'Nonaktif'}
                  </span>
                  <input
                    type="checkbox"
                    checked={publicSettings.enabled}
                    onChange={(e) => void onSavePublicSettings({ enabled: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-600 accent-red-600"
                  />
                </label>
              </div>

              <div className="space-y-4 p-5">
                {/* Shareable Public Link Field */}
                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Tautan Publik — {publicSettings.title || 'Verifasi Anggota PSI Kabupaten Garut'}
                  </label>
                  <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                    <div className="flex min-w-0 flex-1 items-center rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2.5">
                      <span className="truncate font-mono text-xs text-slate-200 select-all">
                        {publicUrl}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(publicUrl, 'url')}
                      className="flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-700"
                    >
                      {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedUrl ? 'Tersalin' : 'Salin Link'}</span>
                    </button>
                  </div>
                </div>

                {/* Quick Share & Preview Buttons */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onOpenPublicPreview}
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/50 hover:text-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-red-400" />
                    <span>Buka Formulir Publik</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        `${publicSettings.title || 'Verifasi Anggota PSI Kabupaten Garut'}\n\nSilakan unggah KTP, SPA, dan Video Verifikasi melalui tautan berikut:\n${publicUrl}`,
                        'msg'
                      )
                    }
                    className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438]"
                  >
                    {copiedShareMsg ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>
                      {copiedShareMsg ? 'Pesan Undangan Tersalin' : 'Salin Pesan Undangan'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isSyncingPublic}
                    onClick={onSyncPublicSubmissions}
                    className="ml-auto flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isSyncingPublic ? 'animate-spin text-red-400' : ''}`}
                    />
                    <span>
                      Sinkronkan ({publicSubmissionCount} masuk)
                    </span>
                  </button>
                </div>

                {/* Editable Public Portal Title & Instructions */}
                <form
                  onSubmit={handleSavePortalMeta}
                  className="space-y-3 border-t border-white/[0.06] pt-4"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-400">
                      Judul Halaman &amp; Link Publik
                    </label>
                    <input
                      type="text"
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-400">
                      Deskripsi / Instruksi untuk Anggota
                    </label>
                    <textarea
                      rows={2}
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                      className="mt-1.5 w-full resize-none rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs leading-relaxed text-slate-200 focus:border-red-500/60 focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingPortal}
                      className="rounded-lg border border-red-500/35 bg-red-500/12 px-4 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/22 disabled:opacity-50"
                    >
                      {savingPortal ? 'Menyimpan...' : 'Simpan Pengaturan Link'}
                    </button>
                  </div>
                </form>
              </div>
            </section>
          </div>

          {/* Right Column: WebApp Extraction & Export Settings */}
          <div className="flex flex-col gap-5 lg:col-span-5">
            <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
              <div className="flex items-center gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-semibold text-white">
                    Pengaturan Ekstraksi &amp; Ekspor
                  </h2>
                  <p className="text-xs text-slate-400">
                    Kecepatan pemrosesan massal dan format default Excel / SPA
                  </p>
                </div>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Mode Tampilan (Tema)
                  </label>
                  <select
                    value={options.themeMode || 'auto'}
                    onChange={(e) =>
                      onUpdateOptions({
                        themeMode: e.target.value as ExportOptions['themeMode'],
                      })
                    }
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="auto">Otomatis (Mengikuti Perangkat)</option>
                    <option value="light">Mode Terang (Light Mode)</option>
                    <option value="dark">Mode Gelap (Dark Mode)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Kecepatan Ekstraksi Massal (Paralel)
                  </label>
                  <select
                    value={concurrency}
                    onChange={(e) => onChangeConcurrency(Number(e.target.value) || 10)}
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value={3}>3 file paralel</option>
                    <option value={5}>5 file paralel</option>
                    <option value={10}>10 file paralel (Cepat — Rekomendasi)</option>
                    <option value={20}>20 file paralel (Turbo)</option>
                    <option value={30}>30 file paralel (Maksimal)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Normalisasi Nomor Telepon
                  </label>
                  <select
                    value={options.phoneFormat}
                    onChange={(e) =>
                      onUpdateOptions({
                        phoneFormat: e.target.value as ExportOptions['phoneFormat'],
                      })
                    }
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="original">Asli sesuai dokumen</option>
                    <option value="local_08">Format lokal (08xxx)</option>
                    <option value="intl_62">Format 62 (628xxx)</option>
                    <option value="intl_plus62">Format +62 (+628xxx)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Kapitalisasi Nama Anggota
                  </label>
                  <select
                    value={options.nameCase}
                    onChange={(e) =>
                      onUpdateOptions({
                        nameCase: e.target.value as ExportOptions['nameCase'],
                      })
                    }
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="title">Title Case (Cipta Anugrah)</option>
                    <option value="upper">HURUF BESAR (CIPTA ANUGRAH)</option>
                    <option value="original">Asli sesuai dokumen</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Pola Penamaan File Otomatis (SPA &amp; Excel)
                  </label>
                  <select
                    value={options.fileNameStyle}
                    onChange={(e) =>
                      onUpdateOptions({
                        fileNameStyle: e.target.value as ExportOptions['fileNameStyle'],
                      })
                    }
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="underscore">Garis bawah (Cipta_Anugrah)</option>
                    <option value="space">Spasi normal (Cipta Anugrah)</option>
                    <option value="upper_underscore">Kapital (CIPTA_ANUGRAH)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Nama Sheet Default Excel
                  </label>
                  <input
                    type="text"
                    value={options.sheetName}
                    onChange={(e) => onUpdateOptions({ sheetName: e.target.value })}
                    className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Sub-tab: Ekspor/Impor (gabungan Ekspor + Impor dokumen) */}
      {activeSubTab === 'export_import' && (
        <div className="flex flex-col gap-5">
          {/* Switcher Ekspor / Impor */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0D1322] px-4 py-3">
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#080C17] p-1">
              <button
                type="button"
                onClick={() => setExportImportSection('export')}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
                  activeExportImportSection === 'export'
                    ? 'bg-[#182238] text-red-400'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor</span>
              </button>
              <button
                type="button"
                onClick={() => setExportImportSection('import')}
                className={`inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
                  activeExportImportSection === 'import'
                    ? 'bg-[#182238] text-red-400'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Impor</span>
              </button>
            </div>
            <p className="text-xs text-slate-400">
              {activeExportImportSection === 'export'
                ? 'Ekspor data anggota ke Excel, CSV, JSON, atau arsip PDF SPA.'
                : 'Unggah dan impor dokumen sumber (PDF, Gambar, Word, Excel, CSV) untuk ekstraksi otomatis.'}
            </p>
          </div>

          {activeExportImportSection === 'export' && (
            <div className="flex flex-col gap-5">
          {/* Scope Filter Bar */}
          <section className="rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-sm font-semibold text-white">
                  Pusat Ekspor Data &amp; File SPA
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Pilih cakupan wilayah atau ekspor seluruh data anggota ke Excel, CSV, JSON, atau PDF bernama otomatis.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={activeExportKecamatan}
                  onChange={(e) => {
                    setExportKecamatan(e.target.value);
                    setExportDesa('all');
                  }}
                  aria-label="Filter Kecamatan Ekspor"
                  className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
                >
                  <option value="all">Semua Kecamatan</option>
                  {exportKecamatanOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <select
                  value={activeExportDesa}
                  onChange={(e) => setExportDesa(e.target.value)}
                  aria-label="Filter Desa Ekspor"
                  className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
                >
                  <option value="all">Semua Desa</option>
                  {exportDesaOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-white/[0.06] pt-3.5 text-xs text-slate-400">
              <span>
                Data siap ekspor:{' '}
                <strong className="font-mono text-white tabular-nums">
                  {filteredExportRecords.length}
                </strong>{' '}
                anggota
              </span>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span>
                File PDF SPA tersedia:{' '}
                <strong className="font-mono text-red-400 tabular-nums">
                  {exportablePdfCount}
                </strong>{' '}
                berkas
              </span>
            </div>
          </section>

          {/* Moved Export Action Cards */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Action 1: Ekspor PDF Nama Otomatis */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
              <div>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-red-500/35 bg-red-500/12 text-red-400">
                    <FileDown className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Ekspor PDF Nama Otomatis
                    </h3>
                    <p className="text-xs text-slate-400">
                      Unduh ulang file SPA PDF dengan nama file otomatis sesuai nama anggota
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  Mengekspor{' '}
                  <span className="font-mono text-slate-200 tabular-nums">
                    {exportablePdfCount}
                  </span>{' '}
                  dokumen PDF SPA sesuai filter aktif dalam format PDF satuan atau arsip ZIP.
                </p>
              </div>

              <div className="mt-5 flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={exportablePdfCount === 0}
                  onClick={() => onOpenBulkPdfExport(filteredExportRecords)}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-red-500/35 bg-red-500/15 px-4 py-2.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/25 disabled:opacity-40"
                >
                  <FileDown className="h-4 w-4" />
                  <span>Ekspor PDF Nama Otomatis</span>
                </button>
              </div>
            </section>

            {/* Action 2: Pratinjau & Ekspor Excel */}
            <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5">
              <div>
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white">
                    <FileSpreadsheet className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Pratinjau &amp; Ekspor Excel
                    </h3>
                    <p className="text-xs text-slate-400">
                      Buka pratinjau tabel terstruktur lalu ekspor ke Excel (.xlsx), CSV, atau JSON
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  Mengekspor{' '}
                  <span className="font-mono text-slate-200 tabular-nums">
                    {filteredExportRecords.length}
                  </span>{' '}
                  baris anggota dengan urutan kolom standar (No, ID Anggota, Nama, NIK, Alamat, Kecamatan, Desa/Kelurahan, Telepon, Email).
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredExportRecords.length === 0}
                  onClick={() => onOpenSpreadsheetPreview(filteredExportRecords, 'xlsx')}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Pratinjau &amp; Ekspor Excel</span>
                </button>

                <button
                  type="button"
                  disabled={filteredExportRecords.length === 0}
                  onClick={() => onOpenSpreadsheetPreview(filteredExportRecords, 'csv')}
                  className="rounded-lg border border-white/[0.1] bg-[#131B2E] px-3 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438] disabled:opacity-40"
                >
                  CSV
                </button>

                <button
                  type="button"
                  disabled={filteredExportRecords.length === 0}
                  onClick={() => onOpenSpreadsheetPreview(filteredExportRecords, 'json')}
                  className="rounded-lg border border-white/[0.1] bg-[#131B2E] px-3 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438] disabled:opacity-40"
                >
                  JSON
                </button>
              </div>
            </section>
          </div>
            </div>
          )}

          {activeExportImportSection === 'import' && (
            <DocumentsView
              documents={documents}
              records={records}
              focusedDocId={focusedDocId}
              focusedPage={focusedPage}
              isDownloadingFailed={isDownloadingFailed}
              onSelectDoc={onSelectDoc}
              onUploadFiles={onUploadFiles}
              onReExtractDocument={onReExtractDocument}
              onRemoveDocument={onRemoveDocument}
              onDownloadFailedFiles={onDownloadFailedFiles}
              onDownloadSingleDocument={onDownloadSingleDocument}
              onLoadSamplePdf={onLoadSamplePdf}
            />
          )}
        </div>
      )}

      {/* Sub-tab: Reset & Backup */}
      {activeSubTab === 'backup_reset' && (
        <ResetBackupTab
          authToken={authToken}
          records={records}
          organizations={organizations}
          pengurus={pengurus}
          documents={documents}
          options={options}
          publicSettings={publicSettings}
          publicSubmissionCount={publicSubmissionCount}
          onRestoreWorkspace={onRestoreWorkspace}
          onResetAllData={onResetAllData}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
