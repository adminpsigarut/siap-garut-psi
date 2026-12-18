import { GenderCode } from '../types';

export type ResolvedGender = 'L' | 'P' | 'unknown';

/**
 * Infers gender from an Indonesian 16-digit NIK:
 * Digits 7-8 (0-based indices 6..8) encode the birth day:
 *   01-31 -> Laki-laki ('L')
 *   41-71 -> Perempuan ('P') (birth day + 40)
 */
export function inferGenderFromNik(nik?: string): ResolvedGender {
  if (!nik) return 'unknown';
  const digits = nik.replace(/\D/g, '');
  if (digits.length < 12) return 'unknown';
  const dayCode = Number(digits.slice(6, 8));
  if (!Number.isFinite(dayCode)) return 'unknown';
  if (dayCode >= 1 && dayCode <= 31) return 'L';
  if (dayCode >= 41 && dayCode <= 71) return 'P';
  return 'unknown';
}

export function resolveGender(person: {
  jenisKelamin?: GenderCode;
  nik?: string;
}): ResolvedGender {
  if (person.jenisKelamin === 'L' || person.jenisKelamin === 'P') {
    return person.jenisKelamin;
  }
  return inferGenderFromNik(person.nik);
}

export function formatGenderLabel(gender: ResolvedGender): string {
  if (gender === 'L') return 'Laki-laki';
  if (gender === 'P') return 'Perempuan';
  return 'Belum terdeteksi';
}

export interface GenderStats {
  total: number;
  male: number;
  female: number;
  unknown: number;
  knownTotal: number;
  malePercent: number;
  femalePercent: number;
  unknownPercent: number;
}

export function calculateGenderStats(
  items: Array<{ jenisKelamin?: GenderCode; nik?: string }>
): GenderStats {
  let male = 0;
  let female = 0;
  let unknown = 0;

  for (const item of items) {
    const g = resolveGender(item);
    if (g === 'L') male++;
    else if (g === 'P') female++;
    else unknown++;
  }

  const total = items.length;
  const knownTotal = male + female;
  const denom = total > 0 ? total : 1;

  return {
    total,
    male,
    female,
    unknown,
    knownTotal,
    malePercent: total > 0 ? (male / denom) * 100 : 0,
    femalePercent: total > 0 ? (female / denom) * 100 : 0,
    unknownPercent: total > 0 ? (unknown / denom) * 100 : 0,
  };
}
