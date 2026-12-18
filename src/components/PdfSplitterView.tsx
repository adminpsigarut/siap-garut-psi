import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Eye,
  FileText,
  Plus,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ExportOptions,
  ExtractedRecord,
  SplitSegment,
  UploadedDocument,
} from '../types';
import {
  deduplicateBaseNames,
  formatNama,
  formatPagesLabel,
  getAutoRecordFileName,
  parsePageRangeExpression,
  sanitizeBaseFileName,
} from '../utils/formatters';
import { renderAllPdfThumbnails, resolveDocumentBuffer } from '../utils/pdfTools';

type SplitMode = 'auto_by_data' | 'fixed_interval' | 'manual';

interface PdfSplitterViewProps {
  documents: UploadedDocument[];
  records: ExtractedRecord[];
  options: ExportOptions;
  onUpdateOptions: (patch: Partial<ExportOptions>) => void;
  onOpenPdfPreview: (segments: SplitSegment[]) => void;
  onTriggerUpload: () => void;
  onLoadSamplePdf: () => void;
}

export const PdfSplitterView: React.FC<PdfSplitterViewProps> = ({
  documents,
  records,
  options,
  onUpdateOptions,
  onOpenPdfPreview,
  onTriggerUpload,
  onLoadSamplePdf,
}) => {
  const pdfDocs = useMemo(
    () =>
      documents.filter(
        (d) => d.kind === 'pdf' && Boolean(d.arrayBuffer || d.sourceFile)
      ),
    [documents]
  );

  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [splitMode, setSplitMode] = useState<SplitMode>('auto_by_data');
  const [pagesPerChunk, setPagesPerChunk] = useState<number>(1);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [thumbsLoading, setThumbsLoading] = useState(false);

  const [manualSelectedPages, setManualSelectedPages] = useState<number[]>([1]);
  const [manualRangeInput, setManualRangeInput] = useState('1');
  const [manualCustomSegments, setManualCustomSegments] = useState<SplitSegment[]>([]);
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    if (pdfDocs.length === 0) {
      setSelectedDocId('');
      return;
    }
    if (!selectedDocId || !pdfDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(pdfDocs[0].id);
    }
  }, [pdfDocs, selectedDocId]);

  const activeDoc = useMemo(
    () => pdfDocs.find((d) => d.id === selectedDocId) || null,
    [pdfDocs, selectedDocId]
  );

  const docRecords = useMemo(() => {
    if (!activeDoc) return [];
    return records
      .filter((r) => r.sourceFileId === activeDoc.id)
      .sort((a, b) => a.pageStart - b.pageStart);
  }, [records, activeDoc]);

  const pageToPersonName = useMemo(() => {
    const map: Record<number, string> = {};
    for (const rec of docRecords) {
      for (let p = rec.pageStart; p <= rec.pageEnd; p++) {
        if (!map[p] && rec.nama.trim()) {
          map[p] = formatNama(rec.nama, options.nameCase);
        }
      }
    }
    return map;
  }, [docRecords, options.nameCase]);

  useEffect(() => {
    if (!activeDoc || (!activeDoc.arrayBuffer && !activeDoc.sourceFile)) {
      setThumbnails([]);
      return;
    }
    let cancelled = false;
    setThumbsLoading(true);
    resolveDocumentBuffer(activeDoc)
      .then((buf) => {
        if (!buf || cancelled) return [];
        return renderAllPdfThumbnails(activeDoc.id, buf, 0.42);
      })
      .then((urls) => {
        if (!cancelled) {
          setThumbnails(urls);
          setThumbsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbnails([]);
          setThumbsLoading(false);
        }
      });

    setManualSelectedPages([1]);
    setManualRangeInput('1');
    setManualCustomSegments([]);

    return () => {
      cancelled = true;
    };
  }, [activeDoc?.id]);

  const computedSegments: SplitSegment[] = useMemo(() => {
    if (!activeDoc) return [];
    const total = Math.max(1, activeDoc.pageCount);

    if (splitMode === 'manual') {
      return manualCustomSegments.map((seg) => ({
        ...seg,
        fileName: nameOverrides[seg.id] ?? seg.fileName,
      }));
    }

    const rawList: Array<{
      id: string;
      label: string;
      extractedName: string;
      baseName: string;
      pages: number[];
    }> = [];

    if (splitMode === 'auto_by_data' && docRecords.length > 0) {
      docRecords.forEach((rec, idx) => {
        const start = Math.max(1, Math.min(total, rec.pageStart));
        const end = Math.max(start, Math.min(total, rec.pageEnd));
        const pages: number[] = [];
        for (let p = start; p <= end; p++) pages.push(p);

        const baseName = getAutoRecordFileName(rec, options);
        rawList.push({
          id: `auto-${rec.id}`,
          label: `Data #${idx + 1}`,
          extractedName: formatNama(rec.nama, options.nameCase) || `Halaman ${start}`,
          baseName,
          pages,
        });
      });
    } else {
      const step = Math.max(1, Math.min(total, pagesPerChunk));
      let part = 1;
      for (let start = 1; start <= total; start += step) {
        const end = Math.min(total, start + step - 1);
        const pages: number[] = [];
        for (let p = start; p <= end; p++) pages.push(p);

        const matchedName =
          pages.map((p) => pageToPersonName[p]).find(Boolean) || '';
        const baseName = sanitizeBaseFileName(
          matchedName || `${activeDoc.name.replace(/\.pdf$/i, '')}_Bagian_${part}`,
          options.fileNameStyle,
          options.fileNamePrefix
        );
        rawList.push({
          id: `chunk-${activeDoc.id}-${start}-${end}`,
          label: `Bagian ${part}`,
          extractedName: matchedName || `Halaman ${start}${end > start ? `-${end}` : ''}`,
          baseName,
          pages,
        });
        part++;
      }
    }

    const deduped = deduplicateBaseNames(
      rawList.map((item) => ({ id: item.id, baseName: item.baseName }))
    );

    return rawList.map((item) => ({
      id: item.id,
      sourceFileId: activeDoc.id,
      sourceFileName: activeDoc.name,
      label: item.label,
      extractedName: item.extractedName,
      fileName: nameOverrides[item.id] ?? deduped[item.id],
      pages: item.pages,
    }));
  }, [
    activeDoc,
    splitMode,
    docRecords,
    pagesPerChunk,
    manualCustomSegments,
    pageToPersonName,
    options,
    nameOverrides,
  ]);

  const toggleManualPage = (pageNum: number) => {
    setManualSelectedPages((prev) => {
      const exists = prev.includes(pageNum);
      const next = exists
        ? prev.filter((p) => p !== pageNum)
        : [...prev, pageNum].sort((a, b) => a - b);
      setManualRangeInput(next.join(', '));
      return next;
    });
  };

  const handleManualRangeTextChange = (value: string) => {
    setManualRangeInput(value);
    if (!activeDoc) return;
    const parsed = parsePageRangeExpression(value, activeDoc.pageCount);
    setManualSelectedPages(parsed);
  };

  const handleAddManualSegment = () => {
    if (!activeDoc || manualSelectedPages.length === 0) return;
    const matchedName =
      manualSelectedPages.map((p) => pageToPersonName[p]).find(Boolean) || '';
    const autoBase = sanitizeBaseFileName(
      matchedName || `Potongan_${manualCustomSegments.length + 1}`,
      options.fileNameStyle,
      options.fileNamePrefix
    );
    const seg: SplitSegment = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      sourceFileId: activeDoc.id,
      sourceFileName: activeDoc.name,
      label: `Pilihan #${manualCustomSegments.length + 1}`,
      extractedName: matchedName || formatPagesLabel(manualSelectedPages),
      fileName: autoBase,
      pages: [...manualSelectedPages],
    };
    setManualCustomSegments((prev) => [...prev, seg]);
  };

  if (pdfDocs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#0D1322] px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#131B2E] text-slate-400">
          <Scissors className="h-5 w-5" />
        </div>
        <h3 className="mt-4 font-display text-base font-semibold text-white">
          Belum ada file PDF untuk dipisahkan
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-slate-400">
          Unggah file PDF satu atau banyak halaman tanpa batas untuk memisahkan dokumen secara otomatis dengan penamaan file berdasarkan data Nama di dalam PDF.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onTriggerUpload}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Unggah PDF</span>
          </button>
          <button
            type="button"
            onClick={onLoadSamplePdf}
            className="rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438]"
          >
            Muat File Lampiran PDF
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
      {/* Left: Visual PDF Thumbnail Grid */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <label className="text-xs font-medium text-slate-400 whitespace-nowrap">
              File PDF:
            </label>
            <select
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="max-w-xs truncate rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-1.5 text-xs font-medium text-slate-100 focus:border-red-500/60 focus:outline-none"
            >
              {pdfDocs.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.name} ({doc.pageCount} hal.)
                </option>
              ))}
            </select>
          </div>
          {activeDoc && (
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {activeDoc.pageCount} halaman · {docRecords.length} data nama terdeteksi
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {thumbsLoading ? (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              {Array.from({ length: Math.min(activeDoc?.pageCount || 1, 6) }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[3/4] animate-pulse rounded-lg border border-white/[0.08] bg-[#131B2E]"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: activeDoc?.pageCount || 1 }).map((_, idx) => {
                const pageNum = idx + 1;
                const thumbUrl = thumbnails[idx];
                const detectedName = pageToPersonName[pageNum];
                const isSelectedManual =
                  splitMode === 'manual' && manualSelectedPages.includes(pageNum);

                const owningSegIndex = computedSegments.findIndex((s) =>
                  s.pages.includes(pageNum)
                );

                return (
                  <div
                    key={pageNum}
                    onClick={() => {
                      if (splitMode === 'manual') {
                        toggleManualPage(pageNum);
                      }
                    }}
                    className={`group flex flex-col overflow-hidden rounded-lg border transition-all ${
                      splitMode === 'manual' ? 'cursor-pointer' : ''
                    } ${
                      isSelectedManual
                        ? 'border-red-500 ring-2 ring-red-500/25'
                        : 'border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden bg-[#080C17] p-2">
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={`Halaman ${pageNum}`}
                          className="h-full w-full object-contain shadow-xs"
                        />
                      ) : (
                        <FileText className="h-8 w-8 text-slate-600" />
                      )}

                      {splitMode === 'manual' && (
                        <div
                          className={`absolute top-2.5 right-2.5 flex h-6 w-6 items-center justify-center rounded-md border text-xs transition-colors ${
                            isSelectedManual
                              ? 'border-red-500 bg-red-600 text-white'
                              : 'border-white/20 bg-[#0D1322]/90 text-transparent'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </div>
                      )}
                    </div>

                    <div className="border-t border-white/[0.08] bg-[#0A0F1D] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-100 tabular-nums">
                          Halaman {pageNum}
                        </span>
                        {owningSegIndex >= 0 && splitMode !== 'manual' && (
                          <span className="font-mono text-[11px] text-red-400 tabular-nums">
                            File #{owningSegIndex + 1}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {detectedName || 'Nama belum terdeteksi'}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Split Configuration & Auto-Named Output List */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-5">
        <div className="border-b border-white/[0.08] p-5">
          <h3 className="font-display text-sm font-semibold text-white">
            Mode Pemisahan PDF
          </h3>
          <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg border border-white/[0.06] bg-[#080C17] p-1">
            {(
              [
                { id: 'auto_by_data', label: 'Otomatis Nama' },
                { id: 'fixed_interval', label: 'Per N Halaman' },
                { id: 'manual', label: 'Pilih Manual' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSplitMode(m.id)}
                className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                  splitMode === m.id
                    ? 'bg-[#192238] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {splitMode === 'fixed_interval' && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#0A0F1D] px-3.5 py-2.5">
              <label className="text-xs font-medium text-slate-300">
                Pisahkan setiap berapa halaman:
              </label>
              <input
                type="number"
                min={1}
                max={activeDoc?.pageCount || 1}
                value={pagesPerChunk}
                onChange={(e) =>
                  setPagesPerChunk(Math.max(1, Number(e.target.value) || 1))
                }
                className="w-20 rounded-md border border-white/[0.1] bg-[#080C17] px-2.5 py-1 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-red-500/60 focus:outline-none"
              />
            </div>
          )}

          {splitMode === 'manual' && (
            <div className="mt-4 space-y-2.5 rounded-lg border border-white/[0.08] bg-[#0A0F1D] p-3.5">
              <p className="text-xs text-slate-400">
                Klik thumbnail halaman di kiri atau ketik rentang (contoh: <span className="font-mono text-slate-200">1-2</span> atau <span className="font-mono text-slate-200">1, 3</span>).
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={manualRangeInput}
                  onChange={(e) => handleManualRangeTextChange(e.target.value)}
                  placeholder="Contoh: 1-2"
                  className="flex-1 rounded-md border border-white/[0.1] bg-[#080C17] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-red-500/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={manualSelectedPages.length === 0}
                  onClick={handleAddManualSegment}
                  className="flex items-center gap-1 whitespace-nowrap rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
            </div>
          )}

          {/* Naming pattern controls */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Format Nama File
              </label>
              <select
                value={options.fileNameStyle}
                onChange={(e) =>
                  onUpdateOptions({
                    fileNameStyle: e.target.value as ExportOptions['fileNameStyle'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="underscore">Cipta_Anugrah.pdf</option>
                <option value="space">Cipta Anugrah.pdf</option>
                <option value="upper_underscore">CIPTA_ANUGRAH.pdf</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-400">
                Awalan Opsional (Prefix)
              </label>
              <input
                type="text"
                value={options.fileNamePrefix}
                onChange={(e) => onUpdateOptions({ fileNamePrefix: e.target.value })}
                placeholder="Kosongkan / misal: Anggota"
                className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Output Segments List */}
        <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto">
          {computedSegments.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-400">
              {splitMode === 'manual'
                ? 'Pilih halaman di sebelah kiri lalu klik "Tambah" untuk membuat daftar file PDF terpisah.'
                : 'Belum ada rentang halaman yang dapat dipisahkan.'}
            </div>
          ) : (
            computedSegments.map((seg, idx) => (
              <div key={seg.id} className="p-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-100">
                    {idx + 1}. {seg.extractedName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatPagesLabel(seg.pages)}
                  </span>
                </div>

                <div className="mt-2 flex items-center gap-2">
                  <div className="flex flex-1 items-center overflow-hidden rounded-md border border-white/[0.08] bg-[#080C17] focus-within:border-red-500/60">
                    <input
                      type="text"
                      value={seg.fileName.replace(/\.pdf$/i, '')}
                      onChange={(e) =>
                        setNameOverrides((prev) => ({
                          ...prev,
                          [seg.id]: e.target.value,
                        }))
                      }
                      className="w-full bg-transparent px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:outline-none"
                    />
                    <span className="border-l border-white/[0.08] bg-[#131B2E] px-2 py-1.5 font-mono text-[11px] text-slate-400">
                      .pdf
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPdfPreview([seg])}
                    title="Pratinjau & simpan file PDF ini"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#131B2E] text-slate-300 transition-colors hover:border-red-500/50 hover:text-red-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </button>

                  {splitMode === 'manual' && (
                    <button
                      type="button"
                      onClick={() =>
                        setManualCustomSegments((prev) =>
                          prev.filter((item) => item.id !== seg.id)
                        )
                      }
                      title="Hapus dari daftar"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-white/[0.08] bg-[#131B2E] text-slate-400 transition-colors hover:border-red-500/40 hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Primary CTA */}
        <div className="border-t border-white/[0.08] bg-[#0A0F1D] p-4">
          <button
            type="button"
            disabled={computedSegments.length === 0}
            onClick={() => onOpenPdfPreview(computedSegments)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
          >
            <Eye className="h-4 w-4" />
            <span>
              {computedSegments.length > 1
                ? `Pratinjau & Simpan Semua (${computedSegments.length} File PDF)`
                : 'Pratinjau & Simpan File PDF'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
