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

function parseRoleField(value: unknown): { role: AuthRole; recognized: boolean; raw: string } {
  const raw = typeof value === 'string' ? value.trim() : '';
  const normalized = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (
    normalized === 'superadmin' ||
    normalized === 'super_admin' ||
    normalized === 'admin' ||
    normalized === 'administrator'
  ) {
    return { role: 'superadmin', recognized: true, raw };
  }
  if (normalized === 'operator' || normalized === 'petugas' || normalized === 'staff') {
    return { role: 'operator', recognized: true, raw };
  }
  if (normalized === 'ketua' || normalized === 'viewer') {
    return { role: 'ketua', recognized: true, raw };
  }
  return { role: 'operator', recognized: false, raw };
}

function formatFirestoreRoleError(err: unknown, uid: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  const message = err instanceof Error ? err.message : '';

  if (code === 'permission-denied' || message.toLowerCase().includes('permission')) {
    return `Izin membaca profil Firestore (users/${uid}) ditolak (permission-denied). Pastikan Firestore Security Rules mengizinkan baca untuk request.auth.uid == userId lalu klik "Muat Ulang Peran". Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`;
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
        profileError: `Dokumen profil users/${uid} belum dibuat di Firestore. Buat dokumen dengan field role ("superadmin" atau "operator") dan active (true), lalu klik "Muat Ulang Peran". Sementara akses dibatasi sebagai Operator (tidak otomatis keluar).`,
      };
    }

    const data = snapshot.data() as Record<string, unknown>;
    const parsedRole = parseRoleField(data.role ?? data.Role);
    const active = typeof data.active === 'boolean' ? data.active : true;

    return {
      role: parsedRole.role,
      active,
      fullName: typeof data.fullName === 'string' && data.fullName.trim() ? data.fullName.trim() : undefined,
      jabatan: typeof data.jabatan === 'string' && data.jabatan.trim() ? data.jabatan.trim() : undefined,
      organisasi: typeof data.organisasi === 'string' && data.organisasi.trim() ? data.organisasi.trim() : undefined,
      phone: typeof data.phone === 'string' && data.phone.trim() ? data.phone.trim() : undefined,
      profileError: parsedRole.recognized
        ? undefined
        : `Field role pada dokumen users/${uid} ${parsedRole.raw ? `("${parsedRole.raw}") tidak dikenali` : 'belum diisi'}. Gunakan nilai "superadmin" atau "operator", lalu klik "Muat Ulang Peran". Sementara akses dibatasi sebagai Operator.`,
    };
  } catch (err) {
    return {
      role: 'operator',
      active: true,
      profileError: formatFirestoreRoleError(err, uid),
    };
  }
}
