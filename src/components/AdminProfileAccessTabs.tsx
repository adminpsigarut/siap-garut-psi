import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCircle2,
  UserX,
  X,
} from 'lucide-react';
import { AuthRole, AuthUser } from '../types';

function formatDateTime(ts?: number): string {
  if (!ts) return 'Belum pernah masuk';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString('id-ID');
  }
}

interface AdminProfileSectionProps {
  currentUser: AuthUser;
  authToken: string;
  onProfileUpdated: (token: string, user: AuthUser) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const AdminProfileSection: React.FC<AdminProfileSectionProps> = ({
  currentUser,
  authToken,
  onProfileUpdated,
  onNotify,
}) => {
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [username, setUsername] = useState(currentUser.username);
  const [jabatan, setJabatan] = useState(currentUser.jabatan);
  const [organisasi, setOrganisasi] = useState(currentUser.organisasi);
  const [email, setEmail] = useState(currentUser.email);
  const [phone, setPhone] = useState(currentUser.phone);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    setFullName(currentUser.fullName);
    setUsername(currentUser.username);
    setJabatan(currentUser.jabatan);
    setOrganisasi(currentUser.organisasi);
    setEmail(currentUser.email);
    setPhone(currentUser.phone);
  }, [currentUser]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !username.trim()) {
      onNotify('error', 'Nama lengkap dan username wajib diisi.');
      return;
    }
    setSavingProfile(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim(),
          jabatan: jabatan.trim(),
          organisasi: organisasi.trim(),
          email: email.trim(),
          phone: phone.trim(),
        }),
      });
      const payload = (await resp.json()) as {
        ok?: boolean;
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!resp.ok || !payload.user || !payload.token) {
        onNotify('error', payload.error || 'Gagal memperbarui profil admin.');
        return;
      }
      onProfileUpdated(payload.token, payload.user);
      onNotify('success', 'Data Profil Admin berhasil diperbarui.');
    } catch {
      onNotify('error', 'Terjadi kesalahan saat menyimpan profil admin.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) {
      onNotify('error', 'Isi password saat ini dan password baru.');
      return;
    }
    if (newPassword.length < 6) {
      onNotify('error', 'Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('error', 'Konfirmasi password baru tidak cocok.');
      return;
    }

    setSavingPassword(true);
    try {
      const resp = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const payload = (await resp.json()) as {
        ok?: boolean;
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!resp.ok || !payload.user || !payload.token) {
        onNotify('error', payload.error || 'Gagal mengubah password.');
        return;
      }
      onProfileUpdated(payload.token, payload.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify('success', 'Password Admin berhasil diperbarui.');
    } catch {
      onNotify('error', 'Terjadi kesalahan saat mengubah password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const initials = (currentUser.fullName || currentUser.username || 'AD')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Admin Identity Summary + Editable Profile Form */}
      <div className="flex flex-col gap-5 lg:col-span-7">
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-600/20 font-display text-base font-bold text-red-400 border border-red-500/30">
                {initials || 'AD'}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-semibold text-white">
                    {currentUser.fullName}
                  </h2>
                  <span className="rounded border border-red-500/30 bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-300 uppercase">
                    Admin
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  @{currentUser.username} · {currentUser.jabatan || 'Administrator'}
                </p>
              </div>
            </div>
            <div className="text-right text-[11px] text-slate-400">
              <p>Login terakhir</p>
              <p className="mt-0.5 font-mono text-slate-300">
                {formatDateTime(currentUser.lastLoginAt)}
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-400">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Username Login</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Jabatan</label>
                <input
                  type="text"
                  value={jabatan}
                  onChange={(e) => setJabatan(e.target.value)}
                  placeholder="Administrator Utama"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Unit Organisasi</label>
                <input
                  type="text"
                  value={organisasi}
                  onChange={(e) => setOrganisasi(e.target.value)}
                  placeholder="DPD PSI Kabupaten Garut"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Email</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@email.com"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Nomor Telepon</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
              <p className="text-[11px] text-slate-500">
                Terdaftar sejak {formatDateTime(currentUser.createdAt)}
              </p>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {savingProfile ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>{savingProfile ? 'Menyimpan...' : 'Simpan Profil Admin'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Right: Security & Change Password */}
      <div className="flex flex-col gap-5 lg:col-span-5">
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
          <div className="flex items-center gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Keamanan &amp; Password Admin
              </h2>
              <p className="text-xs text-slate-400">
                Ganti password akun secara berkala untuk menjaga keamanan data
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3.5 p-5">
            {currentUser.isDefaultPassword && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  Akun masih menggunakan password default. Disarankan segera mengganti password
                  Anda.
                </span>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Password Saat Ini
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Masukkan password saat ini"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Password Baru (min. 6 karakter)
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan password baru"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Konfirmasi Password Baru
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200"
              >
                {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showPasswords ? 'Sembunyikan' : 'Tampilkan password'}</span>
              </button>

              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/15 px-4 py-2 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/25 disabled:opacity-50"
              >
                {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{savingPassword ? 'Memperbarui...' : 'Ubah Password'}</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};

interface AccessManagementSectionProps {
  currentUser: AuthUser;
  authToken: string;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const AccessManagementSection: React.FC<AccessManagementSectionProps> = ({
  currentUser,
  authToken,
  onNotify,
}) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  // Create Account form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AuthRole>('ketua');
  const [jabatan, setJabatan] = useState('Ketua DPD PSI Garut');
  const [organisasi, setOrganisasi] = useState('DPD PSI Kabupaten Garut');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [showCreatePass, setShowCreatePass] = useState(false);

  // Reset Password inline modal
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/auth/users', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as { users?: AuthUser[] };
      if (Array.isArray(data.users)) {
        setUsers(data.users);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !username.trim() || password.length < 6) {
      onNotify('error', 'Lengkapi nama lengkap, username, dan password (minimal 6 karakter).');
      return;
    }

    setCreating(true);
    try {
      const resp = await fetch('/api/auth/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim(),
          password,
          role,
          jabatan: jabatan.trim(),
          organisasi: organisasi.trim(),
          email: email.trim(),
          phone: phone.trim(),
        }),
      });

      const payload = (await resp.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!resp.ok || !payload.user) {
        onNotify('error', payload.error || 'Gagal membuat akun baru.');
        return;
      }

      setUsers((prev) => [...prev, payload.user!]);
      setFullName('');
      setUsername('');
      setPassword('');
      setEmail('');
      setPhone('');
      setRole('ketua');
      setJabatan('Ketua DPD PSI Garut');
      onNotify(
        'success',
        `Akun ${payload.user.role === 'ketua' ? 'Ketua' : 'Admin'} (@${payload.user.username}) berhasil dibuat.`
      );
    } catch {
      onNotify('error', 'Gagal terhubung ke server saat membuat akun.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (user: AuthUser) => {
    try {
      const resp = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ active: !user.active }),
      });
      const payload = (await resp.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!resp.ok || !payload.user) {
        onNotify('error', payload.error || 'Gagal memperbarui status akun.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === user.id ? payload.user! : u)));
      onNotify(
        'success',
        `Akun @${user.username} ${payload.user.active ? 'diaktifkan' : 'dinonaktifkan'}.`
      );
    } catch {
      onNotify('error', 'Gagal memperbarui status akun.');
    }
  };

  const handleDeleteUser = async (user: AuthUser) => {
    try {
      const resp = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const payload = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok) {
        onNotify('error', payload.error || 'Gagal menghapus akun.');
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      onNotify('success', `Akun @${user.username} berhasil dihapus.`);
    } catch {
      onNotify('error', 'Gagal menghapus akun.');
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPasswordVal.length < 6) {
      onNotify('error', 'Password baru minimal 6 karakter.');
      return;
    }
    setSavingReset(true);
    try {
      const resp = await fetch(`/api/auth/users/${encodeURIComponent(resetTarget.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ password: resetPasswordVal }),
      });
      const payload = (await resp.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!resp.ok || !payload.user) {
        onNotify('error', payload.error || 'Gagal mereset password akun.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === resetTarget.id ? payload.user! : u)));
      onNotify('success', `Password akun @${resetTarget.username} berhasil diperbarui.`);
      setResetTarget(null);
      setResetPasswordVal('');
    } catch {
      onNotify('error', 'Gagal mereset password akun.');
    } finally {
      setSavingReset(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Create New Account Card */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500/15 text-red-400">
              <Shield className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Buat Akun Akses WebApp (Ketua / Admin)
              </h2>
              <p className="text-xs text-slate-400">
                Akun Ketua hanya dapat memantau data — tidak melihat menu Pengaturan dan tidak bisa menambah atau mengedit data
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateAccount} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-slate-400">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama Ketua / Pengguna"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Username *</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="ketua_garut"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">
                Password * (min. 6)
              </label>
              <div className="relative mt-1.5">
                <input
                  type={showCreatePass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#080C17] py-2 pr-9 pl-3 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePass((v) => !v)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-white"
                  aria-label="Tampilkan password"
                >
                  {showCreatePass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Tingkat Akses *</label>
              <select
                value={role}
                onChange={(e) => {
                  const nextRole = e.target.value as AuthRole;
                  setRole(nextRole);
                  if (nextRole === 'ketua' && jabatan === 'Administrator') {
                    setJabatan('Ketua DPD PSI Garut');
                  } else if (nextRole === 'admin' && jabatan === 'Ketua DPD PSI Garut') {
                    setJabatan('Administrator');
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              >
                <option value="ketua">Ketua (Hanya Lihat — Tanpa Pengaturan)</option>
                <option value="admin">Admin (Akses Penuh)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Jabatan</label>
              <input
                type="text"
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                placeholder="Ketua DPD / Ketua DPC"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Unit Organisasi</label>
              <input
                type="text"
                value={organisasi}
                onChange={(e) => setOrganisasi(e.target.value)}
                placeholder="DPD PSI Kabupaten Garut"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Email (Opsional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ketua@email.com"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400">Telepon (Opsional)</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              {role === 'ketua' ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-blue-400 shrink-0" />
                  <span>
                    Batasan <strong className="text-slate-200">Ketua</strong>: Menu Pengaturan disembunyikan, tidak dapat menambah, mengedit, atau menghapus data.
                  </span>
                </>
              ) : (
                <>
                  <Shield className="h-4 w-4 text-red-400 shrink-0" />
                  <span>
                    Akses <strong className="text-slate-200">Admin</strong>: Memiliki kontrol penuh atas seluruh menu, ekstraksi, ekspor, dan pengaturan.
                  </span>
                </>
              )}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{creating ? 'Membuat Akun...' : 'Buat Akun'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Registered Accounts List */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#0A0F1D] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <UserCircle2 className="h-4 w-4 text-slate-400" />
            <h3 className="font-display text-sm font-semibold text-white">
              Daftar Akun WebApp
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#080C17] px-2.5 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/[0.06] bg-[#0A0F1D]/60 font-semibold text-slate-400">
                <th className="px-4 py-3">Pengguna</th>
                <th className="px-4 py-3">Username</th>
                <th className="px-4 py-3">Hak Akses</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Login Terakhir</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Memuat daftar akun...
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">
                          {u.fullName}
                          {isSelf && (
                            <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                              (Anda)
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {u.jabatan || '-'}
                          {u.organisasi ? ` · ${u.organisasi}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-200">@{u.username}</td>
                      <td className="px-4 py-3">
                        {u.role === 'admin' ? (
                          <span className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/12 px-2 py-0.5 text-[11px] font-medium text-red-300">
                            Admin · Penuh
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded border border-blue-500/30 bg-blue-500/12 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                            Ketua · Hanya Lihat
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded border px-2 py-0.5 text-[11px] font-medium ${
                            u.active
                              ? 'border-emerald-500/25 bg-emerald-500/12 text-emerald-400'
                              : 'border-white/[0.1] bg-white/[0.04] text-slate-400'
                          }`}
                        >
                          {u.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-400">
                        {formatDateTime(u.lastLoginAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPasswordVal('');
                            }}
                            title="Reset password akun"
                            aria-label={`Reset password ${u.username}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-amber-300"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                          </button>

                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(u)}
                                title={u.active ? 'Nonaktifkan akun' : 'Aktifkan akun'}
                                aria-label={
                                  u.active ? `Nonaktifkan ${u.username}` : `Aktifkan ${u.username}`
                                }
                                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                              >
                                {u.active ? (
                                  <UserX className="h-3.5 w-3.5" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteUser(u)}
                                title="Hapus akun"
                                aria-label={`Hapus ${u.username}`}
                                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Reset Password Akun
                </h3>
                <p className="text-xs text-slate-400">
                  {resetTarget.fullName} (@{resetTarget.username})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleResetPasswordSubmit} className="space-y-4 p-5">
              <div>
                <label className="block text-xs font-medium text-slate-400">
                  Password Baru (minimal 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoFocus
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder="Masukkan password baru"
                  className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-2 text-xs text-white focus:border-red-500/60 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.05]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingReset}
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {savingReset ? 'Menyimpan...' : 'Simpan Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
