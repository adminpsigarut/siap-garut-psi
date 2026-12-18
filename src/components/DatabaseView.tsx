import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ExtractedRecord,
  ExportOptions,
  UploadedDocument,
} from '../types';
import {
  formatNama,
  formatPhone,
} from '../utils/formatters';

interface DatabaseViewProps {
  records: ExtractedRecord[];
  documents: UploadedDocument[];
  options: ExportOptions;
  isProcessingAny: boolean;
  onUpdateOptions: (patch: Partial<ExportOptions>) => void;
  onUpdateRecord: (id: string, patch: Partial<ExtractedRecord>) => void;
  onAddManualRecord: () => void;
  onDeleteRecords: (ids: string[]) => void;
  onOpenSpreadsheetPreview: (
    recordsToExport: ExtractedRecord[],
    format?: 'xlsx' | 'csv' | 'json'
  ) => void;
  onOpenBulkPdfExport: (recordsToExport: ExtractedRecord[]) => void;
  onOpenSpaPreview: (record: ExtractedRecord) => void;
  onOpenPersonDetail: (record: ExtractedRecord) => void;
  onEditPersonDetail: (record: ExtractedRecord) => void;
  onToggleVerify: (record: ExtractedRecord) => void;
  onTriggerUpload: () => void;
  onLoadSamplePdf: () => void;
  readOnly?: boolean;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  records,
  options,
  isProcessingAny,
  onUpdateOptions,
  onUpdateRecord,
  onDeleteRecords,
  onOpenPersonDetail,
  onEditPersonDetail,
  onToggleVerify,
  onTriggerUpload,
  onLoadSamplePdf,
  readOnly = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [kecamatanFilter, setKecamatanFilter] = useState<string>('all');
  const [desaFilter, setDesaFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showFormatPanel, setShowFormatPanel] = useState(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const kecamatanOptions = useMemo(() => {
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

  const activeKecamatanFilter = kecamatanOptions.some((o) => o.value === kecamatanFilter)
    ? kecamatanFilter
    : 'all';

  const desaOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const rec of records) {
      if (
        activeKecamatanFilter !== 'all' &&
        rec.kecamatan.trim().toLowerCase() !== activeKecamatanFilter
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
  }, [records, activeKecamatanFilter]);

  const activeDesaFilter = desaOptions.some((o) => o.value === desaFilter)
    ? desaFilter
    : 'all';

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (
        activeKecamatanFilter !== 'all' &&
        rec.kecamatan.trim().toLowerCase() !== activeKecamatanFilter
      ) {
        return false;
      }
      if (
        activeDesaFilter !== 'all' &&
        rec.desaKelurahan.trim().toLowerCase() !== activeDesaFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        rec.nama.toLowerCase().includes(q) ||
        rec.nik.toLowerCase().includes(q) ||
        rec.nomorAnggota.toLowerCase().includes(q) ||
        rec.alamat.toLowerCase().includes(q) ||
        rec.kecamatan.toLowerCase().includes(q) ||
        rec.desaKelurahan.toLowerCase().includes(q) ||
        rec.nomorTelepon.toLowerCase().includes(q) ||
        rec.email.toLowerCase().includes(q) ||
        rec.sourceFileName.toLowerCase().includes(q)
      );
    });
  }, [records, searchQuery, activeKecamatanFilter, activeDesaFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, activeKecamatanFilter, activeDesaFilter, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safePage, pageSize]);

  const verifiedTotalCount = useMemo(
    () => records.filter((r) => Boolean(r.verified)).length,
    [records]
  );

  const visiblePageNumbers = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    if (start > 2) pages.push('ellipsis');
    for (let p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [safePage, totalPages]);

  const startItemNumber =
    filteredRecords.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItemNumber = Math.min(safePage * pageSize, filteredRecords.length);

  const allFilteredSelected =
    filteredRecords.length > 0 &&
    filteredRecords.every((r) => selectedIds.has(r.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRecords.map((r) => r.id)));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    onDeleteRecords(ids);
    setSelectedIds(new Set());
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[260px]">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, ID anggota, NIK, kecamatan, desa..."
                className="w-full rounded-lg border border-white/[0.08] bg-[#080C17] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <select
              value={activeKecamatanFilter}
              onChange={(e) => {
                setKecamatanFilter(e.target.value);
                setDesaFilter('all');
              }}
              aria-label="Filter Kecamatan"
              className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
            >
              <option value="all">Semua Kecamatan</option>
              {kecamatanOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={activeDesaFilter}
              onChange={(e) => setDesaFilter(e.target.value)}
              aria-label="Filter Desa atau Kelurahan"
              className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
            >
              <option value="all">Semua Desa</option>
              {desaOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {!readOnly && (
              <button
                type="button"
                onClick={() => setShowFormatPanel((v) => !v)}
                title="Atur Format & Kolom"
                aria-label="Atur Format & Kolom"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                  showFormatPanel
                    ? 'border-red-500/50 bg-red-500/15 text-red-400'
                    : 'border-white/[0.08] bg-[#131B2E] text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            )}
          </div>

          {!readOnly && selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleBulkDelete}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-2 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus ({selectedIds.size})</span>
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Format & Column Rules */}
        {!readOnly && showFormatPanel && (
          <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 sm:grid-cols-2 lg:grid-cols-4">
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
                className="mt-1.5 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="original">Asli sesuai dokumen</option>
                <option value="local_08">Format lokal (08xxx)</option>
                <option value="intl_62">Format 62 (628xxx)</option>
                <option value="intl_plus62">Format +62 (+628xxx)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Kapitalisasi Nama
              </label>
              <select
                value={options.nameCase}
                onChange={(e) =>
                  onUpdateOptions({
                    nameCase: e.target.value as ExportOptions['nameCase'],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="title">Title Case (Cipta Anugrah)</option>
                <option value="upper">HURUF BESAR (CIPTA ANUGRAH)</option>
                <option value="original">Asli sesuai dokumen</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Pola Nama File Otomatis
              </label>
              <select
                value={options.fileNameStyle}
                onChange={(e) =>
                  onUpdateOptions({
                    fileNameStyle: e.target.value as ExportOptions['fileNameStyle'],
                  })
                }
                className="mt-1.5 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="underscore">Garis bawah (Cipta_Anugrah)</option>
                <option value="space">Spasi normal (Cipta Anugrah)</option>
                <option value="upper_underscore">Kapital (CIPTA_ANUGRAH)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Kolom Aktif di Tabel &amp; Excel
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-300">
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
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Main High-Density Data Grid */}
      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        {isProcessingAny && records.length === 0 ? (
          <div className="p-6">
            <div className="mb-4 flex items-center justify-between text-xs text-slate-400">
              <span>Sedang membaca dan mengekstrak struktur data dari dokumen...</span>
              <span className="font-mono text-red-400">Memproses</span>
            </div>
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="grid h-11 animate-pulse grid-cols-12 items-center gap-4 rounded-lg bg-[#131B2E] px-4"
                >
                  <div className="col-span-2 h-3 rounded bg-slate-700" />
                  <div className="col-span-5 h-3 rounded bg-slate-700" />
                  <div className="col-span-3 h-3 rounded bg-slate-700" />
                  <div className="col-span-2 h-3 rounded bg-slate-700" />
                </div>
              ))}
            </div>
          </div>
        ) : records.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#131B2E] text-slate-400">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h3 className="mt-4 font-display text-base font-semibold text-white">
              Belum ada data anggota
            </h3>
            <p className="mt-1.5 max-w-md text-sm text-slate-400">
              {readOnly
                ? 'Belum ada data anggota yang ditambahkan oleh Admin.'
                : 'Unggah file PDF, foto scan, Word (.docx), atau spreadsheet tanpa batas jumlah untuk mengekstrak data anggota secara otomatis.'}
            </p>
            {!readOnly && (
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onTriggerUpload}
                  className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Unggah Dokumen</span>
                </button>
                <button
                  type="button"
                  onClick={onLoadSamplePdf}
                  className="rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-[#1B2438]"
                >
                  Muat File Lampiran PDF
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-[calc(100vh-260px)] overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-[#0A0F1D]">
                <tr className="border-b border-white/[0.08] bg-[#0A0F1D] text-xs font-semibold text-slate-400">
                  {!readOnly && (
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        onChange={toggleSelectAll}
                        aria-label="Pilih semua baris"
                        className="h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                      />
                    </th>
                  )}
                  {options.includeNomorAnggota && (
                    <th className="min-w-[165px] px-3 py-3">ID Anggota</th>
                  )}
                  <th className="min-w-[175px] px-3 py-3">Nama</th>
                  {options.includeNik && <th className="min-w-[165px] px-3 py-3">NIK</th>}
                  <th className="min-w-[270px] px-3 py-3">Alamat</th>
                  {options.includeKecamatan && (
                    <th className="min-w-[145px] px-3 py-3">Kecamatan</th>
                  )}
                  {options.includeDesaKelurahan && (
                    <th className="min-w-[155px] px-3 py-3">Desa/Kelurahan</th>
                  )}
                  <th className="min-w-[150px] px-3 py-3">Telepon</th>
                  {options.includeEmail && <th className="min-w-[190px] px-3 py-3">Email</th>}
                  <th className="w-28 px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-xs text-slate-400">
                      <p>Tidak ada data yang cocok dengan filter yang dipilih.</p>
                      {(searchQuery ||
                        activeKecamatanFilter !== 'all' ||
                        activeDesaFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setKecamatanFilter('all');
                            setDesaFilter('all');
                          }}
                          className="mt-2 font-medium text-red-400 hover:underline"
                        >
                          Reset semua filter
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  paginatedRecords.map((rec) => {
                    const displayPhone = formatPhone(rec.nomorTelepon, options.phoneFormat);
                    const displayName = formatNama(rec.nama, options.nameCase);

                    return (
                      <tr
                        key={rec.id}
                        className="group transition-colors hover:bg-white/[0.025]"
                      >
                        {!readOnly && (
                          <td className="px-4 py-2.5 align-top">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(rec.id)}
                              onChange={() => toggleSelectRow(rec.id)}
                              aria-label={`Pilih ${rec.nama || 'baris'}`}
                              className="mt-1.5 h-3.5 w-3.5 rounded border-slate-600 accent-red-600"
                            />
                          </td>
                        )}

                        {options.includeNomorAnggota && (
                          <td className="px-3 py-2 align-top">
                            {readOnly ? (
                              <span className="block px-2 py-1 font-mono text-xs text-slate-300 tabular-nums">
                                {rec.nomorAnggota || '-'}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={rec.nomorAnggota}
                                onChange={(e) =>
                                  onUpdateRecord(rec.id, { nomorAnggota: e.target.value })
                                }
                                placeholder="ID Anggota"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-slate-300 tabular-nums placeholder:text-slate-600 hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                            )}
                          </td>
                        )}

                        <td className="px-3 py-2 align-top">
                          {readOnly ? (
                            <span className="block px-2 py-1 text-sm font-medium text-slate-100">
                              {displayName || rec.nama || '-'}
                            </span>
                          ) : (
                            <>
                              <input
                                type="text"
                                value={rec.nama}
                                onChange={(e) => onUpdateRecord(rec.id, { nama: e.target.value })}
                                placeholder="Nama lengkap"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-slate-100 placeholder:text-slate-600 transition-colors hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                              {options.nameCase !== 'original' &&
                                displayName !== rec.nama &&
                                rec.nama.trim() !== '' && (
                                  <p className="px-2 text-[11px] text-slate-500">
                                    Ekspor: {displayName}
                                  </p>
                                )}
                            </>
                          )}
                        </td>

                        {options.includeNik && (
                          <td className="px-3 py-2 align-top">
                            {readOnly ? (
                              <span className="block px-2 py-1 font-mono text-xs text-slate-300 tabular-nums">
                                {rec.nik || '-'}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={rec.nik}
                                onChange={(e) => onUpdateRecord(rec.id, { nik: e.target.value })}
                                placeholder="16 digit NIK"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-slate-300 tabular-nums placeholder:text-slate-600 hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                            )}
                          </td>
                        )}

                        <td className="px-3 py-2 align-top">
                          {readOnly ? (
                            <p className="px-2 py-1 text-xs leading-relaxed text-slate-300">
                              {rec.alamat || '-'}
                            </p>
                          ) : (
                            <textarea
                              rows={2}
                              value={rec.alamat}
                              onChange={(e) => onUpdateRecord(rec.id, { alamat: e.target.value })}
                              placeholder="Alamat sampai RT/RW"
                              className="w-full resize-none rounded-md border border-transparent bg-transparent px-2 py-1 text-xs leading-relaxed text-slate-300 placeholder:text-slate-600 transition-colors hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                            />
                          )}
                        </td>

                        {options.includeKecamatan && (
                          <td className="px-3 py-2 align-top">
                            {readOnly ? (
                              <span className="block px-2 py-1 text-xs text-slate-300">
                                {rec.kecamatan || '-'}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={rec.kecamatan}
                                onChange={(e) =>
                                  onUpdateRecord(rec.id, { kecamatan: e.target.value })
                                }
                                placeholder="Kecamatan"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-300 placeholder:text-slate-600 hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                            )}
                          </td>
                        )}

                        {options.includeDesaKelurahan && (
                          <td className="px-3 py-2 align-top">
                            {readOnly ? (
                              <span className="block px-2 py-1 text-xs text-slate-300">
                                {rec.desaKelurahan || '-'}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={rec.desaKelurahan}
                                onChange={(e) =>
                                  onUpdateRecord(rec.id, { desaKelurahan: e.target.value })
                                }
                                placeholder="Desa / Kelurahan"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-300 placeholder:text-slate-600 hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                            )}
                          </td>
                        )}

                        <td className="px-3 py-2 align-top">
                          {readOnly ? (
                            <span className="block px-2 py-1 font-mono text-xs text-slate-200 tabular-nums">
                              {displayPhone || rec.nomorTelepon || '-'}
                            </span>
                          ) : (
                            <>
                              <input
                                type="text"
                                value={rec.nomorTelepon}
                                onChange={(e) =>
                                  onUpdateRecord(rec.id, { nomorTelepon: e.target.value })
                                }
                                placeholder="08xxxxxxxxxx"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 font-mono text-xs text-slate-200 tabular-nums placeholder:text-slate-600 transition-colors hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                              {options.phoneFormat !== 'original' &&
                                displayPhone !== rec.nomorTelepon &&
                                rec.nomorTelepon.trim() !== '' && (
                                  <p className="px-2 font-mono text-[11px] text-red-400 tabular-nums">
                                    {displayPhone}
                                  </p>
                                )}
                            </>
                          )}
                        </td>

                        {options.includeEmail && (
                          <td className="px-3 py-2 align-top">
                            {readOnly ? (
                              <span className="block px-2 py-1 text-xs text-slate-300">
                                {rec.email || '-'}
                              </span>
                            ) : (
                              <input
                                type="text"
                                value={rec.email}
                                onChange={(e) => onUpdateRecord(rec.id, { email: e.target.value })}
                                placeholder="nama@email.com"
                                className="w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-xs text-slate-300 placeholder:text-slate-600 hover:border-white/[0.1] focus:border-red-500/60 focus:bg-[#080C17] focus:outline-none"
                              />
                            )}
                          </td>
                        )}

                        <td className="px-4 py-2.5 text-right align-top">
                          <div className="flex items-center justify-end gap-0.5">
                            {/* View (Data Anggota, KTP, KTA, Video, File SPA) */}
                            <button
                              type="button"
                              onClick={() => onOpenPersonDetail(rec)}
                              title="Lihat Data Anggota, KTP, KTA, Video & File SPA"
                              aria-label={`Lihat detail ${rec.nama || 'anggota'}`}
                              className="flex h-6 w-6 items-center justify-center bg-transparent text-slate-400 transition-colors hover:text-white"
                            >
                              <Eye className="h-4 w-4" />
                            </button>

                            {/* Edit (Admin only) */}
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => onEditPersonDetail(rec)}
                                title={`Edit data ${displayName || rec.nama || 'anggota'}`}
                                aria-label={`Edit ${rec.nama || 'anggota'}`}
                                className="flex h-6 w-6 items-center justify-center bg-transparent text-slate-400 transition-colors hover:text-blue-400"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}

                            {/* Verifikasi (clickable for Admin, status indicator for Ketua) */}
                            {!readOnly ? (
                              <button
                                type="button"
                                onClick={() => onToggleVerify(rec)}
                                title={
                                  rec.verified
                                    ? 'Terverifikasi — klik untuk membatalkan verifikasi'
                                    : 'Verifikasi anggota'
                                }
                                aria-label={
                                  rec.verified
                                    ? `Batalkan verifikasi ${rec.nama || 'anggota'}`
                                    : `Verifikasi ${rec.nama || 'anggota'}`
                                }
                                className={`flex h-6 w-6 items-center justify-center bg-transparent transition-colors ${
                                  rec.verified
                                    ? 'text-emerald-400 hover:text-emerald-300'
                                    : 'text-slate-400 hover:text-emerald-400'
                                }`}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                            ) : (
                              <span
                                title={
                                  rec.verified
                                    ? 'Anggota sudah terverifikasi'
                                    : 'Belum terverifikasi'
                                }
                                aria-label={
                                  rec.verified ? 'Sudah terverifikasi' : 'Belum terverifikasi'
                                }
                                className={`flex h-6 w-6 items-center justify-center bg-transparent ${
                                  rec.verified ? 'text-emerald-400' : 'text-slate-600'
                                }`}
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </span>
                            )}

                            {/* Hapus (Admin only) */}
                            {!readOnly && (
                              <button
                                type="button"
                                onClick={() => onDeleteRecords([rec.id])}
                                title="Hapus baris"
                                aria-label={`Hapus ${rec.nama || 'baris'}`}
                                className="flex h-6 w-6 items-center justify-center bg-transparent text-slate-500 transition-colors hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Table Footer: Kalkulasi Seluruh Data (Kiri) & Halaman (Kanan) - Sticky Bottom */}
        {records.length > 0 && (
          <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0A0F1D] px-4 py-3 text-xs text-slate-400 shadow-lg">
            {/* Pojok Kiri Bawah: Kalkulasi Seluruh Data */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
              <span className="font-medium text-slate-200">
                Total: {records.length.toLocaleString('id-ID')} anggota
              </span>
              {filteredRecords.length !== records.length && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-300">
                    Hasil filter: {filteredRecords.length.toLocaleString('id-ID')}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="text-emerald-400">
                Terverifikasi: {verifiedTotalCount.toLocaleString('id-ID')}
              </span>
              {filteredRecords.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400">
                    Menampilkan {startItemNumber.toLocaleString('id-ID')}–
                    {endItemNumber.toLocaleString('id-ID')}
                  </span>
                </>
              )}
            </div>

            {/* Pojok Kanan Bawah: Navigasi Halaman */}
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span>Baris:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value) || 25)}
                  aria-label="Jumlah data per halaman"
                  className="rounded-md border border-white/[0.1] bg-[#080C17] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-red-500/60 focus:outline-none"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Halaman sebelumnya"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-[#0D1322] text-slate-300 transition-colors hover:border-white/20 hover:text-white disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>

                {visiblePageNumbers.map((item, idx) =>
                  item === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="px-1 text-xs text-slate-500"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      aria-current={item === safePage ? 'page' : undefined}
                      className={`flex h-7 min-w-[28px] items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums transition-colors ${
                        item === safePage
                          ? 'border-red-500/50 bg-red-600/20 font-semibold text-red-300'
                          : 'border-white/[0.08] bg-[#0D1322] text-slate-300 hover:border-white/20 hover:text-white'
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Halaman berikutnya"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] bg-[#0D1322] text-slate-300 transition-colors hover:border-white/20 hover:text-white disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Hal. {safePage} / {totalPages}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
