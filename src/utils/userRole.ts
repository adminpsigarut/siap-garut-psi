import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { AuthRole } from '../types';

export interface FirestoreUserProfile {
  role: AuthRole;
  active: boolean;
  fullName?: string;
  jabatan?: string;
  organisasi?: string;
  phone?: string;
  profileError?: string;
}

export function isSuperAdminRole(role?: AuthRole | null): boolean {
  return role === 'superadmin' || role === 'admin';
}

export function isOperatorRole(role?: AuthRole | null): boolean {
  return role === 'operator';
}

export function canManageDataRole(role?: AuthRole | null): boolean {
  return role === 'superadmin' || role === 'operator' || role === 'admin';
}

export function canDeleteOrConfigureRole(role?: AuthRole | null): boolean {
  return role === 'superadmin' || role === 'admin';
}

export function getRoleLabel(role?: AuthRole | null): string {
  if (role === 'superadmin') return 'Superadmin';
  if (role === 'operator') return 'Operator';
  if (role === 'admin') return 'Admin';
  return 'Ketua';
}

function normalizeRole(value: unknown): AuthRole {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (raw === 'superadmin') return 'superadmin';
  if (raw === 'operator') return 'operator';
  if (raw === 'admin') return 'superadmin';
  if (raw === 'ketua') return 'ketua';
  return 'operator';
}

function formatFirestoreRoleError(err: unknown, uid: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const message = err instanceof Error ? err.message : '';

  if (code === 'permission-denied' || message.toLowerCase().includes('permission')) {
    return `Izin membaca profil Firestore (users/${uid}) ditolak (permission-denied). Periksa Firestore Security Rules. Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`;
  }
  if (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    message.toLowerCase().includes('offline') ||
    message.toLowerCase().includes('network')
  ) {
    return `Gagal memuat profil pengguna (users/${uid}) karena kendala jaringan/Firestore sedang tidak tersedia. Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`;
  }
  return `Gagal membaca data peran dari Firestore (users/${uid})${message ? `: ${message}` : ''}. Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`;
}

/**
 * Membaca dokumen Firestore `users/{uid}` untuk mengambil `role` ('superadmin' | 'operator') dan `active`.
 * Penting: Jika terjadi error jaringan atau permission-denied, fungsi ini TIDAK melempar error
 * dan TIDAK memicu signOut—melainkan mengembalikan `profileError` dan membatasi peran ke 'operator'.
 */
export async function fetchUserProfileFromFirestore(
  uid: string,
  _fallbackEmail?: string,
  _fallbackDisplayName?: string | null
): Promise<FirestoreUserProfile> {
  if (!db) {
    return {
      role: 'operator',
      active: true,
      profileError: `Layanan Firestore belum tersedia untuk membaca peran (users/${uid}). Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`,
    };
  }

  try {
    const userDocRef = doc(db, 'users', uid);
    const snapshot = await getDoc(userDocRef);

    if (!snapshot.exists()) {
      return {
        role: 'operator',
        active: true,
        profileError: `Dokumen profil users/${uid} belum dibuat di Firestore. Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`,
      };
    }

    const data = snapshot.data() as Record<string, unknown>;
    const role = normalizeRole(data.role);
    const active = typeof data.active === 'boolean' ? data.active : true;

    return {
      role,
      active,
      fullName: typeof data.fullName === 'string' && data.fullName.trim() ? data.fullName.trim() : undefined,
      jabatan: typeof data.jabatan === 'string' && data.jabatan.trim() ? data.jabatan.trim() : undefined,
      organisasi: typeof data.organisasi === 'string' && data.organisasi.trim() ? data.organisasi.trim() : undefined,
      phone: typeof data.phone === 'string' && data.phone.trim() ? data.phone.trim() : undefined,
    };
  } catch (err) {
    return {
      role: 'operator',
      active: true,
      profileError: formatFirestoreRoleError(err, uid),
    };
  }
}
