import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  ExtractedRecord,
  GenderCode,
  OrganizationItem,
  OrganizationLevel,
  OrganizationStatus,
  PengurusItem,
} from '../types';
import {
  formatGenderLabel,
  inferGenderFromNik,
  resolveGender,
} from '../utils/demographics';

interface OrganisasiViewProps {
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  records: ExtractedRecord[];
  onSaveOrganization: (org: OrganizationItem) => void;
  onDeleteOrganization: (orgId: string) => void;
  onBatchAddOrganizations: (orgs: OrganizationItem[]) => void;
  onSavePengurus: (item: PengurusItem) => void;
  onDeletePengurus: (id: string) => void;
  section?: 'organizations' | 'pengurus';
  initialOrgFilter?: string;
  createOrgTrigger?: number;
  createPengurusTrigger?: number;
  onNavigateToPengurus?: (orgId: string) => void;
  readOnly?: boolean;
  canDelete?: boolean;
}

type OrgSubTab = 'organizations' | 'pengurus';

const LEVEL_OPTIONS: OrganizationLevel[] = [
  'DPD',
  'DPC',
  'DPRt',
  'Sayap',
  'Komunitas',
  'Lainnya',
];

const JABATAN_SUGGESTIONS = [
  'Ketua',
  'Wakil Ketua',
  'Sekretaris',
  'Wakil Sekretaris',
  'Bendahara',
  'Wakil Bendahara',
  'Koordinator Bidang Organisasi',
  'Koordinator Bidang Kaderisasi',
  'Koordinator Bidang Perempuan',
  'Anggota Pengurus',
];

const STATUS_LABELS: Record<OrganizationStatus, { label: string; className: string }> = {
  aktif: {
    label: 'Aktif',
    className: 'border-emerald-500/25 bg-emerald-500/12 text-emerald-400',
  },
  pembentukan: {
    label: 'Pembentukan',
    className: 'border-amber-500/25 bg-amber-500/12 text-amber-400',
  },
  nonaktif: {
    label: 'Nonaktif',
    className: 'border-white/[0.1] bg-white/[0.04] text-slate-400',
  },
};

export const OrganisasiView: React.FC<OrganisasiViewProps> = ({
  organizations,
  pengurus,
  records,
  onSaveOrganization,
  onDeleteOrganization,
  onBatchAddOrganizations,
  onSavePengurus,
  onDeletePengurus,
  section,
  initialOrgFilter = 'all',
  createOrgTrigger = 0,
  createPengurusTrigger = 0,
  onNavigateToPengurus,
  readOnly = false,
  canDelete = true,
}) => {
  const [subTab, setSubTab] = useState<OrgSubTab>(section || 'organizations');

  // Organization filters
  const [orgSearch, setOrgSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');

  // Pengurus filters
  const [pengurusSearch, setPengurusSearch] = useState('');
  const [orgFilter, setOrgFilter] = useState<string>(initialOrgFilter);
  const [genderFilter, setGenderFilter] = useState<string>('all');

  useEffect(() => {
    if (section) {
      setSubTab(section);
    }
  }, [section]);

  useEffect(() => {
    if (initialOrgFilter) {
      setOrgFilter(initialOrgFilter);
    }
  }, [initialOrgFilter]);

  // Organization Modal State
  const [orgModalOpen, setOrgModalOpen] = useState(false);
  const [editingOrgId, setEditingOrgId] = useState<string | null>(null);
  const [orgForm, setOrgForm] = useState<{
    nama: string;
    tingkat: OrganizationLevel;
    kecamatan: string;
    desaKelurahan: string;
    alamatSekretariat: string;
    status: OrganizationStatus;
    catatan: string;
  }>({
    nama: '',
    tingkat: 'DPC',
    kecamatan: '',
    desaKelurahan: '',
    alamatSekretariat: '',
    status: 'aktif',
    catatan: '',
  });

  // Pengurus Modal State
  const [pengurusModalOpen, setPengurusModalOpen] = useState(false);
  const [editingPengurusId, setEditingPengurusId] = useState<string | null>(null);
  const [pengurusForm, setPengurusForm] = useState<{
    organizationId: string;
    memberRecordId: string;
    nama: string;
    nik: string;
    nomorAnggota: string;
    jabatan: string;
    jenisKelamin: GenderCode;
    nomorTelepon: string;
    periode: string;
  }>({
    organizationId: '',
    memberRecordId: '',
    nama: '',
    nik: '',
    nomorAnggota: '',
    jabatan: 'Ketua',
    jenisKelamin: '',
    nomorTelepon: '',
    periode: '2025 - 2030',
  });

  const orgsById = useMemo(() => {
    const map: Record<string, OrganizationItem> = {};
    for (const o of organizations) map[o.id] = o;
    return map;
  }, [organizations]);

  const memberRegionSuggestions = useMemo(() => {
    const kecSet = new Map<string, string>();
    const desaSet = new Map<string, string>();
    for (const r of records) {
      const k = r.kecamatan.trim();
      const d = r.desaKelurahan.trim();
      if (k && !kecSet.has(k.toLowerCase())) kecSet.set(k.toLowerCase(), k);
      if (d && !desaSet.has(d.toLowerCase())) desaSet.set(d.toLowerCase(), d);
    }
    return {
      kecamatan: Array.from(kecSet.values()).sort((a, b) => a.localeCompare(b, 'id')),
      desa: Array.from(desaSet.values()).sort((a, b) => a.localeCompare(b, 'id')),
    };
  }, [records]);

  const missingKecamatanOrgs = useMemo(() => {
    const existingKec = new Set(
      organizations
        .filter((o) => o.tingkat === 'DPC' && o.kecamatan.trim())
        .map((o) => o.kecamatan.trim().toLowerCase())
    );
    return memberRegionSuggestions.kecamatan.filter(
      (k) => !existingKec.has(k.toLowerCase())
    );
  }, [organizations, memberRegionSuggestions.kecamatan]);

  const pengurusCountByOrg = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of pengurus) {
      map.set(p.organizationId, (map.get(p.organizationId) || 0) + 1);
    }
    return map;
  }, [pengurus]);

  const getMatchingMemberCount = (org: OrganizationItem): number => {
    const kec = org.kecamatan.trim().toLowerCase();
    const desa = org.desaKelurahan.trim().toLowerCase();
    if (!kec && !desa) return records.length;
    return records.filter((r) => {
      if (desa) {
        const desaMatch = r.desaKelurahan.trim().toLowerCase() === desa;
        const kecMatch = !kec || r.kecamatan.trim().toLowerCase() === kec;
        return desaMatch && kecMatch;
      }
      return r.kecamatan.trim().toLowerCase() === kec;
    }).length;
  };

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    return organizations.filter((o) => {
      if (levelFilter !== 'all' && o.tingkat !== levelFilter) return false;
      if (!q) return true;
      return (
        o.nama.toLowerCase().includes(q) ||
        o.tingkat.toLowerCase().includes(q) ||
        o.kecamatan.toLowerCase().includes(q) ||
        o.desaKelurahan.toLowerCase().includes(q) ||
        o.alamatSekretariat.toLowerCase().includes(q)
      );
    });
  }, [organizations, orgSearch, levelFilter]);

  const filteredPengurus = useMemo(() => {
    const q = pengurusSearch.trim().toLowerCase();
    return pengurus.filter((p) => {
      if (orgFilter !== 'all' && p.organizationId !== orgFilter) return false;
      if (genderFilter !== 'all' && resolveGender(p) !== genderFilter) return false;
      if (!q) return true;
      const orgName = orgsById[p.organizationId]?.nama || '';
      return (
        p.nama.toLowerCase().includes(q) ||
        p.jabatan.toLowerCase().includes(q) ||
        p.nik.toLowerCase().includes(q) ||
        p.nomorAnggota.toLowerCase().includes(q) ||
        orgName.toLowerCase().includes(q)
      );
    });
  }, [pengurus, pengurusSearch, orgFilter, genderFilter, orgsById]);

  const openCreateOrgModal = () => {
    setEditingOrgId(null);
    setOrgForm({
      nama: '',
      tingkat: 'DPC',
      kecamatan: '',
      desaKelurahan: '',
      alamatSekretariat: '',
      status: 'aktif',
      catatan: '',
    });
    setOrgModalOpen(true);
  };

  useEffect(() => {
    if (!readOnly && createOrgTrigger > 0) {
      if (!section) setSubTab('organizations');
      setEditingOrgId(null);
      setOrgForm({
        nama: '',
        tingkat: 'DPC',
        kecamatan: '',
        desaKelurahan: '',
        alamatSekretariat: '',
        status: 'aktif',
        catatan: '',
      });
      setOrgModalOpen(true);
    }
  }, [createOrgTrigger, section, readOnly]);

  useEffect(() => {
    if (!readOnly && createPengurusTrigger > 0 && organizations.length > 0) {
      if (!section) setSubTab('pengurus');
      setEditingPengurusId(null);
      setPengurusForm({
        organizationId:
          orgFilter !== 'all' ? orgFilter : organizations[0]?.id || '',
        memberRecordId: '',
        nama: '',
        nik: '',
        nomorAnggota: '',
        jabatan: 'Ketua',
        jenisKelamin: '',
        nomorTelepon: '',
        periode: '2025 - 2030',
      });
      setPengurusModalOpen(true);
    }
  }, [createPengurusTrigger, organizations, orgFilter, section, readOnly]);

  const openEditOrgModal = (org: OrganizationItem) => {
    setEditingOrgId(org.id);
    setOrgForm({
      nama: org.nama,
      tingkat: org.tingkat,
      kecamatan: org.kecamatan,
      desaKelurahan: org.desaKelurahan,
      alamatSekretariat: org.alamatSekretariat,
      status: org.status,
      catatan: org.catatan,
    });
    setOrgModalOpen(true);
  };

  const handleSubmitOrg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgForm.nama.trim()) return;
    const existing = editingOrgId ? orgsById[editingOrgId] : undefined;
    const item: OrganizationItem = {
      id: existing?.id || `org-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nama: orgForm.nama.trim(),
      tingkat: orgForm.tingkat,
      kecamatan: orgForm.kecamatan.trim(),
      desaKelurahan: orgForm.desaKelurahan.trim(),
      alamatSekretariat: orgForm.alamatSekretariat.trim(),
      status: orgForm.status,
      catatan: orgForm.catatan.trim(),
      createdAt: existing?.createdAt || Date.now(),
    };
    onSaveOrganization(item);
    setOrgModalOpen(false);
  };

  const handleAutoCreateFromRegions = () => {
    if (missingKecamatanOrgs.length === 0) return;
    const now = Date.now();
    const created: OrganizationItem[] = missingKecamatanOrgs.map((kec, idx) => ({
      id: `org-auto-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      nama: `DPC Kecamatan ${kec}`,
      tingkat: 'DPC',
      kecamatan: kec,
      desaKelurahan: '',
      alamatSekretariat: '',
      status: 'aktif',
      catatan: 'Dibuat otomatis dari sebaran kecamatan anggota',
      createdAt: now + idx,
    }));
    onBatchAddOrganizations(created);
  };

  const openCreatePengurusModal = (defaultOrgId?: string) => {
    setEditingPengurusId(null);
    setPengurusForm({
      organizationId:
        defaultOrgId ||
        (orgFilter !== 'all' ? orgFilter : organizations[0]?.id || ''),
      memberRecordId: '',
      nama: '',
      nik: '',
      nomorAnggota: '',
      jabatan: 'Ketua',
      jenisKelamin: '',
      nomorTelepon: '',
      periode: '2025 - 2030',
    });
    setPengurusModalOpen(true);
  };

  const openEditPengurusModal = (item: PengurusItem) => {
    setEditingPengurusId(item.id);
    setPengurusForm({
      organizationId: item.organizationId,
      memberRecordId: item.memberRecordId || '',
      nama: item.nama,
      nik: item.nik,
      nomorAnggota: item.nomorAnggota,
      jabatan: item.jabatan,
      jenisKelamin: item.jenisKelamin || '',
      nomorTelepon: item.nomorTelepon,
      periode: item.periode,
    });
    setPengurusModalOpen(true);
  };

  const handleSelectMemberForPengurus = (recordId: string) => {
    if (!recordId) {
      setPengurusForm((prev) => ({ ...prev, memberRecordId: '' }));
      return;
    }
    const rec = records.find((r) => r.id === recordId);
    if (!rec) return;
    const inferred = resolveGender(rec);
    setPengurusForm((prev) => ({
      ...prev,
      memberRecordId: rec.id,
      nama: rec.nama,
      nik: rec.nik,
      nomorAnggota: rec.nomorAnggota,
      nomorTelepon: rec.nomorTelepon,
      jenisKelamin: inferred === 'L' || inferred === 'P' ? inferred : prev.jenisKelamin,
    }));
  };

  const handleSubmitPengurus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pengurusForm.nama.trim() || !pengurusForm.organizationId) return;
    const existing = editingPengurusId
      ? pengurus.find((p) => p.id === editingPengurusId)
      : undefined;
    const item: PengurusItem = {
      id: existing?.id || `png-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      organizationId: pengurusForm.organizationId,
      memberRecordId: pengurusForm.memberRecordId || undefined,
      nama: pengurusForm.nama.trim(),
      nik: pengurusForm.nik.trim(),
      nomorAnggota: pengurusForm.nomorAnggota.trim(),
      jabatan: pengurusForm.jabatan.trim() || 'Pengurus',
      jenisKelamin: pengurusForm.jenisKelamin,
      nomorTelepon: pengurusForm.nomorTelepon.trim(),
      periode: pengurusForm.periode.trim(),
      createdAt: existing?.createdAt || Date.now(),
    };
    onSavePengurus(item);
    setPengurusModalOpen(false);
  };

  const detectedFormGender = inferGenderFromNik(pengurusForm.nik);

  const activeView: OrgSubTab = section || subTab;

  return (
    <div className="flex flex-col gap-5">
      {/* Sub-tabs (only shown when OrganisasiView is not locked to a dedicated sidebar menu) */}
      {!section && (
        <div className="flex items-center gap-6 border-b border-white/[0.08] px-1">
          <button
            type="button"
            onClick={() => setSubTab('organizations')}
            className={`flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeView === 'organizations'
                ? 'border-red-500 text-red-400'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <Building2 className="h-4 w-4" />
            <span>Daftar Organisasi</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('pengurus')}
            className={`flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors ${
              activeView === 'pengurus'
                ? 'border-red-500 text-red-400'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            <span>Struktur Pengurus</span>
          </button>
        </div>
      )}

      {/* TAB 1: DAFTAR ORGANISASI */}
      {activeView === 'organizations' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
            <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={orgSearch}
                  onChange={(e) => setOrgSearch(e.target.value)}
                  placeholder="Cari nama organisasi, kecamatan, desa..."
                  className="w-full rounded-lg border border-white/[0.08] bg-[#080C17] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <select
                value={levelFilter}
                onChange={(e) => setLevelFilter(e.target.value)}
                aria-label="Filter Tingkat Organisasi"
                className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="all">Semua Tingkat</option>
                {LEVEL_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                {missingKecamatanOrgs.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoCreateFromRegions}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-500/35 bg-red-500/12 px-3.5 py-2 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Buat DPC dari {missingKecamatanOrgs.length} Kecamatan</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={openCreateOrgModal}
                  className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Organisasi</span>
                </button>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
            {organizations.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/[0.08] bg-[#131B2E] text-slate-400">
                  <Building2 className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-base font-semibold text-white">
                  Belum ada organisasi terdaftar
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-400">
                  {readOnly
                    ? 'Belum ada unit organisasi yang ditambahkan oleh Admin.'
                    : 'Buat unit organisasi (DPD, DPC, DPRt, atau Sayap) untuk mengelompokkan pengurus dan memantau kalkulasi di Beranda.'}
                </p>
                {!readOnly && (
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={openCreateOrgModal}
                      className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah Organisasi</span>
                    </button>
                    {missingKecamatanOrgs.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoCreateFromRegions}
                        className="flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-red-500/40 hover:text-red-400"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Buat Otomatis dari Wilayah Anggota ({missingKecamatanOrgs.length})</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#0A0F1D] text-xs font-semibold text-slate-400">
                      <th className="w-12 px-4 py-3 text-right font-mono">No</th>
                      <th className="min-w-[200px] px-4 py-3">Nama Organisasi</th>
                      <th className="w-24 px-3 py-3">Tingkat</th>
                      <th className="min-w-[180px] px-3 py-3">Wilayah</th>
                      <th className="px-3 py-3 text-right">Pengurus</th>
                      <th className="px-3 py-3 text-right">Anggota Wilayah</th>
                      <th className="w-28 px-3 py-3">Status</th>
                      {!readOnly && <th className="w-28 px-4 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {filteredOrgs.length === 0 ? (
                      <tr>
                        <td colSpan={readOnly ? 7 : 8} className="px-4 py-10 text-center text-slate-400">
                          Tidak ada organisasi yang cocok dengan pencarian.
                        </td>
                      </tr>
                    ) : (
                      filteredOrgs.map((org, idx) => {
                        const pCount = pengurusCountByOrg.get(org.id) || 0;
                        const mCount = getMatchingMemberCount(org);
                        const statusInfo = STATUS_LABELS[org.status];
                        return (
                          <tr key={org.id} className="hover:bg-white/[0.025]">
                            <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-100">{org.nama}</p>
                              {org.alamatSekretariat && (
                                <p className="mt-0.5 truncate text-[11px] text-slate-500 max-w-xs">
                                  {org.alamatSekretariat}
                                </p>
                              )}
                            </td>
                            <td className="px-3 py-3 font-mono font-medium text-slate-300">
                              {org.tingkat}
                            </td>
                            <td className="px-3 py-3 text-slate-300">
                              {org.kecamatan || org.desaKelurahan ? (
                                <span>
                                  {[
                                    org.kecamatan ? `Kec. ${org.kecamatan}` : '',
                                    org.desaKelurahan ? `Desa ${org.desaKelurahan}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              ) : (
                                <span className="text-slate-500">Seluruh Wilayah</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  if (onNavigateToPengurus) {
                                    onNavigateToPengurus(org.id);
                                  } else {
                                    setOrgFilter(org.id);
                                    setSubTab('pengurus');
                                  }
                                }}
                                className="inline-flex items-center gap-1 font-mono font-medium text-red-400 hover:underline tabular-nums"
                                title="Lihat daftar pengurus organisasi ini"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>{pCount}</span>
                              </button>
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3.5 w-3.5 text-slate-500" />
                                {mCount}
                              </span>
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusInfo.className}`}
                              >
                                {statusInfo.label}
                              </span>
                            </td>
                            {!readOnly && (
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openCreatePengurusModal(org.id)}
                                    title="Tambah pengurus ke organisasi ini"
                                    aria-label={`Tambah pengurus ${org.nama}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-500/15 hover:text-red-400"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditOrgModal(org)}
                                    title="Edit organisasi"
                                    aria-label={`Edit ${org.nama}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteOrganization(org.id)}
                                      title="Hapus organisasi"
                                      aria-label={`Hapus ${org.nama}`}
                                      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: STRUKTUR PENGURUS */}
      {activeView === 'pengurus' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0D1322] p-4">
            <div className="flex flex-1 flex-wrap items-center gap-2.5 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={pengurusSearch}
                  onChange={(e) => setPengurusSearch(e.target.value)}
                  placeholder="Cari nama pengurus, jabatan, NIK..."
                  className="w-full rounded-lg border border-white/[0.08] bg-[#080C17] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <select
                value={orgFilter}
                onChange={(e) => setOrgFilter(e.target.value)}
                aria-label="Filter Organisasi"
                className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="all">Semua Organisasi</option>
                {organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nama}
                  </option>
                ))}
              </select>

              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                aria-label="Filter Jenis Kelamin"
                className="rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs font-medium text-slate-200 focus:border-red-500/60 focus:outline-none"
              >
                <option value="all">Semua Jenis Kelamin</option>
                <option value="L">Laki-laki</option>
                <option value="P">Perempuan</option>
              </select>
            </div>

            {!readOnly && (
              <button
                type="button"
                disabled={organizations.length === 0}
                onClick={() => openCreatePengurusModal()}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Pengurus</span>
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
            {organizations.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <Building2 className="h-6 w-6 text-slate-500" />
                <p className="mt-3 text-sm font-medium text-white">
                  {readOnly ? 'Belum ada organisasi terdaftar' : 'Buat organisasi terlebih dahulu'}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  Setiap pengurus perlu terhubung ke sebuah unit organisasi (misalnya DPD, DPC, atau DPRt).
                </p>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setSubTab('organizations');
                      openCreateOrgModal();
                    }}
                    className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
                  >
                    Tambah Organisasi Pertama
                  </button>
                )}
              </div>
            ) : pengurus.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <UserCheck className="h-6 w-6 text-slate-500" />
                <p className="mt-3 text-sm font-medium text-white">
                  Belum ada pengurus terdaftar
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  {readOnly
                    ? 'Belum ada data struktur pengurus yang ditambahkan oleh Admin.'
                    : 'Anda dapat memilih langsung dari data anggota yang sudah terekstrak atau mengisi data pengurus secara manual.'}
                </p>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => openCreatePengurusModal()}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Pengurus</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.08] bg-[#0A0F1D] text-xs font-semibold text-slate-400">
                      <th className="w-12 px-4 py-3 text-right font-mono">No</th>
                      <th className="min-w-[190px] px-4 py-3">Nama &amp; NIK</th>
                      <th className="min-w-[150px] px-3 py-3">Jabatan</th>
                      <th className="min-w-[180px] px-3 py-3">Organisasi</th>
                      <th className="w-32 px-3 py-3">Jenis Kelamin</th>
                      <th className="min-w-[130px] px-3 py-3">Telepon</th>
                      <th className="w-28 px-3 py-3">Periode</th>
                      {!readOnly && <th className="w-24 px-4 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-xs">
                    {filteredPengurus.length === 0 ? (
                      <tr>
                        <td colSpan={readOnly ? 7 : 8} className="px-4 py-10 text-center text-slate-400">
                          Tidak ada data pengurus yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredPengurus.map((item, idx) => {
                        const org = orgsById[item.organizationId];
                        const resolved = resolveGender(item);
                        return (
                          <tr key={item.id} className="hover:bg-white/[0.025]">
                            <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-100">{item.nama}</p>
                              <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                {item.nik || item.nomorAnggota || '-'}
                              </p>
                            </td>
                            <td className="px-3 py-3 font-medium text-slate-200">
                              {item.jabatan}
                            </td>
                            <td className="px-3 py-3 text-slate-300">
                              {org ? (
                                <span>
                                  {org.nama}{' '}
                                  <span className="font-mono text-[11px] text-slate-500">
                                    ({org.tingkat})
                                  </span>
                                </span>
                              ) : (
                                <span className="text-slate-500">-</span>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <span
                                className={`font-medium ${
                                  resolved === 'L'
                                    ? 'text-blue-400'
                                    : resolved === 'P'
                                      ? 'text-rose-400'
                                      : 'text-slate-500'
                                }`}
                              >
                                {formatGenderLabel(resolved)}
                              </span>
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-300 tabular-nums">
                              {item.nomorTelepon || '-'}
                            </td>
                            <td className="px-3 py-3 font-mono text-slate-400 tabular-nums">
                              {item.periode || '-'}
                            </td>
                            {!readOnly && (
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditPengurusModal(item)}
                                    title="Edit pengurus"
                                    aria-label={`Edit ${item.nama}`}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {canDelete && (
                                    <button
                                      type="button"
                                      onClick={() => onDeletePengurus(item.id)}
                                      title="Hapus pengurus"
                                      aria-label={`Hapus ${item.nama}`}
                                      className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-500/15 hover:text-red-400"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT ORGANISASI */}
      {orgModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setOrgModalOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <h3 className="font-display text-base font-semibold text-white">
                {editingOrgId ? 'Edit Organisasi' : 'Tambah Organisasi Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setOrgModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-white"
                aria-label="Tutup modal organisasi"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitOrg} className="space-y-4 px-6 py-5">
              <div>
                <label className="block text-xs font-medium text-slate-400">
                  Nama Organisasi *
                </label>
                <input
                  type="text"
                  required
                  value={orgForm.nama}
                  onChange={(e) => setOrgForm((p) => ({ ...p, nama: e.target.value }))}
                  placeholder="Contoh: DPC Kecamatan Karangpawitan"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400">Tingkat</label>
                  <select
                    value={orgForm.tingkat}
                    onChange={(e) =>
                      setOrgForm((p) => ({
                        ...p,
                        tingkat: e.target.value as OrganizationLevel,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    {LEVEL_OPTIONS.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">Status</label>
                  <select
                    value={orgForm.status}
                    onChange={(e) =>
                      setOrgForm((p) => ({
                        ...p,
                        status: e.target.value as OrganizationStatus,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="aktif">Aktif</option>
                    <option value="pembentukan">Dalam Pembentukan</option>
                    <option value="nonaktif">Nonaktif</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Kecamatan (opsional)
                  </label>
                  <input
                    type="text"
                    list="org-kecamatan-list"
                    value={orgForm.kecamatan}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, kecamatan: e.target.value }))
                    }
                    placeholder="Contoh: Karangpawitan"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                  <datalist id="org-kecamatan-list">
                    {memberRegionSuggestions.kecamatan.map((k) => (
                      <option key={k} value={k} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Desa/Kelurahan (opsional)
                  </label>
                  <input
                    type="text"
                    list="org-desa-list"
                    value={orgForm.desaKelurahan}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, desaKelurahan: e.target.value }))
                    }
                    placeholder="Contoh: Godog"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                  <datalist id="org-desa-list">
                    {memberRegionSuggestions.desa.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">
                  Alamat Sekretariat
                </label>
                <input
                  type="text"
                  value={orgForm.alamatSekretariat}
                  onChange={(e) =>
                    setOrgForm((p) => ({ ...p, alamatSekretariat: e.target.value }))
                  }
                  placeholder="Alamat kantor atau sekretariat"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">Catatan</label>
                <textarea
                  rows={2}
                  value={orgForm.catatan}
                  onChange={(e) => setOrgForm((p) => ({ ...p, catatan: e.target.value }))}
                  placeholder="Keterangan tambahan (opsional)"
                  className="mt-1 w-full resize-none rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  onClick={() => setOrgModalOpen(false)}
                  className="rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#1B2438]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
                >
                  {editingOrgId ? 'Simpan Perubahan' : 'Simpan Organisasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT PENGURUS */}
      {pengurusModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setPengurusModalOpen(false)}
        >
          <div
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/[0.1] bg-[#0D1322] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
              <h3 className="font-display text-base font-semibold text-white">
                {editingPengurusId ? 'Edit Data Pengurus' : 'Tambah Pengurus Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setPengurusModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.06] hover:text-white"
                aria-label="Tutup modal pengurus"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPengurus} className="space-y-4 px-6 py-5">
              {records.length > 0 && (
                <div className="rounded-lg border border-red-500/25 bg-red-500/[0.07] p-3">
                  <label className="block text-xs font-medium text-red-400">
                    Pilih dari Data Anggota (Isi Otomatis)
                  </label>
                  <select
                    value={pengurusForm.memberRecordId}
                    onChange={(e) => handleSelectMemberForPengurus(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="">-- Input manual atau pilih anggota --</option>
                    {records.map((rec) => (
                      <option key={rec.id} value={rec.id}>
                        {rec.nama || 'Tanpa Nama'}
                        {rec.kecamatan ? ` · Kec. ${rec.kecamatan}` : ''}
                        {rec.nik ? ` (${rec.nik})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Organisasi *
                  </label>
                  <select
                    required
                    value={pengurusForm.organizationId}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, organizationId: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="" disabled>
                      Pilih organisasi
                    </option>
                    {organizations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.nama} ({o.tingkat})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Jabatan *
                  </label>
                  <input
                    type="text"
                    required
                    list="jabatan-list"
                    value={pengurusForm.jabatan}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, jabatan: e.target.value }))
                    }
                    placeholder="Contoh: Ketua, Sekretaris"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                  <datalist id="jabatan-list">
                    {JABATAN_SUGGESTIONS.map((j) => (
                      <option key={j} value={j} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  value={pengurusForm.nama}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, nama: e.target.value }))}
                  placeholder="Nama lengkap pengurus"
                  className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400">NIK</label>
                  <input
                    type="text"
                    value={pengurusForm.nik}
                    onChange={(e) => setPengurusForm((p) => ({ ...p, nik: e.target.value }))}
                    placeholder="16 digit NIK"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Jenis Kelamin
                  </label>
                  <select
                    value={pengurusForm.jenisKelamin}
                    onChange={(e) =>
                      setPengurusForm((p) => ({
                        ...p,
                        jenisKelamin: e.target.value as GenderCode,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 text-xs text-slate-200 focus:border-red-500/60 focus:outline-none"
                  >
                    <option value="">
                      Otomatis dari NIK
                      {detectedFormGender !== 'unknown'
                        ? ` (${formatGenderLabel(detectedFormGender)})`
                        : ''}
                    </option>
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Nomor Telepon
                  </label>
                  <input
                    type="text"
                    value={pengurusForm.nomorTelepon}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, nomorTelepon: e.target.value }))
                    }
                    placeholder="08xxxxxxxxxx"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-400">
                    Periode Kepengurusan
                  </label>
                  <input
                    type="text"
                    value={pengurusForm.periode}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, periode: e.target.value }))
                    }
                    placeholder="2025 - 2030"
                    className="mt-1 w-full rounded-lg border border-white/[0.08] bg-[#080C17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-600 focus:border-red-500/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] pt-4">
                <button
                  type="button"
                  onClick={() => setPengurusModalOpen(false)}
                  className="rounded-lg border border-white/[0.12] bg-[#131B2E] px-4 py-2 text-xs font-medium text-slate-300 hover:bg-[#1B2438]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700"
                >
                  {editingPengurusId ? 'Simpan Perubahan' : 'Simpan Pengurus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
