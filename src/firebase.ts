import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const rawApiKey = import.meta.env.VITE_FIREBASE_API_KEY;

/**
 * Memeriksa apakah konfigurasi Firebase valid sudah disediakan di environment variables.
 */
export const isFirebaseConfigured = Boolean(
  rawApiKey &&
  typeof rawApiKey === 'string' &&
  rawApiKey.trim() !== '' &&
  rawApiKey !== 'AIzaSy...' &&
  !rawApiKey.includes('placeholder')
);

// Konfigurasi Firebase dari Environment Variables Vercel / Vite
// Gunakan fallback dummy key yang valid saat belum disetel di dev/preview
// agar getAuth(app) dan getFirestore(app) tidak melempar error (auth/invalid-api-key) saat modul dimuat.
const firebaseConfig = {
  apiKey: isFirebaseConfigured
    ? rawApiKey!
    : 'AIzaSyDummyKeyForLocalPreview1234567890',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'siap-garut-psi.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'siap-garut-psi',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'siap-garut-psi.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '123456789',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:123456789:web:abcdef',
};

// Inisialisasi Firebase App (Singleton Pattern)
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Inisialisasi Firebase Authentication
export const auth = getAuth(app);

// Inisialisasi Cloud Firestore
export const db = getFirestore(app);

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

