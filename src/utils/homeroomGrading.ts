import type {
  HomeroomExamSheet,
  HomeroomGradeScale,
  HomeroomManualGradeCounts,
  HomeroomManualSubjectRow,
  HomeroomPassFail,
  HomeroomReportMovementRow,
  HomeroomSemesterConfig,
  HomeroomStudentStatus,
  HomeroomSubjectConfig,
  StudentDailyAttendanceRecord,
  StudentMonthlyEntry,
  StudentRecord,
} from '../types.ts';
import { isFemStr, normalizeClassCode, toKhmerNum } from './khmer.ts';

export interface ExamPeriodDef {
  key: string;
  label: string;
  shortLabel: string;
  monthCode?: string; // '01'..'12' for monthly periods
  kind: 'test' | 'monthly' | 'semExam' | 'semOverall' | 'annualExam' | 'annual';
}

export const TEST_EXAM_PERIODS: ExamPeriodDef[] = [
  { key: 'DIAGNOSTIC', label: 'តេស្តដើមឆ្នាំ / វិនិច្ឆ័យ', shortLabel: 'តេស្តដើមឆ្នាំ', kind: 'test' },
  { key: 'STANDARD_TEST', label: 'ការធ្វើតេស្តស្តង់ដា / ត្រីមាស', shortLabel: 'តេស្តស្តង់ដា', kind: 'test' },
];

export const MONTHLY_EXAM_PERIODS: ExamPeriodDef[] = [
  { key: 'M11', label: 'ប្រចាំខែវិច្ឆិកា', shortLabel: 'វិច្ឆិកា', monthCode: '11', kind: 'monthly' },
  { key: 'M12', label: 'ប្រចាំខែធ្នូ', shortLabel: 'ធ្នូ', monthCode: '12', kind: 'monthly' },
  { key: 'M1', label: 'ប្រចាំខែមករា', shortLabel: 'មករា', monthCode: '01', kind: 'monthly' },
  { key: 'M2', label: 'ប្រចាំខែកុម្ភៈ', shortLabel: 'កុម្ភៈ', monthCode: '02', kind: 'monthly' },
  { key: 'M3', label: 'ប្រចាំខែមីនា', shortLabel: 'មីនា', monthCode: '03', kind: 'monthly' },
  { key: 'M4', label: 'ប្រចាំខែមេសា', shortLabel: 'មេសា', monthCode: '04', kind: 'monthly' },
  { key: 'M5', label: 'ប្រចាំខែឧសភា', shortLabel: 'ឧសភា', monthCode: '05', kind: 'monthly' },
  { key: 'M6', label: 'ប្រចាំខែមិថុនា', shortLabel: 'មិថុនា', monthCode: '06', kind: 'monthly' },
  { key: 'M7', label: 'ប្រចាំខែកក្កដា', shortLabel: 'កក្កដា', monthCode: '07', kind: 'monthly' },
  { key: 'M8', label: 'ប្រចាំខែសីហា', shortLabel: 'សីហា', monthCode: '08', kind: 'monthly' },
  { key: 'M9', label: 'ប្រចាំខែកញ្ញា', shortLabel: 'កញ្ញា', monthCode: '09', kind: 'monthly' },
  { key: 'M10', label: 'ប្រចាំខែតុលា', shortLabel: 'តុលា', monthCode: '10', kind: 'monthly' },
];

export const ENTRY_EXAM_PERIODS: ExamPeriodDef[] = [
  ...TEST_EXAM_PERIODS,
  ...MONTHLY_EXAM_PERIODS,
  { key: 'SEM1_EXAM', label: 'ប្រឡងឆមាសទី១', shortLabel: 'ប្រឡងឆមាសទី១', kind: 'semExam' },
  { key: 'SEM2_EXAM', label: 'ប្រឡងឆមាសទី២', shortLabel: 'ប្រឡងឆមាសទី២', kind: 'semExam' },
  { key: 'ANNUAL_EXAM', label: 'ប្រឡងប្រចាំឆ្នាំសិក្សា', shortLabel: 'ប្រឡងប្រចាំឆ្នាំ', kind: 'annualExam' },
];

export const ALL_REPORT_PERIODS: ExamPeriodDef[] = [
  ...ENTRY_EXAM_PERIODS,
  { key: 'SEM1_OVERALL', label: 'ប្រចាំឆមាសទី១', shortLabel: 'ប្រចាំឆមាសទី១', kind: 'semOverall' },
  { key: 'SEM2_OVERALL', label: 'ប្រចាំឆមាសទី២', shortLabel: 'ប្រចាំឆមាសទី២', kind: 'semOverall' },
  { key: 'ANNUAL', label: 'មធ្យមភាគដំណាច់ឆ្នាំសិក្សា', shortLabel: 'ដំណាច់ឆ្នាំ', kind: 'annual' },
];

export const DEFAULT_SEM1_MONTHS = ['M11', 'M12', 'M1'];
export const DEFAULT_SEM2_MONTHS = ['M4', 'M5', 'M6'];

export const LETTER_GRADES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type LetterGrade = (typeof LETTER_GRADES)[number];

export const KHMER_GRADES = ['ល្អ', 'ល្អបង្គួរ', 'មធ្យម', 'ខ្សោយ'] as const;
export type KhmerGrade = (typeof KHMER_GRADES)[number];

export const FALLBACK_EXAM_SUBJECTS = [
  'អក្សរសាស្ត្រខ្មែរ',
  'គណិតវិទ្យា',
  'រូបវិទ្យា',
  'គីមីវិទ្យា',
  'ជីវវិទ្យា',
  'ប្រវត្តិវិទ្យា',
  'ភូមិវិទ្យា',
  'សីលធម៌-ពលរដ្ឋ',
  'ផែនដីវិទ្យា',
  'ភាសាអង់គ្លេស',
];

export function getDefaultSubjectMaxScore(subjectName: string): number {
  const s = String(subjectName || '').trim();
  if (/ខ្មែរ|គណិត/.test(s)) return 100;
  return 50;
}

export function buildDefaultSubjectConfigs(subjectNames: string[]): HomeroomSubjectConfig[] {
  const unique = Array.from(
    new Set(
      subjectNames
        .map((n) => String(n || '').trim())
        .filter((n) => n && !/^(រដ្ឋបាល|ប្រចាំការ|សម្អាត|គ្មាន)$/i.test(n))
    )
  );
  const list = unique.length > 0 ? unique : FALLBACK_EXAM_SUBJECTS;
  return list.map((name) => ({
    name,
    maxScore: getDefaultSubjectMaxScore(name),
  }));
}

export function computeRecommendedDivisor(subjects: HomeroomSubjectConfig[]): number {
  const totalMax = subjects.reduce((sum, s) => sum + Math.max(0, Number(s.maxScore) || 0), 0);
  if (totalMax <= 0) return 10;
  const raw = totalMax / 50;
  return Math.max(1, Math.round(raw * 100) / 100);
}

export function computeMaxPossibleAvg(subjects: HomeroomSubjectConfig[], divisor: number): number {
  const totalMax = subjects.reduce((sum, s) => sum + Math.max(0, Number(s.maxScore) || 0), 0);
  const div = Number(divisor) > 0 ? Number(divisor) : 1;
  if (totalMax <= 0) return 50;
  return totalMax / div;
}

export function getPeriodLabel(periodKey: string): string {
  return ALL_REPORT_PERIODS.find((p) => p.key === periodKey)?.label || periodKey;
}

export function getPeriodShortLabel(periodKey: string): string {
  return ALL_REPORT_PERIODS.find((p) => p.key === periodKey)?.shortLabel || periodKey;
}

export function computeLetterGrade(avg: number | null, maxAvg = 50): LetterGrade | '' {
  if (avg === null || Number.isNaN(avg)) return '';
  const scale = maxAvg > 0 ? maxAvg : 50;
  const pct = (avg / scale) * 100;
  if (pct >= 90) return 'A';
  if (pct >= 80) return 'B';
  if (pct >= 70) return 'C';
  if (pct >= 60) return 'D';
  if (pct >= 50) return 'E';
  return 'F';
}

export function computeKhmerGrade(avg: number | null, maxAvg = 50): KhmerGrade | '' {
  if (avg === null || Number.isNaN(avg)) return '';
  const scale = maxAvg > 0 ? maxAvg : 50;
  const pct = (avg / scale) * 100;
  if (pct >= 80) return 'ល្អ';
  if (pct >= 65) return 'ល្អបង្គួរ';
  if (pct >= 50) return 'មធ្យម';
  return 'ខ្សោយ';
}

export function formatGradeDisplay(
  letter: LetterGrade | '',
  khmer: KhmerGrade | '',
  scale: HomeroomGradeScale
): string {
  if (!letter && !khmer) return '—';
  if (scale === 'ABCDEF') return letter || '—';
  if (scale === 'KHMER') return khmer || '—';
  return `${letter || '—'} (${khmer || '—'})`;
}

export function formatScoreNum(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toFixed(decimals);
}

export function formatKhmerScore(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return toKhmerNum(val.toFixed(decimals));
}

export function getDefaultStudentStatus(student: StudentRecord): HomeroomStudentStatus {
  const st = String(student.profile?.studentStatus || '').trim();
  if (st.includes('បោះបង់')) return 'បោះបង់';
  return 'រៀនជាក់ស្ដែង';
}

export interface ComputedExamRow {
  student: StudentRecord;
  studentIdKey: string;
  scores: Record<string, number | ''>;
  enteredSubjectCount: number;
  totalScore: number | null;
  average: number | null;
  rank: number | null;
  letterGrade: LetterGrade | '';
  khmerGrade: KhmerGrade | '';
  passFail: HomeroomPassFail | '';
  studentStatus: HomeroomStudentStatus;
  passOverride: '' | HomeroomPassFail;
}

export function assignCompetitionRanks<T extends { average: number | null; studentStatus: HomeroomStudentStatus }>(
  rows: T[]
): Map<number, number> {
  const rankedIndices = rows
    .map((r, idx) => ({ idx, avg: r.average, status: r.studentStatus }))
    .filter((x) => x.status !== 'បោះបង់' && x.avg !== null && !Number.isNaN(x.avg))
    .sort((a, b) => (b.avg as number) - (a.avg as number));

  const map = new Map<number, number>();
  let prevScore: string | null = null;
  let currentRank = 0;
  rankedIndices.forEach((item, pos) => {
    const rounded = (item.avg as number).toFixed(2);
    if (rounded !== prevScore) {
      currentRank = pos + 1;
      prevScore = rounded;
    }
    map.set(item.idx, currentRank);
  });
  return map;
}

export function computeExamSheetRows(
  students: StudentRecord[],
  sheet: HomeroomExamSheet | undefined
): {
  rows: ComputedExamRow[];
  subjects: HomeroomSubjectConfig[];
  divisor: number;
  maxAvg: number;
  passThreshold: number;
} {
  const subjects = sheet?.subjects?.length ? sheet.subjects : [];
  const divisor = Number(sheet?.divisor) > 0 ? Number(sheet!.divisor) : computeRecommendedDivisor(subjects);
  const maxAvg = computeMaxPossibleAvg(subjects, divisor);
  const passThreshold =
    sheet?.passThreshold !== undefined && Number(sheet.passThreshold) > 0
      ? Number(sheet.passThreshold)
      : Math.round((maxAvg / 2) * 100) / 100;

  const baseRows: ComputedExamRow[] = students.map((stu) => {
    const key = stu.id || stu.studentId || stu.studentName;
    const saved =
      sheet?.rows?.[key] ||
      sheet?.rows?.[stu.studentId] ||
      Object.values(sheet?.rows || {}).find(
        (r) =>
          (stu.studentId && r.studentId === stu.studentId) ||
          r.studentName.trim().toLowerCase() === stu.studentName.trim().toLowerCase()
      );

    const scores: Record<string, number | ''> = {};
    let total = 0;
    let entered = 0;
    for (const sub of subjects) {
      const raw = saved?.scores?.[sub.name];
      if (raw !== undefined && raw !== '' && raw !== null && !Number.isNaN(Number(raw))) {
        const num = Number(raw);
        scores[sub.name] = num;
        total += num;
        entered += 1;
      } else {
        scores[sub.name] = '';
      }
    }

    const studentStatus: HomeroomStudentStatus = saved?.studentStatus || getDefaultStudentStatus(stu);
    const totalScore = entered > 0 ? Math.round(total * 100) / 100 : null;
    const average = totalScore !== null ? Math.round((totalScore / divisor) * 100) / 100 : null;
    const letterGrade = studentStatus === 'បោះបង់' ? '' : computeLetterGrade(average, maxAvg);
    const khmerGrade = studentStatus === 'បោះបង់' ? '' : computeKhmerGrade(average, maxAvg);
    const passOverride = saved?.passOverride || '';
    const passFail: HomeroomPassFail | '' =
      studentStatus === 'បោះបង់'
        ? 'ធ្លាក់'
        : passOverride
        ? passOverride
        : average === null
        ? ''
        : average >= passThreshold
        ? 'ជាប់'
        : 'ធ្លាក់';

    return {
      student: stu,
      studentIdKey: key,
      scores,
      enteredSubjectCount: entered,
      totalScore,
      average,
      rank: null,
      letterGrade,
      khmerGrade,
      passFail,
      studentStatus,
      passOverride,
    };
  });

  const rankMap = assignCompetitionRanks(baseRows);
  baseRows.forEach((r, i) => {
    r.rank = rankMap.get(i) ?? null;
  });

  return { rows: baseRows, subjects, divisor, maxAvg, passThreshold };
}

export interface ComputedSemesterRow {
  student: StudentRecord;
  studentIdKey: string;
  monthAvgs: Record<string, number | null>;
  threeMonthAvg: number | null;
  semExamAvg: number | null;
  average: number | null;
  rank: number | null;
  letterGrade: LetterGrade | '';
  khmerGrade: KhmerGrade | '';
  passFail: HomeroomPassFail | '';
  studentStatus: HomeroomStudentStatus;
  passOverride: '' | HomeroomPassFail;
}

export function findSheet(
  exams: HomeroomExamSheet[],
  className: string,
  periodKey: string
): HomeroomExamSheet | undefined {
  const norm = normalizeClassCode(className);
  return exams.find(
    (e) => normalizeClassCode(e.className) === norm && e.periodKey === periodKey
  );
}

export function findSemesterConfig(
  configs: HomeroomSemesterConfig[],
  className: string
): HomeroomSemesterConfig | undefined {
  const norm = normalizeClassCode(className);
  return configs.find((c) => normalizeClassCode(c.className) === norm);
}

export function computeSemesterOverallRows(
  students: StudentRecord[],
  exams: HomeroomExamSheet[],
  className: string,
  semester: 1 | 2,
  config: HomeroomSemesterConfig | undefined
): {
  rows: ComputedSemesterRow[];
  selectedMonths: string[];
  maxAvg: number;
  passThreshold: number;
} {
  const selectedMonths =
    semester === 1
      ? config?.sem1Months?.length === 3
        ? config.sem1Months
        : DEFAULT_SEM1_MONTHS
      : config?.sem2Months?.length === 3
      ? config.sem2Months
      : DEFAULT_SEM2_MONTHS;

  const semExamKey = semester === 1 ? 'SEM1_EXAM' : 'SEM2_EXAM';
  const semExamSheet = findSheet(exams, className, semExamKey);
  const semExamComputed = computeExamSheetRows(students, semExamSheet);

  const monthComputeds: Record<string, ReturnType<typeof computeExamSheetRows>> = {};
  for (const mKey of selectedMonths) {
    const mSheet = findSheet(exams, className, mKey);
    monthComputeds[mKey] = computeExamSheetRows(students, mSheet);
  }

  // Determine reference maxAvg (50 by default)
  const maxAvg = semExamSheet ? semExamComputed.maxAvg : 50;
  const cfgThreshold = semester === 1 ? config?.sem1PassThreshold : config?.sem2PassThreshold;
  const passThreshold =
    cfgThreshold !== undefined && Number(cfgThreshold) > 0
      ? Number(cfgThreshold)
      : Math.round((maxAvg / 2) * 100) / 100;

  const statusMap = (semester === 1 ? config?.sem1Statuses : config?.sem2Statuses) || {};
  const overrideMap = (semester === 1 ? config?.sem1PassOverrides : config?.sem2PassOverrides) || {};

  const rows: ComputedSemesterRow[] = students.map((stu, idx) => {
    const key = stu.id || stu.studentId || stu.studentName;
    const monthAvgs: Record<string, number | null> = {};
    const validMonths: number[] = [];
    for (const mKey of selectedMonths) {
      const mRow = monthComputeds[mKey]?.rows[idx];
      const mAvg = mRow?.average ?? null;
      monthAvgs[mKey] = mAvg;
      if (mAvg !== null) validMonths.push(mAvg);
    }

    const threeMonthAvg =
      validMonths.length > 0
        ? Math.round((validMonths.reduce((a, b) => a + b, 0) / validMonths.length) * 100) / 100
        : null;

    const semExamRow = semExamComputed.rows[idx];
    const semExamAvg = semExamRow?.average ?? null;

    let average: number | null = null;
    if (threeMonthAvg !== null && semExamAvg !== null) {
      average = Math.round(((threeMonthAvg + semExamAvg) / 2) * 100) / 100;
    } else if (semExamAvg !== null) {
      average = semExamAvg;
    } else if (threeMonthAvg !== null) {
      average = threeMonthAvg;
    }

    const fallbackStatus =
      semExamRow?.studentStatus === 'បោះបង់'
        ? 'បោះបង់'
        : selectedMonths.some((m) => monthComputeds[m]?.rows[idx]?.studentStatus === 'បោះបង់')
        ? 'បោះបង់'
        : getDefaultStudentStatus(stu);

    const studentStatus: HomeroomStudentStatus = statusMap[key] || fallbackStatus;
    const letterGrade = studentStatus === 'បោះបង់' ? '' : computeLetterGrade(average, maxAvg);
    const khmerGrade = studentStatus === 'បោះបង់' ? '' : computeKhmerGrade(average, maxAvg);
    const passOverride = overrideMap[key] || '';
    const passFail: HomeroomPassFail | '' =
      studentStatus === 'បោះបង់'
        ? 'ធ្លាក់'
        : passOverride
        ? passOverride
        : average === null
        ? ''
        : average >= passThreshold
        ? 'ជាប់'
        : 'ធ្លាក់';

    return {
      student: stu,
      studentIdKey: key,
      monthAvgs,
      threeMonthAvg,
      semExamAvg,
      average,
      rank: null,
      letterGrade,
      khmerGrade,
      passFail,
      studentStatus,
      passOverride,
    };
  });

  const rankMap = assignCompetitionRanks(rows);
  rows.forEach((r, i) => {
    r.rank = rankMap.get(i) ?? null;
  });

  return { rows, selectedMonths, maxAvg, passThreshold };
}

export interface ComputedAnnualRow {
  student: StudentRecord;
  studentIdKey: string;
  sem1Avg: number | null;
  sem2Avg: number | null;
  semSum: number | null;
  average: number | null;
  rank: number | null;
  letterGrade: LetterGrade | '';
  khmerGrade: KhmerGrade | '';
  passFail: HomeroomPassFail | '';
  studentStatus: HomeroomStudentStatus;
  passOverride: '' | HomeroomPassFail;
}

export function computeAnnualOverallRows(
  students: StudentRecord[],
  exams: HomeroomExamSheet[],
  className: string,
  config: HomeroomSemesterConfig | undefined
): {
  rows: ComputedAnnualRow[];
  maxAvg: number;
  passThreshold: number;
} {
  const sem1 = computeSemesterOverallRows(students, exams, className, 1, config);
  const sem2 = computeSemesterOverallRows(students, exams, className, 2, config);
  const annualExamSheet = findSheet(exams, className, 'ANNUAL_EXAM');
  const annualExamComputed = annualExamSheet ? computeExamSheetRows(students, annualExamSheet) : null;

  const maxAvg = sem1.maxAvg || sem2.maxAvg || annualExamComputed?.maxAvg || 50;
  const passThreshold =
    config?.annualPassThreshold !== undefined && Number(config.annualPassThreshold) > 0
      ? Number(config.annualPassThreshold)
      : Math.round((maxAvg / 2) * 100) / 100;

  const statusMap = config?.annualStatuses || {};
  const overrideMap = config?.annualPassOverrides || {};

  const rows: ComputedAnnualRow[] = students.map((stu, idx) => {
    const key = stu.id || stu.studentId || stu.studentName;
    const s1 = sem1.rows[idx];
    const s2 = sem2.rows[idx];
    const annualExamRow = annualExamComputed?.rows[idx];
    const sem1Avg = s1?.average ?? null;
    const sem2Avg = s2?.average ?? null;
    const semSum =
      sem1Avg !== null && sem2Avg !== null
        ? Math.round((sem1Avg + sem2Avg) * 100) / 100
        : sem1Avg !== null
        ? sem1Avg
        : sem2Avg !== null
        ? sem2Avg
        : null;

    const computedAnnualAvg =
      sem1Avg !== null && sem2Avg !== null
        ? Math.round(((sem1Avg + sem2Avg) / 2) * 100) / 100
        : sem1Avg !== null
        ? sem1Avg
        : sem2Avg !== null
        ? sem2Avg
        : null;

    const average = computedAnnualAvg ?? annualExamRow?.average ?? null;

    const fallbackStatus: HomeroomStudentStatus =
      s2?.studentStatus === 'បោះបង់' ||
      s1?.studentStatus === 'បោះបង់' ||
      annualExamRow?.studentStatus === 'បោះបង់'
        ? 'បោះបង់'
        : getDefaultStudentStatus(stu);

    const studentStatus: HomeroomStudentStatus = statusMap[key] || fallbackStatus;
    const letterGrade = studentStatus === 'បោះបង់' ? '' : computeLetterGrade(average, maxAvg);
    const khmerGrade = studentStatus === 'បោះបង់' ? '' : computeKhmerGrade(average, maxAvg);
    const passOverride = overrideMap[key] || '';
    const passFail: HomeroomPassFail | '' =
      studentStatus === 'បោះបង់'
        ? 'ធ្លាក់'
        : passOverride
        ? passOverride
        : average === null
        ? ''
        : average >= passThreshold
        ? 'ជាប់'
        : 'ធ្លាក់';

    return {
      student: stu,
      studentIdKey: key,
      sem1Avg,
      sem2Avg,
      semSum,
      average,
      rank: null,
      letterGrade,
      khmerGrade,
      passFail,
      studentStatus,
      passOverride,
    };
  });

  const rankMap = assignCompetitionRanks(rows);
  rows.forEach((r, i) => {
    r.rank = rankMap.get(i) ?? null;
  });

  return { rows, maxAvg, passThreshold };
}

export function formatKhmerOfficialPlaceLine(label: string, value: string): string {
  const clean = String(value || '').trim();
  if (!clean) return label;
  if (clean.includes(label)) return clean;
  return `${label}${clean}`;
}

export interface DropoutReasonOption {
  value: string;
  label: string;
  needsDetail?: boolean;
  detailPlaceholder?: string;
}

export const DROPOUT_REASON_OPTIONS: DropoutReasonOption[] = [
  { value: 'ជួយការងារឪពុកម្ដាយ', label: 'ជួយការងារឪពុកម្ដាយ' },
  { value: 'គ្រួសារខ្វះខាត', label: 'គ្រួសារខ្វះខាត' },
  { value: 'ផ្លាស់ប្ដូរទីលំនៅ', label: 'ផ្លាស់ប្ដូរទីលំនៅ' },
  { value: 'មិនមានមធ្យោបាយធ្វើដំណើរ', label: 'មិនមានមធ្យោបាយធ្វើដំណើរ' },
  { value: 'រៀបការ', label: 'រៀបការ' },
  { value: 'ទៅរៀនជំនាញ', label: 'ទៅរៀនជំនាញ(...)', needsDetail: true, detailPlaceholder: 'បញ្ជាក់ជំនាញ...' },
  { value: 'បើកមុខរបរ', label: 'បើកមុខរបរ(...)', needsDetail: true, detailPlaceholder: 'បញ្ជាក់មុខរបរ...' },
  { value: 'ទៅធ្វើការតាមខេត្ត', label: 'ទៅធ្វើការតាមខេត្ត(...)', needsDetail: true, detailPlaceholder: 'បញ្ជាក់ខេត្ត/ការងារ...' },
  { value: 'ទៅធ្វើការក្រៅប្រទេស', label: 'ទៅធ្វើការក្រៅប្រទេស(...)', needsDetail: true, detailPlaceholder: 'បញ្ជាក់ប្រទេស...' },
  { value: 'ផ្សេងៗ', label: 'ផ្សេងៗ(...)', needsDetail: true, detailPlaceholder: 'បញ្ជាក់មូលហេតុ...' },
];

export const DROPOUT_MONTH_OPTIONS = MONTHLY_EXAM_PERIODS.map((m) => m.shortLabel);

export const PROMOTION_STATUS_OPTIONS = ['ឡើងថ្នាក់', 'ប្រឡងឡើងថ្នាក់', 'ត្រួតថ្នាក់'] as const;

export const PROMOTION_REASON_OPTIONS = [
  { value: 'ធ្លាក់មធ្យមភាគ', label: 'ធ្លាក់មធ្យមភាគ', needsDetail: false },
  { value: 'អវត្តមានច្រើន', label: 'អវត្តមានច្រើន', needsDetail: false },
  { value: 'ធ្លាក់មធ្យមភាគ និងអវត្តមានច្រើន', label: 'ធ្លាក់មធ្យមភាគ និងអវត្តមានច្រើន', needsDetail: false },
  { value: 'ផ្សេងៗ', label: 'ផ្សេងៗ(បញ្ចូល)', needsDetail: true },
] as const;

export function makeEmptyGradeCounts(): HomeroomManualGradeCounts {
  return {
    A: { t: 0, f: 0 },
    B: { t: 0, f: 0 },
    C: { t: 0, f: 0 },
    D: { t: 0, f: 0 },
    E: { t: 0, f: 0 },
    F: { t: 0, f: 0 },
  };
}

export function extractStudentVillage(stu: StudentRecord): string {
  const curV = String(stu.profile?.currentAddress?.village || '').trim();
  if (curV) return curV;
  const pobV = String(stu.profile?.birthPlace?.village || '').trim();
  const addr = String(stu.address || '').trim();
  if (addr) {
    const m = addr.match(/ភូមិ\s*([^\s,;/]+)/);
    if (m && m[1]) return m[1].trim();
    const firstPart = addr.split(/[,;/]/)[0]?.trim() || '';
    if (firstPart) return firstPart.replace(/^ភូមិ\s*/, '').trim();
  }
  return pobV;
}

export function formatDropoutReasonDisplay(reason: string, detail?: string): string {
  const r = String(reason || '').trim();
  const d = String(detail || '').trim();
  if (!r) return '—';
  return d ? `${r} (${d})` : r;
}

export function computeMovementRowDerived(row: HomeroomReportMovementRow): {
  remSem1Total: number;
  remSem1Female: number;
  endTotal: number;
  endFemale: number;
} {
  const remSem1Total = Math.max(
    0,
    (Number(row.startTotal) || 0) -
      (Number(row.dropSem1Total) || 0) +
      (Number(row.inSem1Total) || 0) -
      (Number(row.outSem1Total) || 0)
  );
  const remSem1Female = Math.max(
    0,
    (Number(row.startFemale) || 0) -
      (Number(row.dropSem1Female) || 0) +
      (Number(row.inSem1Female) || 0) -
      (Number(row.outSem1Female) || 0)
  );
  const endTotal = Math.max(
    0,
    remSem1Total -
      (Number(row.dropSem2Total) || 0) +
      (Number(row.inSem2Total) || 0) -
      (Number(row.outSem2Total) || 0)
  );
  const endFemale = Math.max(
    0,
    remSem1Female -
      (Number(row.dropSem2Female) || 0) +
      (Number(row.inSem2Female) || 0) -
      (Number(row.outSem2Female) || 0)
  );
  return { remSem1Total, remSem1Female, endTotal, endFemale };
}

export function computeStudentAnnualAbsences(
  stu: StudentRecord,
  className: string,
  dailyAttendance: StudentDailyAttendanceRecord[],
  monthlyEntries: StudentMonthlyEntry[]
): number {
  const normCls = normalizeClassCode(className);
  const nameLower = stu.studentName.trim().toLowerCase();
  const sid = String(stu.studentId || '').trim();
  const id = String(stu.id || '').trim();

  let dailyAbs = 0;
  let hasDailyAny = false;
  for (const rec of dailyAttendance) {
    if (normCls && normalizeClassCode(rec.className) !== normCls) continue;
    const matches =
      (id && rec.studentId === id) ||
      (sid && rec.studentId === sid) ||
      rec.studentName.trim().toLowerCase() === nameLower;
    if (!matches) continue;
    hasDailyAny = true;
    if (rec.status === 'EXCUSED' || rec.status === 'UNEXCUSED') {
      dailyAbs += 1;
    }
  }
  if (hasDailyAny) return dailyAbs;

  let monthlyAbs = 0;
  for (const m of monthlyEntries) {
    if (normCls && normalizeClassCode(m.className) !== normCls) continue;
    const matches =
      (sid && m.studentId === sid) ||
      m.studentName.trim().toLowerCase() === nameLower;
    if (!matches) continue;
    monthlyAbs += Math.max(0, Number(m.absent) || 0);
  }
  return monthlyAbs;
}

function getStudentPctInSheet(
  stu: StudentRecord,
  sheet: HomeroomExamSheet | undefined,
  subjectName: string
): { pct: number | null; isDropped: boolean } {
  if (!sheet) return { pct: null, isDropped: false };
  const key = stu.id || stu.studentId || stu.studentName;
  const row =
    sheet.rows?.[key] ||
    sheet.rows?.[stu.studentId] ||
    Object.values(sheet.rows || {}).find(
      (r) =>
        (stu.studentId && r.studentId === stu.studentId) ||
        r.studentName.trim().toLowerCase() === stu.studentName.trim().toLowerCase()
    );
  const isDropped = row?.studentStatus === 'បោះបង់';
  const subCfg = sheet.subjects.find((s) => s.name.trim() === subjectName.trim());
  if (!subCfg || !row) return { pct: null, isDropped };
  const raw = row.scores?.[subCfg.name];
  if (raw === undefined || raw === '' || raw === null || Number.isNaN(Number(raw))) {
    return { pct: null, isDropped };
  }
  const max = Math.max(1, Number(subCfg.maxScore) || 50);
  return { pct: (Number(raw) / max) * 100, isDropped };
}

function getStudentSemesterSubjectPct(
  stu: StudentRecord,
  exams: HomeroomExamSheet[],
  className: string,
  semester: 1 | 2,
  config: HomeroomSemesterConfig | undefined,
  subjectName: string
): number | null {
  const selectedMonths =
    semester === 1
      ? config?.sem1Months?.length === 3
        ? config.sem1Months
        : DEFAULT_SEM1_MONTHS
      : config?.sem2Months?.length === 3
      ? config.sem2Months
      : DEFAULT_SEM2_MONTHS;

  const monthPcts: number[] = [];
  for (const mKey of selectedMonths) {
    const mSheet = findSheet(exams, className, mKey);
    const { pct } = getStudentPctInSheet(stu, mSheet, subjectName);
    if (pct !== null) monthPcts.push(pct);
  }
  const threeMonthPct =
    monthPcts.length > 0 ? monthPcts.reduce((a, b) => a + b, 0) / monthPcts.length : null;

  const semExamSheet = findSheet(exams, className, semester === 1 ? 'SEM1_EXAM' : 'SEM2_EXAM');
  const semExamPct = getStudentPctInSheet(stu, semExamSheet, subjectName).pct;

  if (threeMonthPct !== null && semExamPct !== null) {
    return (threeMonthPct + semExamPct) / 2;
  }
  return semExamPct ?? threeMonthPct;
}

export function computeSubjectGradeDistribution(
  students: StudentRecord[],
  exams: HomeroomExamSheet[],
  className: string,
  periodKey: string,
  config: HomeroomSemesterConfig | undefined,
  fallbackSubjects: string[] = FALLBACK_EXAM_SUBJECTS
): HomeroomManualSubjectRow[] {
  const norm = normalizeClassCode(className);
  const classSheets = exams.filter((e) => normalizeClassCode(e.className) === norm);

  // Collect ordered unique subjects from relevant sheet(s)
  const subjectSet = new Set<string>();
  const addFromSheet = (sh?: HomeroomExamSheet) => {
    sh?.subjects?.forEach((s) => {
      if (s.name?.trim()) subjectSet.add(s.name.trim());
    });
  };

  if (periodKey === 'SEM1_OVERALL' || periodKey === 'SEM2_OVERALL') {
    const sem = periodKey === 'SEM1_OVERALL' ? 1 : 2;
    const months =
      sem === 1
        ? config?.sem1Months?.length === 3
          ? config.sem1Months
          : DEFAULT_SEM1_MONTHS
        : config?.sem2Months?.length === 3
        ? config.sem2Months
        : DEFAULT_SEM2_MONTHS;
    addFromSheet(findSheet(exams, className, sem === 1 ? 'SEM1_EXAM' : 'SEM2_EXAM'));
    months.forEach((m) => addFromSheet(findSheet(exams, className, m)));
  } else if (periodKey === 'ANNUAL') {
    classSheets.forEach((sh) => addFromSheet(sh));
  } else {
    addFromSheet(findSheet(exams, className, periodKey));
  }

  if (subjectSet.size === 0) {
    (fallbackSubjects.length > 0 ? fallbackSubjects : FALLBACK_EXAM_SUBJECTS).forEach((s) => {
      if (s.trim()) subjectSet.add(s.trim());
    });
  }

  const subjects = Array.from(subjectSet);
  const statusMap =
    periodKey === 'SEM1_OVERALL'
      ? config?.sem1Statuses
      : periodKey === 'SEM2_OVERALL'
      ? config?.sem2Statuses
      : periodKey === 'ANNUAL'
      ? config?.annualStatuses
      : undefined;

  const singleSheet =
    periodKey !== 'SEM1_OVERALL' && periodKey !== 'SEM2_OVERALL' && periodKey !== 'ANNUAL'
      ? findSheet(exams, className, periodKey)
      : undefined;

  return subjects.map((subject) => {
    const counts = makeEmptyGradeCounts();
    let totalStudents = 0;
    let femaleStudents = 0;

    for (const stu of students) {
      const key = stu.id || stu.studentId || stu.studentName;
      const fem = isFemStr(stu.gender);
      const profileDrop = String(stu.profile?.studentStatus || '').includes('បោះបង់');
      const cfgDrop = statusMap?.[key] === 'បោះបង់';
      if (profileDrop || cfgDrop) continue;

      let pct: number | null = null;
      if (periodKey === 'SEM1_OVERALL') {
        pct = getStudentSemesterSubjectPct(stu, exams, className, 1, config, subject);
      } else if (periodKey === 'SEM2_OVERALL') {
        pct = getStudentSemesterSubjectPct(stu, exams, className, 2, config, subject);
      } else if (periodKey === 'ANNUAL') {
        const p1 = getStudentSemesterSubjectPct(stu, exams, className, 1, config, subject);
        const p2 = getStudentSemesterSubjectPct(stu, exams, className, 2, config, subject);
        if (p1 !== null && p2 !== null) pct = (p1 + p2) / 2;
        else pct = p1 ?? p2;
      } else {
        const res = getStudentPctInSheet(stu, singleSheet, subject);
        if (res.isDropped) continue;
        pct = res.pct;
      }

      if (pct === null || Number.isNaN(pct)) continue;
      const letter = computeLetterGrade(pct, 100);
      if (!letter) continue;
      totalStudents += 1;
      if (fem) femaleStudents += 1;
      counts[letter].t += 1;
      if (fem) counts[letter].f += 1;
    }

    return {
      subject,
      totalStudents,
      femaleStudents,
      counts,
    };
  });
}
