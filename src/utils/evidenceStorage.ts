import { auth, isFirebaseReady } from '../firebase';

export interface EvidenceSignedUrlResponse {
  ok: boolean;
  action: 'upload' | 'read';
  signedUrl: string;
  token?: string;
  path?: string;
  filePath: string;
  error?: string;
}

/**
 * Meminta signed URL upload atau baca ke serverless function /api/evidence-url.
 * Header Authorization Bearer Firebase ID Token disertakan secara otomatis.
 */
export async function requestEvidenceSignedUrl(
  action: 'upload' | 'read',
  filePath: string,
  fileType?: string,
  fileSize?: number
): Promise<EvidenceSignedUrlResponse> {
  if (!auth || !isFirebaseReady) {
    throw new Error('Firebase belum dikonfigurasi dengan benar. Periksa VITE_FIREBASE_* di Vercel.');
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sesi autentikasi belum aktif. Silakan masuk kembali.');
  }

  const idToken = await currentUser.getIdToken();

  const res = await fetch('/api/evidence-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      action,
      filePath,
      fileType,
      fileSize,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as EvidenceSignedUrlResponse;

  if (!res.ok || !data.signedUrl) {
    throw new Error(data.error || `Gagal membuat tautan bukti (HTTP ${res.status}).`);
  }

  return data;
}

/**
 * Mengunggah berkas bukti (KTP, SPA, atau Video) langsung ke bucket privat 'evidence'
 * di Supabase Storage menggunakan signed upload URL, lalu mengembalikan signed read URL.
 */
export async function uploadEvidenceFile(
  file: File,
  recordId: string,
  kind: 'ktp' | 'kta' | 'spa' | 'video'
): Promise<{ filePath: string; readUrl: string }> {
  // Validasi ukuran maks 50MB
  if (file.size > 50 * 1024 * 1024) {
    throw new Error(`Ukuran file (${(file.size / (1024 * 1024)).toFixed(1)}MB) melebihi batas 50MB.`);
  }

  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const filePath = `members/${recordId}/${kind}_${Date.now()}.${ext}`;

  // 1. Minta signed upload URL ke /api/evidence-url
  const uploadInfo = await requestEvidenceSignedUrl('upload', filePath, file.type, file.size);

  // 2. Upload langsung (PUT) ke signed URL Supabase Storage
  const uploadRes = await fetch(uploadInfo.signedUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    throw new Error(`Gagal mengunggah file ke Supabase Storage (HTTP ${uploadRes.status}).`);
  }

  // 3. Dapatkan signed read URL untuk melihat berkas bukti
  const readInfo = await requestEvidenceSignedUrl('read', filePath);

  return {
    filePath,
    readUrl: readInfo.signedUrl,
  };
}
