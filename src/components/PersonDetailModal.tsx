import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Trash2,
  Upload,
  User,
  Video,
  X,
} from 'lucide-react';
import {
  ExportOptions,
  ExtractedRecord,
  GenderCode,
  MemberAttachmentKind,
  UploadedDocument,
} from '../types';
import {
  formatGenderLabel,
  inferGenderFromNik,
} from '../utils/demographics';
import {
  formatNama,
  formatPhone,
  getAutoRecordFileName,
} from '../utils/formatters';
import { renderPdfPageToDataUrl, resolveDocumentBuffer } from '../utils/pdfTools';
import { uploadEvidenceFile } from '../utils/evidenceStorage';

type DetailPopupTab = 'data' | 'ktp' | 'kta' | 'video' | 'spa';

interface PersonDetailModalProps {
  record: ExtractedRecord | null;
  sourceDoc: UploadedDocument | undefined;
  options: ExportOptions;
  authToken?: string;
  initialMode?: 'view' | 'edit';
  onUpdateRecord: (id: string, patch: Partial<ExtractedRecord>) => void;
  onToggleVerify?: (record: ExtractedRecord) => void;
  onOpenSpaPreview: (record: ExtractedRecord) => void;
  onExportSingleExcel: (record: ExtractedRecord) => void;
  onNotify?: (type: 'success' | 'error', message: string) => void;
  onClose: () => void;
  readOnly?: boolean;
  canDelete?: boolean;
}

const ATTACHMENT_META: Record<
  MemberAttachmentKind,
  {
    label: string;
    accept: string;
    acceptHint: string;
  }
> = {
  ktp: {
    label: 'Foto KTP',
    accept: 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf',
    acceptHint: 'JPG, PNG, WEBP, atau PDF',
  },
  kta: {
    label: 'Foto KTA',
    accept: 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf',
    acceptHint: 'JPG, PNG, WEBP, atau PDF',
  },
  video: {
    label: 'Video',
    accept: 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm,.mkv,.m4v',
    acceptHint: 'MP4, MOV, WEBM, atau MKV',
  },
  spa: {
    label: 'File SPA',
    accept: 'application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp',
    acceptHint: 'PDF, JPG, PNG, atau WEBP',
  },
};

function appendDownloadQuery(url: string): string {
  return url.includes('?') ? `${url}&download=1` : `${url}?download=1`;
}

export const PersonDetailModal: React.FC<PersonDetailModalProps> = ({
  record,
  sourceDoc,
  options,
  authToken = '',
  initialMode = 'view',
  onUpdateRecord,
  onToggleVerify,
  onOpenSpaPreview,
  onExportSingleExcel,
  onNotify,
  onClose,
  readOnly = false,
  canDelete = true,
}) => {
  const [activeTab, setActiveTab] = useState<DetailPopupTab>('data');
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [uploadingKind, setUploadingKind] = useState<MemberAttachmentKind | null>(null);
  const [deletingKind, setDeletingKind] = useState<MemberAttachmentKind | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Embedded SPA preview state when sourced from an extracted PDF/Image document
  const [spaPageOffset, setSpaPageOffset] = useState(0);
  const [spaPreviewImgUrl, setSpaPreviewImgUrl] = useState('');
  const [loadingSpaPreview, setLoadingSpaPreview] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadKindRef = useRef<MemberAttachmentKind>('ktp');

  useEffect(() => {
    setActiveTab('data');
    setIsEditing(!readOnly && initialMode === 'edit');
    setMediaError(null);
    setSpaPageOffset(0);
  }, [record?.id, initialMode, readOnly]);

  const effectiveReadOnly = readOnly || !isEditing;

  const spaPages = useMemo(() => {
    if (!record) return [1];
    const start = Math.max(1, record.pageStart || 1);
    const end = Math.max(start, record.pageEnd || start);
    const list: number[] = [];
    for (let p = start; p <= end; p++) list.push(p);
    return list;
  }, [record]);

  useEffect(() => {
    if (!record || activeTab !== 'spa' || record.spaFileUrl || !sourceDoc) {
      setSpaPreviewImgUrl('');
      setLoadingSpaPreview(false);
      return;
    }

    let cancelled = false;
    if (sourceDoc.kind === 'pdf') {
      setLoadingSpaPreview(true);
      const pageNum = spaPages[spaPageOffset] ?? spaPages[0] ?? 1;
      resolveDocumentBuffer(sourceDoc)
        .then((buf) => {
          if (!buf || cancelled) return '';
          return renderPdfPageToDataUrl(sourceDoc.id, buf, pageNum, 1.35);
        })
        .then((url) => {
          if (!cancelled) {
            setSpaPreviewImgUrl(url || '');
            setLoadingSpaPreview(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSpaPreviewImgUrl('');
            setLoadingSpaPreview(false);
          }
        });
    } else if (sourceDoc.kind === 'image') {
      if (sourceDoc.objectUrl) {
        setSpaPreviewImgUrl(sourceDoc.objectUrl);
      } else if (sourceDoc.remoteUrl) {
        setSpaPreviewImgUrl(sourceDoc.remoteUrl);
      } else if (sourceDoc.sourceFile) {
        const objUrl = URL.createObjectURL(sourceDoc.sourceFile);
        setSpaPreviewImgUrl(objUrl);
        setLoadingSpaPreview(false);
        return () => URL.revokeObjectURL(objUrl);
      }
      setLoadingSpaPreview(false);
    } else {
      setSpaPreviewImgUrl('');
      setLoadingSpaPreview(false);
    }

    return () => {
      cancelled = true;
    };
  }, [record, activeTab, sourceDoc, spaPages, spaPageOffset]);

  if (!record) return null;

  const formattedPhone = formatPhone(record.nomorTelepon, options.phoneFormat);
  const formattedName = formatNama(record.nama, options.nameCase);
  const autoSpaName = getAutoRecordFileName(record, options);
  const detectedNikGender = inferGenderFromNik(record.nik);
  const pageLabel =
    record.pageStart === record.pageEnd
      ? `Halaman ${record.pageStart}`
      : `Halaman ${record.pageStart}-${record.pageEnd}`;

  const hasSourceSpaDoc = Boolean(
    sourceDoc &&
      (sourceDoc.arrayBuffer ||
        sourceDoc.sourceFile ||
        sourceDoc.textPreview ||
        sourceDoc.remoteUrl)
  );
  const hasKtp = Boolean(record.ktpFileUrl);
  const hasKta = Boolean(record.ktaFileUrl);
  const hasVideo = Boolean(record.videoFileUrl);
  const hasSpa = Boolean(record.spaFileUrl || hasSourceSpaDoc);

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard API may be blocked in some iframes
    }
  };

  const handleCopyAll = async () => {
    const summary = [
      `NAMA: ${formattedName || '-'}`,
      `NIK: ${record.nik || '-'}`,
      `NOMOR ANGGOTA: ${record.nomorAnggota || '-'}`,
      `ALAMAT: ${record.alamat || '-'}`,
      `KECAMATAN: ${record.kecamatan || '-'}`,
      `DESA/KELURAHAN: ${record.desaKelurahan || '-'}`,
      `NOMOR TELEPON: ${formattedPhone || '-'}`,
      `EMAIL: ${record.email || '-'}`,
    ].join('\n');
    await handleCopy('all', summary);
  };

  const triggerFileUpload = (kind: MemberAttachmentKind) => {
    if (readOnly) return;
    pendingUploadKindRef.current = kind;
    if (fileInputRef.current) {
      fileInputRef.current.accept = ATTACHMENT_META[kind].accept;
      fileInputRef.current.click();
    }
  };

  const handleFilePicked = async (file: File) => {
    if (readOnly) return;
    const kind = pendingUploadKindRef.current;
    setUploadingKind(kind);
    setMediaError(null);
    try {
      let finalUrl = '';
      let finalName = file.name;
      let finalMime = file.type || 'application/octet-stream';

      // 1. Coba upload langsung ke Supabase Storage via signed URL dari serverless function /api/evidence-url
      try {
        const evidenceResult = await uploadEvidenceFile(file, record.id, kind);
        finalUrl = evidenceResult.readUrl;
      } catch (cloudErr) {
        // Fallback ke server lokal jika berjalan di development environment lokal
        const formData = new FormData();
        formData.append('file', file, file.name);
        const res = await fetch(
          `/api/members/${encodeURIComponent(record.id)}/attachments/${kind}`,
          {
            method: 'POST',
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
            body: formData,
          }
        );
        const payload = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          attachment?: {
            kind: MemberAttachmentKind;
            name: string;
            mimeType: string;
            size: number;
            url: string;
          };
        } | null;

        if (!res.ok || !payload?.attachment) {
          throw cloudErr instanceof Error ? cloudErr : new Error(payload?.error || `Gagal mengunggah ${ATTACHMENT_META[kind].label}.`);
        }

        finalUrl = payload.attachment.url;
        finalName = payload.attachment.name;
        finalMime = payload.attachment.mimeType;
      }

      if (kind === 'ktp') {
        onUpdateRecord(record.id, {
          ktpFileUrl: finalUrl,
          ktpFileName: finalName,
          ktpMimeType: finalMime,
        });
      } else if (kind === 'kta') {
        onUpdateRecord(record.id, {
          ktaFileUrl: finalUrl,
          ktaFileName: finalName,
          ktaMimeType: finalMime,
        });
      } else if (kind === 'spa') {
        onUpdateRecord(record.id, {
          spaFileUrl: finalUrl,
          spaFileName: finalName,
          spaMimeType: finalMime,
        });
      } else {
        onUpdateRecord(record.id, {
          videoFileUrl: finalUrl,
          videoFileName: finalName,
        });
      }

      onNotify?.('success', `${ATTACHMENT_META[kind].label} untuk "${formattedName || 'Anggota'}" berhasil diunggah.`);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Gagal mengunggah berkas.');
    } finally {
      setUploadingKind(null);
    }
  };

  const handleRemoveAttachment = async (kind: MemberAttachmentKind, currentUrl?: string) => {
    if (readOnly || !canDelete) return;
    setDeletingKind(kind);
    setMediaError(null);
    try {
      if (currentUrl?.startsWith('/api/members/')) {
        await fetch(
          `/api/members/${encodeURIComponent(record.id)}/attachments/${kind}`,
          {
            method: 'DELETE',
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          }
        );
      }

      if (kind === 'ktp') {
        onUpdateRecord(record.id, {
          ktpFileUrl: undefined,
          ktpFileName: undefined,
          ktpMimeType: undefined,
        });
      } else if (kind === 'kta') {
        onUpdateRecord(record.id, {
          ktaFileUrl: undefined,
          ktaFileName: undefined,
          ktaMimeType: undefined,
        });
      } else if (kind === 'spa') {
        onUpdateRecord(record.id, {
          spaFileUrl: undefined,
          spaFileName: undefined,
          spaMimeType: undefined,
        });
      } else {
        onUpdateRecord(record.id, {
          videoFileUrl: undefined,
          videoFileName: undefined,
        });
      }

      onNotify?.('success', `${ATTACHMENT_META[kind].label} berhasil dihapus.`);
    } catch {
      setMediaError('Gagal menghapus berkas.');
    } finally {
      setDeletingKind(null);
    }
  };

  const tabs: Array<{
    id: DetailPopupTab;
    label: string;
    icon: React.ReactNode;
    available?: boolean;
  }> = [
    {
      id: 'data',
      label: 'Data Anggota',
      icon: <User className="h-3.5 w-3.5" />,
    },
    {
      id: 'ktp',
      label: 'KTP',
      icon: <CreditCard className="h-3.5 w-3.5" />,
      available: hasKtp,
    },
    {
      id: 'kta',
      label: 'KTA',
      icon: <BadgeCheck className="h-3.5 w-3.5" />,
      available: hasKta,
    },
    {
      id: 'video',
      label: 'Video',
      icon: <Video className="h-3.5 w-3.5" />,
      available: hasVideo,
    },
    {
      id: 'spa',
      label: 'File SPA',
      icon: <FileText className="h-3.5 w-3.5" />,
      available: hasSpa,
    },
  ];

  const renderMediaTab = (kind: MemberAttachmentKind) => {
    const meta = ATTACHMENT_META[kind];
    const url =
      kind === 'ktp'
        ? record.ktpFileUrl
        : kind === 'kta'
          ? record.ktaFileUrl
          : kind === 'spa'
            ? record.spaFileUrl
            : record.videoFileUrl;
    const fileName =
      kind === 'ktp'
        ? record.ktpFileName || `KTP_${formattedName || 'Anggota'}`
        : kind === 'kta'
          ? record.ktaFileName || `KTA_${formattedName || 'Anggota'}`
          : kind === 'spa'
            ? record.spaFileName || sourceDoc?.name || `${autoSpaName}.pdf`
            : record.videoFileName || `Video_${formattedName || 'Anggota'}.mp4`;
    const mimeType =
      kind === 'ktp'
        ? record.ktpMimeType || ''
        : kind === 'kta'
          ? record.ktaMimeType || ''
          : kind === 'spa'
            ? record.spaMimeType || sourceDoc?.mimeType || ''
            : 'video/mp4';

    const isPdf = mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf');
    const isUploading = uploadingKind === kind;
    const isDeleting = deletingKind === kind;

    return (
      <div className="flex flex-col gap-4">
        {/* Top Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-white/[0.08] bg-[#080C17] px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white">{meta.label}</p>
            <p className="truncate text-[11px] text-slate-400">
              {url
                ? fileName
                : kind === 'spa' && hasSourceSpaDoc
                  ? `Dokumen sumber: ${sourceDoc?.name} (${pageLabel})`
                  : `Format didukung: ${meta.acceptHint}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {url && (
              <a
                href={appendDownloadQuery(url)}
                download={fileName}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/40 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Unduh</span>
              </a>
            )}

            {kind === 'spa' && hasSourceSpaDoc && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSpaPreview(record);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/45 hover:text-red-300"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Unduh &amp; Edit Nama SPA</span>
              </button>
            )}

            {!readOnly && (
              <>
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => triggerFileUpload(kind)}
                  className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isUploading ? 'Mengunggah...' : url ? 'Ganti File' : `Unggah ${meta.label}`}
                  </span>
                </button>

                {canDelete && url && (
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleRemoveAttachment(kind, url)}
                    className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#131B2E] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-red-500/40 hover:text-red-300 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {mediaError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/12 px-4 py-2.5 text-xs text-red-300"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{mediaError}</span>
          </div>
        )}

        {/* Preview Area */}
        <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#080C17] p-5">
          {kind === 'video' && url ? (
            <video
              key={url}
              src={url}
              controls
              preload="metadata"
              className="max-h-[52vh] w-full rounded-lg bg-black shadow-lg"
            />
          ) : url && isPdf ? (
            <iframe
              key={url}
              src={url}
              title={`${meta.label} ${formattedName}`}
              className="h-[54vh] w-full rounded-lg border border-white/[0.12] bg-white"
            />
          ) : url ? (
            <img
              key={url}
              src={url}
              alt={`${meta.label} ${formattedName}`}
              className="max-h-[54vh] w-auto rounded-lg border border-white/[0.12] object-contain shadow-lg"
            />
          ) : kind === 'spa' && hasSourceSpaDoc ? (
            <div className="flex w-full flex-col items-center gap-3">
              {sourceDoc?.kind === 'pdf' && spaPages.length > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={spaPageOffset <= 0}
                    onClick={() => setSpaPageOffset((p) => Math.max(0, p - 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                    aria-label="Halaman sebelumnya"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-xs text-slate-300 tabular-nums">
                    Hal. {spaPageOffset + 1} / {spaPages.length}
                  </span>
                  <button
                    type="button"
                    disabled={spaPageOffset >= spaPages.length - 1}
                    onClick={() =>
                      setSpaPageOffset((p) => Math.min(spaPages.length - 1, p + 1))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                    aria-label="Halaman berikutnya"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}

              {loadingSpaPreview ? (
                <div className="flex h-[340px] w-[240px] animate-pulse items-center justify-center rounded-lg border border-white/[0.08] bg-[#0D1322] text-xs text-slate-400">
                  Merender pratinjau File SPA...
                </div>
              ) : spaPreviewImgUrl ? (
                <img
                  src={spaPreviewImgUrl}
                  alt={`File SPA ${formattedName}`}
                  className="max-h-[50vh] w-auto rounded-md border border-white/[0.12] bg-white shadow-lg"
                />
              ) : (
                <pre className="max-h-[45vh] w-full overflow-auto rounded-lg border border-white/[0.08] bg-[#0D1322] p-4 font-mono text-xs whitespace-pre-wrap text-slate-300">
                  {sourceDoc?.textPreview || `Dokumen SPA: ${sourceDoc?.name}`}
                </pre>
              )}
            </div>
          ) : (
            <div className="flex max-w-sm flex-col items-center py-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#131B2E] text-slate-400">
                {kind === 'ktp' ? (
                  <CreditCard className="h-5 w-5" />
                ) : kind === 'kta' ? (
                  <BadgeCheck className="h-5 w-5" />
                ) : kind === 'video' ? (
                  <Video className="h-5 w-5" />
                ) : (
                  <FileText className="h-5 w-5" />
                )}
              </div>
              <h3 className="mt-4 font-display text-sm font-semibold text-white">
                {meta.label} Belum Tersedia
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {readOnly
                  ? `${meta.label} untuk anggota ini belum diunggah oleh Admin.`
                  : `Unggah ${meta.label} (${meta.acceptHint}) agar langsung tersimpan pada data anggota ini.`}
              </p>
              {!readOnly && (
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => triggerFileUpload(kind)}
                  className="mt-5 flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                >
                  {isUploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{isUploading ? 'Mengunggah...' : `Pilih & Unggah ${meta.label}`}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="person-detail-title"
      onClick={onClose}
    >
      <input
        ref={fileInputRef}
        type="file"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) {
            void handleFilePicked(picked);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="person-detail-title"
                className="truncate font-display text-lg font-semibold text-white"
              >
                {formattedName || 'Detail Data Anggota'}
              </h2>
              {record.verified && (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>Terverifikasi</span>
                </span>
              )}
              {!readOnly && isEditing && (
                <span className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/12 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                  <Pencil className="h-3 w-3" />
                  <span>Mode Edit</span>
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
              {record.nomorAnggota ? `ID: ${record.nomorAnggota}` : record.sourceFileName}
              {record.nik ? ` · NIK: ${record.nik}` : ''}
              {record.kecamatan ? ` · Kec. ${record.kecamatan}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!readOnly && onToggleVerify && (
              <button
                type="button"
                onClick={() => onToggleVerify(record)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  record.verified
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-white/[0.1] bg-[#131B2E] text-slate-200 hover:border-emerald-500/45 hover:text-emerald-300'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{record.verified ? 'Terverifikasi' : 'Verifikasi'}</span>
              </button>
            )}
            {!readOnly && activeTab === 'data' && (
              <button
                type="button"
                onClick={() => {
                  if (isEditing) {
                    setIsEditing(false);
                    onNotify?.('success', `Perubahan data "${formattedName || 'Anggota'}" tersimpan.`);
                  } else {
                    setIsEditing(true);
                  }
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isEditing
                    ? 'border-blue-500/40 bg-blue-600 text-white hover:bg-blue-700'
                    : 'border-white/[0.1] bg-[#131B2E] text-slate-200 hover:border-blue-500/45 hover:text-blue-300'
                }`}
              >
                {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                <span>{isEditing ? 'Simpan' : 'Edit'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              aria-label="Tutup pop-up detail"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 5-Tab Bar: Data Anggota, KTP, KTA, Video, File SPA */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-2.5">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setMediaError(null);
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-red-500/50 bg-red-600/15 text-red-300'
                    : 'border-white/[0.08] bg-[#0D1322] text-slate-400 hover:border-white/20 hover:text-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {typeof tab.available === 'boolean' && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      tab.available ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                    title={tab.available ? 'Tersedia' : 'Belum diunggah'}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {activeTab === 'data' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* NAMA */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">NAMA</label>
                  <button
                    type="button"
                    onClick={() => handleCopy('nama', formattedName)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'nama' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === 'nama' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  autoFocus={!effectiveReadOnly}
                  readOnly={effectiveReadOnly}
                  value={record.nama}
                  onChange={(e) =>
                    !effectiveReadOnly && onUpdateRecord(record.id, { nama: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-sm font-medium text-white focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* NIK */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">NIK</label>
                  <button
                    type="button"
                    onClick={() => handleCopy('nik', record.nik)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'nik' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === 'nik' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.nik}
                  onChange={(e) =>
                    !effectiveReadOnly && onUpdateRecord(record.id, { nik: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* NOMOR ANGGOTA */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">NOMOR ANGGOTA</label>
                  <button
                    type="button"
                    onClick={() => handleCopy('nomorAnggota', record.nomorAnggota)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'nomorAnggota' ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'nomorAnggota' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.nomorAnggota}
                  onChange={(e) =>
                    !effectiveReadOnly &&
                    onUpdateRecord(record.id, { nomorAnggota: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* JENIS KELAMIN */}
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-400">
                  JENIS KELAMIN
                </label>
                <select
                  disabled={effectiveReadOnly}
                  value={record.jenisKelamin || ''}
                  onChange={(e) =>
                    !effectiveReadOnly &&
                    onUpdateRecord(record.id, {
                      jenisKelamin: e.target.value as GenderCode,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 focus:border-red-500/60 focus:outline-none disabled:cursor-default disabled:opacity-90"
                >
                  <option value="">
                    Otomatis dari NIK
                    {detectedNikGender !== 'unknown'
                      ? ` (${formatGenderLabel(detectedNikGender)})`
                      : ' (Belum terdeteksi)'}
                  </option>
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>

              {/* ALAMAT (RT/RW) */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">
                    ALAMAT (Sampai RT/RW)
                  </label>
                  <button
                    type="button"
                    onClick={() => handleCopy('alamat', record.alamat)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'alamat' ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'alamat' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <textarea
                  rows={2}
                  readOnly={effectiveReadOnly}
                  value={record.alamat}
                  onChange={(e) =>
                    !effectiveReadOnly && onUpdateRecord(record.id, { alamat: e.target.value })
                  }
                  placeholder="Alamat sampai RT/RW"
                  className="mt-1 w-full resize-none rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs leading-relaxed text-slate-100 focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* KECAMATAN */}
              <div>
                <label className="block text-xs font-medium text-slate-400">KECAMATAN</label>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.kecamatan}
                  onChange={(e) =>
                    !effectiveReadOnly && onUpdateRecord(record.id, { kecamatan: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* DESA / KELURAHAN */}
              <div>
                <label className="block text-xs font-medium text-slate-400">DESA/KELURAHAN</label>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.desaKelurahan}
                  onChange={(e) =>
                    !effectiveReadOnly &&
                    onUpdateRecord(record.id, { desaKelurahan: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* NOMOR TELEPON */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">NOMOR TELEPON</label>
                  <button
                    type="button"
                    onClick={() => handleCopy('telp', formattedPhone)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'telp' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === 'telp' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.nomorTelepon}
                  onChange={(e) =>
                    !effectiveReadOnly &&
                    onUpdateRecord(record.id, { nomorTelepon: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>

              {/* EMAIL */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-400">EMAIL</label>
                  <button
                    type="button"
                    onClick={() => handleCopy('email', record.email)}
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-400"
                  >
                    {copiedKey === 'email' ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'email' ? 'Tersalin' : 'Salin'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  readOnly={effectiveReadOnly}
                  value={record.email}
                  onChange={(e) =>
                    !effectiveReadOnly && onUpdateRecord(record.id, { email: e.target.value })
                  }
                  placeholder="-"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 focus:border-red-500/60 focus:outline-none read-only:cursor-default read-only:opacity-90"
                />
              </div>
            </div>
          ) : (
            renderMediaTab(activeTab)
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0A0F1D] px-6 py-4">
          <button
            type="button"
            onClick={handleCopyAll}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438]"
          >
            {copiedKey === 'all' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedKey === 'all' ? 'Semua Data Tersalin' : 'Salin Semua Data'}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onExportSingleExcel(record);
                }}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#131B2E] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/50 hover:text-red-400"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Ekspor Excel</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
