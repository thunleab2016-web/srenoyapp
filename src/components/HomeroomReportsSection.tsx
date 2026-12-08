import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpen,
  ClipboardEdit,
  Database,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type {
  HomeroomClassReportEntry,
  HomeroomExamSheet,
  HomeroomManualGradeCounts,
  HomeroomManualPeriodGradeEntry,
  HomeroomManualSubjectRow,
  HomeroomPromotionReason,
  HomeroomPromotionStatus,
  HomeroomReportDropoutEntry,
  HomeroomReportMovementRow,
  HomeroomReportPromotionEntry,
  HomeroomReportTransferEntry,
  HomeroomSemesterConfig,
  OrgInfo,
  StudentDailyAttendanceRecord,
  StudentMonthlyEntry,
  StudentRecord,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportAoAToExcel, exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import {
  ALL_REPORT_PERIODS,
  computeAnnualOverallRows,
  computeExamSheetRows,
  computeMovementRowDerived,
  computeSemesterOverallRows,
  computeStudentAnnualAbsences,
  computeSubjectGradeDistribution,
  DROPOUT_MONTH_OPTIONS,
  DROPOUT_REASON_OPTIONS,
  extractStudentVillage,
  FALLBACK_EXAM_SUBJECTS,
  findSemesterConfig,
  findSheet,
  formatDropoutReasonDisplay,
  formatKhmerOfficialPlaceLine,
  getPeriodLabel,
  getPeriodShortLabel,
  KHMER_GRADES,
  LETTER_GRADES,
  makeEmptyGradeCounts,
  MONTHLY_EXAM_PERIODS,
  PROMOTION_REASON_OPTIONS,
  PROMOTION_STATUS_OPTIONS,
} from '../utils/homeroomGrading';
import {
  buildAllSubjectsMatrixSheetAoA,
  buildTieredClassRows,
  computeSchoolSubjectsSummary,
  sortClassNamesByGrade,
  type ReportTier,
} from '../utils/homeroomReportSummary';
import {
  getKhmerFormattedDates,
  isFemStr,
  isLeadershipOrAdmin,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { HomeroomLeadershipSummaryPanel } from './HomeroomLeadershipSummaryPanel';
import { HomeroomManualReportsPanel, type ReportSubTab } from './HomeroomManualReportsPanel';
import { HomeroomSubjectMatrixTable } from './HomeroomSubjectMatrixTable';
import { useUi } from './UiFeedback';

type ReportMode = 'AUTO' | 'MANUAL';
type ActiveReportTab = ReportSubTab | 'leadershipSummary';

interface HomeroomReportsSectionProps {
  user?: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  monthlyEntries: StudentMonthlyEntry[];
  dailyAttendance?: StudentDailyAttendanceRecord[];
  timetableSubjectsByClass?: Record<string, string[]>;
}

function getGradeNum(className: string): number | null {
  const norm = normalizeClassCode(className);
  const m = norm.match(/^(\d{1,2})/);
  return m ? parseInt(m[1], 10) : null;
}

function getStuMetaKey(stu: StudentRecord): string {
  return String(stu.id || stu.studentId || `${normalizeClassCode(stu.className)}__${stu.studentName}`).trim();
}

function parseIntCell(val: unknown): number {
  const n = Math.floor(Number(String(val ?? '').replace(/[^\d.-]/g, '')));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export const HomeroomReportsSection: React.FC<HomeroomReportsSectionProps> = ({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  selectedClass,
  onChangeClass,
  exams,
  semesterConfigs,
  monthlyEntries,
  dailyAttendance = [],
  timetableSubjectsByClass = {},
}) => {
  const { notify } = useUi();

  const isLeaderOrAdmin = Boolean(user && (user.isAdmin || isLeadershipOrAdmin(user)));

  const [reportMode, setReportMode] = useState<ReportMode>('AUTO');
  const [reportTab, setReportTab] = useState<ActiveReportTab>('overallGrades');
  const [reportPeriod, setReportPeriod] = useState<string>('M11');
  const [scaleMode, setScaleMode] = useState<'ABCDEF' | 'KHMER'>('ABCDEF');
  const [dropoutScope, setDropoutScope] = useState<'period' | 'allPeriods'>('allPeriods');
  const [includeProfileDropouts, setIncludeProfileDropouts] = useState<boolean>(true);
  const [transferFilterType, setTransferFilterType] = useState<'ALL' | 'ផ្ទេរចូល' | 'ផ្ទេរចេញ'>('ALL');
  const [manualActiveClass, setManualActiveClass] = useState<string>('');
  const [subjectDetailName, setSubjectDetailName] = useState<string>('');
  const [subjectViewMode, setSubjectViewMode] = useState<'matrix' | 'summary'>('matrix');

  const [reportsByClass, setReportsByClass] = useState<Record<string, HomeroomClassReportEntry>>({});
  const [saving, setSaving] = useState(false);

  const saveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const latestPendingRef = useRef<Map<string, Partial<HomeroomClassReportEntry>>>(new Map());
  const saveVersionRef = useRef<Map<string, number>>(new Map());

  const gradeWrapRef = useRef<HTMLDivElement | null>(null);
  const subjectWrapRef = useRef<HTMLDivElement | null>(null);
  const dropoutWrapRef = useRef<HTMLDivElement | null>(null);
  const transferWrapRef = useRef<HTMLDivElement | null>(null);
  const movementWrapRef = useRef<HTMLDivElement | null>(null);
  const promotionWrapRef = useRef<HTMLDivElement | null>(null);

  const loadReports = useCallback(async () => {
    try {
      const res = await apiGet<{ success: boolean; reports: Record<string, HomeroomClassReportEntry> }>(
        `/api/homeroom/reports?academicYear=${encodeURIComponent(academicYear.trim())}`
      );
      if (res.success && res.reports) {
        const normalized: Record<string, HomeroomClassReportEntry> = {};
        for (const [k, v] of Object.entries(res.reports)) {
          if (!v) continue;
          const nk = normalizeClassCode(v.className || k) || k;
          normalized[nk] = v;
        }
        setReportsByClass((prev) => {
          const next = { ...normalized };
          for (const pendingKey of latestPendingRef.current.keys()) {
            if (prev[pendingKey]) next[pendingKey] = prev[pendingKey];
          }
          return next;
        });
      }
    } catch {
      // Non-fatal initial load fallback
    }
  }, [academicYear]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    return () => {
      saveTimersRef.current.forEach((t) => clearTimeout(t));
      saveTimersRef.current.clear();
    };
  }, []);

  const effectiveAvailableClasses = useMemo(() => {
    if (!isLeaderOrAdmin) return sortClassNamesByGrade(classes);
    const extra = Object.entries(reportsByClass).map(([k, v]) => v?.className || k);
    return sortClassNamesByGrade([...classes, ...extra]);
  }, [isLeaderOrAdmin, classes, reportsByClass]);

  // Automatically default single-class teachers to their assigned class
  useEffect(() => {
    if (effectiveAvailableClasses.length === 1 && selectedClass === 'ALL') {
      onChangeClass(effectiveAvailableClasses[0]);
    }
  }, [effectiveAvailableClasses, selectedClass, onChangeClass]);

  useEffect(() => {
    if (!isLeaderOrAdmin && reportTab === 'leadershipSummary') {
      setReportTab('overallGrades');
    }
  }, [isLeaderOrAdmin, reportTab]);

  const effectiveManualClass = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL') {
      return (
        effectiveAvailableClasses.find((c) => normalizeClassCode(c) === normalizeClassCode(selectedClass)) ||
        selectedClass
      );
    }
    if (
      manualActiveClass &&
      effectiveAvailableClasses.some((c) => normalizeClassCode(c) === normalizeClassCode(manualActiveClass))
    ) {
      return manualActiveClass;
    }
    return effectiveAvailableClasses[0] || '';
  }, [selectedClass, manualActiveClass, effectiveAvailableClasses]);

  const targetClasses = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL') {
      return effectiveAvailableClasses.filter(
        (c) => normalizeClassCode(c) === normalizeClassCode(selectedClass)
      );
    }
    return effectiveAvailableClasses;
  }, [effectiveAvailableClasses, selectedClass]);

  const studentsByClass = useMemo(() => {
    const map = new Map<string, StudentRecord[]>();
    for (const c of effectiveAvailableClasses) map.set(normalizeClassCode(c), []);
    for (const stu of students) {
      const k = normalizeClassCode(stu.className);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(stu);
    }
    return map;
  }, [students, effectiveAvailableClasses]);

  const saveClassReport = useCallback(
    async (className: string, partial: Partial<HomeroomClassReportEntry>, immediate = false) => {
      const norm = normalizeClassCode(className);
      if (!norm) return;

      const nextVersion = (saveVersionRef.current.get(norm) || 0) + 1;
      saveVersionRef.current.set(norm, nextVersion);

      // Optimistic local state update
      setReportsByClass((prev) => {
        const cur = prev[norm] || { className, academicYear };
        return {
          ...prev,
          [norm]: {
            ...cur,
            ...partial,
            className,
            academicYear,
          },
        };
      });

      const mergedPending: Partial<HomeroomClassReportEntry> = {
        ...(latestPendingRef.current.get(norm) || {}),
        ...partial,
      };
      latestPendingRef.current.set(norm, mergedPending);

      const flush = async () => {
        const payload = latestPendingRef.current.get(norm);
        const reqVersion = saveVersionRef.current.get(norm) || 0;
        latestPendingRef.current.delete(norm);
        saveTimersRef.current.delete(norm);
        if (!payload) return;
        setSaving(true);
        try {
          const res = await apiPost<{
            success: boolean;
            report?: HomeroomClassReportEntry;
            message?: string;
          }>('/api/homeroom/reports/save', {
            academicYear,
            className,
            userName: user?.nameKh || '',
            report: payload,
          });
          if (res.success && res.report) {
            if (
              (saveVersionRef.current.get(norm) || 0) === reqVersion &&
              !latestPendingRef.current.has(norm)
            ) {
              setReportsByClass((prev) => ({
                ...prev,
                [norm]: res.report!,
              }));
            }
          } else if (res.message) {
            notify(res.message, 'error');
          }
        } catch (err: any) {
          notify(err?.message || 'មិនអាចរក្សាទុករបាយការណ៍បានទេ!', 'error');
        } finally {
          setSaving(false);
        }
      };

      const prevTimer = saveTimersRef.current.get(norm);
      if (prevTimer) clearTimeout(prevTimer);

      if (immediate) {
        await flush();
      } else {
        const timer = setTimeout(() => {
          void flush();
        }, 450);
        saveTimersRef.current.set(norm, timer);
      }
    },
    [academicYear, user?.nameKh, notify]
  );

  // -------------------------------------------------------------------------
  // SHARED EVALUATOR FOR REPORT 1 (OVERALL ABCDEF)
  // -------------------------------------------------------------------------
  const getEvaluatedRowsForClass = useCallback(
    (cls: string, periodKey: string) => {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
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
          const letter = ['A', 'B', 'C', 'D', 'E', 'F'].includes(g) ? (g as any) : '';
          const khmer =
            letter === 'A' || letter === 'B'
              ? 'ល្អ'
              : letter === 'C'
              ? 'ល្អបង្គួរ'
              : letter === 'D' || letter === 'E'
              ? 'មធ្យម'
              : letter === 'F'
              ? 'ខ្សោយ'
              : '';
          const passFail = isDrop
            ? ('ធ្លាក់' as const)
            : letter === 'F'
            ? ('ធ្លាក់' as const)
            : letter
            ? ('ជាប់' as const)
            : ('' as const);
          return {
            student: stu,
            letterGrade: isDrop ? '' : letter,
            khmerGrade: isDrop ? '' : khmer,
            passFail,
            studentStatus: isDrop ? ('បោះបង់' as const) : ('រៀនជាក់ស្ដែង' as const),
          };
        });
      }

      return stuList.map((stu) => {
        const isDrop = String(stu.profile?.studentStatus || '').includes('បោះបង់');
        return {
          student: stu,
          letterGrade: '',
          khmerGrade: '',
          passFail: '',
          studentStatus: isDrop ? ('បោះបង់' as const) : ('រៀនជាក់ស្ដែង' as const),
        };
      });
    },
    [studentsByClass, semesterConfigs, exams, monthlyEntries]
  );

  // =========================================================================
  // AUTO REPORT 1: OVERALL GRADE DISTRIBUTION
  // =========================================================================
  interface DistRow {
    key: string;
    clsName?: string;
    label: string;
    tier: 'class' | 'grade' | 'level' | 'grand';
    total: number;
    female: number;
    active: number;
    activeF: number;
    counts: Record<string, { t: number; f: number }>;
    pass: { t: number; f: number };
    fail: { t: number; f: number };
    dropout: { t: number; f: number };
  }

  const gradeBuckets = scaleMode === 'ABCDEF' ? [...LETTER_GRADES] : [...KHMER_GRADES];

  const gradeDistributionRows = useMemo(() => {
    const makeEmpty = (key: string, label: string, tier: DistRow['tier'], clsName?: string): DistRow => {
      const counts: Record<string, { t: number; f: number }> = {};
      for (const b of gradeBuckets) counts[b] = { t: 0, f: 0 };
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
        pass: { t: 0, f: 0 },
        fail: { t: 0, f: 0 },
        dropout: { t: 0, f: 0 },
      };
    };

    const addDist = (target: DistRow, src: DistRow) => {
      target.total += src.total;
      target.female += src.female;
      target.active += src.active;
      target.activeF += src.activeF;
      target.pass.t += src.pass.t;
      target.pass.f += src.pass.f;
      target.fail.t += src.fail.t;
      target.fail.f += src.fail.f;
      target.dropout.t += src.dropout.t;
      target.dropout.f += src.dropout.f;
      for (const b of gradeBuckets) {
        target.counts[b].t += src.counts[b].t;
        target.counts[b].f += src.counts[b].f;
      }
    };

    const classRows: Array<{ cls: string; gradeNum: number | null; row: DistRow }> = [];

    for (const cls of targetClasses) {
      const evaluated = getEvaluatedRowsForClass(cls, reportPeriod);
      const row = makeEmpty(`cls-${cls}`, `ថ្នាក់ទី ${cls}`, 'class', cls);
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
      classRows.push({ cls, gradeNum: getGradeNum(cls), row });
    }

    const out: DistRow[] = [];
    const byGrade = new Map<number, typeof classRows>();
    const otherClasses: typeof classRows = [];

    for (const item of classRows) {
      if (item.gradeNum !== null) {
        if (!byGrade.has(item.gradeNum)) byGrade.set(item.gradeNum, []);
        byGrade.get(item.gradeNum)!.push(item);
      } else {
        otherClasses.push(item);
      }
    }

    const sortedGrades = Array.from(byGrade.keys()).sort((a, b) => a - b);
    const lowerGrades = sortedGrades.filter((g) => g <= 9);
    const upperGrades = sortedGrades.filter((g) => g >= 10);

    const pushGradeGroup = (grades: number[], levelLabel?: string) => {
      const levelTotal = levelLabel ? makeEmpty(`lvl-${levelLabel}`, levelLabel, 'level') : null;
      for (const g of grades) {
        const list = byGrade.get(g) || [];
        const gTotal = makeEmpty(`grd-${g}`, `សរុបកម្រិតថ្នាក់ទី ${toKhmerNum(g)}`, 'grade');
        for (const c of list) {
          out.push(c.row);
          addDist(gTotal, c.row);
        }
        if (list.length > 0 && (list.length > 1 || sortedGrades.length > 1)) out.push(gTotal);
        if (levelTotal) addDist(levelTotal, gTotal);
      }
      if (levelTotal && grades.length > 0 && targetClasses.length > 1) {
        out.push(levelTotal);
      }
    };

    pushGradeGroup(lowerGrades, lowerGrades.length > 0 ? 'សរុបកម្រិតបឋមភូមិ (ថ្នាក់ ៧-៩)' : undefined);
    pushGradeGroup(upperGrades, upperGrades.length > 0 ? 'សរុបកម្រិតទុតិយភូមិ (ថ្នាក់ ១០-១២)' : undefined);
    for (const oc of otherClasses) out.push(oc.row);

    if (classRows.length > 1) {
      const grand = makeEmpty('grand', 'សរុបរួមទាំងអស់', 'grand');
      for (const c of classRows) addDist(grand, c.row);
      out.push(grand);
    }

    return out;
  }, [targetClasses, reportPeriod, scaleMode, gradeBuckets, getEvaluatedRowsForClass]);

  // =========================================================================
  // AUTO REPORT 2: SUBJECT ABCDEF GRADE DISTRIBUTION
  // =========================================================================
  const autoSubjectRows = useMemo(() => {
    const map = new Map<string, HomeroomManualSubjectRow>();
    for (const cls of targetClasses) {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      const cfg = findSemesterConfig(semesterConfigs, cls);
      const ttSubjects = timetableSubjectsByClass[norm] || FALLBACK_EXAM_SUBJECTS;
      const clsSubs = computeSubjectGradeDistribution(
        stuList,
        exams,
        cls,
        reportPeriod,
        cfg,
        ttSubjects
      );
      for (const s of clsSubs) {
        const existing = map.get(s.subject);
        if (!existing) {
          map.set(s.subject, {
            subject: s.subject,
            totalStudents: s.totalStudents,
            femaleStudents: s.femaleStudents,
            counts: {
              A: { ...s.counts.A },
              B: { ...s.counts.B },
              C: { ...s.counts.C },
              D: { ...s.counts.D },
              E: { ...s.counts.E },
              F: { ...s.counts.F },
            },
          });
        } else {
          existing.totalStudents += s.totalStudents;
          existing.femaleStudents += s.femaleStudents;
          for (const g of LETTER_GRADES) {
            existing.counts[g].t += s.counts[g].t;
            existing.counts[g].f += s.counts[g].f;
          }
        }
      }
    }
    return Array.from(map.values());
  }, [targetClasses, studentsByClass, semesterConfigs, timetableSubjectsByClass, exams, reportPeriod]);

  const autoSubjectsSummary = useMemo(
    () =>
      computeSchoolSubjectsSummary({
        classes: targetClasses,
        studentsByClass,
        exams,
        semesterConfigs,
        reportsByClass,
        timetableSubjectsByClass,
        periodKey: reportPeriod,
        sourceMode: 'AUTO',
      }),
    [
      targetClasses,
      studentsByClass,
      exams,
      semesterConfigs,
      reportsByClass,
      timetableSubjectsByClass,
      reportPeriod,
    ]
  );

  useEffect(() => {
    if (autoSubjectsSummary.subjectNames.length === 0) {
      setSubjectDetailName('');
      return;
    }
    if (!subjectDetailName || !autoSubjectsSummary.subjectNames.includes(subjectDetailName)) {
      setSubjectDetailName(autoSubjectsSummary.subjectNames[0]);
    }
  }, [autoSubjectsSummary.subjectNames, subjectDetailName]);

  const selectedSubjectTieredRows = useMemo(() => {
    if (!subjectDetailName || targetClasses.length <= 1) return [];
    return autoSubjectsSummary.getTieredRowsForSubject(subjectDetailName, {
      showGradeSubtotals: true,
    });
  }, [autoSubjectsSummary, subjectDetailName, targetClasses.length]);

  const autoSubjectsMatrixTieredRows = useMemo(
    () =>
      autoSubjectsSummary.getAllSubjectsMatrixTieredRows({
        showGradeSubtotals: true,
      }),
    [autoSubjectsSummary]
  );

  // =========================================================================
  // AUTO REPORT 3: DROPOUT STUDENTS (WITH INLINE SUPPLEMENTARY DETAILS)
  // =========================================================================
  interface AutoDropoutItem {
    stuKey: string;
    student: StudentRecord;
    className: string;
    sourceLabels: string[];
    village: string;
    reason: string;
    reasonDetail: string;
    semester: 'ឆមាសទី១' | 'ឆមាសទី២' | '';
    month: string;
    contactedGuardian: '' | 'បានទាក់ទងរួច' | 'មិនទាន់បានទាក់ទង' | 'ទាក់ទងមិនបាន';
  }

  const autoDropoutData = useMemo(() => {
    const map = new Map<string, { student: StudentRecord; className: string; sourceLabels: string[] }>();
    const register = (stu: StudentRecord, label: string) => {
      const key = getStuMetaKey(stu);
      const existing = map.get(key);
      if (existing) {
        if (!existing.sourceLabels.includes(label)) existing.sourceLabels.push(label);
      } else {
        map.set(key, { student: stu, className: stu.className, sourceLabels: [label] });
      }
    };

    for (const cls of targetClasses) {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];

      if (dropoutScope === 'period') {
        const evalRows = getEvaluatedRowsForClass(cls, reportPeriod);
        for (const r of evalRows) {
          if (r.studentStatus === 'បោះបង់') register(r.student, getPeriodLabel(reportPeriod));
        }
      } else {
        for (const sheet of exams) {
          if (normalizeClassCode(sheet.className) !== norm) continue;
          const computed = computeExamSheetRows(stuList, sheet);
          for (const r of computed.rows) {
            if (r.studentStatus === 'បោះបង់') register(r.student, getPeriodLabel(sheet.periodKey));
          }
        }
        const cfg = findSemesterConfig(semesterConfigs, cls);
        if (cfg) {
          for (const stu of stuList) {
            const k = stu.id || stu.studentId || stu.studentName;
            if (cfg.sem1Statuses?.[k] === 'បោះបង់') register(stu, 'ប្រចាំឆមាសទី១');
            if (cfg.sem2Statuses?.[k] === 'បោះបង់') register(stu, 'ប្រចាំឆមាសទី២');
            if (cfg.annualStatuses?.[k] === 'បោះបង់') register(stu, 'ប្រចាំឆ្នាំសិក្សា');
          }
        }
      }

      if (includeProfileDropouts) {
        for (const stu of stuList) {
          if (String(stu.profile?.studentStatus || '').includes('បោះបង់')) {
            register(stu, 'ព័ត៌មានសិស្ស');
          }
        }
      }
    }

    const roster: AutoDropoutItem[] = Array.from(map.entries())
      .map(([stuKey, item]) => {
        const normCls = normalizeClassCode(item.className);
        const savedMeta = reportsByClass[normCls]?.autoDropoutMeta?.[stuKey] || {};
        const defaultVillage = extractStudentVillage(item.student);
        const inferredSem: 'ឆមាសទី១' | 'ឆមាសទី២' =
          item.sourceLabels.some((l) => l.includes('ឆមាសទី២')) ? 'ឆមាសទី២' : 'ឆមាសទី១';
        return {
          stuKey,
          student: item.student,
          className: item.className,
          sourceLabels: item.sourceLabels,
          village: savedMeta.village !== undefined ? savedMeta.village : defaultVillage,
          reason: savedMeta.reason || '',
          reasonDetail: savedMeta.reasonDetail || '',
          semester: savedMeta.semester || inferredSem,
          month: savedMeta.month || '',
          contactedGuardian: (savedMeta.contactedGuardian || '') as AutoDropoutItem['contactedGuardian'],
        };
      })
      .sort(
        (a, b) =>
          a.className.localeCompare(b.className, 'km', { numeric: true }) ||
          a.student.studentName.localeCompare(b.student.studentName, 'km')
      );

    const summaryByClass = targetClasses.map((cls) => {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      const total = stuList.length;
      const totalF = stuList.filter((s) => isFemStr(s.gender)).length;
      const clsDrops = roster.filter((d) => normalizeClassCode(d.className) === norm);
      const drop = clsDrops.length;
      const dropF = clsDrops.filter((d) => isFemStr(d.student.gender)).length;
      const active = Math.max(0, total - drop);
      const activeF = Math.max(0, totalF - dropF);
      const rate = total > 0 ? (drop / total) * 100 : 0;
      return { cls, total, totalF, active, activeF, drop, dropF, rate };
    });

    const grand = summaryByClass.reduce(
      (acc, r) => ({
        total: acc.total + r.total,
        totalF: acc.totalF + r.totalF,
        active: acc.active + r.active,
        activeF: acc.activeF + r.activeF,
        drop: acc.drop + r.drop,
        dropF: acc.dropF + r.dropF,
      }),
      { total: 0, totalF: 0, active: 0, activeF: 0, drop: 0, dropF: 0 }
    );

    interface DropoutTierRow {
      key: string;
      clsName?: string;
      label: string;
      tier: ReportTier;
      total: number;
      totalF: number;
      active: number;
      activeF: number;
      drop: number;
      dropF: number;
    }

    const tieredSummary = buildTieredClassRows<DropoutTierRow>(
      summaryByClass.map((r) => ({
        key: `drop-${r.cls}`,
        clsName: r.cls,
        label: `ថ្នាក់ទី ${r.cls}`,
        tier: 'class',
        total: r.total,
        totalF: r.totalF,
        active: r.active,
        activeF: r.activeF,
        drop: r.drop,
        dropF: r.dropF,
      })),
      (key, label, tier, clsName) => ({
        key,
        clsName,
        label,
        tier,
        total: 0,
        totalF: 0,
        active: 0,
        activeF: 0,
        drop: 0,
        dropF: 0,
      }),
      (target, src) => {
        target.total += src.total;
        target.totalF += src.totalF;
        target.active += src.active;
        target.activeF += src.activeF;
        target.drop += src.drop;
        target.dropF += src.dropF;
      },
      { showGradeSubtotals: true }
    );

    return {
      roster,
      summaryByClass,
      tieredSummary,
      grand: {
        ...grand,
        rate: grand.total > 0 ? (grand.drop / grand.total) * 100 : 0,
      },
    };
  }, [
    targetClasses,
    studentsByClass,
    dropoutScope,
    reportPeriod,
    includeProfileDropouts,
    exams,
    semesterConfigs,
    reportsByClass,
    getEvaluatedRowsForClass,
  ]);

  const updateAutoDropoutMeta = (
    className: string,
    stuKey: string,
    patch: Partial<HomeroomReportDropoutEntry>
  ) => {
    const norm = normalizeClassCode(className);
    const curMeta = reportsByClass[norm]?.autoDropoutMeta || {};
    const nextMeta = {
      ...curMeta,
      [stuKey]: {
        ...(curMeta[stuKey] || {}),
        ...patch,
      },
    };
    void saveClassReport(className, { autoDropoutMeta: nextMeta });
  };

  // =========================================================================
  // AUTO REPORT 4: TRANSFERS IN / OUT (FROM STUDENT PROFILE)
  // =========================================================================
  interface AutoTransferItem {
    stuKey: string;
    student: StudentRecord;
    className: string;
    transferType: 'ផ្ទេរចូល' | 'ផ្ទេរចេញ';
    semester: 'ឆមាសទី១' | 'ឆមាសទី២';
    fromToPlace: string;
    reason: string;
    note: string;
  }

  const autoTransfers = useMemo(() => {
    const list: AutoTransferItem[] = [];
    for (const cls of targetClasses) {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      for (const stu of stuList) {
        const st = String(stu.profile?.studentStatus || '').trim();
        if (st !== 'ផ្ទេរចូល' && st !== 'ផ្ទេរចេញ') continue;
        const stuKey = getStuMetaKey(stu);
        const savedMeta = reportsByClass[norm]?.autoTransferMeta?.[stuKey] || {};
        list.push({
          stuKey,
          student: stu,
          className: stu.className || cls,
          transferType: st,
          semester: savedMeta.semester === 'ឆមាសទី២' ? 'ឆមាសទី២' : 'ឆមាសទី១',
          fromToPlace: savedMeta.fromToPlace || '',
          reason: savedMeta.reason || '',
          note: savedMeta.note !== undefined ? savedMeta.note : stu.profile?.note || '',
        });
      }
    }
    return list.sort(
      (a, b) =>
        a.className.localeCompare(b.className, 'km', { numeric: true }) ||
        a.student.studentName.localeCompare(b.student.studentName, 'km')
    );
  }, [targetClasses, studentsByClass, reportsByClass]);

  const filteredAutoTransfers = useMemo(() => {
    if (transferFilterType === 'ALL') return autoTransfers;
    return autoTransfers.filter((t) => t.transferType === transferFilterType);
  }, [autoTransfers, transferFilterType]);

  const autoTransferTieredSummary = useMemo(() => {
    if (targetClasses.length <= 1) return [];
    interface TransferSummaryTierRow {
      key: string;
      clsName?: string;
      label: string;
      tier: ReportTier;
      inSem1T: number;
      inSem1F: number;
      inSem2T: number;
      inSem2F: number;
      outSem1T: number;
      outSem1F: number;
      outSem2T: number;
      outSem2F: number;
    }
    const items: TransferSummaryTierRow[] = targetClasses.map((cls) => {
      const norm = normalizeClassCode(cls);
      const clsList = autoTransfers.filter((t) => normalizeClassCode(t.className) === norm);
      const r: TransferSummaryTierRow = {
        key: `tr-${cls}`,
        clsName: cls,
        label: `ថ្នាក់ទី ${cls}`,
        tier: 'class',
        inSem1T: 0,
        inSem1F: 0,
        inSem2T: 0,
        inSem2F: 0,
        outSem1T: 0,
        outSem1F: 0,
        outSem2T: 0,
        outSem2F: 0,
      };
      for (const item of clsList) {
        const fem = isFemStr(item.student.gender);
        if (item.transferType === 'ផ្ទេរចូល') {
          if (item.semester === 'ឆមាសទី២') {
            r.inSem2T++;
            if (fem) r.inSem2F++;
          } else {
            r.inSem1T++;
            if (fem) r.inSem1F++;
          }
        } else {
          if (item.semester === 'ឆមាសទី២') {
            r.outSem2T++;
            if (fem) r.outSem2F++;
          } else {
            r.outSem1T++;
            if (fem) r.outSem1F++;
          }
        }
      }
      return r;
    });
    return buildTieredClassRows<TransferSummaryTierRow>(
      items,
      (key, label, tier, clsName) => ({
        key,
        clsName,
        label,
        tier,
        inSem1T: 0,
        inSem1F: 0,
        inSem2T: 0,
        inSem2F: 0,
        outSem1T: 0,
        outSem1F: 0,
        outSem2T: 0,
        outSem2F: 0,
      }),
      (target, src) => {
        target.inSem1T += src.inSem1T;
        target.inSem1F += src.inSem1F;
        target.inSem2T += src.inSem2T;
        target.inSem2F += src.inSem2F;
        target.outSem1T += src.outSem1T;
        target.outSem1F += src.outSem1F;
        target.outSem2T += src.outSem2T;
        target.outSem2F += src.outSem2F;
      },
      { showGradeSubtotals: true }
    );
  }, [targetClasses, autoTransfers]);

  const updateAutoTransferMeta = (
    className: string,
    stuKey: string,
    patch: Partial<HomeroomReportTransferEntry>
  ) => {
    const norm = normalizeClassCode(className);
    const curMeta = reportsByClass[norm]?.autoTransferMeta || {};
    void saveClassReport(className, {
      autoTransferMeta: {
        ...curMeta,
        [stuKey]: {
          ...(curMeta[stuKey] || {}),
          ...patch,
        },
      },
    });
  };

  // =========================================================================
  // AUTO REPORT 5A: ANNUAL MOVEMENT TABLE
  // =========================================================================
  const autoMovementRows = useMemo(() => {
    return targetClasses.map((cls) => {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      const clsDrops = autoDropoutData.roster.filter((d) => normalizeClassCode(d.className) === norm);
      const clsTransfers = autoTransfers.filter((t) => normalizeClassCode(t.className) === norm);

      const drop1 = clsDrops.filter((d) => d.semester !== 'ឆមាសទី២');
      const drop2 = clsDrops.filter((d) => d.semester === 'ឆមាសទី២');
      const in1 = clsTransfers.filter((t) => t.transferType === 'ផ្ទេរចូល' && t.semester !== 'ឆមាសទី២');
      const out1 = clsTransfers.filter((t) => t.transferType === 'ផ្ទេរចេញ' && t.semester !== 'ឆមាសទី២');
      const in2 = clsTransfers.filter((t) => t.transferType === 'ផ្ទេរចូល' && t.semester === 'ឆមាសទី២');
      const out2 = clsTransfers.filter((t) => t.transferType === 'ផ្ទេរចេញ' && t.semester === 'ឆមាសទី២');

      const countTF = <T extends { student: StudentRecord }>(arr: T[]) => ({
        t: arr.length,
        f: arr.filter((x) => isFemStr(x.student.gender)).length,
      });

      const d1 = countTF(drop1);
      const d2 = countTF(drop2);
      const i1 = countTF(in1);
      const o1 = countTF(out1);
      const i2 = countTF(in2);
      const o2 = countTF(out2);

      // Default start-of-year count excludes students who transferred in mid-year so remaining reconciles with active roster
      const totalAll = stuList.length;
      const totalAllF = stuList.filter((s) => isFemStr(s.gender)).length;
      const defaultStartTotal = Math.max(0, totalAll - i1.t - i2.t);
      const defaultStartFemale = Math.max(0, totalAllF - i1.f - i2.f);

      const overrideStart = reportsByClass[norm]?.autoMovementStart;
      const row: HomeroomReportMovementRow = {
        className: cls,
        startTotal: overrideStart ? overrideStart.startTotal : defaultStartTotal,
        startFemale: overrideStart ? overrideStart.startFemale : defaultStartFemale,
        dropSem1Total: d1.t,
        dropSem1Female: d1.f,
        inSem1Total: i1.t,
        inSem1Female: i1.f,
        outSem1Total: o1.t,
        outSem1Female: o1.f,
        dropSem2Total: d2.t,
        dropSem2Female: d2.f,
        inSem2Total: i2.t,
        inSem2Female: i2.f,
        outSem2Total: o2.t,
        outSem2Female: o2.f,
      };
      return {
        row,
        derived: computeMovementRowDerived(row),
      };
    });
  }, [targetClasses, studentsByClass, autoDropoutData.roster, autoTransfers, reportsByClass]);

  const autoMovementGrand = useMemo(() => {
    const sum = autoMovementRows.reduce<HomeroomReportMovementRow>(
      (acc, item) => ({
        className: 'សរុបរួម',
        startTotal: acc.startTotal + item.row.startTotal,
        startFemale: acc.startFemale + item.row.startFemale,
        dropSem1Total: acc.dropSem1Total + item.row.dropSem1Total,
        dropSem1Female: acc.dropSem1Female + item.row.dropSem1Female,
        inSem1Total: acc.inSem1Total + item.row.inSem1Total,
        inSem1Female: acc.inSem1Female + item.row.inSem1Female,
        outSem1Total: acc.outSem1Total + item.row.outSem1Total,
        outSem1Female: acc.outSem1Female + item.row.outSem1Female,
        dropSem2Total: acc.dropSem2Total + item.row.dropSem2Total,
        dropSem2Female: acc.dropSem2Female + item.row.dropSem2Female,
        inSem2Total: acc.inSem2Total + item.row.inSem2Total,
        inSem2Female: acc.inSem2Female + item.row.inSem2Female,
        outSem2Total: acc.outSem2Total + item.row.outSem2Total,
        outSem2Female: acc.outSem2Female + item.row.outSem2Female,
      }),
      {
        className: 'សរុបរួម',
        startTotal: 0,
        startFemale: 0,
        dropSem1Total: 0,
        dropSem1Female: 0,
        inSem1Total: 0,
        inSem1Female: 0,
        outSem1Total: 0,
        outSem1Female: 0,
        dropSem2Total: 0,
        dropSem2Female: 0,
        inSem2Total: 0,
        inSem2Female: 0,
        outSem2Total: 0,
        outSem2Female: 0,
      }
    );
    return { row: sum, derived: computeMovementRowDerived(sum) };
  }, [autoMovementRows]);

  const autoMovementTieredRows = useMemo(() => {
    interface MovementTierRow {
      key: string;
      clsName?: string;
      label: string;
      tier: ReportTier;
      row: HomeroomReportMovementRow;
    }
    const items: MovementTierRow[] = autoMovementRows.map((m) => ({
      key: `mov-${m.row.className}`,
      clsName: m.row.className,
      label: `ថ្នាក់ទី ${m.row.className}`,
      tier: 'class',
      row: { ...m.row },
    }));
    const built = buildTieredClassRows<MovementTierRow>(
      items,
      (key, label, tier, clsName) => ({
        key,
        clsName,
        label,
        tier,
        row: {
          className: label,
          startTotal: 0,
          startFemale: 0,
          dropSem1Total: 0,
          dropSem1Female: 0,
          inSem1Total: 0,
          inSem1Female: 0,
          outSem1Total: 0,
          outSem1Female: 0,
          dropSem2Total: 0,
          dropSem2Female: 0,
          inSem2Total: 0,
          inSem2Female: 0,
          outSem2Total: 0,
          outSem2Female: 0,
        },
      }),
      (target, src) => {
        target.row.startTotal += src.row.startTotal;
        target.row.startFemale += src.row.startFemale;
        target.row.dropSem1Total += src.row.dropSem1Total;
        target.row.dropSem1Female += src.row.dropSem1Female;
        target.row.inSem1Total += src.row.inSem1Total;
        target.row.inSem1Female += src.row.inSem1Female;
        target.row.outSem1Total += src.row.outSem1Total;
        target.row.outSem1Female += src.row.outSem1Female;
        target.row.dropSem2Total += src.row.dropSem2Total;
        target.row.dropSem2Female += src.row.dropSem2Female;
        target.row.inSem2Total += src.row.inSem2Total;
        target.row.inSem2Female += src.row.inSem2Female;
        target.row.outSem2Total += src.row.outSem2Total;
        target.row.outSem2Female += src.row.outSem2Female;
      },
      { showGradeSubtotals: true }
    );
    return built.map((b) => ({
      ...b,
      derived: computeMovementRowDerived(b.row),
    }));
  }, [autoMovementRows]);

  // =========================================================================
  // AUTO REPORT 5B: PROMOTION / RE-EXAM / REPEAT ROSTER
  // =========================================================================
  interface AutoPromotionItem {
    stuKey: string;
    student: StudentRecord;
    className: string;
    annualAverage: string;
    annualAbsences: string;
    annualStatus: HomeroomPromotionStatus;
    reason: HomeroomPromotionReason;
    reasonDetail: string;
    note: string;
  }

  const autoPromotionRows = useMemo(() => {
    const out: AutoPromotionItem[] = [];
    for (const cls of targetClasses) {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      const cfg = findSemesterConfig(semesterConfigs, cls);
      const annual = computeAnnualOverallRows(stuList, exams, cls, cfg);
      const savedMetaMap = reportsByClass[norm]?.autoPromotionMeta || {};

      for (const r of annual.rows) {
        const profileSt = String(r.student.profile?.studentStatus || '').trim();
        if (r.studentStatus === 'បោះបង់' || profileSt.includes('បោះបង់') || profileSt === 'ផ្ទេរចេញ') {
          continue;
        }
        const stuKey = getStuMetaKey(r.student);
        const saved = savedMetaMap[stuKey];
        const absCount = computeStudentAnnualAbsences(r.student, cls, dailyAttendance, monthlyEntries);

        let defaultStatus: HomeroomPromotionStatus = 'ឡើងថ្នាក់';
        if (profileSt === 'ត្រួតថ្នាក់') defaultStatus = 'ត្រួតថ្នាក់';
        else if (r.passFail === 'ធ្លាក់') defaultStatus = 'ប្រឡងឡើងថ្នាក់';

        const annualStatus = saved?.annualStatus || defaultStatus;
        const defaultReason: HomeroomPromotionReason =
          annualStatus === 'ឡើងថ្នាក់' ? '' : r.passFail === 'ធ្លាក់' ? 'ធ្លាក់មធ្យមភាគ' : 'អវត្តមានច្រើន';

        out.push({
          stuKey,
          student: r.student,
          className: cls,
          annualAverage: r.average !== null ? r.average.toFixed(2) : '',
          annualAbsences: String(absCount),
          annualStatus,
          reason:
            annualStatus === 'ឡើងថ្នាក់'
              ? ''
              : saved?.reason !== undefined
              ? saved.reason
              : defaultReason,
          reasonDetail: annualStatus === 'ឡើងថ្នាក់' ? '' : saved?.reasonDetail || '',
          note: saved?.note || '',
        });
      }
    }
    return out;
  }, [targetClasses, studentsByClass, semesterConfigs, exams, reportsByClass, dailyAttendance, monthlyEntries]);

  const autoPromotionTieredSummary = useMemo(() => {
    if (targetClasses.length <= 1) return [];
    interface PromoTierRow {
      key: string;
      clsName?: string;
      label: string;
      tier: ReportTier;
      totalT: number;
      totalF: number;
      promotedT: number;
      promotedF: number;
      reExamT: number;
      reExamF: number;
      repeatT: number;
      repeatF: number;
    }
    const items: PromoTierRow[] = targetClasses.map((cls) => {
      const norm = normalizeClassCode(cls);
      const list = autoPromotionRows.filter((p) => normalizeClassCode(p.className) === norm);
      const r: PromoTierRow = {
        key: `prom-${cls}`,
        clsName: cls,
        label: `ថ្នាក់ទី ${cls}`,
        tier: 'class',
        totalT: 0,
        totalF: 0,
        promotedT: 0,
        promotedF: 0,
        reExamT: 0,
        reExamF: 0,
        repeatT: 0,
        repeatF: 0,
      };
      for (const item of list) {
        const fem = isFemStr(item.student.gender);
        r.totalT++;
        if (fem) r.totalF++;
        if (item.annualStatus === 'ប្រឡងឡើងថ្នាក់') {
          r.reExamT++;
          if (fem) r.reExamF++;
        } else if (item.annualStatus === 'ត្រួតថ្នាក់') {
          r.repeatT++;
          if (fem) r.repeatF++;
        } else {
          r.promotedT++;
          if (fem) r.promotedF++;
        }
      }
      return r;
    });
    return buildTieredClassRows<PromoTierRow>(
      items,
      (key, label, tier, clsName) => ({
        key,
        clsName,
        label,
        tier,
        totalT: 0,
        totalF: 0,
        promotedT: 0,
        promotedF: 0,
        reExamT: 0,
        reExamF: 0,
        repeatT: 0,
        repeatF: 0,
      }),
      (target, src) => {
        target.totalT += src.totalT;
        target.totalF += src.totalF;
        target.promotedT += src.promotedT;
        target.promotedF += src.promotedF;
        target.reExamT += src.reExamT;
        target.reExamF += src.reExamF;
        target.repeatT += src.repeatT;
        target.repeatF += src.repeatF;
      },
      { showGradeSubtotals: true }
    );
  }, [targetClasses, autoPromotionRows]);

  const updateAutoPromotionMeta = (
    className: string,
    stuKey: string,
    patch: Partial<HomeroomReportPromotionEntry>
  ) => {
    const norm = normalizeClassCode(className);
    const curMeta = reportsByClass[norm]?.autoPromotionMeta || {};
    void saveClassReport(className, {
      autoPromotionMeta: {
        ...curMeta,
        [stuKey]: {
          ...(curMeta[stuKey] || {}),
          ...patch,
        },
      },
    });
  };

  // =========================================================================
  // PREFILL HELPER FOR MODE 2 ("ទាញទិន្នន័យបឋមពី ព័ត៌មានសិស្ស/ប្រឡង")
  // =========================================================================
  const handlePrefillManualFromAuto = useCallback(
    async (cls: string, scope: ReportSubTab) => {
      const norm = normalizeClassCode(cls);
      const stuList = studentsByClass.get(norm) || [];
      const rep = reportsByClass[norm];

      if (scope === 'overallGrades') {
        const evalRows = getEvaluatedRowsForClass(cls, reportPeriod);
        const counts = makeEmptyGradeCounts();
        let total = 0;
        let female = 0;
        let active = 0;
        let activeF = 0;
        let passT = 0;
        let passF = 0;
        let failT = 0;
        let failF = 0;
        let dropT = 0;
        let dropF = 0;

        for (const r of evalRows) {
          const fem = isFemStr(r.student.gender);
          total++;
          if (fem) female++;
          if (r.studentStatus === 'បោះបង់') {
            dropT++;
            if (fem) dropF++;
            continue;
          }
          active++;
          if (fem) activeF++;
          if (r.passFail === 'ជាប់') {
            passT++;
            if (fem) passF++;
          } else if (r.passFail === 'ធ្លាក់') {
            failT++;
            if (fem) failF++;
          }
          if (r.letterGrade && counts[r.letterGrade as keyof HomeroomManualGradeCounts]) {
            const bucket = counts[r.letterGrade as keyof HomeroomManualGradeCounts];
            bucket.t++;
            if (fem) bucket.f++;
          }
        }
        const entry: HomeroomManualPeriodGradeEntry = {
          totalStudents: total,
          femaleStudents: female,
          activeStudents: active,
          activeFemale: activeF,
          passTotal: passT,
          passFemale: passF,
          failTotal: failT,
          failFemale: failF,
          dropoutTotal: dropT,
          dropoutFemale: dropF,
          counts,
        };
        await saveClassReport(
          cls,
          {
            manualOverallGrades: {
              ...(rep?.manualOverallGrades || {}),
              [reportPeriod]: entry,
            },
          },
          true
        );
        notify(`បានទាញទិន្នន័យនិទ្ទេសរួមថ្នាក់ ${cls} ចូលទម្រង់បញ្ចូលរួចរាល់!`, 'success');
        return;
      }

      if (scope === 'subjectGrades') {
        const cfg = findSemesterConfig(semesterConfigs, cls);
        const allTtSubs: string[] = [];
        for (const s of timetableSubjectsByClass[norm] || []) {
          if (s && !allTtSubs.includes(s)) allTtSubs.push(s);
        }
        for (const list of Object.values(timetableSubjectsByClass || {})) {
          for (const s of list || []) {
            if (s && !allTtSubs.includes(s)) allTtSubs.push(s);
          }
        }
        for (const s of FALLBACK_EXAM_SUBJECTS) {
          if (s && !allTtSubs.includes(s)) allTtSubs.push(s);
        }
        const rows = computeSubjectGradeDistribution(stuList, exams, cls, reportPeriod, cfg, allTtSubs);
        await saveClassReport(
          cls,
          {
            manualSubjectGrades: {
              ...(rep?.manualSubjectGrades || {}),
              [reportPeriod]: rows,
            },
          },
          true
        );
        notify(`បានទាញទិន្នន័យនិទ្ទេសមុខវិជ្ជាថ្នាក់ ${cls} ចូលទម្រង់បញ្ចូលរួចរាល់!`, 'success');
        return;
      }

      if (scope === 'dropouts') {
        const clsDrops: HomeroomReportDropoutEntry[] = autoDropoutData.roster
          .filter((d) => normalizeClassCode(d.className) === norm)
          .map((d, idx) => ({
            id: `MDROP-PRE-${Date.now()}-${idx}`,
            studentId: d.student.id || d.student.studentId,
            studentName: d.student.studentName,
            gender: d.student.gender || 'ប្រុស',
            dob: d.student.dob || '',
            className: d.className || cls,
            reason: d.reason || 'ជួយការងារឪពុកម្ដាយ',
            reasonDetail: d.reasonDetail || '',
            village: d.village || extractStudentVillage(d.student),
            semester: d.semester || 'ឆមាសទី១',
            month: d.month || '',
            contactedGuardian: d.contactedGuardian || '',
          }));
        await saveClassReport(cls, { manualDropouts: clsDrops }, true);
        notify(`បានទាញបញ្ជីសិស្សបោះបង់ ${clsDrops.length} នាក់ចូលទម្រង់បញ្ចូលរួចរាល់!`, 'success');
        return;
      }

      if (scope === 'transfers') {
        const clsTrs: HomeroomReportTransferEntry[] = autoTransfers
          .filter((t) => normalizeClassCode(t.className) === norm)
          .map((t, idx) => ({
            id: `MTR-PRE-${Date.now()}-${idx}`,
            studentId: t.student.id || t.student.studentId,
            studentName: t.student.studentName,
            gender: t.student.gender || 'ប្រុស',
            dob: t.student.dob || '',
            className: t.className || cls,
            transferType: t.transferType,
            semester: t.semester || 'ឆមាសទី១',
            fromToPlace: t.fromToPlace || '',
            reason: t.reason || '',
            note: t.note || '',
          }));
        await saveClassReport(cls, { manualTransfers: clsTrs }, true);
        notify(`បានទាញបញ្ជីសិស្សផ្ទេរ ${clsTrs.length} នាក់ចូលទម្រង់បញ្ចូលរួចរាល់!`, 'success');
        return;
      }

      if (scope === 'promotionsAndMovement') {
        const mov = autoMovementRows.find((m) => normalizeClassCode(m.row.className) === norm)?.row;
        const proms: HomeroomReportPromotionEntry[] = autoPromotionRows
          .filter((p) => normalizeClassCode(p.className) === norm)
          .map((p, idx) => ({
            id: `MPROM-PRE-${Date.now()}-${idx}`,
            studentId: p.student.id || p.student.studentId,
            studentName: p.student.studentName,
            gender: p.student.gender || 'ប្រុស',
            dob: p.student.dob || '',
            className: p.className || cls,
            annualAverage: p.annualAverage,
            annualAbsences: p.annualAbsences,
            annualStatus: p.annualStatus,
            reason: p.reason,
            reasonDetail: p.reasonDetail,
            note: p.note,
          }));
        await saveClassReport(
          cls,
          {
            ...(mov ? { manualMovement: mov } : {}),
            manualPromotions: proms,
          },
          true
        );
        notify(`បានទាញចលនាសិស្ស និងបញ្ជីឡើងថ្នាក់/ត្រួតថ្នាក់ ${proms.length} នាក់រួចរាល់!`, 'success');
      }
    },
    [
      studentsByClass,
      reportsByClass,
      getEvaluatedRowsForClass,
      reportPeriod,
      saveClassReport,
      notify,
      semesterConfigs,
      timetableSubjectsByClass,
      exams,
      autoDropoutData.roster,
      autoTransfers,
      autoMovementRows,
      autoPromotionRows,
    ]
  );

  // =========================================================================
  // MODE 1 EXCEL EXPORT & IMPORT HANDLERS (ALL 5 SUB-REPORTS)
  // =========================================================================
  const handleAutoExportOverallExcel = () => {
    const classDistRows = gradeDistributionRows.filter((r) => r.tier === 'class' && r.clsName);
    const rowsToExport = (classDistRows.length > 0 ? classDistRows : gradeDistributionRows).map((r) => ({
      ថ្នាក់ទី: r.clsName || r.label,
      ក្នុងបញ្ជី_សរុប: r.total,
      ក្នុងបញ្ជី_ស្រី: r.female,
      ជាក់ស្ដែង_សរុប: r.active,
      ជាក់ស្ដែង_ស្រី: r.activeF,
      A_សរុប: r.counts['A']?.t ?? 0,
      A_ស្រី: r.counts['A']?.f ?? 0,
      B_សរុប: r.counts['B']?.t ?? 0,
      B_ស្រី: r.counts['B']?.f ?? 0,
      C_សរុប: r.counts['C']?.t ?? 0,
      C_ស្រី: r.counts['C']?.f ?? 0,
      D_សរុប: r.counts['D']?.t ?? 0,
      D_ស្រី: r.counts['D']?.f ?? 0,
      E_សរុប: r.counts['E']?.t ?? 0,
      E_ស្រី: r.counts['E']?.f ?? 0,
      F_សរុប: r.counts['F']?.t ?? 0,
      F_ស្រី: r.counts['F']?.f ?? 0,
      ជាប់_សរុប: r.pass.t,
      ជាប់_ស្រី: r.pass.f,
      ធ្លាក់_សរុប: r.fail.t,
      ធ្លាក់_ស្រី: r.fail.f,
      បោះបង់_សរុប: r.dropout.t,
      បោះបង់_ស្រី: r.dropout.f,
    }));
    exportObjectsToExcel(
      rowsToExport,
      'GradeReport',
      `របាយការណ៍និទ្ទេស_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`
    );
  };

  const handleAutoImportOverallExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    let count = 0;
    for (const row of objs) {
      const clsRaw = (row['ថ្នាក់ទី'] || effectiveManualClass || '').replace(/^ថ្នាក់ទី\s*/, '').trim();
      if (!clsRaw || clsRaw.startsWith('សរុប')) continue;
      const norm = normalizeClassCode(clsRaw);
      const rep = reportsByClass[norm];
      const entry: HomeroomManualPeriodGradeEntry = {
        totalStudents: parseIntCell(row['ក្នុងបញ្ជី_សរុប'] || row['សិស្សក្នុងបញ្ជី']),
        femaleStudents: parseIntCell(row['ក្នុងបញ្ជី_ស្រី']),
        activeStudents: parseIntCell(row['ជាក់ស្ដែង_សរុប'] || row['ជាក់ស្ដែង']),
        activeFemale: parseIntCell(row['ជាក់ស្ដែង_ស្រី']),
        passTotal: parseIntCell(row['ជាប់_សរុប'] || row['ជាប់']),
        passFemale: parseIntCell(row['ជាប់_ស្រី']),
        failTotal: parseIntCell(row['ធ្លាក់_សរុប'] || row['ធ្លាក់']),
        failFemale: parseIntCell(row['ធ្លាក់_ស្រី']),
        dropoutTotal: parseIntCell(row['បោះបង់_សរុប'] || row['បោះបង់']),
        dropoutFemale: parseIntCell(row['បោះបង់_ស្រី']),
        counts: {
          A: { t: parseIntCell(row['A_សរុប'] || row['A']), f: parseIntCell(row['A_ស្រី']) },
          B: { t: parseIntCell(row['B_សរុប'] || row['B']), f: parseIntCell(row['B_ស្រី']) },
          C: { t: parseIntCell(row['C_សរុប'] || row['C']), f: parseIntCell(row['C_ស្រី']) },
          D: { t: parseIntCell(row['D_សរុប'] || row['D']), f: parseIntCell(row['D_ស្រី']) },
          E: { t: parseIntCell(row['E_សរុប'] || row['E']), f: parseIntCell(row['E_ស្រី']) },
          F: { t: parseIntCell(row['F_សរុប'] || row['F']), f: parseIntCell(row['F_ស្រី']) },
        },
      };
      await saveClassReport(
        clsRaw,
        {
          manualOverallGrades: {
            ...(rep?.manualOverallGrades || {}),
            [reportPeriod]: entry,
          },
        },
        true
      );
      count++;
    }
    setReportMode('MANUAL');
    notify(`បាននាំចូលរបាយការណ៍និទ្ទេស ${count} ថ្នាក់ទៅផ្នែក «២. ការបញ្ចូលរបាយការណ៍» ជោគជ័យ!`, 'success');
  };

  const handleAutoExportSubjectExcel = () => {
    if (
      subjectViewMode === 'matrix' &&
      autoSubjectsSummary.subjectNames.length > 0 &&
      autoSubjectsMatrixTieredRows.length > 0
    ) {
      const matAoA = buildAllSubjectsMatrixSheetAoA(
        autoSubjectsMatrixTieredRows,
        autoSubjectsSummary.subjectNames
      );
      exportAoAToExcel(
        matAoA.aoa,
        'SubjectMatrix',
        `និទ្ទេសមុខវិជ្ជា_តារាងរួម_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`,
        { merges: matAoA.merges }
      );
      return;
    }
    const rows = autoSubjectRows.map((r, idx) => ({
      'ល.រ': idx + 1,
      មុខវិជ្ជា: r.subject,
      សិស្សសរុប: r.totalStudents,
      ស្រីសរុប: r.femaleStudents,
      A_សរុប: r.counts.A.t,
      A_ស្រី: r.counts.A.f,
      B_សរុប: r.counts.B.t,
      B_ស្រី: r.counts.B.f,
      C_សរុប: r.counts.C.t,
      C_ស្រី: r.counts.C.f,
      D_សរុប: r.counts.D.t,
      D_ស្រី: r.counts.D.f,
      E_សរុប: r.counts.E.t,
      E_ស្រី: r.counts.E.f,
      F_សរុប: r.counts.F.t,
      F_ស្រី: r.counts.F.f,
    }));
    exportObjectsToExcel(
      rows,
      'SubjectGrades',
      `និទ្ទេសមុខវិជ្ជា_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`
    );
  };

  const handleAutoImportSubjectExcel = async (file: File) => {
    if (!effectiveManualClass) return;
    const objs = await readExcelFileToObjects(file);
    const parsed: HomeroomManualSubjectRow[] = objs
      .map((row) => ({
        subject: (row['មុខវិជ្ជា'] || row['subject'] || '').trim(),
        totalStudents: parseIntCell(row['សិស្សសរុប'] || row['សរុប']),
        femaleStudents: parseIntCell(row['ស្រីសរុប'] || row['ស្រី']),
        counts: {
          A: { t: parseIntCell(row['A_សរុប'] || row['A']), f: parseIntCell(row['A_ស្រី']) },
          B: { t: parseIntCell(row['B_សរុប'] || row['B']), f: parseIntCell(row['B_ស្រី']) },
          C: { t: parseIntCell(row['C_សរុប'] || row['C']), f: parseIntCell(row['C_ស្រី']) },
          D: { t: parseIntCell(row['D_សរុប'] || row['D']), f: parseIntCell(row['D_ស្រី']) },
          E: { t: parseIntCell(row['E_សរុប'] || row['E']), f: parseIntCell(row['E_ស្រី']) },
          F: { t: parseIntCell(row['F_សរុប'] || row['F']), f: parseIntCell(row['F_ស្រី']) },
        },
      }))
      .filter((r) => Boolean(r.subject));
    if (parsed.length === 0) {
      notify('រកមិនឃើញមុខវិជ្ជាក្នុងឯកសារ Excel ទេ!', 'warning');
      return;
    }
    const norm = normalizeClassCode(effectiveManualClass);
    await saveClassReport(
      effectiveManualClass,
      {
        manualSubjectGrades: {
          ...(reportsByClass[norm]?.manualSubjectGrades || {}),
          [reportPeriod]: parsed,
        },
      },
      true
    );
    setReportMode('MANUAL');
    notify(`បាននាំចូលនិទ្ទេសមុខវិជ្ជា ${parsed.length} មុខវិជ្ជាទៅផ្នែក «២. ការបញ្ចូលរបាយការណ៍» ជោគជ័យ!`, 'success');
  };

  const handleAutoExportDropoutExcel = () => {
    const rows = autoDropoutData.roster.map((d, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: d.student.studentId || '',
      ឈ្មោះសិស្ស: d.student.studentName,
      ភេទ: d.student.gender,
      ថ្ងៃខែឆ្នាំកំណើត: d.student.dob || '',
      ថ្នាក់ទី: d.className,
      មកពីភូមិ: d.village,
      មូលហេតុបោះបង់: d.reason,
      បញ្ជាក់មូលហេតុបន្ថែម: d.reasonDetail,
      បោះបង់អំឡុង: d.semester,
      បោះបង់អំឡុងខែ: d.month,
      បានទាក់ទងអាណាព្យាបាល: d.contactedGuardian,
      ប្រភព: d.sourceLabels.join(', '),
    }));
    exportObjectsToExcel(rows, 'DropoutStudents', `របាយការណ៍សិស្សបោះបង់_${academicYear}.xlsx`);
  };

  const handleAutoImportDropoutExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    // Match against pulled auto dropouts to update their meta per class; if new/manual, add to manualDropouts
    let matchedCount = 0;
    const groupedMeta = new Map<string, Record<string, Partial<HomeroomReportDropoutEntry>>>();
    for (const r of objs) {
      const name = (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim();
      const cls = (r['ថ្នាក់ទី'] || effectiveManualClass || '').trim();
      if (!name) continue;
      const found = autoDropoutData.roster.find(
        (d) =>
          d.student.studentName.trim().toLowerCase() === name.toLowerCase() &&
          (!cls || normalizeClassCode(d.className) === normalizeClassCode(cls))
      );
      if (found) {
        const clsName = found.className;
        const norm = normalizeClassCode(clsName);
        if (!groupedMeta.has(clsName)) {
          groupedMeta.set(clsName, { ...(reportsByClass[norm]?.autoDropoutMeta || {}) });
        }
        groupedMeta.get(clsName)![found.stuKey] = {
          village: (r['មកពីភូមិ'] || r['ភូមិ'] || found.village).trim(),
          reason: (r['មូលហេតុបោះបង់'] || r['មូលហេតុ'] || found.reason).trim(),
          reasonDetail: (r['បញ្ជាក់មូលហេតុបន្ថែម'] || found.reasonDetail).trim(),
          semester: r['បោះបង់អំឡុង'] === 'ឆមាសទី២' ? 'ឆមាសទី២' : 'ឆមាសទី១',
          month: (r['បោះបង់អំឡុងខែ'] || found.month).trim(),
          contactedGuardian: (r['បានទាក់ទងអាណាព្យាបាល'] || found.contactedGuardian) as any,
        };
        matchedCount++;
      }
    }
    for (const [clsName, meta] of groupedMeta.entries()) {
      await saveClassReport(clsName, { autoDropoutMeta: meta }, true);
    }
    if (matchedCount > 0) {
      notify(`បាននាំចូលព័ត៌មានលម្អិតសិស្សបោះបង់ ${matchedCount} នាក់ជោគជ័យ!`, 'success');
    } else if (effectiveManualClass) {
      // Fallback: import into manual list and switch to Mode 2
      const manualParsed: HomeroomReportDropoutEntry[] = objs
        .map((r, i) => ({
          id: `MDROP-IMP-${Date.now()}-${i}`,
          studentId: r['អត្តលេខ'] || '',
          studentName: (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim(),
          gender: (r['ភេទ'] || 'ប្រុស').trim(),
          dob: (r['ថ្ងៃខែឆ្នាំកំណើត'] || '').trim(),
          className: (r['ថ្នាក់ទី'] || effectiveManualClass).trim(),
          village: (r['មកពីភូមិ'] || r['ភូមិ'] || '').trim(),
          reason: (r['មូលហេតុបោះបង់'] || r['មូលហេតុ'] || 'ផ្សេងៗ').trim(),
          reasonDetail: (r['បញ្ជាក់មូលហេតុបន្ថែម'] || '').trim(),
          semester: r['បោះបង់អំឡុង'] === 'ឆមាសទី២' ? ('ឆមាសទី២' as const) : ('ឆមាសទី១' as const),
          month: (r['បោះបង់អំឡុងខែ'] || '').trim(),
          contactedGuardian: (r['បានទាក់ទងអាណាព្យាបាល'] || '') as any,
        }))
        .filter((x) => Boolean(x.studentName));
      await saveClassReport(effectiveManualClass, { manualDropouts: manualParsed }, true);
      setReportMode('MANUAL');
      notify(`បាននាំចូលបញ្ជីសិស្សបោះបង់ ${manualParsed.length} នាក់ទៅផ្នែក «២. ការបញ្ចូលរបាយការណ៍» ជោគជ័យ!`, 'success');
    }
  };

  const handleAutoExportTransferExcel = () => {
    const rows = filteredAutoTransfers.map((t, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: t.student.studentId || '',
      ឈ្មោះសិស្ស: t.student.studentName,
      ភេទ: t.student.gender,
      ថ្ងៃខែឆ្នាំកំណើត: t.student.dob || '',
      ថ្នាក់ទី: t.className,
      ប្រភេទផ្ទេរ: t.transferType,
      អំឡុង: t.semester,
      'មកពី / ទៅ': t.fromToPlace,
      មូលហេតុផ្ទេរ: t.reason,
      ផ្សេងៗ: t.note,
    }));
    exportObjectsToExcel(rows, 'Transfers', `បញ្ជីសិស្សផ្ទេរ_${academicYear}.xlsx`);
  };

  const handleAutoImportTransferExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    let matchedCount = 0;
    const groupedMeta = new Map<string, Record<string, Partial<HomeroomReportTransferEntry>>>();
    for (const r of objs) {
      const name = (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim();
      if (!name) continue;
      const found = autoTransfers.find(
        (t) => t.student.studentName.trim().toLowerCase() === name.toLowerCase()
      );
      if (found) {
        const clsName = found.className;
        const norm = normalizeClassCode(clsName);
        if (!groupedMeta.has(clsName)) {
          groupedMeta.set(clsName, { ...(reportsByClass[norm]?.autoTransferMeta || {}) });
        }
        groupedMeta.get(clsName)![found.stuKey] = {
          semester: r['អំឡុង'] === 'ឆមាសទី២' ? 'ឆមាសទី២' : 'ឆមាសទី១',
          fromToPlace: (r['មកពី / ទៅ'] || r['មកពី/ទៅ'] || found.fromToPlace).trim(),
          reason: (r['មូលហេតុផ្ទេរ'] || r['មូលហេតុ'] || found.reason).trim(),
          note: (r['ផ្សេងៗ'] || found.note).trim(),
        };
        matchedCount++;
      }
    }
    for (const [clsName, meta] of groupedMeta.entries()) {
      await saveClassReport(clsName, { autoTransferMeta: meta }, true);
    }
    if (matchedCount > 0) {
      notify(`បាននាំចូលព័ត៌មានសិស្សផ្ទេរ ${matchedCount} នាក់ជោគជ័យ!`, 'success');
    } else if (effectiveManualClass && objs.length > 0) {
      const manualParsed: HomeroomReportTransferEntry[] = objs
        .map((r, i) => ({
          id: `MTR-IMP-${Date.now()}-${i}`,
          studentId: r['អត្តលេខ'] || '',
          studentName: (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim(),
          gender: (r['ភេទ'] || 'ប្រុស').trim(),
          dob: (r['ថ្ងៃខែឆ្នាំកំណើត'] || '').trim(),
          className: (r['ថ្នាក់ទី'] || effectiveManualClass).trim(),
          transferType: (r['ប្រភេទផ្ទេរ'] || '').includes('ចូល') ? ('ផ្ទេរចូល' as const) : ('ផ្ទេរចេញ' as const),
          semester: r['អំឡុង'] === 'ឆមាសទី២' ? ('ឆមាសទី២' as const) : ('ឆមាសទី១' as const),
          fromToPlace: (r['មកពី / ទៅ'] || r['មកពី/ទៅ'] || '').trim(),
          reason: (r['មូលហេតុផ្ទេរ'] || r['មូលហេតុ'] || '').trim(),
          note: (r['ផ្សេងៗ'] || '').trim(),
        }))
        .filter((x) => Boolean(x.studentName));
      await saveClassReport(effectiveManualClass, { manualTransfers: manualParsed }, true);
      setReportMode('MANUAL');
      notify(`បាននាំចូលបញ្ជីសិស្សផ្ទេរ ${manualParsed.length} នាក់ទៅផ្នែក «២. ការបញ្ចូលរបាយការណ៍» ជោគជ័យ!`, 'success');
    }
  };

  const handleAutoExportMovementExcel = () => {
    const rows = autoMovementRows.map(({ row, derived }) => ({
      ថ្នាក់ទី: row.className,
      ដើមឆ្នាំ_សរុប: row.startTotal,
      ដើមឆ្នាំ_ស្រី: row.startFemale,
      បោះបង់ឆ១_សរុប: row.dropSem1Total,
      បោះបង់ឆ១_ស្រី: row.dropSem1Female,
      ផ្ទេរចូលឆ១_សរុប: row.inSem1Total,
      ផ្ទេរចូលឆ១_ស្រី: row.inSem1Female,
      ផ្ទេរចេញឆ១_សរុប: row.outSem1Total,
      ផ្ទេរចេញឆ១_ស្រី: row.outSem1Female,
      នៅសល់ឆ១_សរុប: derived.remSem1Total,
      នៅសល់ឆ១_ស្រី: derived.remSem1Female,
      បោះបង់ឆ២_សរុប: row.dropSem2Total,
      បោះបង់ឆ២_ស្រី: row.dropSem2Female,
      ផ្ទេរចូលឆ២_សរុប: row.inSem2Total,
      ផ្ទេរចូលឆ២_ស្រី: row.inSem2Female,
      ផ្ទេរចេញឆ២_សរុប: row.outSem2Total,
      ផ្ទេរចេញឆ២_ស្រី: row.outSem2Female,
      ដំណាច់ឆ្នាំ_សរុប: derived.endTotal,
      ដំណាច់ឆ្នាំ_ស្រី: derived.endFemale,
    }));
    exportObjectsToExcel(rows, 'StudentMovement', `របាយការណ៍ចលនាសិស្សប្រចាំឆ្នាំ_${academicYear}.xlsx`);
  };

  const handleAutoImportMovementExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    let updated = 0;
    for (const row of objs) {
      const clsRaw = (row['ថ្នាក់ទី'] || effectiveManualClass || '').replace(/^ថ្នាក់ទី\s*/, '').trim();
      if (!clsRaw || clsRaw.startsWith('សរុប')) continue;
      await saveClassReport(
        clsRaw,
        {
          autoMovementStart: {
            startTotal: parseIntCell(row['ដើមឆ្នាំ_សរុប'] || row['ដើមឆ្នាំ']),
            startFemale: parseIntCell(row['ដើមឆ្នាំ_ស្រី']),
          },
        },
        true
      );
      updated++;
    }
    notify(`បាននាំចូលចំនួនដើមឆ្នាំសម្រាប់តារាងចលនាសិស្ស ${updated} ថ្នាក់ជោគជ័យ!`, 'success');
  };

  const handleAutoExportPromotionExcel = () => {
    const rows = autoPromotionRows.map((p, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: p.student.studentId || '',
      ឈ្មោះសិស្ស: p.student.studentName,
      ភេទ: p.student.gender,
      ថ្ងៃខែឆ្នាំកំណើត: p.student.dob || '',
      ថ្នាក់ទី: p.className,
      មធ្យមភាគប្រចាំឆ្នាំ: p.annualAverage,
      អវត្តមានប្រចាំឆ្នាំ: p.annualAbsences,
      ស្ថានភាពប្រចាំឆ្នាំ: p.annualStatus,
      មូលហេតុ: p.annualStatus === 'ឡើងថ្នាក់' ? '' : p.reason || '',
      បញ្ជាក់មូលហេតុបន្ថែម: p.annualStatus === 'ឡើងថ្នាក់' ? '' : p.reasonDetail || '',
      ផ្សេងៗ: p.note || '',
    }));
    exportObjectsToExcel(rows, 'Promotions', `បញ្ជីឡើងថ្នាក់_ត្រួតថ្នាក់_${academicYear}.xlsx`);
  };

  const handleAutoImportPromotionExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    let matchedCount = 0;
    const groupedMeta = new Map<string, Record<string, Partial<HomeroomReportPromotionEntry>>>();
    for (const r of objs) {
      const name = (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim();
      if (!name) continue;
      const found = autoPromotionRows.find(
        (p) => p.student.studentName.trim().toLowerCase() === name.toLowerCase()
      );
      if (found) {
        const clsName = found.className;
        const norm = normalizeClassCode(clsName);
        if (!groupedMeta.has(clsName)) {
          groupedMeta.set(clsName, { ...(reportsByClass[norm]?.autoPromotionMeta || {}) });
        }
        const stRaw = (r['ស្ថានភាពប្រចាំឆ្នាំ'] || found.annualStatus).trim();
        const annualStatus: HomeroomPromotionStatus =
          stRaw === 'ប្រឡងឡើងថ្នាក់' || stRaw === 'ត្រួតថ្នាក់' ? stRaw : 'ឡើងថ្នាក់';
        groupedMeta.get(clsName)![found.stuKey] = {
          annualStatus,
          reason: (annualStatus === 'ឡើងថ្នាក់' ? '' : r['មូលហេតុ'] || '') as HomeroomPromotionReason,
          reasonDetail: annualStatus === 'ឡើងថ្នាក់' ? '' : (r['បញ្ជាក់មូលហេតុបន្ថែម'] || '').trim(),
          note: (r['ផ្សេងៗ'] || '').trim(),
        };
        matchedCount++;
      }
    }
    for (const [clsName, meta] of groupedMeta.entries()) {
      await saveClassReport(clsName, { autoPromotionMeta: meta }, true);
    }
    if (matchedCount > 0) {
      notify(`បាននាំចូលព័ត៌មានឡើងថ្នាក់/ត្រួតថ្នាក់ ${matchedCount} នាក់ជោគជ័យ!`, 'success');
    } else if (effectiveManualClass && objs.length > 0) {
      const parsed: HomeroomReportPromotionEntry[] = objs
        .map((r, i) => {
          const stRaw = (r['ស្ថានភាពប្រចាំឆ្នាំ'] || 'ឡើងថ្នាក់').trim();
          const annualStatus: HomeroomPromotionStatus =
            stRaw === 'ប្រឡងឡើងថ្នាក់' || stRaw === 'ត្រួតថ្នាក់' ? stRaw : 'ឡើងថ្នាក់';
          return {
            id: `MPROM-IMP-${Date.now()}-${i}`,
            studentId: r['អត្តលេខ'] || '',
            studentName: (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim(),
            gender: (r['ភេទ'] || 'ប្រុស').trim(),
            dob: (r['ថ្ងៃខែឆ្នាំកំណើត'] || '').trim(),
            className: (r['ថ្នាក់ទី'] || effectiveManualClass).trim(),
            annualAverage: String(r['មធ្យមភាគប្រចាំឆ្នាំ'] || '').trim(),
            annualAbsences: String(r['អវត្តមានប្រចាំឆ្នាំ'] || '0').trim(),
            annualStatus,
            reason: (annualStatus === 'ឡើងថ្នាក់' ? '' : (r['មូលហេតុ'] || '')) as HomeroomPromotionReason,
            reasonDetail: annualStatus === 'ឡើងថ្នាក់' ? '' : String(r['បញ្ជាក់មូលហេតុបន្ថែម'] || '').trim(),
            note: String(r['ផ្សេងៗ'] || '').trim(),
          };
        })
        .filter((r) => Boolean(r.studentName));
      await saveClassReport(effectiveManualClass, { manualPromotions: parsed }, true);
      setReportMode('MANUAL');
      notify(`បាននាំចូលបញ្ជីឡើងថ្នាក់/ត្រួតថ្នាក់ ${parsed.length} នាក់ទៅផ្នែក «២. ការបញ្ចូលរបាយការណ៍» ជោគជ័យ!`, 'success');
    }
  };

  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);

  const tierClass = (tier: DistRow['tier']) => {
    if (tier === 'grand') return 'bg-indigo-100 font-bold text-indigo-950';
    if (tier === 'level') return 'bg-emerald-50 font-bold text-emerald-950';
    if (tier === 'grade') return 'bg-slate-100 font-bold text-slate-900';
    return 'bg-white';
  };

  const subTabs: Array<{ id: ActiveReportTab; label: string; icon: React.ReactNode }> = [
    { id: 'overallGrades', label: '១. និទ្ទេស ABCDEF រួម', icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'subjectGrades', label: '២. និទ្ទេសមុខវិជ្ជា ABCDEF', icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'dropouts', label: '៣. សិស្សបោះបង់ការសិក្សា', icon: <UserX className="w-3.5 h-3.5" /> },
    { id: 'transfers', label: '៤. សិស្សផ្ទេរចេញ / ចូល', icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
    { id: 'promotionsAndMovement', label: '៥. ឡើងថ្នាក់ / ត្រួតថ្នាក់ & ចលនាសិស្ស', icon: <Award className="w-3.5 h-3.5" /> },
    ...(isLeaderOrAdmin
      ? [
          {
            id: 'leadershipSummary' as const,
            label: '៦. សរុបរួមសាលា (Admin / នាយក / នាយករង)',
            icon: <ShieldCheck className="w-3.5 h-3.5" />,
          },
        ]
      : []),
  ];

  const isLeadershipTab = reportTab === 'leadershipSummary' && isLeaderOrAdmin;

  return (
    <div className="space-y-4">
      {/* TOP MODE SWITCHER: 1. AUTO PULL vs 2. MANUAL ENTRY */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setReportMode('AUTO');
                if (isLeadershipTab) setReportTab('overallGrades');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                !isLeadershipTab && reportMode === 'AUTO'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>១. ការទាញរបាយការណ៍ពី ព័ត៌មានសិស្ស និងការប្រឡង</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setReportMode('MANUAL');
                if (isLeadershipTab) setReportTab('overallGrades');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                !isLeadershipTab && reportMode === 'MANUAL'
                  ? 'bg-indigo-700 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <ClipboardEdit className="w-3.5 h-3.5" />
              <span>២. ការបញ្ចូលរបាយការណ៍</span>
            </button>
            {isLeaderOrAdmin && (
              <button
                type="button"
                onClick={() => setReportTab('leadershipSummary')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                  isLeadershipTab
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-indigo-900 hover:bg-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>សរុបរួមសាលា (Admin / នាយក / នាយករង)</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {!isLeadershipTab && (
              reportMode === 'AUTO' ? (
                <select
                  value={selectedClass}
                  onChange={(e) => onChangeClass(e.target.value)}
                  disabled={effectiveAvailableClasses.length <= 1}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-900 disabled:bg-slate-50"
                >
                  {effectiveAvailableClasses.length > 1 && (
                    <option value="ALL">
                      គ្រប់ថ្នាក់ ({toKhmerNum(effectiveAvailableClasses.length)} ថ្នាក់)
                    </option>
                  )}
                  {effectiveAvailableClasses.map((c) => (
                    <option key={c} value={c}>
                      ថ្នាក់ទី {c}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={effectiveManualClass}
                  onChange={(e) => {
                    const val = e.target.value;
                    setManualActiveClass(val);
                    if (selectedClass !== 'ALL') onChangeClass(val);
                  }}
                  disabled={effectiveAvailableClasses.length <= 1}
                  className="px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-bold text-indigo-950 disabled:bg-slate-50"
                >
                  {effectiveAvailableClasses.map((c) => (
                    <option key={c} value={c}>
                      ថ្នាក់ទី {c}
                    </option>
                  ))}
                </select>
              )
            )}

            <select
              value={reportPeriod}
              onChange={(e) => setReportPeriod(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-emerald-950"
            >
              {ALL_REPORT_PERIODS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* SUB-REPORT TABS */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-slate-100">
          {subTabs.map((t) => {
            const active = reportTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setReportTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? t.id === 'leadershipSummary'
                      ? 'bg-slate-900 text-white border border-slate-900'
                      : reportMode === 'AUTO'
                      ? 'bg-emerald-100 text-emerald-950 border border-emerald-300'
                      : 'bg-indigo-100 text-indigo-950 border border-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* LEADERSHIP / ADMIN SCHOOL-WIDE CONSOLIDATED REPORT VIEW             */}
      {/* =================================================================== */}
      {isLeadershipTab && (
        <HomeroomLeadershipSummaryPanel
          orgInfo={orgInfo}
          academicYear={academicYear}
          reportPeriod={reportPeriod}
          schoolClasses={effectiveAvailableClasses}
          studentsByClass={studentsByClass}
          reportsByClass={reportsByClass}
          exams={exams}
          semesterConfigs={semesterConfigs}
          monthlyEntries={monthlyEntries}
          dailyAttendance={dailyAttendance}
          timetableSubjectsByClass={timetableSubjectsByClass}
        />
      )}

      {/* =================================================================== */}
      {/* MODE 2: MANUAL REPORT ENTRY PANEL                                   */}
      {/* =================================================================== */}
      {!isLeadershipTab && reportMode === 'MANUAL' && reportTab !== 'leadershipSummary' && (
        <HomeroomManualReportsPanel
          orgInfo={orgInfo}
          academicYear={academicYear}
          activeTab={reportTab}
          reportPeriod={reportPeriod}
          activeClass={effectiveManualClass}
          targetClasses={targetClasses}
          studentsByClass={studentsByClass}
          reportsByClass={reportsByClass}
          saving={saving}
          timetableSubjectsByClass={timetableSubjectsByClass}
          onSaveReport={(cls, partial, immediate) => saveClassReport(cls, partial, immediate)}
          onPrefillFromAuto={handlePrefillManualFromAuto}
        />
      )}

      {/* =================================================================== */}
      {/* MODE 1: AUTO-PULLED REPORTS FROM STUDENTS & EXAMS                   */}
      {/* =================================================================== */}
      {!isLeadershipTab && reportMode === 'AUTO' && (
        <>
          {/* 1. OVERALL GRADE DISTRIBUTION */}
          {reportTab === 'overallGrades' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3 print:hidden">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-emerald-950">ប្រព័ន្ធនិទ្ទេស៖</span>
                  <div className="inline-flex bg-white p-0.5 rounded-lg border border-emerald-300">
                    <button
                      type="button"
                      onClick={() => setScaleMode('ABCDEF')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        scaleMode === 'ABCDEF' ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      A, B, C, D, E, F
                    </button>
                    <button
                      type="button"
                      onClick={() => setScaleMode('KHMER')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        scaleMode === 'KHMER' ? 'bg-emerald-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      ល្អ / ល្អបង្គួរ / មធ្យម / ខ្សោយ
                    </button>
                  </div>
                </div>

                <ExportActionBar
                  onExportExcel={handleAutoExportOverallExcel}
                  onImportExcelFile={handleAutoImportOverallExcel}
                  showPrint
                  showPng
                  printRef={gradeWrapRef}
                  fileName={`របាយការណ៍និទ្ទេសរួម_${getPeriodShortLabel(reportPeriod)}_${academicYear}`}
                  orientation="landscape"
                  shareTitle={`តារាងចំនួនសិស្សតាមនិទ្ទេស ${getPeriodLabel(reportPeriod)}`}
                  shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear}`}
                  compact
                />
              </div>

              <div ref={gradeWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="text-center space-y-0.5">
                  <div className="font-muol text-xs md:text-sm font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  <div className="text-left text-[11px] font-semibold pt-1">
                    <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                    <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                    <div className="font-bold">{orgInfo.orgName}</div>
                  </div>
                  <h4 className="font-muol text-sm font-bold pt-1">
                    តារាងស្ថិតិចំនួនសិស្សតាមនិទ្ទេស {getPeriodLabel(reportPeriod)}
                  </h4>
                  <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
                </div>

                <div className="overflow-x-auto">
                  <table className="official-table text-[11px] w-full">
                    <thead>
                      <tr>
                        <th className="min-w-[140px]">ថ្នាក់ / កម្រិត</th>
                        <th>សិស្សក្នុងបញ្ជី</th>
                        <th>ជាក់ស្ដែង</th>
                        {gradeBuckets.map((g) => (
                          <th key={g}>{scaleMode === 'ABCDEF' ? `និទ្ទេស ${g}` : g}</th>
                        ))}
                        <th className="bg-emerald-50 text-emerald-950">ជាប់</th>
                        <th className="bg-rose-50 text-rose-950">ធ្លាក់</th>
                        <th className="bg-amber-50 text-amber-950">បោះបង់</th>
                      </tr>
                    </thead>
                    <tbody>
                      {gradeDistributionRows.length === 0 ? (
                        <tr>
                          <td colSpan={gradeBuckets.length + 6} className="text-center py-6 text-slate-400">
                            មិនមានទិន្នន័យសម្រាប់បង្ហាញទេ
                          </td>
                        </tr>
                      ) : (
                        gradeDistributionRows.map((row) => (
                          <tr key={row.key} className={tierClass(row.tier)}>
                            <td className="font-bold whitespace-nowrap">{row.label}</td>
                            <td className="text-center tabular-nums whitespace-nowrap">
                              <strong>{toKhmerNum(row.total)}</strong>{' '}
                              <span className="text-rose-600 text-[10px]">(ស:{toKhmerNum(row.female)})</span>
                            </td>
                            <td className="text-center tabular-nums whitespace-nowrap">
                              <strong>{toKhmerNum(row.active)}</strong>{' '}
                              <span className="text-rose-600 text-[10px]">(ស:{toKhmerNum(row.activeF)})</span>
                            </td>
                            {gradeBuckets.map((g) => (
                              <td key={g} className="text-center tabular-nums whitespace-nowrap">
                                <strong>{toKhmerNum(row.counts[g].t)}</strong>{' '}
                                <span className="text-rose-600 text-[10px]">
                                  (ស:{toKhmerNum(row.counts[g].f)})
                                </span>
                              </td>
                            ))}
                            <td className="text-center tabular-nums whitespace-nowrap text-emerald-800">
                              <strong>{toKhmerNum(row.pass.t)}</strong>{' '}
                              <span className="text-[10px]">(ស:{toKhmerNum(row.pass.f)})</span>
                            </td>
                            <td className="text-center tabular-nums whitespace-nowrap text-rose-800">
                              <strong>{toKhmerNum(row.fail.t)}</strong>{' '}
                              <span className="text-[10px]">(ស:{toKhmerNum(row.fail.f)})</span>
                            </td>
                            <td className="text-center tabular-nums whitespace-nowrap text-amber-900">
                              <strong>{toKhmerNum(row.dropout.t)}</strong>{' '}
                              <span className="text-[10px]">(ស:{toKhmerNum(row.dropout.f)})</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed">
                  <div className="text-center min-w-[230px] space-y-0.5">
                    <div>{dt.lunarLine}</div>
                    <div>{dt.solarLine}</div>
                    <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់ / នាយកសាលា</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. SUBJECT ABCDEF GRADE DISTRIBUTION */}
          {reportTab === 'subjectGrades' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 print:hidden">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-indigo-950">
                    ចំនួនសិស្សតាមនិទ្ទេសមុខវិជ្ជា ABCDEF • {getPeriodLabel(reportPeriod)}
                    {selectedClass !== 'ALL' ? ` • ថ្នាក់ទី ${selectedClass}` : ''}
                  </span>
                  <div className="inline-flex bg-white p-0.5 rounded-lg border border-indigo-300">
                    <button
                      type="button"
                      onClick={() => setSubjectViewMode('matrix')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        subjectViewMode === 'matrix'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      តារាងមុខវិជ្ជាទាំងអស់ (ថ្នាក់ × ABCDEF)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubjectViewMode('summary')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        subjectViewMode === 'summary'
                          ? 'bg-indigo-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      តារាងសង្ខេបតាមមុខវិជ្ជា
                    </button>
                  </div>
                </div>
                <ExportActionBar
                  onExportExcel={handleAutoExportSubjectExcel}
                  onImportExcelFile={handleAutoImportSubjectExcel}
                  showPrint
                  showPng
                  printRef={subjectWrapRef}
                  fileName={`និទ្ទេសមុខវិជ្ជា_${selectedClass}_${getPeriodShortLabel(reportPeriod)}`}
                  orientation="landscape"
                  shareTitle={`របាយការណ៍និទ្ទេសមុខវិជ្ជា ABCDEF (${getPeriodLabel(reportPeriod)})`}
                  shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear}`}
                  compact
                />
              </div>

              <div ref={subjectWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="text-center space-y-0.5">
                  <div className="font-muol text-xs md:text-sm font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  <div className="text-left text-[11px] font-semibold pt-1">
                    <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                    <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                    <div className="font-bold">{orgInfo.orgName}</div>
                  </div>
                  <h4 className="font-muol text-sm font-bold pt-1">
                    តារាងចំនួនសិស្សតាមនិទ្ទេសមុខវិជ្ជា ABCDEF {getPeriodLabel(reportPeriod)}
                  </h4>
                  <div className="text-xs text-slate-600">
                    {selectedClass === 'ALL' ? 'សរុបគ្រប់ថ្នាក់ក្នុងបន្ទុក' : `ថ្នាក់ទី ${selectedClass}`} • ឆ្នាំសិក្សា{' '}
                    {toKhmerNum(academicYear)}
                  </div>
                </div>

                {subjectViewMode === 'matrix' ? (
                  <HomeroomSubjectMatrixTable
                    rows={autoSubjectsMatrixTieredRows}
                    subjectNames={autoSubjectsSummary.subjectNames}
                    emptyMessage="មិនទាន់មានទិន្នន័យពិន្ទុមុខវិជ្ជាសម្រាប់សម័យប្រឡងនេះទេ"
                  />
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="official-table text-[11px] w-full">
                        <thead>
                          <tr>
                            <th className="w-10">ល.រ</th>
                            <th className="min-w-[150px]">មុខវិជ្ជា</th>
                            <th>ប្រឡង (សរុប/ស្រី)</th>
                            {LETTER_GRADES.map((g) => (
                              <th key={g}>និទ្ទេស {g}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {autoSubjectRows.length === 0 ? (
                            <tr>
                              <td colSpan={9} className="text-center py-6 text-slate-400">
                                មិនទាន់មានទិន្នន័យពិន្ទុមុខវិជ្ជាសម្រាប់សម័យប្រឡងនេះទេ
                              </td>
                            </tr>
                          ) : (
                            autoSubjectRows.map((row, idx) => (
                              <tr key={row.subject}>
                                <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                                <td className="font-bold whitespace-nowrap">{row.subject}</td>
                                <td className="text-center tabular-nums whitespace-nowrap">
                                  <strong>{toKhmerNum(row.totalStudents)}</strong>{' '}
                                  <span className="text-rose-600 text-[10px]">
                                    (ស:{toKhmerNum(row.femaleStudents)})
                                  </span>
                                </td>
                                {LETTER_GRADES.map((g) => (
                                  <td key={g} className="text-center tabular-nums whitespace-nowrap">
                                    <strong>{toKhmerNum(row.counts[g].t)}</strong>{' '}
                                    <span className="text-rose-600 text-[10px]">
                                      (ស:{toKhmerNum(row.counts[g].f)})
                                    </span>
                                  </td>
                                ))}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    {targetClasses.length > 1 && autoSubjectsSummary.subjectNames.length > 0 && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="font-bold text-xs text-indigo-950">
                            ស្ថិតិតាមថ្នាក់ កម្រិតថ្នាក់នីមួយៗ • កម្រិត ៧-៩ • កម្រិត ១០-១២ និងសរុបរួម — មុខវិជ្ជា៖{' '}
                            {subjectDetailName}
                          </h5>
                          <select
                            value={subjectDetailName}
                            onChange={(e) => setSubjectDetailName(e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50/40 text-xs font-bold text-indigo-950 print:hidden"
                          >
                            {autoSubjectsSummary.subjectNames.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="official-table text-[11px] w-full">
                            <thead>
                              <tr>
                                <th className="min-w-[155px]">ថ្នាក់ / កម្រិត</th>
                                <th>ប្រឡង (សរុប/ស្រី)</th>
                                {LETTER_GRADES.map((g) => (
                                  <th key={g}>និទ្ទេស {g}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {selectedSubjectTieredRows.map((row) => {
                                const rowCls =
                                  row.tier === 'grand'
                                    ? 'bg-indigo-100 font-bold text-indigo-950'
                                    : row.tier === 'level79'
                                    ? 'bg-emerald-50 font-bold text-emerald-950'
                                    : row.tier === 'level1012'
                                    ? 'bg-sky-50 font-bold text-sky-950'
                                    : row.tier === 'grade'
                                    ? 'bg-slate-100 font-bold text-slate-900'
                                    : 'bg-white';
                                return (
                                  <tr key={row.key} className={rowCls}>
                                    <td className="font-bold whitespace-nowrap">{row.label}</td>
                                    <td className="text-center tabular-nums whitespace-nowrap">
                                      <strong>{toKhmerNum(row.totalStudents)}</strong>{' '}
                                      <span className="text-rose-600 text-[10px]">
                                        (ស:{toKhmerNum(row.femaleStudents)})
                                      </span>
                                    </td>
                                    {LETTER_GRADES.map((g) => (
                                      <td key={g} className="text-center tabular-nums whitespace-nowrap">
                                        <strong>{toKhmerNum(row.counts[g].t)}</strong>{' '}
                                        <span className="text-rose-600 text-[10px]">
                                          (ស:{toKhmerNum(row.counts[g].f)})
                                        </span>
                                      </td>
                                    ))}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px]">
                  <div className="text-center min-w-[230px] space-y-0.5">
                    <div>{dt.lunarLine}</div>
                    <div>{dt.solarLine}</div>
                    <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់ / នាយកសាលា</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 3. DROPOUT STUDENTS REPORT */}
          {reportTab === 'dropouts' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/40 p-3 print:hidden">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="inline-flex bg-white p-0.5 rounded-lg border border-rose-300">
                    <button
                      type="button"
                      onClick={() => setDropoutScope('period')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        dropoutScope === 'period' ? 'bg-rose-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      តាមសម័យប្រឡង ({getPeriodShortLabel(reportPeriod)})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDropoutScope('allPeriods')}
                      className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                        dropoutScope === 'allPeriods' ? 'bg-rose-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      សរុបគ្រប់សម័យក្នុងឆ្នាំសិក្សា
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeProfileDropouts}
                      onChange={(e) => setIncludeProfileDropouts(e.target.checked)}
                      className="rounded border-slate-300 text-rose-700"
                    />
                    <span>រួមបញ្ចូលពីព័ត៌មានសិស្ស</span>
                  </label>
                </div>

                <ExportActionBar
                  onExportExcel={handleAutoExportDropoutExcel}
                  onImportExcelFile={handleAutoImportDropoutExcel}
                  showPrint
                  showPng
                  printRef={dropoutWrapRef}
                  fileName={`របាយការណ៍សិស្សបោះបង់_${academicYear}`}
                  orientation="landscape"
                  shareTitle={`របាយការណ៍សិស្សបោះបង់ការសិក្សា ឆ្នាំសិក្សា ${academicYear}`}
                  shareText={`សិស្សបោះបង់សរុប ${autoDropoutData.grand.drop} នាក់ (ស្រី ${autoDropoutData.grand.dropF} នាក់)`}
                  compact
                />
              </div>

              <div ref={dropoutWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="text-center space-y-0.5 hidden print:block">
                  <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  <h4 className="font-muol text-sm font-bold pt-1">បញ្ជីឈ្មោះសិស្សបោះបង់ការសិក្សា</h4>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <div className="text-[11px] font-semibold text-slate-600">សិស្សក្នុងបញ្ជីសរុប</div>
                    <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                      {toKhmerNum(autoDropoutData.grand.total)}{' '}
                      <span className="text-xs font-semibold text-rose-600">
                        (ស្រី {toKhmerNum(autoDropoutData.grand.totalF)})
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                    <div className="text-[11px] font-semibold text-emerald-800">សិស្សរៀនជាក់ស្ដែង</div>
                    <div className="text-lg font-bold text-emerald-900 tabular-nums mt-0.5">
                      {toKhmerNum(autoDropoutData.grand.active)}{' '}
                      <span className="text-xs font-semibold text-emerald-700">
                        (ស្រី {toKhmerNum(autoDropoutData.grand.activeF)})
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                    <div className="text-[11px] font-semibold text-rose-800">សិស្សបោះបង់សរុប</div>
                    <div className="text-lg font-bold text-rose-800 tabular-nums mt-0.5">
                      {toKhmerNum(autoDropoutData.grand.drop)}{' '}
                      <span className="text-xs font-semibold text-rose-600">
                        (ស្រី {toKhmerNum(autoDropoutData.grand.dropF)})
                      </span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                    <div className="text-[11px] font-semibold text-amber-900">អត្រាបោះបង់ការសិក្សា</div>
                    <div className="text-lg font-bold text-amber-900 tabular-nums mt-0.5">
                      {toKhmerNum(autoDropoutData.grand.rate.toFixed(2))}%
                    </div>
                  </div>
                </div>

                {/* Summary by Class + Level 7-9 / 10-12 / Grand Total */}
                <div className="overflow-x-auto">
                  <table className="official-table text-[11px] w-full">
                    <thead>
                      <tr>
                        <th>ថ្នាក់ / កម្រិត</th>
                        <th>សិស្សក្នុងបញ្ជី</th>
                        <th>ស្រី</th>
                        <th>រៀនជាក់ស្ដែង</th>
                        <th>ស្រី</th>
                        <th className="bg-rose-50 text-rose-900">សិស្សបោះបង់</th>
                        <th className="bg-rose-50 text-rose-900">ស្រី</th>
                        <th>អត្រាបោះបង់</th>
                      </tr>
                    </thead>
                    <tbody>
                      {autoDropoutData.tieredSummary.map((row) => {
                        const rate = row.total > 0 ? (row.drop / row.total) * 100 : 0;
                        const rowCls =
                          row.tier === 'grand'
                            ? 'bg-indigo-100 font-bold text-indigo-950'
                            : row.tier === 'level79'
                            ? 'bg-emerald-50 font-bold text-emerald-950'
                            : row.tier === 'level1012'
                            ? 'bg-sky-50 font-bold text-sky-950'
                            : row.tier === 'grade'
                            ? 'bg-slate-100 font-bold text-slate-900'
                            : '';
                        return (
                          <tr key={row.key} className={rowCls}>
                            <td className="font-bold whitespace-nowrap">{row.label}</td>
                            <td className="text-center tabular-nums">{toKhmerNum(row.total)}</td>
                            <td className="text-center tabular-nums">{toKhmerNum(row.totalF)}</td>
                            <td className="text-center tabular-nums text-emerald-800 font-semibold">
                              {toKhmerNum(row.active)}
                            </td>
                            <td className="text-center tabular-nums">{toKhmerNum(row.activeF)}</td>
                            <td className="text-center tabular-nums font-bold text-rose-700 bg-rose-50/40">
                              {toKhmerNum(row.drop)}
                            </td>
                            <td className="text-center tabular-nums text-rose-700 bg-rose-50/40">
                              {toKhmerNum(row.dropF)}
                            </td>
                            <td className="text-center tabular-nums">{toKhmerNum(rate.toFixed(1))}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Detailed Roster with Reason, Village, Semester, Month, Contacted Guardian */}
                <div className="space-y-1.5">
                  <h4 className="font-bold text-xs text-slate-900">
                    បញ្ជីឈ្មោះសិស្សបោះបង់ការសិក្សា ({toKhmerNum(autoDropoutData.roster.length)} នាក់)
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="official-table text-[11px] w-full">
                      <thead>
                        <tr>
                          <th className="w-9">ល.រ</th>
                          <th className="min-w-[145px]">ឈ្មោះសិស្ស</th>
                          <th className="w-12">ភេទ</th>
                          <th className="w-24">ថ្ងៃខែឆ្នាំកំណើត</th>
                          <th className="w-14">ថ្នាក់ទី</th>
                          <th className="min-w-[110px]">មកពីភូមិ</th>
                          <th className="min-w-[185px]">មូលហេតុបោះបង់</th>
                          <th className="w-28">បោះបង់អំឡុង</th>
                          <th className="w-24">អំឡុងខែ</th>
                          <th className="min-w-[140px]">ទាក់ទងអាណាព្យាបាល</th>
                        </tr>
                      </thead>
                      <tbody>
                        {autoDropoutData.roster.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="text-center py-6 text-slate-400">
                              មិនមានសិស្សបោះបង់ការសិក្សាក្នុងជម្រើសនេះទេ
                            </td>
                          </tr>
                        ) : (
                          autoDropoutData.roster.map((item, idx) => {
                            const optDef = DROPOUT_REASON_OPTIONS.find((o) => o.value === item.reason);
                            return (
                              <tr key={`${item.stuKey}-${idx}`}>
                                <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                                <td className="font-bold text-slate-900 whitespace-nowrap">
                                  {item.student.studentName}
                                </td>
                                <td className="text-center">{item.student.gender}</td>
                                <td className="text-center tabular-nums whitespace-nowrap">
                                  {item.student.dob || '—'}
                                </td>
                                <td className="text-center font-bold">{item.className}</td>
                                <td>
                                  <input
                                    type="text"
                                    value={item.village}
                                    onChange={(e) =>
                                      updateAutoDropoutMeta(item.className, item.stuKey, {
                                        village: e.target.value,
                                      })
                                    }
                                    placeholder="ភូមិ..."
                                    className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                                  />
                                  <span className="hidden print:inline">{item.village || '—'}</span>
                                </td>
                                <td>
                                  <div className="space-y-1 print:hidden">
                                    <select
                                      value={item.reason}
                                      onChange={(e) =>
                                        updateAutoDropoutMeta(item.className, item.stuKey, {
                                          reason: e.target.value,
                                        })
                                      }
                                      className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px]"
                                    >
                                      <option value="">-- ជ្រើសមូលហេតុ --</option>
                                      {DROPOUT_REASON_OPTIONS.map((o) => (
                                        <option key={o.value} value={o.value}>
                                          {o.label}
                                        </option>
                                      ))}
                                    </select>
                                    {optDef?.needsDetail && (
                                      <input
                                        type="text"
                                        value={item.reasonDetail}
                                        onChange={(e) =>
                                          updateAutoDropoutMeta(item.className, item.stuKey, {
                                            reasonDetail: e.target.value,
                                          })
                                        }
                                        placeholder={optDef.detailPlaceholder || 'បញ្ជាក់...'}
                                        className="w-full px-1.5 py-1 border border-rose-200 rounded text-[11px]"
                                      />
                                    )}
                                  </div>
                                  <span className="hidden print:inline">
                                    {formatDropoutReasonDisplay(item.reason, item.reasonDetail)}
                                  </span>
                                </td>
                                <td>
                                  <select
                                    value={item.semester}
                                    onChange={(e) =>
                                      updateAutoDropoutMeta(item.className, item.stuKey, {
                                        semester: e.target.value as 'ឆមាសទី១' | 'ឆមាសទី២',
                                      })
                                    }
                                    className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                                  >
                                    <option value="ឆមាសទី១">ឆមាសទី១</option>
                                    <option value="ឆមាសទី២">ឆមាសទី២</option>
                                  </select>
                                  <span className="hidden print:inline">{item.semester}</span>
                                </td>
                                <td>
                                  <select
                                    value={item.month}
                                    onChange={(e) =>
                                      updateAutoDropoutMeta(item.className, item.stuKey, {
                                        month: e.target.value,
                                      })
                                    }
                                    className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                                  >
                                    <option value="">-- ខែ --</option>
                                    {DROPOUT_MONTH_OPTIONS.map((m) => (
                                      <option key={m} value={m}>
                                        {m}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="hidden print:inline">{item.month || '—'}</span>
                                </td>
                                <td>
                                  <select
                                    value={item.contactedGuardian}
                                    onChange={(e) =>
                                      updateAutoDropoutMeta(item.className, item.stuKey, {
                                        contactedGuardian: e.target.value as HomeroomReportDropoutEntry['contactedGuardian'],
                                      })
                                    }
                                    className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                                  >
                                    <option value="">(ជម្រើស) មិនទាន់កំណត់</option>
                                    <option value="បានទាក់ទងរួច">បានទាក់ទងរួច</option>
                                    <option value="មិនទាន់បានទាក់ទង">មិនទាន់បានទាក់ទង</option>
                                    <option value="ទាក់ទងមិនបាន">ទាក់ទងមិនបាន</option>
                                  </select>
                                  <span className="hidden print:inline">{item.contactedGuardian || '—'}</span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. TRANSFERS IN / OUT REPORT */}
          {reportTab === 'transfers' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3 print:hidden">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-sky-950">
                    បញ្ជីសិស្សផ្ទេរចេញ / ផ្ទេរចូលពីព័ត៌មានសិស្ស ({toKhmerNum(filteredAutoTransfers.length)} នាក់)
                  </span>
                  <div className="inline-flex bg-white p-0.5 rounded-lg border border-sky-300">
                    {(['ALL', 'ផ្ទេរចូល', 'ផ្ទេរចេញ'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTransferFilterType(t)}
                        className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap ${
                          transferFilterType === t ? 'bg-sky-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {t === 'ALL' ? 'ទាំងអស់' : t}
                      </button>
                    ))}
                  </div>
                </div>

                <ExportActionBar
                  onExportExcel={handleAutoExportTransferExcel}
                  onImportExcelFile={handleAutoImportTransferExcel}
                  showPrint
                  showPng
                  printRef={transferWrapRef}
                  fileName={`របាយការណ៍សិស្សផ្ទេរ_${academicYear}`}
                  orientation="landscape"
                  shareTitle={`បញ្ជីឈ្មោះសិស្សផ្ទេរចេញ / ផ្ទេរចូល ឆ្នាំសិក្សា ${academicYear}`}
                  shareText={`សរុប ${filteredAutoTransfers.length} នាក់`}
                  compact
                />
              </div>

              <div ref={transferWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="text-center space-y-0.5">
                  <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  <div className="text-left text-[11px] font-semibold pt-1">
                    <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                    <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                    <div className="font-bold">{orgInfo.orgName}</div>
                  </div>
                  <h4 className="font-muol text-sm font-bold pt-1">
                    បញ្ជីឈ្មោះសិស្សផ្ទេរចេញ / ផ្ទេរចូល
                  </h4>
                  <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
                </div>

                {autoTransferTieredSummary.length > 0 && (
                  <div className="space-y-1.5">
                    <h5 className="font-bold text-xs text-sky-950">
                      តារាងសរុបចំនួនសិស្សផ្ទេរចូល / ផ្ទេរចេញតាមថ្នាក់ និងកម្រិត (៧-៩ • ១០-១២ • សរុបរួម)
                    </h5>
                    <div className="overflow-x-auto">
                      <table className="official-table text-[11px] w-full">
                        <thead>
                          <tr>
                            <th rowSpan={2} className="min-w-[155px]">
                              ថ្នាក់ / កម្រិត
                            </th>
                            <th colSpan={2} className="bg-sky-50 text-sky-950">
                              ផ្ទេរចូល ឆ១
                            </th>
                            <th colSpan={2} className="bg-sky-50 text-sky-950">
                              ផ្ទេរចូល ឆ២
                            </th>
                            <th colSpan={2} className="bg-sky-100 text-sky-950">
                              សរុបផ្ទេរចូល
                            </th>
                            <th colSpan={2} className="bg-amber-50 text-amber-950">
                              ផ្ទេរចេញ ឆ១
                            </th>
                            <th colSpan={2} className="bg-amber-50 text-amber-950">
                              ផ្ទេរចេញ ឆ២
                            </th>
                            <th colSpan={2} className="bg-amber-100 text-amber-950">
                              សរុបផ្ទេរចេញ
                            </th>
                          </tr>
                          <tr>
                            {Array.from({ length: 6 }).map((_, idx) => (
                              <React.Fragment key={idx}>
                                <th>សរុប</th>
                                <th>ស្រី</th>
                              </React.Fragment>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {autoTransferTieredSummary.map((r) => {
                            const inTotT = r.inSem1T + r.inSem2T;
                            const inTotF = r.inSem1F + r.inSem2F;
                            const outTotT = r.outSem1T + r.outSem2T;
                            const outTotF = r.outSem1F + r.outSem2F;
                            const rowCls =
                              r.tier === 'grand'
                                ? 'bg-indigo-100 font-bold text-indigo-950'
                                : r.tier === 'level79'
                                ? 'bg-emerald-50 font-bold text-emerald-950'
                                : r.tier === 'level1012'
                                ? 'bg-sky-50 font-bold text-sky-950'
                                : r.tier === 'grade'
                                ? 'bg-slate-100 font-bold text-slate-900'
                                : '';
                            return (
                              <tr key={r.key} className={rowCls}>
                                <td className="font-bold whitespace-nowrap">{r.label}</td>
                                <td className="text-center tabular-nums">{toKhmerNum(r.inSem1T)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.inSem1F)}</td>
                                <td className="text-center tabular-nums">{toKhmerNum(r.inSem2T)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.inSem2F)}</td>
                                <td className="text-center tabular-nums font-bold text-sky-800">
                                  {toKhmerNum(inTotT)}
                                </td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(inTotF)}</td>
                                <td className="text-center tabular-nums">{toKhmerNum(r.outSem1T)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.outSem1F)}</td>
                                <td className="text-center tabular-nums">{toKhmerNum(r.outSem2T)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.outSem2F)}</td>
                                <td className="text-center tabular-nums font-bold text-amber-800">
                                  {toKhmerNum(outTotT)}
                                </td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(outTotF)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="official-table text-[11px] w-full">
                    <thead>
                      <tr>
                        <th className="w-9">ល.រ</th>
                        <th className="min-w-[145px]">ឈ្មោះសិស្ស</th>
                        <th className="w-12">ភេទ</th>
                        <th className="w-24">ថ្ងៃខែឆ្នាំកំណើត</th>
                        <th className="w-14">ថ្នាក់ទី</th>
                        <th className="w-24">ផ្ទេរចេញ / ចូល</th>
                        <th className="w-28">អំឡុង</th>
                        <th className="min-w-[140px]">មកពី / ទៅ</th>
                        <th className="min-w-[140px]">មូលហេតុផ្ទេរ</th>
                        <th className="min-w-[110px]">ផ្សេងៗ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAutoTransfers.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="text-center py-6 text-slate-400">
                            មិនមានសិស្សដែលមានស្ថានភាព «ផ្ទេរចូល» ឬ «ផ្ទេរចេញ» ក្នុងព័ត៌មានសិស្សទេ
                          </td>
                        </tr>
                      ) : (
                        filteredAutoTransfers.map((item, idx) => (
                          <tr key={`${item.stuKey}-${idx}`}>
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td className="font-bold whitespace-nowrap">{item.student.studentName}</td>
                            <td className="text-center">{item.student.gender}</td>
                            <td className="text-center tabular-nums">{item.student.dob || '—'}</td>
                            <td className="text-center font-bold">{item.className}</td>
                            <td className="text-center font-bold">
                              <span
                                className={
                                  item.transferType === 'ផ្ទេរចូល' ? 'text-sky-700' : 'text-amber-700'
                                }
                              >
                                {item.transferType}
                              </span>
                            </td>
                            <td>
                              <select
                                value={item.semester}
                                onChange={(e) =>
                                  updateAutoTransferMeta(item.className, item.stuKey, {
                                    semester: e.target.value as 'ឆមាសទី១' | 'ឆមាសទី២',
                                  })
                                }
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              >
                                <option value="ឆមាសទី១">ឆមាសទី១</option>
                                <option value="ឆមាសទី២">ឆមាសទី២</option>
                              </select>
                              <span className="hidden print:inline">{item.semester}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={item.fromToPlace}
                                onChange={(e) =>
                                  updateAutoTransferMeta(item.className, item.stuKey, {
                                    fromToPlace: e.target.value,
                                  })
                                }
                                placeholder="សាលា/ខេត្ត..."
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              />
                              <span className="hidden print:inline">{item.fromToPlace || '—'}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={item.reason}
                                onChange={(e) =>
                                  updateAutoTransferMeta(item.className, item.stuKey, {
                                    reason: e.target.value,
                                  })
                                }
                                placeholder="មូលហេតុ..."
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              />
                              <span className="hidden print:inline">{item.reason || '—'}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={item.note}
                                onChange={(e) =>
                                  updateAutoTransferMeta(item.className, item.stuKey, {
                                    note: e.target.value,
                                  })
                                }
                                placeholder="ផ្សេងៗ..."
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              />
                              <span className="hidden print:inline">{item.note || '—'}</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px]">
                  <div className="text-center min-w-[230px] space-y-0.5">
                    <div>{dt.lunarLine}</div>
                    <div>{dt.solarLine}</div>
                    <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់ / នាយកសាលា</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 5. PROMOTION / RE-EXAM / REPEAT & ANNUAL STUDENT MOVEMENT */}
          {reportTab === 'promotionsAndMovement' && (
            <div className="space-y-5">
              {/* PART A: ANNUAL STUDENT MOVEMENT TABLE */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3 print:hidden">
                  <div className="text-xs font-bold text-amber-950">
                    ក. តារាងសរុបចលនាសិស្សប្រចាំឆ្នាំ (ដើមឆ្នាំ — បោះបង់/ផ្ទេរ ឆ១ & ឆ២ — ដំណាច់ឆ្នាំ)
                  </div>
                  <ExportActionBar
                    onExportExcel={handleAutoExportMovementExcel}
                    onImportExcelFile={handleAutoImportMovementExcel}
                    showPrint
                    showPng
                    printRef={movementWrapRef}
                    fileName={`ចលនាសិស្សប្រចាំឆ្នាំ_${academicYear}`}
                    orientation="landscape"
                    shareTitle={`តារាងចលនាសិស្សប្រចាំឆ្នាំ ឆ្នាំសិក្សា ${academicYear}`}
                    shareText={`${orgInfo.orgName} • ដំណាច់ឆ្នាំសល់ ${autoMovementGrand.derived.endTotal} នាក់`}
                    compact
                  />
                </div>

                <div ref={movementWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="text-center space-y-0.5">
                    <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                    <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                    <h4 className="font-muol text-sm font-bold pt-1">
                      តារាងរបាយការណ៍ចលនាសិស្សប្រចាំឆ្នាំសិក្សា {toKhmerNum(academicYear)}
                    </h4>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="official-table text-[11px] w-full">
                      <thead>
                        <tr>
                          <th rowSpan={2}>ថ្នាក់</th>
                          <th colSpan={2}>ដើមឆ្នាំ</th>
                          <th colSpan={2} className="bg-rose-50">បោះបង់ ឆ១</th>
                          <th colSpan={2} className="bg-sky-50">ផ្ទេរចូល ឆ១</th>
                          <th colSpan={2} className="bg-amber-50">ផ្ទេរចេញ ឆ១</th>
                          <th colSpan={2} className="bg-emerald-50">សល់ ឆ១</th>
                          <th colSpan={2} className="bg-rose-50">បោះបង់ ឆ២</th>
                          <th colSpan={2} className="bg-sky-50">ផ្ទេរចូល ឆ២</th>
                          <th colSpan={2} className="bg-amber-50">ផ្ទេរចេញ ឆ២</th>
                          <th colSpan={2} className="bg-indigo-50">ដំណាច់ឆ្នាំ</th>
                        </tr>
                        <tr>
                          {Array.from({ length: 9 }).map((_, idx) => (
                            <React.Fragment key={idx}>
                              <th>សរុប</th>
                              <th>ស្រី</th>
                            </React.Fragment>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {autoMovementTieredRows.map((item) => {
                          const { row, derived } = item;
                          if (item.tier !== 'class' || !item.clsName) {
                            const rowCls =
                              item.tier === 'grand'
                                ? 'bg-indigo-100 font-bold text-indigo-950'
                                : item.tier === 'level79'
                                ? 'bg-emerald-50 font-bold text-emerald-950'
                                : item.tier === 'level1012'
                                ? 'bg-sky-50 font-bold text-sky-950'
                                : item.tier === 'grade'
                                ? 'bg-slate-100 font-bold text-slate-900'
                                : 'bg-slate-100 font-bold text-slate-900';
                            return (
                              <tr key={item.key} className={rowCls}>
                                <td className="text-left px-2 whitespace-nowrap">{item.label}</td>
                                <td className="text-center tabular-nums">{toKhmerNum(row.startTotal)}</td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.startFemale)}</td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.dropSem1Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.dropSem1Female)}</td>
                                <td className="text-center tabular-nums text-sky-700">{toKhmerNum(row.inSem1Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.inSem1Female)}</td>
                                <td className="text-center tabular-nums text-amber-800">{toKhmerNum(row.outSem1Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.outSem1Female)}</td>
                                <td className="text-center tabular-nums text-emerald-800">{toKhmerNum(derived.remSem1Total)}</td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(derived.remSem1Female)}</td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.dropSem2Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.dropSem2Female)}</td>
                                <td className="text-center tabular-nums text-sky-700">{toKhmerNum(row.inSem2Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.inSem2Female)}</td>
                                <td className="text-center tabular-nums text-amber-800">{toKhmerNum(row.outSem2Total)}</td>
                                <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.outSem2Female)}</td>
                                <td className="text-center tabular-nums text-indigo-950">{toKhmerNum(derived.endTotal)}</td>
                                <td className="text-center tabular-nums text-rose-700">{toKhmerNum(derived.endFemale)}</td>
                              </tr>
                            );
                          }
                          return (
                            <tr key={item.key}>
                              <td className="font-bold text-center whitespace-nowrap">{item.label}</td>
                              <td className="text-center">
                                <input
                                  type="number"
                                  min={0}
                                  value={row.startTotal}
                                  onChange={(e) =>
                                    saveClassReport(row.className, {
                                      autoMovementStart: {
                                        startTotal: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                        startFemale: row.startFemale,
                                      },
                                    })
                                  }
                                  className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0"
                                />
                              </td>
                              <td className="text-center">
                                <input
                                  type="number"
                                  min={0}
                                  value={row.startFemale}
                                  onChange={(e) =>
                                    saveClassReport(row.className, {
                                      autoMovementStart: {
                                        startTotal: row.startTotal,
                                        startFemale: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                      },
                                    })
                                  }
                                  className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] text-rose-700 tabular-nums print:border-0"
                                />
                              </td>
                              <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.dropSem1Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.dropSem1Female)}</td>
                              <td className="text-center tabular-nums text-sky-700">{toKhmerNum(row.inSem1Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.inSem1Female)}</td>
                              <td className="text-center tabular-nums text-amber-800">{toKhmerNum(row.outSem1Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.outSem1Female)}</td>
                              <td className="text-center tabular-nums font-bold bg-emerald-50/40">{toKhmerNum(derived.remSem1Total)}</td>
                              <td className="text-center tabular-nums font-bold text-rose-700 bg-emerald-50/40">{toKhmerNum(derived.remSem1Female)}</td>
                              <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.dropSem2Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.dropSem2Female)}</td>
                              <td className="text-center tabular-nums text-sky-700">{toKhmerNum(row.inSem2Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.inSem2Female)}</td>
                              <td className="text-center tabular-nums text-amber-800">{toKhmerNum(row.outSem2Total)}</td>
                              <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.outSem2Female)}</td>
                              <td className="text-center tabular-nums font-bold bg-indigo-50/50 text-indigo-950">{toKhmerNum(derived.endTotal)}</td>
                              <td className="text-center tabular-nums font-bold text-rose-700 bg-indigo-50/50">{toKhmerNum(derived.endFemale)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* PART B: PROMOTION / RE-EXAM / REPEAT ROSTER */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3 print:hidden">
                  <div className="text-xs font-bold text-teal-950">
                    ខ. បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ / ប្រឡងឡើងថ្នាក់ / ត្រួតថ្នាក់ ({toKhmerNum(autoPromotionRows.length)} នាក់)
                  </div>
                  <ExportActionBar
                    onExportExcel={handleAutoExportPromotionExcel}
                    onImportExcelFile={handleAutoImportPromotionExcel}
                    showPrint
                    showPng
                    printRef={promotionWrapRef}
                    fileName={`បញ្ជីឡើងថ្នាក់_ត្រួតថ្នាក់_${academicYear}`}
                    orientation="landscape"
                    shareTitle={`បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ ប្រឡងឡើងថ្នាក់ និងត្រួតថ្នាក់ ឆ្នាំសិក្សា ${academicYear}`}
                    shareText={`${orgInfo.orgName} • សរុប ${autoPromotionRows.length} នាក់`}
                    compact
                  />
                </div>

                <div ref={promotionWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="text-center space-y-0.5">
                    <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                    <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                    <h4 className="font-muol text-sm font-bold pt-1">
                      បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ / ប្រឡងឡើងថ្នាក់ / ត្រួតថ្នាក់
                    </h4>
                    <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
                  </div>

                  {autoPromotionTieredSummary.length > 0 && (
                    <div className="space-y-1.5">
                      <h5 className="font-bold text-xs text-teal-950">
                        តារាងសរុបចំនួនសិស្សតាមថ្នាក់ និងកម្រិត (៧-៩ • ១០-១២ • សរុបរួម)
                      </h5>
                      <div className="overflow-x-auto">
                        <table className="official-table text-[11px] w-full">
                          <thead>
                            <tr>
                              <th rowSpan={2} className="min-w-[155px]">
                                ថ្នាក់ / កម្រិត
                              </th>
                              <th colSpan={2}>សរុបសិស្សវាយតម្លៃ</th>
                              <th colSpan={2} className="bg-emerald-50 text-emerald-950">
                                ឡើងថ្នាក់
                              </th>
                              <th colSpan={2} className="bg-orange-50 text-orange-950">
                                ប្រឡងឡើងថ្នាក់
                              </th>
                              <th colSpan={2} className="bg-purple-50 text-purple-950">
                                ត្រួតថ្នាក់
                              </th>
                            </tr>
                            <tr>
                              {Array.from({ length: 4 }).map((_, idx) => (
                                <React.Fragment key={idx}>
                                  <th>សរុប</th>
                                  <th>ស្រី</th>
                                </React.Fragment>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {autoPromotionTieredSummary.map((r) => {
                              const rowCls =
                                r.tier === 'grand'
                                  ? 'bg-indigo-100 font-bold text-indigo-950'
                                  : r.tier === 'level79'
                                  ? 'bg-emerald-50 font-bold text-emerald-950'
                                  : r.tier === 'level1012'
                                  ? 'bg-sky-50 font-bold text-sky-950'
                                  : r.tier === 'grade'
                                  ? 'bg-slate-100 font-bold text-slate-900'
                                  : '';
                              return (
                                <tr key={r.key} className={rowCls}>
                                  <td className="font-bold whitespace-nowrap">{r.label}</td>
                                  <td className="text-center tabular-nums">{toKhmerNum(r.totalT)}</td>
                                  <td className="text-center tabular-nums text-rose-700">{toKhmerNum(r.totalF)}</td>
                                  <td className="text-center tabular-nums font-bold text-emerald-800">
                                    {toKhmerNum(r.promotedT)}
                                  </td>
                                  <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.promotedF)}</td>
                                  <td className="text-center tabular-nums font-bold text-orange-800">
                                    {toKhmerNum(r.reExamT)}
                                  </td>
                                  <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.reExamF)}</td>
                                  <td className="text-center tabular-nums font-bold text-purple-800">
                                    {toKhmerNum(r.repeatT)}
                                  </td>
                                  <td className="text-center tabular-nums text-rose-600">{toKhmerNum(r.repeatF)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="overflow-x-auto">
                    <table className="official-table text-[11px] w-full">
                      <thead>
                        <tr>
                          <th className="w-9">ល.រ</th>
                          <th className="min-w-[145px]">ឈ្មោះសិស្ស</th>
                          <th className="w-12">ភេទ</th>
                          <th className="w-24">ថ្ងៃខែឆ្នាំកំណើត</th>
                          <th className="w-14">ថ្នាក់ទី</th>
                          <th className="w-24">មធ្យមភាគឆ្នាំ</th>
                          <th className="w-24">អវត្តមានឆ្នាំ</th>
                          <th className="w-36">ស្ថានភាពប្រចាំឆ្នាំ</th>
                          <th className="min-w-[200px]">មូលហេតុ (ប្រឡងឡើងថ្នាក់ / ត្រួតថ្នាក់)</th>
                          <th className="min-w-[100px]">ផ្សេងៗ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {autoPromotionRows.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="text-center py-6 text-slate-400">
                              មិនមានទិន្នន័យសិស្សសម្រាប់បង្ហាញទេ
                            </td>
                          </tr>
                        ) : (
                          autoPromotionRows.map((item, idx) => {
                            const showReason =
                              item.annualStatus === 'ប្រឡងឡើងថ្នាក់' || item.annualStatus === 'ត្រួតថ្នាក់';
                            return (
                              <tr key={`${item.stuKey}-${idx}`}>
                                <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                                <td className="font-bold whitespace-nowrap">{item.student.studentName}</td>
                                <td className="text-center">{item.student.gender}</td>
                                <td className="text-center tabular-nums">{item.student.dob || '—'}</td>
                                <td className="text-center font-bold">{item.className}</td>
                                <td className="text-center tabular-nums font-semibold">
                                  {item.annualAverage ? toKhmerNum(item.annualAverage) : '—'}
                                </td>
                                <td className="text-center tabular-nums">
                                  {toKhmerNum(item.annualAbsences || '0')}
                                </td>
                                <td>
                                  <select
                                    value={item.annualStatus}
                                    onChange={(e) => {
                                      const st = e.target.value as HomeroomPromotionStatus;
                                      updateAutoPromotionMeta(item.className, item.stuKey, {
                                        annualStatus: st,
                                        reason:
                                          st === 'ឡើងថ្នាក់'
                                            ? ''
                                            : item.reason || 'ធ្លាក់មធ្យមភាគ',
                                        reasonDetail: st === 'ឡើងថ្នាក់' ? '' : item.reasonDetail,
                                      });
                                    }}
                                    className={`w-full px-1.5 py-1 border rounded text-[11px] font-bold print:hidden ${
                                      item.annualStatus === 'ឡើងថ្នាក់'
                                        ? 'border-emerald-300 text-emerald-800 bg-emerald-50/40'
                                        : item.annualStatus === 'ប្រឡងឡើងថ្នាក់'
                                        ? 'border-amber-300 text-amber-900 bg-amber-50/50'
                                        : 'border-rose-300 text-rose-800 bg-rose-50/50'
                                    }`}
                                  >
                                    {PROMOTION_STATUS_OPTIONS.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                  <span className="hidden print:inline font-bold">{item.annualStatus}</span>
                                </td>
                                <td>
                                  {showReason ? (
                                    <div className="space-y-1 print:hidden">
                                      <select
                                        value={item.reason}
                                        onChange={(e) =>
                                          updateAutoPromotionMeta(item.className, item.stuKey, {
                                            reason: e.target.value as HomeroomPromotionReason,
                                          })
                                        }
                                        className="w-full px-1.5 py-1 border border-amber-300 rounded text-[11px]"
                                      >
                                        <option value="">-- ជ្រើសមូលហេតុ --</option>
                                        {PROMOTION_REASON_OPTIONS.map((o) => (
                                          <option key={o.value} value={o.value}>
                                            {o.label}
                                          </option>
                                        ))}
                                      </select>
                                      {item.reason === 'ផ្សេងៗ' && (
                                        <input
                                          type="text"
                                          value={item.reasonDetail}
                                          onChange={(e) =>
                                            updateAutoPromotionMeta(item.className, item.stuKey, {
                                              reasonDetail: e.target.value,
                                            })
                                          }
                                          placeholder="បញ្ចូលមូលហេតុ..."
                                          className="w-full px-1.5 py-1 border border-amber-300 rounded text-[11px]"
                                        />
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 text-[10px]">—</span>
                                  )}
                                  {showReason && (
                                    <span className="hidden print:inline">
                                      {item.reason === 'ផ្សេងៗ' && item.reasonDetail
                                        ? `ផ្សេងៗ (${item.reasonDetail})`
                                        : item.reason || '—'}
                                    </span>
                                  )}
                                </td>
                                <td>
                                  <input
                                    type="text"
                                    value={item.note}
                                    onChange={(e) =>
                                      updateAutoPromotionMeta(item.className, item.stuKey, {
                                        note: e.target.value,
                                      })
                                    }
                                    placeholder="ផ្សេងៗ..."
                                    className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                                  />
                                  <span className="hidden print:inline">{item.note || '—'}</span>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px]">
                    <div className="text-center min-w-[230px] space-y-0.5">
                      <div>{dt.lunarLine}</div>
                      <div>{dt.solarLine}</div>
                      <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់ / នាយកសាលា</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
