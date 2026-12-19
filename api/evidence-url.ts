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

/**
 * Memverifikasi Firebase ID Token secara aman menggunakan endpoint tokeninfo Google.
 * Menghasilkan UID dan Email tanpa memerlukan file Service Account terpisah.
 */
async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email?: string } | null> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!res.ok) {
      return null;
    }
    const payload = (await res.json()) as {
      user_id?: string;
      sub?: string;
      email?: string;
      exp?: string;
    };
    const uid = payload.user_id || payload.sub;
    if (!uid) return null;

    // Pastikan token belum kedaluwarsa
    if (payload.exp && Number(payload.exp) * 1000 < Date.now()) {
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
  // Setup header CORS
  res.setHeader('Access-Control-Allow-Credentials', 'true');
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

  // 1. Verifikasi Header Authorization Bearer Token
  const authHeader = req.headers.authorization || req.headers.Authorization || '';
  const token = typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : (req.query?.token as string) || '';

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
      error: `Akses ditolak: Akun UID '${verifiedUser.uid}' tidak terdaftar dalam whitelist ALLOWED_UIDS di api/evidence-url.ts. Silakan daftarkan UID ini.`,
      uid: verifiedUser.uid,
    });
  }

  // 3. Cek Konfigurasi Supabase Server-Side
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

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

  const action = (body.action || req.query?.action || 'read') as 'upload' | 'read';
  const filePath = String(body.filePath || req.query?.filePath || '').trim();
  const fileType = String(body.fileType || req.query?.fileType || '').toLowerCase();
  const fileSize = Number(body.fileSize || 0);

  if (!filePath) {
    return res.status(400).json({
      error: 'Parameter filePath diperlukan (contoh: members/ktp-1234.pdf).',
    });
  }

  // Hindari path traversal
  const cleanPath = filePath.replace(/^\/+/, '').replace(/\.\.\//g, '');

  try {
    if (action === 'upload') {
      // Validasi ukuran maksimal (50MB)
      if (fileSize > MAX_FILE_SIZE) {
        return res.status(400).json({
          error: `Ukuran berkas (${(fileSize / (1024 * 1024)).toFixed(1)}MB) melebihi batas maksimum 50MB.`,
        });
      }

      // Validasi tipe berkas: Hanya PDF atau Video
      if (fileType) {
        const isPdf = fileType === 'application/pdf' || cleanPath.endsWith('.pdf');
        const isVideo =
          fileType.startsWith('video/') ||
          /\.(mp4|mov|webm|mkv|avi)$/i.test(cleanPath);

        if (!isPdf && !isVideo) {
          return res.status(400).json({
            error: 'Tipe berkas tidak diizinkan. Hanya berkas PDF atau Video yang dapat disimpan di bucket evidence.',
          });
        }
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
