import {
  ExtractedRecord,
  ExportOptions,
  FileNameStyle,
  NameCaseMode,
  PhoneFormatMode,
  SupportedFileKind,
} from '../types';

export function detectFileKind(fileName: string, mimeType: string): SupportedFileKind {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.webp') ||
    mimeType.startsWith('image/')
  ) {
    return 'image';
  }
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    return 'spreadsheet';
  }
  return 'text';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatNama(raw: string, mode: NameCaseMode): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (mode === 'original') return cleaned;
  if (mode === 'upper') return cleaned.toUpperCase();
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word) => {
      if (!word) return '';
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

export function formatPhone(raw: string, mode: PhoneFormatMode): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (mode === 'original') return trimmed;

  const digitsOnly = trimmed.replace(/[^\d]/g, '');
  if (!digitsOnly) return trimmed;

  // Normalize Indonesian phone numbers
  let core = digitsOnly;
  if (core.startsWith('62')) {
    core = core.slice(2);
  } else if (core.startsWith('0')) {
    core = core.slice(1);
  }

  if (!core) return trimmed;

  if (mode === 'local_08') {
    return `0${core}`;
  }
  if (mode === 'intl_62') {
    return `62${core}`;
  }
  if (mode === 'intl_plus62') {
    return `+62${core}`;
  }
  return trimmed;
}

export function sanitizeBaseFileName(
  rawName: string,
  style: FileNameStyle,
  prefix = ''
): string {
  const combined = [prefix.trim(), rawName.trim()].filter(Boolean).join(' ');
  const cleaned = combined
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/[.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const fallback = cleaned || 'Dokumen_Tanpa_Nama';

  if (style === 'space') {
    return fallback;
  }
  if (style === 'upper_underscore') {
    return fallback.toUpperCase().replace(/\s+/g, '_');
  }
  // default: underscore
  return fallback.replace(/\s+/g, '_');
}

export function deduplicateBaseNames(
  entries: Array<{ id: string; baseName: string }>
): Record<string, string> {
  const seen = new Map<string, number>();
  const result: Record<string, string> = {};

  for (const entry of entries) {
    const key = entry.baseName.toLowerCase();
    const count = seen.get(key) ?? 0;
    seen.set(key, count + 1);
    result[entry.id] = count === 0 ? entry.baseName : `${entry.baseName}_${count + 1}`;
  }

  return result;
}

export function getAutoRecordFileName(
  record: ExtractedRecord,
  options: ExportOptions
): string {
  if (record.customFileName && record.customFileName.trim()) {
    return sanitizeBaseFileName(record.customFileName, options.fileNameStyle, '');
  }
  const formattedName = formatNama(record.nama, options.nameCase);
  return sanitizeBaseFileName(
    formattedName || `Halaman_${record.pageStart}`,
    options.fileNameStyle,
    options.fileNamePrefix
  );
}

export function buildDefaultSpreadsheetFileName(
  records: ExtractedRecord[],
  options: ExportOptions
): string {
  if (records.length === 0) {
    return sanitizeBaseFileName('Database_Kontak', options.fileNameStyle, options.fileNamePrefix);
  }
  if (records.length === 1) {
    return getAutoRecordFileName(records[0], options);
  }
  const firstName = formatNama(records[0].nama, options.nameCase) || 'Database';
  return sanitizeBaseFileName(
    `${firstName}_dan_${records.length - 1}_lainnya`,
    options.fileNameStyle,
    options.fileNamePrefix
  );
}

export function parsePageRangeExpression(expr: string, maxPages: number): number[] {
  const pages = new Set<number>();
  const parts = expr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [startStr, endStr] = part.split('-').map((s) => s.trim());
      const start = Math.max(1, Math.min(maxPages, Number(startStr)));
      const end = Math.max(1, Math.min(maxPages, Number(endStr)));
      if (Number.isFinite(start) && Number.isFinite(end)) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let p = lo; p <= hi; p++) {
          pages.add(p);
        }
      }
    } else {
      const num = Number(part);
      if (Number.isInteger(num) && num >= 1 && num <= maxPages) {
        pages.add(num);
      }
    }
  }

  return Array.from(pages).sort((a, b) => a - b);
}

export function formatPagesLabel(pages: number[]): string {
  if (pages.length === 0) return '-';
  if (pages.length === 1) return `Hal. ${pages[0]}`;
  const sorted = [...pages].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `Hal. ${ranges.join(', ')}`;
}
