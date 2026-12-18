import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileJson,
  HardDriveDownload,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ExportOptions,
  ExtractedRecord,
  OrganizationItem,
  PengurusItem,
  PublicPortalSettings,
  UploadedDocument,
} from '../types';
import { exportStoredDocumentRows } from '../utils/storage';

const ORG_TARGETS_STORAGE_KEY = 'dokumensheet_org_targets_v1';

interface BackupDocumentMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: UploadedDocument['kind'];
  pageCount: number;
  status: UploadedDocument['status'];
  errorMessage?: string;
  documentSummary?: string;
  uploadedAt: number;
  textPreview?: string;
  remoteUrl?: string;
  isSample?: boolean;
  archivePath?: string;
}

interface WorkspaceBackupJson {
  format: 'dokumensheet-backup';
  version: 1;
  createdAt: string;
  includesBinaryFiles: boolean;
  records: ExtractedRecord[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  options: ExportOptions;
  publicSettings: PublicPortalSettings;
  orgTargets: { dpd: number; dpc: number; dprt: number } | null;
  documents: BackupDocumentMeta[];
}

export interface RestoredWorkspacePayload {
  records: ExtractedRecord[];
  documents: UploadedDocument[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  options: ExportOptions;
  publicSettings: PublicPortalSettings;
  submissionsCount?: number;
}

interface ParsedRestoreCandidate {
  fileName: string;
  createdAt: string;
  isZip: boolean;
  hasServerArchive: boolean;
  serverArchiveBlob: Blob | null;
  data: WorkspaceBackupJson;
  restoredDocuments: UploadedDocument[];
}

interface ResetBackupTabProps {
  authToken: string;
  records: ExtractedRecord[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  documents: UploadedDocument[];
  options: ExportOptions;
  publicSettings: PublicPortalSettings;
  publicSubmissionCount: number;
  onRestoreWorkspace: (payload: RestoredWorkspacePayload) => Promise<void>;
  onResetAllData: (resetOtherAccounts: boolean) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

function getBackupTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours()
  )}-${pad(now.getMinutes())}`;
}

function readOrgTargetsFromLocalStorage(): { dpd: number; dpc: number; dprt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ORG_TARGETS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<{ dpd: number; dpc: number; dprt: number }>;
    if (
      typeof parsed.dpd === 'number' &&
      typeof parsed.dpc === 'number' &&
      typeof parsed.dprt === 'number'
    ) {
      return {
        dpd: Math.max(1, Math.round(parsed.dpd)),
        dpc: Math.max(1, Math.round(parsed.dpc)),
        dprt: Math.max(1, Math.round(parsed.dprt)),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function formatIsoDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return iso;
  }
}

function sanitizeZipSegment(input: string, fallback: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 80);
  return cleaned || fallback;
}

export const ResetBackupTab: React.FC<ResetBackupTabProps> = ({
  authToken,
  records,
  organizations,
  pengurus,
  documents,
  options,
  publicSettings,
  publicSubmissionCount,
  onRestoreWorkspace,
  onResetAllData,
  onNotify,
}) => {
  const [backingUpZip, setBackingUpZip] = useState(false);
  const [backingUpJson, setBackingUpJson] = useState(false);
  const [lastBackupLabel, setLastBackupLabel] = useState<string | null>(null);

  // Restore state
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const [parsingBackup, setParsingBackup] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<ParsedRestoreCandidate | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  // Reset modal state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetOtherAccounts, setResetOtherAccounts] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const handleFullZipBackup = async () => {
    setBackingUpZip(true);
    try {
      const zip = new JSZip();
      const storedDocs = await exportStoredDocumentRows();
      const docsMeta: BackupDocumentMeta[] = [];

      for (const row of storedDocs) {
        let archivePath: string | undefined;
        if (row.blob instanceof Blob && row.blob.size > 0) {
          const safeId = sanitizeZipSegment(row.id, 'doc');
          const safeName = sanitizeZipSegment(row.name, 'dokumen.bin');
          archivePath = `documents/${safeId}/${safeName}`;
          zip.file(archivePath, row.blob);
        }
        docsMeta.push({
          id: row.id,
          name: row.name,
          mimeType: row.mimeType,
          size: row.size,
          kind: row.kind,
          pageCount: row.pageCount,
          status: row.status,
          errorMessage: row.errorMessage,
          documentSummary: row.documentSummary,
          uploadedAt: row.uploadedAt,
          textPreview: row.textPreview,
          remoteUrl: row.remoteUrl,
          isSample: row.isSample,
          archivePath,
        });
      }

      // Fetch server-side persistent archive (public settings, public submissions + files, member attachments)
      const serverRes = await fetch('/api/admin/backup-archive', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (!serverRes.ok) {
        const errBody = (await serverRes.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || 'Gagal mengambil data berkas dari server.');
      }
      const serverZipBlob = await serverRes.blob();
      zip.file('server-backup.zip', serverZipBlob);

      const manifest: WorkspaceBackupJson = {
        format: 'dokumensheet-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        includesBinaryFiles: true,
        records,
        organizations,
        pengurus,
        options,
        publicSettings,
        orgTargets: readOrgTargetsFromLocalStorage(),
        documents: docsMeta,
      };
      zip.file('workspace-data.json', JSON.stringify(manifest, null, 2));

      const finalBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      const fileName = `Backup_DokumenSheet_${getBackupTimestamp()}.zip`;
      triggerBlobDownload(finalBlob, fileName);
      setLastBackupLabel(`${fileName} (${formatIsoDate(manifest.createdAt)})`);
      onNotify('success', `Backup lengkap berhasil diunduh: ${fileName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat file backup lengkap.';
      onNotify('error', message);
    } finally {
      setBackingUpZip(false);
    }
  };

  const handleJsonOnlyBackup = () => {
    setBackingUpJson(true);
    try {
      const docsMeta: BackupDocumentMeta[] = documents.map((d) => ({
        id: d.id,
        name: d.name,
        mimeType: d.mimeType,
        size: d.size,
        kind: d.kind,
        pageCount: d.pageCount,
        status: d.status,
        errorMessage: d.errorMessage,
        documentSummary: d.documentSummary,
        uploadedAt: d.uploadedAt,
        textPreview: d.textPreview,
        remoteUrl: d.remoteUrl,
        isSample: d.isSample,
      }));

      const manifest: WorkspaceBackupJson = {
        format: 'dokumensheet-backup',
        version: 1,
        createdAt: new Date().toISOString(),
        includesBinaryFiles: false,
        records,
        organizations,
        pengurus,
        options,
        publicSettings,
        orgTargets: readOrgTargetsFromLocalStorage(),
        documents: docsMeta,
      };

      const blob = new Blob([JSON.stringify(manifest, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const fileName = `Backup_DokumenSheet_${getBackupTimestamp()}.json`;
      triggerBlobDownload(blob, fileName);
      setLastBackupLabel(`${fileName} (${formatIsoDate(manifest.createdAt)})`);
      onNotify('success', `Backup JSON berhasil diunduh: ${fileName}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membuat file backup JSON.';
      onNotify('error', message);
    } finally {
      setBackingUpJson(false);
    }
  };

  const parseBackupPayload = (raw: unknown): WorkspaceBackupJson => {
    if (!raw || typeof raw !== 'object') {
      throw new Error('Format file backup tidak valid.');
    }
    const obj = raw as Partial<WorkspaceBackupJson>;
    if (obj.format !== 'dokumensheet-backup') {
      throw new Error('File ini bukan file backup resmi dari DokumenSheet.');
    }
    return {
      format: 'dokumensheet-backup',
      version: 1,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString(),
      includesBinaryFiles: Boolean(obj.includesBinaryFiles),
      records: Array.isArray(obj.records) ? obj.records : [],
      organizations: Array.isArray(obj.organizations) ? obj.organizations : [],
      pengurus: Array.isArray(obj.pengurus) ? obj.pengurus : [],
      options: obj.options && typeof obj.options === 'object' ? { ...options, ...obj.options } : options,
      publicSettings:
        obj.publicSettings && typeof obj.publicSettings === 'object'
          ? { ...publicSettings, ...obj.publicSettings }
          : publicSettings,
      orgTargets: obj.orgTargets && typeof obj.orgTargets === 'object' ? obj.orgTargets : null,
      documents: Array.isArray(obj.documents) ? obj.documents : [],
    };
  };

  const handleSelectRestoreFile = async (file: File) => {
    setParsingBackup(true);
    setRestoreError(null);
    setRestoreCandidate(null);
    try {
      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith('.json') || file.type === 'application/json') {
        const text = await file.text();
        const data = parseBackupPayload(JSON.parse(text));
        const restoredDocuments: UploadedDocument[] = data.documents.map((d) => ({
          id: d.id,
          name: d.name,
          mimeType: d.mimeType,
          size: d.size,
          kind: d.kind,
          pageCount: d.pageCount,
          status: d.status === 'processing' || d.status === 'queued' ? 'ready' : d.status,
          errorMessage: d.errorMessage,
          documentSummary: d.documentSummary,
          uploadedAt: d.uploadedAt,
          textPreview: d.textPreview,
          remoteUrl: d.remoteUrl,
          objectUrl: d.kind === 'image' ? d.remoteUrl : undefined,
          isSample: d.isSample,
        }));
        setRestoreCandidate({
          fileName: file.name,
          createdAt: data.createdAt,
          isZip: false,
          hasServerArchive: false,
          serverArchiveBlob: null,
          data,
          restoredDocuments,
        });
      } else if (lowerName.endsWith('.zip') || file.type.includes('zip')) {
        const zip = await JSZip.loadAsync(file);
        const manifestFile = zip.file('workspace-data.json');
        if (!manifestFile) {
          throw new Error('File ZIP tidak berisi workspace-data.json yang valid.');
        }
        const data = parseBackupPayload(JSON.parse(await manifestFile.async('string')));

        const restoredDocuments: UploadedDocument[] = [];
        for (const d of data.documents) {
          let fileObj: File | undefined;
          let objectUrl: string | undefined;
          if (d.archivePath) {
            const entry = zip.file(d.archivePath);
            if (entry) {
              const blob = await entry.async('blob');
              fileObj = new File([blob], d.name, {
                type: d.mimeType || 'application/octet-stream',
              });
              if (d.kind === 'image') {
                objectUrl = URL.createObjectURL(fileObj);
              }
            }
          }
          restoredDocuments.push({
            id: d.id,
            name: d.name,
            mimeType: d.mimeType,
            size: d.size,
            kind: d.kind,
            pageCount: d.pageCount,
            status: d.status === 'processing' || d.status === 'queued' ? 'ready' : d.status,
            errorMessage: d.errorMessage,
            documentSummary: d.documentSummary,
            uploadedAt: d.uploadedAt,
            sourceFile: fileObj,
            objectUrl: objectUrl || (d.kind === 'image' ? d.remoteUrl : undefined),
            textPreview: d.textPreview,
            remoteUrl: d.remoteUrl,
            isSample: d.isSample,
          });
        }

        const serverEntry = zip.file('server-backup.zip');
        const serverArchiveBlob = serverEntry ? await serverEntry.async('blob') : null;

        setRestoreCandidate({
          fileName: file.name,
          createdAt: data.createdAt,
          isZip: true,
          hasServerArchive: Boolean(serverArchiveBlob),
          serverArchiveBlob,
          data,
          restoredDocuments,
        });
      } else {
        throw new Error('Pilih file backup berformat .zip atau .json.');
      }
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Gagal membaca file backup.');
    } finally {
      setParsingBackup(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreCandidate) return;
    setRestoring(true);
    setRestoreError(null);
    try {
      let nextPublicSettings = restoreCandidate.data.publicSettings;
      let submissionsCount: number | undefined;

      if (restoreCandidate.serverArchiveBlob) {
        const formData = new FormData();
        formData.append('archive', restoreCandidate.serverArchiveBlob, 'server-backup.zip');
        const res = await fetch('/api/admin/restore-archive', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
          body: formData,
        });
        const body = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          publicSettings?: PublicPortalSettings;
          submissionsCount?: number;
        } | null;
        if (!res.ok) {
          throw new Error(body?.error || 'Gagal memulihkan arsip berkas di server.');
        }
        if (body?.publicSettings) nextPublicSettings = body.publicSettings;
        if (typeof body?.submissionsCount === 'number') submissionsCount = body.submissionsCount;
      }

      if (restoreCandidate.data.orgTargets && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(
            ORG_TARGETS_STORAGE_KEY,
            JSON.stringify(restoreCandidate.data.orgTargets)
          );
        } catch {
          // Ignore localStorage quota errors
        }
      }

      await onRestoreWorkspace({
        records: restoreCandidate.data.records,
        documents: restoreCandidate.restoredDocuments,
        organizations: restoreCandidate.data.organizations,
        pengurus: restoreCandidate.data.pengurus,
        options: restoreCandidate.data.options,
        publicSettings: nextPublicSettings,
        submissionsCount,
      });

      setRestoreCandidate(null);
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Gagal memulihkan data backup.');
    } finally {
      setRestoring(false);
    }
  };

  const handleExecuteReset = async () => {
    if (resetConfirmText.trim() !== 'RESET') return;
    setResetting(true);
    setResetError(null);
    try {
      await onResetAllData(resetOtherAccounts);
      setResetModalOpen(false);
      setResetConfirmText('');
      setResetOtherAccounts(false);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Gagal mereset semua data.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Backup Semua Data Card */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/12 text-emerald-400">
              <DatabaseBackup className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Backup Semua Data
              </h2>
              <p className="text-xs text-slate-400">
                Unduh cadangan menyeluruh untuk seluruh data aplikasi dan berkas lampiran.
              </p>
            </div>
          </div>

          {lastBackupLabel && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Terakhir diunduh: {lastBackupLabel}</span>
            </span>
          )}
        </div>

        <div className="space-y-5 p-6">
          {/* Current Data Snapshot */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-white/[0.06] bg-[#0A0F1D] px-4 py-3">
              <p className="text-[11px] text-slate-400">Data Anggota</p>
              <p className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {records.length.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-[#0A0F1D] px-4 py-3">
              <p className="text-[11px] text-slate-400">Data Organisasi</p>
              <p className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {organizations.length.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-[#0A0F1D] px-4 py-3">
              <p className="text-[11px] text-slate-400">Struktur Pengurus</p>
              <p className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {pengurus.length.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-[#0A0F1D] px-4 py-3">
              <p className="text-[11px] text-slate-400">Dokumen &amp; Kiriman</p>
              <p className="mt-1 font-display text-xl font-bold text-white tabular-nums">
                {(documents.length + publicSubmissionCount).toLocaleString('id-ID')}
              </p>
            </div>
          </div>

          {/* Two Backup Mode Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col justify-between rounded-xl border border-emerald-500/20 bg-[#0A0F1D] p-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/12 text-emerald-400">
                    <Archive className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Backup Lengkap
                    </h3>
                    <p className="text-[11px] text-slate-400">Arsip tunggal (.ZIP)</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  Menyimpan seluruh data Anggota, Organisasi, Pengurus, Dokumen Sumber, pengaturan, serta seluruh berkas lampiran (Foto KTP, Foto KTA, File SPA, dan Video) ke dalam satu file ZIP.
                </p>
              </div>
              <div className="mt-4 pt-2">
                <button
                  type="button"
                  disabled={backingUpZip}
                  onClick={() => void handleFullZipBackup()}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                >
                  {backingUpZip ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <HardDriveDownload className="h-3.5 w-3.5" />
                  )}
                  <span>{backingUpZip ? 'Menyiapkan Backup ZIP...' : 'Unduh Backup Lengkap (.ZIP)'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0A0F1D] p-5">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/12 text-blue-400">
                    <FileJson className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-display text-sm font-semibold text-white">
                      Backup Data Ringan
                    </h3>
                    <p className="text-[11px] text-slate-400">Data tabel &amp; pengaturan (.JSON)</p>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-400">
                  Mencadangkan seluruh data teks Anggota, Organisasi, Pengurus, pengaturan ekspor, dan target organisasi dalam ukuran file sangat kecil tanpa menyertakan file PDF/Video.
                </p>
              </div>
              <div className="mt-4 pt-2">
                <button
                  type="button"
                  disabled={backingUpJson}
                  onClick={handleJsonOnlyBackup}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/40 hover:text-white disabled:opacity-50"
                >
                  {backingUpJson ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{backingUpJson ? 'Menyimpan JSON...' : 'Unduh Backup Ringan (.JSON)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Pulihkan Data (Restore) Card */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-500/25 bg-blue-500/12 text-blue-400">
              <RotateCcw className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Pulihkan Data dari Backup
              </h2>
              <p className="text-xs text-slate-400">
                Impor kembali file backup (.ZIP atau .JSON) untuk mengembalikan seluruh data.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <input
            ref={restoreInputRef}
            type="file"
            accept=".zip,.json,application/zip,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                void handleSelectRestoreFile(f);
              }
              e.target.value = '';
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-white/[0.14] bg-[#0A0F1D] px-5 py-4">
            <div>
              <p className="text-xs font-medium text-slate-200">
                Pilih file backup yang sebelumnya diunduh dari DokumenSheet
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                Pemulihan akan menggantikan data operasional saat ini dengan isi dari file backup yang dipilih.
              </p>
            </div>
            <button
              type="button"
              disabled={parsingBackup || restoring}
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-blue-500/35 bg-blue-500/12 px-4 py-2 text-xs font-medium text-blue-300 transition-colors hover:bg-blue-500/22 disabled:opacity-50"
            >
              {parsingBackup ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>{parsingBackup ? 'Memeriksa File...' : 'Pilih File Backup'}</span>
            </button>
          </div>

          {restoreError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/12 px-4 py-3 text-xs text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{restoreError}</span>
            </div>
          )}

          {restoreCandidate && (
            <div className="rounded-xl border border-blue-500/30 bg-[#0A0F1D] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-white">
                    Pratinjau File Backup: {restoreCandidate.fileName}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Dibuat pada {formatIsoDate(restoreCandidate.createdAt)} ·{' '}
                    {restoreCandidate.hasServerArchive
                      ? 'Mencakup berkas lampiran server (KTP/KTA/SPA/Video)'
                      : 'Data struktur & tabel saja (tanpa berkas lampiran server)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRestoreCandidate(null)}
                  className="text-slate-400 hover:text-white"
                  aria-label="Batalkan pratinjau restore"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-white/[0.06] bg-[#0D1322] px-3 py-2">
                  <p className="text-[11px] text-slate-400">Anggota</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {restoreCandidate.data.records.length.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#0D1322] px-3 py-2">
                  <p className="text-[11px] text-slate-400">Organisasi</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {restoreCandidate.data.organizations.length.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#0D1322] px-3 py-2">
                  <p className="text-[11px] text-slate-400">Pengurus</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {restoreCandidate.data.pengurus.length.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#0D1322] px-3 py-2">
                  <p className="text-[11px] text-slate-400">Dokumen Sumber</p>
                  <p className="font-mono text-sm font-semibold text-white tabular-nums">
                    {restoreCandidate.restoredDocuments.length.toLocaleString('id-ID')}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => setRestoreCandidate(null)}
                  className="rounded-lg border border-white/[0.1] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => void handleConfirmRestore()}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                >
                  {restoring ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>{restoring ? 'Memulihkan Data...' : 'Pulihkan Data Sekarang'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Reset Semua Data Card (Danger Zone) */}
      <section className="overflow-hidden rounded-xl border border-red-500/25 bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-red-500/20 bg-red-950/20 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/30 bg-red-500/15 text-red-400">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Reset Semua Data
              </h2>
              <p className="text-xs text-red-200/75">
                Hapus permanen seluruh data operasional untuk memulai ulang dari awal (kosong).
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-lg border border-red-500/20 bg-[#0A0F1D] p-4 text-xs text-slate-300">
            <p className="font-semibold text-red-300">
              Data berikut akan dihapus permanen saat proses reset dijalankan:
            </p>
            <ul className="mt-2.5 grid grid-cols-1 gap-1.5 text-slate-400 sm:grid-cols-2">
              <li>• Seluruh data Anggota &amp; status verifikasi</li>
              <li>• Seluruh data Organisasi &amp; Struktur Pengurus</li>
              <li>• Seluruh Dokumen Sumber &amp; antrean ekstraksi</li>
              <li>• Seluruh berkas KTP, KTA, File SPA, Video &amp; Kiriman Publik</li>
              <li>• Pengaturan Ekspor &amp; Link Publik (kembali ke default)</li>
              <li>• Target capaian Statistik Organisasi (kembali ke default)</li>
            </ul>
            <p className="mt-3 text-[11px] text-slate-400">
              Akun Admin yang sedang Anda gunakan tetap dipertahankan agar Anda tidak kehilangan akses masuk. Sangat disarankan mengunduh <strong className="text-slate-200">Backup Lengkap (.ZIP)</strong> sebelum melakukan reset.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={resetOtherAccounts}
                onChange={(e) => setResetOtherAccounts(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 bg-[#080C17] accent-red-600"
              />
              <span>Juga hapus akun akses tambahan (selain akun Admin yang sedang aktif)</span>
            </label>

            <button
              type="button"
              onClick={() => {
                setResetConfirmText('');
                setResetError(null);
                setResetModalOpen(true);
              }}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Reset Semua Data</span>
            </button>
          </div>
        </div>
      </section>

      {/* Confirmation Modal for Full Reset */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-confirm-title"
          onClick={() => !resetting && setResetModalOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-red-500/30 bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] bg-red-950/25 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 text-red-400" />
                <h3
                  id="reset-confirm-title"
                  className="font-display text-sm font-semibold text-white"
                >
                  Konfirmasi Reset Semua Data
                </h3>
              </div>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
                className="text-slate-400 hover:text-white disabled:opacity-40"
                aria-label="Tutup dialog konfirmasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <p className="text-xs leading-relaxed text-slate-300">
                Tindakan ini akan menghapus seluruh data Anggota, Organisasi, Pengurus, Dokumen Sumber, dan seluruh berkas lampiran secara permanen dan <strong className="text-red-300">tidak dapat dibatalkan</strong>.
              </p>

              {resetOtherAccounts && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-200">
                  Opsi aktif: Semua akun akses tambahan (Ketua / Admin lain) selain akun Anda juga akan dihapus.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300">
                  Ketik <span className="font-mono font-bold text-red-400">RESET</span> untuk melanjutkan:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="Ketik RESET"
                  className="mt-2 w-full rounded-lg border border-white/[0.12] bg-[#080C17] px-3 py-2 font-mono text-xs text-white placeholder:text-slate-600 focus:border-red-500 focus:outline-none"
                />
              </div>

              {resetError && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/12 px-3 py-2 text-xs text-red-300">
                  {resetError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  disabled={backingUpZip || resetting}
                  onClick={() => void handleFullZipBackup()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{backingUpZip ? 'Menyiapkan...' : 'Backup Dulu'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={resetting}
                    onClick={() => setResetModalOpen(false)}
                    className="rounded-lg border border-white/[0.1] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={resetConfirmText.trim() !== 'RESET' || resetting}
                    onClick={() => void handleExecuteReset()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
                  >
                    {resetting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>{resetting ? 'Mereset...' : 'Ya, Reset Semua'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
