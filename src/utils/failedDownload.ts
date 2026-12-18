import JSZip from 'jszip';
import { UploadedDocument } from '../types';
import { formatFileSize } from './formatters';
import { resolveDocumentBuffer } from './pdfTools';

function triggerDownloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function deduplicateFileName(rawName: string, usedNames: Set<string>): string {
  const cleanName = (rawName || 'dokumen_gagal').replace(/[\\/:*?"<>|]/g, '_');
  const lower = cleanName.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return cleanName;
  }

  const dotIdx = cleanName.lastIndexOf('.');
  const stem = dotIdx > 0 ? cleanName.slice(0, dotIdx) : cleanName;
  const ext = dotIdx > 0 ? cleanName.slice(dotIdx) : '';

  let counter = 2;
  while (usedNames.has(`${stem}_${counter}${ext}`.toLowerCase())) {
    counter++;
  }
  const unique = `${stem}_${counter}${ext}`;
  usedNames.add(unique.toLowerCase());
  return unique;
}

function escapeCsvCell(val: string): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function resolveOriginalBlob(doc: UploadedDocument): Promise<Blob | null> {
  if (doc.sourceFile instanceof Blob) {
    return doc.sourceFile;
  }
  const buf = await resolveDocumentBuffer(doc);
  if (buf) {
    return new Blob([buf], { type: doc.mimeType || 'application/octet-stream' });
  }
  return null;
}

/**
 * Download a single original document directly with its original filename.
 */
export async function downloadSingleOriginalDocument(doc: UploadedDocument): Promise<boolean> {
  const blob = await resolveOriginalBlob(doc);
  if (!blob) return false;
  triggerDownloadBlob(blob, doc.name || 'dokumen_gagal');
  return true;
}

/**
 * Download all failed (unreadable) documents:
 * - If only 1 file failed: downloads the original file directly.
 * - If multiple files failed: bundles all original files + a CSV report into a single .zip archive.
 */
export async function downloadFailedDocumentsBundle(
  failedDocs: UploadedDocument[]
): Promise<{ count: number; fileName: string; isZip: boolean }> {
  if (failedDocs.length === 0) {
    throw new Error('Tidak ada file gagal yang perlu diunduh.');
  }

  if (failedDocs.length === 1) {
    const doc = failedDocs[0];
    const ok = await downloadSingleOriginalDocument(doc);
    if (!ok) {
      throw new Error(`Isi file "${doc.name}" tidak lagi tersedia di memori browser.`);
    }
    return { count: 1, fileName: doc.name, isZip: false };
  }

  const zip = new JSZip();
  const usedNames = new Set<string>(['laporan_file_tidak_terbaca.csv']);
  const reportRows: string[] = ['No,Nama File,Ukuran,Alasan Tidak Terbaca'];

  let addedCount = 0;
  for (let i = 0; i < failedDocs.length; i++) {
    const doc = failedDocs[i];
    const blob = await resolveOriginalBlob(doc);
    const reason = doc.errorMessage || 'File tidak dapat dibaca';

    if (blob) {
      const uniqueName = deduplicateFileName(doc.name, usedNames);
      zip.file(uniqueName, blob);
      addedCount++;
      reportRows.push(
        [
          String(addedCount),
          escapeCsvCell(uniqueName),
          escapeCsvCell(formatFileSize(doc.size)),
          escapeCsvCell(reason),
        ].join(',')
      );
    } else {
      reportRows.push(
        [
          String(i + 1),
          escapeCsvCell(doc.name),
          escapeCsvCell(formatFileSize(doc.size)),
          escapeCsvCell(`${reason} (File asli tidak tersedia di browser)`),
        ].join(',')
      );
    }
  }

  if (addedCount === 0) {
    throw new Error('Tidak ada file asli yang tersedia di browser untuk diunduh.');
  }

  // Add UTF-8 BOM CSV summary of unreadable files
  zip.file('Laporan_File_Tidak_Terbaca.csv', '\uFEFF' + reportRows.join('\r\n'));

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });

  const now = new Date();
  const dateTag = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const zipName = `File_Gagal_Ekstrak_${addedCount}_file_${dateTag}.zip`;
  triggerDownloadBlob(zipBlob, zipName);

  return { count: addedCount, fileName: zipName, isZip: true };
}
