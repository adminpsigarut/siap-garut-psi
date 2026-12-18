import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  X,
} from 'lucide-react';
import { ExportOptions, ExtractedRecord, UploadedDocument } from '../types';
import {
  formatFileSize,
  formatNama,
  formatPagesLabel,
  getAutoRecordFileName,
  sanitizeBaseFileName,
} from '../utils/formatters';
import {
  buildSplitPdfBytes,
  downloadSingleSplitPdf,
  renderPdfPageToDataUrl,
  resolveDocumentBuffer,
} from '../utils/pdfTools';

interface SpaFilePreviewModalProps {
  record: ExtractedRecord | null;
  sourceDoc: UploadedDocument | undefined;
  options: ExportOptions;
  onClose: () => void;
  onDownloadSuccess: (message: string) => void;
}

export const SpaFilePreviewModal: React.FC<SpaFilePreviewModalProps> = ({
  record,
  sourceDoc,
  options,
  onClose,
  onDownloadSuccess,
}) => {
  const [fileNameBase, setFileNameBase] = useState('');
  const [activePageOffset, setActivePageOffset] = useState(0);
  const [previewImgUrl, setPreviewImgUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [estimatedSize, setEstimatedSize] = useState<number | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const pages = useMemo(() => {
    if (!record) return [1];
    const start = Math.max(1, record.pageStart || 1);
    const end = Math.max(start, record.pageEnd || start);
    const arr: number[] = [];
    for (let p = start; p <= end; p++) arr.push(p);
    return arr;
  }, [record]);

  const fileExtension = useMemo(() => {
    if (!sourceDoc) return '.pdf';
    if (sourceDoc.kind === 'pdf') return '.pdf';
    const dot = sourceDoc.name.lastIndexOf('.');
    return dot >= 0 ? sourceDoc.name.slice(dot).toLowerCase() : '.pdf';
  }, [sourceDoc]);

  useEffect(() => {
    if (!record) return;
    setFileNameBase(getAutoRecordFileName(record, options));
    setActivePageOffset(0);
    setDownloadError(null);
    setEstimatedSize(null);
  }, [record, options]);

  useEffect(() => {
    if (!record || !sourceDoc) return;
    let cancelled = false;

    if (sourceDoc.kind === 'pdf') {
      const pageNum = pages[activePageOffset] ?? pages[0] ?? 1;
      setLoadingPreview(true);
      resolveDocumentBuffer(sourceDoc)
        .then((buf) => {
          if (!buf || cancelled) return '';
          return renderPdfPageToDataUrl(sourceDoc.id, buf, pageNum, 1.35);
        })
        .then((url) => {
          if (!cancelled) {
            setPreviewImgUrl(url || '');
            setLoadingPreview(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setPreviewImgUrl('');
            setLoadingPreview(false);
          }
        });
    } else if (sourceDoc.kind === 'image') {
      if (sourceDoc.objectUrl) {
        setPreviewImgUrl(sourceDoc.objectUrl);
        setLoadingPreview(false);
      } else if (sourceDoc.remoteUrl) {
        setPreviewImgUrl(sourceDoc.remoteUrl);
        setLoadingPreview(false);
      } else if (sourceDoc.sourceFile) {
        const url = URL.createObjectURL(sourceDoc.sourceFile);
        setPreviewImgUrl(url);
        setLoadingPreview(false);
        return () => URL.revokeObjectURL(url);
      }
    } else {
      setPreviewImgUrl('');
      setLoadingPreview(false);
    }

    return () => {
      cancelled = true;
    };
  }, [record, sourceDoc, pages, activePageOffset]);

  useEffect(() => {
    if (!record || !sourceDoc) return;
    let cancelled = false;

    if (sourceDoc.kind === 'pdf') {
      resolveDocumentBuffer(sourceDoc)
        .then((buf) => (buf ? buildSplitPdfBytes(buf, pages) : null))
        .then((bytes) => {
          if (!cancelled && bytes) {
            setEstimatedSize(bytes.byteLength);
          }
        })
        .catch(() => {
          if (!cancelled) setEstimatedSize(null);
        });
    } else {
      setEstimatedSize(sourceDoc.size);
    }

    return () => {
      cancelled = true;
    };
  }, [record, sourceDoc, pages]);

  if (!record || !sourceDoc) return null;

  const formattedPersonName = formatNama(record.nama, options.nameCase) || 'Dokumen SPA';

  const handleDownload = async () => {
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const safeBase = sanitizeBaseFileName(
        fileNameBase.replace(/\.[a-z0-9]+$/i, ''),
        options.fileNameStyle,
        ''
      );

      if (sourceDoc.kind === 'pdf') {
        const buf = await resolveDocumentBuffer(sourceDoc);
        if (!buf) {
          throw new Error('File PDF sumber tidak ditemukan di penyimpanan.');
        }
        await downloadSingleSplitPdf(buf, pages, safeBase);
        onDownloadSuccess(`File SPA "${safeBase}.pdf" berhasil diunduh.`);
      } else {
        let blob: Blob | null =
          sourceDoc.sourceFile ||
          (sourceDoc.arrayBuffer
            ? new Blob([sourceDoc.arrayBuffer], { type: sourceDoc.mimeType })
            : null);
        if (!blob && sourceDoc.remoteUrl) {
          const remoteRes = await fetch(sourceDoc.remoteUrl);
          if (remoteRes.ok) {
            blob = await remoteRes.blob();
          }
        }
        if (!blob) {
          throw new Error('File sumber tidak tersedia untuk diunduh.');
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeBase}${fileExtension}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onDownloadSuccess(`File SPA "${safeBase}${fileExtension}" berhasil diunduh.`);
      }
      onClose();
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Gagal mengunduh file SPA.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spa-preview-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div className="min-w-0">
            <h2
              id="spa-preview-title"
              className="truncate font-display text-lg font-semibold text-white"
            >
              Pratinjau File SPA — {formattedPersonName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
              Sumber: {sourceDoc.name}
              {sourceDoc.kind === 'pdf' && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{formatPagesLabel(pages)}</span>
                </>
              )}
              {estimatedSize ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{formatFileSize(estimatedSize)}</span>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
            aria-label="Tutup pratinjau File SPA"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Editable Auto-Named File Strip + Page Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-3">
          <div className="flex flex-1 items-center gap-2.5 min-w-[240px]">
            <FileText className="h-4 w-4 shrink-0 text-red-400" />
            <label className="text-xs font-medium text-slate-400 whitespace-nowrap">
              Nama File Unduhan:
            </label>
            <div className="flex flex-1 max-w-md items-center overflow-hidden rounded-lg border border-white/[0.1] bg-[#080C17] focus-within:border-red-500/60">
              <input
                type="text"
                value={fileNameBase}
                onChange={(e) => setFileNameBase(e.target.value)}
                className="w-full bg-transparent px-3 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
              />
              <span className="border-l border-white/[0.08] bg-[#131B2E] px-2.5 py-1.5 font-mono text-xs text-slate-400">
                {fileExtension}
              </span>
            </div>
          </div>

          {sourceDoc.kind === 'pdf' && pages.length > 1 && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={activePageOffset <= 0}
                onClick={() => setActivePageOffset((p) => Math.max(0, p - 1))}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                aria-label="Halaman sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-mono text-xs text-slate-300 tabular-nums">
                Hal. {activePageOffset + 1} / {pages.length}
              </span>
              <button
                type="button"
                disabled={activePageOffset >= pages.length - 1}
                onClick={() =>
                  setActivePageOffset((p) => Math.min(pages.length - 1, p + 1))
                }
                className="flex h-8 w-8 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                aria-label="Halaman berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        {/* Visual Document Preview Area */}
        <div className="flex min-h-[380px] flex-1 items-center justify-center overflow-auto bg-[#080C17] p-6">
          {sourceDoc.kind === 'pdf' || sourceDoc.kind === 'image' ? (
            loadingPreview ? (
              <div className="flex h-[420px] w-[300px] animate-pulse items-center justify-center rounded-lg border border-white/[0.08] bg-[#0D1322] text-xs text-slate-400">
                Merender pratinjau File SPA...
              </div>
            ) : previewImgUrl ? (
              <img
                src={previewImgUrl}
                alt={`Pratinjau File SPA ${formattedPersonName}`}
                className="max-h-[60vh] w-auto rounded-md border border-white/[0.12] bg-white shadow-lg"
              />
            ) : (
              <p className="text-xs text-slate-400">
                Pratinjau visual tidak tersedia untuk file ini.
              </p>
            )
          ) : (
            <pre className="max-h-[56vh] w-full overflow-auto rounded-lg border border-white/[0.08] bg-[#0D1322] p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-slate-300">
              {sourceDoc.textPreview || 'File dokumen siap diunduh.'}
            </pre>
          )}
        </div>

        {downloadError && (
          <div className="border-t border-red-500/30 bg-red-500/10 px-6 py-2.5 text-xs text-red-400">
            {downloadError}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] bg-[#0A0F1D] px-6 py-4">
          <p className="hidden text-xs text-slate-400 sm:block">
            Nama file otomatis mengikuti nama dalam data SPA dan dapat diedit di atas.
          </p>
          <div className="ml-auto flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-[#1B2438]"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={isDownloading}
              onClick={handleDownload}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {isDownloading
                  ? 'Mengunduh...'
                  : `Unduh File SPA (${fileExtension})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
