import type {
  HomeroomClassReportEntry,
  HomeroomExamSheet,
  HomeroomManualGradeCounts,
  HomeroomManualPeriodGradeEntry,
  HomeroomManualSubjectRow,
  HomeroomPromotionStatus,
  HomeroomReportDropoutEntry,
  HomeroomReportMovementRow,
  HomeroomReportPromotionEntry,
  HomeroomReportTransferEntry,
  HomeroomSemesterConfig,
  StudentDailyAttendanceRecord,
  StudentMonthlyEntry,
  StudentRecord,
} from '../types.ts';
import {
  computeAnnualOverallRows,
  computeExamSheetRows,
  computeMovementRowDerived,
  computeSemesterOverallRows,
  computeStudentAnnualAbsences,
  computeSubjectGradeDistribution,
  FALLBACK_EXAM_SUBJECTS,
  findSemesterConfig,
  findSheet,
  KHMER_GRADES,
  LETTER_GRADES,
  makeEmptyGradeCounts,
  MONTHLY_EXAM_PERIODS,
} from './homeroomGrading.ts';
import { isFemStr, normalizeClassCode, toKhmerNum } from './khmer.ts';

export type ReportDataSourceMode = 'HYBRID' | 'AUTO' | 'MANUAL';
export type ReportTier = 'class' | 'grade' | 'level79' | 'level1012' | 'grand';

export interface TFCount {
  t: number;
  f: number;
}

export function makeTF(t = 0, f = 0): TFCount {
  return { t, f };
}

export function addTF(target: TFCount, src: TFCount): void {
  target.t += src.t;
  target.f += src.f;
}

export function parseGradeLevelNum(className: string): number | null {
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const ascii = String(className || '')
    .replace(/[០-៩]/g, (ch) => {
      const idx = kh.indexOf(ch);
      return idx >= 0 ? String(idx) : ch;
    })
    .trim();
  const norm = normalizeClassCode(ascii);
  const m = norm.match(/^(\d{1,2})/) || ascii.match(/(\d{1,2})/);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  return Number.isFinite(num) ? num : null;
}

export function sortClassNamesByGrade(classes: string[]): string[] {
  const map = new Map<string, string>();
  for (const raw of classes) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const norm = normalizeClassCode(clean);
    if (!map.has(norm)) map.set(norm, clean);
  }
  return Array.from(map.values()).sort((a, b) => {
    const ga = parseGradeLevelNum(a) ?? 999;
    const gb = parseGradeLevelNum(b) ?? 999;
    if (ga !== gb) return ga - gb;
    return a.localeCompare(b, 'km', { numeric: true });
  });
}

export function buildTieredClassRows<
  T extends { key: string; clsName?: string; label: string; tier: ReportTier }
>(
  classItems: T[],
  makeEmpty: (key: string, label: string, tier: ReportTier, clsName?: string) => T,
  addInto: (target: T, src: T) => void,
  options?: {
    showGradeSubtotals?: boolean;
    alwaysShowLevels?: boolean;
    alwaysShowGrand?: boolean;
  }
): T[] {
  const showGradeSubtotals = options?.showGradeSubtotals !== false;
  const alwaysShowLevels = Boolean(options?.alwaysShowLevels);
  const alwaysShowGrand = Boolean(options?.alwaysShowGrand);

  const byGrade = new Map<number, T[]>();
  const otherItems: T[] = [];

  for (const item of classItems) {
    const g = parseGradeLevelNum(item.clsName || item.label);
    if (g !== null) {
      if (!byGrade.has(g)) byGrade.set(g, []);
      byGrade.get(g)!.push(item);
    } else {
      otherItems.push(item);
    }
  }

  const sortedGrades = Array.from(byGrade.keys()).sort((a, b) => a - b);
  const lowerGrades = sortedGrades.filter((g) => g <= 9);
  const upperGrades = sortedGrades.filter((g) => g >= 10);

  const out: T[] = [];

  const pushLevel = (
    grades: number[],
    levelTier: 'level79' | 'level1012',
    levelKey: string,
    levelLabel: string
  ) => {
    const levelRow = makeEmpty(levelKey, levelLabel, levelTier);
    for (const g of grades) {
      const list = byGrade.get(g) || [];
      const gradeRow = makeEmpty(`grd-${g}`, `សរុបកម្រិតថ្នាក់ទី ${toKhmerNum(g)}`, 'grade');
      for (const c of list) {
        out.push(c);
        addInto(gradeRow, c);
      }
      if (showGradeSubtotals && list.length > 0 && (list.length > 1 || sortedGrades.length > 1)) {
        out.push(gradeRow);
      }
      addInto(levelRow, gradeRow);
    }
    if ((grades.length > 0 && classItems.length > 1) || (alwaysShowLevels && grades.length > 0)) {
      out.push(levelRow);
    }
  };

  pushLevel(lowerGrades, 'level79', 'level-7-9', 'សរុបកម្រិតថ្នាក់ទី ៧-៩ (បឋមភូមិ)');
  pushLevel(upperGrades, 'level1012', 'level-10-12', 'សរុបកម្រិតថ្នាក់ទី ១០-១២ (ទុតិយភូមិ)');

  for (const oc of otherItems) out.push(oc);

  if (classItems.length > 1 || (alwaysShowGrand && classItems.length > 0)) {
    const grand = makeEmpty('grand-all', 'សរុបរួមទាំងអស់', 'grand');
    for (const c of classItems) addInto(grand, c);
    out.push(grand);
  }

  return out;
}

export function cloneGradeCounts(src?: Partial<HomeroomManualGradeCounts>): HomeroomManualGradeCounts {
  const out = makeEmptyGradeCounts();
  if (!src) return out;
  for (const g of LETTER_GRADES) {
    out[g].t = Number(src[g]?.t) || 0;
    out[g].f = Number(src[g]?.f) || 0;
  }
  return out;
}

export function addGradeCounts(target: HomeroomManualGradeCounts, src: HomeroomManualGradeCounts): void {
  for (const g of LETTER_GRADES) {
    target[g].t += Number(src[g]?.t) || 0;
    target[g].f += Number(src[g]?.f) || 0;
  }
}

export function hasAnyOverallManualData(entry?: HomeroomManualPeriodGradeEntry): boolean {
  if (!entry) return false;
  if (
    entry.totalStudents > 0 ||
    entry.activeStudents > 0 ||
    entry.passTotal > 0 ||
    entry.failTotal > 0 ||
    entry.dropoutTotal > 0
  ) {
    return true;
  }
  return LETTER_GRADES.some((g) => (entry.counts?.[g]?.t || 0) > 0 || (entry.counts?.[g]?.f || 0) > 0);
}

export function hasAnySubjectManualData(rows?: HomeroomManualSubjectRow[]): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return rows.some(
    (r) =>
      r.totalStudents > 0 ||
      r.femaleStudents > 0 ||
      LETTER_GRADES.some((g) => (r.counts?.[g]?.t || 0) > 0 || (r.counts?.[g]?.f || 0) > 0)
  );
}

// ============================================================================
// 1. OVERALL GRADE DISTRIBUTION SUMMARY
// ============================================================================
export interface OverallSummaryRow {
  key: string;
  clsName?: string;
  label: string;
  tier: ReportTier;
  total: number;
  female: number;
  active: number;
  activeF: number;
  counts: Record<string, TFCount>;
  pass: TFCount;
  fail: TFCount;
  dropout: TFCount;
}

export function evaluateClassStudentGrades(
  cls: string,
  stuList: StudentRecord[],
  exams: HomeroomExamSheet[],
  semesterConfigs: HomeroomSemesterConfig[],
  monthlyEntries: StudentMonthlyEntry[],
  periodKey: string
) {
  const norm = normalizeClassCode(cls);
  const semCfg = findSemesterConfig(semesterConfigs, cls);

  if (periodKey === 'SEM1_OVERALL') {
    return computeSemesterOverallRows(stuList, exams, cls, 1, semCfg).rows.map((r) => ({
      student: r.student,
      letterGrade: r.letterGrade,
      khmerGrade: r.khmerGrade,
      passFail: r.passFail,
      studentStatus: r.studentStatus,
    }));
  }
  if (periodKey === 'SEM2_OVERALL') {
    return computeSemesterOverallRows(stuList, exams, cls, 2, semCfg).rows.map((r) => ({
      student: r.student,
      letterGrade: r.letterGrade,
      khmerGrade: r.khmerGrade,
      passFail: r.passFail,
      studentStatus: r.studentStatus,
    }));
  }
  if (periodKey === 'ANNUAL') {
    return computeAnnualOverallRows(stuList, exams, cls, semCfg).rows.map((r) => ({
      student: r.student,
      letterGrade: r.letterGrade,
      khmerGrade: r.khmerGrade,
      passFail: r.passFail,
      studentStatus: r.studentStatus,
    }));
  }

  const sheet = findSheet(exams, cls, periodKey);
  if (sheet) {
    return computeExamSheetRows(stuList, sheet).rows.map((r) => ({
      student: r.student,
      letterGrade: r.letterGrade,
      khmerGrade: r.khmerGrade,
      passFail: r.passFail,
      studentStatus: r.studentStatus,
    }));
  }

  const mDef = MONTHLY_EXAM_PERIODS.find((m) => m.key === periodKey);
  if (mDef?.monthCode) {
    return stuList.map((stu) => {
      const legacy = monthlyEntries.find(
        (e) =>
          String(e.month || '').padStart(2, '0') === mDef.monthCode &&
          normalizeClassCode(e.className) === norm &&
          e.studentName.trim().toLowerCase() === stu.studentName.trim().toLowerCase()
      );
      const g = (legacy?.grade || '').trim().toUpperCase();
      const isDrop = g === 'X' || String(stu.profile?.studentStatus || '').includes('បោះបង់');
      const letter = ['A', 'B', 'C', 'D', 'E', 'F'].includes(g) ? (g as 'A' | 'B' | 'C' | 'D' | 'E' | 'F') : '';
      const khmer =
        letter === 'A' || letter === 'B'
          ? ('ល្អ' as const)
          : letter === 'C'
          ? ('ល្អបង្គួរ' as const)
          : letter === 'D' || letter === 'E'
          ? ('មធ្យម' as const)
          : letter === 'F'
          ? ('ខ្សោយ' as const)
          : ('' as const);
      const passFail = isDrop
        ? ('ធ្លាក់' as const)
        : letter === 'F'
        ? ('ធ្លាក់' as const)
        : letter
        ? ('ជាប់' as const)
        : ('' as const);
      return {
        student: stu,
        letterGrade: isDrop ? ('' as const) : letter,
        khmerGrade: isDrop ? ('' as const) : khmer,
        passFail,
        studentStatus: isDrop ? ('បោះបង់' as const) : ('រៀនជាក់ស្ដែង' as const),
      };
    });
  }

  return stuList.map((stu) => {
    const isDrop = String(stu.profile?.studentStatus || '').includes('បោះបង់');
    return {
      student: stu,
      letterGrade: '' as const,
      khmerGrade: '' as const,
      passFail: '' as const,
      studentStatus: isDrop ? ('បោះបង់' as const) : ('រៀនជាក់ស្ដែង' as const),
    };
  });
}

export function buildTieredOverallRows(params: {
  classes: string[];
  studentsByClass: Map<string, StudentRecord[]>;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  monthlyEntries: StudentMonthlyEntry[];
  reportsByClass: Record<string, HomeroomClassReportEntry>;
  periodKey: string;
  scaleMode: 'ABCDEF' | 'KHMER';
  sourceMode: ReportDataSourceMode;
  showGradeSubtotals?: boolean;
  alwaysShowLevels?: boolean;
}): OverallSummaryRow[] {
  const {
    classes,
    studentsByClass,
    exams,
    semesterConfigs,
    monthlyEntries,
    reportsByClass,
    periodKey,
    scaleMode,
    sourceMode,
    showGradeSubtotals = true,
    alwaysShowLevels = false,
  } = params;

  const buckets = scaleMode === 'ABCDEF' ? [...LETTER_GRADES] : [...KHMER_GRADES];

  const makeEmpty = (key: string, label: string, tier: ReportTier, clsName?: string): OverallSummaryRow => {
    const counts: Record<string, TFCount> = {};
    for (const b of buckets) counts[b] = makeTF();
    return {
      key,
      clsName,
      label,
      tier,
      total: 0,
      female: 0,
      active: 0,
      activeF: 0,
      counts,
      pass: makeTF(),
      fail: makeTF(),
      dropout: makeTF(),
    };
  };

  const addInto = (target: OverallSummaryRow, src: OverallSummaryRow) => {
    target.total += src.total;
    target.female += src.female;
    target.active += src.active;
    target.activeF += src.activeF;
    addTF(target.pass, src.pass);
    addTF(target.fail, src.fail);
    addTF(target.dropout, src.dropout);
    for (const b of buckets) {
      addTF(target.counts[b], src.counts[b]);
    }
  };

  const classItems: OverallSummaryRow[] = classes.map((cls) => {
    const norm = normalizeClassCode(cls);
    const row = makeEmpty(`cls-${cls}`, `ថ្នាក់ទី ${cls}`, 'class', cls);
    const manualEntry = reportsByClass[norm]?.manualOverallGrades?.[periodKey];
    const useManual =
      sourceMode === 'MANUAL' || (sourceMode === 'HYBRID' && hasAnyOverallManualData(manualEntry));

    if (useManual) {
      if (manualEntry) {
        row.total = manualEntry.totalStudents || 0;
        row.female = manualEntry.femaleStudents || 0;
        row.active = manualEntry.activeStudents || 0;
        row.activeF = manualEntry.activeFemale || 0;
        row.pass = makeTF(manualEntry.passTotal || 0, manualEntry.passFemale || 0);
        row.fail = makeTF(manualEntry.failTotal || 0, manualEntry.failFemale || 0);
        row.dropout = makeTF(manualEntry.dropoutTotal || 0, manualEntry.dropoutFemale || 0);
        if (scaleMode === 'ABCDEF') {
          for (const g of LETTER_GRADES) {
            row.counts[g] = makeTF(manualEntry.counts?.[g]?.t || 0, manualEntry.counts?.[g]?.f || 0);
          }
        } else {
          // Map ABCDEF manual counts to Khmer equivalents
          row.counts['ល្អ'] = makeTF(
            (manualEntry.counts?.A?.t || 0) + (manualEntry.counts?.B?.t || 0),
            (manualEntry.counts?.A?.f || 0) + (manualEntry.counts?.B?.f || 0)
          );
          row.counts['ល្អបង្គួរ'] = makeTF(manualEntry.counts?.C?.t || 0, manualEntry.counts?.C?.f || 0);
          row.counts['មធ្យម'] = makeTF(
            (manualEntry.counts?.D?.t || 0) + (manualEntry.counts?.E?.t || 0),
            (manualEntry.counts?.D?.f || 0) + (manualEntry.counts?.E?.f || 0)
          );
          row.counts['ខ្សោយ'] = makeTF(manualEntry.counts?.F?.t || 0, manualEntry.counts?.F?.f || 0);
        }
      }
      return row;
    }

    const stuList = studentsByClass.get(norm) || [];
    const evaluated = evaluateClassStudentGrades(cls, stuList, exams, semesterConfigs, monthlyEntries, periodKey);
    for (const item of evaluated) {
      const f = isFemStr(item.student.gender);
      row.total++;
      if (f) row.female++;
      if (item.studentStatus === 'បោះបង់') {
        row.dropout.t++;
        if (f) row.dropout.f++;
        continue;
      }
      row.active++;
      if (f) row.activeF++;
      if (item.passFail === 'ជាប់') {
        row.pass.t++;
        if (f) row.pass.f++;
      } else if (item.passFail === 'ធ្លាក់') {
        row.fail.t++;
        if (f) row.fail.f++;
      }
      const gVal = scaleMode === 'ABCDEF' ? item.letterGrade : item.khmerGrade;
      if (gVal && row.counts[gVal]) {
        row.counts[gVal].t++;
        if (f) row.counts[gVal].f++;
      }
    }
    return row;
  });

  return buildTieredClassRows(classItems, makeEmpty, addInto, {
    showGradeSubtotals,
    alwaysShowLevels,
    alwaysShowGrand: alwaysShowLevels,
  });
}

// ============================================================================
// 2. SUBJECT ABCDEF SUMMARY (PER-CLASS + 7-9 + 10-12 + GRAND)
// ============================================================================
export interface SubjectTieredRow {
  key: string;
  clsName?: string;
  label: string;
  tier: ReportTier;
  totalStudents: number;
  femaleStudents: number;
  counts: HomeroomManualGradeCounts;
}

export interface SubjectLevelBucket {
  totalStudents: number;
  femaleStudents: number;
  counts: HomeroomManualGradeCounts;
}

export interface AllSubjectsLevelMatrixRow {
  subject: string;
  level79: SubjectLevelBucket;
  level1012: SubjectLevelBucket;
  grand: SubjectLevelBucket;
}

export interface SubjectAllMatrixRow {
  key: string;
  clsName?: string;
  label: string;
  tier: ReportTier;
  bySubject: Record<string, SubjectLevelBucket>;
}

export function computeSchoolSubjectsSummary(params: {
  classes: string[];
  studentsByClass: Map<string, StudentRecord[]>;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  reportsByClass: Record<string, HomeroomClassReportEntry>;
  timetableSubjectsByClass?: Record<string, string[]>;
  periodKey: string;
  sourceMode: ReportDataSourceMode;
}) {
  const {
    classes,
    studentsByClass,
    exams,
    semesterConfigs,
    reportsByClass,
    timetableSubjectsByClass = {},
    periodKey,
    sourceMode,
  } = params;

  // Per class -> Map<subjectName, HomeroomManualSubjectRow>
  const perClassSubjects = new Map<string, Map<string, HomeroomManualSubjectRow>>();
  const orderedSubjects: string[] = [];
  const seenSubj = new Set<string>();

  const registerSubj = (name: string) => {
    const clean = String(name || '').trim();
    if (!clean || /^(រដ្ឋបាល|ប្រចាំការ|សម្អាត|គ្មាន)$/i.test(clean)) return;
    if (!seenSubj.has(clean)) {
      seenSubj.add(clean);
      orderedSubjects.push(clean);
    }
  };

  for (const cls of classes) {
    const norm = normalizeClassCode(cls);
    const manualRows = reportsByClass[norm]?.manualSubjectGrades?.[periodKey];
    const useManual =
      sourceMode === 'MANUAL' || (sourceMode === 'HYBRID' && hasAnySubjectManualData(manualRows));

    let rows: HomeroomManualSubjectRow[];
    if (useManual) {
      rows = (manualRows || []).map((r) => ({
        subject: r.subject.trim(),
        totalStudents: Number(r.totalStudents) || 0,
        femaleStudents: Number(r.femaleStudents) || 0,
        counts: cloneGradeCounts(r.counts),
      }));
    } else {
      const stuList = studentsByClass.get(norm) || [];
      const cfg = findSemesterConfig(semesterConfigs, cls);
      const ttSubjects = timetableSubjectsByClass[norm] || FALLBACK_EXAM_SUBJECTS;
      rows = computeSubjectGradeDistribution(stuList, exams, cls, periodKey, cfg, ttSubjects);
    }

    const subjMap = new Map<string, HomeroomManualSubjectRow>();
    for (const r of rows) {
      const name = r.subject.trim();
      if (!name) continue;
      registerSubj(name);
      subjMap.set(name, r);
    }
    perClassSubjects.set(norm, subjMap);
  }

  const getTieredRowsForSubject = (
    subjectName: string,
    options?: { showGradeSubtotals?: boolean; alwaysShowLevels?: boolean }
  ): SubjectTieredRow[] => {
    const makeEmpty = (key: string, label: string, tier: ReportTier, clsName?: string): SubjectTieredRow => ({
      key,
      clsName,
      label,
      tier,
      totalStudents: 0,
      femaleStudents: 0,
      counts: makeEmptyGradeCounts(),
    });
    const addInto = (target: SubjectTieredRow, src: SubjectTieredRow) => {
      target.totalStudents += src.totalStudents;
      target.femaleStudents += src.femaleStudents;
      addGradeCounts(target.counts, src.counts);
    };

    const classItems: SubjectTieredRow[] = classes.map((cls) => {
      const norm = normalizeClassCode(cls);
      const found = perClassSubjects.get(norm)?.get(subjectName);
      return {
        key: `subj-${subjectName}-cls-${cls}`,
        clsName: cls,
        label: `ថ្នាក់ទី ${cls}`,
        tier: 'class',
        totalStudents: found?.totalStudents || 0,
        femaleStudents: found?.femaleStudents || 0,
        counts: cloneGradeCounts(found?.counts),
      };
    });

    return buildTieredClassRows(classItems, makeEmpty, addInto, {
      showGradeSubtotals: options?.showGradeSubtotals !== false,
      alwaysShowLevels: options?.alwaysShowLevels,
      alwaysShowGrand: options?.alwaysShowLevels,
    });
  };

  const makeEmptyBucket = (): SubjectLevelBucket => ({
    totalStudents: 0,
    femaleStudents: 0,
    counts: makeEmptyGradeCounts(),
  });

  const allSubjectsMatrix: AllSubjectsLevelMatrixRow[] = orderedSubjects.map((subject) => {
    const level79 = makeEmptyBucket();
    const level1012 = makeEmptyBucket();
    const grand = makeEmptyBucket();

    for (const cls of classes) {
      const norm = normalizeClassCode(cls);
      const found = perClassSubjects.get(norm)?.get(subject);
      if (!found) continue;
      const g = parseGradeLevelNum(cls);
      const addToBucket = (b: SubjectLevelBucket) => {
        b.totalStudents += found.totalStudents;
        b.femaleStudents += found.femaleStudents;
        addGradeCounts(b.counts, found.counts);
      };
      addToBucket(grand);
      if (g !== null && g <= 9) addToBucket(level79);
      else if (g !== null && g >= 10) addToBucket(level1012);
    }

    return { subject, level79, level1012, grand };
  });

  const getAllSubjectsMatrixTieredRows = (options?: {
    showGradeSubtotals?: boolean;
    alwaysShowLevels?: boolean;
  }): SubjectAllMatrixRow[] => {
    const makeEmpty = (
      key: string,
      label: string,
      tier: ReportTier,
      clsName?: string
    ): SubjectAllMatrixRow => {
      const bySubject: Record<string, SubjectLevelBucket> = {};
      for (const s of orderedSubjects) {
        bySubject[s] = makeEmptyBucket();
      }
      return { key, clsName, label, tier, bySubject };
    };
    const addInto = (target: SubjectAllMatrixRow, src: SubjectAllMatrixRow) => {
      for (const s of orderedSubjects) {
        const tB = target.bySubject[s];
        const sB = src.bySubject[s];
        if (!tB || !sB) continue;
        tB.totalStudents += sB.totalStudents;
        tB.femaleStudents += sB.femaleStudents;
        addGradeCounts(tB.counts, sB.counts);
      }
    };

    const classItems: SubjectAllMatrixRow[] = classes.map((cls) => {
      const norm = normalizeClassCode(cls);
      const clsMap = perClassSubjects.get(norm);
      const bySubject: Record<string, SubjectLevelBucket> = {};
      for (const s of orderedSubjects) {
        const found = clsMap?.get(s);
        bySubject[s] = {
          totalStudents: found?.totalStudents || 0,
          femaleStudents: found?.femaleStudents || 0,
          counts: cloneGradeCounts(found?.counts),
        };
      }
      return {
        key: `subj-mat-cls-${cls}`,
        clsName: cls,
        label: `ថ្នាក់ទី ${cls}`,
        tier: 'class',
        bySubject,
      };
    });

    return buildTieredClassRows(classItems, makeEmpty, addInto, {
      showGradeSubtotals: options?.showGradeSubtotals !== false,
      alwaysShowLevels: options?.alwaysShowLevels,
      alwaysShowGrand: options?.alwaysShowLevels,
    });
  };

  return {
    subjectNames: orderedSubjects,
    getTieredRowsForSubject,
    allSubjectsMatrix,
    getAllSubjectsMatrixTieredRows,
  };
}

export function buildAllSubjectsMatrixSheetAoA(
  rows: SubjectAllMatrixRow[],
  subjectNames: string[]
): {
  aoa: (string | number)[][];
  merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>;
} {
  const headerTop: (string | number)[] = ['ថ្នាក់ / កម្រិត'];
  const headerSub: (string | number)[] = [''];
  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [
    { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
  ];

  subjectNames.forEach((subj, idx) => {
    const startCol = 1 + idx * 14;
    merges.push({ s: { r: 0, c: startCol }, e: { r: 0, c: startCol + 13 } });
    headerTop.push(subj);
    for (let k = 1; k < 14; k++) headerTop.push('');
    headerSub.push('ប្រឡង_សរុប', 'ប្រឡង_ស្រី');
    for (const g of LETTER_GRADES) {
      headerSub.push(`${g}_សរុប`, `${g}_ស្រី`);
    }
  });

  const dataRows: (string | number)[][] = rows.map((row) => {
    const line: (string | number)[] = [row.label];
    for (const subj of subjectNames) {
      const b = row.bySubject[subj];
      line.push(b?.totalStudents || 0, b?.femaleStudents || 0);
      for (const g of LETTER_GRADES) {
        line.push(b?.counts?.[g]?.t || 0, b?.counts?.[g]?.f || 0);
      }
    }
    return line;
  });

  return {
    aoa: [headerTop, headerSub, ...dataRows],
    merges,
  };
}

// ============================================================================
// 3. UNIFIED STATUS SUMMARY (DROPOUT, TRANSFER IN/OUT, PROMOTED, RE-EXAM, REPEAT)
// ============================================================================
export interface UnifiedStatusRow {
  key: string;
  clsName?: string;
  label: string;
  tier: ReportTier;
  listed: TFCount;
  start: TFCount;
  end: TFCount;
  dropSem1: TFCount;
  dropSem2: TFCount;
  dropout: TFCount;
  transferInSem1: TFCount;
  transferInSem2: TFCount;
  transferIn: TFCount;
  transferOutSem1: TFCount;
  transferOutSem2: TFCount;
  transferOut: TFCount;
  promoted: TFCount;
  reExam: TFCount;
  repeat: TFCount;
}

export interface AutoDropoutRosterLike {
  className: string;
  student: StudentRecord;
  semester: 'ឆមាសទី១' | 'ឆមាសទី២' | '';
}

export interface AutoTransferRosterLike {
  className: string;
  student: StudentRecord;
  transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ';
  semester: 'ឆមាសទី១' | 'ឆមាសទី២';
}

export interface AutoPromotionRosterLike {
  className: string;
  student: StudentRecord;
  annualStatus: HomeroomPromotionStatus;
}

export function buildTieredUnifiedStatusRows(params: {
  classes: string[];
  studentsByClass: Map<string, StudentRecord[]>;
  reportsByClass: Record<string, HomeroomClassReportEntry>;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  monthlyEntries: StudentMonthlyEntry[];
  dailyAttendance: StudentDailyAttendanceRecord[];
  autoDropouts?: AutoDropoutRosterLike[];
  autoTransfers?: AutoTransferRosterLike[];
  autoPromotions?: AutoPromotionRosterLike[];
  sourceMode: ReportDataSourceMode;
  showGradeSubtotals?: boolean;
  alwaysShowLevels?: boolean;
}): UnifiedStatusRow[] {
  const {
    classes,
    studentsByClass,
    reportsByClass,
    exams,
    semesterConfigs,
    monthlyEntries,
    dailyAttendance,
    autoDropouts,
    autoTransfers,
    autoPromotions,
    sourceMode,
    showGradeSubtotals = true,
    alwaysShowLevels = false,
  } = params;

  const makeEmpty = (key: string, label: string, tier: ReportTier, clsName?: string): UnifiedStatusRow => ({
    key,
    clsName,
    label,
    tier,
    listed: makeTF(),
    start: makeTF(),
    end: makeTF(),
    dropSem1: makeTF(),
    dropSem2: makeTF(),
    dropout: makeTF(),
    transferInSem1: makeTF(),
    transferInSem2: makeTF(),
    transferIn: makeTF(),
    transferOutSem1: makeTF(),
    transferOutSem2: makeTF(),
    transferOut: makeTF(),
    promoted: makeTF(),
    reExam: makeTF(),
    repeat: makeTF(),
  });

  const addInto = (target: UnifiedStatusRow, src: UnifiedStatusRow) => {
    addTF(target.listed, src.listed);
    addTF(target.start, src.start);
    addTF(target.end, src.end);
    addTF(target.dropSem1, src.dropSem1);
    addTF(target.dropSem2, src.dropSem2);
    addTF(target.dropout, src.dropout);
    addTF(target.transferInSem1, src.transferInSem1);
    addTF(target.transferInSem2, src.transferInSem2);
    addTF(target.transferIn, src.transferIn);
    addTF(target.transferOutSem1, src.transferOutSem1);
    addTF(target.transferOutSem2, src.transferOutSem2);
    addTF(target.transferOut, src.transferOut);
    addTF(target.promoted, src.promoted);
    addTF(target.reExam, src.reExam);
    addTF(target.repeat, src.repeat);
  };

  // Helper: compute auto dropouts for a single class if precomputed array wasn't passed
  const getAutoDropoutsForClass = (cls: string): Array<{ student: StudentRecord; semester: 'ឆមាសទី១' | 'ឆមាសទី២' | '' }> => {
    const norm = normalizeClassCode(cls);
    if (autoDropouts) {
      return autoDropouts
        .filter((d) => normalizeClassCode(d.className) === norm)
        .map((d) => ({ student: d.student, semester: d.semester }));
    }
    const stuList = studentsByClass.get(norm) || [];
    const seen = new Map<string, { student: StudentRecord; sem2Hint: boolean }>();
    const reg = (stu: StudentRecord, sem2: boolean) => {
      const k = String(stu.id || stu.studentId || stu.studentName).trim();
      const ex = seen.get(k);
      if (ex) {
        if (sem2) ex.sem2Hint = true;
      } else {
        seen.set(k, { student: stu, sem2Hint: sem2 });
      }
    };
    for (const sheet of exams) {
      if (normalizeClassCode(sheet.className) !== norm) continue;
      const computed = computeExamSheetRows(stuList, sheet);
      for (const r of computed.rows) {
        if (r.studentStatus === 'បោះបង់') reg(r.student, sheet.periodKey.includes('SEM2'));
      }
    }
    const cfg = findSemesterConfig(semesterConfigs, cls);
    if (cfg) {
      for (const stu of stuList) {
        const k = stu.id || stu.studentId || stu.studentName;
        if (cfg.sem1Statuses?.[k] === 'បោះបង់') reg(stu, false);
        if (cfg.sem2Statuses?.[k] === 'បោះបង់') reg(stu, true);
        if (cfg.annualStatuses?.[k] === 'បោះបង់') reg(stu, true);
      }
    }
    for (const stu of stuList) {
      if (String(stu.profile?.studentStatus || '').includes('បោះបង់')) reg(stu, false);
    }
    const metaMap = reportsByClass[norm]?.autoDropoutMeta || {};
    return Array.from(seen.entries()).map(([k, v]) => {
      const m = metaMap[k];
      const sem = m?.semester || (v.sem2Hint ? 'ឆមាសទី២' : 'ឆមាសទី១');
      return { student: v.student, semester: sem };
    });
  };

  const getAutoTransfersForClass = (cls: string): Array<{ student: StudentRecord; transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ'; semester: 'ឆមាសទី១' | 'ឆមាសទី២' }> => {
    const norm = normalizeClassCode(cls);
    if (autoTransfers) {
      return autoTransfers
        .filter((t) => normalizeClassCode(t.className) === norm)
        .map((t) => ({ student: t.student, transferType: t.transferType, semester: t.semester }));
    }
    const stuList = studentsByClass.get(norm) || [];
    const metaMap = reportsByClass[norm]?.autoTransferMeta || {};
    const out: Array<{ student: StudentRecord; transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ'; semester: 'ឆមាសទី១' | 'ឆមាសទី២' }> = [];
    for (const stu of stuList) {
      const st = String(stu.profile?.studentStatus || '').trim();
      const isTransferIn = st.includes('ផ្ទេរចូល');
      const isTransferOut = st.includes('ផ្ទេរចេញ');
      if (!isTransferIn && !isTransferOut) continue;
      const k = String(stu.id || stu.studentId || `${norm}__${stu.studentName}`).trim();
      const m = metaMap[k];
      out.push({
        student: stu,
        transferType: isTransferIn ? 'ផ្ទេរចូល' : 'ផ្ទេរចេញ',
        semester: m?.semester === 'ឆមាសទី២' ? 'ឆមាសទី២' : 'ឆមាសទី១',
      });
    }
    return out;
  };

  const getAutoPromotionsForClass = (cls: string): Array<{ student: StudentRecord; annualStatus: HomeroomPromotionStatus }> => {
    const norm = normalizeClassCode(cls);
    if (autoPromotions) {
      return autoPromotions
        .filter((p) => normalizeClassCode(p.className) === norm)
        .map((p) => ({ student: p.student, annualStatus: p.annualStatus }));
    }
    const stuList = studentsByClass.get(norm) || [];
    const cfg = findSemesterConfig(semesterConfigs, cls);
    const annual = computeAnnualOverallRows(stuList, exams, cls, cfg);
    const savedMeta = reportsByClass[norm]?.autoPromotionMeta || {};
    const out: Array<{ student: StudentRecord; annualStatus: HomeroomPromotionStatus }> = [];
    for (const r of annual.rows) {
      const profileSt = String(r.student.profile?.studentStatus || '').trim();
      if (r.studentStatus === 'បោះបង់' || profileSt.includes('បោះបង់') || profileSt.includes('ផ្ទេរចេញ')) {
        continue;
      }
      const stuKey = String(r.student.id || r.student.studentId || `${norm}__${r.student.studentName}`).trim();
      const saved = savedMeta[stuKey];
      let defaultStatus: HomeroomPromotionStatus = 'ឡើងថ្នាក់';
      if (profileSt.includes('ត្រួតថ្នាក់')) defaultStatus = 'ត្រួតថ្នាក់';
      else if (r.passFail === 'ធ្លាក់') defaultStatus = 'ប្រឡងឡើងថ្នាក់';
      // Ensure helper import used cleanly if needed
      void dailyAttendance;
      void monthlyEntries;
      void computeStudentAnnualAbsences;
      out.push({
        student: r.student,
        annualStatus: saved?.annualStatus || defaultStatus,
      });
    }
    return out;
  };

  const classItems: UnifiedStatusRow[] = classes.map((cls) => {
    const norm = normalizeClassCode(cls);
    const rep = reportsByClass[norm];
    const stuList = studentsByClass.get(norm) || [];
    const row = makeEmpty(`cls-${cls}`, `ថ្នាក់ទី ${cls}`, 'class', cls);
    row.listed = makeTF(stuList.length, stuList.filter((s) => isFemStr(s.gender)).length);

    // 1. DROPOUTS
    const manualDropArr: HomeroomReportDropoutEntry[] = rep?.manualDropouts || [];
    const manMov: HomeroomReportMovementRow | undefined = rep?.manualMovement;
    const manMovHasDrop =
      !!manMov &&
      (manMov.dropSem1Total > 0 || manMov.dropSem1Female > 0 || manMov.dropSem2Total > 0 || manMov.dropSem2Female > 0);
    const autoDropArr = getAutoDropoutsForClass(cls);

    if (sourceMode === 'MANUAL') {
      if (manualDropArr.length > 0) {
        for (const d of manualDropArr) {
          const fem = isFemStr(d.gender);
          if (d.semester === 'ឆមាសទី២') {
            row.dropSem2.t++;
            if (fem) row.dropSem2.f++;
          } else {
            row.dropSem1.t++;
            if (fem) row.dropSem1.f++;
          }
        }
      } else if (manMovHasDrop && manMov) {
        row.dropSem1 = makeTF(manMov.dropSem1Total, manMov.dropSem1Female);
        row.dropSem2 = makeTF(manMov.dropSem2Total, manMov.dropSem2Female);
      }
    } else if (sourceMode === 'AUTO') {
      for (const d of autoDropArr) {
        const fem = isFemStr(d.student.gender);
        if (d.semester === 'ឆមាសទី២') {
          row.dropSem2.t++;
          if (fem) row.dropSem2.f++;
        } else {
          row.dropSem1.t++;
          if (fem) row.dropSem1.f++;
        }
      }
    } else {
      // HYBRID
      if (manualDropArr.length > 0) {
        for (const d of manualDropArr) {
          const fem = isFemStr(d.gender);
          if (d.semester === 'ឆមាសទី២') {
            row.dropSem2.t++;
            if (fem) row.dropSem2.f++;
          } else {
            row.dropSem1.t++;
            if (fem) row.dropSem1.f++;
          }
        }
      } else if (autoDropArr.length > 0) {
        for (const d of autoDropArr) {
          const fem = isFemStr(d.student.gender);
          if (d.semester === 'ឆមាសទី២') {
            row.dropSem2.t++;
            if (fem) row.dropSem2.f++;
          } else {
            row.dropSem1.t++;
            if (fem) row.dropSem1.f++;
          }
        }
      } else if (manMovHasDrop && manMov) {
        row.dropSem1 = makeTF(manMov.dropSem1Total, manMov.dropSem1Female);
        row.dropSem2 = makeTF(manMov.dropSem2Total, manMov.dropSem2Female);
      }
    }
    row.dropout = makeTF(row.dropSem1.t + row.dropSem2.t, row.dropSem1.f + row.dropSem2.f);

    // 2. TRANSFERS IN / OUT
    const manualTrArr: HomeroomReportTransferEntry[] = rep?.manualTransfers || [];
    const manMovHasTr =
      !!manMov &&
      (manMov.inSem1Total > 0 ||
        manMov.inSem2Total > 0 ||
        manMov.outSem1Total > 0 ||
        manMov.outSem2Total > 0);
    const autoTrArr = getAutoTransfersForClass(cls);

    const accumulateTransfers = (
      items: Array<{ transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ'; semester: string; gender: string }>
    ) => {
      for (const tr of items) {
        const fem = isFemStr(tr.gender);
        const isSem2 = tr.semester === 'ឆមាសទី២';
        if (tr.transferType === 'ផ្ទេរចូល') {
          if (isSem2) {
            row.transferInSem2.t++;
            if (fem) row.transferInSem2.f++;
          } else {
            row.transferInSem1.t++;
            if (fem) row.transferInSem1.f++;
          }
        } else {
          if (isSem2) {
            row.transferOutSem2.t++;
            if (fem) row.transferOutSem2.f++;
          } else {
            row.transferOutSem1.t++;
            if (fem) row.transferOutSem1.f++;
          }
        }
      }
    };

    if (sourceMode === 'MANUAL') {
      if (manualTrArr.length > 0) {
        accumulateTransfers(manualTrArr);
      } else if (manMovHasTr && manMov) {
        row.transferInSem1 = makeTF(manMov.inSem1Total, manMov.inSem1Female);
        row.transferInSem2 = makeTF(manMov.inSem2Total, manMov.inSem2Female);
        row.transferOutSem1 = makeTF(manMov.outSem1Total, manMov.outSem1Female);
        row.transferOutSem2 = makeTF(manMov.outSem2Total, manMov.outSem2Female);
      }
    } else if (sourceMode === 'AUTO') {
      accumulateTransfers(
        autoTrArr.map((t) => ({
          transferType: t.transferType,
          semester: t.semester,
          gender: t.student.gender,
        }))
      );
    } else {
      if (manualTrArr.length > 0) {
        accumulateTransfers(manualTrArr);
      } else if (autoTrArr.length > 0) {
        accumulateTransfers(
          autoTrArr.map((t) => ({
            transferType: t.transferType,
            semester: t.semester,
            gender: t.student.gender,
          }))
        );
      } else if (manMovHasTr && manMov) {
        row.transferInSem1 = makeTF(manMov.inSem1Total, manMov.inSem1Female);
        row.transferInSem2 = makeTF(manMov.inSem2Total, manMov.inSem2Female);
        row.transferOutSem1 = makeTF(manMov.outSem1Total, manMov.outSem1Female);
        row.transferOutSem2 = makeTF(manMov.outSem2Total, manMov.outSem2Female);
      }
    }
    row.transferIn = makeTF(
      row.transferInSem1.t + row.transferInSem2.t,
      row.transferInSem1.f + row.transferInSem2.f
    );
    row.transferOut = makeTF(
      row.transferOutSem1.t + row.transferOutSem2.t,
      row.transferOutSem1.f + row.transferOutSem2.f
    );

    // 3. START / END MOVEMENT COUNTS
    const useManMovStart =
      sourceMode === 'MANUAL' || (sourceMode === 'HYBRID' && !!manMov && manMov.startTotal > 0);
    if (useManMovStart && manMov) {
      row.start = makeTF(manMov.startTotal || 0, manMov.startFemale || 0);
    } else if (sourceMode !== 'MANUAL') {
      const overrideStart = rep?.autoMovementStart;
      const defaultStartT = Math.max(0, row.listed.t - row.transferIn.t);
      const defaultStartF = Math.max(0, row.listed.f - row.transferIn.f);
      row.start = makeTF(
        overrideStart ? overrideStart.startTotal : defaultStartT,
        overrideStart ? overrideStart.startFemale : defaultStartF
      );
    }

    const movForCalc: HomeroomReportMovementRow = {
      className: cls,
      startTotal: row.start.t,
      startFemale: row.start.f,
      dropSem1Total: row.dropSem1.t,
      dropSem1Female: row.dropSem1.f,
      inSem1Total: row.transferInSem1.t,
      inSem1Female: row.transferInSem1.f,
      outSem1Total: row.transferOutSem1.t,
      outSem1Female: row.transferOutSem1.f,
      dropSem2Total: row.dropSem2.t,
      dropSem2Female: row.dropSem2.f,
      inSem2Total: row.transferInSem2.t,
      inSem2Female: row.transferInSem2.f,
      outSem2Total: row.transferOutSem2.t,
      outSem2Female: row.transferOutSem2.f,
    };
    const derived = computeMovementRowDerived(movForCalc);
    row.end = makeTF(derived.endTotal, derived.endFemale);

    // 4. PROMOTION / RE-EXAM / REPEAT
    const manualPromArr: HomeroomReportPromotionEntry[] = rep?.manualPromotions || [];
    const useManualProm =
      sourceMode === 'MANUAL' || (sourceMode === 'HYBRID' && manualPromArr.length > 0);

    if (useManualProm) {
      for (const p of manualPromArr) {
        const fem = isFemStr(p.gender);
        if (p.annualStatus === 'ប្រឡងឡើងថ្នាក់') {
          row.reExam.t++;
          if (fem) row.reExam.f++;
        } else if (p.annualStatus === 'ត្រួតថ្នាក់') {
          row.repeat.t++;
          if (fem) row.repeat.f++;
        } else {
          row.promoted.t++;
          if (fem) row.promoted.f++;
        }
      }
    } else {
      const autoPromArr = getAutoPromotionsForClass(cls);
      for (const p of autoPromArr) {
        const fem = isFemStr(p.student.gender);
        if (p.annualStatus === 'ប្រឡងឡើងថ្នាក់') {
          row.reExam.t++;
          if (fem) row.reExam.f++;
        } else if (p.annualStatus === 'ត្រួតថ្នាក់') {
          row.repeat.t++;
          if (fem) row.repeat.f++;
        } else {
          row.promoted.t++;
          if (fem) row.promoted.f++;
        }
      }
    }

    return row;
  });

  return buildTieredClassRows(classItems, makeEmpty, addInto, {
    showGradeSubtotals,
    alwaysShowLevels,
    alwaysShowGrand: alwaysShowLevels,
  });
}
