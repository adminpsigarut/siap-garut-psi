import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  Home,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AuthUser,
  ExportOptions,
  ExtractApiResponse,
  ExtractedRecord,
  OrganizationItem,
  PengurusItem,
  PublicPortalSettings,
  PublicSubmissionDto,
  SettingsSubTab,
  SplitSegment,
  UploadedDocument,
  WorkspaceTab,
} from './types';
import {
  deduplicateBaseNames,
  detectFileKind,
  formatNama,
  getAutoRecordFileName,
} from './utils/formatters';
import { resolveDocumentBuffer } from './utils/pdfTools';
import {
  downloadFailedDocumentsBundle,
  downloadSingleOriginalDocument,
} from './utils/failedDownload';
import {
  clearPersistedWorkspace,
  deletePersistedDocument,
  loadPersistedWorkspace,
  restorePersistedWorkspace,
  savePersistedDocument,
  savePersistedDocumentsBatch,
  savePersistedOptions,
  savePersistedOrganizations,
  savePersistedPengurus,
  savePersistedRecords,
} from './utils/storage';
import { BerandaView } from './components/BerandaView';
import { DatabaseView } from './components/DatabaseView';
import { OrganisasiView } from './components/OrganisasiView';
import { PengaturanView } from './components/PengaturanView';
import { RestoredWorkspacePayload } from './components/ResetBackupTab';
import { PublicVerificationView } from './components/PublicVerificationView';
import { LoginView } from './components/LoginView';
import { MemberInputModal } from './components/MemberInputModal';
import {
  ExportPreviewModal,
  PreviewModalPayload,
} from './components/ExportPreviewModal';
import { PersonDetailModal } from './components/PersonDetailModal';
import { SpaFilePreviewModal } from './components/SpaFilePreviewModal';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth, isFirebaseConfigured, isFirebaseReady, isUidAllowed } from './firebase';
import {
  canDeleteOrConfigureRole,
  canManageDataRole,
  fetchUserProfileFromFirestore,
  getRoleLabel,
  isOperatorRole,
  isSuperAdminRole,
} from './utils/userRole';

const SAMPLE_PDF_URL = '/assets/aistudio/CIPTA_ANUGRAH_1364dda7.pdf';
const SAMPLE_PDF_NAME = 'CIPTA_ANUGRAH.pdf';

const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  phoneFormat: 'original',
  nameCase: 'title',
  fileNameStyle: 'underscore',
  fileNamePrefix: '',
  includeNik: true,
  includeNomorAnggota: true,
  includeKecamatan: true,
  includeDesaKelurahan: true,
  includeEmail: true,
  includeSourcePage: false,
  sheetName: 'Database Anggota',
  themeMode: 'auto',
};

const SUPPORTED_EXTENSIONS = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.docx',
  '.xlsx',
  '.xls',
  '.csv',
  '.txt',
  '.md',
  '.json',
]);

function isSupportedFile(file: File): boolean {
  if (!file.name || file.name.startsWith('.')) return false;
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = file.name.slice(dotIdx).toLowerCase();
  return SUPPORTED_EXTENSIONS.has(ext);
}

function isPublicVerificationUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const mode = (params.get('mode') || '').toLowerCase();
  const pathname = window.location.pathname.toLowerCase();
  return (
    mode === 'verifikasi' ||
    pathname === '/verifikasi' ||
    pathname === '/verifikasi-anggota'
  );
}

const DEFAULT_PUBLIC_SETTINGS: PublicPortalSettings = {
  enabled: true,
  title: 'Verifasi Anggota PSI Kabupaten Garut',
  description:
    'Unggah foto/PDF KTP, Surat Pernyataan Anggota (SPA), dan Video Verifikasi Anda. Data akan otomatis masuk ke sistem verifikasi anggota PSI Kabupaten Garut.',
};

export default function App() {
  // Firebase Authentication session & Auth Guard loading state
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [isRetryingRole, setIsRetryingRole] = useState<boolean>(false);

  const [isDirectPublicMode] = useState<boolean>(() => isPublicVerificationUrl());
  const [previewPublicPortal, setPreviewPublicPortal] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('home');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('profile');
  const [exportImportSection, setExportImportSection] = useState<'export' | 'import'>('export');
  const [memberInputOpen, setMemberInputOpen] = useState<boolean>(false);
  const [publicSettings, setPublicSettings] =
    useState<PublicPortalSettings>(DEFAULT_PUBLIC_SETTINGS);
  const [isSyncingPublic, setIsSyncingPublic] = useState<boolean>(false);
  const [publicSubmissionCount, setPublicSubmissionCount] = useState<number>(0);

  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [records, setRecords] = useState<ExtractedRecord[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationItem[]>([]);
  const [pengurus, setPengurus] = useState<PengurusItem[]>([]);
  const [options, setOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const [previewPayload, setPreviewPayload] = useState<PreviewModalPayload | null>(null);
  const [viewingPersonId, setViewingPersonId] = useState<string | null>(null);
  const [viewingPersonMode, setViewingPersonMode] = useState<'view' | 'edit'>('view');
  const [previewingSpaRecordId, setPreviewingSpaRecordId] = useState<string | null>(null);
  const [storageHydrated, setStorageHydrated] = useState(false);
  const [focusedDocId, setFocusedDocId] = useState<string | null>(null);
  const [focusedPage, setFocusedPage] = useState<number>(1);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [orgCreateTrigger, setOrgCreateTrigger] = useState(0);
  const [pengurusCreateTrigger, setPengurusCreateTrigger] = useState(0);
  const [pengurusOrgFilter, setPengurusOrgFilter] = useState<string>('all');

  // Global Quick Search (Cmd/Ctrl + K)
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');

  // Unlimited super-fast batch queue controls (default 10 parallel workers)
  const [concurrency, setConcurrency] = useState<number>(10);
  const [isQueuePaused, setIsQueuePaused] = useState<boolean>(false);
  const [isDownloadingFailed, setIsDownloadingFailed] = useState<boolean>(false);
  const [transferPopup, setTransferPopup] = useState<{
    open: boolean;
    mode: 'import' | 'export';
    message?: string;
  }>({ open: false, mode: 'import' });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sampleLoadedRef = useRef(false);
  const hasInitializedWorkspaceRef = useRef<boolean>(true);
  const samplePdfTriggeredRef = useRef<boolean>(false);

  const isSuperAdmin = isSuperAdminRole(authUser?.role);
  const isOperator = isOperatorRole(authUser?.role);
  const isAccountActive = authUser?.active !== false;
  const canWriteData = canManageDataRole(authUser?.role) && isAccountActive;
  const canDeleteAndConfigure = isSuperAdmin && isAccountActive;
  const isAdmin = canDeleteAndConfigure;
  const isReadOnly = !canWriteData;

  const authTokenRef = useRef<string | null>(null);
  const canWriteDataRef = useRef<boolean>(false);
  const canDeleteAndConfigureRef = useRef<boolean>(false);
  authTokenRef.current = authToken;
  canWriteDataRef.current = canWriteData;
  canDeleteAndConfigureRef.current = canDeleteAndConfigure;

  // Worker pool refs (immune to React closure staleness across unlimited files)
  const pendingQueueRef = useRef<string[]>([]);
  const activeWorkersRef = useRef<number>(0);
  const fileMapRef = useRef<Map<string, File>>(new Map());
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const isPausedRef = useRef<boolean>(false);
  const concurrencyRef = useRef<number>(10);

  // Consolidated single batch poller for all active server jobs (drastically reduces HTTP overhead)
  type PolledJobPayload = {
    status: 'processing' | 'done' | 'error' | 'not_found';
    result?: ExtractApiResponse;
    error?: string;
    failureType?: 'unreadable' | 'config' | 'transient';
  };
  const activeJobWaitersRef = useRef<Map<string, (res: PolledJobPayload) => void>>(new Map());
  const batchPollerActiveRef = useRef<boolean>(false);

  useEffect(() => {
    isPausedRef.current = isQueuePaused;
  }, [isQueuePaused]);

  useEffect(() => {
    concurrencyRef.current = concurrency;
  }, [concurrency]);

  // If a non-superadmin user somehow lands on settings, immediately redirect to Beranda
  useEffect(() => {
    if (authUser && !canDeleteAndConfigure && activeTab === 'settings') {
      setActiveTab('home');
    }
  }, [authUser, canDeleteAndConfigure, activeTab]);

  // Global Cmd/Ctrl + K shortcut for Quick Search (active only when logged in)
  useEffect(() => {
    if (!authUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickSearchOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setQuickSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authUser]);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const docsById = useMemo(() => {
    const map: Record<string, UploadedDocument> = {};
    for (const d of documents) map[d.id] = d;
    return map;
  }, [documents]);

  const queueStats = useMemo(() => {
    let queued = 0;
    let processing = 0;
    let ready = 0;
    let error = 0;
    for (const d of documents) {
      if (d.status === 'queued') queued++;
      else if (d.status === 'processing') processing++;
      else if (d.status === 'ready') ready++;
      else if (d.status === 'error') error++;
    }
    return {
      total: documents.length,
      queued,
      processing,
      ready,
      error,
      completed: ready + error,
    };
  }, [documents]);

  const isProcessingAny = queueStats.processing > 0 || queueStats.queued > 0;

  const totalPdfPages = useMemo(
    () =>
      documents
        .filter((d) => d.kind === 'pdf')
        .reduce((sum, d) => sum + d.pageCount, 0),
    [documents]
  );

  const parseJsonSafely = async <T,>(res: Response): Promise<T | null> => {
    const rawText = await res.text();
    if (!rawText) return null;
    try {
      return JSON.parse(rawText) as T;
    } catch {
      return null;
    }
  };

  // Consolidated batch status poller: checks all in-flight jobs in 1 single request every 350ms
  const ensureBatchPollerRunning = useCallback(() => {
    if (batchPollerActiveRef.current) return;
    batchPollerActiveRef.current = true;

    const runLoop = async () => {
      let consecutiveErrors = 0;
      while (activeJobWaitersRef.current.size > 0) {
        const token = authTokenRef.current;
        if (!token) break;
        const jobIds = Array.from(activeJobWaitersRef.current.keys());
        try {
          const res = await fetch('/api/extract-jobs/status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ jobIds }),
            cache: 'no-store',
          });
          const payload = await parseJsonSafely<{
            statuses?: Record<string, PolledJobPayload>;
          }>(res);

          if (res.ok && payload?.statuses) {
            consecutiveErrors = 0;
            for (const [jobId, info] of Object.entries(payload.statuses)) {
              if (!info || info.status === 'processing') continue;
              const resolver = activeJobWaitersRef.current.get(jobId);
              if (resolver) {
                activeJobWaitersRef.current.delete(jobId);
                resolver(info);
              }
            }
          } else {
            consecutiveErrors++;
          }
        } catch {
          consecutiveErrors++;
        }

        if (activeJobWaitersRef.current.size === 0) break;
        const delayMs =
          consecutiveErrors === 0 ? 350 : Math.min(3000, 500 * consecutiveErrors);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      batchPollerActiveRef.current = false;
    };

    void runLoop();
  }, []);

  const waitForBatchJob = useCallback(
    (jobId: string): Promise<PolledJobPayload> =>
      new Promise((resolve) => {
        activeJobWaitersRef.current.set(jobId, resolve);
        ensureBatchPollerRunning();
      }),
    [ensureBatchPollerRunning]
  );

  const extractFileToServer = useCallback(
    async (docId: string, fileBlob: Blob, fileName: string, silentSuccess = false) => {
      // Transient glitches auto-retry transparently; ONLY truly unreadable files are marked failed.
      const maxClientRetries = 6;

      for (let clientAttempt = 0; clientAttempt < maxClientRetries; clientAttempt++) {
        if (cancelledIdsRef.current.has(docId)) return;

        const formData = new FormData();
        formData.append('file', fileBlob, fileName);

        try {
          const token = authTokenRef.current;
          if (!token || !canWriteDataRef.current) {
            throw Object.assign(
              new Error('Sesi Admin atau Operator aktif diperlukan untuk mengekstrak dokumen.'),
              { failureType: 'config' as const }
            );
          }

          const submitRes = await fetch('/api/extract-jobs', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
            },
            body: formData,
          });

          const submitData = await parseJsonSafely<{
            jobId?: string;
            status?: string;
            error?: string;
            failureType?: 'unreadable' | 'config' | 'transient';
          }>(submitRes);

          if (!submitRes.ok || !submitData?.jobId) {
            const fType = submitData?.failureType;
            if (submitRes.status === 401) {
              throw Object.assign(
                new Error(submitData?.error || 'Sesi login berakhir. Silakan masuk ulang.'),
                { failureType: 'config' as const }
              );
            }
            if (fType === 'unreadable') {
              throw Object.assign(
                new Error(submitData?.error || 'File tidak dapat dibaca.'),
                { failureType: 'unreadable' as const }
              );
            }
            if (fType === 'config' || submitRes.status === 403) {
              throw Object.assign(
                new Error(
                  submitData?.error ||
                    'Akses ditolak atau API key Gemini tidak valid.'
                ),
                { failureType: 'config' as const }
              );
            }
            // Transient submit error -> retry with backoff
            if (clientAttempt < maxClientRetries - 1) {
              await new Promise((r) =>
                setTimeout(r, Math.min(8000, 800 * Math.pow(1.8, clientAttempt)))
              );
              continue;
            }
            throw Object.assign(
              new Error(submitData?.error || 'Server sedang sibuk sementara.'),
              { failureType: 'transient' as const }
            );
          }

          const polled = await waitForBatchJob(submitData.jobId);
          if (cancelledIdsRef.current.has(docId)) return;

          if (polled.status === 'not_found') {
            if (clientAttempt < maxClientRetries - 1) {
              await new Promise((r) => setTimeout(r, 700));
              continue;
            }
            throw Object.assign(new Error('Sesi server terputus sementara.'), {
              failureType: 'transient' as const,
            });
          }

          if (polled.status === 'error') {
            const fType = polled.failureType || 'unreadable';
            if (fType === 'transient' && clientAttempt < maxClientRetries - 1) {
              await new Promise((r) =>
                setTimeout(r, Math.min(10000, 1200 * Math.pow(1.8, clientAttempt)))
              );
              continue;
            }
            throw Object.assign(
              new Error(polled.error || 'File tidak dapat dibaca.'),
              { failureType: fType }
            );
          }

          if (polled.status === 'done' && polled.result) {
            const data = polled.result;
            const newRecords: ExtractedRecord[] = (data.records || []).map((rec, idx) => ({
              id: `${docId}-rec-${idx}-${Date.now()}`,
              sourceFileId: docId,
              sourceFileName: fileName,
              nama: rec.nama || '',
              nik: rec.nik || '',
              nomorAnggota: rec.nomorAnggota || '',
              alamat: rec.alamat || '',
              kecamatan: rec.kecamatan || '',
              desaKelurahan: rec.desaKelurahan || '',
              nomorTelepon: rec.nomorTelepon || '',
              email: rec.email || '',
              pageStart: rec.pageStart || 1,
              pageEnd: rec.pageEnd || rec.pageStart || 1,
            }));

            // Double guard: if zero usable records extracted, treat file as unreadable
            if (newRecords.length === 0) {
              throw Object.assign(
                new Error(
                  'File tidak terbaca atau tidak mengandung data anggota yang dapat diekstrak.'
                ),
                { failureType: 'unreadable' as const }
              );
            }

            setDocuments((prev) =>
              prev.map((d) => {
                if (d.id !== docId) return d;
                const updated: UploadedDocument = {
                  ...d,
                  status: 'ready',
                  pageCount: data.pageCount || d.pageCount,
                  documentSummary: data.documentSummary,
                  textPreview: data.extractedTextPreview || d.textPreview,
                  errorMessage: undefined,
                };
                void savePersistedDocument(updated);
                return updated;
              })
            );

            setRecords((prev) => [
              ...prev.filter((r) => r.sourceFileId !== docId),
              ...newRecords,
            ]);

            if (!silentSuccess) {
              showToast(
                'success',
                `${newRecords.length} data berhasil diekstrak dari "${fileName}".`
              );
            }
            return;
          }
        } catch (err) {
          if (cancelledIdsRef.current.has(docId)) return;
          const failureType =
            typeof err === 'object' && err !== null && 'failureType' in err
              ? (err as { failureType?: 'unreadable' | 'config' | 'transient' }).failureType
              : undefined;

          // Network / fetch exception -> retry transparently before giving up
          if (!failureType && clientAttempt < maxClientRetries - 1) {
            await new Promise((r) =>
              setTimeout(r, Math.min(8000, 900 * Math.pow(1.8, clientAttempt)))
            );
            continue;
          }

          const message =
            err instanceof Error
              ? err.message
              : 'File tidak dapat dibaca atau format rusak.';

          // Config error (API key invalid): pause queue and keep file queued rather than falsely marking unreadable
          if (failureType === 'config') {
            setIsQueuePaused(true);
            isPausedRef.current = true;
            if (!pendingQueueRef.current.includes(docId)) {
              pendingQueueRef.current.unshift(docId);
            }
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === docId ? { ...d, status: 'queued', errorMessage: undefined } : d
              )
            );
            showToast('error', message);
            return;
          }

          // Transient server hiccup after all retries: keep queued and pause rather than polluting unreadable list
          if (failureType === 'transient') {
            if (!pendingQueueRef.current.includes(docId)) {
              pendingQueueRef.current.push(docId);
            }
            setIsQueuePaused(true);
            isPausedRef.current = true;
            setDocuments((prev) =>
              prev.map((d) =>
                d.id === docId ? { ...d, status: 'queued', errorMessage: undefined } : d
              )
            );
            showToast(
              'error',
              'Koneksi ke server sibuk sementara. Antrean dijeda — klik Lanjutkan untuk meneruskan tanpa menandai file gagal.'
            );
            return;
          }

          // Strictly unreadable file: mark status = 'error' so user can inspect & download failed files
          setDocuments((prev) =>
            prev.map((d) => {
              if (d.id !== docId) return d;
              const updated: UploadedDocument = {
                ...d,
                status: 'error',
                errorMessage: message,
              };
              void savePersistedDocument(updated);
              return updated;
            })
          );
          if (!silentSuccess) {
            showToast('error', `${fileName}: ${message}`);
          }
          return;
        }
      }
    },
    [showToast, waitForBatchJob]
  );

  // Pulls queued documents up to `concurrencyRef.current` parallel workers (Superadmin/Operator)
  const pumpExtractionQueue = useCallback(() => {
    if (isPausedRef.current || !canWriteDataRef.current || !authTokenRef.current) return;

    while (
      activeWorkersRef.current < concurrencyRef.current &&
      pendingQueueRef.current.length > 0
    ) {
      const nextDocId = pendingQueueRef.current.shift();
      if (!nextDocId || cancelledIdsRef.current.has(nextDocId)) continue;

      const fileObj = fileMapRef.current.get(nextDocId);
      if (!fileObj) continue;

      activeWorkersRef.current += 1;
      const isBatchRun = pendingQueueRef.current.length > 0 || activeWorkersRef.current > 1;

      setDocuments((prev) =>
        prev.map((d) =>
          d.id === nextDocId
            ? { ...d, status: 'processing', errorMessage: undefined }
            : d
        )
      );

      extractFileToServer(nextDocId, fileObj, fileObj.name, isBatchRun).finally(() => {
        activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
        if (!isPausedRef.current && pendingQueueRef.current.length > 0) {
          pumpExtractionQueue();
        } else if (
          activeWorkersRef.current === 0 &&
          pendingQueueRef.current.length === 0 &&
          isBatchRun
        ) {
          showToast('success', 'Seluruh antrean ekstraksi dokumen telah selesai diproses.');
        }
      });
    }
  }, [extractFileToServer, showToast]);

  useEffect(() => {
    if (!isQueuePaused) {
      pumpExtractionQueue();
    }
  }, [isQueuePaused, concurrency, pumpExtractionQueue]);

  const enqueueFiles = useCallback(
    (files: File[], isSample = false) => {
      const validFiles = files.filter(isSupportedFile);
      const skippedCount = files.length - validFiles.length;

      if (validFiles.length === 0) {
        if (files.length > 0) {
          showToast(
            'error',
            'Tidak ada file berformat didukung (PDF, JPG, PNG, WEBP, DOCX, XLSX, XLS, CSV, TXT).'
          );
        }
        return;
      }

      const now = Date.now();
      const createdDocs: UploadedDocument[] = [];

      validFiles.forEach((file, idx) => {
        const docId = `doc-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
        const kind = detectFileKind(file.name, file.type);
        const objectUrl = kind === 'image' ? URL.createObjectURL(file) : undefined;

        fileMapRef.current.set(docId, file);
        pendingQueueRef.current.push(docId);

        const createdDoc: UploadedDocument = {
          id: docId,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          kind,
          pageCount: 1,
          status: 'queued',
          uploadedAt: now + idx,
          sourceFile: file,
          objectUrl,
          isSample,
        };
        createdDocs.push(createdDoc);
      });

      // Single batched IndexedDB transaction so uploading hundreds/thousands of files starts instantly
      void savePersistedDocumentsBatch(createdDocs);

      setDocuments((prev) => [...prev, ...createdDocs]);
      if (createdDocs.length > 0) {
        setFocusedDocId((prev) => prev || createdDocs[0].id);
        setFocusedPage(1);
      }

      if (validFiles.length > 1) {
        const skipNote = skippedCount > 0 ? ` (${skippedCount} file non-dokumen dilewati)` : '';
        showToast(
          'success',
          `${validFiles.length} dokumen masuk antrean ekstraksi paralel${skipNote}.`
        );
      }

      if (!isSample) {
        setTransferPopup({
          open: true,
          mode: 'import',
          message:
            validFiles.length > 1
              ? `Memproses ${validFiles.length} dokumen yang diimpor...`
              : `Memproses impor dokumen "${validFiles[0].name}"...`,
        });
      }

      setTimeout(() => pumpExtractionQueue(), 0);
    },
    [pumpExtractionQueue, showToast]
  );

  const handleUploadFiles = useCallback(
    (fileList: FileList | File[]) => {
      if (!canWriteDataRef.current) return;
      const files = Array.from(fileList);
      if (files.length === 0) return;
      enqueueFiles(files, false);
    },
    [enqueueFiles]
  );

  const loadSamplePdfInternal = useCallback(
    async (showPopup: boolean) => {
      if (!canWriteDataRef.current) return;
      try {
        const response = await fetch(SAMPLE_PDF_URL);
        if (!response.ok) {
          throw new Error('File PDF lampiran tidak ditemukan.');
        }
        const blob = await response.blob();
        const file = new File([blob], SAMPLE_PDF_NAME, { type: 'application/pdf' });
        enqueueFiles([file], true);
        if (showPopup) {
          setTransferPopup({
            open: true,
            mode: 'import',
            message: `Memproses impor lampiran "${SAMPLE_PDF_NAME}"...`,
          });
        }
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Gagal memuat file lampiran PDF.'
        );
      }
    },
    [enqueueFiles, showToast]
  );

  const handleLoadSamplePdf = useCallback(
    () => loadSamplePdfInternal(true),
    [loadSamplePdfInternal]
  );

  // Hydrate persisted workspace from IndexedDB first; only load sample PDF on brand-new workspace
  useEffect(() => {
    if (sampleLoadedRef.current) return;
    sampleLoadedRef.current = true;

    loadPersistedWorkspace().then((persisted) => {
      if (persisted.options) {
        setOptions((prev) => ({ ...prev, ...persisted.options }));
      }
      if (persisted.documents.length > 0) {
        const queuedToResume: string[] = [];
        for (const doc of persisted.documents) {
          if (doc.sourceFile) {
            fileMapRef.current.set(doc.id, doc.sourceFile);
            if (doc.status === 'queued') {
              queuedToResume.push(doc.id);
            }
          }
        }
        setDocuments(persisted.documents);
        setFocusedDocId(persisted.documents[0].id);
        if (queuedToResume.length > 0) {
          pendingQueueRef.current.push(...queuedToResume);
        }
      }
      if (persisted.records.length > 0) {
        setRecords(persisted.records);
      }
      if (persisted.organizations.length > 0) {
        setOrganizations(persisted.organizations);
      }
      if (persisted.pengurus.length > 0) {
        setPengurus(persisted.pengurus);
      }
      hasInitializedWorkspaceRef.current = persisted.hasInitialized;
      setStorageHydrated(true);
    });
  }, []);

  // Once an authorized writer is logged in and storage is hydrated, resume queued jobs or load sample PDF on brand-new workspace
  useEffect(() => {
    if (!storageHydrated || !canWriteData || !authToken) return;
    if (pendingQueueRef.current.length > 0) {
      pumpExtractionQueue();
    }
    if (!hasInitializedWorkspaceRef.current && !samplePdfTriggeredRef.current) {
      samplePdfTriggeredRef.current = true;
      void loadSamplePdfInternal(false);
    }
  }, [storageHydrated, canWriteData, authToken, loadSamplePdfInternal, pumpExtractionQueue]);

  // Debounced IndexedDB persistence so rapid bulk completions never stall extraction throughput
  useEffect(() => {
    if (!storageHydrated) return;
    const timer = setTimeout(() => {
      void savePersistedRecords(records);
    }, 600);
    return () => clearTimeout(timer);
  }, [records, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    void savePersistedOptions(options);
  }, [options, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    void savePersistedOrganizations(organizations);
  }, [organizations, storageHydrated]);

  useEffect(() => {
    if (!storageHydrated) return;
    void savePersistedPengurus(pengurus);
  }, [pengurus, storageHydrated]);

  const handleReExtractDocument = useCallback(
    async (docId: string) => {
      if (!canWriteDataRef.current) return;
      const doc = docsById[docId];
      if (!doc) return;
      let fileObj = fileMapRef.current.get(docId) || doc.sourceFile;
      if (!fileObj) {
        const buf = await resolveDocumentBuffer(doc);
        if (!buf) return;
        fileObj = new File([buf], doc.name, { type: doc.mimeType });
        fileMapRef.current.set(docId, fileObj);
      }
      cancelledIdsRef.current.delete(docId);
      if (!pendingQueueRef.current.includes(docId)) {
        pendingQueueRef.current.unshift(docId);
      }
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === docId ? { ...d, status: 'queued', errorMessage: undefined } : d
        )
      );
      setIsQueuePaused(false);
      isPausedRef.current = false;
      setTransferPopup({
        open: true,
        mode: 'import',
        message: `Mengekstrak ulang dokumen "${doc.name}"...`,
      });
      setTimeout(() => pumpExtractionQueue(), 0);
    },
    [docsById, pumpExtractionQueue]
  );

  const handleRetryAllFailed = useCallback(() => {
    if (!canWriteDataRef.current) return;
    const failedIds = documents.filter((d) => d.status === 'error').map((d) => d.id);
    if (failedIds.length === 0) return;
    for (const id of failedIds) {
      cancelledIdsRef.current.delete(id);
      if (!pendingQueueRef.current.includes(id)) {
        pendingQueueRef.current.push(id);
      }
    }
    setDocuments((prev) =>
      prev.map((d) =>
        d.status === 'error' ? { ...d, status: 'queued', errorMessage: undefined } : d
      )
    );
    setIsQueuePaused(false);
    isPausedRef.current = false;
    setTransferPopup({
      open: true,
      mode: 'import',
      message: `Mengulang ekstraksi ${failedIds.length} dokumen gagal...`,
    });
    showToast('success', `${failedIds.length} dokumen gagal dimasukkan kembali ke antrean.`);
    setTimeout(() => pumpExtractionQueue(), 0);
  }, [documents, pumpExtractionQueue, showToast]);

  const handleCancelQueued = useCallback(() => {
    if (!canWriteDataRef.current) return;
    const queuedIds = new Set(pendingQueueRef.current);
    pendingQueueRef.current = [];
    // Remove cancelled unstarted files instead of marking them failed (failed is strictly for unreadable files)
    for (const id of queuedIds) {
      cancelledIdsRef.current.add(id);
      fileMapRef.current.delete(id);
      void deletePersistedDocument(id);
    }
    setDocuments((prev) =>
      prev.filter((d) => !(queuedIds.has(d.id) && d.status === 'queued'))
    );
    showToast('success', 'Sisa antrean yang belum diproses telah dibatalkan.');
  }, [showToast]);

  const handleDownloadFailedFiles = useCallback(async () => {
    const failedDocs = documents.filter((d) => d.status === 'error');
    if (failedDocs.length === 0) {
      showToast('error', 'Tidak ada file gagal (tidak terbaca) untuk diunduh.');
      return;
    }
    setIsDownloadingFailed(true);
    setTransferPopup({
      open: true,
      mode: 'export',
      message: `Menyiapkan ekspor ${failedDocs.length} berkas gagal...`,
    });
    try {
      const res = await downloadFailedDocumentsBundle(failedDocs);
      const doneMsg = res.isZip
        ? `${res.count} file gagal tidak terbaca diunduh dalam "${res.fileName}".`
        : `File gagal "${res.fileName}" berhasil diunduh.`;
      setTransferPopup({ open: true, mode: 'export', message: doneMsg });
      showToast('success', doneMsg);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal mengunduh file yang gagal terekstrak.'
      );
    } finally {
      setIsDownloadingFailed(false);
    }
  }, [documents, showToast]);

  const handleDownloadSingleDocument = useCallback(
    async (docId: string) => {
      const doc = docsById[docId];
      if (!doc) return;
      const ok = await downloadSingleOriginalDocument(doc);
      if (ok) {
        showToast('success', `File "${doc.name}" berhasil diunduh.`);
      } else {
        showToast('error', `Isi file "${doc.name}" tidak lagi tersedia di browser.`);
      }
    },
    [docsById, showToast]
  );

  const handleRemoveDocument = useCallback((docId: string) => {
    if (!canDeleteAndConfigureRef.current) return;
    cancelledIdsRef.current.add(docId);
    pendingQueueRef.current = pendingQueueRef.current.filter((id) => id !== docId);
    fileMapRef.current.delete(docId);
    void deletePersistedDocument(docId);
    setDocuments((prev) => {
      const target = prev.find((d) => d.id === docId);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((d) => d.id !== docId);
    });
    setRecords((prev) => prev.filter((r) => r.sourceFileId !== docId));
  }, []);

  const handleUpdateRecord = useCallback(
    (id: string, patch: Partial<ExtractedRecord>) => {
      if (!canWriteDataRef.current) return;
      setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    },
    []
  );

  const handleToggleVerifyRecord = useCallback(
    (rec: ExtractedRecord) => {
      if (!canWriteDataRef.current) return;
      const nextVerified = !rec.verified;
      setRecords((prev) =>
        prev.map((r) =>
          r.id === rec.id
            ? {
                ...r,
                verified: nextVerified,
                verifiedAt: nextVerified ? Date.now() : undefined,
              }
            : r
        )
      );
      showToast(
        'success',
        nextVerified
          ? `Anggota "${rec.nama || 'Tanpa Nama'}" berhasil diverifikasi.`
          : `Status verifikasi "${rec.nama || 'Tanpa Nama'}" dibatalkan.`
      );
    },
    [showToast]
  );

  const handleAddManualRecord = useCallback(() => {
    if (!canWriteDataRef.current) return;
    const fallbackDoc = documents[0];
    const newRec: ExtractedRecord = {
      id: `manual-${Date.now()}`,
      sourceFileId: fallbackDoc?.id || 'manual',
      sourceFileName: fallbackDoc?.name || 'Input Manual',
      nama: '',
      nik: '',
      nomorAnggota: '',
      alamat: '',
      kecamatan: '',
      desaKelurahan: '',
      nomorTelepon: '',
      email: '',
      pageStart: 1,
      pageEnd: 1,
    };
    setRecords((prev) => [...prev, newRec]);
  }, [documents]);

  const handleDeleteRecords = useCallback(
    (ids: string[]) => {
      if (!canDeleteAndConfigureRef.current) return;
      const idSet = new Set(ids);
      const removedSubmissionIds = records
        .filter((r) => idSet.has(r.id) && r.publicSubmissionId)
        .map((r) => r.publicSubmissionId as string);

      setRecords((prev) => prev.filter((r) => !idSet.has(r.id)));

      const token = authTokenRef.current;
      for (const subId of removedSubmissionIds) {
        void fetch(`/api/public/submissions/${encodeURIComponent(subId)}`, {
          method: 'DELETE',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        }).catch(() => {});
      }
    },
    [records]
  );

  // Merge a server submission (from Cara 1 KTP+SPA or Cara 2 Public Link) into Kelola Anggota + Dokumen Sumber
  const mergeSubmissionsIntoWorkspace = useCallback(
    (submissions: PublicSubmissionDto[], notifyIfNew = false) => {
      setPublicSubmissionCount(
        submissions.filter((s) => s.source === 'public_link').length
      );
      if (submissions.length === 0) return;

      const existingSubIds = new Set(
        records
          .map((r) => r.publicSubmissionId)
          .filter((v): v is string => Boolean(v))
      );

      const newDocs: UploadedDocument[] = [];
      const newRecs: ExtractedRecord[] = [];

      for (const sub of submissions) {
        if (existingSubIds.has(sub.id)) continue;

        const primaryAttachment = sub.spa || sub.ktp;
        const docId = `subdoc-${sub.id}`;
        const primaryName =
          primaryAttachment?.name || `${sub.record.nama || 'Anggota'}_SPA.pdf`;
        const primaryMime = primaryAttachment?.mimeType || 'application/pdf';
        const kind = detectFileKind(primaryName, primaryMime);

        if (primaryAttachment) {
          newDocs.push({
            id: docId,
            name: primaryName,
            mimeType: primaryMime,
            size: primaryAttachment.size || 0,
            kind,
            pageCount: Math.max(1, sub.record.pageEnd || 1),
            status: 'ready',
            documentSummary: sub.documentSummary,
            uploadedAt: sub.createdAt || Date.now(),
            remoteUrl: primaryAttachment.url,
            objectUrl: kind === 'image' ? primaryAttachment.url : undefined,
          });
        }

        newRecs.push({
          id: `subrec-${sub.id}`,
          sourceFileId: docId,
          sourceFileName: primaryName,
          nama: sub.record.nama || '',
          nik: sub.record.nik || '',
          nomorAnggota: sub.record.nomorAnggota || '',
          alamat: sub.record.alamat || '',
          kecamatan: sub.record.kecamatan || '',
          desaKelurahan: sub.record.desaKelurahan || '',
          nomorTelepon: sub.record.nomorTelepon || '',
          email: sub.record.email || '',
          pageStart: sub.record.pageStart || 1,
          pageEnd: sub.record.pageEnd || 1,
          inputSource: sub.source === 'public_link' ? 'public_link' : 'ktp_spa',
          publicSubmissionId: sub.id,
          ktpFileUrl: sub.ktp?.url,
          ktpFileName: sub.ktp?.name,
          ktpMimeType: sub.ktp?.mimeType,
          spaFileUrl: sub.spa?.url,
          spaFileName: sub.spa?.name,
          spaMimeType: sub.spa?.mimeType,
          videoFileUrl: sub.video?.url,
          videoFileName: sub.video?.name,
        });
      }

      if (newDocs.length > 0) {
        setDocuments((prev) => {
          const existingDocIds = new Set(prev.map((d) => d.id));
          const freshDocs = newDocs.filter((d) => !existingDocIds.has(d.id));
          if (freshDocs.length === 0) return prev;
          void savePersistedDocumentsBatch(freshDocs);
          return [...freshDocs, ...prev];
        });
      }

      if (newRecs.length > 0) {
        setRecords((prev) => {
          const existingIds = new Set(prev.map((r) => r.publicSubmissionId).filter(Boolean));
          const fresh = newRecs.filter((r) => !existingIds.has(r.publicSubmissionId));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
        if (notifyIfNew) {
          showToast(
            'success',
            `${newRecs.length} data anggota baru berhasil masuk ke Kelola Anggota.`
          );
        }
      }
    },
    [records, showToast]
  );

  const syncPublicSubmissions = useCallback(
    async (notifyIfNew = false) => {
      const token = authTokenRef.current;
      if (isDirectPublicMode || !token) return;
      setIsSyncingPublic(true);
      try {
        const res = await fetch('/api/public/submissions', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { submissions?: PublicSubmissionDto[] };
        if (Array.isArray(data.submissions)) {
          mergeSubmissionsIntoWorkspace(data.submissions, notifyIfNew);
        }
      } catch {
        // Ignore transient sync error
      } finally {
        setIsSyncingPublic(false);
      }
    },
    [isDirectPublicMode, mergeSubmissionsIntoWorkspace]
  );

  // Load public portal settings & keep public submissions synced once authenticated
  useEffect(() => {
    if (isDirectPublicMode) return;
    fetch('/api/public/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PublicPortalSettings | null) => {
        if (data) setPublicSettings(data);
      })
      .catch(() => {});
  }, [isDirectPublicMode]);

  useEffect(() => {
    if (isDirectPublicMode || !storageHydrated || !authToken) return;
    void syncPublicSubmissions(false);
    const interval = setInterval(() => {
      void syncPublicSubmissions(false);
    }, 15000);
    return () => clearInterval(interval);
  }, [isDirectPublicMode, storageHydrated, authToken, syncPublicSubmissions]);

  // Firebase Auth Guard & Realtime Auth Listener
  useEffect(() => {
    if (!auth || !isFirebaseConfigured || !isFirebaseReady) {
      setAuthLoading(false);
      return;
    }

    const firebaseAuth = auth;
    let settled = false;
    const safetyTimer = setTimeout(() => {
      if (!settled) {
        settled = true;
        setAuthLoading(false);
      }
    }, 4000);

    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = onAuthStateChanged(
        firebaseAuth,
        async (firebaseUser) => {
          settled = true;
          clearTimeout(safetyTimer);
          if (firebaseUser) {
            // Whitelist Check
            if (!isUidAllowed(firebaseUser.uid)) {
              showToast(
                'error',
                `Akses ditolak: Akun Anda (UID: ${firebaseUser.uid}) tidak terdaftar dalam whitelist.`
              );
              try {
                await signOut(firebaseAuth);
              } catch {
                // Ignore
              }
              setAuthUser(null);
              setAuthToken(null);
              setRoleError(null);
              authTokenRef.current = null;
              canWriteDataRef.current = false;
              canDeleteAndConfigureRef.current = false;
              setAuthLoading(false);
              return;
            }

            try {
              const token = await firebaseUser.getIdToken();
              const profile = await fetchUserProfileFromFirestore(
                firebaseUser.uid,
                firebaseUser.email || '',
                firebaseUser.displayName
              );

              // Jangan otomatis signOut jika gagal membaca users/{uid} (permission-denied / error jaringan).
              // Tampilkan pesan error saja dan batasi hak akses ke 'operator'.
              const defaultJabatan =
                profile.role === 'superadmin'
                  ? 'Superadmin DPD PSI Garut'
                  : profile.role === 'operator'
                    ? 'Operator DPD PSI Garut'
                    : 'Ketua DPD PSI Garut';

              const mappedUser: AuthUser = {
                id: firebaseUser.uid,
                username: firebaseUser.email?.split('@')[0] || firebaseUser.uid.slice(0, 8),
                role: profile.role,
                fullName:
                  profile.fullName ||
                  firebaseUser.displayName ||
                  firebaseUser.email ||
                  'Pengguna SIAP PSI Garut',
                jabatan: profile.jabatan || defaultJabatan,
                email: firebaseUser.email || '',
                phone: profile.phone || firebaseUser.phoneNumber || '',
                organisasi: profile.organisasi || 'DPD PSI Kabupaten Garut',
                active: profile.active,
                createdAt: Date.now(),
                updatedAt: Date.now(),
              };

              authTokenRef.current = token;
              canWriteDataRef.current = canManageDataRole(profile.role) && profile.active;
              canDeleteAndConfigureRef.current =
                canDeleteOrConfigureRole(profile.role) && profile.active;
              setAuthToken(token);
              setAuthUser(mappedUser);
              setRoleError(profile.profileError || null);
            } catch {
              setAuthUser(null);
              setAuthToken(null);
              setRoleError(null);
              authTokenRef.current = null;
              canWriteDataRef.current = false;
              canDeleteAndConfigureRef.current = false;
            }
          } else {
            setAuthUser(null);
            setAuthToken(null);
            setRoleError(null);
            authTokenRef.current = null;
            canWriteDataRef.current = false;
            canDeleteAndConfigureRef.current = false;
          }
          setAuthLoading(false);
        },
        (err) => {
          settled = true;
          clearTimeout(safetyTimer);
          console.error('Firebase onAuthStateChanged error:', err);
          setAuthLoading(false);
        }
      );
    } catch (err) {
      settled = true;
      clearTimeout(safetyTimer);
      console.error('Failed to subscribe to Firebase auth state:', err);
      setAuthLoading(false);
    }

    return () => {
      clearTimeout(safetyTimer);
      if (unsubscribe) unsubscribe();
    };
  }, [showToast]);

  const handleLoginSuccess = useCallback(
    (token: string, user: AuthUser, profileError?: string) => {
      const nextActive = user.active !== false;
      authTokenRef.current = token;
      canWriteDataRef.current = canManageDataRole(user.role) && nextActive;
      canDeleteAndConfigureRef.current = canDeleteOrConfigureRole(user.role) && nextActive;
      setAuthToken(token);
      setAuthUser(user);
      setRoleError(profileError || null);
      setActiveTab('home');
      setPreviewPublicPortal(false);
      if (profileError) {
        showToast('error', profileError);
      } else if (!nextActive) {
        showToast(
          'error',
          'Akun Anda sedang dinonaktifkan (active: false). Akses dibatasi hanya lihat.'
        );
      } else {
        showToast(
          'success',
          `Selamat datang, ${user.fullName} (${getRoleLabel(user.role)}).`
        );
      }
    },
    [showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      if (auth) {
        await signOut(auth);
      }
    } catch {
      // Ignore
    }
    authTokenRef.current = null;
    canWriteDataRef.current = false;
    canDeleteAndConfigureRef.current = false;
    setAuthToken(null);
    setAuthUser(null);
    setRoleError(null);
    setActiveTab('home');
    setMemberInputOpen(false);
    setViewingPersonId(null);
    setPreviewingSpaRecordId(null);
    setPreviewPayload(null);
    setQuickSearchOpen(false);
    setMobileMenuOpen(false);
    setToast(null);
  }, []);

  const handleRetryLoadRole = useCallback(async () => {
    if (!authUser) return;
    setIsRetryingRole(true);
    try {
      const profile = await fetchUserProfileFromFirestore(
        authUser.id,
        authUser.email,
        authUser.fullName
      );
      const defaultJabatan =
        profile.role === 'superadmin'
          ? 'Superadmin DPD PSI Garut'
          : profile.role === 'operator'
            ? 'Operator DPD PSI Garut'
            : 'Ketua DPD PSI Garut';

      const nextUser: AuthUser = {
        ...authUser,
        role: profile.role,
        active: profile.active,
        fullName: profile.fullName || authUser.fullName,
        jabatan: profile.jabatan || defaultJabatan,
        phone: profile.phone || authUser.phone,
        organisasi: profile.organisasi || authUser.organisasi,
        updatedAt: Date.now(),
      };

      canWriteDataRef.current = canManageDataRole(profile.role) && profile.active;
      canDeleteAndConfigureRef.current =
        canDeleteOrConfigureRole(profile.role) && profile.active;
      setAuthUser(nextUser);
      setRoleError(profile.profileError || null);

      if (profile.profileError) {
        showToast('error', profile.profileError);
      } else {
        showToast(
          'success',
          `Profil peran berhasil dimuat: ${getRoleLabel(profile.role)}.`
        );
      }
    } finally {
      setIsRetryingRole(false);
    }
  }, [authUser, showToast]);

  const handleSavePublicSettings = useCallback(
    async (patch: Partial<PublicPortalSettings>) => {
      if (!canDeleteAndConfigureRef.current || !authTokenRef.current) return;
      const next = { ...publicSettings, ...patch };
      setPublicSettings(next);
      try {
        const res = await fetch('/api/public/settings', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authTokenRef.current}`,
          },
          body: JSON.stringify(next),
        });
        if (res.ok) {
          const saved = (await res.json()) as PublicPortalSettings;
          setPublicSettings(saved);
          showToast('success', 'Pengaturan link publik berhasil disimpan.');
        } else {
          showToast('error', 'Gagal menyimpan pengaturan link publik.');
        }
      } catch {
        showToast('error', 'Gagal menyimpan pengaturan link publik.');
      }
    },
    [publicSettings, showToast]
  );

  const handleKtpSpaExtracted = useCallback(
    (submission: PublicSubmissionDto) => {
      if (!canWriteDataRef.current) return;
      mergeSubmissionsIntoWorkspace([submission], false);
      setActiveTab('database');
      showToast(
        'success',
        `Data "${submission.record.nama || 'Anggota'}" berhasil diekstrak dari KTP & SPA ke Kelola Anggota.`
      );
    },
    [mergeSubmissionsIntoWorkspace, showToast]
  );

  const handleSaveOrganization = useCallback(
    (org: OrganizationItem) => {
      if (!canWriteDataRef.current) return;
      setOrganizations((prev) => {
        const exists = prev.some((o) => o.id === org.id);
        return exists ? prev.map((o) => (o.id === org.id ? org : o)) : [...prev, org];
      });
      showToast('success', `Organisasi "${org.nama}" berhasil disimpan.`);
    },
    [showToast]
  );

  const handleBatchAddOrganizations = useCallback(
    (orgs: OrganizationItem[]) => {
      if (!canWriteDataRef.current || orgs.length === 0) return;
      setOrganizations((prev) => [...prev, ...orgs]);
      showToast('success', `${orgs.length} organisasi berhasil dibuat dari wilayah anggota.`);
    },
    [showToast]
  );

  const handleDeleteOrganization = useCallback(
    (orgId: string) => {
      if (!canDeleteAndConfigureRef.current) return;
      setOrganizations((prev) => prev.filter((o) => o.id !== orgId));
      setPengurus((prev) => prev.filter((p) => p.organizationId !== orgId));
      showToast('success', 'Organisasi dan data pengurus terkait telah dihapus.');
    },
    [showToast]
  );

  const handleSavePengurus = useCallback(
    (item: PengurusItem) => {
      if (!canWriteDataRef.current) return;
      setPengurus((prev) => {
        const exists = prev.some((p) => p.id === item.id);
        return exists ? prev.map((p) => (p.id === item.id ? item : p)) : [...prev, item];
      });
      showToast('success', `Data pengurus "${item.nama}" berhasil disimpan.`);
    },
    [showToast]
  );

  const handleDeletePengurus = useCallback(
    (id: string) => {
      if (!canDeleteAndConfigureRef.current) return;
      setPengurus((prev) => prev.filter((p) => p.id !== id));
      showToast('success', 'Data pengurus telah dihapus.');
    },
    [showToast]
  );

  const handleOpenBulkPdfExport = useCallback(
    (recordsToExport: ExtractedRecord[]) => {
      const pdfEligible = recordsToExport.filter((rec) => {
        const doc = docsById[rec.sourceFileId];
        return (
          doc?.kind === 'pdf' &&
          Boolean(doc.arrayBuffer || doc.sourceFile || doc.remoteUrl)
        );
      });

      if (pdfEligible.length === 0) {
        showToast('error', 'Tidak ada data bersumber PDF yang tersedia untuk diekspor.');
        return;
      }

      const rawBaseList = pdfEligible.map((rec) => ({
        id: rec.id,
        baseName: getAutoRecordFileName(rec, options),
      }));
      const dedupedNames = deduplicateBaseNames(rawBaseList);

      const segments: SplitSegment[] = pdfEligible.map((rec, idx) => {
        const doc = docsById[rec.sourceFileId];
        const start = Math.max(1, rec.pageStart || 1);
        const end = Math.max(start, rec.pageEnd || start);
        const pages: number[] = [];
        for (let p = start; p <= end; p++) pages.push(p);

        return {
          id: `bulk-pdf-${rec.id}`,
          sourceFileId: doc.id,
          sourceFileName: doc.name,
          label: `Data #${idx + 1}`,
          extractedName: formatNama(rec.nama, options.nameCase) || doc.name,
          fileName: dedupedNames[rec.id],
          pages,
        };
      });

      setPreviewPayload({
        kind: 'pdf',
        segments,
        documentsById: docsById,
      });
    },
    [docsById, options, showToast]
  );

  const viewingPersonRecord = useMemo(
    () => (viewingPersonId ? records.find((r) => r.id === viewingPersonId) || null : null),
    [records, viewingPersonId]
  );

  const previewingSpaRecord = useMemo(
    () =>
      previewingSpaRecordId
        ? records.find((r) => r.id === previewingSpaRecordId) || null
        : null,
    [records, previewingSpaRecordId]
  );

  const navigateWorkspace = useCallback((tab: WorkspaceTab) => {
    if (!canDeleteAndConfigureRef.current && (tab === 'settings' || tab === 'split' || tab === 'documents')) {
      return;
    }
    if (tab === 'documents') {
      setActiveTab('settings');
      setSettingsSubTab('export_import');
      setExportImportSection('import');
    } else if (tab === 'split') {
      setActiveTab('settings');
      setSettingsSubTab('export_import');
      setExportImportSection('export');
    } else {
      setActiveTab(tab);
    }
  }, []);

  const handleTriggerUpload = () => {
    if (!canWriteDataRef.current) return;
    fileInputRef.current?.click();
  };

  const handleRestoreWorkspace = useCallback(
    async (payload: RestoredWorkspacePayload) => {
      if (!canDeleteAndConfigureRef.current) return;

      // Cancel any currently queued extraction work
      for (const id of pendingQueueRef.current) {
        cancelledIdsRef.current.add(id);
      }
      pendingQueueRef.current = [];
      fileMapRef.current.clear();

      for (const doc of payload.documents) {
        if (doc.sourceFile instanceof File) {
          fileMapRef.current.set(doc.id, doc.sourceFile);
        }
      }

      await restorePersistedWorkspace({
        records: payload.records,
        documents: payload.documents,
        organizations: payload.organizations,
        pengurus: payload.pengurus,
        options: payload.options,
      });

      hasInitializedWorkspaceRef.current = true;
      setDocuments(payload.documents);
      setRecords(payload.records);
      setOrganizations(payload.organizations);
      setPengurus(payload.pengurus);
      setOptions(payload.options);
      setPublicSettings(payload.publicSettings);
      if (typeof payload.submissionsCount === 'number') {
        setPublicSubmissionCount(payload.submissionsCount);
      }
      setFocusedDocId(payload.documents[0]?.id ?? null);
      setFocusedPage(1);
      setViewingPersonId(null);
      setPreviewingSpaRecordId(null);
      setPreviewPayload(null);

      showToast(
        'success',
        `Backup berhasil dipulihkan (${payload.records.length} anggota, ${payload.organizations.length} organisasi, ${payload.pengurus.length} pengurus).`
      );
    },
    [showToast]
  );

  const handleResetAllData = useCallback(
    async (resetOtherAccounts: boolean) => {
      if (!canDeleteAndConfigureRef.current || !authTokenRef.current) return;

      const res = await fetch('/api/admin/reset-all', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({
          confirmText: 'RESET',
          resetOtherAccounts,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        publicSettings?: PublicPortalSettings;
        removedAccountsCount?: number;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || 'Gagal mereset data pada server.');
      }

      // Cancel all queued/in-flight extraction work
      for (const id of pendingQueueRef.current) {
        cancelledIdsRef.current.add(id);
      }
      pendingQueueRef.current = [];
      fileMapRef.current.clear();

      // Clear IndexedDB & localStorage targets
      await clearPersistedWorkspace(DEFAULT_EXPORT_OPTIONS);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem('dokumensheet_org_targets_v1');
        } catch {
          // Ignore storage error
        }
      }

      hasInitializedWorkspaceRef.current = true;
      setDocuments([]);
      setRecords([]);
      setOrganizations([]);
      setPengurus([]);
      setOptions(DEFAULT_EXPORT_OPTIONS);
      setPublicSettings(data?.publicSettings || DEFAULT_PUBLIC_SETTINGS);
      setPublicSubmissionCount(0);
      setFocusedDocId(null);
      setFocusedPage(1);
      setViewingPersonId(null);
      setPreviewingSpaRecordId(null);
      setPreviewPayload(null);
      setPengurusOrgFilter('all');

      const extraNote =
        resetOtherAccounts && typeof data?.removedAccountsCount === 'number' && data.removedAccountsCount > 0
          ? ` ${data.removedAccountsCount} akun akses tambahan juga dihapus.`
          : '';
      showToast('success', `Seluruh data aplikasi berhasil direset ke kondisi kosong.${extraNote}`);
    },
    [showToast]
  );

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'home',
      label: 'Beranda',
      icon: <Home className="h-4 w-4" />,
    },
    {
      id: 'organization',
      label: 'Organisasi',
      icon: <Building2 className="h-4 w-4" />,
    },
    {
      id: 'pengurus',
      label: 'Pengurus',
      icon: <UserCheck className="h-4 w-4" />,
    },
    {
      id: 'database',
      label: 'Anggota',
      icon: <Users className="h-4 w-4" />,
    },
    ...(canDeleteAndConfigure
      ? [
          {
            id: 'settings' as WorkspaceTab,
            label: 'Pengaturan',
            icon: <Settings className="h-4 w-4" />,
          },
        ]
      : []),
  ];

  const activeBreadcrumbLabel =
    activeTab === 'home'
      ? 'Beranda'
      : activeTab === 'database'
        ? 'Anggota'
        : activeTab === 'organization'
          ? 'Organisasi'
          : activeTab === 'pengurus'
            ? 'Pengurus'
            : settingsSubTab === 'profile'
              ? 'Pengaturan · Profil Admin'
              : settingsSubTab === 'access'
                ? 'Pengaturan · Akses'
                : settingsSubTab === 'export_import'
                  ? 'Pengaturan · Ekspor/Impor'
                  : settingsSubTab === 'backup_reset'
                    ? 'Pengaturan · Reset & Backup'
                    : 'Pengaturan · Umum & Link Publik';

  // Quick Search Results
  const quickSearchResults = useMemo(() => {
    const q = quickSearchQuery.trim().toLowerCase();
    const matchedMembers = records
      .filter(
        (r) =>
          !q ||
          r.nama.toLowerCase().includes(q) ||
          r.nik.toLowerCase().includes(q) ||
          r.kecamatan.toLowerCase().includes(q) ||
          r.desaKelurahan.toLowerCase().includes(q)
      )
      .slice(0, 6);

    const matchedOrgs = organizations
      .filter(
        (o) =>
          !q ||
          o.nama.toLowerCase().includes(q) ||
          o.kecamatan.toLowerCase().includes(q) ||
          o.tingkat.toLowerCase().includes(q)
      )
      .slice(0, 4);

    const matchedPengurus = pengurus
      .filter(
        (p) =>
          !q ||
          p.nama.toLowerCase().includes(q) ||
          p.jabatan.toLowerCase().includes(q)
      )
      .slice(0, 4);

    return { matchedMembers, matchedOrgs, matchedPengurus };
  }, [quickSearchQuery, records, organizations, pengurus]);

  // Direct Public Link View ("Verifasi Anggota PSI Kabupaten Garut") or Preview
  if (isDirectPublicMode || previewPublicPortal) {
    return (
      <PublicVerificationView
        isAdminPreview={previewPublicPortal && !isDirectPublicMode}
        onExitPreview={() => {
          setPreviewPublicPortal(false);
          if (authTokenRef.current) {
            void syncPublicSubmissions(false);
          }
        }}
        onSubmissionSuccess={(sub) => {
          if (!isDirectPublicMode && authTokenRef.current) {
            mergeSubmissionsIntoWorkspace([sub], false);
          }
        }}
      />
    );
  }

  // Auth Session Loading Screen
  if (authLoading && !isDirectPublicMode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#080C17] text-slate-100">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-red-500 border-t-transparent" />
          <p className="font-display text-xs text-slate-400">Memeriksa sesi login...</p>
        </div>
      </div>
    );
  }

  // Authentication Gate: require Login
  if (!authUser || !authToken) {
    return (
      <LoginView
        onLoginSuccess={handleLoginSuccess}
        onOpenPublicForm={() => setPreviewPublicPortal(true)}
      />
    );
  }

  return (
    <div className="flex min-h-screen bg-[#080C17] text-slate-100">
      {/* Hidden global multi-file input (unlimited files & unlimited size) */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.xls,.csv,.txt,.md,.json"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleUploadFiles(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar (Midnight Navy matching reference UI) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-white/[0.08] bg-[#0A0F1D] transition-all duration-200 lg:static ${
          sidebarCollapsed ? 'lg:w-0 lg:overflow-hidden lg:border-r-0' : 'w-64'
        } ${mobileMenuOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header */}
        <div className="flex h-16 shrink-0 items-center justify-between px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/24Artboard_25_300x_65d44add.png"
              alt="Logo Gajah PSI"
              className="h-9 w-auto shrink-0 select-none object-contain"
            />
            <img
              src="/assets/aistudio/Salinan_24Artboard_25_300x_c1a6a4d2.png"
              alt="PSI"
              className="h-9 w-auto shrink-0 select-none object-contain"
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-white/[0.06] hover:text-white lg:hidden"
            aria-label="Tutup menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Search Trigger (Matching Reference "Cari... ⌘K") */}
        <div className="px-3.5 pb-3">
          <button
            type="button"
            onClick={() => {
              setQuickSearchQuery('');
              setQuickSearchOpen(true);
            }}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] bg-[#0D1322] px-3 py-2 text-xs text-slate-400 transition-colors hover:border-white/[0.16] hover:text-slate-200"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5 text-slate-500" />
              <span>Cari...</span>
            </span>
            <kbd className="rounded border border-white/[0.1] bg-[#080C17] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              ⌘K
            </kbd>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1 px-3 py-1" aria-label="Navigasi utama">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#151F35] text-red-400'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <span className={active ? 'text-red-400' : 'text-slate-500'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
        {/* Signed-in Account Footer & Logout */}
        <div className="border-t border-white/[0.08] p-3">
          <div className="rounded-lg border border-white/[0.07] bg-[#0D1322] p-2.5">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                  isSuperAdmin
                    ? 'bg-red-600/20 text-red-400'
                    : isOperator
                      ? 'bg-sky-500/15 text-sky-300'
                      : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {authUser.fullName.trim().slice(0, 2).toUpperCase() || 'US'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">
                  {authUser.fullName}
                </p>
                <p className="truncate text-[11px] text-slate-400">
                  @{authUser.username} ·{' '}
                  {roleError ? 'Operator (Sementara)' : getRoleLabel(authUser.role)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-red-400"
                title="Keluar"
                aria-label="Keluar"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Workspace Header (Matching Reference "[<] Beranda") */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-white/[0.08] bg-[#080C17]/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#0D1322] text-slate-300 hover:text-white lg:hidden"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/[0.1] bg-[#0D1322] text-slate-400 transition-colors hover:border-white/20 hover:text-white lg:flex"
              aria-label={sidebarCollapsed ? 'Tampilkan sidebar' : 'Sembunyikan sidebar'}
              title={sidebarCollapsed ? 'Tampilkan sidebar' : 'Sembunyikan sidebar'}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>

            <h1 className="truncate font-display text-sm font-semibold text-white sm:text-base">
              {activeBreadcrumbLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isAccountActive ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Akun Nonaktif · Hanya Lihat</span>
              </span>
            ) : roleError ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300">
                <AlertCircle className="h-3.5 w-3.5" />
                <span>Operator (Sementara)</span>
              </span>
            ) : isOperator ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300">
                <UserCheck className="h-3.5 w-3.5" />
                <span>Mode Operator</span>
              </span>
            ) : isReadOnly ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300">
                <Eye className="h-3.5 w-3.5" />
                <span>Akses Ketua · Hanya Lihat</span>
              </span>
            ) : null}

            {canWriteData && activeTab === 'database' && (
              <button
                type="button"
                onClick={() => setMemberInputOpen(true)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Tambah Anggota</span>
              </button>
            )}

            {canWriteData && activeTab === 'organization' && (
              <button
                type="button"
                onClick={() => setOrgCreateTrigger((n) => n + 1)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Organisasi</span>
              </button>
            )}

            {canWriteData && activeTab === 'pengurus' && (
              <button
                type="button"
                disabled={organizations.length === 0}
                onClick={() => setPengurusCreateTrigger((n) => n + 1)}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Tambah Pengurus</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content Viewport */}
        <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-6 p-4 sm:p-6 lg:p-8">
          {/* Toast Notification */}
          {toast && (
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium ${
                toast.type === 'success'
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/30 bg-red-500/12 text-red-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-current opacity-60 hover:opacity-100"
                aria-label="Tutup pemberitahuan"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Firestore Role Load Error Banner (never auto signOut) */}
          {roleError && (
            <div
              role="alert"
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5 leading-relaxed">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="min-w-0">
                  <span className="font-semibold text-amber-300">Peringatan Profil Peran:</span>{' '}
                  {roleError}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isRetryingRole}
                  onClick={() => void handleRetryLoadRole()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/30 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <RotateCcw className={`h-3 w-3 ${isRetryingRole ? 'animate-spin' : ''}`} />
                  <span>{isRetryingRole ? 'Memuat...' : 'Muat Ulang Peran'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRoleError(null)}
                  className="text-amber-300/70 hover:text-amber-200"
                  aria-label="Tutup peringatan peran"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Inactive Account Banner */}
          {!isAccountActive && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div className="leading-relaxed">
                <span className="font-semibold text-red-300">Akun Nonaktif:</span> Status akun Anda pada Firestore (<code>users/{authUser.id}</code>) bernilai <code>active: false</code>. Hak tambah, ubah, hapus, dan pengaturan dinonaktifkan. Hubungi Superadmin untuk mengaktifkan kembali akun Anda.
              </div>
            </div>
          )}

          {/* Active Workspace View */}
          {activeTab === 'home' && (
            <BerandaView
              readOnly={isReadOnly}
              records={records}
              organizations={organizations}
              pengurus={pengurus}
              documents={documents}
              onNavigateTab={navigateWorkspace}
              onTriggerUpload={() => {
                if (canWriteData) setMemberInputOpen(true);
              }}
            />
          )}

          {activeTab === 'database' && (
            <DatabaseView
              readOnly={isReadOnly}
              canDelete={canDeleteAndConfigure}
              records={records}
              documents={documents}
              options={options}
              isProcessingAny={isProcessingAny}
              onUpdateOptions={(patch) => {
                if (canWriteData) setOptions((prev) => ({ ...prev, ...patch }));
              }}
              onUpdateRecord={handleUpdateRecord}
              onAddManualRecord={handleAddManualRecord}
              onDeleteRecords={handleDeleteRecords}
              onOpenSpreadsheetPreview={(recs, fmt) =>
                setPreviewPayload({
                  kind: 'spreadsheet',
                  records: recs,
                  initialFormat: fmt || 'xlsx',
                })
              }
              onOpenBulkPdfExport={handleOpenBulkPdfExport}
              onOpenSpaPreview={(rec) => setPreviewingSpaRecordId(rec.id)}
              onOpenPersonDetail={(rec) => {
                setViewingPersonMode('view');
                setViewingPersonId(rec.id);
              }}
              onEditPersonDetail={(rec) => {
                if (!canWriteData) return;
                setViewingPersonMode('edit');
                setViewingPersonId(rec.id);
              }}
              onToggleVerify={handleToggleVerifyRecord}
              onTriggerUpload={() => {
                if (canWriteData) setMemberInputOpen(true);
              }}
              onLoadSamplePdf={handleLoadSamplePdf}
            />
          )}

          {(activeTab === 'organization' || activeTab === 'pengurus') && (
            <OrganisasiView
              readOnly={isReadOnly}
              canDelete={canDeleteAndConfigure}
              section={activeTab === 'pengurus' ? 'pengurus' : 'organizations'}
              initialOrgFilter={pengurusOrgFilter}
              organizations={organizations}
              pengurus={pengurus}
              records={records}
              onSaveOrganization={handleSaveOrganization}
              onDeleteOrganization={handleDeleteOrganization}
              onBatchAddOrganizations={handleBatchAddOrganizations}
              onSavePengurus={handleSavePengurus}
              onDeletePengurus={handleDeletePengurus}
              createOrgTrigger={orgCreateTrigger}
              createPengurusTrigger={pengurusCreateTrigger}
              onNavigateToPengurus={(orgId) => {
                setPengurusOrgFilter(orgId);
                setActiveTab('pengurus');
              }}
            />
          )}

          {canDeleteAndConfigure && activeTab === 'settings' && (
            <PengaturanView
              activeSubTab={settingsSubTab}
              onChangeSubTab={setSettingsSubTab}
              exportImportSection={exportImportSection}
              onChangeExportImportSection={setExportImportSection}
              currentUser={authUser}
              authToken={authToken}
              onProfileUpdated={(nextToken, nextUser) => {
                authTokenRef.current = nextToken;
                setAuthToken(nextToken);
                setAuthUser(nextUser);
              }}
              onNotify={showToast}
              options={options}
              onUpdateOptions={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
              concurrency={concurrency}
              onChangeConcurrency={setConcurrency}
              publicSettings={publicSettings}
              onSavePublicSettings={handleSavePublicSettings}
              publicSubmissionCount={publicSubmissionCount}
              isSyncingPublic={isSyncingPublic}
              onSyncPublicSubmissions={() => void syncPublicSubmissions(true)}
              onOpenPublicPreview={() => setPreviewPublicPortal(true)}
              documents={documents}
              records={records}
              organizations={organizations}
              pengurus={pengurus}
              focusedDocId={focusedDocId}
              focusedPage={focusedPage}
              isDownloadingFailed={isDownloadingFailed}
              onSelectDoc={(docId, page) => {
                setFocusedDocId(docId);
                if (page) setFocusedPage(page);
              }}
              onUploadFiles={handleUploadFiles}
              onReExtractDocument={handleReExtractDocument}
              onRemoveDocument={handleRemoveDocument}
              onDownloadFailedFiles={handleDownloadFailedFiles}
              onDownloadSingleDocument={handleDownloadSingleDocument}
              onOpenSpreadsheetPreview={(recs, fmt) =>
                setPreviewPayload({
                  kind: 'spreadsheet',
                  records: recs,
                  initialFormat: fmt || 'xlsx',
                })
              }
              onOpenBulkPdfExport={handleOpenBulkPdfExport}
              onLoadSamplePdf={handleLoadSamplePdf}
              onRestoreWorkspace={handleRestoreWorkspace}
              onResetAllData={handleResetAllData}
            />
          )}
        </main>
      </div>

      {/* Global Quick Search Modal (Cmd/Ctrl + K) */}
      {quickSearchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-20 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setQuickSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-white/[0.12] bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={quickSearchQuery}
                onChange={(e) => setQuickSearchQuery(e.target.value)}
                placeholder="Cari anggota, NIK, kecamatan, organisasi, atau pengurus..."
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setQuickSearchOpen(false)}
                className="rounded px-1.5 py-0.5 font-mono text-[10px] text-slate-400 hover:bg-white/[0.06]"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-3">
              {/* Quick Menu Jump */}
              <div>
                <p className="px-2.5 py-1 text-[11px] font-medium text-slate-500">Menu</p>
                <div className="space-y-0.5">
                  {navItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setQuickSearchOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-slate-300 hover:bg-white/[0.05] hover:text-white"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="text-slate-500">{item.icon}</span>
                        <span>{item.label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Matched Members */}
              {quickSearchResults.matchedMembers.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[11px] font-medium text-slate-500">
                    Anggota
                  </p>
                  <div className="space-y-0.5">
                    {quickSearchResults.matchedMembers.map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => {
                          setViewingPersonId(rec.id);
                          setQuickSearchOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.05]"
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Users className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                          <span className="truncate font-medium">
                            {rec.nama || 'Tanpa Nama'}
                          </span>
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                          {rec.kecamatan || rec.nik || ''}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Matched Organizations */}
              {quickSearchResults.matchedOrgs.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[11px] font-medium text-slate-500">
                    Organisasi
                  </p>
                  <div className="space-y-0.5">
                    {quickSearchResults.matchedOrgs.map((org) => (
                      <button
                        key={org.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('organization');
                          setQuickSearchOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.05]"
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                          <span className="truncate font-medium">{org.nama}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {org.tingkat}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Matched Pengurus */}
              {quickSearchResults.matchedPengurus.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[11px] font-medium text-slate-500">
                    Pengurus
                  </p>
                  <div className="space-y-0.5">
                    {quickSearchResults.matchedPengurus.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('pengurus');
                          setQuickSearchOpen(false);
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-white/[0.05]"
                      >
                        <span className="flex items-center gap-2.5 truncate">
                          <UserCheck className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                          <span className="truncate font-medium">{p.nama}</span>
                        </span>
                        <span className="text-[11px] text-slate-500">{p.jabatan}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Unified Pre-Save Export Preview Modal */}
      <ExportPreviewModal
        payload={previewPayload}
        options={options}
        onUpdateOptions={(patch) => setOptions((prev) => ({ ...prev, ...patch }))}
        onClose={() => setPreviewPayload(null)}
        onExportSuccess={(msg) => {
          showToast('success', msg);
          setTransferPopup({ open: true, mode: 'export', message: msg });
        }}
      />

      {/* Pop-up Status Proses Ekspor / Impor (Summary Metrics + Batch Extraction Queue) */}
      {canWriteData && transferPopup.open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-popup-title"
          onClick={() => setTransferPopup((prev) => ({ ...prev, open: false }))}
        >
          <div
            className="w-full max-w-3xl overflow-hidden rounded-xl border border-white/[0.12] bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
              <div>
                <h3
                  id="transfer-popup-title"
                  className="font-display text-sm font-semibold text-white"
                >
                  {transferPopup.mode === 'export'
                    ? 'Ringkasan Proses Ekspor'
                    : 'Status Proses Impor & Ekstraksi'}
                </h3>
                {transferPopup.message && (
                  <p className="mt-0.5 text-xs text-slate-400">{transferPopup.message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTransferPopup((prev) => ({ ...prev, open: false }))}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                aria-label="Tutup pop-up ekspor/impor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {/* 4-Card Summary Metric Strip */}
              <section
                aria-label="Ringkasan data"
                className="grid grid-cols-2 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0A0F1D] sm:grid-cols-4 sm:divide-x sm:divide-y-0"
              >
                <div className="px-4 py-3.5">
                  <p className="text-xs text-slate-400">Total Data Terekstrak</p>
                  <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                    {records.length}
                  </p>
                </div>
                <div className="px-4 py-3.5">
                  <p className="text-xs text-slate-400">Dokumen Dimuat</p>
                  <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                    {documents.length}
                  </p>
                </div>
                <div className="px-4 py-3.5">
                  <p className="text-xs text-slate-400">Total Halaman PDF</p>
                  <p className="mt-1 font-display text-2xl font-bold text-white tabular-nums">
                    {totalPdfPages}
                  </p>
                </div>
                <div className="px-4 py-3.5">
                  <p className="text-xs text-slate-400">Penamaan File Otomatis</p>
                  <p className="mt-1 truncate pt-1.5 font-mono text-sm font-medium text-red-400">
                    {records[0]
                      ? `${getAutoRecordFileName(records[0], options)}.xlsx`
                      : 'Menunggu data'}
                  </p>
                </div>
              </section>

              {/* Batch Extraction Queue Progress Strip */}
              {(transferPopup.mode === 'import' ||
                queueStats.queued > 0 ||
                queueStats.processing > 0 ||
                queueStats.error > 0) && (
                <section
                  aria-label="Status antrean ekstraksi massal"
                  className="rounded-xl border border-white/[0.08] bg-[#0A0F1D] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-white">
                          Antrean Ekstraksi Massal (Tanpa Batas)
                        </span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="font-mono text-slate-300 tabular-nums">
                          Selesai {queueStats.ready} / {queueStats.total}
                        </span>
                        {queueStats.processing > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-600">
                              ·
                            </span>
                            <span className="font-mono text-amber-400 tabular-nums">
                              Memproses {queueStats.processing}
                            </span>
                          </>
                        )}
                        {queueStats.queued > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-600">
                              ·
                            </span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              Menunggu {queueStats.queued}
                            </span>
                          </>
                        )}
                        {queueStats.error > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-600">
                              ·
                            </span>
                            <span className="font-mono text-red-400 tabular-nums">
                              Tidak Terbaca {queueStats.error}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>Kecepatan Paralel:</span>
                        <select
                          value={concurrency}
                          onChange={(e) => setConcurrency(Number(e.target.value) || 10)}
                          className="rounded-md border border-white/[0.1] bg-[#080C17] px-2 py-1 font-mono text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                        >
                          <option value={3}>3 file</option>
                          <option value={5}>5 file</option>
                          <option value={10}>10 file (Cepat)</option>
                          <option value={20}>20 file (Turbo)</option>
                          <option value={30}>30 file (Maksimal)</option>
                        </select>
                      </label>

                      {(queueStats.queued > 0 || queueStats.processing > 0) && (
                        <button
                          type="button"
                          onClick={() => setIsQueuePaused((p) => !p)}
                          className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#131B2E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438]"
                        >
                          {isQueuePaused ? (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              <span>Lanjutkan</span>
                            </>
                          ) : (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              <span>Jeda</span>
                            </>
                          )}
                        </button>
                      )}

                      {queueStats.queued > 0 && (
                        <button
                          type="button"
                          onClick={handleCancelQueued}
                          className="whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#131B2E] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-red-500/40 hover:text-red-400"
                        >
                          Batalkan Sisa
                        </button>
                      )}

                      {queueStats.error > 0 && (
                        <>
                          <button
                            type="button"
                            disabled={isDownloadingFailed}
                            onClick={handleDownloadFailedFiles}
                            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-500/35 bg-red-500/12 px-3 py-1.5 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/22 disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>
                              {isDownloadingFailed
                                ? 'Menyiapkan...'
                                : `Unduh File Gagal (${queueStats.error})`}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={handleRetryAllFailed}
                            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Ulangi ({queueStats.error})</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1B2438]">
                    <div
                      className="h-full rounded-full bg-red-500 transition-all duration-300"
                      style={{
                        width: `${
                          queueStats.total > 0
                            ? Math.round((queueStats.completed / queueStats.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </section>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setTransferPopup((prev) => ({ ...prev, open: false }))}
                  className="rounded-lg border border-white/[0.1] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438] hover:text-white"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Member View Pop-up: Data Anggota, KTP, KTA, Video, File SPA */}
      <PersonDetailModal
        readOnly={isReadOnly}
        canDelete={canDeleteAndConfigure}
        initialMode={viewingPersonMode}
        record={viewingPersonRecord}
        sourceDoc={
          viewingPersonRecord ? docsById[viewingPersonRecord.sourceFileId] : undefined
        }
        options={options}
        authToken={authToken}
        onUpdateRecord={handleUpdateRecord}
        onToggleVerify={handleToggleVerifyRecord}
        onOpenSpaPreview={(rec) => setPreviewingSpaRecordId(rec.id)}
        onExportSingleExcel={(rec) =>
          setPreviewPayload({
            kind: 'spreadsheet',
            records: [rec],
            initialFormat: 'xlsx',
          })
        }
        onNotify={showToast}
        onClose={() => {
          setViewingPersonId(null);
          setViewingPersonMode('view');
        }}
      />

      {/* 2-Way Member Input Modal (Superadmin & Operator) */}
      {canWriteData && (
        <MemberInputModal
          open={memberInputOpen}
          authToken={authToken}
          publicSettings={publicSettings}
          onClose={() => setMemberInputOpen(false)}
          onKtpSpaSuccess={(sub) => handleKtpSpaExtracted(sub)}
          onUploadBulkFiles={handleUploadFiles}
          onOpenPublicPreview={() => setPreviewPublicPortal(true)}
          onOpenSettingsGeneral={
            canDeleteAndConfigure
              ? () => {
                  setActiveTab('settings');
                  setSettingsSubTab('general');
                }
              : undefined
          }
        />
      )}

      {/* File SPA Preview & Download Pop-up (triggered by clicking File SPA icon) */}
      <SpaFilePreviewModal
        record={previewingSpaRecord}
        sourceDoc={
          previewingSpaRecord ? docsById[previewingSpaRecord.sourceFileId] : undefined
        }
        options={options}
        onClose={() => setPreviewingSpaRecordId(null)}
        onDownloadSuccess={(msg) => showToast('success', msg)}
      />
    </div>
  );
}
