import type { DatabaseSchema, Employee, InforRecord, StudentRecord } from '../src/types.ts';
import { normalizeName } from './masterImport.ts';

export interface SecSchoolAutoSummary {
  totalStudents: number;
  femaleStudents: number;
  lowerSecStudents: number;
  lowerSecFemale: number;
  upperSecStudents: number;
  upperSecFemale: number;
  scienceStudents: number;
  scienceFemale: number;
  socialStudents: number;
  socialFemale: number;
  vocationalStudents: number;
  vocationalFemale: number;
  g10Science: number;
  g10Social: number;
  g11Science: number;
  g11Social: number;
  g12Science: number;
  g12Social: number;
  totalClasses: number;
  totalStaff: number;
  femaleStaff: number;
  teachingStaff: number;
  nonTeachingStaff: number;
  contractStaff: number;
  disabilityStudents: number;
  healthStudents: number;
  vulnerableStudents: number;
  directorName: string;
  viceDirectorCount: number;
  utmX: string;
  utmY: string;
  generatedAt: string;
}

export interface SecSchoolAutoResult {
  fields: Record<string, string | boolean>;
  summary: SecSchoolAutoSummary;
}

/**
 * Standard WGS84 Latitude/Longitude -> UTM Zone 48N (Cambodia, central meridian 105°E)
 */
function wgs84ToUtm48N(latDeg: number, lonDeg: number): { utmX: string; utmY: string } {
  if (!Number.isFinite(latDeg) || !Number.isFinite(lonDeg) || (latDeg === 0 && lonDeg === 0)) {
    return { utmX: '', utmY: '' };
  }
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);

  const zone = Math.floor((lonDeg + 180) / 6) + 1;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = ep2 * cosLat * cosLat;
  const A = cosLat * (lon - lon0);

  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M =
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * lat -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * lat) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * lat) -
      ((35 * e6) / 3072) * Math.sin(6 * lat));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * Math.pow(A, 3)) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5)) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6)) / 720));

  if (latDeg < 0) northing += 10000000.0;

  return {
    utmX: String(Math.round(easting)),
    utmY: String(Math.round(northing)),
  };
}

function toArabicDigits(input: string): string {
  const map: Record<string, string> = {
    '០': '0',
    '១': '1',
    '២': '2',
    '៣': '3',
    '៤': '4',
    '៥': '5',
    '៦': '6',
    '៧': '7',
    '៨': '8',
    '៩': '9',
  };
  return String(input || '').replace(/[០-៩]/g, (ch) => map[ch] ?? ch);
}

function parseFlexibleDate(raw: string): { year: number; month: number; day: number } | null {
  const s = toArabicDigits(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  let m = s.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/);
  if (m) {
    const year = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (year >= 1930 && year <= 2030 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY or DD MM YYYY
  m = s.match(/^(\d{1,2})[-/. ]+(\d{1,2})[-/. ]+(\d{4})$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const year = parseInt(m[3], 10);
    if (year >= 1930 && year <= 2030 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // Fallback year only
  const ym = s.match(/\b(19\d{2}|20\d{2})\b/);
  if (ym) {
    return { year: parseInt(ym[1], 10), month: 1, day: 1 };
  }
  return null;
}

function formatDobSlash(raw: string): string {
  const d = parseFlexibleDate(raw);
  if (!d) return (raw || '').trim();
  return `${String(d.day).padStart(2, '0')} / ${String(d.month).padStart(2, '0')} / ${d.year}`;
}

/**
 * Official ASCF 2026-2027 age calculation: full completed years as of 01/11/2026
 */
function calcCensusAge(dob: string, refYear = 2026, refMonth = 11, refDay = 1): number | null {
  const d = parseFlexibleDate(dob);
  if (!d) return null;
  let age = refYear - d.year;
  if (refMonth < d.month || (refMonth === d.month && refDay < d.day)) {
    age -= 1;
  }
  return age;
}

function calcYearsExperience(startRaw: string, refYear = 2026, refMonth = 11, refDay = 1): number | null {
  const d = parseFlexibleDate(startRaw);
  if (!d) return null;
  let yrs = refYear - d.year;
  if (refMonth < d.month || (refMonth === d.month && refDay < d.day)) {
    yrs -= 1;
  }
  return Math.max(0, yrs);
}

function extractGradeNumber(className: string): number | null {
  const s = toArabicDigits(className || '').trim();
  const m = s.match(/^(1[0-2]|[7-9])/);
  if (!m) {
    const anyM = s.match(/(1[0-2]|[7-9])/);
    return anyM ? parseInt(anyM[1], 10) : null;
  }
  return parseInt(m[1], 10);
}

function isFemaleText(gender: string): boolean {
  const g = (gender || '').trim().toLowerCase();
  return g.includes('ស្រី') || g === 'f' || g === 'female' || g === '2';
}

type StreamTrack = 'science' | 'social' | 'vocational' | 'none';

function normalizeTrackClassKey(cls: string): string {
  return String(cls || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toUpperCase();
}

function parseStreamTrack(raw?: string): StreamTrack {
  const v = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!v || v === 'មិនមាន') return 'none';
  if (/វិជ្ជាជីវ|វិជ្ជាជិវ|បច្ចេកទេស|TVET|VOC/i.test(v)) return 'vocational';
  if (/សង្គម|SOC/i.test(v)) return 'social';
  if (/វិទ្យាសាស|វិទ្យាស្រ្ដ|វិទ្យាស្រ្ត|SCI/i.test(v)) return 'science';
  return 'none';
}

function resolveStudentStreamTrackExplicit(
  st: { className: string; profile?: StudentRecord['profile'] },
  classTracks: Record<string, string>
): StreamTrack {
  const fromProfile = parseStreamTrack(st.profile?.classTrack);
  if (fromProfile !== 'none') return fromProfile;
  const clsUpper = normalizeTrackClassKey(st.className || '');
  const fromClassMap = parseStreamTrack(classTracks[clsUpper]);
  if (fromClassMap !== 'none') return fromClassMap;
  return parseStreamTrack(st.className);
}

function resolveClassStreamTrack(
  clsUpper: string,
  studentsInClass: StudentRecord[],
  classTracks: Record<string, string>
): Exclude<StreamTrack, 'none'> {
  const fromClassMap = parseStreamTrack(classTracks[clsUpper]);
  if (fromClassMap !== 'none') return fromClassMap;
  const fromName = parseStreamTrack(clsUpper);
  if (fromName !== 'none') return fromName;

  const tally: Record<Exclude<StreamTrack, 'none'>, number> = {
    science: 0,
    social: 0,
    vocational: 0,
  };
  for (const st of studentsInClass) {
    const tr = parseStreamTrack(st.profile?.classTrack);
    if (tr !== 'none') tally[tr] += 1;
  }
  if (tally.vocational > tally.science && tally.vocational >= tally.social && tally.vocational > 0) {
    return 'vocational';
  }
  if (tally.social > tally.science && tally.social > 0) {
    return 'social';
  }
  return 'science';
}

function stripAdminPrefix(raw: string, prefixes: string[]): string {
  let out = (raw || '').trim();
  for (const p of prefixes) {
    if (out.startsWith(p)) {
      out = out.slice(p.length).trim();
    }
  }
  return out;
}

interface UnifiedStaff {
  id: string;
  nameKh: string;
  nameLatin: string;
  gender: string;
  isFemale: boolean;
  dob: string;
  level: string;
  subject: string;
  duty: string;
  phone: string;
  startDate: string;
  civilId: string;
  address: string;
  email: string;
  homeroomClass: string;
  frameworkRaw: string;
  educationRaw: string;
  statusRaw: string;
}

function buildUnifiedStaffList(db: DatabaseSchema): UnifiedStaff[] {
  const inforMap = new Map<string, InforRecord>();
  for (const rec of db.inforRecords || []) {
    if (rec.id) inforMap.set(rec.id.trim(), rec);
    if (rec.nameKh) inforMap.set(normalizeName(rec.nameKh), rec);
  }

  const seen = new Set<string>();
  const out: UnifiedStaff[] = [];

  for (const emp of db.employees || []) {
    if (emp.isDenied) continue;
    const key = normalizeName(emp.nameKh);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const inf = inforMap.get(emp.id?.trim() || '') || inforMap.get(key);
    const v = inf?.values || [];
    out.push({
      id: emp.id || inf?.id || '',
      nameKh: emp.nameKh,
      nameLatin: (v[2] || emp.nameLatin || '').trim(),
      gender: (v[3] || emp.gender || '').trim(),
      isFemale: isFemaleText(v[3] || emp.gender || ''),
      dob: (v[4] || emp.dob || '').trim(),
      level: (v[5] || emp.level || '').trim(),
      subject: (v[6] || emp.subject || '').trim(),
      duty: (v[7] || emp.duty || '').trim(),
      phone: (v[8] || emp.phone || '').trim(),
      startDate: (v[9] || '').trim(),
      civilId: (v[10] || '').trim(),
      address: (v[12] || '').trim(),
      email: (v[14] || '').trim(),
      homeroomClass: (v[15] || emp.homeroomClass || '').trim(),
      frameworkRaw: (v[17] || '').trim(),
      educationRaw: (v[18] || '').trim(),
      statusRaw: (v[24] || '').trim(),
    });
  }

  for (const inf of db.inforRecords || []) {
    const nameKh = (inf.nameKh || inf.values?.[1] || '').trim();
    const key = normalizeName(nameKh);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const v = inf.values || [];
    out.push({
      id: (inf.id || v[0] || '').trim(),
      nameKh,
      nameLatin: (v[2] || '').trim(),
      gender: (v[3] || '').trim(),
      isFemale: isFemaleText(v[3] || ''),
      dob: (v[4] || '').trim(),
      level: (v[5] || '').trim(),
      subject: (v[6] || '').trim(),
      duty: (v[7] || '').trim(),
      phone: (v[8] || '').trim(),
      startDate: (v[9] || '').trim(),
      civilId: (v[10] || '').trim(),
      address: (v[12] || '').trim(),
      email: (v[14] || '').trim(),
      homeroomClass: (v[15] || '').trim(),
      frameworkRaw: (v[17] || '').trim(),
      educationRaw: (v[18] || '').trim(),
      statusRaw: (v[24] || '').trim(),
    });
  }

  return out;
}

function isContractStaff(s: UnifiedStaff): boolean {
  const combined = `${s.level} ${s.duty} ${s.frameworkRaw} ${s.statusRaw}`;
  return /កិច្ចព្រមព្រៀង|កិច្ចសន្យា|ជួយបង្រៀន/.test(combined);
}

/**
 * Per MoEYS Prakas 256 (included in the official guide):
 * - Director in school with >= 5 classes (or >=8 classes) and Vice-Director in school with >= 8 classes
 *   are counted as Non-Teaching staff.
 * - Secretary, Accountant/Treasurer, Admin clerks are Non-Teaching staff.
 * - Librarian, Teachers, Technical Group Heads, Sports/ICT/Lab teachers are Teaching staff.
 */
function isNonTeachingStaff(s: UnifiedStaff, totalClasses: number): boolean {
  const d = s.duty || '';
  if (/នាយករង/.test(d)) return totalClasses >= 8;
  if (/នាយក/.test(d)) return totalClasses >= 5;
  if (/លេខា|ហេរញ្ញិក|គណនេយ្យ|រដ្ឋបាល|ឆ្មាំ|សន្តិសុខ/.test(d)) return true;
  return false;
}

/**
 * 0 = ក (Higher Secondary / Senior), 1 = ខ (Lower Secondary / Basic), 2 = គ (Primary)
 */
function detectFrameworkIndex(s: UnifiedStaff): 0 | 1 | 2 {
  const fw = (s.frameworkRaw || '').trim();
  if (/^ក/.test(fw)) return 0;
  if (/^ខ/.test(fw)) return 1;
  if (/^គ/.test(fw)) return 2;

  const lv = (s.level || '').trim();
  if (/ឧត្តម/.test(lv)) return 0;
  if (/មូលដ្ឋាន/.test(lv)) return 1;
  if (/បឋម/.test(lv)) return 2;
  return 0;
}

/**
 * Maps education degree string to Section 4.(ឃ) row index 0..9
 */
function detectEducationRowIndex(s: UnifiedStaff): number {
  const e = (s.educationRaw || '').trim();
  if (/បណ្ឌិត/.test(e) && !/អនុបណ្ឌិត/.test(e)) return 9;
  if (/ជាន់ខ្ពស់|អនុបណ្ឌិត|Master/i.test(e)) return 8;
  if (/បរិញ្ញាបត្ររង|ក្នុងមហាវិទ្យាល័យ/.test(e)) return 6;
  if (/បរិញ្ញាបត្រ|Bachelor/i.test(e)) return 7;
  if (/ធ្លាក់.*ទុតិយ|ក្នុងមធ្យមសិក្សាទុតិយ/.test(e)) return 4;
  if (/ទុតិយភូមិ|បាក់ឌុប|១២/.test(e)) return 5;
  if (/សញ្ញាបត្រ.*បឋមភូមិ|ឌីប្លូម/.test(e)) return 3;
  if (/ក្នុងមធ្យមសិក្សាបឋមភូមិ/.test(e)) return 2;
  if (/វិញ្ញាបនបត្របឋម/.test(e)) return 1;
  if (/ក្នុងបឋម/.test(e)) return 0;
  // Default fallback based on framework
  const fw = detectFrameworkIndex(s);
  return fw === 0 ? 7 : 5;
}

const SUBJECT_MATCHERS: Array<{ idx: number; re: RegExp; isStem?: boolean }> = [
  { idx: 0, re: /ភាសាខ្មែរ|អក្សរសាស|ខ្មែរ/ },
  { idx: 1, re: /គណិត/, isStem: true },
  { idx: 2, re: /ភូមិ/ },
  { idx: 3, re: /ប្រវត្តិ/ },
  { idx: 4, re: /រូប/, isStem: true },
  { idx: 5, re: /គីមី/, isStem: true },
  { idx: 6, re: /ជីវ/, isStem: true },
  { idx: 7, re: /ផែនដី/, isStem: true },
  { idx: 8, re: /ពលរដ្ឋ|សីលធម៌/ },
  { idx: 9, re: /សេដ្ឋកិច្ច/ },
  { idx: 10, re: /កីឡា|អប់រំកាយ|សុខភាព/ },
  { idx: 11, re: /បារាំង/ },
  { idx: 12, re: /អង់គ្លេស|english/i },
  { idx: 13, re: /ព័ត៌មាន|ពត៌មាន|ict|កុំព្យូទ័រ/i, isStem: true },
  { idx: 14, re: /បំណិន/ },
];

function matchPrimarySubjectIndex(rawSubject: string): number | null {
  const s = (rawSubject || '').trim();
  if (!s) return null;
  // Split dual subjects like "រូប-គីមី", "អង់គ្លេស-ខ្មែរ", "គណិត-រូប" and take the primary first token
  const primary = s.split(/[-–—/,]/)[0].trim() || s;
  for (const m of SUBJECT_MATCHERS) {
    if (m.re.test(primary)) return m.idx;
  }
  for (const m of SUBJECT_MATCHERS) {
    if (m.re.test(s)) return m.idx;
  }
  return null;
}

function isStemSubject(rawSubject: string): boolean {
  const s = (rawSubject || '').trim();
  if (!s) return false;
  return SUBJECT_MATCHERS.some((m) => m.isStem && m.re.test(s));
}

function incCount(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] || 0) + by;
}

export function computeSecSchoolAutoData(db: DatabaseSchema): SecSchoolAutoResult {
  const fields: Record<string, string | boolean> = {};
  const counts: Record<string, number> = {};

  const students: StudentRecord[] = db.studentsInfor || [];
  const staff = buildUnifiedStaffList(db);

  const normalizedClassTracks: Record<string, string> = {};
  Object.entries(db.homeroomClassTracks || {}).forEach(([k, v]) => {
    const normK = normalizeTrackClassKey(k);
    if (normK && v) normalizedClassTracks[normK] = v;
  });

  // ---------------- GPS & SCHOOL META (Page 1) ----------------
  const { utmX, utmY } = wgs84ToUtm48N(Number(db.settings?.latIn), Number(db.settings?.lonIn));
  if (utmX) fields.gps_utmx = utmX;
  if (utmY) fields.gps_utmy = utmY;

  // Group students by normalized class name to resolve class-level stream accurately
  const studentsByClass = new Map<string, StudentRecord[]>();
  for (const st of students) {
    const cls = normalizeTrackClassKey(st.className || '');
    if (!cls) continue;
    const arr = studentsByClass.get(cls);
    if (arr) arr.push(st);
    else studentsByClass.set(cls, [st]);
  }

  // Class inventory & level detection
  const classSetsByCol: Array<Set<string>> = Array.from({ length: 8 }, () => new Set<string>());
  const vocClassSets: Array<Set<string>> = Array.from({ length: 3 }, () => new Set<string>());
  let hasLowerSec = false;
  let hasUpperSec = false;

  for (const [cls, clsStudents] of studentsByClass.entries()) {
    const g = extractGradeNumber(cls);
    if (!g) continue;
    const clsTrack = resolveClassStreamTrack(cls, clsStudents, normalizedClassTracks);
    if (g >= 7 && g <= 9) {
      hasLowerSec = true;
      classSetsByCol[g - 7].add(cls);
    } else if (g === 10) {
      hasUpperSec = true;
      if (clsTrack === 'vocational') vocClassSets[0].add(cls);
      else classSetsByCol[3].add(cls);
    } else if (g === 11) {
      hasUpperSec = true;
      if (clsTrack === 'vocational') vocClassSets[1].add(cls);
      else if (clsTrack === 'social') classSetsByCol[5].add(cls);
      else classSetsByCol[4].add(cls);
    } else if (g === 12) {
      hasUpperSec = true;
      if (clsTrack === 'vocational') vocClassSets[2].add(cls);
      else if (clsTrack === 'social') classSetsByCol[7].add(cls);
      else classSetsByCol[6].add(cls);
    }
  }

  const totalClasses =
    classSetsByCol.reduce((acc, s) => acc + s.size, 0) +
    vocClassSets.reduce((acc, s) => acc + s.size, 0);

  if (hasLowerSec && hasUpperSec) fields.school_type = '3';
  else if (hasLowerSec) fields.school_type = '1';
  else if (hasUpperSec) fields.school_type = '2';

  fields.operation_type = vocClassSets.some((s) => s.size > 0) ? '3' : '1';
  fields.in_primary = '2';

  // ---------------- 1.(ក) DIRECTOR & 1.(គ) VICE DIRECTORS ----------------
  const director = staff.find((s) => /នាយក/.test(s.duty) && !/នាយករង/.test(s.duty));
  const viceDirectors = staff.filter((s) => /នាយករង/.test(s.duty)).slice(0, 6);

  // Build weekly timetable hours map per staff member
  const timetableByStaff = new Map<
    string,
    { hours: number; grades: Set<number>; subjects: Set<string>; stemGrades: Set<number> }
  >();
  for (const tt of db.timetable || []) {
    const key = normalizeName(tt.employee || '');
    if (!key) continue;
    let entry = timetableByStaff.get(key);
    if (!entry) {
      entry = { hours: 0, grades: new Set(), subjects: new Set(), stemGrades: new Set() };
      timetableByStaff.set(key, entry);
    }
    entry.hours += 1;
    const g = extractGradeNumber(tt.gradeClass || '');
    if (g) {
      entry.grades.add(g);
      if (isStemSubject(tt.subject || '')) entry.stemGrades.add(g);
    }
    if (tt.subject) entry.subjects.add(tt.subject.trim());
  }

  if (director) {
    fields.dir_name_kh = director.nameKh;
    if (director.nameLatin) fields.dir_name_en = director.nameLatin.toUpperCase();
    if (director.civilId) fields.dir_civil_id = director.civilId;
    if (director.dob) fields.dir_dob = formatDobSlash(director.dob);
    fields.dir_sex = director.isFemale ? '2' : '1';
    if (director.educationRaw) fields.dir_edu = director.educationRaw;
    const expYrs = calcYearsExperience(director.startDate);
    if (expYrs !== null) fields.dir_exp_edu = String(expYrs);
    const dirTT = timetableByStaff.get(normalizeName(director.nameKh));
    fields.dir_teach_hrs = String(dirTT ? dirTT.hours : 0);
    if (director.phone) fields.dir_phone = director.phone;
    if (director.email) fields.dir_email = director.email;
  }

  viceDirectors.forEach((vd, idx) => {
    const i = idx + 1;
    fields[`vd_${i}_name`] = (vd.nameLatin || vd.nameKh).toUpperCase();
    if (vd.dob) fields[`vd_${i}_dob`] = formatDobSlash(vd.dob);
    fields[`vd_${i}_sex`] = vd.isFemale ? '2' : '1';
    if (vd.educationRaw) fields[`vd_${i}_edu`] = vd.educationRaw;
  });

  // ---------------- 1.(ខ) SCHOOL INFO ----------------
  const org = db.settings?.orgInfo;
  if (org?.orgName) {
    fields.sch_name_now = org.orgName;
    fields.sch_name_prev = org.orgName;
  }
  const cleanCommune = stripAdminPrefix(org?.placeShort || '', ['ឃុំ', 'សង្កាត់']);
  const cleanDistrict = stripAdminPrefix(org?.district || '', ['ស្រុក', 'ក្រុង', 'ខណ្ឌ']);
  const cleanProvince = stripAdminPrefix(org?.province || '', ['ខេត្ត', 'រាជធានី']);

  // Derive village from director's local address if same commune
  let villageGuess = '';
  if (director?.address) {
    const parts = director.address
      .split(/[.,\s]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2 && (!cleanCommune || parts.some((p) => p.includes(cleanCommune)))) {
      villageGuess = stripAdminPrefix(parts[0], ['ភូមិ']);
    }
  }
  if (villageGuess) fields.sch_village = villageGuess;
  if (cleanCommune) fields.sch_commune = cleanCommune;
  if (cleanDistrict) fields.sch_district = cleanDistrict;
  if (cleanProvince) fields.sch_province = cleanProvince;

  fields.sch_loc = /រាជធានី|ក្រុង/.test(org?.district || '') ? '1' : '2';
  fields.sch_shifts = '2';
  fields.sch_float = '2';
  fields.sch_wat = '2';

  // ---------------- PAGE 2 & 3 & 4: STUDENTS ----------------
  let totalStudents = 0;
  let femaleStudents = 0;
  let lowerSecStudents = 0;
  let lowerSecFemale = 0;
  let upperSecStudents = 0;
  let upperSecFemale = 0;
  let scienceStudents = 0;
  let scienceFemale = 0;
  let socialStudents = 0;
  let socialFemale = 0;
  let vocationalStudents = 0;
  let vocationalFemale = 0;
  let g10Science = 0;
  let g10Social = 0;
  let g11Science = 0;
  let g11Social = 0;
  let g12Science = 0;
  let g12Social = 0;
  let disabilityStudents = 0;
  let healthStudents = 0;
  let vulnerableStudents = 0;

  for (const st of students) {
    const cls = (st.className || '').trim();
    const g = extractGradeNumber(cls);
    if (!g || g < 7 || g > 12) continue;

    totalStudents += 1;
    const isFem = isFemaleText(st.gender || st.values?.[2] || '');
    if (isFem) femaleStudents += 1;
    if (g <= 9) {
      lowerSecStudents += 1;
      if (isFem) lowerSecFemale += 1;
    } else {
      upperSecStudents += 1;
      if (isFem) upperSecFemale += 1;
    }

    const explicitTrack = resolveStudentStreamTrackExplicit(st, normalizedClassTracks);
    if (g >= 10) {
      const effectiveTrack =
        explicitTrack !== 'none' ? explicitTrack : g >= 11 ? 'science' : 'none';
      if (effectiveTrack === 'vocational') {
        vocationalStudents += 1;
        if (isFem) vocationalFemale += 1;
      } else if (effectiveTrack === 'social') {
        socialStudents += 1;
        if (isFem) socialFemale += 1;
        if (g === 10) g10Social += 1;
        else if (g === 11) g11Social += 1;
        else if (g === 12) g12Social += 1;
      } else if (effectiveTrack === 'science') {
        scienceStudents += 1;
        if (isFem) scienceFemale += 1;
        if (g === 10) g10Science += 1;
        else if (g === 11) g11Science += 1;
        else if (g === 12) g12Science += 1;
      }
    }

    const status = (st.profile?.studentStatus || 'សិស្សឡើងថ្នាក់').trim();
    const isRepeat = status.includes('ត្រួតថ្នាក់') || status.includes('ឡើងវិញ');
    const isTransferIn = status.includes('ផ្ទេរចូល');
    const isReentry = status.includes('ឡើងវិញ');

    const rawAge = calcCensusAge(st.dob || st.values?.[3] || '');
    // Fallback sensible grade age if DOB missing
    const age = rawAge !== null ? rawAge : g + 5;

    // 2.(ក) Age x Grade x New/Repeater respecting shaded cells so 0 students are dropped
    if (g >= 7 && g <= 9) {
      const gIdx = g - 7;
      const minR = isRepeat ? gIdx + 1 : gIdx;
      const rIdx = Math.max(minR, Math.min(7, age - 12));
      const cTot = isRepeat ? 2 : 0;
      const cFem = isRepeat ? 3 : 1;
      incCount(counts, `s2a_lsec_r${rIdx}_g${gIdx}_c${cTot}`);
      if (isFem) incCount(counts, `s2a_lsec_r${rIdx}_g${gIdx}_c${cFem}`);
    } else if (g === 10) {
      const gIdx = explicitTrack === 'vocational' ? 1 : 0;
      const minR = isRepeat ? 1 : 0;
      const rIdx = Math.max(minR, Math.min(6, age - 15));
      const cTot = isRepeat ? 2 : 0;
      const cFem = isRepeat ? 3 : 1;
      incCount(counts, `s2a_g10_r${rIdx}_g${gIdx}_c${cTot}`);
      if (isFem) incCount(counts, `s2a_g10_r${rIdx}_g${gIdx}_c${cFem}`);
    } else if (g === 11) {
      const gIdx =
        explicitTrack === 'vocational' ? 2 : explicitTrack === 'social' ? 1 : 0;
      const minR = isRepeat ? 2 : 1;
      const rIdx = Math.max(minR, Math.min(6, age - 15));
      const cTot = isRepeat ? 2 : 0;
      const cFem = isRepeat ? 3 : 1;
      incCount(counts, `s2a_g11_r${rIdx}_g${gIdx}_c${cTot}`);
      if (isFem) incCount(counts, `s2a_g11_r${rIdx}_g${gIdx}_c${cFem}`);
    } else if (g === 12) {
      const gIdx =
        explicitTrack === 'vocational' ? 2 : explicitTrack === 'social' ? 1 : 0;
      const minR = isRepeat ? 3 : 2;
      const rIdx = Math.max(minR, Math.min(6, age - 15));
      const cTot = isRepeat ? 2 : 0;
      const cFem = isRepeat ? 3 : 1;
      incCount(counts, `s2a_g12_r${rIdx}_g${gIdx}_c${cTot}`);
      if (isFem) incCount(counts, `s2a_g12_r${rIdx}_g${gIdx}_c${cFem}`);
    }

    // 2.(ខ) Disability, Health, Vulnerable per grade gi = 0..5
    const gi = g - 7;
    const disText = (st.profile?.disability || st.values?.[13] || '').trim();
    if (disText && !/^(គ្មាន|ទេ|none|-)$/i.test(disText)) {
      disabilityStudents += 1;
      incCount(counts, `s2b_dis_total_g${gi}_t`);
      if (isFem) incCount(counts, `s2b_dis_total_g${gi}_f`);

      let matchedType = false;
      const isDeafMute = /គរ.*ថ្លង់|ថ្លង់.*គរ/.test(disText);
      if (isDeafMute) {
        matchedType = true;
        incCount(counts, `s2b_dis_deafmute_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_deafmute_g${gi}_f`);
      }
      if (/ចលនា|ដៃ|ជើង|ដើរ/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_move_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_move_g${gi}_f`);
      }
      if (!isDeafMute && /ស្ដាប់|ស្តាប់|ត្រចៀក|ថ្លង់/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_hear_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_hear_g${gi}_f`);
      }
      if (!isDeafMute && /និយាយ|គរ/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_speak_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_speak_g${gi}_f`);
      }
      if (/មើល|ភ្នែក/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_see_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_see_g${gi}_f`);
      }
      if (/សរីរាង្គ/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_organ_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_organ_g${gi}_f`);
      }
      if (/សតិបញ្ញា|បញ្ញា/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_intel_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_intel_g${gi}_f`);
      }
      if (/ផ្លូវចិត្ត/.test(disText)) {
        matchedType = true;
        incCount(counts, `s2b_dis_mental_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_mental_g${gi}_f`);
      }
      if (!matchedType) {
        incCount(counts, `s2b_dis_other_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_dis_other_g${gi}_f`);
      }
    }

    const hltText = (st.profile?.health || st.values?.[14] || '').trim();
    if (hltText && !/^(គ្មាន|ទេ|ល្អ|ធម្មតា|none|-)$/i.test(hltText)) {
      healthStudents += 1;
      incCount(counts, `s2b_hlt_total_g${gi}_t`);
      if (isFem) incCount(counts, `s2b_hlt_total_g${gi}_f`);

      if (/អាហារូបត្ថម្ភ|ស្គម/.test(hltText)) {
        incCount(counts, `s2b_hlt_mal_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_hlt_mal_g${gi}_f`);
      } else {
        incCount(counts, `s2b_hlt_chron_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_hlt_chron_g${gi}_f`);
      }
    }

    const orpText = (st.profile?.orphan || st.values?.[11] || '').trim();
    const povText = (st.profile?.poverty || st.values?.[12] || '').trim();
    const famText = (st.profile?.familyDiff || st.values?.[15] || '').trim();

    const isOrphan = Boolean(orpText && !/^(គ្មាន|ទេ|none|-)$/i.test(orpText));
    const isPoor = Boolean(povText && !/^(គ្មាន|ទេ|none|-)$/i.test(povText));
    const isMig = /ផ្លាស់ទីលំនៅ|ផ្លាស់ប្ដូរ|ចំណាកស្រុក/.test(famText);
    const isHiv = /HIV|AIDS|អេដស៍/i.test(`${famText} ${hltText}`);
    const isDomv = /ហិង្សា|ហឹង្សា|លែងលះ|បោះបង់/.test(famText);
    const isLabor = /ពលកម្ម|កេងប្រវ័ញ្ច/.test(famText);

    if (isOrphan || isPoor || isMig || isHiv || isDomv || isLabor) {
      vulnerableStudents += 1;
      incCount(counts, `s2b_vul_total_g${gi}_t`);
      if (isFem) incCount(counts, `s2b_vul_total_g${gi}_f`);

      if (isMig) {
        incCount(counts, `s2b_vul_mig_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_mig_g${gi}_f`);
      }
      if (isOrphan) {
        incCount(counts, `s2b_vul_orp_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_orp_g${gi}_f`);
      }
      if (isHiv) {
        incCount(counts, `s2b_vul_hiv_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_hiv_g${gi}_f`);
      }
      if (isDomv) {
        incCount(counts, `s2b_vul_domv_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_domv_g${gi}_f`);
      }
      if (isLabor) {
        incCount(counts, `s2b_vul_labor_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_labor_g${gi}_f`);
      }
      if (isPoor) {
        incCount(counts, `s2b_vul_poor_g${gi}_t`);
        if (isFem) incCount(counts, `s2b_vul_poor_g${gi}_f`);
      }
    }

    // 2.(ង) Transfer-in row (r2)
    if (isTransferIn) {
      incCount(counts, `s2e_r2_g${gi}_t`);
      if (isFem) incCount(counts, `s2e_r2_g${gi}_f`);
    }

    // 2.(ច) Re-entry row (r0, grades 7-9 only)
    if (isReentry && gi <= 2) {
      incCount(counts, `s2f_r0_g${gi}_t`);
      if (isFem) incCount(counts, `s2f_r0_g${gi}_f`);
    }
  }

  // 2.(ង) Row 5: Scholarship students (from db.scholarshipStudents if populated, else poor-card students)
  const scholarshipList = Array.isArray(db.scholarshipStudents) ? db.scholarshipStudents : null;
  if (scholarshipList && scholarshipList.length > 0) {
    for (const sch of scholarshipList) {
      const g = extractGradeNumber(sch.className || sch.grade || '');
      if (!g || g < 7 || g > 12) continue;
      const gi = g - 7;
      incCount(counts, `s2e_r5_g${gi}_t`);
      if (isFemaleText(sch.gender || '')) incCount(counts, `s2e_r5_g${gi}_f`);
    }
  } else {
    for (const st of students) {
      const pov = (st.profile?.poverty || st.values?.[12] || '').trim();
      if (!pov || /^(គ្មាន|ទេ|none|-)$/i.test(pov)) continue;
      const g = extractGradeNumber(st.className || '');
      if (!g || g < 7 || g > 12) continue;
      const gi = g - 7;
      incCount(counts, `s2e_r5_g${gi}_t`);
      if (isFemaleText(st.gender || st.values?.[2] || '')) incCount(counts, `s2e_r5_g${gi}_f`);
    }
  }

  // 2.(ឆ) Academic results from studentMonthly (if any recorded)
  if (Array.isArray(db.studentMonthly) && db.studentMonthly.length > 0) {
    const studentById = new Map<string, StudentRecord>();
    for (const st of students) {
      if (st.studentId) studentById.set(st.studentId.trim(), st);
      if (st.studentName) studentById.set(normalizeName(st.studentName), st);
    }
    // Keep latest month grade per student
    const latestGradeByStudent = new Map<
      string,
      { monthNum: number; grade: string; className: string; isFem: boolean; track: StreamTrack }
    >();
    for (const m of db.studentMonthly) {
      const gStr = (m.grade || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D', 'E', 'F'].includes(gStr)) continue;
      const key = m.studentId?.trim() || normalizeName(m.studentName || '');
      if (!key) continue;
      const monthNum = parseInt(toArabicDigits(m.month || '0'), 10) || 0;
      const existing = latestGradeByStudent.get(key);
      if (!existing || monthNum >= existing.monthNum) {
        const stu =
          studentById.get(m.studentId?.trim() || '') ||
          studentById.get(normalizeName(m.studentName || ''));
        const resolvedClass = m.className || stu?.className || '';
        const track = stu
          ? resolveStudentStreamTrackExplicit(stu, normalizedClassTracks)
          : resolveStudentStreamTrackExplicit({ className: resolvedClass }, normalizedClassTracks);
        latestGradeByStudent.set(key, {
          monthNum,
          grade: gStr,
          className: resolvedClass,
          isFem: stu ? isFemaleText(stu.gender || '') : false,
          track,
        });
      }
    }
    const gradeRowMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };
    for (const rec of latestGradeByStudent.values()) {
      const rIdx = gradeRowMap[rec.grade];
      const g = extractGradeNumber(rec.className);
      if (rIdx === undefined || !g) continue;
      let cIdx = -1;
      if (g === 7) cIdx = 0;
      else if (g === 8) cIdx = 1;
      else if (g === 9) cIdx = 2;
      else if (g === 10) cIdx = 3;
      else if (g === 11) cIdx = rec.track === 'social' ? 5 : 4;
      else if (g === 12) cIdx = rec.track === 'social' ? 7 : 6;
      if (cIdx >= 0) {
        incCount(counts, `s2g_r${rIdx}_c${cIdx}_t`);
        if (rec.isFem) incCount(counts, `s2g_r${rIdx}_c${cIdx}_f`);
      }
    }
  }

  // 3.(ខ១) & 3.(ខ២) Number of classes per grade
  classSetsByCol.forEach((set, ci) => {
    if (set.size > 0) counts[`s3b1_r0_c${ci}`] = set.size;
  });
  vocClassSets.forEach((set, ci) => {
    if (set.size > 0) counts[`s3b2_r0_c${ci}`] = set.size;
  });

  // STEM teachers per grade from timetable (3.(ខ១) row 2)
  const stemTeachersByCol: Array<Set<string>> = Array.from({ length: 8 }, () => new Set<string>());
  for (const tt of db.timetable || []) {
    if (!isStemSubject(tt.subject || '')) continue;
    const clsUpper = normalizeTrackClassKey(tt.gradeClass || '');
    const g = extractGradeNumber(clsUpper);
    if (!g) continue;
    const clsTrack = resolveClassStreamTrack(
      clsUpper,
      studentsByClass.get(clsUpper) || [],
      normalizedClassTracks
    );
    let ci = -1;
    if (g >= 7 && g <= 10) ci = g - 7;
    else if (g === 11) ci = clsTrack === 'social' ? 5 : 4;
    else if (g === 12) ci = clsTrack === 'social' ? 7 : 6;
    if (ci >= 0 && tt.employee) stemTeachersByCol[ci].add(normalizeName(tt.employee));
  }
  stemTeachersByCol.forEach((set, ci) => {
    if (set.size > 0) counts[`s3b1_r2_c${ci}`] = set.size;
  });

  // ---------------- PAGE 5 & 6: STAFF (4.ក - 4.ង) ----------------
  let teachingStaff = 0;
  let nonTeachingStaff = 0;
  let contractStaff = 0;
  let femaleStaff = 0;

  let bothLsecTot = 0;
  let bothLsecFem = 0;
  let bothUsecTot = 0;
  let bothUsecFem = 0;

  for (const s of staff) {
    if (s.isFemale) femaleStaff += 1;
    const isContract = isContractStaff(s);
    const isNonTeach = !isContract && isNonTeachingStaff(s, totalClasses);
    const fwIdx = detectFrameworkIndex(s);
    const eduIdx = detectEducationRowIndex(s);
    const ttInfo = timetableByStaff.get(normalizeName(s.nameKh));

    if (isContract) {
      contractStaff += 1;
      // 4.(ក) Contract teachers extra row (ex1)
      incCount(counts, 's4a_ex1_t');
      if (s.isFemale) incCount(counts, 's4a_ex1_f');
    } else if (isNonTeach) {
      nonTeachingStaff += 1;
      // 4.(ក) Non-teaching cols c2 (tot), c3 (fem)
      incCount(counts, `s4a_r${fwIdx}_c2`);
      if (s.isFemale) incCount(counts, `s4a_r${fwIdx}_c3`);

      // 4.(ឃ) Non-teaching education x framework (c7..c9 tot, c10..c12 fem)
      incCount(counts, `s4d_r${eduIdx}_c${7 + fwIdx}`);
      if (s.isFemale) incCount(counts, `s4d_r${eduIdx}_c${10 + fwIdx}`);
    } else {
      teachingStaff += 1;
      // 4.(ក) Teaching cols c0 (tot), c1 (fem)
      incCount(counts, `s4a_r${fwIdx}_c0`);
      if (s.isFemale) incCount(counts, `s4a_r${fwIdx}_c1`);

      // 4.(ឃ) Teaching education x framework (c0..c2 tot, c3..c5 fem)
      incCount(counts, `s4d_r${eduIdx}_c${fwIdx}`);
      if (s.isFemale) incCount(counts, `s4d_r${eduIdx}_c${3 + fwIdx}`);

      // Page 1: Both-levels teaching breakdown (Lower vs Upper)
      const ttGrades = ttInfo ? Array.from(ttInfo.grades) : [];
      const hrGrade = extractGradeNumber(s.homeroomClass);
      const teachesLower =
        ttGrades.some((g) => g >= 7 && g <= 9) ||
        (hrGrade !== null && hrGrade >= 7 && hrGrade <= 9) ||
        (ttGrades.length === 0 && hrGrade === null && fwIdx >= 1);
      const teachesUpper =
        ttGrades.some((g) => g >= 10 && g <= 12) ||
        (hrGrade !== null && hrGrade >= 10 && hrGrade <= 12) ||
        (ttGrades.length === 0 && hrGrade === null && fwIdx === 0);

      if (teachesLower && !teachesUpper) {
        bothLsecTot += 1;
        if (s.isFemale) bothLsecFem += 1;
      } else if (teachesUpper && !teachesLower) {
        bothUsecTot += 1;
        if (s.isFemale) bothUsecFem += 1;
      } else if (teachesLower && teachesUpper) {
        // Primary level by framework if teaching both
        if (fwIdx === 0) {
          bothUsecTot += 1;
          if (s.isFemale) bothUsecFem += 1;
        } else {
          bothLsecTot += 1;
          if (s.isFemale) bothLsecFem += 1;
        }
      }

      // 4.(ង) Subject teaching (c0/c1) & original specialty (c2/c3)
      const origSubjIdx = matchPrimarySubjectIndex(s.subject);
      if (origSubjIdx !== null) {
        incCount(counts, `s4e_r${origSubjIdx}_c2`);
        if (s.isFemale) incCount(counts, `s4e_r${origSubjIdx}_c3`);
      }

      const taughtIndices = new Set<number>();
      if (ttInfo && ttInfo.subjects.size > 0) {
        for (const sub of ttInfo.subjects) {
          const idx = matchPrimarySubjectIndex(sub);
          if (idx !== null) taughtIndices.add(idx);
        }
      }
      if (taughtIndices.size === 0 && origSubjIdx !== null) {
        taughtIndices.add(origSubjIdx);
      }
      for (const idx of taughtIndices) {
        incCount(counts, `s4e_r${idx}_c0`);
        if (s.isFemale) incCount(counts, `s4e_r${idx}_c1`);
      }
    }

    // 4.(ខ) Additional roles (civil-servant staff)
    if (!isContract) {
      const dutySubj = `${s.duty} ${s.subject}`;
      if (/លេខា/.test(s.duty)) {
        incCount(counts, 's4b_r0_c0');
        if (s.isFemale) incCount(counts, 's4b_r0_c1');
      }
      if (/បណ្ណារក្ស/.test(s.duty)) {
        incCount(counts, 's4b_r1_c0');
        if (s.isFemale) incCount(counts, 's4b_r1_c1');
      }
      if (/កីឡា|អប់រំកាយ/.test(dutySubj)) {
        incCount(counts, 's4b_r2_c0');
        if (s.isFemale) incCount(counts, 's4b_r2_c1');
      }
      if (/ព័ត៌មានវិទ្យា|ពត៌មានវិទ្យា|ICT|កុំព្យូទ័រ/i.test(dutySubj)) {
        incCount(counts, 's4b_r3_c0');
        if (s.isFemale) incCount(counts, 's4b_r3_c1');
      }
      if (/យុវជន/.test(s.duty)) {
        incCount(counts, 's4b_r4_c0');
        if (s.isFemale) incCount(counts, 's4b_r4_c1');
      }
      if (/បំណិនជីវិត/.test(dutySubj)) {
        incCount(counts, 's4b_r5_c0');
        if (s.isFemale) incCount(counts, 's4b_r5_c1');
      }
      if (/សុខភាព/.test(s.duty)) {
        incCount(counts, 's4b_r6_c0');
        if (s.isFemale) incCount(counts, 's4b_r6_c1');
      }
    }

    // 4.(គ) Table 1: Teachers by grade (s4c1_r1 = civil servant, s4c1_r2 = contract)
    if (!isNonTeach) {
      const rowIdx = isContract ? 2 : 1;
      const gradeSet = new Set<number>();
      if (ttInfo) {
        ttInfo.grades.forEach((g) => gradeSet.add(g));
      }
      const hrG = extractGradeNumber(s.homeroomClass);
      if (hrG && gradeSet.size === 0) gradeSet.add(hrG);

      gradeSet.forEach((g) => {
        if (g >= 7 && g <= 12) {
          const gi = g - 7;
          incCount(counts, `s4c1_r${rowIdx}_g${gi}_t`);
          if (s.isFemale) incCount(counts, `s4c1_r${rowIdx}_g${gi}_f`);
        }
      });

      // 4.(គ) Table 2: Weekly teaching hours buckets (h0: <=14, h1: 15, h2: 16, h3: 17, h4: >=18)
      const hrs = ttInfo ? ttInfo.hours : 0;
      const hBucket = hrs <= 14 ? 0 : hrs === 15 ? 1 : hrs === 16 ? 2 : hrs === 17 ? 3 : 4;

      if (ttInfo && ttInfo.hours > 0) {
        const hasL = Array.from(ttInfo.grades).some((g) => g >= 7 && g <= 9);
        const hasU = Array.from(ttInfo.grades).some((g) => g >= 10 && g <= 12);
        const r2 = hasL && hasU ? 2 : hasU ? 1 : 0;
        incCount(counts, `s4c2_r${r2}_h${hBucket}_t`);
        if (s.isFemale) incCount(counts, `s4c2_r${r2}_h${hBucket}_f`);
      }

      // Homeroom teacher rows (r3: lower sec homeroom, r4: upper sec homeroom)
      if (hrG !== null) {
        const hrRow = hrG <= 9 ? 3 : 4;
        incCount(counts, `s4c2_r${hrRow}_h${hBucket}_t`);
        if (s.isFemale) incCount(counts, `s4c2_r${hrRow}_h${hBucket}_f`);
      }
    }
  }

  if (hasLowerSec && hasUpperSec) {
    if (bothLsecTot > 0) fields.both_lsec_tot = String(bothLsecTot);
    if (bothLsecFem > 0) fields.both_lsec_fem = String(bothLsecFem);
    if (bothUsecTot > 0) fields.both_usec_tot = String(bothUsecTot);
    if (bothUsecFem > 0) fields.both_usec_fem = String(bothUsecFem);
  }

  // Convert all positive counts to string values matching the HTML form inputs
  for (const [k, v] of Object.entries(counts)) {
    if (v > 0) {
      fields[k] = String(v);
    }
  }

  return {
    fields,
    summary: {
      totalStudents,
      femaleStudents,
      lowerSecStudents,
      lowerSecFemale,
      upperSecStudents,
      upperSecFemale,
      scienceStudents,
      scienceFemale,
      socialStudents,
      socialFemale,
      vocationalStudents,
      vocationalFemale,
      g10Science,
      g10Social,
      g11Science,
      g11Social,
      g12Science,
      g12Social,
      totalClasses,
      totalStaff: staff.length,
      femaleStaff,
      teachingStaff,
      nonTeachingStaff,
      contractStaff,
      disabilityStudents,
      healthStudents,
      vulnerableStudents,
      directorName: director?.nameKh || '',
      viceDirectorCount: viceDirectors.length,
      utmX,
      utmY,
      generatedAt: new Date().toISOString(),
    },
  };
}
