import type {
  DatabaseSchema,
  OrgInfo,
  ScholarshipStudentRecord,
  StudentRecord,
} from '../src/types.ts';
import { parseCambodiaAddress } from '../src/utils/cambodiaAddress.ts';
import {
  DEFAULT_ACADEMIC_YEAR,
  getStudentScholarshipLabel,
  toKhmerAcademicYear,
} from '../src/utils/academicYear.ts';

const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
const KH_MONTH_NAMES = [
  'មករា',
  'កុម្ភៈ',
  'មីនា',
  'មេសា',
  'ឧសភា',
  'មិថុនា',
  'កក្កដា',
  'សីហា',
  'កញ្ញា',
  'តុលា',
  'វិច្ឆិកា',
  'ធ្នូ',
];

const DEFAULT_LUNAR_DATE = 'ថ្ងៃពុធ ៩រោច ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០';
const DEFAULT_SOLAR_DATE = 'ធ្វើនៅ ស្រែណូយ, ថ្ងៃទី០៤ ខែវិច្ឆិកា ឆ្នាំ២០២៦';

function toKhmerDigits(input: string | number): string {
  return String(input ?? '').replace(/\d/g, (d) => KH_DIGITS[Number(d)] ?? d);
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
  return String(input || '').replace(/[០-៩]/g, (c) => map[c] ?? c);
}

function normalizeNameKey(input: string): string {
  return String(input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function parsePoorCardInfo(rawInput: string): {
  hasPoor: boolean;
  type: string;
  code: string;
  raw: string;
} {
  const raw = String(rawInput || '').trim();
  if (!raw || /^(គ្មាន|ទេ|none|-)$/i.test(raw)) {
    return { hasPoor: false, type: '', code: '', raw: '' };
  }

  let type = 'បណ្ណក្រីក្រ';
  if (/ក្រីក្រ\s*[១1]/.test(raw)) type = 'ក្រីក្រ ១';
  else if (/ក្រីក្រ\s*[២2]/.test(raw)) type = 'ក្រីក្រ ២';
  else if (/ងាយរង/.test(raw)) type = 'ងាយរងហានិភ័យ';
  else if (/ជាក់ស្ដែង|ជាក់ស្តែង/.test(raw)) type = 'ក្រីក្រជាក់ស្ដែង';

  const codeMatch = raw.match(/\(([^)]+)\)/) || raw.match(/(\d{6,})/);
  const code = codeMatch ? codeMatch[1].trim() : '';

  return { hasPoor: true, type, code, raw };
}

function parseDobParts(rawDob: string): { day: string; month: string; year: string } {
  const s = toArabicDigits(rawDob).trim();
  if (!s) return { day: '', month: '', year: '' };

  let y = 0;
  let m = 0;
  let d = 0;

  let match = s.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/);
  if (match) {
    y = parseInt(match[1], 10);
    m = parseInt(match[2], 10);
    d = parseInt(match[3], 10);
  } else {
    match = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/);
    if (match) {
      d = parseInt(match[1], 10);
      m = parseInt(match[2], 10);
      y = parseInt(match[3], 10);
    }
  }

  if (y >= 1950 && y <= 2030 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    return {
      day: toKhmerDigits(String(d).padStart(2, '0')),
      month: KH_MONTH_NAMES[m - 1] || toKhmerDigits(String(m).padStart(2, '0')),
      year: toKhmerDigits(String(y)),
    };
  }

  return { day: '', month: '', year: toKhmerDigits(s) };
}

function parseClassParts(className: string): { grade: string; section: string } {
  const s = toArabicDigits(className || '').trim();
  const m = s.match(/^(\d{1,2})\s*(.*)$/);
  if (m) {
    return {
      grade: toKhmerDigits(m[1]),
      section: (m[2] || '').trim(),
    };
  }
  return { grade: s, section: '' };
}

function isDeceasedJob(job: string): boolean {
  return /ស្លាប់|ស្លាប|បាត់បង់/.test((job || '').trim());
}

export function getProgramsForStudent(stu: StudentRecord): string[] {
  const programs = new Set<string>();
  const poor = parsePoorCardInfo(stu.profile?.poverty || stu.values?.[12] || '');
  if (poor.hasPoor) programs.add('សិស្សក្រីក្រ');
  const schLabel = getStudentScholarshipLabel(stu.profile);
  if (schLabel) programs.add(schLabel);
  return Array.from(programs);
}

export function buildScholarshipRecordFromStudent(
  stu: StudentRecord,
  orgInfo?: OrgInfo,
  academicYear: string = DEFAULT_ACADEMIC_YEAR
): ScholarshipStudentRecord {
  const poor = parsePoorCardInfo(stu.profile?.poverty || stu.values?.[12] || '');
  const dob = parseDobParts(stu.dob || stu.values?.[3] || '');
  const cls = parseClassParts(stu.className || stu.values?.[4] || '');

  const fallbackAddr = parseCambodiaAddress(stu.address || stu.values?.[6] || '');
  const cur = stu.profile?.currentAddress || fallbackAddr;
  const pob = stu.profile?.birthPlace || cur;

  const fatherName = (stu.values?.[7] || '').trim();
  const fatherJob = (stu.values?.[8] || '').trim();
  const motherName = (stu.values?.[9] || '').trim();
  const motherJob = (stu.values?.[10] || '').trim();

  let guardianName = '';
  let guardianJob = '';
  let guardianRelation = '';
  if (fatherName && !isDeceasedJob(fatherJob)) {
    guardianName = fatherName;
    guardianJob = fatherJob;
    guardianRelation = 'ឪពុក';
  } else if (motherName && !isDeceasedJob(motherJob)) {
    guardianName = motherName;
    guardianJob = motherJob;
    guardianRelation = 'ម្ដាយ';
  } else if (fatherName) {
    guardianName = fatherName;
    guardianJob = fatherJob;
    guardianRelation = 'ឪពុក';
  } else if (motherName) {
    guardianName = motherName;
    guardianJob = motherJob;
    guardianRelation = 'ម្ដាយ';
  }

  const programs = getProgramsForStudent(stu);
  const schLabel = getStudentScholarshipLabel(stu.profile);

  return {
    id: `SCH-${stu.id || stu.studentId || Date.now()}`,
    sourceStudentId: stu.id || stu.studentId || '',
    studentId: stu.studentId || stu.values?.[0] || '',
    studentName: (stu.studentName || stu.values?.[1] || '').trim(),
    gender: (stu.gender || stu.values?.[2] || '').trim(),
    dobDay: dob.day,
    dobMonth: dob.month,
    dobYear: dob.year,
    pobVillage: (pob.village || '').trim(),
    pobCommune: (pob.commune || '').trim(),
    pobDistrict: (pob.district || '').trim(),
    pobProvince: (pob.province || '').trim(),
    fatherName,
    fatherJob,
    motherName,
    motherJob,
    curVillage: (cur.village || '').trim(),
    curCommune: (cur.commune || '').trim(),
    curDistrict: (cur.district || '').trim(),
    curProvince: (cur.province || '').trim(),
    guardianName,
    guardianJob,
    guardianRelation,
    grade: cls.grade,
    gradeSection: cls.section,
    className: (stu.className || stu.values?.[4] || '').trim(),
    schoolName: orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ',
    hasPoorCard: poor.hasPoor,
    poorCardType: poor.type,
    poorCardCode: poor.code,
    poorCardRaw: poor.raw,
    scholarshipPrograms: programs,
    scholarshipType: schLabel || (poor.hasPoor ? 'សិស្សក្រីក្រ' : ''),
    importSource: 'STUDENT_INFO',
    academicYear: toKhmerAcademicYear(academicYear),
    lunarDate: DEFAULT_LUNAR_DATE,
    solarDate: DEFAULT_SOLAR_DATE,
    photo: '',
    savedAt: new Date().toISOString().slice(0, 10),
  };
}

export interface PoorPoolSummary {
  total: number;
  female: number;
  byCategory: Record<string, number>;
  classes: string[];
  byProgram: {
    poor: number;
    mjj: number;
    pb: number;
    peach: number;
    otherTotal: number;
    otherPrograms: Array<{ name: string; count: number }>;
  };
}

export function getPoorCardPool(
  db: DatabaseSchema,
  allowedClasses?: string[]
): { students: StudentRecord[]; summary: PoorPoolSummary } {
  const useScoped = Array.isArray(allowedClasses) && allowedClasses.length > 0;
  const normalizedAllowed = new Set((allowedClasses || []).map((c) => c.trim().toUpperCase()));

  const students: StudentRecord[] = [];
  const byCategory: Record<string, number> = {
    'ក្រីក្រ ១': 0,
    'ក្រីក្រ ២': 0,
    'ងាយរងហានិភ័យ': 0,
    'ក្រីក្រជាក់ស្ដែង': 0,
  };
  const classSet = new Set<string>();
  let female = 0;

  let mjj = 0;
  let pb = 0;
  let peach = 0;
  const otherMap = new Map<string, number>();

  for (const stu of db.studentsInfor || []) {
    if (useScoped && !normalizedAllowed.has((stu.className || '').trim().toUpperCase())) {
      continue;
    }
    if (stu.className) classSet.add(stu.className.trim());

    const info = parsePoorCardInfo(stu.profile?.poverty || stu.values?.[12] || '');
    if (info.hasPoor) {
      students.push(stu);
      if ((stu.gender || '').includes('ស្រី')) female += 1;
      byCategory[info.type] = (byCategory[info.type] || 0) + 1;
    }

    const schLabel = getStudentScholarshipLabel(stu.profile);
    if (schLabel) {
      if (schLabel === 'មជជ') mjj += 1;
      else if (schLabel === 'PB') pb += 1;
      else if (schLabel === 'Peach Foundation') peach += 1;
      else otherMap.set(schLabel, (otherMap.get(schLabel) || 0) + 1);
    }
  }

  const otherPrograms = Array.from(otherMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const otherTotal = otherPrograms.reduce((sum, item) => sum + item.count, 0);

  const classes = Array.from(classSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  return {
    students,
    summary: {
      total: students.length,
      female,
      byCategory,
      classes,
      byProgram: {
        poor: students.length,
        mjj,
        pb,
        peach,
        otherTotal,
        otherPrograms,
      },
    },
  };
}

function studentMatchesProgram(stu: StudentRecord, program: string): boolean {
  const poor = parsePoorCardInfo(stu.profile?.poverty || stu.values?.[12] || '');
  const schLabel = getStudentScholarshipLabel(stu.profile);
  const p = (program || 'POOR').trim();

  if (p === 'ALL') return poor.hasPoor || Boolean(schLabel);
  if (p === 'POOR' || p === 'សិស្សក្រីក្រ') return poor.hasPoor;
  if (p === 'MJJ' || p === 'មជជ') return schLabel === 'មជជ';
  if (p === 'PB') return schLabel === 'PB';
  if (p === 'PEACH' || p === 'Peach Foundation') return schLabel === 'Peach Foundation';
  if (p === 'OTHER' || p === 'ផ្សេងៗ') {
    return (
      Boolean(schLabel) &&
      schLabel !== 'មជជ' &&
      schLabel !== 'PB' &&
      schLabel !== 'Peach Foundation'
    );
  }
  return schLabel.toLowerCase() === p.toLowerCase();
}

export function syncScholarshipStudentsFromInfor(
  db: DatabaseSchema,
  options?: {
    program?: string; // 'ALL' | 'POOR' | 'MJJ' | 'PB' | 'PEACH' | 'OTHER' | customName
    categories?: string[]; // poor-card subcategories
    grade?: string;
    className?: string;
    searchName?: string;
    allowedClasses?: string[];
    mode?: 'merge' | 'replace';
    academicYear?: string;
  }
): { importedCount: number; updatedCount: number; totalCount: number } {
  const program = (options?.program || 'POOR').trim();
  const categories = (options?.categories || []).filter((c) => c && c !== 'ALL');
  const gradeFilter = toArabicDigits((options?.grade || '').trim());
  const classFilter = (options?.className || '').trim().toUpperCase();
  const nameFilter = (options?.searchName || '').trim().toLowerCase();
  const mode = options?.mode || 'replace';
  const useScoped = Array.isArray(options?.allowedClasses) && options!.allowedClasses!.length > 0;
  const normalizedAllowed = new Set((options?.allowedClasses || []).map((c) => c.trim().toUpperCase()));

  const filtered = (db.studentsInfor || []).filter((stu) => {
    if (useScoped && !normalizedAllowed.has((stu.className || '').trim().toUpperCase())) {
      return false;
    }
    if (!studentMatchesProgram(stu, program)) return false;

    const info = parsePoorCardInfo(stu.profile?.poverty || stu.values?.[12] || '');
    if (categories.length > 0 && !categories.includes(info.type)) return false;

    if (gradeFilter && gradeFilter !== 'ALL') {
      const clsArabic = toArabicDigits(stu.className || stu.values?.[4] || '').trim();
      const m = clsArabic.match(/^(\d{1,2})/);
      if (!m || m[1] !== gradeFilter) return false;
    }
    if (classFilter && classFilter !== 'ALL' && (stu.className || '').trim().toUpperCase() !== classFilter) {
      return false;
    }
    if (nameFilter) {
      const schLabel = getStudentScholarshipLabel(stu.profile);
      const hay = [
        stu.studentName,
        stu.values?.[1],
        stu.studentId,
        stu.values?.[0],
        stu.className,
        info.raw,
        info.code,
        schLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(nameFilter)) return false;
    }
    return true;
  });

  const existingList = Array.isArray(db.scholarshipStudents) ? [...db.scholarshipStudents] : [];
  const existingBySource = new Map<string, ScholarshipStudentRecord>();
  for (const item of existingList) {
    if (item.sourceStudentId) existingBySource.set(item.sourceStudentId, item);
    if (item.studentId) existingBySource.set(`sid:${item.studentId}`, item);
    if (item.studentName) {
      existingBySource.set(
        `nc:${normalizeNameKey(item.studentName)}|${(item.className || '').trim().toUpperCase()}`,
        item
      );
    }
  }

  let importedCount = 0;
  let updatedCount = 0;

  const mergePrograms = (a?: string[], b?: string[], hasPoor?: boolean): string[] => {
    const set = new Set<string>([...(a || []), ...(b || [])].filter(Boolean));
    if (hasPoor) set.add('សិស្សក្រីក្រ');
    return Array.from(set);
  };

  if (mode === 'replace') {
    const nextList: ScholarshipStudentRecord[] = [];
    for (const stu of filtered) {
      const fresh = buildScholarshipRecordFromStudent(
        stu,
        db.settings?.orgInfo,
        options?.academicYear || DEFAULT_ACADEMIC_YEAR
      );
      const prev =
        existingBySource.get(stu.id) ||
        existingBySource.get(`sid:${stu.studentId}`) ||
        existingBySource.get(
          `nc:${normalizeNameKey(stu.studentName)}|${(stu.className || '').trim().toUpperCase()}`
        );
      if (prev) {
        fresh.id = prev.id;
        if (prev.photo) fresh.photo = prev.photo;
        if (prev.lunarDate) fresh.lunarDate = prev.lunarDate;
        if (prev.solarDate) fresh.solarDate = prev.solarDate;
        if (prev.mjjFundReceived !== undefined) fresh.mjjFundReceived = prev.mjjFundReceived;
        if (prev.mjjFundAmount) fresh.mjjFundAmount = prev.mjjFundAmount;
        if (prev.mjjFundRound) fresh.mjjFundRound = prev.mjjFundRound;
        if (prev.mjjFundDate) fresh.mjjFundDate = prev.mjjFundDate;
        if (prev.mjjNote) fresh.mjjNote = prev.mjjNote;
        fresh.scholarshipPrograms = mergePrograms(
          prev.scholarshipPrograms,
          fresh.scholarshipPrograms,
          fresh.hasPoorCard
        );
        updatedCount += 1;
      } else {
        importedCount += 1;
      }
      nextList.push(fresh);
    }
    db.scholarshipStudents = nextList;
    return { importedCount, updatedCount, totalCount: nextList.length };
  }

  // Merge mode: preserve manual/Excel entries, photos, MJJ fund status & merge programs
  const byIdIndex = new Map<string, number>();
  existingList.forEach((item, idx) => {
    if (item.sourceStudentId) byIdIndex.set(item.sourceStudentId, idx);
    if (item.studentId) byIdIndex.set(`sid:${item.studentId}`, idx);
    if (item.studentName) {
      byIdIndex.set(
        `nc:${normalizeNameKey(item.studentName)}|${(item.className || '').trim().toUpperCase()}`,
        idx
      );
    }
  });

  for (const stu of filtered) {
    const fresh = buildScholarshipRecordFromStudent(
      stu,
      db.settings?.orgInfo,
      options?.academicYear || DEFAULT_ACADEMIC_YEAR
    );
    const nameKey = `nc:${normalizeNameKey(stu.studentName)}|${(stu.className || '').trim().toUpperCase()}`;
    const existingIdx =
      byIdIndex.get(stu.id) ??
      (stu.studentId ? byIdIndex.get(`sid:${stu.studentId}`) : undefined) ??
      byIdIndex.get(nameKey);

    if (existingIdx !== undefined) {
      const prev = existingList[existingIdx];
      const mergedProgs = mergePrograms(
        prev.scholarshipPrograms,
        fresh.scholarshipPrograms,
        fresh.hasPoorCard || prev.hasPoorCard
      );
      existingList[existingIdx] = {
        ...fresh,
        id: prev.id,
        photo: prev.photo || fresh.photo,
        guardianName: prev.guardianName || fresh.guardianName,
        guardianJob: prev.guardianJob || fresh.guardianJob,
        guardianRelation: prev.guardianRelation || fresh.guardianRelation,
        lunarDate: prev.lunarDate || fresh.lunarDate,
        solarDate: prev.solarDate || fresh.solarDate,
        scholarshipPrograms: mergedProgs,
        scholarshipType: fresh.scholarshipType || prev.scholarshipType,
        mjjFundReceived: prev.mjjFundReceived,
        mjjFundAmount: prev.mjjFundAmount,
        mjjFundRound: prev.mjjFundRound,
        mjjFundDate: prev.mjjFundDate,
        mjjNote: prev.mjjNote,
      };
      updatedCount += 1;
    } else {
      existingList.push(fresh);
      const newIdx = existingList.length - 1;
      if (fresh.sourceStudentId) byIdIndex.set(fresh.sourceStudentId, newIdx);
      if (fresh.studentId) byIdIndex.set(`sid:${fresh.studentId}`, newIdx);
      byIdIndex.set(nameKey, newIdx);
      importedCount += 1;
    }
  }

  db.scholarshipStudents = existingList;
  return { importedCount, updatedCount, totalCount: existingList.length };
}

export function syncPoorCardStudentsToScholarship(
  db: DatabaseSchema,
  options?: {
    categories?: string[];
    grade?: string;
    className?: string;
    searchName?: string;
    allowedClasses?: string[];
    mode?: 'merge' | 'replace';
    academicYear?: string;
  }
): { importedCount: number; updatedCount: number; totalCount: number } {
  return syncScholarshipStudentsFromInfor(db, {
    ...options,
    program: 'POOR',
  });
}

export interface MjjExcelRowInput {
  studentId?: string;
  studentName: string;
  gender?: string;
  dob?: string;
  className?: string;
  fatherName?: string;
  motherName?: string;
  address?: string;
  poorCard?: string;
  fundReceived?: boolean;
  fundAmount?: string;
  fundRound?: string;
  fundDate?: string;
  note?: string;
}

export function importMjjExcelRows(
  db: DatabaseSchema,
  options: {
    target: 'ROSTER' | 'FUND';
    rows: MjjExcelRowInput[];
    academicYear?: string;
    mode?: 'merge' | 'replace';
  }
): { importedCount: number; updatedCount: number; matchedInforCount: number; totalCount: number } {
  const mode = options.mode || 'replace';
  const existingList =
    mode === 'replace'
      ? []
      : Array.isArray(db.scholarshipStudents)
        ? [...db.scholarshipStudents]
        : [];
  const byIdIndex = new Map<string, number>();
  existingList.forEach((item, idx) => {
    if (item.sourceStudentId) byIdIndex.set(item.sourceStudentId, idx);
    if (item.studentId) byIdIndex.set(`sid:${item.studentId.trim().toLowerCase()}`, idx);
    if (item.studentName) {
      byIdIndex.set(
        `nc:${normalizeNameKey(item.studentName)}|${(item.className || '').trim().toUpperCase()}`,
        idx
      );
      byIdIndex.set(`n:${normalizeNameKey(item.studentName)}`, idx);
    }
  });

  // Index school studentsInfor so imported Excel rows automatically enrich full student profile
  const inforBySid = new Map<string, StudentRecord>();
  const inforByNameClass = new Map<string, StudentRecord>();
  const inforByName = new Map<string, StudentRecord>();
  for (const stu of db.studentsInfor || []) {
    if (stu.studentId) inforBySid.set(stu.studentId.trim().toLowerCase(), stu);
    const nKey = normalizeNameKey(stu.studentName);
    if (nKey) {
      inforByNameClass.set(`${nKey}|${(stu.className || '').trim().toUpperCase()}`, stu);
      if (!inforByName.has(nKey)) inforByName.set(nKey, stu);
    }
  }

  let importedCount = 0;
  let updatedCount = 0;
  let matchedInforCount = 0;

  for (const rawRow of options.rows || []) {
    const studentName = String(rawRow.studentName || '').trim();
    if (!studentName) continue;

    const sid = String(rawRow.studentId || '').trim();
    const cls = String(rawRow.className || '').trim();
    const nKey = normalizeNameKey(studentName);

    const matchedStu =
      (sid ? inforBySid.get(sid.toLowerCase()) : undefined) ||
      (cls ? inforByNameClass.get(`${nKey}|${cls.toUpperCase()}`) : undefined) ||
      inforByName.get(nKey);

    if (matchedStu) matchedInforCount += 1;

    const baseRecord: ScholarshipStudentRecord = matchedStu
      ? buildScholarshipRecordFromStudent(
          matchedStu,
          db.settings?.orgInfo,
          options.academicYear || DEFAULT_ACADEMIC_YEAR
        )
      : (() => {
          const dob = parseDobParts(rawRow.dob || '');
          const clsParts = parseClassParts(cls);
          const addr = parseCambodiaAddress(rawRow.address || '');
          const poor = parsePoorCardInfo(rawRow.poorCard || '');
          return {
            id: `SCH-MJJ-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
            sourceStudentId: '',
            studentId: sid,
            studentName,
            gender: String(rawRow.gender || '').trim(),
            dobDay: dob.day,
            dobMonth: dob.month,
            dobYear: dob.year,
            pobVillage: addr.village,
            pobCommune: addr.commune,
            pobDistrict: addr.district,
            pobProvince: addr.province,
            fatherName: String(rawRow.fatherName || '').trim(),
            fatherJob: '',
            motherName: String(rawRow.motherName || '').trim(),
            motherJob: '',
            curVillage: addr.village,
            curCommune: addr.commune,
            curDistrict: addr.district,
            curProvince: addr.province,
            guardianName: String(rawRow.fatherName || rawRow.motherName || '').trim(),
            guardianJob: '',
            guardianRelation: rawRow.fatherName ? 'ឪពុក' : rawRow.motherName ? 'ម្ដាយ' : '',
            grade: clsParts.grade,
            gradeSection: clsParts.section,
            className: cls,
            schoolName: db.settings?.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ',
            hasPoorCard: poor.hasPoor,
            poorCardType: poor.type,
            poorCardCode: poor.code,
            poorCardRaw: poor.raw,
            scholarshipPrograms: poor.hasPoor ? ['សិស្សក្រីក្រ', 'មជជ'] : ['មជជ'],
            scholarshipType: 'មជជ',
            importSource: options.target === 'FUND' ? 'EXCEL_MJJ_FUND' : 'EXCEL_MJJ_ROSTER',
            academicYear: toKhmerAcademicYear(options.academicYear || DEFAULT_ACADEMIC_YEAR),
            lunarDate: DEFAULT_LUNAR_DATE,
            solarDate: DEFAULT_SOLAR_DATE,
            photo: '',
            savedAt: new Date().toISOString().slice(0, 10),
          };
        })();

    // Ensure 'មជជ' is always included in scholarshipPrograms
    const progSet = new Set<string>([...(baseRecord.scholarshipPrograms || []), 'មជជ']);
    if (baseRecord.hasPoorCard) progSet.add('សិស្សក្រីក្រ');
    baseRecord.scholarshipPrograms = Array.from(progSet);
    if (!baseRecord.scholarshipType || baseRecord.scholarshipType === 'សិស្សក្រីក្រ') {
      baseRecord.scholarshipType = 'មជជ';
    }

    const isFundTarget = options.target === 'FUND';
    const nextFundReceived =
      rawRow.fundReceived !== undefined ? Boolean(rawRow.fundReceived) : isFundTarget;

    const lookupIdx =
      (matchedStu ? byIdIndex.get(matchedStu.id) : undefined) ??
      (sid ? byIdIndex.get(`sid:${sid.toLowerCase()}`) : undefined) ??
      (cls ? byIdIndex.get(`nc:${nKey}|${cls.toUpperCase()}`) : undefined) ??
      byIdIndex.get(`n:${nKey}`);

    if (lookupIdx !== undefined) {
      const prev = existingList[lookupIdx];
      const mergedProgs = Array.from(
        new Set<string>([
          ...(prev.scholarshipPrograms || []),
          ...(baseRecord.scholarshipPrograms || []),
          'មជជ',
        ])
      );
      existingList[lookupIdx] = {
        ...prev,
        studentId: prev.studentId || baseRecord.studentId,
        gender: prev.gender || baseRecord.gender,
        className: prev.className || baseRecord.className,
        grade: prev.grade || baseRecord.grade,
        gradeSection: prev.gradeSection || baseRecord.gradeSection,
        scholarshipPrograms: mergedProgs,
        scholarshipType: prev.scholarshipType || 'មជជ',
        importSource: isFundTarget ? 'EXCEL_MJJ_FUND' : prev.importSource || 'EXCEL_MJJ_ROSTER',
        mjjFundReceived: isFundTarget
          ? nextFundReceived
          : rawRow.fundReceived !== undefined
            ? nextFundReceived
            : prev.mjjFundReceived,
        mjjFundAmount: rawRow.fundAmount ? String(rawRow.fundAmount).trim() : prev.mjjFundAmount,
        mjjFundRound: rawRow.fundRound ? String(rawRow.fundRound).trim() : prev.mjjFundRound,
        mjjFundDate: rawRow.fundDate ? String(rawRow.fundDate).trim() : prev.mjjFundDate,
        mjjNote: rawRow.note ? String(rawRow.note).trim() : prev.mjjNote,
      };
      updatedCount += 1;
    } else {
      if (isFundTarget || rawRow.fundReceived !== undefined) {
        baseRecord.mjjFundReceived = nextFundReceived;
      }
      if (rawRow.fundAmount) baseRecord.mjjFundAmount = String(rawRow.fundAmount).trim();
      if (rawRow.fundRound) baseRecord.mjjFundRound = String(rawRow.fundRound).trim();
      if (rawRow.fundDate) baseRecord.mjjFundDate = String(rawRow.fundDate).trim();
      if (rawRow.note) baseRecord.mjjNote = String(rawRow.note).trim();

      existingList.push(baseRecord);
      const newIdx = existingList.length - 1;
      if (baseRecord.sourceStudentId) byIdIndex.set(baseRecord.sourceStudentId, newIdx);
      if (baseRecord.studentId) byIdIndex.set(`sid:${baseRecord.studentId.toLowerCase()}`, newIdx);
      if (baseRecord.className) {
        byIdIndex.set(`nc:${nKey}|${baseRecord.className.toUpperCase()}`, newIdx);
      }
      byIdIndex.set(`n:${nKey}`, newIdx);
      importedCount += 1;
    }
  }

  db.scholarshipStudents = existingList;
  return {
    importedCount,
    updatedCount,
    matchedInforCount,
    totalCount: existingList.length,
  };
}
