import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  FolderUp,
  Image as ImageIcon,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { ExtractedRecord, UploadedDocument } from '../types';
import { formatFileSize } from '../utils/formatters';
import { renderPdfPageToDataUrl, resolveDocumentBuffer } from '../utils/pdfTools';

interface DocumentsViewProps {
  documents: UploadedDocument[];
  records: ExtractedRecord[];
  focusedDocId: string | null;
  focusedPage: number;
  isDownloadingFailed: boolean;
  onSelectDoc: (docId: string, page?: number) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onReExtractDocument: (docId: string) => void;
  onRemoveDocument: (docId: string) => void;
  onDownloadFailedFiles: () => void;
  onDownloadSingleDocument: (docId: string) => void;
  onLoadSamplePdf: () => void;
  canDelete?: boolean;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  records,
  focusedDocId,
  focusedPage,
  isDownloadingFailed,
  onSelectDoc,
  onUploadFiles,
  onReExtractDocument,
  onRemoveDocument,
  onDownloadFailedFiles,
  onDownloadSingleDocument,
  onLoadSamplePdf,
  canDelete = true,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'error'>('all');
  const [viewerPage, setViewerPage] = useState(1);
  const [renderedPageUrl, setRenderedPageUrl] = useState('');
  const [renderingPage, setRenderingPage] = useState(false);

  const failedCount = useMemo(
    () => documents.filter((d) => d.status === 'error').length,
    [documents]
  );

  const visibleDocuments = useMemo(() => {
    if (statusFilter === 'ready') return documents.filter((d) => d.status === 'ready');
    if (statusFilter === 'error') return documents.filter((d) => d.status === 'error');
    return documents;
  }, [documents, statusFilter]);

  const activeDoc = useMemo(() => {
    if (focusedDocId) {
      const found = documents.find((d) => d.id === focusedDocId);
      if (found) return found;
    }
    return documents[0] || null;
  }, [documents, focusedDocId]);

  useEffect(() => {
    if (!activeDoc) return;
    setViewerPage(Math.max(1, Math.min(activeDoc.pageCount, focusedPage || 1)));
  }, [activeDoc?.id, focusedPage]);

  useEffect(() => {
    if (!activeDoc || activeDoc.kind !== 'pdf' || (!activeDoc.arrayBuffer && !activeDoc.sourceFile)) {
      setRenderedPageUrl('');
      return;
    }
    let cancelled = false;
    setRenderingPage(true);
    resolveDocumentBuffer(activeDoc)
      .then((buf) => {
        if (!buf || cancelled) return '';
        return renderPdfPageToDataUrl(activeDoc.id, buf, viewerPage, 1.35);
      })
      .then((url) => {
        if (!cancelled) {
          setRenderedPageUrl(url || '');
          setRenderingPage(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRenderedPageUrl('');
          setRenderingPage(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeDoc, viewerPage]);

  const activeDocRecords = useMemo(() => {
    if (!activeDoc) return [];
    return records.filter((r) => r.sourceFileId === activeDoc.id);
  }, [records, activeDoc]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  const formatKindLabel = (kind: UploadedDocument['kind']) => {
    if (kind === 'pdf') return 'PDF';
    if (kind === 'image') return 'Gambar';
    if (kind === 'docx') return 'Word (.docx)';
    if (kind === 'spreadsheet') return 'Excel / CSV';
    return 'Teks';
  };

  const renderDocIcon = (kind: UploadedDocument['kind']) => {
    if (kind === 'image') return <ImageIcon className="h-4 w-4 text-slate-400" />;
    if (kind === 'spreadsheet') return <FileSpreadsheet className="h-4 w-4 text-slate-400" />;
    return <FileText className="h-4 w-4 text-slate-400" />;
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Multi-Format Drag & Drop Upload Zone (Unlimited files & unlimited size) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-between gap-4 rounded-xl border border-dashed px-6 py-6 transition-colors sm:flex-row ${
          isDragging
            ? 'border-red-500 bg-red-500/10'
            : 'border-white/[0.15] bg-[#0D1322] hover:border-red-500/40'
        }`}
      >
        <div className="flex items-start gap-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/12 text-red-400">
            <Upload className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-white">
              Unggah atau seret dokumen tanpa batas jumlah &amp; ukuran file
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Pilih ratusan hingga ribuan file sekaligus atau unggah satu folder penuh. Mendukung PDF, JPG, PNG, WEBP, DOCX, XLSX, XLS, CSV, dan TXT (antrean ekstraksi paralel otomatis).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onLoadSamplePdf}
            className="whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#131B2E] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-[#1B2438] hover:text-white"
          >
            Muat Lampiran
          </button>
          <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#131B2E] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/50 hover:text-red-400">
            <FolderUp className="h-3.5 w-3.5" />
            <span>Pilih Folder</span>
            <input
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
          </label>
          <label className="cursor-pointer whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700">
            Pilih Banyak File
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.xls,.csv,.txt,.md,.json"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadFiles(e.target.files);
                  e.target.value = '';
                }
              }}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Document List + Live Preview Split */}
      {documents.length > 0 && (
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          {/* Document List */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-4">
            <div className="border-b border-white/[0.08] bg-[#0A0F1D] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-300">
                  Daftar Dokumen
                </span>
                {failedCount > 0 && (
                  <button
                    type="button"
                    disabled={isDownloadingFailed}
                    onClick={onDownloadFailedFiles}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-md border border-red-500/35 bg-red-500/12 px-2.5 py-1 text-[11px] font-medium text-red-300 transition-colors hover:bg-red-500/22 disabled:opacity-50"
                    title="Unduh semua file yang gagal (tidak terbaca)"
                  >
                    <Download className="h-3 w-3" />
                    <span>
                      {isDownloadingFailed ? 'Menyiapkan...' : `Unduh Gagal (${failedCount})`}
                    </span>
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex items-center gap-1 rounded-lg border border-white/[0.06] bg-[#080C17] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    statusFilter === 'all'
                      ? 'bg-[#192238] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('ready')}
                  className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    statusFilter === 'ready'
                      ? 'bg-[#192238] text-emerald-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Selesai
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('error')}
                  className={`flex-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    statusFilter === 'error'
                      ? 'bg-red-500/20 text-red-300'
                      : failedCount > 0
                        ? 'text-red-400/80 hover:text-red-300'
                        : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  Gagal
                </button>
              </div>
            </div>

            <div className="max-h-[600px] divide-y divide-white/[0.06] overflow-y-auto">
              {visibleDocuments.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-slate-400">
                  {statusFilter === 'error'
                    ? 'Tidak ada file yang gagal (seluruh dokumen terbaca dengan baik).'
                    : 'Tidak ada dokumen pada kategori ini.'}
                </div>
              ) : (
                visibleDocuments.map((doc) => {
                  const isSelected = activeDoc?.id === doc.id;
                  const count = records.filter((r) => r.sourceFileId === doc.id).length;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => onSelectDoc(doc.id, 1)}
                      className={`cursor-pointer p-4 transition-colors ${
                        isSelected ? 'bg-red-500/10' : 'hover:bg-white/[0.025]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="mt-0.5 shrink-0">{renderDocIcon(doc.kind)}</div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-100">
                              {doc.name}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                              {formatKindLabel(doc.kind)}
                              <span aria-hidden="true"> · </span>
                              {formatFileSize(doc.size)}
                              {doc.kind === 'pdf' && (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  {doc.pageCount} hal.
                                </>
                              )}
                            </p>
                            <p className="mt-1 text-[11px]">
                              {doc.status === 'queued' && (
                                <span className="font-medium text-slate-400">
                                  Menunggu antrean...
                                </span>
                              )}
                              {doc.status === 'processing' && (
                                <span className="font-medium text-amber-400">
                                  Sedang mengekstrak data...
                                </span>
                              )}
                              {doc.status === 'ready' && (
                                <span className="font-medium text-emerald-400 tabular-nums">
                                  Selesai · {count} baris terekstrak
                                </span>
                              )}
                              {doc.status === 'error' && (
                                <span className="font-medium text-red-400">
                                  Tidak Terbaca · {doc.errorMessage || 'File tidak dapat dibaca'}
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDownloadSingleDocument(doc.id);
                            }}
                            title={
                              doc.status === 'error'
                                ? 'Unduh file yang gagal terekstrak ini'
                                : 'Unduh file asli'
                            }
                            aria-label={`Unduh ${doc.name}`}
                            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                              doc.status === 'error'
                                ? 'border border-red-500/30 bg-red-500/12 text-red-400 hover:bg-red-500/25'
                                : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'
                            }`}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onReExtractDocument(doc.id);
                            }}
                            title="Ekstrak ulang dokumen ini"
                            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-red-400"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                doc.status === 'processing' ? 'animate-spin' : ''
                              }`}
                            />
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveDocument(doc.id);
                              }}
                              title="Hapus dokumen"
                              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Document Viewer & Extracted Summary */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-8">
            {activeDoc ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-3">
                  <div className="min-w-0">
                    <h4 className="truncate text-sm font-semibold text-white">
                      {activeDoc.name}
                    </h4>
                    {activeDoc.documentSummary && (
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {activeDoc.documentSummary}
                      </p>
                    )}
                  </div>

                  {activeDoc.kind === 'pdf' && activeDoc.pageCount > 1 && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={viewerPage <= 1}
                        onClick={() => setViewerPage((p) => Math.max(1, p - 1))}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                        aria-label="Halaman sebelumnya"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="font-mono text-xs text-slate-300 tabular-nums">
                        {viewerPage} / {activeDoc.pageCount}
                      </span>
                      <button
                        type="button"
                        disabled={viewerPage >= activeDoc.pageCount}
                        onClick={() =>
                          setViewerPage((p) => Math.min(activeDoc.pageCount, p + 1))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                        aria-label="Halaman berikutnya"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid min-h-[420px] flex-1 grid-cols-1 md:grid-cols-12">
                  {/* Visual Document Pane */}
                  <div className="flex items-center justify-center overflow-auto bg-[#080C17] p-5 md:col-span-7">
                    {activeDoc.kind === 'pdf' ? (
                      renderingPage ? (
                        <div className="flex h-96 w-72 animate-pulse items-center justify-center rounded-lg border border-white/[0.08] bg-[#0D1322] text-xs text-slate-400">
                          Memuat tampilan halaman PDF...
                        </div>
                      ) : renderedPageUrl ? (
                        <img
                          src={renderedPageUrl}
                          alt={`${activeDoc.name} halaman ${viewerPage}`}
                          className="max-h-[540px] w-auto rounded-md border border-white/[0.12] bg-white shadow-lg"
                        />
                      ) : (
                        <p className="text-xs text-slate-400">
                          Tampilan PDF tidak tersedia.
                        </p>
                      )
                    ) : activeDoc.kind === 'image' && activeDoc.objectUrl ? (
                      <img
                        src={activeDoc.objectUrl}
                        alt={activeDoc.name}
                        className="max-h-[540px] w-auto rounded-md border border-white/[0.12] bg-white object-contain shadow-lg"
                      />
                    ) : (
                      <pre className="max-h-[520px] w-full overflow-auto rounded-lg border border-white/[0.08] bg-[#0D1322] p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-300">
                        {activeDoc.textPreview || 'Pratinjau teks dokumen siap diekstrak.'}
                      </pre>
                    )}
                  </div>

                  {/* Extracted Fields Sidebar */}
                  <div className="flex flex-col border-t border-white/[0.08] bg-[#0D1322] p-5 md:col-span-5 md:border-t-0 md:border-l">
                    <h5 className="text-xs font-semibold text-slate-200">
                      Hasil Ekstraksi
                    </h5>
                    <div className="mt-3 flex-1 space-y-4 overflow-y-auto">
                      {activeDoc.status === 'processing' ? (
                        <div className="space-y-3">
                          <div className="h-4 w-3/4 animate-pulse rounded bg-[#131B2E]" />
                          <div className="h-12 w-full animate-pulse rounded bg-[#131B2E]" />
                          <div className="h-4 w-1/2 animate-pulse rounded bg-[#131B2E]" />
                        </div>
                      ) : activeDocRecords.length === 0 ? (
                        <p className="text-xs text-slate-400">
                          {activeDoc.status === 'error'
                            ? activeDoc.errorMessage
                            : 'Belum ada data kontak yang terdeteksi pada dokumen ini.'}
                        </p>
                      ) : (
                        activeDocRecords.map((rec, idx) => (
                          <div
                            key={rec.id}
                            className="border-b border-white/[0.06] pb-4 last:border-b-0"
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-white">
                                {idx + 1}. {rec.nama || '(Tanpa Nama)'}
                              </span>
                              {activeDoc.kind === 'pdf' && (
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  Hal. {rec.pageStart}
                                  {rec.pageEnd > rec.pageStart ? `-${rec.pageEnd}` : ''}
                                </span>
                              )}
                            </div>
                            <dl className="mt-2 space-y-1.5 text-xs">
                              <div>
                                <dt className="text-[11px] text-slate-500">ID Anggota</dt>
                                <dd className="font-mono text-slate-200 tabular-nums">
                                  {rec.nomorAnggota || '-'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[11px] text-slate-500">NIK</dt>
                                <dd className="font-mono text-slate-200 tabular-nums">
                                  {rec.nik || '-'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[11px] text-slate-500">Alamat</dt>
                                <dd className="text-slate-300">{rec.alamat || '-'}</dd>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <dt className="text-[11px] text-slate-500">Kecamatan</dt>
                                  <dd className="text-slate-300">{rec.kecamatan || '-'}</dd>
                                </div>
                                <div>
                                  <dt className="text-[11px] text-slate-500">Desa/Kelurahan</dt>
                                  <dd className="text-slate-300">{rec.desaKelurahan || '-'}</dd>
                                </div>
                              </div>
                              <div>
                                <dt className="text-[11px] text-slate-500">Telepon</dt>
                                <dd className="font-mono text-slate-200 tabular-nums">
                                  {rec.nomorTelepon || '-'}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-[11px] text-slate-500">Email</dt>
                                <dd className="text-slate-300">{rec.email || '-'}</dd>
                              </div>
                            </dl>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-10 text-xs text-slate-400">
                Pilih dokumen di daftar sebelah kiri untuk melihat pratinjau.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
