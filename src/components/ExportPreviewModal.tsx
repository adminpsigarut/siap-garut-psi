import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  X,
} from 'lucide-react';
import {
  ExtractedRecord,
  ExportOptions,
  SplitSegment,
  UploadedDocument,
} from '../types';
import {
  buildDefaultSpreadsheetFileName,
  formatFileSize,
  formatPagesLabel,
  sanitizeBaseFileName,
} from '../utils/formatters';
import {
  buildSpreadsheetData,
  exportRecordsToCsv,
  exportRecordsToExcel,
  exportRecordsToJson,
} from '../utils/excelExport';
import {
  buildSplitPdfBytes,
  downloadBatchSplitPdfsAsZip,
  downloadSingleSplitPdf,
  renderPdfPageToDataUrl,
  resolveDocumentBuffer,
} from '../utils/pdfTools';

export type PreviewModalPayload =
  | {
      kind: 'spreadsheet';
      records: ExtractedRecord[];
      initialFormat?: 'xlsx' | 'csv' | 'json';
    }
  | {
      kind: 'pdf';
      segments: SplitSegment[];
      documentsById: Record<string, UploadedDocument>;
    };

interface ExportPreviewModalProps {
  payload: PreviewModalPayload | null;
  options: ExportOptions;
  onUpdateOptions: (patch: Partial<ExportOptions>) => void;
  onClose: () => void;
  onExportSuccess: (message: string) => void;
}

function columnLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export const ExportPreviewModal: React.FC<ExportPreviewModalProps> = ({
  payload,
  options,
  onUpdateOptions,
  onClose,
  onExportSuccess,
}) => {
  const [sheetFormat, setSheetFormat] = useState<'xlsx' | 'csv' | 'json'>('xlsx');
  const [sheetFileName, setSheetFileName] = useState('');

  const [editableSegments, setEditableSegments] = useState<SplitSegment[]>([]);
  const [activeSegIndex, setActiveSegIndex] = useState(0);
  const [activePageOffset, setActivePageOffset] = useState(0);
  const [previewImgUrl, setPreviewImgUrl] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [segmentByteSizes, setSegmentByteSizes] = useState<Record<string, number>>({});
  const [zipFileName, setZipFileName] = useState('Dokumen_PDF_Terpisah');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!payload) return;
    setSaveError(null);
    setIsSaving(false);

    if (payload.kind === 'spreadsheet') {
      setSheetFormat(payload.initialFormat || 'xlsx');
      setSheetFileName(buildDefaultSpreadsheetFileName(payload.records, options));
    } else {
      setEditableSegments(payload.segments.map((s) => ({ ...s })));
      setActiveSegIndex(0);
      setActivePageOffset(0);
      if (payload.segments.length === 1) {
        setZipFileName(payload.segments[0].fileName.replace(/\.pdf$/i, ''));
      } else {
        const firstBase = payload.segments[0]?.fileName.replace(/\.pdf$/i, '') || 'PDF_Terpisah';
        setZipFileName(`${firstBase}_dan_${payload.segments.length - 1}_file`);
      }
    }
  }, [payload]);

  useEffect(() => {
    if (!payload || payload.kind !== 'spreadsheet') return;
    setSheetFileName(buildDefaultSpreadsheetFileName(payload.records, options));
  }, [options.fileNameStyle, options.fileNamePrefix, options.nameCase]);

  const spreadsheetTable = useMemo(() => {
    if (!payload || payload.kind !== 'spreadsheet') return null;
    return buildSpreadsheetData(payload.records, options);
  }, [payload, options]);

  useEffect(() => {
    if (!payload || payload.kind !== 'pdf') return;
    const seg = editableSegments[activeSegIndex];
    if (!seg) return;
    const doc = payload.documentsById[seg.sourceFileId];
    if (!doc) return;

    const pageNumber = seg.pages[activePageOffset] ?? seg.pages[0] ?? 1;
    let cancelled = false;
    setPreviewLoading(true);

    resolveDocumentBuffer(doc)
      .then((buf) => {
        if (!buf || cancelled) return '';
        return renderPdfPageToDataUrl(doc.id, buf, pageNumber, 1.25);
      })
      .then((url) => {
        if (!cancelled) {
          setPreviewImgUrl(url || '');
          setPreviewLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewImgUrl('');
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [payload, editableSegments, activeSegIndex, activePageOffset]);

  useEffect(() => {
    if (!payload || payload.kind !== 'pdf') return;
    let cancelled = false;

    const computeSizes = async () => {
      const nextSizes: Record<string, number> = {};
      for (const seg of editableSegments) {
        const doc = payload.documentsById[seg.sourceFileId];
        if (!doc || seg.pages.length === 0) continue;
        try {
          const buf = await resolveDocumentBuffer(doc);
          if (!buf) continue;
          const bytes = await buildSplitPdfBytes(buf, seg.pages);
          nextSizes[seg.id] = bytes.byteLength;
        } catch {
          // ignore size estimate error
        }
      }
      if (!cancelled) {
        setSegmentByteSizes(nextSizes);
      }
    };

    computeSizes();
    return () => {
      cancelled = true;
    };
  }, [payload, editableSegments.length]);

  if (!payload) return null;

  const handleConfirmSpreadsheetSave = () => {
    if (payload.kind !== 'spreadsheet') return;
    const cleanBase = sanitizeBaseFileName(
      sheetFileName || 'Database_Kontak',
      options.fileNameStyle,
      ''
    );

    try {
      if (sheetFormat === 'xlsx') {
        exportRecordsToExcel(payload.records, options, cleanBase);
        onExportSuccess(`File Excel "${cleanBase}.xlsx" berhasil disimpan.`);
      } else if (sheetFormat === 'csv') {
        exportRecordsToCsv(payload.records, options, cleanBase);
        onExportSuccess(`File CSV "${cleanBase}.csv" berhasil disimpan.`);
      } else {
        exportRecordsToJson(payload.records, options, cleanBase);
        onExportSuccess(`File JSON "${cleanBase}.json" berhasil disimpan.`);
      }
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan file.');
    }
  };

  const handleSaveSinglePdf = async (seg: SplitSegment) => {
    if (payload.kind !== 'pdf') return;
    const doc = payload.documentsById[seg.sourceFileId];
    const buf = await resolveDocumentBuffer(doc);
    if (!buf) {
      setSaveError('Sumber file PDF tidak tersedia.');
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      const safeName = sanitizeBaseFileName(
        seg.fileName.replace(/\.pdf$/i, ''),
        options.fileNameStyle,
        ''
      );
      await downloadSingleSplitPdf(buf, seg.pages, safeName);
      onExportSuccess(`File PDF "${safeName}.pdf" berhasil disimpan.`);
      if (editableSegments.length === 1) {
        onClose();
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal mengekspor file PDF.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAllPdfs = async () => {
    if (payload.kind !== 'pdf') return;
    if (editableSegments.length === 1) {
      await handleSaveSinglePdf(editableSegments[0]);
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const items: Array<{ sourceBuffer: ArrayBuffer; pages: number[]; fileName: string }> = [];
      for (const seg of editableSegments) {
        const doc = payload.documentsById[seg.sourceFileId];
        const buf = await resolveDocumentBuffer(doc);
        if (!buf) continue;
        items.push({
          sourceBuffer: buf,
          pages: seg.pages,
          fileName: sanitizeBaseFileName(
            seg.fileName.replace(/\.pdf$/i, ''),
            options.fileNameStyle,
            ''
          ),
        });
      }

      const safeZip = sanitizeBaseFileName(
        zipFileName.replace(/\.zip$/i, ''),
        options.fileNameStyle,
        ''
      );
      await downloadBatchSplitPdfsAsZip(items, safeZip);
      onExportSuccess(
        `${items.length} file PDF bernama otomatis berhasil disimpan dalam "${safeZip}.zip".`
      );
      onClose();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal membuat arsip ZIP PDF.');
    } finally {
      setIsSaving(false);
    }
  };

  const updateSegmentFileName = (id: string, value: string) => {
    setEditableSegments((prev) =>
      prev.map((seg) => (seg.id === id ? { ...seg, fileName: value } : seg))
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-preview-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-6 py-4">
          <div className="min-w-0">
            <h2
              id="export-preview-title"
              className="font-display text-lg font-semibold text-white"
            >
              Pratinjau Sebelum Disimpan
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {payload.kind === 'spreadsheet'
                ? `${payload.records.length} baris data · ${spreadsheetTable?.headers.length ?? 4} kolom siap diekspor`
                : `${editableSegments.length} file PDF siap disimpan dengan nama otomatis sesuai data`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
            aria-label="Tutup pratinjau"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        {payload.kind === 'spreadsheet' && spreadsheetTable ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Export Settings Strip */}
            <div className="grid grid-cols-1 gap-4 border-b border-white/[0.08] bg-[#0A0F1D] px-6 py-4 md:grid-cols-12">
              <div className="md:col-span-5">
                <label className="block text-xs font-medium text-slate-400">
                  Nama File Ekspor (Otomatis dari Data)
                </label>
                <div className="mt-1.5 flex items-center overflow-hidden rounded-lg border border-white/[0.1] bg-[#080C17] focus-within:border-red-500/60">
                  <input
                    type="text"
                    value={sheetFileName}
                    onChange={(e) => setSheetFileName(e.target.value)}
                    className="w-full bg-transparent px-3 py-2 font-mono text-xs text-slate-100 focus:outline-none"
                    placeholder="Nama_File"
                  />
                  <span className="border-l border-white/[0.08] bg-[#131B2E] px-2.5 py-2 font-mono text-xs font-medium text-slate-400">
                    .{sheetFormat}
                  </span>
                </div>
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-400">
                  Format Ekspor
                </label>
                <div className="mt-1.5 flex items-center gap-1 rounded-lg border border-white/[0.06] bg-[#080C17] p-1">
                  {(['xlsx', 'csv', 'json'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setSheetFormat(fmt)}
                      className={`flex-1 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        sheetFormat === fmt
                          ? 'bg-[#192238] text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {fmt === 'xlsx' ? 'Excel (.xlsx)' : fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block text-xs font-medium text-slate-400">
                  Format Telepon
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
                  <option value="original">Sesuai Dokumen</option>
                  <option value="local_08">Lokal (08xxx)</option>
                  <option value="intl_62">Internasional (628xxx)</option>
                  <option value="intl_plus62">Plus (+628xxx)</option>
                </select>
              </div>

              {/* Optional Columns & Sheet Name Row */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-3 md:col-span-12">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <span className="font-medium text-slate-500">Kolom Ekspor:</span>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeNomorAnggota}
                      onChange={(e) =>
                        onUpdateOptions({ includeNomorAnggota: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>ID Anggota</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeNik}
                      onChange={(e) => onUpdateOptions({ includeNik: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>NIK</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeKecamatan}
                      onChange={(e) =>
                        onUpdateOptions({ includeKecamatan: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>Kecamatan</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeDesaKelurahan}
                      onChange={(e) =>
                        onUpdateOptions({ includeDesaKelurahan: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>Desa/Kelurahan</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeEmail}
                      onChange={(e) => onUpdateOptions({ includeEmail: e.target.checked })}
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>Email</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={options.includeSourcePage}
                      onChange={(e) =>
                        onUpdateOptions({ includeSourcePage: e.target.checked })
                      }
                      className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                    />
                    <span>Sumber &amp; Halaman</span>
                  </label>
                </div>

                {sheetFormat === 'xlsx' && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-400">Nama Sheet:</span>
                    <input
                      type="text"
                      value={options.sheetName}
                      onChange={(e) => onUpdateOptions({ sheetName: e.target.value })}
                      className="w-36 rounded-md border border-white/[0.1] bg-[#080C17] px-2.5 py-1 text-xs text-slate-100 focus:border-red-500/60 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Excel-Style Live Preview Table */}
            <div className="min-h-0 flex-1 overflow-auto bg-[#0D1322] p-6">
              <div className="overflow-x-auto rounded-lg border border-white/[0.08]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#080C17] text-[11px] font-medium text-slate-500">
                      <th className="w-10 border-r border-white/[0.08] px-2 py-1.5 text-center font-mono">
                        #
                      </th>
                      {spreadsheetTable.headers.map((_, idx) => (
                        <th
                          key={idx}
                          className="border-r border-white/[0.08] px-3 py-1.5 text-center font-mono last:border-r-0"
                        >
                          {columnLetter(idx)}
                        </th>
                      ))}
                    </tr>
                    <tr className="border-b border-white/[0.08] bg-red-500/12 font-semibold text-white">
                      <td className="border-r border-white/[0.08] bg-[#0A0F1D] px-2 py-2 text-center font-mono text-[11px] text-slate-500">
                        1
                      </td>
                      {spreadsheetTable.headers.map((header) => (
                        <td
                          key={header}
                          className="whitespace-nowrap border-r border-white/[0.08] px-3 py-2 last:border-r-0"
                        >
                          {header}
                        </td>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {spreadsheetTable.rows.map((row, rowIdx) => (
                      <tr key={rowIdx} className="hover:bg-white/[0.025]">
                        <td className="border-r border-white/[0.08] bg-[#0A0F1D] px-2 py-2 text-center font-mono text-[11px] text-slate-500 tabular-nums">
                          {rowIdx + 2}
                        </td>
                        {row.map((cell, cellIdx) => {
                          const headerName = spreadsheetTable.headers[cellIdx];
                          const isMono =
                            cellIdx === 0 ||
                            headerName === 'Telepon' ||
                            headerName === 'NIK' ||
                            headerName === 'ID Anggota';
                          const isWide = headerName === 'Alamat';
                          return (
                            <td
                              key={cellIdx}
                              className={`border-r border-white/[0.06] px-3 py-2 text-slate-200 last:border-r-0 ${
                                isMono ? 'font-mono tabular-nums whitespace-nowrap' : ''
                              } ${isWide ? 'min-w-[260px]' : ''}`}
                            >
                              {cell || <span className="text-slate-600">-</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Kolom Nomor Telepon dan NIK otomatis diformat sebagai teks pada file Excel agar angka tidak berubah menjadi notasi ilmiah.
              </p>
            </div>
          </div>
        ) : (
          /* PDF Split Pre-Save Preview */
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
            {/* Left List of Split Files */}
            <div className="flex min-h-0 flex-col border-b border-white/[0.08] bg-[#0A0F1D] md:col-span-5 md:border-r md:border-b-0">
              {editableSegments.length > 1 && (
                <div className="border-b border-white/[0.08] p-4">
                  <label className="block text-xs font-medium text-slate-400">
                    Nama Arsip ZIP Gabungan
                  </label>
                  <div className="mt-1.5 flex items-center overflow-hidden rounded-lg border border-white/[0.1] bg-[#080C17] focus-within:border-red-500/60">
                    <input
                      type="text"
                      value={zipFileName}
                      onChange={(e) => setZipFileName(e.target.value)}
                      className="w-full bg-transparent px-3 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                    <span className="border-l border-white/[0.08] bg-[#131B2E] px-2.5 py-1.5 font-mono text-xs text-slate-400">
                      .zip
                    </span>
                  </div>
                </div>
              )}

              <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto">
                {editableSegments.map((seg, idx) => {
                  const isActive = idx === activeSegIndex;
                  const byteSize = segmentByteSizes[seg.id];
                  return (
                    <div
                      key={seg.id}
                      onClick={() => {
                        setActiveSegIndex(idx);
                        setActivePageOffset(0);
                      }}
                      className={`cursor-pointer p-4 transition-colors ${
                        isActive ? 'bg-red-500/10' : 'hover:bg-white/[0.025]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white">
                          {idx + 1}. {seg.extractedName || seg.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatPagesLabel(seg.pages)}
                          {byteSize ? ` · ${formatFileSize(byteSize)}` : ''}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex flex-1 items-center overflow-hidden rounded-md border border-white/[0.1] bg-[#080C17] focus-within:border-red-500/60">
                          <input
                            type="text"
                            value={seg.fileName.replace(/\.pdf$/i, '')}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => updateSegmentFileName(seg.id, e.target.value)}
                            className="w-full bg-transparent px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                          />
                          <span className="border-l border-white/[0.08] bg-[#131B2E] px-2 py-1.5 font-mono text-[11px] text-slate-400">
                            .pdf
                          </span>
                        </div>
                        {editableSegments.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSaveSinglePdf(seg);
                            }}
                            title="Unduh file PDF ini saja"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.1] bg-[#131B2E] text-slate-300 transition-colors hover:border-red-500/50 hover:text-red-400"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Right Visual PDF Canvas Preview */}
            <div className="flex min-h-0 flex-col bg-[#080C17] md:col-span-7">
              {editableSegments[activeSegIndex] && (
                <>
                  <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0D1322] px-5 py-3 text-xs">
                    <div className="flex items-center gap-2 truncate">
                      <FileText className="h-4 w-4 shrink-0 text-red-400" />
                      <span className="truncate font-mono font-medium text-white">
                        {sanitizeBaseFileName(
                          editableSegments[activeSegIndex].fileName.replace(/\.pdf$/i, ''),
                          options.fileNameStyle,
                          ''
                        )}
                        .pdf
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={activePageOffset <= 0}
                        onClick={() => setActivePageOffset((p) => Math.max(0, p - 1))}
                        className="flex h-7 w-7 items-center justify-center rounded border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                        aria-label="Halaman sebelumnya"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                        Hal. {activePageOffset + 1} / {editableSegments[activeSegIndex].pages.length}
                      </span>
                      <button
                        type="button"
                        disabled={
                          activePageOffset >= editableSegments[activeSegIndex].pages.length - 1
                        }
                        onClick={() =>
                          setActivePageOffset((p) =>
                            Math.min(editableSegments[activeSegIndex].pages.length - 1, p + 1)
                          )
                        }
                        className="flex h-7 w-7 items-center justify-center rounded border border-white/[0.1] bg-[#131B2E] text-slate-300 hover:bg-[#1B2438] disabled:opacity-40"
                        aria-label="Halaman berikutnya"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex min-h-[320px] flex-1 items-center justify-center overflow-auto p-6">
                    {previewLoading ? (
                      <div className="flex h-96 w-72 animate-pulse items-center justify-center rounded-lg border border-white/[0.08] bg-[#0D1322] text-xs text-slate-400">
                        Merender pratinjau halaman PDF...
                      </div>
                    ) : previewImgUrl ? (
                      <img
                        src={previewImgUrl}
                        alt={`Pratinjau halaman ${editableSegments[activeSegIndex].pages[activePageOffset]}`}
                        className="max-h-[58vh] w-auto rounded-md border border-white/[0.12] bg-white shadow-lg"
                      />
                    ) : (
                      <div className="text-xs text-slate-400">
                        Pratinjau halaman tidak tersedia.
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Error strip if any */}
        {saveError && (
          <div className="border-t border-red-500/30 bg-red-500/10 px-6 py-2.5 text-xs text-red-400">
            {saveError}
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] bg-[#0A0F1D] px-6 py-4">
          <p className="hidden text-xs text-slate-400 sm:block">
            Periksa nama file dan isi pratinjau sebelum menyimpan ke perangkat Anda.
          </p>
          <div className="flex items-center gap-3 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-[#1B2438]"
            >
              Batal
            </button>
            {payload.kind === 'spreadsheet' ? (
              <button
                type="button"
                onClick={handleConfirmSpreadsheetSave}
                className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Simpan {sheetFormat.toUpperCase()}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isSaving || editableSegments.length === 0}
                onClick={handleSaveAllPdfs}
                className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-45"
              >
                {editableSegments.length > 1 ? (
                  <FolderArchive className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>
                  {isSaving
                    ? 'Menyimpan...'
                    : editableSegments.length > 1
                      ? `Simpan Semua (${editableSegments.length} PDF dalam .ZIP)`
                      : 'Simpan File PDF'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
