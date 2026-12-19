import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { getAuth, Auth } from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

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

const firebaseConfig = {
  apiKey: cleanEnvValue(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: cleanEnvValue(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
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
    initError =
      err instanceof Error
        ? err.message
        : 'Gagal menginisialisasi Firebase. Periksa variabel VITE_FIREBASE_* Anda.';
    console.error('Firebase initialization failed:', err);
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
