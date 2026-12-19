import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { UploadedDocument } from '../types';

try {
  if (pdfjsLib?.GlobalWorkerOptions && pdfWorkerUrl) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
} catch (workerErr) {
  console.warn('PDF worker initialization warning:', workerErr);
}

const pageRenderCache = new Map<string, string>();

export async function resolveDocumentBuffer(
  doc: UploadedDocument | undefined
): Promise<ArrayBuffer | null> {
  if (!doc) return null;
  if (doc.arrayBuffer) return doc.arrayBuffer;
  if (doc.sourceFile) {
    return doc.sourceFile.arrayBuffer();
  }
  if (doc.remoteUrl) {
    try {
      const res = await fetch(doc.remoteUrl);
      if (!res.ok) return null;
      return await res.arrayBuffer();
    } catch {
      return null;
    }
  }
  return null;
}

export async function getClientPdfPageCount(arrayBuffer: ArrayBuffer): Promise<number> {
  try {
    const doc = await PDFDocument.load(arrayBuffer.slice(0), { ignoreEncryption: true });
    return Math.max(1, doc.getPageCount());
  } catch {
    return 1;
  }
}

export async function renderPdfPageToDataUrl(
  cacheKeyPrefix: string,
  arrayBuffer: ArrayBuffer,
  pageNumber: number,
  scale = 0.65
): Promise<string> {
  const key = `${cacheKeyPrefix}:p${pageNumber}:s${scale}`;
  const cached = pageRenderCache.get(key);
  if (cached) return cached;

  // Always clone ArrayBuffer before passing to pdfjs worker so source bytes are never detached
  const dataCopy = new Uint8Array(arrayBuffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
  const pdf = await loadingTask.promise;

  try {
    const safePageNum = Math.max(1, Math.min(pdf.numPages, pageNumber));
    const page = await pdf.getPage(safePageNum);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas 2D context tidak tersedia.');
    }

    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    await page.render({
      canvasContext: context,
      viewport,
      canvas,
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    pageRenderCache.set(key, dataUrl);
    return dataUrl;
  } finally {
    await loadingTask.destroy();
  }
}

export async function renderAllPdfThumbnails(
  docId: string,
  arrayBuffer: ArrayBuffer,
  scale = 0.45
): Promise<string[]> {
  const dataCopy = new Uint8Array(arrayBuffer.slice(0));
  const loadingTask = pdfjsLib.getDocument({ data: dataCopy });
  const pdf = await loadingTask.promise;

  try {
    const urls: string[] = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const key = `${docId}:p${pageNum}:s${scale}`;
      const cached = pageRenderCache.get(key);
      if (cached) {
        urls.push(cached);
        continue;
      }

      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) {
        urls.push('');
        continue;
      }
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);

      await page.render({
        canvasContext: context,
        viewport,
        canvas,
      }).promise;

      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      pageRenderCache.set(key, dataUrl);
      urls.push(dataUrl);
    }
    return urls;
  } finally {
    await loadingTask.destroy();
  }
}

export async function buildSplitPdfBytes(
  sourceBuffer: ArrayBuffer,
  oneBasedPages: number[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(sourceBuffer.slice(0), { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const validZeroBased = oneBasedPages
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= total)
    .map((p) => p - 1);

  if (validZeroBased.length === 0) {
    throw new Error('Tidak ada halaman valid yang dipilih untuk dipisahkan.');
  }

  const outDoc = await PDFDocument.create();
  const copiedPages = await outDoc.copyPages(srcDoc, validZeroBased);
  for (const page of copiedPages) {
    outDoc.addPage(page);
  }
  return outDoc.save();
}

export function triggerUint8Download(bytes: Uint8Array, fileName: string, mimeType: string) {
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: mimeType,
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadSingleSplitPdf(
  sourceBuffer: ArrayBuffer,
  oneBasedPages: number[],
  baseFileName: string
): Promise<number> {
  const bytes = await buildSplitPdfBytes(sourceBuffer, oneBasedPages);
  const finalName = baseFileName.toLowerCase().endsWith('.pdf')
    ? baseFileName
    : `${baseFileName}.pdf`;
  triggerUint8Download(bytes, finalName, 'application/pdf');
  return bytes.byteLength;
}

export async function downloadBatchSplitPdfsAsZip(
  items: Array<{
    sourceBuffer: ArrayBuffer;
    pages: number[];
    fileName: string;
  }>,
  zipBaseName: string
): Promise<number> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const item of items) {
    const bytes = await buildSplitPdfBytes(item.sourceBuffer, item.pages);
    const cleanBase = item.fileName.replace(/\.pdf$/i, '').trim() || 'Dokumen';
    const key = cleanBase.toLowerCase();
    const count = usedNames.get(key) ?? 0;
    usedNames.set(key, count + 1);
    const uniqueName = count === 0 ? `${cleanBase}.pdf` : `${cleanBase}_${count + 1}.pdf`;
    zip.file(uniqueName, bytes);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const finalZipName = zipBaseName.toLowerCase().endsWith('.zip')
    ? zipBaseName
    : `${zipBaseName}.zip`;
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalZipName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return zipBlob.size;
}
