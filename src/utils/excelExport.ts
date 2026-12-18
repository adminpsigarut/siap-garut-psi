import * as XLSX from 'xlsx';
import { ExtractedRecord, ExportOptions } from '../types';
import { formatNama, formatPhone } from './formatters';

export interface SpreadsheetPreviewTable {
  headers: string[];
  rows: string[][];
  colWidths: number[];
}

export function buildSpreadsheetData(
  records: ExtractedRecord[],
  options: ExportOptions
): SpreadsheetPreviewTable {
  const headers: string[] = ['No'];
  if (options.includeNomorAnggota) headers.push('ID Anggota');
  headers.push('Nama');
  if (options.includeNik) headers.push('NIK');
  headers.push('Alamat');
  if (options.includeKecamatan) headers.push('Kecamatan');
  if (options.includeDesaKelurahan) headers.push('Desa/Kelurahan');
  headers.push('Telepon');
  if (options.includeEmail) headers.push('Email');
  if (options.includeSourcePage) headers.push('Sumber & Halaman');

  const rows: string[][] = records.map((rec, index) => {
    const row: string[] = [String(index + 1)];
    if (options.includeNomorAnggota) row.push(rec.nomorAnggota || '');
    row.push(formatNama(rec.nama, options.nameCase));
    if (options.includeNik) row.push(rec.nik || '');
    row.push(rec.alamat.replace(/\s+/g, ' ').trim());
    if (options.includeKecamatan) row.push(rec.kecamatan || '');
    if (options.includeDesaKelurahan) row.push(rec.desaKelurahan || '');
    row.push(formatPhone(rec.nomorTelepon, options.phoneFormat));
    if (options.includeEmail) row.push(rec.email || '');
    if (options.includeSourcePage) {
      const pageStr =
        rec.pageStart === rec.pageEnd
          ? `Hal. ${rec.pageStart}`
          : `Hal. ${rec.pageStart}-${rec.pageEnd}`;
      row.push(`${rec.sourceFileName} (${pageStr})`);
    }
    return row;
  });

  const colWidths = headers.map((header, colIdx) => {
    const maxDataLen = rows.reduce(
      (max, row) => Math.max(max, (row[colIdx] || '').length),
      header.length
    );
    if (colIdx === 0) return 6;
    return Math.min(Math.max(maxDataLen + 4, 14), 60);
  });

  return { headers, rows, colWidths };
}

function triggerBlobDownload(blob: Blob, fullFileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fullFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportRecordsToExcel(
  records: ExtractedRecord[],
  options: ExportOptions,
  baseFileName: string
): void {
  const { headers, rows, colWidths } = buildSpreadsheetData(records, options);
  const aoa: (string | number)[][] = [
    headers,
    ...rows.map((r) => [Number(r[0]), ...r.slice(1)]),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Force phone number, NIK, and member ID columns to text so Excel never uses scientific notation
  const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
  const textColIndices = new Set<number>();
  headers.forEach((h, idx) => {
    if (h === 'NIK' || h === 'ID Anggota' || h === 'Telepon') {
      textColIndices.add(idx);
    }
  });

  for (let R = 1; R <= range.e.r; R++) {
    textColIndices.forEach((C) => {
      const cellAddr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = worksheet[cellAddr];
      if (cell && cell.v !== undefined && cell.v !== null && cell.v !== '') {
        cell.t = 's';
        cell.v = String(cell.v);
        cell.z = '@';
      }
    });
  }

  worksheet['!cols'] = colWidths.map((wch) => ({ wch }));
  worksheet['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(1, rows.length), c: headers.length - 1 },
    }),
  };

  const workbook = XLSX.utils.book_new();
  const safeSheetName = (options.sheetName.trim() || 'Database')
    .replace(/[\\/?*[\]:]/g, '')
    .slice(0, 31);
  XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName || 'Database');

  const wbout = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const cleanName = baseFileName.replace(/\.xlsx$/i, '');
  triggerBlobDownload(blob, `${cleanName}.xlsx`);
}

export function exportRecordsToCsv(
  records: ExtractedRecord[],
  options: ExportOptions,
  baseFileName: string
): void {
  const { headers, rows } = buildSpreadsheetData(records, options);
  const escapeCsv = (val: string) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ];

  // UTF-8 BOM for seamless Microsoft Excel compatibility
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const cleanName = baseFileName.replace(/\.csv$/i, '');
  triggerBlobDownload(blob, `${cleanName}.csv`);
}

export function exportRecordsToJson(
  records: ExtractedRecord[],
  options: ExportOptions,
  baseFileName: string
): void {
  const { headers, rows } = buildSpreadsheetData(records, options);
  const payload = rows.map((row) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = row[i] ?? '';
    });
    return obj;
  });

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const cleanName = baseFileName.replace(/\.json$/i, '');
  triggerBlobDownload(blob, `${cleanName}.json`);
}
