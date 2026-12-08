export const ACADEMIC_YEARS = [
  '2025-2026',
  '2026-2027',
  '2027-2028',
  '2028-2029',
  '2029-2030',
] as const;

export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export const DEFAULT_ACADEMIC_YEAR: AcademicYear = '2026-2027';

export const ACADEMIC_YEAR_STORAGE_KEY = 'sraenoy_active_academic_year_v1';

export function normalizeAcademicYear(raw?: string | null): AcademicYear {
  const clean = String(raw || '').trim();
  if ((ACADEMIC_YEARS as readonly string[]).includes(clean)) {
    return clean as AcademicYear;
  }
  return DEFAULT_ACADEMIC_YEAR;
}

export function getStoredAcademicYear(): AcademicYear {
  if (typeof window === 'undefined') return DEFAULT_ACADEMIC_YEAR;
  try {
    return normalizeAcademicYear(window.localStorage.getItem(ACADEMIC_YEAR_STORAGE_KEY));
  } catch {
    return DEFAULT_ACADEMIC_YEAR;
  }
}

export function setStoredAcademicYear(year: string): AcademicYear {
  const normalized = normalizeAcademicYear(year);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(ACADEMIC_YEAR_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

export function toKhmerAcademicYear(year: string): string {
  return String(year || DEFAULT_ACADEMIC_YEAR).replace(/\d/g, (d) => KH_DIGITS[Number(d)] ?? d);
}

export const SCHOLARSHIP_PRESET_TYPES = [
  'មជជ',
  'PB',
  'Peach Foundation',
  'ផ្សេងៗ',
] as const;

export function getStudentScholarshipLabel(profile?: {
  scholarshipType?: string;
  scholarshipCustom?: string;
}): string {
  const type = String(profile?.scholarshipType || '').trim();
  const custom = String(profile?.scholarshipCustom || '').trim();
  if (!type) return custom;
  if (type === 'ផ្សេងៗ') return custom || 'ផ្សេងៗ';
  return type;
}
