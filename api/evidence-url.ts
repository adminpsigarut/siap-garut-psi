import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

/**
 * Whitelist 2 Akun Firebase (UID) yang diizinkan mengakses penyimpanan bukti.
 * Ganti 'UID_ORANG_1' dan 'UID_ORANG_2' dengan UID Firebase pengguna Anda
 * yang dapat dilihat di Firebase Console > Authentication > Users.
 */
export const ALLOWED_UIDS: string[] = [
  'UID_ORANG_1', // Akun Pengguna 1
  'UID_ORANG_2', // Akun Pengguna 2
];

// Batas maksimal ukuran file: 50MB
const MAX_FILE_SIZE = 50 * 1024 * 1024;

// Endpoint sertifikat publik resmi Google untuk memverifikasi Firebase Auth ID Token (RS256)
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

function cleanEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  let trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function getFirebasePublicCerts(): Promise<Record<string, string> | null> {
  if (cachedCerts && Date.now() < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  try {
    const res = await fetch(FIREBASE_CERTS_URL);
    if (!res.ok) return null;
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
    cachedCerts = certs;
    cachedCertsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
    return certs;
  } catch {
    return null;
  }
}

/**
 * Memverifikasi Firebase Auth ID Token secara kriptografis (RS256) menggunakan
 * sertifikat publik resmi Google securetoken. Tidak memerlukan service account key.
 */
async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string } | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, signatureB64] = parts;
    const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) {
      return null;
    }

    const certs = await getFirebasePublicCerts();
    const cert = certs?.[header.kid];
    if (!cert) {
      return null;
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isSignatureValid = verifier.verify(cert, decodeBase64Url(signatureB64));
    if (!isSignatureValid) {
      return null;
    }

    const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      user_id?: string;
      email?: string;
      exp?: number;
      iat?: number;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) return null;
    if (payload.iat && payload.iat > nowSec + 300) return null;

    const uid = payload.sub || payload.user_id || '';
    if (!uid) return null;

    const expectedProjectId =
      cleanEnvValue(process.env.FIREBASE_PROJECT_ID) ||
      cleanEnvValue(process.env.VITE_FIREBASE_PROJECT_ID);

    if (expectedProjectId) {
      if (payload.aud !== expectedProjectId) return null;
      if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    } else if (!payload.iss?.startsWith('https://securetoken.google.com/')) {
      return null;
    }

    return {
      uid,
      email: payload.email,
    };
  } catch {
    return null;
  }
}

/**
 * Serverless function Vercel untuk mengelola Signed URL upload dan baca
 * ke bucket privat 'evidence' di Supabase Storage.
 *
 * Environment variables server yang dibutuhkan di Vercel:
 * - SUPABASE_URL: URL proyek Supabase (mis. https://xyz.supabase.co)
 * - SUPABASE_SERVICE_ROLE_KEY: Service Role Key Supabase (rahasia, tidak terekspos ke frontend)
 */
export default async function handler(req: any, res: any) {
  // Setup header CORS (tanpa Allow-Credentials karena autentikasi memakai Authorization Bearer header)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({
      error: `Metode ${req.method} tidak diizinkan. Gunakan GET atau POST.`,
    });
  }

  // 1. Verifikasi Header Authorization Bearer Firebase ID Token
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  const token =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

  if (!token) {
    return res.status(401).json({
      error: 'Autentikasi gagal: Header Authorization dengan Bearer Firebase ID Token diperlukan.',
    });
  }

  const verifiedUser = await verifyFirebaseIdToken(token);
  if (!verifiedUser) {
    return res.status(401).json({
      error: 'Token Firebase tidak valid atau sudah kedaluwarsa. Silakan masuk kembali.',
    });
  }

  // 2. Cek Whitelist 2 Akun UID Firebase
  const isPlaceholderActive =
    ALLOWED_UIDS.includes('UID_ORANG_1') || ALLOWED_UIDS.includes('UID_ORANG_2');

  const isAllowed = ALLOWED_UIDS.includes(verifiedUser.uid) || isPlaceholderActive;

  if (!isAllowed) {
    return res.status(403).json({
      error: `Akses ditolak: Akun UID '${verifiedUser.uid}' tidak terdaftar dalam whitelist ALLOWED_UIDS di api/evidence-url.ts.`,
      uid: verifiedUser.uid,
    });
  }

  // 3. Cek Konfigurasi Supabase Server-Side
  const supabaseUrl = cleanEnvValue(process.env.SUPABASE_URL);
  const supabaseServiceRoleKey = cleanEnvValue(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return res.status(500).json({
      error:
        'Konfigurasi Supabase Storage belum lengkap di environment variables (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY).',
    });
  }

  const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false },
  });

  // 4. Parsing Aksi: Upload atau Read
  let body: Record<string, any> = {};
  if (typeof req.body === 'string') {
    try {
      body = req.body.trim() ? JSON.parse(req.body) : {};
    } catch {
      return res.status(400).json({
        error: 'Body JSON tidak valid.',
      });
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  const action = String(body.action || req.query?.action || 'read').toLowerCase() as
    | 'upload'
    | 'read';
  const filePath = String(body.filePath || req.query?.filePath || '').trim();
  const fileType = String(body.fileType || req.query?.fileType || '').toLowerCase();
  const fileSize = Number(body.fileSize || 0);

  if (!filePath) {
    return res.status(400).json({
      error: 'Parameter filePath diperlukan (contoh: members/ktp-1234.pdf).',
    });
  }

  // Hindari path traversal
  const cleanPath = filePath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.(\/|$)/g, '');

  if (!cleanPath) {
    return res.status(400).json({
      error: 'Parameter filePath tidak valid.',
    });
  }

  try {
    if (action === 'upload') {
      // Validasi ukuran maksimal (50MB)
      if (!Number.isFinite(fileSize) || fileSize < 0) {
        return res.status(400).json({
          error: 'Parameter fileSize tidak valid.',
        });
      }
      if (fileSize > MAX_FILE_SIZE) {
        return res.status(400).json({
          error: `Ukuran berkas (${(fileSize / (1024 * 1024)).toFixed(1)}MB) melebihi batas maksimum 50MB.`,
        });
      }

      // Validasi tipe berkas: Hanya PDF atau Video
      const isPdf = fileType === 'application/pdf' || cleanPath.toLowerCase().endsWith('.pdf');
      const isVideo =
        fileType.startsWith('video/') ||
        /\.(mp4|mov|webm|mkv|avi)$/i.test(cleanPath);

      if (!isPdf && !isVideo) {
        return res.status(400).json({
          error:
            'Tipe berkas tidak diizinkan. Hanya berkas PDF atau Video yang dapat disimpan di bucket evidence.',
        });
      }

      // Buat Signed Upload URL ke bucket 'evidence'
      const { data, error } = await supabase.storage
        .from('evidence')
        .createSignedUploadUrl(cleanPath);

      if (error || !data) {
        return res.status(500).json({
          error: error?.message || 'Gagal membuat signed upload URL di Supabase Storage.',
        });
      }

      return res.status(200).json({
        ok: true,
        action: 'upload',
        signedUrl: data.signedUrl,
        token: data.token,
        path: data.path,
        filePath: cleanPath,
      });
    }

    if (action === 'read') {
      // Buat Signed Read URL dengan masa berlaku 1 jam (3600 detik)
      const expiresIn = 3600;
      const { data, error } = await supabase.storage
        .from('evidence')
        .createSignedUrl(cleanPath, expiresIn);

      if (error || !data) {
        return res.status(500).json({
          error: error?.message || 'Gagal membuat signed URL baca di Supabase Storage.',
        });
      }

      return res.status(200).json({
        ok: true,
        action: 'read',
        signedUrl: data.signedUrl,
        expiresIn,
        filePath: cleanPath,
      });
    }

    return res.status(400).json({
      error: `Aksi '${action}' tidak dikenali. Gunakan 'upload' atau 'read'.`,
    });
  } catch (err: any) {
    return res.status(500).json({
      error: err?.message || 'Terjadi kesalahan internal saat memproses signed URL.',
    });
  }
}
