import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

function cleanEnvValue(value: unknown): string {
  if (typeof value !== 'string') return '';
  let cleaned = value.trim();

  // Bersihkan koma/titik koma di akhir (sering terbawa saat menyalin objek firebaseConfig)
  cleaned = cleaned.replace(/[,;]+$/, '').trim();

  // Bersihkan prefix tidak sengaja seperti `apiKey: "..."` atau `VITE_FIREBASE_API_KEY=...`
  cleaned = cleaned
    .replace(
      /^(?:apiKey|authDomain|projectId|storageBucket|messagingSenderId|appId|VITE_FIREBASE_[A-Z_]+)\s*[:=]\s*/i,
      ''
    )
    .trim();

  // Ulangi pembersihan tanda kutip pembungkus dan koma/titik koma di akhir
  for (let i = 0; i < 2; i++) {
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
      (cleaned.startsWith('`') && cleaned.endsWith('`'))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
    }
    cleaned = cleaned.replace(/[,;]+$/, '').trim();
  }

  return cleaned;
}

function cleanAuthDomain(value: unknown): string {
  const cleaned = cleanEnvValue(value);
  return cleaned.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').trim();
}

function validateFirebaseConfig(config: {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}): string | null {
  if (!config.apiKey) return null;

  if (config.apiKey.includes(':')) {
    if (/^1:\d+:web:/i.test(config.apiKey) || config.apiKey.includes(':web:')) {
      return 'Nilai VITE_FIREBASE_API_KEY saat ini terlihat seperti App ID (format 1:...:web:...), bukan API Key. Tukar dengan Web API Key Firebase asli yang diawali "AIza".';
    }
    if (/^https?:\/\//i.test(config.apiKey)) {
      return 'Nilai VITE_FIREBASE_API_KEY saat ini berisi URL, bukan Web API Key Firebase. Gunakan nilai apiKey dari Firebase Console yang diawali "AIza".';
    }
    return 'Nilai VITE_FIREBASE_API_KEY masih mengandung tanda titik dua (":"), sehingga ditolak oleh Firebase Auth. Isi hanya dengan Web API Key asli yang diawali "AIza" (tanpa label "apiKey:", tanda kutip, atau koma).';
  }

  if (config.apiKey.includes('...') || /^your[-_]/i.test(config.apiKey)) {
    return 'Nilai VITE_FIREBASE_API_KEY masih berisi teks contoh/placeholder. Ganti dengan Web API Key asli dari Firebase Console.';
  }

  const missing: string[] = [];
  if (!config.authDomain) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!config.projectId) missing.push('VITE_FIREBASE_PROJECT_ID');
  if (missing.length > 0) {
    return `Variabel ${missing.join(' dan ')} belum diisi. Lengkapi ke-6 variabel VITE_FIREBASE_* di Vercel.`;
  }

  return null;
}

const firebaseConfig = {
  apiKey: cleanEnvValue(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanAuthDomain(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: cleanEnvValue(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  storageBucket: cleanEnvValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
  messagingSenderId: cleanEnvValue(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
  appId: cleanEnvValue(import.meta.env.VITE_FIREBASE_APP_ID),
};

/**
 * Bernilai true apabila VITE_FIREBASE_API_KEY sudah terisi (non-empty setelah trim).
 */
export const isFirebaseConfigured: boolean = firebaseConfig.apiKey.length > 0;

let initializedApp: FirebaseApp | null = null;
let initializedAuth: Auth | null = null;
let initializedDb: Firestore | null = null;
let initError: string | null = null;

if (isFirebaseConfigured) {
  const validationError = validateFirebaseConfig(firebaseConfig);
  if (validationError) {
    initError = validationError;
    console.error('Firebase configuration validation failed:', validationError);
  } else {
    try {
      initializedApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
      initializedAuth = getAuth(initializedApp);
      try {
        initializedDb = getFirestore(initializedApp);
      } catch (dbErr) {
        console.warn('Firestore initialization warning:', dbErr);
        initializedDb = null;
      }
    } catch (err) {
      initializedApp = null;
      initializedAuth = null;
      initializedDb = null;
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.toLowerCase().includes('auth/invalid-api-key')) {
        initError =
          'Firebase Auth menolak VITE_FIREBASE_API_KEY (auth/invalid-api-key). Pastikan nilainya adalah Web API Key Firebase asli yang diawali "AIza" tanpa karakter tambahan.';
      } else {
        initError =
          rawMsg || 'Gagal menginisialisasi Firebase. Periksa variabel VITE_FIREBASE_* Anda.';
      }
      console.error('Firebase initialization failed:', err);
    }
  }
}

export const app: FirebaseApp | null = initializedApp;
export const auth: Auth | null = initializedAuth;
export const db: Firestore | null = initializedDb;
export const firebaseInitError: string | null = initError;
export const isFirebaseReady: boolean = Boolean(initializedApp && initializedAuth);

/**
 * Daftar Whitelist 2 Akun Firebase (UID) yang diizinkan mengakses aplikasi.
 * Silakan ganti placeholder 'UID_ORANG_1' dan 'UID_ORANG_2' dengan UID Firebase
 * asli dari tab Authentication di Firebase Console Anda.
 */
export const ALLOWED_UIDS: string[] = [
  'UID_ORANG_1', // Akun Admin 1
  'UID_ORANG_2', // Akun Admin 2
];

/**
 * Memeriksa apakah UID terdaftar di whitelist.
 * Jika placeholder masih ada, izinkan agar admin bisa login awal dan melihat UID mereka.
 */
export function isUidAllowed(uid: string): boolean {
  if (ALLOWED_UIDS.includes('UID_ORANG_1') || ALLOWED_UIDS.includes('UID_ORANG_2')) {
    return true;
  }
  return ALLOWED_UIDS.includes(uid);
}
