import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  FileText,
  MapPin,
  PieChart,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ExtractedRecord,
  OrganizationItem,
  OrganizationLevel,
  PengurusItem,
  UploadedDocument,
  WorkspaceTab,
} from '../types';
import {
  calculateGenderStats,
  resolveGender,
} from '../utils/demographics';

interface BerandaViewProps {
  records: ExtractedRecord[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  documents: UploadedDocument[];
  onNavigateTab: (tab: WorkspaceTab) => void;
  onTriggerUpload?: () => void;
  readOnly?: boolean;
}

type GenderScope = 'anggota' | 'pengurus' | 'semua';

const LEVEL_ORDER: OrganizationLevel[] = [
  'DPD',
  'DPC',
  'DPRt',
  'Sayap',
  'Komunitas',
  'Lainnya',
];

interface OrgTargetConfig {
  dpd: number;
  dpc: number;
  dprt: number;
}

const ORG_TARGETS_STORAGE_KEY = 'dokumensheet_org_targets_v1';
const DEFAULT_ORG_TARGETS: OrgTargetConfig = {
  dpd: 1,
  dpc: 42, // 42 Kecamatan di Kabupaten Garut
  dprt: 442, // 421 Desa + 21 Kelurahan di Kabupaten Garut
};

function loadOrgTargets(): OrgTargetConfig {
  if (typeof window === 'undefined') return DEFAULT_ORG_TARGETS;
  try {
    const raw = window.localStorage.getItem(ORG_TARGETS_STORAGE_KEY);
    if (!raw) return DEFAULT_ORG_TARGETS;
    const parsed = JSON.parse(raw) as Partial<OrgTargetConfig>;
    return {
      dpd: typeof parsed.dpd === 'number' && parsed.dpd > 0 ? Math.round(parsed.dpd) : DEFAULT_ORG_TARGETS.dpd,
      dpc: typeof parsed.dpc === 'number' && parsed.dpc > 0 ? Math.round(parsed.dpc) : DEFAULT_ORG_TARGETS.dpc,
      dprt: typeof parsed.dprt === 'number' && parsed.dprt > 0 ? Math.round(parsed.dprt) : DEFAULT_ORG_TARGETS.dprt,
    };
  } catch {
    return DEFAULT_ORG_TARGETS;
  }
}

function formatPct(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0%';
  return value % 1 === 0 ? `${value.toFixed(0)}%` : `${value.toFixed(1)}%`;
}

function getIndonesianGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 19) return 'Selamat sore';
  return 'Selamat malam';
}

function getIndonesianDateLabel(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return new Date().toLocaleDateString('id-ID');
  }
}

export const BerandaView: React.FC<BerandaViewProps> = ({
  records,
  organizations,
  pengurus,
  documents,
  onNavigateTab,
  readOnly = false,
}) => {
  const [genderScope, setGenderScope] = useState<GenderScope>('anggota');
  const [orgTargets, setOrgTargets] = useState<OrgTargetConfig>(() => loadOrgTargets());
  const [editingTargets, setEditingTargets] = useState(false);

  const updateOrgTarget = (key: keyof OrgTargetConfig, value: number) => {
    const safeVal = Math.max(1, Math.round(Number.isFinite(value) ? value : 1));
    setOrgTargets((prev) => {
      const next = { ...prev, [key]: safeVal };
      try {
        window.localStorage.setItem(ORG_TARGETS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota issues
      }
      return next;
    });
  };

  const greeting = useMemo(() => getIndonesianGreeting(), []);
  const todayLabel = useMemo(() => getIndonesianDateLabel(), []);

  const anggotaGender = useMemo(() => calculateGenderStats(records), [records]);
  const pengurusGender = useMemo(() => calculateGenderStats(pengurus), [pengurus]);

  const combinedGender = useMemo(() => {
    const linkedIds = new Set(
      pengurus.map((p) => p.memberRecordId).filter(Boolean) as string[]
    );
    const unlinkedPengurus = pengurus.filter(
      (p) => !p.memberRecordId || !linkedIds.has(p.memberRecordId)
    );
    return calculateGenderStats([...records, ...unlinkedPengurus]);
  }, [records, pengurus]);

  const activeGenderStats =
    genderScope === 'anggota'
      ? anggotaGender
      : genderScope === 'pengurus'
        ? pengurusGender
        : combinedGender;

  const regionSummary = useMemo(() => {
    const kecSet = new Set<string>();
    const desaSet = new Set<string>();
    const byKec = new Map<
      string,
      {
        label: string;
        desas: Set<string>;
        total: number;
        male: number;
        female: number;
        unknown: number;
      }
    >();

    for (const rec of records) {
      const kecRaw = rec.kecamatan.trim();
      const desaRaw = rec.desaKelurahan.trim();
      if (kecRaw) kecSet.add(kecRaw.toLowerCase());
      if (desaRaw) desaSet.add(`${kecRaw.toLowerCase()}::${desaRaw.toLowerCase()}`);

      const key = kecRaw ? kecRaw.toLowerCase() : '__kosong__';
      const label = kecRaw || 'Belum Diisi';
      let entry = byKec.get(key);
      if (!entry) {
        entry = {
          label,
          desas: new Set<string>(),
          total: 0,
          male: 0,
          female: 0,
          unknown: 0,
        };
        byKec.set(key, entry);
      }
      entry.total += 1;
      if (desaRaw) entry.desas.add(desaRaw.toLowerCase());
      const g = resolveGender(rec);
      if (g === 'L') entry.male += 1;
      else if (g === 'P') entry.female += 1;
      else entry.unknown += 1;
    }

    const rows = Array.from(byKec.values()).sort((a, b) => b.total - a.total);
    return {
      kecamatanCount: kecSet.size,
      desaCount: desaSet.size,
      rows,
    };
  }, [records]);

  const orgStats = useMemo(() => {
    let aktif = 0;
    let pembentukan = 0;
    let nonaktif = 0;
    const pengurusCountByOrg = new Map<string, number>();

    for (const p of pengurus) {
      pengurusCountByOrg.set(
        p.organizationId,
        (pengurusCountByOrg.get(p.organizationId) || 0) + 1
      );
    }

    const levelCounts = new Map<
      OrganizationLevel,
      { orgs: number; aktif: number; pembentukan: number; pengurus: number; withPengurus: number }
    >();
    for (const lvl of LEVEL_ORDER) {
      levelCounts.set(lvl, { orgs: 0, aktif: 0, pembentukan: 0, pengurus: 0, withPengurus: 0 });
    }

    for (const org of organizations) {
      if (org.status === 'aktif') aktif++;
      else if (org.status === 'pembentukan') pembentukan++;
      else nonaktif++;

      const bucket = levelCounts.get(org.tingkat) || {
        orgs: 0,
        aktif: 0,
        pembentukan: 0,
        pengurus: 0,
        withPengurus: 0,
      };
      const pCount = pengurusCountByOrg.get(org.id) || 0;
      bucket.orgs += 1;
      if (org.status === 'aktif') bucket.aktif += 1;
      else if (org.status === 'pembentukan') bucket.pembentukan += 1;
      bucket.pengurus += pCount;
      if (pCount > 0) bucket.withPengurus += 1;
      levelCounts.set(org.tingkat, bucket);
    }

    const orgsWithPengurus = organizations.filter(
      (o) => (pengurusCountByOrg.get(o.id) || 0) > 0
    ).length;

    const dpd = levelCounts.get('DPD')!;
    const dpc = levelCounts.get('DPC')!;
    const dprt = levelCounts.get('DPRt')!;

    return {
      aktif,
      pembentukan,
      nonaktif,
      orgsWithPengurus,
      dpdCount: dpd.orgs,
      dpcCount: dpc.orgs,
      dprtCount: dprt.orgs,
      dpd,
      dpc,
      dprt,
      byLevel: LEVEL_ORDER.map((level) => ({
        level,
        orgs: levelCounts.get(level)?.orgs || 0,
        aktif: levelCounts.get(level)?.aktif || 0,
        pengurus: levelCounts.get(level)?.pengurus || 0,
      })),
    };
  }, [organizations, pengurus]);

  const orgProgress = useMemo(() => {
    const calcPct = (count: number, target: number) =>
      target > 0 ? Math.min(100, (count / target) * 100) : 0;

    const dpdPct = calcPct(orgStats.dpdCount, orgTargets.dpd);
    const dpcPct = calcPct(orgStats.dpcCount, orgTargets.dpc);
    const dprtPct = calcPct(orgStats.dprtCount, orgTargets.dprt);

    const totalStructuralCount = orgStats.dpdCount + orgStats.dpcCount + orgStats.dprtCount;
    const totalStructuralTarget = orgTargets.dpd + orgTargets.dpc + orgTargets.dprt;
    const overallPct = calcPct(totalStructuralCount, totalStructuralTarget);
    const aktifPct = organizations.length > 0 ? (orgStats.aktif / organizations.length) * 100 : 0;
    const pengurusFilledPct =
      organizations.length > 0 ? (orgStats.orgsWithPengurus / organizations.length) * 100 : 0;

    return {
      dpdPct,
      dpcPct,
      dprtPct,
      totalStructuralCount,
      totalStructuralTarget,
      overallPct,
      aktifPct,
      pengurusFilledPct,
    };
  }, [orgStats, orgTargets, organizations.length]);

  const readyDocsCount = useMemo(
    () => documents.filter((d) => d.status === 'ready').length,
    [documents]
  );

  const recentDocuments = useMemo(
    () => [...documents].sort((a, b) => b.uploadedAt - a.uploadedAt).slice(0, 5),
    [documents]
  );

  const pengurusShareOfMembers =
    records.length > 0 ? Math.min(100, (pengurus.length / records.length) * 100) : 0;

  // Ring progress for female representation / identified gender ratio
  const ringRadius = 26;
  const ringCirc = 2 * Math.PI * ringRadius;
  const femaleRingDash = (activeGenderStats.femalePercent / 100) * ringCirc;
  const maleRingDash = (activeGenderStats.malePercent / 100) * ringCirc;
  const quotaMet = activeGenderStats.total > 0 && activeGenderStats.femalePercent >= 30;

  return (
    <div className="flex flex-col gap-6">
      {/* Crimson Gradient Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-red-500/20 bg-gradient-to-r from-[#A51118] via-[#7C0D14] to-[#4A080E] px-6 py-6 sm:px-8 sm:py-7">
        {/* Subtle decorative concentric radial rings on right */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 h-64 w-64 rounded-full bg-white/[0.04]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-4 right-8 h-40 w-40 rounded-full bg-white/[0.04]"
        />

        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {greeting}!
            </h2>
            <p className="mt-1 text-sm text-red-100/80">{todayLabel}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigateTab('database')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/15 bg-black/20 px-3.5 py-1.5 text-xs font-medium text-red-50 transition-colors hover:bg-black/35"
              >
                <span>Anggota</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 KPI Summary Cards (Matching Screenshot Structure) */}
      <section
        aria-label="Ringkasan kalkulasi utama"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        {/* Card 1: Anggota */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 transition-colors hover:border-white/[0.14]">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-blue-500/20 bg-blue-500/12 text-blue-400">
                <Users className="h-4 w-4" />
              </span>
              <span className="text-xs font-medium text-slate-400">Anggota</span>
            </div>
            <p className="mt-4 font-display text-3xl font-bold tracking-tight text-white tabular-nums">
              {records.length.toLocaleString('id-ID')}
            </p>
            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
              {regionSummary.kecamatanCount} kecamatan · {regionSummary.desaCount} desa/kelurahan
            </p>
          </div>
          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={() => onNavigateTab('database')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
            >
              <span>Lihat detail</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Card 2: Pengurus */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 transition-colors hover:border-white/[0.14]">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/12 text-violet-400">
                <Briefcase className="h-4 w-4" />
              </span>
              <span className="text-xs font-medium text-slate-400">Pengurus</span>
            </div>
            <p className="mt-4 font-display text-3xl font-bold tracking-tight text-white tabular-nums">
              {pengurus.length.toLocaleString('id-ID')}
            </p>
            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
              {pengurus.length > 0
                ? `${formatPct(pengurusShareOfMembers)} dari anggota · ${orgStats.orgsWithPengurus} unit`
                : 'Belum ada pengurus tercatat'}
            </p>
          </div>
          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={() => onNavigateTab('pengurus')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
            >
              <span>Lihat detail</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Card 3: Organisasi */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 transition-colors hover:border-white/[0.14]">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/12 text-amber-400">
                <Building2 className="h-4 w-4" />
              </span>
              <span className="text-xs font-medium text-slate-400">Organisasi</span>
            </div>
            <p className="mt-4 font-display text-3xl font-bold tracking-tight text-white tabular-nums">
              {organizations.length.toLocaleString('id-ID')}
            </p>
            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
              DPC {orgStats.dpcCount}/{orgTargets.dpc} ({formatPct(orgProgress.dpcPct)}) · DPRt{' '}
              {orgStats.dprtCount}/{orgTargets.dprt} ({formatPct(orgProgress.dprtPct)})
            </p>
          </div>
          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={() => onNavigateTab('organization')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
            >
              <span>Lihat detail</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Card 4: Persentase Jenis Kelamin (Pie Chart) */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#0D1322] p-5 transition-colors hover:border-white/[0.14]">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/12 text-emerald-400">
                  <PieChart className="h-4 w-4" />
                </span>
                <span className="text-xs font-medium text-slate-400">Jenis Kelamin</span>
              </div>
              {/* Mini SVG Pie Chart */}
              <div className="relative h-10 w-10 shrink-0">
                <svg viewBox="0 0 32 32" className="h-10 w-10 -rotate-90">
                  {(() => {
                    const total = anggotaGender.total || 1;
                    const malePct = anggotaGender.male / total;
                    const maleAngle = malePct * 360;
                    const r = 16;
                    const cx = 16;
                    const cy = 16;
                    // If 100% male or female
                    if (malePct >= 1) {
                      return <circle cx={cx} cy={cy} r="14" fill="#3B82F6" />;
                    }
                    if (malePct <= 0) {
                      return <circle cx={cx} cy={cy} r="14" fill="#F43F5E" />;
                    }
                    const rad = (maleAngle * Math.PI) / 180;
                    const x = cx + r * Math.cos(rad);
                    const y = cy + r * Math.sin(rad);
                    const largeArc = maleAngle > 180 ? 1 : 0;
                    const pathData = `M ${cx} ${cy} L ${cx + r} ${cy} A ${r} ${r} 0 ${largeArc} 1 ${x} ${y} Z`;
                    return (
                      <>
                        <circle cx={cx} cy={cy} r="14" fill="#F43F5E" />
                        <path d={pathData} fill="#3B82F6" />
                      </>
                    );
                  })()}
                </svg>
              </div>
            </div>
            <div className="mt-2 flex items-baseline gap-2 font-display text-2xl font-bold tracking-tight tabular-nums">
              <span className="text-blue-400">L {formatPct(anggotaGender.malePercent)}</span>
              <span className="text-sm font-normal text-slate-600">/</span>
              <span className="text-rose-400">P {formatPct(anggotaGender.femalePercent)}</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
              Laki-laki: {anggotaGender.male} · Perempuan: {anggotaGender.female}
            </p>
          </div>
          <div className="mt-4 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={() => onNavigateTab('database')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
            >
              <span>Buka Kelola Anggota</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Dedicated Statistik Organisasi Panel (DPD, DPC, DPRt & Persentase Capaian) */}
      <section
        aria-label="Statistik Organisasi"
        className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/12 text-amber-400">
              <Building2 className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Statistik Organisasi
              </h3>
              <p className="text-xs text-slate-400">
                Capaian pembentukan struktur DPD, DPC (Kecamatan), dan DPRt (Desa/Kelurahan)
              </p>
            </div>
          </div>

          {!readOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingTargets((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  editingTargets
                    ? 'border-red-500/40 bg-red-500/15 text-red-300'
                    : 'border-white/[0.08] bg-[#080C17] text-slate-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Atur Target</span>
              </button>
            </div>
          )}
        </div>

        {/* Optional Inline Target Editor */}
        {!readOnly && editingTargets && (
          <div className="grid grid-cols-1 gap-3 border-b border-white/[0.06] bg-[#0A0F1D] px-6 py-4 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>Target DPD (Kabupaten)</span>
              <input
                type="number"
                min={1}
                value={orgTargets.dpd}
                onChange={(e) => updateOrgTarget('dpd', Number(e.target.value))}
                className="rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-1.5 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>Target DPC (Jumlah Kecamatan)</span>
              <input
                type="number"
                min={1}
                value={orgTargets.dpc}
                onChange={(e) => updateOrgTarget('dpc', Number(e.target.value))}
                className="rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-1.5 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>Target DPRt (Jumlah Desa/Kelurahan)</span>
              <input
                type="number"
                min={1}
                value={orgTargets.dprt}
                onChange={(e) => updateOrgTarget('dprt', Number(e.target.value))}
                className="rounded-lg border border-white/[0.1] bg-[#080C17] px-3 py-1.5 font-mono text-xs text-white focus:border-red-500/60 focus:outline-none"
              />
            </label>
          </div>
        )}

        <div className="space-y-4 p-6">
          {/* 3 Main Structural Level Progress Cards: DPD, DPC, DPRt */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* DPD */}
            <div className="rounded-xl border border-white/[0.06] bg-[#0A0F1D] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block rounded bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-red-400">
                    DPD
                  </span>
                  <p className="mt-2 font-display text-xl font-bold text-white tabular-nums">
                    {orgStats.dpdCount}{' '}
                    <span className="text-sm font-normal text-slate-400">
                      dari {orgTargets.dpd} DPD
                    </span>
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-red-400 tabular-nums">
                  {formatPct(orgProgress.dpdPct)}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1B2438]">
                <div
                  className="h-full rounded-full bg-red-500 transition-all duration-300"
                  style={{ width: `${orgProgress.dpdPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span>Aktif: {orgStats.dpd.aktif}</span>
                <span>Pengurus: {orgStats.dpd.pengurus}</span>
              </div>
            </div>

            {/* DPC */}
            <div className="rounded-xl border border-white/[0.06] bg-[#0A0F1D] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-400">
                    DPC · KECAMATAN
                  </span>
                  <p className="mt-2 font-display text-xl font-bold text-white tabular-nums">
                    {orgStats.dpcCount}{' '}
                    <span className="text-sm font-normal text-slate-400">
                      dari {orgTargets.dpc} DPC
                    </span>
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-amber-400 tabular-nums">
                  {formatPct(orgProgress.dpcPct)}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1B2438]">
                <div
                  className="h-full rounded-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${orgProgress.dpcPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span>
                  Aktif: {orgStats.dpc.aktif} · Terisi Pengurus: {orgStats.dpc.withPengurus}
                </span>
                <span>{orgStats.dpc.pengurus} org</span>
              </div>
            </div>

            {/* DPRt */}
            <div className="rounded-xl border border-white/[0.06] bg-[#0A0F1D] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-block rounded bg-blue-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-400">
                    DPRt · DESA / KELURAHAN
                  </span>
                  <p className="mt-2 font-display text-xl font-bold text-white tabular-nums">
                    {orgStats.dprtCount}{' '}
                    <span className="text-sm font-normal text-slate-400">
                      dari {orgTargets.dprt} DPRt
                    </span>
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-blue-400 tabular-nums">
                  {formatPct(orgProgress.dprtPct)}
                </span>
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1B2438]">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all duration-300"
                  style={{ width: `${orgProgress.dprtPct}%` }}
                />
              </div>
              <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span>
                  Aktif: {orgStats.dprt.aktif} · Terisi Pengurus: {orgStats.dprt.withPengurus}
                </span>
                <span>{orgStats.dprt.pengurus} org</span>
              </div>
            </div>
          </div>

          {/* Summary Percentage Strip for Overall Coverage, Status Aktif & Kepengurusan */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/[0.06] bg-[#0A0F1D] px-4 py-3.5 sm:grid-cols-3">
            <div className="flex items-center justify-between gap-3 sm:border-r sm:border-white/[0.06] sm:pr-4">
              <span className="text-xs text-slate-400">Total Struktur Terbentuk</span>
              <span className="font-mono text-xs font-semibold text-white tabular-nums">
                {orgProgress.totalStructuralCount}/{orgProgress.totalStructuralTarget}{' '}
                <span className="text-amber-400">({formatPct(orgProgress.overallPct)})</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 sm:border-r sm:border-white/[0.06] sm:pr-4">
              <span className="text-xs text-slate-400">Status Organisasi Aktif</span>
              <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                {orgStats.aktif}/{organizations.length} ({formatPct(orgProgress.aktifPct)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-slate-400">Unit Sudah Ada Pengurus</span>
              <span className="font-mono text-xs font-semibold text-violet-400 tabular-nums">
                {orgStats.orgsWithPengurus}/{organizations.length} (
                {formatPct(orgProgress.pengurusFilledPct)})
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-6 py-3.5">
          <button
            type="button"
            onClick={() => onNavigateTab('organization')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
          >
            <span>Kelola data organisasi</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs text-slate-500 tabular-nums">
            Aktif: {orgStats.aktif} · Pembentukan: {orgStats.pembentukan} · Nonaktif:{' '}
            {orgStats.nonaktif}
          </span>
        </div>
      </section>

      {/* Main Analytics Panel: Kesiapan Gender & Kepatuhan Organisasi (Screenshot Signature Panel) */}
      <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/12 text-red-400">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Persentase Jenis Kelamin &amp; Kesiapan Organisasi
              </h3>
              <p className="text-xs text-slate-400">
                Kalkulasi otomatis dari digit ke-7 &amp; ke-8 NIK serta data kepengurusan
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Cakupan kalkulasi jenis kelamin"
            className="inline-flex rounded-lg border border-white/[0.08] bg-[#080C17] p-0.5 text-xs"
          >
            {(
              [
                { id: 'anggota', label: 'Anggota' },
                { id: 'pengurus', label: 'Pengurus' },
                { id: 'semua', label: 'Semua' },
              ] as Array<{ id: GenderScope; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={genderScope === tab.id}
                onClick={() => setGenderScope(tab.id)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  genderScope === tab.id
                    ? 'bg-[#192238] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          {/* Inner Overview Row with Progress Ring */}
          <div className="flex flex-col justify-between gap-5 rounded-xl border border-white/[0.06] bg-[#0A0F1D] p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                {/* SVG Pie Chart */}
                <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
                  <svg viewBox="0 0 32 32" className="h-16 w-16 -rotate-90">
                    {(() => {
                      const total = activeGenderStats.total || 1;
                      const malePct = activeGenderStats.male / total;
                      const maleAngle = malePct * 360;
                      const r = 16;
                      const cx = 16;
                      const cy = 16;
                      if (malePct >= 1) {
                        return <circle cx={cx} cy={cy} r="15" fill="#3B82F6" />;
                      }
                      if (malePct <= 0) {
                        return <circle cx={cx} cy={cy} r="15" fill="#F43F5E" />;
                      }
                      const rad = (maleAngle * Math.PI) / 180;
                      const x = cx + r * Math.cos(rad);
                      const y = cy + r * Math.sin(rad);
                      const largeArc = maleAngle > 180 ? 1 : 0;
                      const pathData = `M ${cx} ${cy} L ${cx + r} ${cy} A ${r} ${r} 0 ${largeArc} 1 ${x} ${y} Z`;
                      return (
                        <>
                          <circle cx={cx} cy={cy} r="15" fill="#F43F5E" />
                          <path d={pathData} fill="#3B82F6" />
                        </>
                      );
                    })()}
                  </svg>
                  <span className="pointer-events-none absolute font-mono text-xs font-bold text-white tabular-nums drop-shadow">
                    {activeGenderStats.total}
                  </span>
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-display text-sm font-bold text-white uppercase tracking-wide">
                      Komposisi Gender {genderScope}
                    </h4>
                    <span className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-300">
                      {genderScope === 'anggota'
                        ? 'KTA'
                        : genderScope === 'pengurus'
                          ? 'STRUKTUR'
                          : 'TOTAL'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">
                    {activeGenderStats.knownTotal} dari {activeGenderStats.total} data teridentifikasi jenis kelaminnya
                  </p>
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      Keterwakilan perempuan: {formatPct(activeGenderStats.femalePercent)}
                    </span>
                  </p>
                </div>
              </div>

              {/* Dual Ratio Bar */}
              <div className="w-full max-w-xs space-y-2">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="text-blue-400 font-medium">
                    Laki-laki {formatPct(activeGenderStats.malePercent)}
                  </span>
                  <span className="text-rose-400 font-medium">
                    Perempuan {formatPct(activeGenderStats.femalePercent)}
                  </span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#1B2438]">
                  <div
                    className="h-full bg-blue-500 transition-all duration-300"
                    style={{ width: `${activeGenderStats.malePercent}%` }}
                  />
                  <div
                    className="h-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${activeGenderStats.femalePercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 6 Status Tiles (Matching Screenshot's 6 Tinted Tiles Row) */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="flex flex-col items-center justify-center rounded-lg border border-blue-500/15 bg-blue-500/[0.07] px-3 py-3 text-center">
                <span className="font-mono text-base font-semibold text-blue-400 tabular-nums">
                  {activeGenderStats.male}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-300">
                  Laki-laki ({formatPct(activeGenderStats.malePercent)})
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-lg border border-rose-500/15 bg-rose-500/[0.07] px-3 py-3 text-center">
                <span className="font-mono text-base font-semibold text-rose-400 tabular-nums">
                  {activeGenderStats.female}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-300">
                  Perempuan ({formatPct(activeGenderStats.femalePercent)})
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-3 text-center">
                <span className="font-mono text-base font-semibold text-slate-300 tabular-nums">
                  {activeGenderStats.unknown}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-400">
                  Belum Terdeteksi
                </span>
              </div>

              <div
                className={`flex flex-col items-center justify-center rounded-lg border px-3 py-3 text-center ${
                  quotaMet
                    ? 'border-emerald-500/20 bg-emerald-500/[0.07]'
                    : 'border-red-500/20 bg-red-500/[0.08]'
                }`}
              >
                {quotaMet ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <XCircle className="h-4 w-4 text-red-400" />
                )}
                <span className="mt-1 text-[11px] text-slate-300">
                  Kuota 30% Gender
                </span>
              </div>

              <div
                className={`flex flex-col items-center justify-center rounded-lg border px-3 py-3 text-center ${
                  orgStats.aktif > 0
                    ? 'border-emerald-500/20 bg-emerald-500/[0.07]'
                    : 'border-white/[0.07] bg-white/[0.03]'
                }`}
              >
                <span className="font-mono text-base font-semibold text-emerald-400 tabular-nums">
                  {orgStats.aktif}/{organizations.length}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-300">
                  Organisasi Aktif
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/[0.07] px-3 py-3 text-center">
                <span className="font-mono text-base font-semibold text-emerald-400 tabular-nums">
                  {readyDocsCount}
                </span>
                <span className="mt-0.5 text-[11px] text-slate-300">
                  Dokumen Valid
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.06] px-6 py-3.5">
          <button
            type="button"
            onClick={() => onNavigateTab('organization')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-red-500 transition-colors hover:text-red-400"
          >
            <span>Lihat statistik organisasi &amp; pengurus</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <span className="hidden text-xs text-slate-500 sm:inline tabular-nums">
            {orgStats.byLevel
              .filter((b) => b.orgs > 0)
              .map((b) => `${b.level}: ${b.orgs}`)
              .join(' · ') || 'Belum ada tingkatan organisasi'}
          </span>
        </div>
      </section>

      {/* Bottom 2-Column Section: Sebaran Wilayah + Aktivitas Terbaru */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sebaran Anggota per Kecamatan */}
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <MapPin className="h-4 w-4 text-red-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                Sebaran Anggota per Kecamatan
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('database')}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-500 hover:text-red-400"
            >
              <span>Kelola Anggota</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {regionSummary.rows.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-400">
              Belum ada data anggota. Unggah dokumen PDF atau formulir untuk melihat sebaran wilayah.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.06] bg-[#0A0F1D] font-semibold text-slate-400">
                    <th className="w-10 px-5 py-3 text-right font-mono">No</th>
                    <th className="px-4 py-3">Kecamatan</th>
                    <th className="px-3 py-3 text-right">Desa</th>
                    <th className="px-3 py-3 text-right">Laki-laki</th>
                    <th className="px-3 py-3 text-right">Perempuan</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="w-36 px-5 py-3">Proporsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {regionSummary.rows.map((row, idx) => {
                    const share = records.length > 0 ? (row.total / records.length) * 100 : 0;
                    return (
                      <tr key={row.label} className="hover:bg-white/[0.02]">
                        <td className="px-5 py-3 text-right font-mono text-slate-500 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-100">{row.label}</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-400 tabular-nums">
                          {row.desas.size}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-blue-400 tabular-nums">
                          {row.male}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-rose-400 tabular-nums">
                          {row.female}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-white tabular-nums">
                          {row.total}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#1B2438]">
                              <div
                                className="h-full rounded-full bg-red-500"
                                style={{ width: `${share}%` }}
                              />
                            </div>
                            <span className="w-10 text-right font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatPct(share)}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Aktivitas Terbaru (Matching Screenshot Bottom Section) */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D1322] lg:col-span-4">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 text-slate-400" />
              <h3 className="font-display text-sm font-semibold text-white">
                Aktivitas Terbaru
              </h3>
            </div>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onNavigateTab('documents')}
                className="text-xs font-medium text-red-500 hover:text-red-400"
              >
                Semua
              </button>
            )}
          </div>

          <div className="flex-1 divide-y divide-white/[0.06]">
            {recentDocuments.length === 0 ? (
              <div className="px-6 py-10 text-center text-xs text-slate-500">
                Belum ada dokumen yang diunggah.
              </div>
            ) : (
              recentDocuments.map((doc) => {
                const count = records.filter((r) => r.sourceFileId === doc.id).length;
                return (
                  <div
                    key={doc.id}
                    className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-white/[0.02]"
                  >
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#131B2E] text-slate-400">
                      <FileText className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-100">
                        {doc.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                        {doc.status === 'ready'
                          ? `${count} data terekstrak`
                          : doc.status === 'processing'
                            ? 'Sedang mengekstrak...'
                            : doc.status === 'queued'
                              ? 'Dalam antrean'
                              : 'Gagal diproses'}
                        {' · '}
                        {doc.kind.toUpperCase()}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
