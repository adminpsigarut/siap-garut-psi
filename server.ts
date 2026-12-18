import "dotenv/config";
import crypto from "crypto";
import express from "express";
import fs from "fs";
import os from "os";
import path from "path";
import multer from "multer";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { GoogleGenAI } from "@google/genai";

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const tempUploadDir = path.join(os.tmpdir(), "dokumensheet-uploads");
if (!fs.existsSync(tempUploadDir)) {
  fs.mkdirSync(tempUploadDir, { recursive: true });
}

// Disk storage with no file size or file count limits
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, tempUploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").slice(0, 12);
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`);
    },
  }),
});

// Reuse a single GoogleGenAI instance for HTTP keep-alive socket pooling
let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(
      new Error("GEMINI_API_KEY belum tersedia. Periksa konfigurasi di panel Settings > Secrets."),
      { statusCode: 400, failureType: "config" }
    );
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAiClient;
}

// Shared adaptive rate-limit coordinator so concurrent bulk jobs never stampede on 429s
let rateLimitCooldownUntil = 0;

async function waitForRateLimitGate() {
  const waitMs = rateLimitCooldownUntil - Date.now();
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs + Math.floor(Math.random() * 250)));
  }
}

function triggerRateLimitCooldown(ms: number) {
  const target = Date.now() + ms;
  if (target > rateLimitCooldownUntil) {
    rateLimitCooldownUntil = target;
  }
}

// High-speed parallel helper with bounded concurrency
async function runParallelPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex++;
      results[current] = await worker(items[current], current);
    }
  }

  const count = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

function detectMimeType(fileName: string, providedMime: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".pdf") return "application/pdf";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (ext === ".xlsx") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (ext === ".xls") return "application/vnd.ms-excel";
  if (ext === ".csv") return "text/csv";
  if (ext === ".txt" || ext === ".md" || ext === ".json") return "text/plain";
  return providedMime || "application/octet-stream";
}

type FailureType = "unreadable" | "config" | "transient";

function classifyError(err: unknown): {
  status: number;
  message: string;
  failureType: FailureType;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const errObj = typeof err === "object" && err !== null ? (err as Record<string, unknown>) : {};
  const explicitType = errObj.failureType as FailureType | undefined;
  const statusMatch =
    (typeof errObj.status === "number" ? errObj.status : undefined) ||
    (typeof errObj.statusCode === "number" ? errObj.statusCode : undefined);

  if (
    explicitType === "config" ||
    raw.includes("API_KEY_INVALID") ||
    raw.includes("PERMISSION_DENIED") ||
    statusMatch === 403
  ) {
    return {
      status: 403,
      message:
        "API key Gemini tidak valid atau belum memiliki izin. Silakan periksa API key di panel Settings > Secrets.",
      failureType: "config",
    };
  }

  if (explicitType === "unreadable") {
    return {
      status: statusMatch || 422,
      message: raw || "File tidak dapat dibaca atau tidak mengandung data anggota yang terbaca.",
      failureType: "unreadable",
    };
  }

  // Gemini rejected the file bytes itself (corrupt PDF/image, password-protected, invalid argument)
  if (
    raw.includes("INVALID_ARGUMENT") ||
    raw.includes("Unable to process input image") ||
    raw.includes("The document has no pages") ||
    raw.includes("Request contains an invalid argument") ||
    raw.includes("Could not process PDF") ||
    raw.includes("Encrypted") ||
    raw.includes("corrupt") ||
    statusMatch === 415 ||
    statusMatch === 422
  ) {
    return {
      status: 422,
      message: "File rusak, terenkripsi, atau format dokumen tidak dapat dibaca.",
      failureType: "unreadable",
    };
  }

  if (
    raw.includes("RESOURCE_EXHAUSTED") ||
    raw.includes("429") ||
    raw.includes("503") ||
    raw.includes("502") ||
    raw.includes("504") ||
    raw.includes("UNAVAILABLE") ||
    raw.includes("DEADLINE_EXCEEDED") ||
    raw.includes("fetch failed") ||
    raw.includes("ECONNRESET") ||
    raw.includes("ETIMEDOUT") ||
    statusMatch === 429 ||
    statusMatch === 502 ||
    statusMatch === 503 ||
    statusMatch === 504
  ) {
    return {
      status: statusMatch === 429 ? 429 : 503,
      message: "Server ekstraksi sedang sibuk sementara, antrean akan otomatis diulang.",
      failureType: "transient",
    };
  }

  return {
    status: statusMatch && statusMatch >= 400 && statusMatch < 600 ? statusMatch : 500,
    message: raw || "Gangguan sementara saat memproses dokumen.",
    failureType: "transient",
  };
}

function trimAddressToRtRw(rawAddress: string): string {
  const normalized = rawAddress.replace(/\s+/g, " ").trim();
  if (!normalized) return "";

  const rtRwMatch = normalized.match(
    /^([\s\S]*?\brt\.?\s*\d{1,4}\s*(?:[/,-]?\s*rw\.?\s*\d{1,4}|\/\s*\d{1,4}))(?=$|[\s,;.(])/i
  );
  if (rtRwMatch?.[1]) {
    return rtRwMatch[1].replace(/[,;.\-\s]+$/, "").trim();
  }

  const adminBoundary = normalized.match(
    /^([\s\S]*?)(?:,|\s)+(?:kel\.?\/desa|desa\/kel\.?|kelurahan|kel\.|desa|kecamatan|kec\.|kabupaten|kab\.|kota|provinsi|prov\.)\b/i
  );
  if (adminBoundary?.[1]?.trim()) {
    return adminBoundary[1].replace(/[,;\-\s]+$/, "").trim();
  }

  return normalized.replace(/[,;\s]+$/, "").trim();
}

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    documentSummary: {
      type: "string",
      description: "Ringkasan 1 kalimat singkat dalam Bahasa Indonesia tentang jenis dokumen ini.",
    },
    records: {
      type: "array",
      description: "Daftar setiap data orang/anggota/kontak yang tertera di dokumen.",
      items: {
        type: "object",
        properties: {
          nama: {
            type: "string",
            description: "Nama lengkap sesuai dokumen, tanpa gelar berlebih kecuali tercantum, rapi.",
          },
          nik: {
            type: "string",
            description: "Nomor Induk Kependudukan (NIK KTP 16 digit) jika ada, kosongkan jika tidak ditemukan.",
          },
          nomorAnggota: {
            type: "string",
            description: "Nomor keanggotaan / nomor KTA / ID dokumen jika ada, kosongkan jika tidak ditemukan.",
          },
          alamat: {
            type: "string",
            description:
              "Alamat HANYA sampai RT dan RW saja (contoh: 'Perum grand view residence blok b no 12 rt. 02 rw. 19'). JANGAN menyertakan Kel./Desa, Kecamatan, Kabupaten/Kota, Provinsi, atau kode pos di kolom alamat ini.",
          },
          kecamatan: {
            type: "string",
            description:
              "Nama Kecamatan saja (tanpa kata 'Kec.' atau 'Kecamatan') yang diambil dari alamat/KTP dokumen. Kosongkan jika tidak tertera.",
          },
          desaKelurahan: {
            type: "string",
            description:
              "Nama Desa atau Kelurahan saja (tanpa kata 'Kel./Desa', 'Desa', atau 'Kelurahan') yang diambil dari alamat/KTP dokumen. Kosongkan jika tidak tertera.",
          },
          nomorTelepon: {
            type: "string",
            description: "Nomor telepon atau HP sesuai dokumen (hanya digit dan tanda + bila ada, tanpa spasi berlebih).",
          },
          email: {
            type: "string",
            description: "Alamat email jika ada, kosongkan jika tidak ditemukan.",
          },
          pageStart: {
            type: "integer",
            description: "Nomor halaman awal (1-indexed) tempat data orang ini dimulai.",
          },
          pageEnd: {
            type: "integer",
            description: "Nomor halaman akhir (1-indexed) tempat data orang ini berakhir.",
          },
        },
        required: [
          "nama",
          "nik",
          "nomorAnggota",
          "alamat",
          "kecamatan",
          "desaKelurahan",
          "nomorTelepon",
          "email",
          "pageStart",
          "pageEnd",
        ],
      },
    },
  },
  required: ["documentSummary", "records"],
};

const SYSTEM_INSTRUCTION =
  "Anda adalah spesialis ekstraksi data administrasi & OCR dokumen Indonesia berpresisi tinggi. " +
  "Tugas Anda adalah membaca formulir, surat pernyataan, KTP, Kartu Tanda Anggota (KTA), daftar anggota, tabel, atau dokumen scan lalu mengubahnya menjadi database rapi dengan kolom: Nama, NIK, Nomor Anggota, Alamat, Kecamatan, Desa/Kelurahan, Nomor Telepon, dan Email. " +
  "Aturan ketelitian: " +
  "1) Baca setiap huruf dan angka dengan sangat teliti, terutama NIK (16 digit), Nomor Anggota/KTA (termasuk huruf awalan seperti 'S' jika tertera), dan Nomor Telepon/HP. " +
  "2) Pada kolom alamat, isi HANYA bagian alamat sampai RT dan RW saja (Jalan/Perumahan/Kampung, Blok/No, RT/RW) — JANGAN ikutkan Kelurahan/Desa, Kecamatan, Kabupaten/Kota, atau Provinsi. Ekstrak nama Kecamatan (tanpa awalan Kec./Kecamatan) ke kolom kecamatan dan Desa/Kelurahan (tanpa awalan Kel./Desa) ke kolom desaKelurahan secara terpisah. " +
  "3) Jangan pernah mengarang data yang tidak ada di dokumen—jika field tidak tertera di dokumen, isi dengan string kosong \"\". Jika seluruh gambar/dokumen kosong, buram parah, atau tidak mengandung data identitas/kontak apa pun, kembalikan records: []. " +
  "4) Untuk dokumen PDF multi-halaman, pastikan pageStart dan pageEnd sangat akurat untuk pemisahan PDF per nama.";

type InputBlock =
  | { type: "text"; text: string }
  | { type: "document"; mime_type: string; data: string }
  | { type: "image"; mime_type: string; data: string };

async function callGeminiExtraction(
  ai: GoogleGenAI,
  inputBlocks: InputBlock[],
  model: "gemini-3.5-flash-lite" | "gemini-4-hydrogen",
  thinkingLevel: "minimal" | "low"
) {
  let lastError: unknown;
  const maxAttempts = 10;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await waitForRateLimitGate();
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: inputBlocks,
        generation_config: {
          thinking_level: thinkingLevel,
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: EXTRACTION_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error("EMPTY_MODEL_RESPONSE");
      }
      return JSON.parse(rawText);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);

      // Permanent config / API key errors — do not retry
      if (msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
        throw err;
      }

      // Permanent corrupt/unreadable input errors from Gemini — do not retry
      if (
        msg.includes("INVALID_ARGUMENT") ||
        msg.includes("Unable to process input image") ||
        msg.includes("The document has no pages") ||
        msg.includes("Could not process PDF")
      ) {
        throw Object.assign(
          new Error("File rusak, korup, atau tidak dapat dibaca oleh mesin OCR."),
          { statusCode: 422, failureType: "unreadable" }
        );
      }

      const isRateLimit = msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED");
      const isTransient =
        isRateLimit ||
        msg.includes("503") ||
        msg.includes("502") ||
        msg.includes("504") ||
        msg.includes("500") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("DEADLINE_EXCEEDED") ||
        msg.includes("fetch failed") ||
        msg.includes("ECONNRESET") ||
        msg.includes("ETIMEDOUT") ||
        msg.includes("socket hang up") ||
        msg.includes("EMPTY_MODEL_RESPONSE") ||
        err instanceof SyntaxError;

      if (!isTransient || attempt === maxAttempts - 1) {
        throw err;
      }

      const baseDelay = isRateLimit
        ? Math.min(18000, 1500 * Math.pow(1.65, attempt))
        : Math.min(12000, 600 * Math.pow(1.6, attempt));
      const jitter = Math.floor(Math.random() * 500);

      if (isRateLimit) {
        triggerRateLimitCooldown(Math.min(6000, 1200 + attempt * 700));
      }

      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
    }
  }
  throw lastError;
}

interface SanitizedRecord {
  nama: string;
  nik: string;
  nomorAnggota: string;
  alamat: string;
  kecamatan: string;
  desaKelurahan: string;
  nomorTelepon: string;
  email: string;
  pageStart: number;
  pageEnd: number;
}

function isUsableRecord(rec: SanitizedRecord): boolean {
  return Boolean(
    rec.nama ||
      rec.nik ||
      rec.nomorAnggota ||
      rec.nomorTelepon ||
      rec.email ||
      rec.alamat
  );
}

function mapRawRecords(rawList: unknown, maxPage: number, pageOffset = 0): SanitizedRecord[] {
  const arr = Array.isArray(rawList) ? rawList : [];
  return arr
    .map((rec: Record<string, unknown>) => {
      const localStart = Math.max(1, Math.min(maxPage, Number(rec.pageStart) || 1));
      const localEnd = Math.max(localStart, Math.min(maxPage, Number(rec.pageEnd) || localStart));
      return {
        nama: String(rec.nama ?? "").trim(),
        nik: String(rec.nik ?? "").trim(),
        nomorAnggota: String(rec.nomorAnggota ?? "").trim(),
        alamat: trimAddressToRtRw(String(rec.alamat ?? "")),
        kecamatan: String(rec.kecamatan ?? "")
          .replace(/^(kec\.?|kecamatan)\s+/i, "")
          .trim(),
        desaKelurahan: String(rec.desaKelurahan ?? "")
          .replace(/^(kel\.?\/desa|desa\/kel\.?|kel\.?|kelurahan|desa)\s+/i, "")
          .trim(),
        nomorTelepon: String(rec.nomorTelepon ?? "").trim(),
        email: String(rec.email ?? "").trim(),
        pageStart: localStart + pageOffset,
        pageEnd: localEnd + pageOffset,
      };
    })
    .filter(isUsableRecord);
}

/**
 * Two-stage speed + accuracy extraction:
 * 1) Fast pass using gemini-3.5-flash-lite with minimal thinking (blazing fast for clear documents).
 * 2) Automatic high-accuracy rescue pass using gemini-4-hydrogen (low thinking) ONLY when
 *    Stage 1 yields zero usable records or misses core identity fields on a visual document,
 *    ensuring blurry/skewed scans are still read accurately before ever marking unreadable.
 */
async function runHighSpeedAccurateExtraction(
  ai: GoogleGenAI,
  inputBlocks: InputBlock[],
  maxPage: number,
  pageOffset = 0,
  isVisualDoc = false
): Promise<{ documentSummary: string; records: SanitizedRecord[] }> {
  const fastParsed = await callGeminiExtraction(ai, inputBlocks, "gemini-3.5-flash-lite", "minimal");
  const fastRecords = mapRawRecords(fastParsed?.records, maxPage, pageOffset);

  const needsRescuePass =
    fastRecords.length === 0 ||
    (isVisualDoc &&
      fastRecords.every((r) => !r.nama && !r.nik && !r.nomorAnggota));

  if (!needsRescuePass) {
    return {
      documentSummary: String(fastParsed?.documentSummary ?? ""),
      records: fastRecords,
    };
  }

  // Stage 2: High-accuracy rescue pass with gemini-4-hydrogen before declaring unreadable
  try {
    const rescueParsed = await callGeminiExtraction(ai, inputBlocks, "gemini-4-hydrogen", "low");
    const rescueRecords = mapRawRecords(rescueParsed?.records, maxPage, pageOffset);
    if (rescueRecords.length > 0) {
      return {
        documentSummary: String(rescueParsed?.documentSummary ?? fastParsed?.documentSummary ?? ""),
        records: rescueRecords,
      };
    }
  } catch (rescueErr) {
    // If rescue fails due to config/unreadable, propagate; otherwise keep fast pass result
    const classified = classifyError(rescueErr);
    if (classified.failureType === "config" || classified.failureType === "unreadable") {
      throw rescueErr;
    }
  }

  return {
    documentSummary: String(fastParsed?.documentSummary ?? ""),
    records: fastRecords,
  };
}

interface ExtractionJobState {
  id: string;
  status: "processing" | "done" | "error";
  createdAt: number;
  finishedAt?: number;
  result?: {
    documentSummary: string;
    pageCount: number;
    extractedTextPreview?: string;
    records: SanitizedRecord[];
  };
  error?: string;
  errorStatus?: number;
  failureType?: FailureType;
}

const extractionJobs = new Map<string, ExtractionJobState>();

function cleanupOldJobs() {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, job] of extractionJobs.entries()) {
    if (job.status !== "processing" && (job.finishedAt ?? job.createdAt) < cutoff) {
      extractionJobs.delete(id);
    }
  }
}

async function processUploadedFile(file: Express.Multer.File) {
  const fileBuffer =
    file.buffer && file.buffer.length > 0
      ? file.buffer
      : file.path
        ? await fs.promises.readFile(file.path)
        : Buffer.alloc(0);

  const fileName = file.originalname || "dokumen";
  if (fileBuffer.length === 0) {
    throw Object.assign(
      new Error("File kosong (0 byte) sehingga tidak dapat dibaca."),
      { statusCode: 422, failureType: "unreadable" }
    );
  }

  const mimeType = detectMimeType(fileName, file.mimetype);
  const ext = path.extname(fileName).toLowerCase();
  const ai = getAiClient();

  let pageCount = 1;
  let extractedTextPreview = "";

  // 1) PDF Handling (with parallel multi-page chunking for > 8 pages)
  if (mimeType === "application/pdf") {
    let loadedPdf: PDFDocument | null = null;
    try {
      loadedPdf = await PDFDocument.load(fileBuffer, { ignoreEncryption: true });
      pageCount = Math.max(1, loadedPdf.getPageCount());
    } catch {
      // Quick signature check — if not even a valid PDF header, mark unreadable immediately
      const header = fileBuffer.subarray(0, 1024).toString("latin1");
      if (!header.includes("%PDF-")) {
        throw Object.assign(
          new Error("File PDF rusak atau bukan dokumen PDF yang valid."),
          { statusCode: 422, failureType: "unreadable" }
        );
      }
      pageCount = 1;
    }

    if (loadedPdf && pageCount > 8) {
      const chunkSize = 8;
      const chunkRanges: Array<{ startIdx: number; endIdx: number }> = [];
      for (let startIdx = 0; startIdx < pageCount; startIdx += chunkSize) {
        chunkRanges.push({
          startIdx,
          endIdx: Math.min(pageCount, startIdx + chunkSize),
        });
      }

      // Process up to 6 chunks of the same PDF in parallel for massive speedup
      const chunkResults = await runParallelPool(chunkRanges, 6, async ({ startIdx, endIdx }) => {
        const chunkLen = endIdx - startIdx;
        const chunkPdf = await PDFDocument.create();
        const pageIndices = Array.from({ length: chunkLen }, (_, i) => startIdx + i);
        const copiedPages = await chunkPdf.copyPages(loadedPdf!, pageIndices);
        for (const p of copiedPages) chunkPdf.addPage(p);
        const chunkBytes = await chunkPdf.save();

        const chunkBlocks: InputBlock[] = [
          {
            type: "document",
            mime_type: "application/pdf",
            data: Buffer.from(chunkBytes).toString("base64"),
          },
          {
            type: "text",
            text:
              `Ekstrak seluruh data orang/anggota dari potongan PDF "${fileName}" ini (tepat ${chunkLen} halaman, halaman 1 sampai ${chunkLen}). ` +
              `Pisahkan setiap orang berbeda menjadi 1 item record dan catat pageStart serta pageEnd (1 sampai ${chunkLen}). ` +
              `Pastikan Nama, NIK (16 digit), Nomor Anggota (termasuk awalan huruf bila ada), Alamat (HANYA sampai RT/RW saja), Kecamatan, Desa/Kelurahan, Nomor Telepon/HP, dan Email diekstrak dengan sangat akurat.`,
          },
        ];

        return runHighSpeedAccurateExtraction(ai, chunkBlocks, chunkLen, startIdx, true);
      });

      const allRecords = chunkResults.flatMap((r) => r.records);
      const firstSummary = chunkResults.find((r) => r.documentSummary)?.documentSummary || "";

      if (allRecords.length === 0) {
        throw Object.assign(
          new Error("Dokumen PDF tidak terbaca atau tidak mengandung data anggota (halaman kosong/buram)."),
          { statusCode: 422, failureType: "unreadable" }
        );
      }

      return {
        documentSummary:
          firstSummary || `Dokumen PDF "${fileName}" (${pageCount} halaman) berhasil diproses.`,
        pageCount,
        extractedTextPreview: undefined,
        records: allRecords,
      };
    }

    const pdfBlocks: InputBlock[] = [
      {
        type: "document",
        mime_type: "application/pdf",
        data: fileBuffer.toString("base64"),
      },
      {
        type: "text",
        text:
          `Ekstrak seluruh data orang/anggota dari file PDF "${fileName}" ini (tepat ${pageCount} halaman). ` +
          `Jika terdapat beberapa orang berbeda, pisahkan setiap orang menjadi 1 item record dan catat pageStart serta pageEnd (1 sampai ${pageCount}) secara akurat. ` +
          `Jika 1 orang mencakup beberapa halaman, gabungkan dalam 1 record dengan rentang halaman lengkap. ` +
          `Pastikan Nama, NIK (16 digit), Nomor Anggota (termasuk awalan huruf seperti 'S' pada KTA bila ada), Alamat (HANYA sampai RT/RW saja), Kecamatan, Desa/Kelurahan, Nomor Telepon/HP, dan Email diekstrak dengan akurasi maksimal.`,
      },
    ];

    const res = await runHighSpeedAccurateExtraction(ai, pdfBlocks, pageCount, 0, true);
    if (res.records.length === 0) {
      throw Object.assign(
        new Error("File PDF tidak terbaca atau tidak mengandung data anggota (kosong/hasil scan terlalu buram)."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }

    return {
      documentSummary: res.documentSummary || `Dokumen ${fileName} berhasil diproses.`,
      pageCount,
      extractedTextPreview: undefined,
      records: res.records,
    };
  }

  // 2) Image Handling
  if (mimeType.startsWith("image/")) {
    const imgBlocks: InputBlock[] = [
      {
        type: "image",
        mime_type: mimeType,
        data: fileBuffer.toString("base64"),
      },
      {
        type: "text",
        text:
          `Ekstrak seluruh data Nama, NIK, Nomor Anggota (termasuk awalan huruf bila ada), Alamat (HANYA sampai RT/RW saja), Kecamatan, Desa/Kelurahan, Nomor Telepon/HP, dan Email dari gambar dokumen "${fileName}" ini. ` +
          `Tetapkan pageStart = 1 dan pageEnd = 1.`,
      },
    ];

    const res = await runHighSpeedAccurateExtraction(ai, imgBlocks, 1, 0, true);
    if (res.records.length === 0) {
      throw Object.assign(
        new Error("Gambar tidak terbaca atau tidak mengandung data identitas/anggota yang jelas."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }

    return {
      documentSummary: res.documentSummary || `Gambar ${fileName} berhasil diproses.`,
      pageCount: 1,
      extractedTextPreview: undefined,
      records: res.records,
    };
  }

  // 3) Word (.docx), Spreadsheet (.xlsx/.xls/.csv), and Plain Text Handling
  let rawText = "";
  let sourceKindLabel = "dokumen";

  if (ext === ".docx") {
    sourceKindLabel = "dokumen Word";
    try {
      const result = await mammoth.extractRawText({ buffer: fileBuffer });
      rawText = result.value.trim();
    } catch {
      throw Object.assign(
        new Error("File Word (.docx) rusak atau tidak dapat dibuka."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }
    if (!rawText) {
      throw Object.assign(
        new Error("File Word (.docx) kosong atau tidak mengandung teks yang dapat dibaca."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }
  } else if (ext === ".xlsx" || ext === ".xls" || ext === ".csv") {
    sourceKindLabel = "file spreadsheet";
    try {
      const workbook = XLSX.read(fileBuffer, { type: "buffer" });
      const sheetChunks: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const csv = XLSX.utils.sheet_to_csv(sheet);
        if (csv.trim()) {
          sheetChunks.push(`--- Sheet: ${sheetName} ---\n${csv}`);
        }
      }
      rawText = sheetChunks.join("\n\n").trim();
    } catch {
      throw Object.assign(
        new Error("File spreadsheet rusak atau formatnya tidak dapat dibaca."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }
    if (!rawText) {
      throw Object.assign(
        new Error("File spreadsheet kosong atau tidak memiliki data yang dapat dibaca."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }
  } else if (ext === ".txt" || ext === ".md" || ext === ".json" || mimeType.startsWith("text/")) {
    sourceKindLabel = "file teks";
    rawText = fileBuffer.toString("utf-8").trim();
    if (!rawText) {
      throw Object.assign(
        new Error("File teks kosong sehingga tidak ada data yang dapat dibaca."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }
  } else {
    throw Object.assign(
      new Error(
        `Format file "${ext || mimeType}" tidak didukung atau tidak dapat dibaca. Gunakan PDF, JPG, PNG, WEBP, DOCX, XLSX, XLS, CSV, atau TXT.`
      ),
      { statusCode: 415, failureType: "unreadable" }
    );
  }

  extractedTextPreview = rawText.slice(0, 4000);

  // Split huge text/spreadsheet files into parallel chunks so large tables extract super fast without output truncation
  const lines = rawText.split(/\r?\n/);
  const MAX_LINES_PER_CHUNK = 120;

  if (lines.length > MAX_LINES_PER_CHUNK) {
    const headerHint = lines.slice(0, 3).join("\n");
    const chunks: string[] = [];
    for (let i = 0; i < lines.length; i += MAX_LINES_PER_CHUNK) {
      const slice = lines.slice(i, i + MAX_LINES_PER_CHUNK).join("\n").trim();
      if (!slice) continue;
      chunks.push(i === 0 ? slice : `${headerHint}\n${slice}`);
    }

    const chunkResults = await runParallelPool(chunks, 6, async (chunkText) => {
      const blocks: InputBlock[] = [
        {
          type: "text",
          text:
            `Berikut adalah bagian data dari ${sourceKindLabel} "${fileName}":\n\n${chunkText.slice(0, 60000)}\n\n` +
            `Normalisasikan setiap baris orang/anggota menjadi data terstruktur dengan kolom Nama, NIK, Nomor Anggota, Alamat (HANYA sampai RT/RW saja), Kecamatan, Desa/Kelurahan, Nomor Telepon/HP, dan Email. Abaikan baris header atau baris kosong. Tetapkan pageStart = 1 dan pageEnd = 1.`,
        },
      ];
      return runHighSpeedAccurateExtraction(ai, blocks, 1, 0, false);
    });

    const allRecords = chunkResults.flatMap((r) => r.records);
    const firstSummary = chunkResults.find((r) => r.documentSummary)?.documentSummary || "";
    if (allRecords.length === 0) {
      throw Object.assign(
        new Error("File tidak mengandung data anggota/kontak yang dapat dibaca."),
        { statusCode: 422, failureType: "unreadable" }
      );
    }

    return {
      documentSummary: firstSummary || `Dokumen ${fileName} berhasil diproses.`,
      pageCount: 1,
      extractedTextPreview,
      records: allRecords,
    };
  }

  const textBlocks: InputBlock[] = [
    {
      type: "text",
      text:
        `Berikut adalah isi dari ${sourceKindLabel} "${fileName}":\n\n${rawText.slice(0, 120000)}\n\n` +
        `Ekstrak dan normalisasikan semua data Nama, NIK, Nomor Anggota, Alamat (HANYA sampai RT/RW saja), Kecamatan, Desa/Kelurahan, Nomor Telepon/HP, dan Email secara rapi dan akurat. Abaikan baris header atau baris kosong. Tetapkan pageStart = 1 dan pageEnd = 1.`,
    },
  ];

  const res = await runHighSpeedAccurateExtraction(ai, textBlocks, 1, 0, false);
  if (res.records.length === 0) {
    throw Object.assign(
      new Error("File tidak mengandung data anggota/kontak yang dapat dibaca."),
      { statusCode: 422, failureType: "unreadable" }
    );
  }

  return {
    documentSummary: res.documentSummary || `Dokumen ${fileName} berhasil diproses.`,
    pageCount: 1,
    extractedTextPreview,
    records: res.records,
  };
}

async function cleanupTempFile(file?: Express.Multer.File) {
  if (file?.path) {
    await fs.promises.unlink(file.path).catch(() => {});
  }
}

// ---------- Persistent Public Verification & Paired KTP+SPA Storage ----------

const publicDataRoot = path.resolve(process.cwd(), "data", "public-submissions");
const publicIndexPath = path.join(publicDataRoot, "index.json");
const publicSettingsPath = path.join(publicDataRoot, "settings.json");

if (!fs.existsSync(publicDataRoot)) {
  fs.mkdirSync(publicDataRoot, { recursive: true });
}

const ALLOWED_DOC_EXTS = new Set([".pdf", ".jpg", ".jpeg", ".png", ".webp"]);
const ALLOWED_VIDEO_EXTS = new Set([".mp4", ".mov", ".webm", ".mkv", ".avi", ".m4v", ".3gp"]);
const SAFE_SUBMISSION_ID_RE = /^[a-zA-Z0-9_-]{6,64}$/;

interface StoredAttachmentMeta {
  storedName: string;
  originalName: string;
  mimeType: string;
  size: number;
}

interface PublicSubmissionEntry {
  id: string;
  source: "public_link" | "admin_ktp_spa";
  createdAt: number;
  documentSummary: string;
  record: SanitizedRecord;
  ktp?: StoredAttachmentMeta;
  spa?: StoredAttachmentMeta;
  video?: StoredAttachmentMeta;
}

interface PublicPortalSettings {
  enabled: boolean;
  title: string;
  description: string;
}

const DEFAULT_PUBLIC_SETTINGS: PublicPortalSettings = {
  enabled: true,
  title: "Verifasi Anggota PSI Kabupaten Garut",
  description:
    "Unggah foto/PDF KTP, Surat Pernyataan Anggota (SPA), dan Video Verifikasi Anda. Data akan otomatis masuk ke sistem verifikasi anggota PSI Kabupaten Garut.",
};

function resolveConfinedPath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw Object.assign(new Error("Akses path file tidak valid."), { statusCode: 400 });
  }
  return resolvedTarget;
}

function getSafeExt(fileName: string, mimeType: string, allowed: Set<string>, fallbackExt: string): string {
  const ext = path.extname(fileName || "").toLowerCase();
  if (allowed.has(ext)) return ext;
  if (mimeType === "application/pdf" && allowed.has(".pdf")) return ".pdf";
  if (mimeType === "image/png" && allowed.has(".png")) return ".png";
  if (mimeType === "image/jpeg" && allowed.has(".jpg")) return ".jpg";
  if (mimeType === "image/webp" && allowed.has(".webp")) return ".webp";
  if (mimeType === "video/mp4" && allowed.has(".mp4")) return ".mp4";
  if (mimeType === "video/webm" && allowed.has(".webm")) return ".webm";
  if (mimeType === "video/quicktime" && allowed.has(".mov")) return ".mov";
  return fallbackExt;
}

function detectVideoMime(ext: string, fallback: string): string {
  if (ext === ".mp4" || ext === ".m4v") return "video/mp4";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".mkv") return "video/x-matroska";
  if (ext === ".avi") return "video/x-msvideo";
  if (ext === ".3gp") return "video/3gpp";
  return fallback && fallback.startsWith("video/") ? fallback : "video/mp4";
}

async function readPublicSettings(): Promise<PublicPortalSettings> {
  try {
    const raw = await fs.promises.readFile(publicSettingsPath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<PublicPortalSettings>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_PUBLIC_SETTINGS.enabled,
      title:
        typeof parsed.title === "string" && parsed.title.trim()
          ? parsed.title.trim().slice(0, 120)
          : DEFAULT_PUBLIC_SETTINGS.title,
      description:
        typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim().slice(0, 500)
          : DEFAULT_PUBLIC_SETTINGS.description,
    };
  } catch {
    return { ...DEFAULT_PUBLIC_SETTINGS };
  }
}

async function writePublicSettings(next: PublicPortalSettings): Promise<void> {
  const tmpPath = `${publicSettingsPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.promises.writeFile(tmpPath, JSON.stringify(next, null, 2), "utf-8");
  await fs.promises.rename(tmpPath, publicSettingsPath);
}

let submissionWriteLock: Promise<void> = Promise.resolve();

async function readPublicSubmissions(): Promise<PublicSubmissionEntry[]> {
  try {
    const raw = await fs.promises.readFile(publicIndexPath, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PublicSubmissionEntry[]) : [];
  } catch {
    return [];
  }
}

async function mutatePublicSubmissions(
  mutator: (list: PublicSubmissionEntry[]) => PublicSubmissionEntry[]
): Promise<PublicSubmissionEntry[]> {
  let result: PublicSubmissionEntry[] = [];
  const nextOp = submissionWriteLock.then(async () => {
    const current = await readPublicSubmissions();
    result = mutator(current);
    const tmpPath = `${publicIndexPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(result, null, 2), "utf-8");
    await fs.promises.rename(tmpPath, publicIndexPath);
  });
  submissionWriteLock = nextOp.catch(() => {});
  await nextOp;
  return result;
}

async function persistUploadedAttachment(
  submissionDir: string,
  kind: "ktp" | "spa" | "video",
  file: Express.Multer.File
): Promise<StoredAttachmentMeta> {
  const allowed = kind === "video" ? ALLOWED_VIDEO_EXTS : ALLOWED_DOC_EXTS;
  const fallbackExt = kind === "video" ? ".mp4" : ".pdf";
  const safeExt = getSafeExt(file.originalname || "", file.mimetype || "", allowed, fallbackExt);
  const storedName = `${kind}${safeExt}`;
  const targetPath = resolveConfinedPath(submissionDir, storedName);

  if (file.path) {
    await fs.promises.copyFile(file.path, targetPath);
  } else if (file.buffer) {
    await fs.promises.writeFile(targetPath, file.buffer);
  }

  const stat = await fs.promises.stat(targetPath);
  const mimeType =
    kind === "video"
      ? detectVideoMime(safeExt, file.mimetype)
      : detectMimeType(storedName, file.mimetype);

  return {
    storedName,
    originalName: path.basename(file.originalname || storedName).slice(0, 180),
    mimeType,
    size: stat.size,
  };
}

function serializeSubmissionForClient(entry: PublicSubmissionEntry) {
  const baseUrl = `/api/public/submissions/${encodeURIComponent(entry.id)}/file`;
  return {
    id: entry.id,
    source: entry.source,
    createdAt: entry.createdAt,
    documentSummary: entry.documentSummary,
    record: entry.record,
    ktp: entry.ktp
      ? {
          name: entry.ktp.originalName,
          mimeType: entry.ktp.mimeType,
          size: entry.ktp.size,
          url: `${baseUrl}/ktp`,
        }
      : undefined,
    spa: entry.spa
      ? {
          name: entry.spa.originalName,
          mimeType: entry.spa.mimeType,
          size: entry.spa.size,
          url: `${baseUrl}/spa`,
        }
      : undefined,
    video: entry.video
      ? {
          name: entry.video.originalName,
          mimeType: entry.video.mimeType,
          size: entry.video.size,
          url: `${baseUrl}/video`,
        }
      : undefined,
  };
}

async function buildMediaBlockForFile(
  file: Express.Multer.File,
  label: string
): Promise<{ block: InputBlock; pageCount: number }> {
  const buf =
    file.buffer && file.buffer.length > 0
      ? file.buffer
      : file.path
        ? await fs.promises.readFile(file.path)
        : Buffer.alloc(0);

  if (buf.length === 0) {
    throw Object.assign(
      new Error(`File ${label} kosong (0 byte) sehingga tidak dapat dibaca.`),
      { statusCode: 422, failureType: "unreadable" }
    );
  }

  const mimeType = detectMimeType(file.originalname || label, file.mimetype);
  if (mimeType === "application/pdf") {
    let pageCount = 1;
    try {
      const pdfDoc = await PDFDocument.load(buf, { ignoreEncryption: true });
      pageCount = Math.max(1, pdfDoc.getPageCount());
    } catch {
      const header = buf.subarray(0, 1024).toString("latin1");
      if (!header.includes("%PDF-")) {
        throw Object.assign(
          new Error(`File ${label} bukan dokumen PDF yang valid atau rusak.`),
          { statusCode: 422, failureType: "unreadable" }
        );
      }
    }
    return {
      block: {
        type: "document",
        mime_type: "application/pdf",
        data: buf.toString("base64"),
      },
      pageCount,
    };
  }

  if (mimeType.startsWith("image/")) {
    return {
      block: {
        type: "image",
        mime_type: mimeType,
        data: buf.toString("base64"),
      },
      pageCount: 1,
    };
  }

  throw Object.assign(
    new Error(`Format file ${label} harus berupa PDF atau gambar (JPG, PNG, WEBP).`),
    { statusCode: 415, failureType: "unreadable" }
  );
}

/**
 * Extracts and merges 1 member record from paired KTP + SPA files in a single multimodal call
 * so KTP supplies NIK/Nama/Alamat RT-RW/Kecamatan/Desa and SPA supplies ID Anggota/Telepon/Email.
 */
async function processKtpSpaPair(
  ktpFile?: Express.Multer.File,
  spaFile?: Express.Multer.File
): Promise<{
  documentSummary: string;
  pageCount: number;
  record: SanitizedRecord;
}> {
  if (!ktpFile && !spaFile) {
    throw Object.assign(
      new Error("Minimal unggah file KTP atau SPA untuk diekstrak."),
      { statusCode: 400, failureType: "unreadable" }
    );
  }

  const ai = getAiClient();
  const blocks: InputBlock[] = [];
  let spaPageCount = 1;

  if (ktpFile) {
    const ktpPart = await buildMediaBlockForFile(ktpFile, "KTP");
    blocks.push({ type: "text", text: "Dokumen 1 — KTP Anggota:" });
    blocks.push(ktpPart.block);
  }

  if (spaFile) {
    const spaPart = await buildMediaBlockForFile(spaFile, "SPA");
    spaPageCount = spaPart.pageCount;
    blocks.push({ type: "text", text: "Dokumen 2 — Surat Pernyataan Anggota (SPA):" });
    blocks.push(spaPart.block);
  }

  blocks.push({
    type: "text",
    text:
      "Gabungkan informasi dari KTP dan/atau SPA milik 1 orang anggota ini menjadi TEPAT 1 record terstruktur yang paling lengkap dan akurat. " +
      "Prioritaskan NIK (16 digit), Nama, Alamat (HANYA sampai RT dan RW saja), Kecamatan, dan Desa/Kelurahan dari KTP & SPA (cocokkan agar nol salah baca), " +
      "serta ambil Nomor Anggota/ID Anggota (termasuk awalan huruf seperti 'S' pada KTA), Nomor Telepon/HP, dan Email dari SPA. " +
      `Tetapkan pageStart = 1 dan pageEnd = ${spaPageCount}.`,
  });

  const res = await runHighSpeedAccurateExtraction(ai, blocks, spaPageCount, 0, true);
  if (res.records.length === 0) {
    throw Object.assign(
      new Error("Dokumen KTP/SPA tidak terbaca atau terlalu buram untuk diekstrak."),
      { statusCode: 422, failureType: "unreadable" }
    );
  }

  // Merge multiple partial records into one consolidated member record if the model returned 2 items (1 from KTP, 1 from SPA)
  const merged = res.records.reduce<SanitizedRecord>(
    (acc, cur) => ({
      nama: acc.nama || cur.nama,
      nik: acc.nik || cur.nik,
      nomorAnggota: acc.nomorAnggota || cur.nomorAnggota,
      alamat: acc.alamat || cur.alamat,
      kecamatan: acc.kecamatan || cur.kecamatan,
      desaKelurahan: acc.desaKelurahan || cur.desaKelurahan,
      nomorTelepon: acc.nomorTelepon || cur.nomorTelepon,
      email: acc.email || cur.email,
      pageStart: 1,
      pageEnd: spaPageCount,
    }),
    {
      nama: "",
      nik: "",
      nomorAnggota: "",
      alamat: "",
      kecamatan: "",
      desaKelurahan: "",
      nomorTelepon: "",
      email: "",
      pageStart: 1,
      pageEnd: spaPageCount,
    }
  );

  return {
    documentSummary:
      res.documentSummary || "Hasil ekstraksi gabungan dokumen KTP & SPA anggota.",
    pageCount: spaPageCount,
    record: merged,
  };
}

function serializeJobState(job: ExtractionJobState) {
  if (job.status === "processing") {
    return { jobId: job.id, status: "processing" as const };
  }
  if (job.status === "error") {
    return {
      jobId: job.id,
      status: "error" as const,
      error: job.error || "File tidak dapat dibaca.",
      failureType: job.failureType || "unreadable",
      errorStatus: job.errorStatus || 422,
    };
  }
  return {
    jobId: job.id,
    status: "done" as const,
    result: job.result,
  };
}

// ---------- Server-Side Authentication, RBAC (Admin & Ketua) & Account Storage ----------

type UserRole = "admin" | "ketua";

interface StoredAuthUser {
  id: string;
  username: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  jabatan: string;
  email: string;
  phone: string;
  organisasi: string;
  active: boolean;
  isDefaultPassword?: boolean;
  tokenVersion: number;
  createdAt: number;
  updatedAt: number;
  lastLoginAt?: number;
}

interface AuthenticatedRequest extends express.Request {
  authUser?: StoredAuthUser;
}

const authDataRoot = path.resolve(process.cwd(), "data", "auth");
const authUsersPath = path.join(authDataRoot, "users.json");
if (!fs.existsSync(authDataRoot)) {
  fs.mkdirSync(authDataRoot, { recursive: true });
}

// Signing secret from environment with cryptographically random in-memory fallback
const AUTH_SESSION_SECRET =
  process.env.AUTH_SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const AUTH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SAFE_USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, "hex");
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function signAuthToken(user: StoredAuthUser): string {
  const payload = {
    uid: user.id,
    role: user.role,
    tv: user.tokenVersion,
    iat: Date.now(),
    exp: Date.now() + AUTH_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", AUTH_SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyAuthToken(
  token: string
): { uid: string; role: UserRole; tv: number; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac("sha256", AUTH_SESSION_SECRET)
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as {
      uid?: unknown;
      role?: unknown;
      tv?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.uid !== "string" ||
      (parsed.role !== "admin" && parsed.role !== "ketua") ||
      typeof parsed.tv !== "number" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return { uid: parsed.uid, role: parsed.role, tv: parsed.tv, exp: parsed.exp };
  } catch {
    return null;
  }
}

function serializeAuthUser(user: StoredAuthUser) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    fullName: user.fullName,
    jabatan: user.jabatan,
    email: user.email,
    phone: user.phone,
    organisasi: user.organisasi,
    active: user.active,
    isDefaultPassword: Boolean(user.isDefaultPassword),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

let authWriteLock: Promise<void> = Promise.resolve();

async function ensureAuthUsersFile(): Promise<StoredAuthUser[]> {
  try {
    const raw = await fs.promises.readFile(authUsersPath, "utf-8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as StoredAuthUser[];
    }
  } catch {
    // Bootstrap default admin account on first run
  }

  const now = Date.now();
  const initialPassword =
    (process.env.ADMIN_DEFAULT_PASSWORD && process.env.ADMIN_DEFAULT_PASSWORD.trim()) ||
    "admin123";
  const defaultAdmin: StoredAuthUser = {
    id: "usr-admin-default",
    username: "admin",
    passwordHash: hashPassword(initialPassword),
    role: "admin",
    fullName: "Admin DPD PSI Garut",
    jabatan: "Administrator Utama",
    email: "admin.psigarut@gmail.com",
    phone: "",
    organisasi: "DPD PSI Kabupaten Garut",
    active: true,
    isDefaultPassword: !process.env.ADMIN_DEFAULT_PASSWORD,
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  const tmpPath = `${authUsersPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  await fs.promises.writeFile(tmpPath, JSON.stringify([defaultAdmin], null, 2), "utf-8");
  await fs.promises.rename(tmpPath, authUsersPath);
  return [defaultAdmin];
}

async function mutateAuthUsers<T>(
  mutator: (users: StoredAuthUser[]) => { users: StoredAuthUser[]; result: T }
): Promise<T> {
  let output!: T;
  const nextOp = authWriteLock.then(async () => {
    const current = await ensureAuthUsersFile();
    const mutated = mutator(current);
    output = mutated.result;
    const tmpPath = `${authUsersPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(mutated.users, null, 2), "utf-8");
    await fs.promises.rename(tmpPath, authUsersPath);
  });
  authWriteLock = nextOp.catch(() => {});
  await nextOp;
  return output;
}

// Lightweight in-memory brute-force rate limiter for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getLoginRateKey(req: express.Request, username: string): string {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  return `${ip}::${username.toLowerCase()}`;
}

function isLoginRateLimited(key: string): boolean {
  const entry = loginAttempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= 10;
}

function recordLoginFailure(key: string) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

async function extractAuthenticatedUser(req: express.Request): Promise<StoredAuthUser | null> {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  const verified = verifyAuthToken(token);
  if (!verified) return null;
  const users = await ensureAuthUsersFile();
  const user = users.find((u) => u.id === verified.uid);
  if (!user || !user.active || user.tokenVersion !== verified.tv) return null;
  return user;
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const user = await extractAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: "Sesi berakhir atau belum login. Silakan masuk kembali." });
    return;
  }
  req.authUser = user;
  next();
}

async function requireAdmin(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  const user = await extractAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: "Sesi berakhir atau belum login. Silakan masuk kembali." });
    return;
  }
  if (user.role !== "admin") {
    res.status(403).json({
      error: "Akses ditolak. Akun Ketua hanya memiliki izin melihat data (read-only).",
    });
    return;
  }
  req.authUser = user;
  next();
}

async function startServer() {
  await ensureAuthUsersFile();

  const app = express();
  app.use(express.json({ limit: "500mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Supabase Storage Evidence URL Endpoint (Forward to serverless handler)
  app.all("/api/evidence-url", async (req, res) => {
    try {
      const handlerModule = await import("./api/evidence-url.ts");
      await handlerModule.default(req, res);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || "Gagal memproses evidence-url." });
    }
  });

  // ---------- Authentication & Account Management Routes ----------

  app.post("/api/auth/login", async (req, res) => {
    const body = (req.body || {}) as { username?: unknown; password?: unknown };
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) {
      res.status(400).json({ error: "Username dan password wajib diisi." });
      return;
    }

    const rateKey = getLoginRateKey(req, username);
    if (isLoginRateLimited(rateKey)) {
      res.status(429).json({
        error: "Terlalu banyak percobaan login gagal. Coba lagi dalam beberapa menit.",
      });
      return;
    }

    const users = await ensureAuthUsersFile();
    const matched = users.find((u) => u.username.toLowerCase() === username.toLowerCase());

    if (!matched || !verifyPassword(password, matched.passwordHash)) {
      recordLoginFailure(rateKey);
      res.status(401).json({ error: "Username atau password salah." });
      return;
    }

    if (!matched.active) {
      res.status(403).json({
        error: "Akun ini sedang dinonaktifkan oleh Admin.",
      });
      return;
    }

    loginAttempts.delete(rateKey);
    const updatedUser = await mutateAuthUsers((list) => {
      const next = list.map((u) =>
        u.id === matched.id ? { ...u, lastLoginAt: Date.now() } : u
      );
      const found = next.find((u) => u.id === matched.id) || matched;
      return { users: next, result: found };
    });

    const token = signAuthToken(updatedUser);
    res.json({
      ok: true,
      token,
      user: serializeAuthUser(updatedUser),
    });
  });

  app.get("/api/auth/me", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: serializeAuthUser(req.authUser!) });
  });

  app.post("/api/auth/logout", requireAuth, async (req: AuthenticatedRequest, res) => {
    const uid = req.authUser!.id;
    await mutateAuthUsers((list) => ({
      users: list.map((u) => (u.id === uid ? { ...u, tokenVersion: u.tokenVersion + 1 } : u)),
      result: true,
    }));
    res.json({ ok: true });
  });

  // Admin Profil Admin update (details + optional password change)
  app.put("/api/auth/profile", requireAdmin, async (req: AuthenticatedRequest, res) => {
    const authUser = req.authUser!;
    const body = (req.body || {}) as {
      username?: unknown;
      fullName?: unknown;
      jabatan?: unknown;
      email?: unknown;
      phone?: unknown;
      organisasi?: unknown;
      currentPassword?: unknown;
      newPassword?: unknown;
    };

    const nextUsername =
      typeof body.username === "string" && body.username.trim()
        ? body.username.trim()
        : authUser.username;

    if (!SAFE_USERNAME_RE.test(nextUsername)) {
      res.status(400).json({
        error: "Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).",
      });
      return;
    }

    const fullName =
      typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : authUser.fullName;
    const jabatan =
      typeof body.jabatan === "string" ? body.jabatan.trim().slice(0, 120) : authUser.jabatan;
    const email =
      typeof body.email === "string" ? body.email.trim().slice(0, 120) : authUser.email;
    const phone =
      typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : authUser.phone;
    const organisasi =
      typeof body.organisasi === "string"
        ? body.organisasi.trim().slice(0, 140)
        : authUser.organisasi;

    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";

    let nextPasswordHash = authUser.passwordHash;
    let nextTokenVersion = authUser.tokenVersion;
    let nextIsDefaultPassword = authUser.isDefaultPassword;

    if (newPassword.length > 0) {
      if (newPassword.length < 6) {
        res.status(400).json({ error: "Password baru minimal 6 karakter." });
        return;
      }
      if (!verifyPassword(currentPassword, authUser.passwordHash)) {
        res.status(400).json({ error: "Password saat ini tidak sesuai." });
        return;
      }
      nextPasswordHash = hashPassword(newPassword);
      nextTokenVersion += 1;
      nextIsDefaultPassword = false;
    }

    try {
      const updated = await mutateAuthUsers((list) => {
        const dup = list.find(
          (u) =>
            u.id !== authUser.id && u.username.toLowerCase() === nextUsername.toLowerCase()
        );
        if (dup) {
          throw Object.assign(new Error("Username sudah digunakan oleh akun lain."), {
            statusCode: 409,
          });
        }
        const nextList = list.map((u) =>
          u.id === authUser.id
            ? {
                ...u,
                username: nextUsername,
                fullName: fullName || u.fullName,
                jabatan,
                email,
                phone,
                organisasi,
                passwordHash: nextPasswordHash,
                tokenVersion: nextTokenVersion,
                isDefaultPassword: nextIsDefaultPassword,
                updatedAt: Date.now(),
              }
            : u
        );
        const found = nextList.find((u) => u.id === authUser.id)!;
        return { users: nextList, result: found };
      });

      const token = signAuthToken(updated);
      res.json({ ok: true, token, user: serializeAuthUser(updated) });
    } catch (err) {
      const classified = classifyError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  // Admin-only: List all WebApp accounts (Akses sub-menu)
  app.get("/api/auth/users", requireAdmin, async (_req, res) => {
    const users = await ensureAuthUsersFile();
    res.json({ users: users.map(serializeAuthUser) });
  });

  // Admin-only: Create new account (e.g. Ketua read-only or Admin)
  app.post("/api/auth/users", requireAdmin, async (req, res) => {
    const body = (req.body || {}) as {
      username?: unknown;
      password?: unknown;
      role?: unknown;
      fullName?: unknown;
      jabatan?: unknown;
      email?: unknown;
      phone?: unknown;
      organisasi?: unknown;
    };

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const role: UserRole = body.role === "admin" ? "admin" : "ketua";
    const fullName = typeof body.fullName === "string" ? body.fullName.trim().slice(0, 120) : "";
    const jabatan =
      typeof body.jabatan === "string" && body.jabatan.trim()
        ? body.jabatan.trim().slice(0, 120)
        : role === "ketua"
          ? "Ketua"
          : "Administrator";
    const email = typeof body.email === "string" ? body.email.trim().slice(0, 120) : "";
    const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : "";
    const organisasi =
      typeof body.organisasi === "string" && body.organisasi.trim()
        ? body.organisasi.trim().slice(0, 140)
        : "DPD PSI Kabupaten Garut";

    if (!SAFE_USERNAME_RE.test(username)) {
      res.status(400).json({
        error: "Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).",
      });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: "Password akun minimal 6 karakter." });
      return;
    }
    if (!fullName) {
      res.status(400).json({ error: "Nama lengkap akun wajib diisi." });
      return;
    }

    try {
      const created = await mutateAuthUsers((list) => {
        if (list.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          throw Object.assign(new Error("Username sudah terdaftar. Gunakan username lain."), {
            statusCode: 409,
          });
        }
        const now = Date.now();
        const nextUser: StoredAuthUser = {
          id: `usr-${now}-${crypto.randomBytes(4).toString("hex")}`,
          username,
          passwordHash: hashPassword(password),
          role,
          fullName,
          jabatan,
          email,
          phone,
          organisasi,
          active: true,
          tokenVersion: 1,
          createdAt: now,
          updatedAt: now,
        };
        return { users: [...list, nextUser], result: nextUser };
      });

      res.status(201).json({ ok: true, user: serializeAuthUser(created) });
    } catch (err) {
      const classified = classifyError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  // Admin-only: Update account (toggle active, reset password, edit details)
  app.put("/api/auth/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    const id = req.params.id || "";
    if (!SAFE_USER_ID_RE.test(id)) {
      res.status(400).json({ error: "ID akun tidak valid." });
      return;
    }

    const body = (req.body || {}) as {
      fullName?: unknown;
      jabatan?: unknown;
      email?: unknown;
      phone?: unknown;
      organisasi?: unknown;
      role?: unknown;
      active?: unknown;
      password?: unknown;
    };

    const newPassword = typeof body.password === "string" ? body.password : "";
    if (newPassword.length > 0 && newPassword.length < 6) {
      res.status(400).json({ error: "Password baru minimal 6 karakter." });
      return;
    }

    try {
      const updated = await mutateAuthUsers((list) => {
        const target = list.find((u) => u.id === id);
        if (!target) {
          throw Object.assign(new Error("Akun tidak ditemukan."), { statusCode: 404 });
        }

        const nextRole: UserRole =
          body.role === "admin" || body.role === "ketua" ? body.role : target.role;
        const nextActive = typeof body.active === "boolean" ? body.active : target.active;

        // Prevent disabling or demoting the last active admin
        const otherActiveAdmins = list.filter(
          (u) => u.id !== id && u.role === "admin" && u.active
        );
        if (otherActiveAdmins.length === 0 && (nextRole !== "admin" || !nextActive)) {
          throw Object.assign(
            new Error("Minimal harus ada 1 akun Admin yang aktif."),
            { statusCode: 400 }
          );
        }

        const passwordChanged = newPassword.length > 0;
        const nextUser: StoredAuthUser = {
          ...target,
          fullName:
            typeof body.fullName === "string" && body.fullName.trim()
              ? body.fullName.trim().slice(0, 120)
              : target.fullName,
          jabatan:
            typeof body.jabatan === "string" ? body.jabatan.trim().slice(0, 120) : target.jabatan,
          email: typeof body.email === "string" ? body.email.trim().slice(0, 120) : target.email,
          phone: typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : target.phone,
          organisasi:
            typeof body.organisasi === "string"
              ? body.organisasi.trim().slice(0, 140)
              : target.organisasi,
          role: nextRole,
          active: nextActive,
          passwordHash: passwordChanged ? hashPassword(newPassword) : target.passwordHash,
          isDefaultPassword: passwordChanged ? false : target.isDefaultPassword,
          tokenVersion:
            passwordChanged || !nextActive || nextRole !== target.role
              ? target.tokenVersion + 1
              : target.tokenVersion,
          updatedAt: Date.now(),
        };

        return {
          users: list.map((u) => (u.id === id ? nextUser : u)),
          result: nextUser,
        };
      });

      res.json({ ok: true, user: serializeAuthUser(updated) });
    } catch (err) {
      const classified = classifyError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  // Admin-only: Delete account
  app.delete("/api/auth/users/:id", requireAdmin, async (req: AuthenticatedRequest, res) => {
    const id = req.params.id || "";
    if (!SAFE_USER_ID_RE.test(id)) {
      res.status(400).json({ error: "ID akun tidak valid." });
      return;
    }
    if (req.authUser?.id === id) {
      res.status(400).json({ error: "Tidak dapat menghapus akun yang sedang digunakan." });
      return;
    }

    try {
      await mutateAuthUsers((list) => {
        const target = list.find((u) => u.id === id);
        if (!target) {
          throw Object.assign(new Error("Akun tidak ditemukan."), { statusCode: 404 });
        }
        const remainingActiveAdmins = list.filter(
          (u) => u.id !== id && u.role === "admin" && u.active
        );
        if (remainingActiveAdmins.length === 0) {
          throw Object.assign(
            new Error("Minimal harus ada 1 akun Admin yang aktif."),
            { statusCode: 400 }
          );
        }
        return { users: list.filter((u) => u.id !== id), result: true };
      });

      res.json({ ok: true });
    } catch (err) {
      const classified = classifyError(err);
      res.status(classified.status).json({ error: classified.message });
    }
  });

  // Async extraction job submission (Admin-only, returns immediately with 202)
  app.post("/api/extract-jobs", requireAdmin, upload.single("file"), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "Tidak ada file yang dikirim.", failureType: "unreadable" });
      return;
    }

    cleanupOldJobs();
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const job: ExtractionJobState = {
      id: jobId,
      status: "processing",
      createdAt: Date.now(),
    };
    extractionJobs.set(jobId, job);

    processUploadedFile(file)
      .then((result) => {
        job.status = "done";
        job.result = result;
        job.finishedAt = Date.now();
      })
      .catch((err) => {
        const classified = classifyError(err);
        job.status = "error";
        job.error = classified.message;
        job.errorStatus = classified.status;
        job.failureType = classified.failureType;
        job.finishedAt = Date.now();
      })
      .finally(() => {
        void cleanupTempFile(file);
      });

    res.status(202).json({ jobId, status: "processing" });
  });

  // Fast batch status polling endpoint (Admin-only)
  app.post("/api/extract-jobs/status", requireAdmin, (req, res) => {
    const jobIds = Array.isArray(req.body?.jobIds) ? (req.body.jobIds as string[]) : [];
    const statuses: Record<string, ReturnType<typeof serializeJobState> | { jobId: string; status: "not_found" }> = {};
    for (const id of jobIds) {
      if (typeof id !== "string") continue;
      const job = extractionJobs.get(id);
      if (!job) {
        statuses[id] = { jobId: id, status: "not_found" };
      } else {
        statuses[id] = serializeJobState(job);
      }
    }
    res.json({ statuses });
  });

  // Single job status endpoint (Admin-only)
  app.get("/api/extract-jobs/:jobId", requireAdmin, (req, res) => {
    const job = extractionJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({
        error: "Proses ekstraksi tidak ditemukan atau sudah kedaluwarsa.",
        failureType: "transient",
      });
      return;
    }
    const serialized = serializeJobState(job);
    if (serialized.status === "error") {
      res.status(job.errorStatus || 422).json(serialized);
      return;
    }
    res.json(serialized);
  });

  // Synchronous extraction endpoint (Admin-only)
  app.post("/api/extract", requireAdmin, upload.single("file"), async (req, res) => {
    const file = req.file;
    try {
      if (!file) {
        res.status(400).json({ error: "Tidak ada file yang dikirim." });
        return;
      }
      const result = await processUploadedFile(file);
      res.json(result);
    } catch (err) {
      const classified = classifyError(err);
      res.status(classified.status).json({
        error: classified.message,
        failureType: classified.failureType,
      });
    } finally {
      await cleanupTempFile(file);
    }
  });

  // Public portal settings (Pengaturan WebApp -> Link Verifasi Anggota PSI Kabupaten Garut)
  app.get("/api/public/settings", async (_req, res) => {
    const settings = await readPublicSettings();
    res.json(settings);
  });

  app.put("/api/public/settings", requireAdmin, async (req, res) => {
    const current = await readPublicSettings();
    const body = (req.body || {}) as Partial<PublicPortalSettings>;
    const updated: PublicPortalSettings = {
      enabled: typeof body.enabled === "boolean" ? body.enabled : current.enabled,
      title:
        typeof body.title === "string" && body.title.trim()
          ? body.title.trim().slice(0, 120)
          : current.title,
      description:
        typeof body.description === "string" && body.description.trim()
          ? body.description.trim().slice(0, 500)
          : current.description,
    };
    await writePublicSettings(updated);
    res.json(updated);
  });

  // Admin Cara 1: Paired KTP + SPA (+ optional Video) automatic extraction (Admin-only)
  app.post(
    "/api/extract-ktp-spa",
    requireAdmin,
    upload.fields([
      { name: "ktp", maxCount: 1 },
      { name: "spa", maxCount: 1 },
      { name: "video", maxCount: 1 },
    ]),
    async (req, res) => {
      const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const ktpFile = files.ktp?.[0];
      const spaFile = files.spa?.[0];
      const videoFile = files.video?.[0];
      let createdDir: string | null = null;

      try {
        if (!ktpFile && !spaFile) {
          res.status(400).json({
            error: "Unggah minimal file KTP atau SPA untuk diekstrak.",
            failureType: "unreadable",
          });
          return;
        }

        const extracted = await processKtpSpaPair(ktpFile, spaFile);

        const submissionId = `adm-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
        createdDir = resolveConfinedPath(publicDataRoot, submissionId);
        await fs.promises.mkdir(createdDir, { recursive: true });

        const ktpMeta = ktpFile
          ? await persistUploadedAttachment(createdDir, "ktp", ktpFile)
          : undefined;
        const spaMeta = spaFile
          ? await persistUploadedAttachment(createdDir, "spa", spaFile)
          : undefined;
        const videoMeta = videoFile
          ? await persistUploadedAttachment(createdDir, "video", videoFile)
          : undefined;

        const entry: PublicSubmissionEntry = {
          id: submissionId,
          source: "admin_ktp_spa",
          createdAt: Date.now(),
          documentSummary: extracted.documentSummary,
          record: extracted.record,
          ktp: ktpMeta,
          spa: spaMeta,
          video: videoMeta,
        };

        await mutatePublicSubmissions((list) => [entry, ...list]);
        res.status(201).json({
          ok: true,
          submission: serializeSubmissionForClient(entry),
          pageCount: extracted.pageCount,
        });
      } catch (err) {
        if (createdDir) {
          await fs.promises.rm(createdDir, { recursive: true, force: true }).catch(() => {});
        }
        const classified = classifyError(err);
        res.status(classified.status).json({
          error: classified.message,
          failureType: classified.failureType,
        });
      } finally {
        await Promise.all([
          cleanupTempFile(ktpFile),
          cleanupTempFile(spaFile),
          cleanupTempFile(videoFile),
        ]);
      }
    }
  );

  // Public Link Submission: Verifasi Anggota PSI Kabupaten Garut (KTP + SPA + Video)
  app.post(
    "/api/public/verify",
    upload.fields([
      { name: "ktp", maxCount: 1 },
      { name: "spa", maxCount: 1 },
      { name: "video", maxCount: 1 },
    ]),
    async (req, res) => {
      const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
      const ktpFile = files.ktp?.[0];
      const spaFile = files.spa?.[0];
      const videoFile = files.video?.[0];
      let createdDir: string | null = null;

      try {
        const portalSettings = await readPublicSettings();
        if (!portalSettings.enabled) {
          res.status(403).json({
            error: "Formulir verifikasi publik sedang ditutup sementara oleh admin.",
          });
          return;
        }

        if (!ktpFile || !spaFile || !videoFile) {
          res.status(400).json({
            error: "Harap unggah ketiga file wajib: KTP, SPA, dan Video Verifikasi.",
          });
          return;
        }

        // Validate video file extension & non-empty content
        const videoExt = path.extname(videoFile.originalname || "").toLowerCase();
        if (
          !ALLOWED_VIDEO_EXTS.has(videoExt) &&
          !(videoFile.mimetype || "").startsWith("video/")
        ) {
          res.status(415).json({
            error: "Format video tidak didukung. Gunakan file video MP4, MOV, atau WEBM.",
          });
          return;
        }

        const extracted = await processKtpSpaPair(ktpFile, spaFile);

        const submissionId = `pub-${Date.now()}-${crypto.randomBytes(6).toString("hex")}`;
        createdDir = resolveConfinedPath(publicDataRoot, submissionId);
        await fs.promises.mkdir(createdDir, { recursive: true });

        const [ktpMeta, spaMeta, videoMeta] = await Promise.all([
          persistUploadedAttachment(createdDir, "ktp", ktpFile),
          persistUploadedAttachment(createdDir, "spa", spaFile),
          persistUploadedAttachment(createdDir, "video", videoFile),
        ]);

        const entry: PublicSubmissionEntry = {
          id: submissionId,
          source: "public_link",
          createdAt: Date.now(),
          documentSummary: extracted.documentSummary,
          record: extracted.record,
          ktp: ktpMeta,
          spa: spaMeta,
          video: videoMeta,
        };

        await mutatePublicSubmissions((list) => [entry, ...list]);
        res.status(201).json({
          ok: true,
          submission: serializeSubmissionForClient(entry),
        });
      } catch (err) {
        if (createdDir) {
          await fs.promises.rm(createdDir, { recursive: true, force: true }).catch(() => {});
        }
        const classified = classifyError(err);
        res.status(classified.status).json({
          error: classified.message,
          failureType: classified.failureType,
        });
      } finally {
        await Promise.all([
          cleanupTempFile(ktpFile),
          cleanupTempFile(spaFile),
          cleanupTempFile(videoFile),
        ]);
      }
    }
  );

  // List persisted public & paired KTP+SPA submissions (requires authenticated user)
  app.get("/api/public/submissions", requireAuth, async (_req, res) => {
    const entries = await readPublicSubmissions();
    res.json({
      submissions: entries.map(serializeSubmissionForClient),
    });
  });

  // Stream stored KTP / SPA / Video file safely with Range support for video seeking
  app.get("/api/public/submissions/:id/file/:kind", async (req, res) => {
    const id = req.params.id || "";
    const kind = req.params.kind || "";
    if (!SAFE_SUBMISSION_ID_RE.test(id) || (kind !== "ktp" && kind !== "spa" && kind !== "video")) {
      res.status(400).json({ error: "Parameter file tidak valid." });
      return;
    }

    const entries = await readPublicSubmissions();
    const entry = entries.find((e) => e.id === id);
    const meta = entry ? entry[kind] : undefined;
    if (!entry || !meta) {
      res.status(404).json({ error: "File tidak ditemukan." });
      return;
    }

    let filePath: string;
    try {
      filePath = resolveConfinedPath(publicDataRoot, id, meta.storedName);
    } catch {
      res.status(400).json({ error: "Path file tidak valid." });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      res.status(404).json({ error: "File fisik tidak ditemukan di penyimpanan." });
      return;
    }

    const safeDownloadName = meta.originalName.replace(/["\r\n\\]/g, "_");
    const forceDownload = req.query.download === "1";

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", meta.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${forceDownload ? "attachment" : "inline"}; filename="${safeDownloadName}"`
    );
    res.setHeader("Accept-Ranges", "bytes");

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace(/^bytes=/, "").split("-");
      const start = startStr ? parseInt(startStr, 10) : 0;
      const end = endStr ? Math.min(stat.size - 1, parseInt(endStr, 10)) : stat.size - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= stat.size) {
        res.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
      res.setHeader("Content-Length", String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader("Content-Length", String(stat.size));
    fs.createReadStream(filePath).pipe(res);
  });

  // Delete a stored submission and its confined files (Admin-only)
  app.delete("/api/public/submissions/:id", requireAdmin, async (req, res) => {
    const id = req.params.id || "";
    if (!SAFE_SUBMISSION_ID_RE.test(id)) {
      res.status(400).json({ error: "ID tidak valid." });
      return;
    }
    await mutatePublicSubmissions((list) => list.filter((e) => e.id !== id));
    try {
      const targetDir = resolveConfinedPath(publicDataRoot, id);
      await fs.promises.rm(targetDir, { recursive: true, force: true });
    } catch {
      // ignore if already removed
    }
    res.json({ ok: true });
  });

  // ---------- Persistent Per-Member Attachments (Foto KTP, Foto KTA, File SPA, Video) ----------
  const memberAttachmentsRoot = path.resolve(process.cwd(), "data", "member-attachments");
  if (!fs.existsSync(memberAttachmentsRoot)) {
    fs.mkdirSync(memberAttachmentsRoot, { recursive: true });
  }
  const SAFE_RECORD_ID_RE = /^[a-zA-Z0-9_-]{3,120}$/;
  const ALLOWED_MEMBER_KINDS = new Set(["ktp", "kta", "spa", "video"]);
  type MemberKind = "ktp" | "kta" | "spa" | "video";

  async function readMemberMeta(recordId: string): Promise<Partial<Record<MemberKind, StoredAttachmentMeta>>> {
    try {
      const metaPath = resolveConfinedPath(memberAttachmentsRoot, recordId, "meta.json");
      const raw = await fs.promises.readFile(metaPath, "utf-8");
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  async function writeMemberMeta(
    recordId: string,
    meta: Partial<Record<MemberKind, StoredAttachmentMeta>>
  ): Promise<void> {
    const dir = resolveConfinedPath(memberAttachmentsRoot, recordId);
    await fs.promises.mkdir(dir, { recursive: true });
    const metaPath = resolveConfinedPath(dir, "meta.json");
    const tmpPath = `${metaPath}.${crypto.randomBytes(4).toString("hex")}.tmp`;
    await fs.promises.writeFile(tmpPath, JSON.stringify(meta, null, 2), "utf-8");
    await fs.promises.rename(tmpPath, metaPath);
  }

  app.post(
    "/api/members/:recordId/attachments/:kind",
    requireAdmin,
    upload.single("file"),
    async (req, res) => {
      const recordId = req.params.recordId || "";
      const kind = (req.params.kind || "") as MemberKind;
      const file = req.file;
      try {
        if (!SAFE_RECORD_ID_RE.test(recordId) || !ALLOWED_MEMBER_KINDS.has(kind)) {
          res.status(400).json({ error: "Parameter anggota atau jenis berkas tidak valid." });
          return;
        }
        if (!file) {
          res.status(400).json({ error: "Harap pilih file untuk diunggah." });
          return;
        }

        const ext = path.extname(file.originalname || "").toLowerCase();
        const mime = (file.mimetype || "").toLowerCase();
        if (kind === "video") {
          if (!ALLOWED_VIDEO_EXTS.has(ext) && !mime.startsWith("video/")) {
            res.status(415).json({
              error: "Format video tidak didukung. Gunakan MP4, MOV, atau WEBM.",
            });
            return;
          }
        } else {
          if (
            !ALLOWED_DOC_EXTS.has(ext) &&
            !mime.startsWith("image/") &&
            mime !== "application/pdf"
          ) {
            res.status(415).json({
              error: "Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.",
            });
            return;
          }
        }

        const recordDir = resolveConfinedPath(memberAttachmentsRoot, recordId);
        await fs.promises.mkdir(recordDir, { recursive: true });

        const currentMeta = await readMemberMeta(recordId);
        const prevEntry = currentMeta[kind];

        const allowed = kind === "video" ? ALLOWED_VIDEO_EXTS : ALLOWED_DOC_EXTS;
        const fallbackExt = kind === "video" ? ".mp4" : kind === "spa" ? ".pdf" : ".jpg";
        const safeExt = getSafeExt(file.originalname || "", file.mimetype || "", allowed, fallbackExt);
        const storedName = `${kind}${safeExt}`;
        const targetPath = resolveConfinedPath(recordDir, storedName);

        if (prevEntry && prevEntry.storedName !== storedName) {
          const oldPath = resolveConfinedPath(recordDir, prevEntry.storedName);
          await fs.promises.unlink(oldPath).catch(() => {});
        }

        if (file.path) {
          await fs.promises.copyFile(file.path, targetPath);
        } else if (file.buffer) {
          await fs.promises.writeFile(targetPath, file.buffer);
        }

        const stat = await fs.promises.stat(targetPath);
        const finalMime =
          kind === "video"
            ? detectVideoMime(safeExt, file.mimetype)
            : detectMimeType(storedName, file.mimetype);

        const nextMetaEntry: StoredAttachmentMeta = {
          storedName,
          originalName: path.basename(file.originalname || storedName).slice(0, 180),
          mimeType: finalMime,
          size: stat.size,
        };
        currentMeta[kind] = nextMetaEntry;
        await writeMemberMeta(recordId, currentMeta);

        res.status(201).json({
          ok: true,
          attachment: {
            kind,
            name: nextMetaEntry.originalName,
            mimeType: nextMetaEntry.mimeType,
            size: nextMetaEntry.size,
            url: `/api/members/${encodeURIComponent(recordId)}/attachments/${kind}?v=${Date.now()}`,
          },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal menyimpan berkas anggota.";
        res.status(500).json({ error: message });
      } finally {
        await cleanupTempFile(file);
      }
    }
  );

  app.get("/api/members/:recordId/attachments/:kind", async (req, res) => {
    const recordId = req.params.recordId || "";
    const kind = (req.params.kind || "") as MemberKind;
    if (!SAFE_RECORD_ID_RE.test(recordId) || !ALLOWED_MEMBER_KINDS.has(kind)) {
      res.status(400).json({ error: "Parameter file tidak valid." });
      return;
    }

    const metaMap = await readMemberMeta(recordId);
    const meta = metaMap[kind];
    if (!meta) {
      res.status(404).json({ error: "Berkas tidak ditemukan." });
      return;
    }

    let filePath: string;
    try {
      filePath = resolveConfinedPath(memberAttachmentsRoot, recordId, meta.storedName);
    } catch {
      res.status(400).json({ error: "Path file tidak valid." });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      res.status(404).json({ error: "File fisik tidak ditemukan di penyimpanan." });
      return;
    }

    const safeDownloadName = meta.originalName.replace(/["\r\n\\]/g, "_");
    const forceDownload = req.query.download === "1";

    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", meta.mimeType);
    res.setHeader(
      "Content-Disposition",
      `${forceDownload ? "attachment" : "inline"}; filename="${safeDownloadName}"`
    );
    res.setHeader("Accept-Ranges", "bytes");

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace(/^bytes=/, "").split("-");
      const start = startStr ? parseInt(startStr, 10) : 0;
      const end = endStr ? Math.min(stat.size - 1, parseInt(endStr, 10)) : stat.size - 1;
      if (isNaN(start) || isNaN(end) || start > end || start >= stat.size) {
        res.status(416).setHeader("Content-Range", `bytes */${stat.size}`).end();
        return;
      }
      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
      res.setHeader("Content-Length", String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader("Content-Length", String(stat.size));
    fs.createReadStream(filePath).pipe(res);
  });

  app.delete("/api/members/:recordId/attachments/:kind", requireAdmin, async (req, res) => {
    const recordId = req.params.recordId || "";
    const kind = (req.params.kind || "") as MemberKind;
    if (!SAFE_RECORD_ID_RE.test(recordId) || !ALLOWED_MEMBER_KINDS.has(kind)) {
      res.status(400).json({ error: "Parameter tidak valid." });
      return;
    }
    const metaMap = await readMemberMeta(recordId);
    const meta = metaMap[kind];
    if (meta) {
      try {
        const filePath = resolveConfinedPath(memberAttachmentsRoot, recordId, meta.storedName);
        await fs.promises.unlink(filePath).catch(() => {});
      } catch {
        // ignore
      }
      delete metaMap[kind];
      await writeMemberMeta(recordId, metaMap);
    }
    res.json({ ok: true });
  });

  // ---------- Admin-Only Full Server Backup, Restore & Reset ----------
  const SAFE_STORED_FILENAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/;

  async function emptyDirectoryKeepRoot(rootDir: string): Promise<void> {
    await fs.promises.mkdir(rootDir, { recursive: true });
    const entries = await fs.promises.readdir(rootDir);
    for (const entry of entries) {
      const target = resolveConfinedPath(rootDir, entry);
      await fs.promises.rm(target, { recursive: true, force: true });
    }
  }

  // Export server-side persistent data (public settings, public submissions + files, member attachments) as a ZIP archive
  app.get("/api/admin/backup-archive", requireAdmin, async (_req, res) => {
    try {
      const zip = new JSZip();
      const [settings, submissions] = await Promise.all([
        readPublicSettings(),
        readPublicSubmissions(),
      ]);

      zip.file("public-settings.json", JSON.stringify(settings, null, 2));
      zip.file("public-submissions.json", JSON.stringify(submissions, null, 2));

      // Add confined public submission attachment files
      for (const entry of submissions) {
        if (!SAFE_SUBMISSION_ID_RE.test(entry.id)) continue;
        for (const kind of ["ktp", "spa", "video"] as const) {
          const meta = entry[kind];
          if (!meta || !SAFE_STORED_FILENAME_RE.test(meta.storedName)) continue;
          try {
            const filePath = resolveConfinedPath(publicDataRoot, entry.id, meta.storedName);
            const buf = await fs.promises.readFile(filePath);
            zip.file(`public-files/${entry.id}/${meta.storedName}`, buf);
          } catch {
            // Skip missing physical file gracefully
          }
        }
      }

      // Add confined per-member attachments (KTP, KTA, SPA, Video)
      const memberDirs = await fs.promises
        .readdir(memberAttachmentsRoot, { withFileTypes: true })
        .catch(() => []);
      for (const dirent of memberDirs) {
        if (!dirent.isDirectory() || !SAFE_RECORD_ID_RE.test(dirent.name)) continue;
        const recordId = dirent.name;
        const metaMap = await readMemberMeta(recordId);
        const validMeta: Partial<Record<MemberKind, StoredAttachmentMeta>> = {};
        for (const kind of ["ktp", "kta", "spa", "video"] as const) {
          const meta = metaMap[kind];
          if (!meta || !SAFE_STORED_FILENAME_RE.test(meta.storedName)) continue;
          try {
            const filePath = resolveConfinedPath(memberAttachmentsRoot, recordId, meta.storedName);
            const buf = await fs.promises.readFile(filePath);
            validMeta[kind] = meta;
            zip.file(`member-attachments/${recordId}/${meta.storedName}`, buf);
          } catch {
            // Skip missing physical file
          }
        }
        if (Object.keys(validMeta).length > 0) {
          zip.file(`member-attachments/${recordId}/meta.json`, JSON.stringify(validMeta, null, 2));
        }
      }

      const buffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", 'attachment; filename="server-backup.zip"');
      res.setHeader("Content-Length", String(buffer.length));
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal membuat arsip backup server.";
      res.status(500).json({ error: message });
    }
  });

  // Restore server-side persistent data from a validated server-backup.zip archive (Admin-only)
  app.post(
    "/api/admin/restore-archive",
    requireAdmin,
    upload.single("archive"),
    async (req, res) => {
      const file = req.file;
      try {
        if (!file) {
          res.status(400).json({ error: "Arsip backup server tidak ditemukan." });
          return;
        }
        const zipBuf = file.path ? await fs.promises.readFile(file.path) : file.buffer;
        if (!zipBuf || zipBuf.length === 0) {
          res.status(400).json({ error: "Arsip backup kosong." });
          return;
        }

        const zip = await JSZip.loadAsync(zipBuf);

        // Parse & validate public settings
        let nextSettings: PublicPortalSettings = { ...DEFAULT_PUBLIC_SETTINGS };
        const settingsFile = zip.file("public-settings.json");
        if (settingsFile) {
          const parsed = JSON.parse(await settingsFile.async("string")) as Partial<PublicPortalSettings>;
          nextSettings = {
            enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_PUBLIC_SETTINGS.enabled,
            title:
              typeof parsed.title === "string" && parsed.title.trim()
                ? parsed.title.trim().slice(0, 120)
                : DEFAULT_PUBLIC_SETTINGS.title,
            description:
              typeof parsed.description === "string" && parsed.description.trim()
                ? parsed.description.trim().slice(0, 500)
                : DEFAULT_PUBLIC_SETTINGS.description,
          };
        }

        // Parse & validate public submissions index
        let nextSubmissions: PublicSubmissionEntry[] = [];
        const subsFile = zip.file("public-submissions.json");
        if (subsFile) {
          const parsed = JSON.parse(await subsFile.async("string"));
          if (Array.isArray(parsed)) {
            nextSubmissions = parsed.filter(
              (item): item is PublicSubmissionEntry =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as PublicSubmissionEntry).id === "string" &&
                SAFE_SUBMISSION_ID_RE.test((item as PublicSubmissionEntry).id)
            );
          }
        }

        // Clean existing server data directories before restoring
        await emptyDirectoryKeepRoot(publicDataRoot);
        await emptyDirectoryKeepRoot(memberAttachmentsRoot);

        // Restore public settings & submissions index
        await writePublicSettings(nextSettings);
        await mutatePublicSubmissions(() => nextSubmissions);

        let restoredFiles = 0;

        // Restore public submission files with strict path confinement (Zip Slip prevention)
        for (const [entryPath, zipEntry] of Object.entries(zip.files)) {
          if (zipEntry.dir) continue;
          const normalized = entryPath.replace(/\\/g, "/");
          if (normalized.includes("..") || normalized.startsWith("/")) continue;

          const pubMatch = normalized.match(/^public-files\/([^/]+)\/([^/]+)$/);
          if (pubMatch) {
            const [, subId, fileName] = pubMatch;
            if (!SAFE_SUBMISSION_ID_RE.test(subId) || !SAFE_STORED_FILENAME_RE.test(fileName)) {
              continue;
            }
            const targetDir = resolveConfinedPath(publicDataRoot, subId);
            await fs.promises.mkdir(targetDir, { recursive: true });
            const targetFile = resolveConfinedPath(targetDir, fileName);
            const buf = await zipEntry.async("nodebuffer");
            await fs.promises.writeFile(targetFile, buf);
            restoredFiles += 1;
            continue;
          }

          const memMatch = normalized.match(/^member-attachments\/([^/]+)\/([^/]+)$/);
          if (memMatch) {
            const [, recordId, fileName] = memMatch;
            if (!SAFE_RECORD_ID_RE.test(recordId) || !SAFE_STORED_FILENAME_RE.test(fileName)) {
              continue;
            }
            const targetDir = resolveConfinedPath(memberAttachmentsRoot, recordId);
            await fs.promises.mkdir(targetDir, { recursive: true });
            const targetFile = resolveConfinedPath(targetDir, fileName);
            const buf = await zipEntry.async("nodebuffer");
            await fs.promises.writeFile(targetFile, buf);
            if (fileName !== "meta.json") {
              restoredFiles += 1;
            }
          }
        }

        res.json({
          ok: true,
          publicSettings: nextSettings,
          submissionsCount: nextSubmissions.length,
          restoredFiles,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal memulihkan arsip backup server.";
        res.status(400).json({ error: message });
      } finally {
        await cleanupTempFile(file);
      }
    }
  );

  // Full server-side reset (Admin-only, requires explicit confirmText: "RESET")
  app.post("/api/admin/reset-all", requireAdmin, async (req: AuthenticatedRequest, res) => {
    try {
      const body = (req.body || {}) as {
        confirmText?: unknown;
        resetOtherAccounts?: unknown;
      };
      const confirmText = typeof body.confirmText === "string" ? body.confirmText.trim() : "";
      if (confirmText !== "RESET") {
        res.status(400).json({
          error: 'Konfirmasi tidak sesuai. Ketik "RESET" untuk mereset seluruh data.',
        });
        return;
      }

      const resetOtherAccounts = body.resetOtherAccounts === true;

      // Clear confined public submissions & member attachments directories
      await emptyDirectoryKeepRoot(publicDataRoot);
      await emptyDirectoryKeepRoot(memberAttachmentsRoot);
      await writePublicSettings({ ...DEFAULT_PUBLIC_SETTINGS });
      await mutatePublicSubmissions(() => []);

      // Clear transient in-memory extraction jobs
      extractionJobs.clear();

      let removedAccountsCount = 0;
      if (resetOtherAccounts && req.authUser) {
        const currentAdminId = req.authUser.id;
        removedAccountsCount = await mutateAuthUsers((list) => {
          const kept = list.filter((u) => u.id === currentAdminId);
          return {
            users: kept.length > 0 ? kept : list,
            result: Math.max(0, list.length - kept.length),
          };
        });
      }

      res.json({
        ok: true,
        publicSettings: { ...DEFAULT_PUBLIC_SETTINGS },
        removedAccountsCount,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal mereset data server.";
      res.status(500).json({ error: message });
    }
  });

  // Ensure /api/* always returns JSON on 404 or Multer/Express errors (never HTML)
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Endpoint API tidak ditemukan." });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (!req.path.startsWith("/api")) {
        next(err);
        return;
      }
      if (err instanceof multer.MulterError) {
        res.status(400).json({
          error: `Gagal mengunggah file: ${err.message}`,
          failureType: "unreadable",
        });
        return;
      }
      const classified = classifyError(err);
      res.status(classified.status).json({
        error: classified.message,
        failureType: classified.failureType,
      });
    }
  );

  // Ensure public/assets are always accessible
  const publicDir = path.resolve(process.cwd(), "public");
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
  server.setTimeout(0);
  server.requestTimeout = 0;
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
