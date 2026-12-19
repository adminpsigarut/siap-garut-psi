import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

function cleanEnvValue(value: unknown, expectedKeyName?: string): string {
  if (typeof value !== 'string') return '';
  let trimmed = value.trim();

  // Hapus prefix nama variabel jika ikut tersalin (mis. "VITE_FIREBASE_API_KEY=AIza...")
  if (expectedKeyName && trimmed.startsWith(`${expectedKeyName}=`)) {
    trimmed = trimmed.slice(expectedKeyName.length + 1).trim();
  }

  // Hapus prefix properti JS jika ikut tersalin (mis. apiKey: "AIza...")
  const colonPrefixMatch = trimmed.match(/^(apiKey|authDomain|projectId|storageBucket|messagingSenderId|appId)\s*:\s*/i);
  if (colonPrefixMatch) {
    trimmed = trimmed.slice(colonPrefixMatch[0].length).trim();
  }

  // Hapus koma di akhir jika tersalin langsung dari objek firebaseConfig
  if (trimmed.endsWith(',')) {
    trimmed = trimmed.slice(0, -1).trim();
  }

  // Hapus tanda kutip ganda/tunggal yang mungkin ikut tersalin di Vercel Environment Variables
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

const rawApiKey = cleanEnvValue(import.meta.env.VITE_FIREBASE_API_KEY, 'VITE_FIREBASE_API_KEY');
const rawAuthDomain = cleanEnvValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, 'VITE_FIREBASE_AUTH_DOMAIN')
  .replace(/^https?:\/\//i, '')
  .replace(/\/+$/, '');
const rawProjectId = cleanEnvValue(import.meta.env.VITE_FIREBASE_PROJECT_ID, 'VITE_FIREBASE_PROJECT_ID');
const rawStorageBucket = cleanEnvValue(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, 'VITE_FIREBASE_STORAGE_BUCKET')
  .replace(/^gs:\/\//i, '')
  .replace(/\/+$/, '');
const rawMessagingSenderId = cleanEnvValue(
  import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  'VITE_FIREBASE_MESSAGING_SENDER_ID'
);
const rawAppId = cleanEnvValue(import.meta.env.VITE_FIREBASE_APP_ID, 'VITE_FIREBASE_APP_ID');

const hasAnyFirebaseEnv = Boolean(
  rawApiKey || rawAuthDomain || rawProjectId || rawAppId
);

function diagnoseFirebaseConfigError(): string | null {
  if (!hasAnyFirebaseEnv) {
    return null;
  }

  if (!rawApiKey) {
    return 'Variabel VITE_FIREBASE_API_KEY kosong.';
  }

  if (rawApiKey.includes(':')) {
    return 'Nilai VITE_FIREBASE_API_KEY mengandung tanda titik dua (":"), kemungkinan tertukar dengan VITE_FIREBASE_APP_ID atau format URL/teks "apiKey:". Gunakan Web API Key Firebase asli yang diawali "AIza" (tanpa tanda ":" atau kutip).';
  }

  if (
    rawApiKey === 'AIzaSy...' ||
    rawApiKey.toLowerCase().includes('placeholder') ||
    rawApiKey.toLowerCase().includes('your_')
  ) {
    return 'Variabel VITE_FIREBASE_API_KEY masih berisi teks contoh/placeholder. Ganti dengan Web API Key asli dari Firebase Console.';
  }

  if (!rawApiKey.startsWith('AIza') || rawApiKey.length < 30) {
    return `Format VITE_FIREBASE_API_KEY tidak valid (panjang ${rawApiKey.length} karakter). API Key Firebase Web yang benar selalu diawali "AIza" dan berjumlah sekitar 39 karakter.`;
  }

  if (!rawAuthDomain) {
    return 'Variabel VITE_FIREBASE_AUTH_DOMAIN kosong. Isi dengan domain auth Firebase Anda (mis. nama-proyek.firebaseapp.com).';
  }

  if (!rawProjectId) {
    return 'Variabel VITE_FIREBASE_PROJECT_ID kosong. Isi dengan Project ID Firebase Anda.';
  }

  return null;
}

const configDiagnosticError = diagnoseFirebaseConfigError();

/**
 * Memeriksa apakah konfigurasi Firebase valid sudah disediakan di environment variables.
 */
export const isFirebaseConfigured = Boolean(
  hasAnyFirebaseEnv && !configDiagnosticError
);

/**
 * Pesan error inisialisasi Firebase (jika env vars di Vercel salah/tidak lengkap)
 * agar UI tetap tampil dan tidak berubah menjadi layar blank hitam.
 */
export let firebaseInitError: string | null = configDiagnosticError;

// Fallback dummy key yang valid secara format saat env var belum lengkap/salah
// agar modul tidak melempar uncaught exception sebelum React dirender.
const fallbackConfig = {
  apiKey: 'AIzaSyDummyKeyForLocalPreview1234567890',
  authDomain: 'siap-garut-psi.firebaseapp.com',
  projectId: 'siap-garut-psi',
  storageBucket: 'siap-garut-psi.appspot.com',
  messagingSenderId: '123456789',
  appId: '1:123456789:web:abcdef',
};

const firebaseConfig = isFirebaseConfigured
  ? {
      apiKey: rawApiKey,
      authDomain: rawAuthDomain,
      projectId: rawProjectId,
      storageBucket: rawStorageBucket || `${rawProjectId}.appspot.com`,
      messagingSenderId: rawMessagingSenderId || undefined,
      appId: rawAppId || undefined,
    }
  : fallbackConfig;

let initializedApp: FirebaseApp;
let initializedAuth: Auth;
let initializedDb: Firestore | null = null;
let firebaseReady = isFirebaseConfigured;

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
  firebaseReady = false;
  const rawMessage =
    err instanceof Error
      ? err.message
      : 'Gagal menginisialisasi Firebase.';
  firebaseInitError =
    configDiagnosticError ||
    `${rawMessage.replace(/\.+$/, '')}. Pastikan VITE_FIREBASE_API_KEY adalah Web API Key asli (diawali "AIza", tanpa tanda ":") dari Firebase Console.`;
  console.error('Firebase initialization failed, using safe fallback:', err);

  // Fallback aman agar modul auth/app selalu terdefinisi dan UI tidak blank hitam
  const fallbackAppName = '__siap_safe_fallback__';
  initializedApp =
    getApps().find((a) => a.name === fallbackAppName) ||
    initializeApp(fallbackConfig, fallbackAppName);
  initializedAuth = getAuth(initializedApp);
  initializedDb = null;
}

export const app: FirebaseApp = initializedApp;
export const auth: Auth = initializedAuth;
export const db: Firestore | null = initializedDb;
export const isFirebaseReady: boolean = firebaseReady;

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
