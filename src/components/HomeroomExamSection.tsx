import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Calculator,
  Calendar,
  FileSpreadsheet,
  FileText,
  Link2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  ExamLiveSheetConfig,
  HomeroomExamSheet,
  HomeroomGradeScale,
  HomeroomPassFail,
  HomeroomSemesterConfig,
  HomeroomStudentExamRow,
  HomeroomStudentStatus,
  HomeroomSubjectConfig,
  OrgInfo,
  StudentRecord,
  UserSession,
} from '../types';
import { apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import {
  ALL_REPORT_PERIODS,
  buildDefaultSubjectConfigs,
  computeAnnualOverallRows,
  computeExamSheetRows,
  computeKhmerGrade,
  computeLetterGrade,
  computeMaxPossibleAvg,
  computeRecommendedDivisor,
  computeSemesterOverallRows,
  DEFAULT_SEM1_MONTHS,
  DEFAULT_SEM2_MONTHS,
  ENTRY_EXAM_PERIODS,
  findSemesterConfig,
  findSheet,
  formatGradeDisplay,
  formatKhmerOfficialPlaceLine,
  formatKhmerScore,
  formatScoreNum,
  getDefaultStudentStatus,
  getDefaultSubjectMaxScore,
  getPeriodLabel,
  getPeriodShortLabel,
  MONTHLY_EXAM_PERIODS,
  TEST_EXAM_PERIODS,
} from '../utils/homeroomGrading';
import { getKhmerFormattedDates, isFemStr, normalizeClassCode, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { HomeroomExamLinkSyncPanel } from './HomeroomExamLinkSyncPanel';
import { useUi } from './UiFeedback';

type ExamSubView = 'entry' | 'sem1' | 'sem2' | 'annual' | 'officialTable' | 'honorRoll';

interface HomeroomExamSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  timetableSubjectsByClass: Record<string, string[]>;
  onSavedSheet: (sheet: HomeroomExamSheet) => void;
  onSavedSemesterConfig: (cfg: HomeroomSemesterConfig) => void;
  examLiveSheetConfig?: ExamLiveSheetConfig | null;
  onExamLiveSheetConfigChange?: (cfg: ExamLiveSheetConfig | null) => void;
  onSyncedSheets?: (sheets: HomeroomExamSheet[]) => void;
}

export const HomeroomExamSection: React.FC<HomeroomExamSectionProps> = ({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  selectedClass,
  onChangeClass,
  exams,
  semesterConfigs,
  timetableSubjectsByClass,
  onSavedSheet,
  onSavedSemesterConfig,
  examLiveSheetConfig = null,
  onExamLiveSheetConfigChange,
  onSyncedSheets,
}) => {
  const { notify } = useUi();

  // Always resolve a concrete class for exam entry & official sheets
  const activeClass = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL') return selectedClass;
    return classes[0] || '';
  }, [selectedClass, classes]);

  const normActiveClass = useMemo(() => normalizeClassCode(activeClass), [activeClass]);

  const classStudents = useMemo(() => {
    if (!activeClass) return [];
    return students
      .filter((s) => normalizeClassCode(s.className) === normActiveClass)
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'km'));
  }, [students, activeClass, normActiveClass]);

  const [examView, setExamView] = useState<ExamSubView>('entry');
  const [entryPeriod, setEntryPeriod] = useState<string>('M11');
  const [officialPeriod, setOfficialPeriod] = useState<string>('M11');
  const [honorPeriod, setHonorPeriod] = useState<string>('M11');
  const [gradeScale, setGradeScale] = useState<HomeroomGradeScale>('BOTH');
  const [honorTopN, setHonorTopN] = useState<number>(5);

  // Editable draft state for active Score Entry sheet
  const [subjects, setSubjects] = useState<HomeroomSubjectConfig[]>([]);
  const [divisor, setDivisor] = useState<number>(10);
  const [passThreshold, setPassThreshold] = useState<number>(25);
  const [draftRows, setDraftRows] = useState<Record<string, HomeroomStudentExamRow>>({});
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newSubjectMax, setNewSubjectMax] = useState('50');
  const [savingSheet, setSavingSheet] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [showLinkSync, setShowLinkSync] = useState(false);

  // Editable Semester Config draft state
  const [sem1Months, setSem1Months] = useState<string[]>(DEFAULT_SEM1_MONTHS);
  const [sem2Months, setSem2Months] = useState<string[]>(DEFAULT_SEM2_MONTHS);
  const [sem1Statuses, setSem1Statuses] = useState<Record<string, HomeroomStudentStatus>>({});
  const [sem2Statuses, setSem2Statuses] = useState<Record<string, HomeroomStudentStatus>>({});
  const [annualStatuses, setAnnualStatuses] = useState<Record<string, HomeroomStudentStatus>>({});
  const [sem1PassOverrides, setSem1PassOverrides] = useState<Record<string, '' | HomeroomPassFail>>({});
  const [sem2PassOverrides, setSem2PassOverrides] = useState<Record<string, '' | HomeroomPassFail>>({});
  const [annualPassOverrides, setAnnualPassOverrides] = useState<Record<string, '' | HomeroomPassFail>>({});
  const [savingSemCfg, setSavingSemCfg] = useState(false);

  const officialPrintRef = useRef<HTMLDivElement | null>(null);
  const honorPrintRef = useRef<HTMLDivElement | null>(null);

  const timetableSubjectsForClass = useMemo(() => {
    return timetableSubjectsByClass[normActiveClass] || [];
  }, [timetableSubjectsByClass, normActiveClass]);

  // Load Score Entry draft whenever class, period, or saved exams change
  useEffect(() => {
    if (!activeClass) return;
    const saved = findSheet(exams, activeClass, entryPeriod);
    if (saved) {
      setSubjects(saved.subjects?.length ? saved.subjects : buildDefaultSubjectConfigs(timetableSubjectsForClass));
      setDivisor(Number(saved.divisor) > 0 ? Number(saved.divisor) : computeRecommendedDivisor(saved.subjects || []));
      const maxA = computeMaxPossibleAvg(saved.subjects || [], saved.divisor || 10);
      setPassThreshold(
        saved.passThreshold !== undefined && Number(saved.passThreshold) > 0
          ? Number(saved.passThreshold)
          : Math.round((maxA / 2) * 100) / 100
      );
      if (saved.gradeScale) setGradeScale(saved.gradeScale);
      setDraftRows(JSON.parse(JSON.stringify(saved.rows || {})));
    } else {
      // Check if another period in the same class already has subjects configured to keep consistency
      const sibling = exams.find(
        (e) => normalizeClassCode(e.className) === normActiveClass && e.subjects?.length > 0
      );
      const initialSubjects =
        timetableSubjectsForClass.length > 0
          ? buildDefaultSubjectConfigs(timetableSubjectsForClass)
          : sibling?.subjects?.length
          ? sibling.subjects
          : buildDefaultSubjectConfigs([]);
      const recDiv = computeRecommendedDivisor(initialSubjects);
      const maxA = computeMaxPossibleAvg(initialSubjects, recDiv);
      setSubjects(initialSubjects);
      setDivisor(recDiv);
      setPassThreshold(Math.round((maxA / 2) * 100) / 100);
      setDraftRows({});
    }
    setIsDirty(false);
  }, [activeClass, normActiveClass, entryPeriod, exams, timetableSubjectsForClass]);

  // Load Semester Config draft whenever class or saved configs change
  useEffect(() => {
    if (!activeClass) return;
    const cfg = findSemesterConfig(semesterConfigs, activeClass);
    setSem1Months(cfg?.sem1Months?.length === 3 ? cfg.sem1Months : DEFAULT_SEM1_MONTHS);
    setSem2Months(cfg?.sem2Months?.length === 3 ? cfg.sem2Months : DEFAULT_SEM2_MONTHS);
    setSem1Statuses(cfg?.sem1Statuses || {});
    setSem2Statuses(cfg?.sem2Statuses || {});
    setAnnualStatuses(cfg?.annualStatuses || {});
    setSem1PassOverrides(cfg?.sem1PassOverrides || {});
    setSem2PassOverrides(cfg?.sem2PassOverrides || {});
    setAnnualPassOverrides(cfg?.annualPassOverrides || {});
  }, [activeClass, semesterConfigs]);

  // Build synthetic current sheet from draft for live calculation
  const draftSheet: HomeroomExamSheet = useMemo(
    () => ({
      id: `${academicYear}__${normActiveClass}__${entryPeriod}`,
      academicYear,
      className: activeClass,
      periodKey: entryPeriod,
      subjects,
      divisor: divisor > 0 ? divisor : 1,
      passThreshold,
      gradeScale,
      rows: draftRows,
      updatedAt: '',
    }),
    [academicYear, normActiveClass, entryPeriod, activeClass, subjects, divisor, passThreshold, gradeScale, draftRows]
  );

  const liveEntryComputed = useMemo(
    () => computeExamSheetRows(classStudents, draftSheet),
    [classStudents, draftSheet]
  );

  const liveSemesterConfig: HomeroomSemesterConfig = useMemo(
    () => ({
      id: `${academicYear}__${normActiveClass}`,
      academicYear,
      className: activeClass,
      sem1Months,
      sem2Months,
      sem1Statuses,
      sem2Statuses,
      annualStatuses,
      sem1PassOverrides,
      sem2PassOverrides,
      annualPassOverrides,
      updatedAt: '',
    }),
    [
      academicYear,
      normActiveClass,
      activeClass,
      sem1Months,
      sem2Months,
      sem1Statuses,
      sem2Statuses,
      annualStatuses,
      sem1PassOverrides,
      sem2PassOverrides,
      annualPassOverrides,
    ]
  );

  const sem1Computed = useMemo(
    () => computeSemesterOverallRows(classStudents, exams, activeClass, 1, liveSemesterConfig),
    [classStudents, exams, activeClass, liveSemesterConfig]
  );

  const sem2Computed = useMemo(
    () => computeSemesterOverallRows(classStudents, exams, activeClass, 2, liveSemesterConfig),
    [classStudents, exams, activeClass, liveSemesterConfig]
  );

  const annualComputed = useMemo(
    () => computeAnnualOverallRows(classStudents, exams, activeClass, liveSemesterConfig),
    [classStudents, exams, activeClass, liveSemesterConfig]
  );

  // Saved period indicators for active class
  const savedPeriodSet = useMemo(() => {
    const set = new Set<string>();
    for (const e of exams) {
      if (normalizeClassCode(e.className) === normActiveClass) {
        const hasAnyScore = Object.values(e.rows || {}).some((r) =>
          Object.values(r.scores || {}).some((v) => v !== '' && v !== null && v !== undefined)
        );
        if (hasAnyScore) set.add(e.periodKey);
      }
    }
    return set;
  }, [exams, normActiveClass]);

  const updateCellScore = (stu: StudentRecord, subjectName: string, rawVal: string, maxScore: number) => {
    const key = stu.id || stu.studentId || stu.studentName;
    const cleaned = rawVal.trim();
    let nextVal: number | '' = '';
    if (cleaned !== '') {
      const parsed = Number(cleaned);
      if (!Number.isNaN(parsed)) {
        nextVal = Math.max(0, Math.min(maxScore > 0 ? maxScore * 2 : 500, parsed));
      }
    }
    setDraftRows((prev) => {
      const cur = prev[key] || {
        studentId: stu.studentId || stu.id,
        studentName: stu.studentName,
        scores: {},
        studentStatus: getDefaultStudentStatus(stu),
        passOverride: '',
      };
      return {
        ...prev,
        [key]: {
          ...cur,
          studentId: stu.studentId || stu.id,
          studentName: stu.studentName,
          scores: {
            ...cur.scores,
            [subjectName]: nextVal,
          },
        },
      };
    });
    setIsDirty(true);
  };

  const updateRowField = (
    stu: StudentRecord,
    field: 'studentStatus' | 'passOverride',
    value: string
  ) => {
    const key = stu.id || stu.studentId || stu.studentName;
    setDraftRows((prev) => {
      const cur = prev[key] || {
        studentId: stu.studentId || stu.id,
        studentName: stu.studentName,
        scores: {},
        studentStatus: getDefaultStudentStatus(stu),
        passOverride: '',
      };
      return {
        ...prev,
        [key]: {
          ...cur,
          studentId: stu.studentId || stu.id,
          studentName: stu.studentName,
          [field]: value,
        },
      };
    });
    setIsDirty(true);
  };

  const handleUpdateSubjectMax = (idx: number, rawMax: string) => {
    const val = Math.max(1, Number(rawMax) || 1);
    setSubjects((prev) => {
      const next = prev.map((s, i) => (i === idx ? { ...s, maxScore: val } : s));
      return next;
    });
    setIsDirty(true);
  };

  const handleAddSubject = () => {
    const name = newSubjectName.trim();
    if (!name) return;
    if (subjects.some((s) => s.name === name)) {
      notify('មុខវិជ្ជានេះមានរួចហើយ!', 'warning');
      return;
    }
    const maxScore = Math.max(1, Number(newSubjectMax) || getDefaultSubjectMaxScore(name));
    setSubjects((prev) => [...prev, { name, maxScore }]);
    setNewSubjectName('');
    setNewSubjectMax('50');
    setIsDirty(true);
  };

  const handleRemoveSubject = (idx: number) => {
    setSubjects((prev) => prev.filter((_, i) => i !== idx));
    setIsDirty(true);
  };

  const handlePullTimetableSubjects = () => {
    if (timetableSubjectsForClass.length === 0) {
      notify(`មិនទាន់មានមុខវិជ្ជាក្នុងកាលវិភាគសម្រាប់ថ្នាក់ ${activeClass} ទេ!`, 'warning');
      return;
    }
    const existingMap = new Map(subjects.map((s) => [s.name, s.maxScore]));
    const pulled = timetableSubjectsForClass.map((name) => ({
      name,
      maxScore: existingMap.get(name) ?? getDefaultSubjectMaxScore(name),
    }));
    setSubjects(pulled);
    const rec = computeRecommendedDivisor(pulled);
    setDivisor(rec);
    const maxA = computeMaxPossibleAvg(pulled, rec);
    setPassThreshold(Math.round((maxA / 2) * 100) / 100);
    setIsDirty(true);
    notify(`បានទាញមុខវិជ្ជា ${pulled.length} ពីកាលវិភាគថ្នាក់ ${activeClass} រួចរាល់!`, 'success');
  };

  const handleAutoDivisor = () => {
    const rec = computeRecommendedDivisor(subjects);
    setDivisor(rec);
    const maxA = computeMaxPossibleAvg(subjects, rec);
    setPassThreshold(Math.round((maxA / 2) * 100) / 100);
    setIsDirty(true);
  };

  const handleSaveExamSheet = async () => {
    if (!activeClass) return;
    setSavingSheet(true);
    try {
      // Ensure every student in class has a clean row entry
      const fullRows: Record<string, HomeroomStudentExamRow> = {};
      for (const r of liveEntryComputed.rows) {
        fullRows[r.studentIdKey] = {
          studentId: r.student.studentId || r.student.id,
          studentName: r.student.studentName,
          scores: r.scores,
          studentStatus: r.studentStatus,
          passOverride: r.passOverride,
        };
      }
      const res = await apiPost<{ success: boolean; sheet: HomeroomExamSheet; message: string }>(
        '/api/homeroom/exams/save',
        {
          academicYear,
          className: activeClass,
          periodKey: entryPeriod,
          subjects,
          divisor,
          passThreshold,
          gradeScale,
          rows: fullRows,
          updatedBy: user.nameKh,
        }
      );
      if (res.success && res.sheet) {
        onSavedSheet(res.sheet);
        setIsDirty(false);
        notify(res.message || 'បានរក្សាទុកពិន្ទុជោគជ័យ!', 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុកពិន្ទុបានទេ!', 'error');
    } finally {
      setSavingSheet(false);
    }
  };

  const handleSaveSemesterConfig = async () => {
    if (!activeClass) return;
    setSavingSemCfg(true);
    try {
      const res = await apiPost<{ success: boolean; config: HomeroomSemesterConfig; message: string }>(
        '/api/homeroom/semester-config/save',
        {
          academicYear,
          className: activeClass,
          sem1Months,
          sem2Months,
          sem1Statuses,
          sem2Statuses,
          annualStatuses,
          sem1PassOverrides,
          sem2PassOverrides,
          annualPassOverrides,
        }
      );
      if (res.success && res.config) {
        onSavedSemesterConfig(res.config);
        notify(res.message || 'បានរក្សាទុកការកំណត់ឆមាសជោគជ័យ!', 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុកការកំណត់ឆមាសបានទេ!', 'error');
    } finally {
      setSavingSemCfg(false);
    }
  };

  // Helper to get official table rows for any selected period
  const officialData = useMemo(() => {
    if (officialPeriod === 'SEM1_OVERALL') {
      return { kind: 'semOverall' as const, semester: 1 as const, ...sem1Computed };
    }
    if (officialPeriod === 'SEM2_OVERALL') {
      return { kind: 'semOverall' as const, semester: 2 as const, ...sem2Computed };
    }
    if (officialPeriod === 'ANNUAL') {
      return { kind: 'annual' as const, ...annualComputed };
    }
    const sheet = findSheet(exams, activeClass, officialPeriod);
    return { kind: 'entry' as const, ...computeExamSheetRows(classStudents, sheet) };
  }, [officialPeriod, sem1Computed, sem2Computed, annualComputed, exams, activeClass, classStudents]);

  // Honor Roll top N students for any selected period
  const honorTopStudents = useMemo(() => {
    let baseList: Array<{
      student: StudentRecord;
      average: number | null;
      rank: number | null;
      letterGrade: string;
      khmerGrade: string;
      studentStatus: HomeroomStudentStatus;
    }> = [];

    if (honorPeriod === 'SEM1_OVERALL') {
      baseList = sem1Computed.rows;
    } else if (honorPeriod === 'SEM2_OVERALL') {
      baseList = sem2Computed.rows;
    } else if (honorPeriod === 'ANNUAL') {
      baseList = annualComputed.rows;
    } else {
      const sheet = findSheet(exams, activeClass, honorPeriod);
      baseList = computeExamSheetRows(classStudents, sheet).rows;
    }

    return baseList
      .filter((r) => r.studentStatus !== 'បោះបង់' && r.rank !== null && r.average !== null)
      .sort((a, b) => (a.rank || 999) - (b.rank || 999) || (b.average || 0) - (a.average || 0))
      .slice(0, honorTopN);
  }, [honorPeriod, honorTopN, sem1Computed, sem2Computed, annualComputed, exams, activeClass, classStudents]);

  const handlePrintSection = (el: HTMLElement | null, title: string, landscape = false) => {
    if (!el) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`<!doctype html><html lang="km"><head><meta charset="utf-8"><title>${title}</title>
      <style>
        @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', system-ui, sans-serif; color: #0f172a; font-size: 11px; }
        .font-muol { font-family: 'Khmer OS Muol Light', 'Moul', serif; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #334155; padding: 4px 5px; }
        th { background: #f1f5f9; font-weight: 700; text-align: center; }
        .text-center { text-align: center; }
        .text-left { text-align: left; }
        .text-right { text-align: right; }
        .font-bold { font-weight: 700; }
        .tabular-nums { font-variant-numeric: tabular-nums; }
        .grid { display: grid; }
        .grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .grid-cols-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        .flex { display: flex; }
        .flex-col { flex-direction: column; }
        .items-center { align-items: center; }
        .justify-center { justify-content: center; }
        .justify-between { justify-content: space-between; }
        .justify-around { justify-content: space-around; }
        .gap-3 { gap: 12px; }
        .gap-4 { gap: 16px; }
        .mt-2 { margin-top: 8px; }
        .mt-4 { margin-top: 16px; }
        .mt-6 { margin-top: 24px; }
        .mb-1 { margin-bottom: 4px; }
        .mb-2 { margin-bottom: 8px; }
        .mb-3 { margin-bottom: 12px; }
        .p-3 { padding: 12px; }
        .p-4 { padding: 16px; }
        .p-5 { padding: 20px; }
        .rounded-xl { border-radius: 12px; }
        .border { border: 1px solid #cbd5e1; }
        .border-2 { border: 2px solid #b45309; }
        .bg-amber-50 { background: #fffbeb; }
        .bg-slate-50 { background: #f8fafc; }
        .text-amber-800 { color: #92400e; }
        .text-rose-700 { color: #be123c; }
        .text-emerald-700 { color: #047857; }
        .text-slate-600 { color: #475569; }
        .text-xs { font-size: 11px; }
        .text-sm { font-size: 13px; }
        .text-base { font-size: 15px; }
        .text-lg { font-size: 18px; }
        .w-20 { width: 80px; }
        .h-20 { height: 80px; }
        .rounded-full { border-radius: 9999px; }
        .mx-auto { margin-left: auto; margin-right: auto; }
        .no-print { display: none !important; }
      </style>
    </head><body>${el.innerHTML}</body></html>`);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        try {
          document.body.removeChild(iframe);
        } catch {
          // ignore
        }
      }, 1000);
    }, 250);
  };

  // Summary counts for official table footer
  const officialStats = useMemo(() => {
    const rows = officialData.rows as Array<{
      student: StudentRecord;
      passFail: HomeroomPassFail | '';
      studentStatus: HomeroomStudentStatus;
    }>;
    let total = 0;
    let totalF = 0;
    let active = 0;
    let activeF = 0;
    let pass = 0;
    let passF = 0;
    let fail = 0;
    let failF = 0;
    let dropout = 0;
    let dropoutF = 0;

    for (const r of rows) {
      const f = isFemStr(r.student.gender);
      total++;
      if (f) totalF++;
      if (r.studentStatus === 'បោះបង់') {
        dropout++;
        if (f) dropoutF++;
      } else {
        active++;
        if (f) activeF++;
        if (r.passFail === 'ជាប់') {
          pass++;
          if (f) passF++;
        } else if (r.passFail === 'ធ្លាក់') {
          fail++;
          if (f) failF++;
        }
      }
    }
    return { total, totalF, active, activeF, pass, passF, fail, failF, dropout, dropoutF };
  }, [officialData]);

  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);

  if (classes.length === 0) {
    return (
      <div className="p-8 text-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-sm">
        មិនទាន់មានថ្នាក់ ឬទិន្នន័យសិស្សសម្រាប់គ្រប់គ្រងការប្រឡងទេ។
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Section 2 Sub-Navigation & Class/GradeScale Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-slate-100 p-1 rounded-xl">
          {[
            { id: 'entry', label: 'បញ្ចូលពិន្ទុប្រឡង', icon: BookOpen },
            { id: 'sem1', label: 'ប្រចាំឆមាសទី១', icon: Calculator },
            { id: 'sem2', label: 'ប្រចាំឆមាសទី២', icon: Calculator },
            { id: 'annual', label: 'មធ្យមភាគដំណាច់ឆ្នាំ', icon: Award },
            { id: 'officialTable', label: 'តារាងមធ្យមភាគ (A4)', icon: FileText },
            { id: 'honorRoll', label: 'តារាងកិត្តិយស', icon: Trophy },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = examView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setExamView(tab.id as ExamSubView)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? tab.id === 'honorRoll'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-indigo-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-slate-700 whitespace-nowrap">ថ្នាក់ទី៖</label>
          <select
            value={activeClass}
            onChange={(e) => onChangeClass(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
          >
            {classes.map((c) => (
              <option key={c} value={c}>
                ថ្នាក់ {c}
              </option>
            ))}
          </select>

          <label className="font-bold text-slate-700 whitespace-nowrap ml-1">ប្រព័ន្ធនិទ្ទេស៖</label>
          <select
            value={gradeScale}
            onChange={(e) => {
              setGradeScale(e.target.value as HomeroomGradeScale);
              setIsDirty(true);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
          >
            <option value="BOTH">ទាំងពីរ (A-F + ល្អ-ខ្សោយ)</option>
            <option value="ABCDEF">និទ្ទេស A, B, C, D, E, F</option>
            <option value="KHMER">ល្អ, ល្អបង្គួរ, មធ្យម, ខ្សោយ</option>
          </select>
        </div>
      </div>

      {/* ================================================================= */}
      {/* VIEW 1: SCORE ENTRY (Monthly + Semester 1 Exam + Semester 2 Exam) */}
      {/* ================================================================= */}
      {examView === 'entry' && (
        <div className="space-y-3">
          {/* Period picker + toolbar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-indigo-700" />
                  <span>ប្រភេទការប្រឡង៖</span>
                </span>
                <select
                  value={entryPeriod}
                  onChange={(e) => setEntryPeriod(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-bold text-indigo-950"
                >
                  <optgroup label="ការធ្វើតេស្តស្តង់ដា / ដើមឆ្នាំ">
                    {TEST_EXAM_PERIODS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label} {savedPeriodSet.has(p.key) ? '✓' : ''}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="ប្រឡងប្រចាំខែ">
                    {MONTHLY_EXAM_PERIODS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label} {savedPeriodSet.has(p.key) ? '✓' : ''}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="ប្រឡងឆមាស">
                    <option value="SEM1_EXAM">
                      ប្រឡងឆមាសទី១ {savedPeriodSet.has('SEM1_EXAM') ? '✓' : ''}
                    </option>
                    <option value="SEM2_EXAM">
                      ប្រឡងឆមាសទី២ {savedPeriodSet.has('SEM2_EXAM') ? '✓' : ''}
                    </option>
                  </optgroup>
                  <optgroup label="ប្រឡងប្រចាំឆ្នាំ">
                    <option value="ANNUAL_EXAM">
                      ប្រឡងប្រចាំឆ្នាំសិក្សា {savedPeriodSet.has('ANNUAL_EXAM') ? '✓' : ''}
                    </option>
                  </optgroup>
                </select>

                <button
                  type="button"
                  onClick={() => setShowLinkSync((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-bold whitespace-nowrap transition-colors ${
                    showLinkSync
                      ? 'border-indigo-600 bg-indigo-700 text-white'
                      : 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>ទាញពិន្ទុ-តេស្តពី Link</span>
                </button>

                <button
                  type="button"
                  onClick={handlePullTimetableSubjects}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    ទាញមុខវិជ្ជាពីកាលវិភាគ ({toKhmerNum(timetableSubjectsForClass.length)})
                  </span>
                </button>

                <div className="inline-flex items-center gap-1 text-[11px] text-slate-600">
                  <span>ពិន្ទុជាប់ (≥)៖</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={passThreshold}
                    onChange={(e) => {
                      setPassThreshold(Math.max(0, Number(e.target.value) || 0));
                      setIsDirty(true);
                    }}
                    className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white text-center font-bold tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isDirty && (
                  <span className="text-[11px] font-bold text-amber-700">
                    មានការកែប្រែមិនទាន់រក្សាទុក
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const rows = liveEntryComputed.rows.map((r, i) => {
                      const obj: Record<string, string | number> = {
                        'ល.រ': i + 1,
                        'គោត្តនាម-នាម': r.student.studentName,
                        ភេទ: r.student.gender,
                      };
                      for (const sub of subjects) {
                        obj[`${sub.name} (${sub.maxScore})`] = r.scores[sub.name] === '' ? '' : r.scores[sub.name];
                      }
                      obj['ពិន្ទុសរុប'] = r.totalScore ?? '';
                      obj[`មធ្យមភាគ (÷${divisor})`] = r.average ?? '';
                      obj['ចំណាត់ថ្នាក់'] = r.rank ?? '';
                      obj['និទ្ទេស (A-F)'] = r.letterGrade;
                      obj['និទ្ទេស (ខ្មែរ)'] = r.khmerGrade;
                      obj['លទ្ធផល'] = r.passFail;
                      obj['ស្ថានភាពសិស្ស'] = r.studentStatus;
                      return obj;
                    });
                    exportObjectsToExcel(
                      rows,
                      `Scores_${activeClass}`,
                      `ពិន្ទុ_${activeClass}_${getPeriodShortLabel(entryPeriod)}_${academicYear}.xlsx`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>ទាញ Excel</span>
                </button>
                <button
                  type="button"
                  disabled={savingSheet}
                  onClick={handleSaveExamSheet}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingSheet ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកពិន្ទុ'}</span>
                </button>
              </div>
            </div>

            {/* Add custom subject inline */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 text-xs">
              <span className="font-semibold text-slate-600">បន្ថែមមុខវិជ្ជា៖</span>
              <input
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubject();
                  }
                }}
                placeholder="ឈ្មោះមុខវិជ្ជា..."
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white w-44"
              />
              <input
                type="number"
                min={1}
                value={newSubjectMax}
                onChange={(e) => setNewSubjectMax(e.target.value)}
                placeholder="ពិន្ទុពេញ"
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white w-20 text-center tabular-nums"
              />
              <button
                type="button"
                onClick={handleAddSubject}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>បន្ថែម</span>
              </button>
              <span className="text-[11px] text-slate-500 ml-auto tabular-nums">
                ពិន្ទុពេញសរុប៖{' '}
                <strong className="text-slate-800">
                  {toKhmerNum(subjects.reduce((acc, s) => acc + s.maxScore, 0))}
                </strong>{' '}
                • មធ្យមភាគអតិបរមា៖{' '}
                <strong className="text-indigo-700">
                  {formatKhmerScore(computeMaxPossibleAvg(subjects, divisor))}
                </strong>
              </span>
            </div>
          </div>

          {showLinkSync && (
            <HomeroomExamLinkSyncPanel
              user={user}
              academicYear={academicYear}
              activeClass={activeClass}
              savedPeriodSet={savedPeriodSet}
              initialConfig={examLiveSheetConfig}
              onConfigChange={onExamLiveSheetConfigChange}
              onSyncedExams={onSyncedSheets}
              onSelectPeriod={(periodKey) => setEntryPeriod(periodKey)}
              onClose={() => setShowLinkSync(false)}
            />
          )}

          {/* Score Entry Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table text-[11px] w-full">
              <thead>
                <tr>
                  <th rowSpan={2} className="w-10 sticky left-0 z-20 bg-slate-100">
                    ល.រ
                  </th>
                  <th rowSpan={2} className="min-w-[155px] sticky left-10 z-20 bg-slate-100">
                    គោត្តនាម-នាម
                  </th>
                  <th rowSpan={2} className="w-11">
                    ភេទ
                  </th>
                  {subjects.map((sub, idx) => (
                    <th key={`${sub.name}-${idx}`} className="min-w-[82px] align-top">
                      <div className="flex items-center justify-center gap-1">
                        <span className="leading-tight">{sub.name}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveSubject(idx)}
                          title={`លុបមុខវិជ្ជា ${sub.name}`}
                          className="text-slate-400 hover:text-rose-600 p-0.5"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </th>
                  ))}
                  <th rowSpan={2} className="min-w-[70px] bg-indigo-50 text-indigo-950">
                    ពិន្ទុសរុប
                  </th>
                  <th className="min-w-[88px] bg-indigo-50 text-indigo-950">មធ្យមភាគ</th>
                  <th rowSpan={2} className="w-14 bg-indigo-50 text-indigo-950">
                    ចំណាត់ថ្នាក់
                  </th>
                  <th rowSpan={2} className="min-w-[96px] bg-emerald-50 text-emerald-950">
                    និទ្ទេស
                  </th>
                  <th colSpan={2} className="bg-amber-50 text-amber-950">
                    ផ្សេងៗ
                  </th>
                </tr>
                {/* Second header row: Subject Max Score directly under each subject + Divisor directly under Average */}
                <tr>
                  {subjects.map((sub, idx) => (
                    <th key={`max-${sub.name}-${idx}`} className="bg-slate-50/90 p-1">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[9px] font-normal text-slate-500">ពិន្ទុពេញ</span>
                        <input
                          type="number"
                          min={1}
                          value={sub.maxScore}
                          onChange={(e) => handleUpdateSubjectMax(idx, e.target.value)}
                          aria-label={`កំណត់ពិន្ទុពេញ ${sub.name}`}
                          className="w-14 px-1 py-0.5 rounded border border-slate-300 bg-white text-center text-[11px] font-bold text-indigo-800 tabular-nums"
                        />
                      </div>
                    </th>
                  ))}
                  <th className="bg-indigo-50/70 p-1">
                    <div className="flex flex-col items-center gap-0.5">
                      <div className="flex items-center gap-1">
                        <span className="text-[9px] font-semibold text-indigo-800">មេគុណ ÷</span>
                        <button
                          type="button"
                          onClick={handleAutoDivisor}
                          title="គណនាមេគុណស្វ័យប្រវត្តិ (មធ្យមភាគពេញ ៥០)"
                          className="text-[9px] underline text-indigo-600 hover:text-indigo-900"
                        >
                          Auto
                        </button>
                      </div>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={divisor}
                        onChange={(e) => {
                          setDivisor(Math.max(0.1, Number(e.target.value) || 1));
                          setIsDirty(true);
                        }}
                        aria-label="កំណត់មេគុណសម្រាប់ចែកមធ្យមភាគ"
                        className="w-16 px-1 py-0.5 rounded border border-indigo-400 bg-white text-center text-[11px] font-bold text-indigo-900 tabular-nums"
                      />
                    </div>
                  </th>
                  <th className="min-w-[74px] bg-amber-50/80 text-[10px]">ជាប់/ធ្លាក់</th>
                  <th className="min-w-[112px] bg-amber-50/80 text-[10px]">ស្ថានភាពសិស្ស</th>
                </tr>
              </thead>
              <tbody>
                {liveEntryComputed.rows.length === 0 ? (
                  <tr>
                    <td colSpan={subjects.length + 9} className="text-center py-8 text-slate-400">
                      មិនមានឈ្មោះសិស្សក្នុងថ្នាក់ {activeClass} ទេ
                    </td>
                  </tr>
                ) : (
                  liveEntryComputed.rows.map((row, idx) => {
                    const isDropout = row.studentStatus === 'បោះបង់';
                    return (
                      <tr
                        key={row.studentIdKey}
                        className={isDropout ? 'bg-rose-50/60 text-slate-500' : 'hover:bg-slate-50/80'}
                      >
                        <td className="text-center tabular-nums sticky left-0 z-10 bg-inherit">
                          {toKhmerNum(idx + 1)}
                        </td>
                        <td className="font-bold text-slate-900 whitespace-nowrap sticky left-10 z-10 bg-inherit">
                          {row.student.studentName}
                        </td>
                        <td className="text-center">{row.student.gender}</td>
                        {subjects.map((sub, sIdx) => (
                          <td key={`${row.studentIdKey}-${sub.name}-${sIdx}`} className="p-1 text-center">
                            <input
                              type="number"
                              step="0.25"
                              min={0}
                              disabled={isDropout}
                              value={row.scores[sub.name] === '' ? '' : row.scores[sub.name]}
                              onChange={(e) =>
                                updateCellScore(row.student, sub.name, e.target.value, sub.maxScore)
                              }
                              className="w-16 px-1.5 py-1 rounded border border-slate-300 focus:border-indigo-500 focus:outline-none text-center tabular-nums bg-white disabled:bg-slate-100"
                            />
                          </td>
                        ))}
                        <td className="text-center font-bold tabular-nums bg-indigo-50/30">
                          {row.totalScore !== null ? formatScoreNum(row.totalScore) : '—'}
                        </td>
                        <td className="text-center font-bold tabular-nums text-indigo-800 bg-indigo-50/40">
                          {row.average !== null ? formatScoreNum(row.average) : '—'}
                        </td>
                        <td className="text-center font-bold tabular-nums">
                          {row.rank !== null ? toKhmerNum(row.rank) : '—'}
                        </td>
                        <td className="text-center font-bold whitespace-nowrap">
                          <span
                            className={
                              row.letterGrade === 'F'
                                ? 'text-rose-700'
                                : row.letterGrade === 'A' || row.letterGrade === 'B'
                                ? 'text-emerald-700'
                                : 'text-slate-800'
                            }
                          >
                            {formatGradeDisplay(row.letterGrade, row.khmerGrade, gradeScale)}
                          </span>
                        </td>
                        <td className="text-center p-1">
                          <select
                            value={row.passOverride || ''}
                            onChange={(e) => updateRowField(row.student, 'passOverride', e.target.value)}
                            disabled={isDropout}
                            className={`px-1.5 py-1 rounded border text-[11px] font-bold ${
                              row.passFail === 'ជាប់'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : row.passFail === 'ធ្លាក់'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : 'border-slate-300 bg-white text-slate-600'
                            }`}
                          >
                            <option value="">
                              {row.passFail ? `${row.passFail} (ស្វ័យប្រវត្តិ)` : '--'}
                            </option>
                            <option value="ជាប់">ជាប់</option>
                            <option value="ធ្លាក់">ធ្លាក់</option>
                          </select>
                        </td>
                        <td className="text-center p-1">
                          <select
                            value={row.studentStatus}
                            onChange={(e) => updateRowField(row.student, 'studentStatus', e.target.value)}
                            className={`px-1.5 py-1 rounded border text-[11px] font-semibold ${
                              isDropout
                                ? 'border-rose-400 bg-rose-100 text-rose-900'
                                : 'border-slate-300 bg-white text-slate-800'
                            }`}
                          >
                            <option value="រៀនជាក់ស្ដែង">រៀនជាក់ស្ដែង</option>
                            <option value="បោះបង់">បោះបង់</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2 & 3: SEMESTER 1 & SEMESTER 2 OVERALL                       */}
      {/* ================================================================= */}
      {(examView === 'sem1' || examView === 'sem2') && (() => {
        const isSem1 = examView === 'sem1';
        const chosenMonths = isSem1 ? sem1Months : sem2Months;
        const setChosenMonths = isSem1 ? setSem1Months : setSem2Months;
        const computed = isSem1 ? sem1Computed : sem2Computed;
        const setStatusMap = isSem1 ? setSem1Statuses : setSem2Statuses;
        const setPassMap = isSem1 ? setSem1PassOverrides : setSem2PassOverrides;

        return (
          <div className="space-y-3">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-indigo-950">
                    មធ្យមភាគប្រចាំឆមាសទី{isSem1 ? '១' : '២'} — ថ្នាក់ {activeClass}
                  </h4>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    រូបមន្ត៖ (មធ្យមភាគខែទាំង ៣ ដែលបានជ្រើសរើស + មធ្យមភាគប្រឡងឆមាសទី{isSem1 ? '១' : '២'}) ÷ ២
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOfficialPeriod(isSem1 ? 'SEM1_OVERALL' : 'SEM2_OVERALL');
                      setExamView('officialTable');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5 text-indigo-700" />
                    <span>មើលតារាងផ្លូវការ A4</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingSemCfg}
                    onClick={handleSaveSemesterConfig}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingSemCfg ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកការកំណត់ឆមាស'}</span>
                  </button>
                </div>
              </div>

              {/* 3-month selectors */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-indigo-200/70 text-xs">
                <span className="font-bold text-slate-800">ជ្រើសរើសមធ្យមភាគប្រចាំខែទាំង ៣៖</span>
                {[0, 1, 2].map((slotIdx) => (
                  <div key={slotIdx} className="inline-flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-600">ខែទី{toKhmerNum(slotIdx + 1)}៖</span>
                    <select
                      value={chosenMonths[slotIdx]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setChosenMonths((prev) => prev.map((m, i) => (i === slotIdx ? val : m)));
                      }}
                      className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-white font-bold text-slate-900"
                    >
                      {MONTHLY_EXAM_PERIODS.map((mp) => (
                        <option key={mp.key} value={mp.key}>
                          {mp.shortLabel} {savedPeriodSet.has(mp.key) ? '✓' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th className="w-10">ល.រ</th>
                    <th className="min-w-[155px]">គោត្តនាម-នាម</th>
                    <th className="w-12">ភេទ</th>
                    {chosenMonths.map((mk, i) => (
                      <th key={`${mk}-${i}`} className="min-w-[78px]">
                        ម.ខែ{getPeriodShortLabel(mk)}
                      </th>
                    ))}
                    <th className="min-w-[92px] bg-sky-50 text-sky-950">មធ្យមភាគខែទាំង ៣</th>
                    <th className="min-w-[96px] bg-sky-50 text-sky-950">
                      ម.ប្រឡងឆមាសទី{isSem1 ? '១' : '២'}
                    </th>
                    <th className="min-w-[100px] bg-indigo-50 text-indigo-950">
                      មធ្យមភាគប្រចាំឆមាស
                    </th>
                    <th className="w-14 bg-indigo-50 text-indigo-950">ចំណាត់ថ្នាក់</th>
                    <th className="min-w-[100px] bg-emerald-50 text-emerald-950">និទ្ទេស</th>
                    <th className="min-w-[82px] bg-amber-50 text-amber-950">ជាប់/ធ្លាក់</th>
                    <th className="min-w-[116px] bg-amber-50 text-amber-950">ស្ថានភាពសិស្ស</th>
                  </tr>
                </thead>
                <tbody>
                  {computed.rows.map((row, idx) => {
                    const isDropout = row.studentStatus === 'បោះបង់';
                    return (
                      <tr key={row.studentIdKey} className={isDropout ? 'bg-rose-50/60 text-slate-500' : ''}>
                        <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="font-bold text-slate-900 whitespace-nowrap">{row.student.studentName}</td>
                        <td className="text-center">{row.student.gender}</td>
                        {chosenMonths.map((mk, i) => (
                          <td key={`${row.studentIdKey}-${mk}-${i}`} className="text-center tabular-nums">
                            {formatScoreNum(row.monthAvgs[mk])}
                          </td>
                        ))}
                        <td className="text-center font-semibold tabular-nums bg-sky-50/40">
                          {formatScoreNum(row.threeMonthAvg)}
                        </td>
                        <td className="text-center font-semibold tabular-nums bg-sky-50/40">
                          {formatScoreNum(row.semExamAvg)}
                        </td>
                        <td className="text-center font-bold tabular-nums text-indigo-800 bg-indigo-50/40">
                          {formatScoreNum(row.average)}
                        </td>
                        <td className="text-center font-bold tabular-nums">
                          {row.rank !== null ? toKhmerNum(row.rank) : '—'}
                        </td>
                        <td className="text-center font-bold whitespace-nowrap">
                          {formatGradeDisplay(row.letterGrade, row.khmerGrade, gradeScale)}
                        </td>
                        <td className="text-center p-1">
                          <select
                            value={row.passOverride || ''}
                            disabled={isDropout}
                            onChange={(e) =>
                              setPassMap((prev) => ({
                                ...prev,
                                [row.studentIdKey]: e.target.value as '' | HomeroomPassFail,
                              }))
                            }
                            className={`px-1.5 py-1 rounded border text-[11px] font-bold ${
                              row.passFail === 'ជាប់'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : row.passFail === 'ធ្លាក់'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            <option value="">{row.passFail || '--'}</option>
                            <option value="ជាប់">ជាប់</option>
                            <option value="ធ្លាក់">ធ្លាក់</option>
                          </select>
                        </td>
                        <td className="text-center p-1">
                          <select
                            value={row.studentStatus}
                            onChange={(e) =>
                              setStatusMap((prev) => ({
                                ...prev,
                                [row.studentIdKey]: e.target.value as HomeroomStudentStatus,
                              }))
                            }
                            className={`px-1.5 py-1 rounded border text-[11px] font-semibold ${
                              isDropout
                                ? 'border-rose-400 bg-rose-100 text-rose-900'
                                : 'border-slate-300 bg-white text-slate-800'
                            }`}
                          >
                            <option value="រៀនជាក់ស្ដែង">រៀនជាក់ស្ដែង</option>
                            <option value="បោះបង់">បោះបង់</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* VIEW 4: ANNUAL OVERALL                                            */}
      {/* ================================================================= */}
      {examView === 'annual' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-sm text-emerald-950">
                មធ្យមភាគដំណាច់ឆ្នាំសិក្សា {academicYear} — ថ្នាក់ {activeClass}
              </h4>
              <p className="text-[11px] text-slate-600 mt-0.5">
                រូបមន្ត៖ (មធ្យមភាគប្រចាំឆមាសទី១ + មធ្យមភាគប្រចាំឆមាសទី២) ÷ ២
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOfficialPeriod('ANNUAL');
                  setExamView('officialTable');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-700" />
                <span>មើលតារាងផ្លូវការ A4</span>
              </button>
              <button
                type="button"
                disabled={savingSemCfg}
                onClick={handleSaveSemesterConfig}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSemCfg ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកស្ថានភាពប្រចាំឆ្នាំ'}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table text-[11px] w-full">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th className="min-w-[160px]">គោត្តនាម-នាម</th>
                  <th className="w-12">ភេទ</th>
                  <th className="min-w-[100px] bg-sky-50 text-sky-950">មធ្យមភាគឆមាសទី១</th>
                  <th className="min-w-[100px] bg-sky-50 text-sky-950">មធ្យមភាគឆមាសទី២</th>
                  <th className="min-w-[92px] bg-slate-50">សរុប (ឆ១+ឆ២)</th>
                  <th className="min-w-[106px] bg-emerald-50 text-emerald-950">មធ្យមភាគប្រចាំឆ្នាំ</th>
                  <th className="w-14 bg-emerald-50 text-emerald-950">ចំណាត់ថ្នាក់</th>
                  <th className="min-w-[100px] bg-emerald-50 text-emerald-950">និទ្ទេស</th>
                  <th className="min-w-[82px] bg-amber-50 text-amber-950">ជាប់/ធ្លាក់</th>
                  <th className="min-w-[116px] bg-amber-50 text-amber-950">ស្ថានភាពសិស្ស</th>
                </tr>
              </thead>
              <tbody>
                {annualComputed.rows.map((row, idx) => {
                  const isDropout = row.studentStatus === 'បោះបង់';
                  return (
                    <tr key={row.studentIdKey} className={isDropout ? 'bg-rose-50/60 text-slate-500' : ''}>
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="font-bold text-slate-900 whitespace-nowrap">{row.student.studentName}</td>
                      <td className="text-center">{row.student.gender}</td>
                      <td className="text-center font-semibold tabular-nums bg-sky-50/30">
                        {formatScoreNum(row.sem1Avg)}
                      </td>
                      <td className="text-center font-semibold tabular-nums bg-sky-50/30">
                        {formatScoreNum(row.sem2Avg)}
                      </td>
                      <td className="text-center tabular-nums">{formatScoreNum(row.semSum)}</td>
                      <td className="text-center font-bold tabular-nums text-emerald-800 bg-emerald-50/40">
                        {formatScoreNum(row.average)}
                      </td>
                      <td className="text-center font-bold tabular-nums">
                        {row.rank !== null ? toKhmerNum(row.rank) : '—'}
                      </td>
                      <td className="text-center font-bold whitespace-nowrap">
                        {formatGradeDisplay(row.letterGrade, row.khmerGrade, gradeScale)}
                      </td>
                      <td className="text-center p-1">
                        <select
                          value={row.passOverride || ''}
                          disabled={isDropout}
                          onChange={(e) =>
                            setAnnualPassOverrides((prev) => ({
                              ...prev,
                              [row.studentIdKey]: e.target.value as '' | HomeroomPassFail,
                            }))
                          }
                          className={`px-1.5 py-1 rounded border text-[11px] font-bold ${
                            row.passFail === 'ជាប់'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : row.passFail === 'ធ្លាក់'
                              ? 'border-rose-300 bg-rose-50 text-rose-800'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          <option value="">{row.passFail || '--'}</option>
                          <option value="ជាប់">ជាប់</option>
                          <option value="ធ្លាក់">ធ្លាក់</option>
                        </select>
                      </td>
                      <td className="text-center p-1">
                        <select
                          value={row.studentStatus}
                          onChange={(e) =>
                            setAnnualStatuses((prev) => ({
                              ...prev,
                              [row.studentIdKey]: e.target.value as HomeroomStudentStatus,
                            }))
                          }
                          className={`px-1.5 py-1 rounded border text-[11px] font-semibold ${
                            isDropout
                              ? 'border-rose-400 bg-rose-100 text-rose-900'
                              : 'border-slate-300 bg-white text-slate-800'
                          }`}
                        >
                          <option value="រៀនជាក់ស្ដែង">រៀនជាក់ស្ដែង</option>
                          <option value="បោះបង់">បោះបង់</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 5: OFFICIAL PRINTABLE A4 AVERAGE TABLE                       */}
      {/* ================================================================= */}
      {examView === 'officialTable' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-800">ជ្រើសរើសតារាងមធ្យមភាគ៖</span>
              <select
                value={officialPeriod}
                onChange={(e) => setOfficialPeriod(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-bold text-indigo-950"
              >
                <optgroup label="ការធ្វើតេស្តស្តង់ដា / ដើមឆ្នាំ">
                  {TEST_EXAM_PERIODS.map((p) => (
                    <option key={p.key} value={p.key}>
                      តារាងមធ្យមភាគ{p.label} {savedPeriodSet.has(p.key) ? '✓' : ''}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="ប្រចាំខែ">
                  {MONTHLY_EXAM_PERIODS.map((p) => (
                    <option key={p.key} value={p.key}>
                      តារាងមធ្យមភាគ{p.label} {savedPeriodSet.has(p.key) ? '✓' : ''}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="ប្រឡងឆមាស">
                  <option value="SEM1_EXAM">តារាងមធ្យមភាគប្រឡងឆមាសទី១</option>
                  <option value="SEM2_EXAM">តារាងមធ្យមភាគប្រឡងឆមាសទី២</option>
                </optgroup>
                <optgroup label="ប្រចាំឆមាស និង ប្រចាំឆ្នាំ">
                  <option value="SEM1_OVERALL">តារាងមធ្យមភាគប្រចាំឆមាសទី១</option>
                  <option value="SEM2_OVERALL">តារាងមធ្យមភាគប្រចាំឆមាសទី២</option>
                  <option value="ANNUAL_EXAM">តារាងមធ្យមភាគប្រឡងប្រចាំឆ្នាំសិក្សា</option>
                  <option value="ANNUAL">តារាងមធ្យមភាគដំណាច់ឆ្នាំសិក្សា</option>
                </optgroup>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handlePrintSection(
                    officialPrintRef.current,
                    `តារាងមធ្យមភាគ_${activeClass}_${getPeriodShortLabel(officialPeriod)}`,
                    false
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>បោះពុម្ព A4</span>
              </button>
              <ExportActionBar
                onExportExcel={() => {
                  const rows = officialData.rows.map((r: any, i: number) => {
                    const base: Record<string, string | number> = {
                      'ល.រ': i + 1,
                      'គោត្តនាម-នាម': r.student.studentName,
                      ភេទ: r.student.gender,
                      ថ្ងៃខែឆ្នាំកំណើត: r.student.dob || '',
                    };
                    if (officialData.kind === 'entry') {
                      base['ពិន្ទុសរុប'] = r.totalScore ?? '';
                      base['មធ្យមភាគ'] = r.average ?? '';
                    } else if (officialData.kind === 'semOverall') {
                      base['មធ្យមភាគខែទាំង ៣'] = r.threeMonthAvg ?? '';
                      base[`មធ្យមភាគប្រឡងឆមាសទី${officialData.semester === 1 ? '១' : '២'}`] =
                        r.semExamAvg ?? '';
                      base['មធ្យមភាគប្រចាំឆមាស'] = r.average ?? '';
                    } else {
                      base['មធ្យមភាគឆមាសទី១'] = r.sem1Avg ?? '';
                      base['មធ្យមភាគឆមាសទី២'] = r.sem2Avg ?? '';
                      base['មធ្យមភាគប្រចាំឆ្នាំ'] = r.average ?? '';
                    }
                    base['ចំណាត់ថ្នាក់'] = r.rank ?? '';
                    base['និទ្ទេស'] = formatGradeDisplay(r.letterGrade, r.khmerGrade, gradeScale);
                    base['ផ្សេងៗ'] =
                      r.studentStatus === 'បោះបង់'
                        ? 'សិស្សបោះបង់'
                        : `${r.passFail || ''}${r.passFail ? ' / ' : ''}សិស្សជាក់ស្ដែង`;
                    return base;
                  });
                  exportObjectsToExcel(
                    rows,
                    'AverageTable',
                    `តារាងមធ្យមភាគ_${activeClass}_${getPeriodShortLabel(officialPeriod)}_${academicYear}.xlsx`
                  );
                }}
                printRef={officialPrintRef}
                fileName={`តារាងមធ្យមភាគ_${activeClass}_${getPeriodShortLabel(officialPeriod)}`}
                orientation="portrait"
                shareTitle={`តារាងមធ្យមភាគ${getPeriodLabel(officialPeriod)} ថ្នាក់ទី ${activeClass}`}
                shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear}`}
                clearModuleKey="homeroom_exams"
                clearModuleLabel="ពិន្ទុ និងលទ្ធផលប្រឡងសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                compact
              />
            </div>
          </div>

          {/* Official A4 Preview Container */}
          <div
            ref={officialPrintRef}
            className="bg-white rounded-xl border border-slate-300 shadow-xs p-5 md:p-8 max-w-[210mm] mx-auto text-slate-900 space-y-3"
          >
            {/* Official MoEYS Top Center National Header */}
            <div className="text-center leading-relaxed">
              <div className="font-muol text-sm md:text-base font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="font-muol text-xs md:text-sm font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            </div>

            {/* Official Left-Aligned School/Org Hierarchy */}
            <div className="text-left text-xs leading-relaxed font-semibold space-y-0.5">
              <div>
                {formatKhmerOfficialPlaceLine(
                  'មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត',
                  orgInfo.province || ''
                )}
              </div>
              <div>
                {formatKhmerOfficialPlaceLine(
                  'ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក',
                  orgInfo.district || ''
                )}
              </div>
              <div className="font-bold">{orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}</div>
              <div className="font-bold">ថ្នាក់ទី {toKhmerNum(activeClass)}</div>
            </div>

            {/* Centered Report Title */}
            <div className="text-center pt-1 pb-1">
              <h3 className="font-muol text-sm md:text-base font-bold">
                តារាងមធ្យមភាគ{getPeriodLabel(officialPeriod)}
              </h3>
              <div className="text-xs font-semibold text-slate-700 mt-0.5">
                ឆ្នាំសិក្សា {toKhmerNum(academicYear)}
              </div>
            </div>

            {/* Official Table */}
            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="min-w-[140px]">គោត្តនាម-នាម</th>
                    <th className="w-11">ភេទ</th>
                    <th className="w-24">ថ្ងៃខែឆ្នាំកំណើត</th>
                    {officialData.kind === 'entry' && (
                      <>
                        <th className="w-16">ពិន្ទុសរុប</th>
                        <th className="w-16">មធ្យមភាគ</th>
                      </>
                    )}
                    {officialData.kind === 'semOverall' && (
                      <>
                        <th className="w-20">មធ្យមភាគខែទាំង ៣</th>
                        <th className="w-20">
                          ម.ប្រឡងឆមាសទី{officialData.semester === 1 ? '១' : '២'}
                        </th>
                        <th className="w-20">មធ្យមភាគប្រចាំឆមាស</th>
                      </>
                    )}
                    {officialData.kind === 'annual' && (
                      <>
                        <th className="w-20">មធ្យមភាគឆមាសទី១</th>
                        <th className="w-20">មធ្យមភាគឆមាសទី២</th>
                        <th className="w-20">មធ្យមភាគប្រចាំឆ្នាំ</th>
                      </>
                    )}
                    <th className="w-14">ចំណាត់ថ្នាក់</th>
                    <th className="w-20">និទ្ទេស</th>
                    <th className="min-w-[105px]">ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {officialData.rows.map((r: any, idx: number) => {
                    const isDropout = r.studentStatus === 'បោះបង់';
                    return (
                      <tr key={r.studentIdKey}>
                        <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="font-semibold text-left whitespace-nowrap">{r.student.studentName}</td>
                        <td className="text-center">{r.student.gender}</td>
                        <td className="text-center tabular-nums whitespace-nowrap">{r.student.dob || ''}</td>
                        {officialData.kind === 'entry' && (
                          <>
                            <td className="text-center tabular-nums">{formatScoreNum(r.totalScore)}</td>
                            <td className="text-center font-bold tabular-nums">
                              {formatScoreNum(r.average)}
                            </td>
                          </>
                        )}
                        {officialData.kind === 'semOverall' && (
                          <>
                            <td className="text-center tabular-nums">{formatScoreNum(r.threeMonthAvg)}</td>
                            <td className="text-center tabular-nums">{formatScoreNum(r.semExamAvg)}</td>
                            <td className="text-center font-bold tabular-nums">
                              {formatScoreNum(r.average)}
                            </td>
                          </>
                        )}
                        {officialData.kind === 'annual' && (
                          <>
                            <td className="text-center tabular-nums">{formatScoreNum(r.sem1Avg)}</td>
                            <td className="text-center tabular-nums">{formatScoreNum(r.sem2Avg)}</td>
                            <td className="text-center font-bold tabular-nums">
                              {formatScoreNum(r.average)}
                            </td>
                          </>
                        )}
                        <td className="text-center font-bold tabular-nums">
                          {r.rank !== null ? toKhmerNum(r.rank) : '—'}
                        </td>
                        <td className="text-center font-bold whitespace-nowrap">
                          {formatGradeDisplay(r.letterGrade, r.khmerGrade, gradeScale)}
                        </td>
                        <td className="text-center text-[10px] whitespace-nowrap">
                          {isDropout ? (
                            <span className="text-rose-700 font-bold">សិស្សបោះបង់</span>
                          ) : (
                            <span>
                              {r.passFail && (
                                <strong
                                  className={
                                    r.passFail === 'ជាប់' ? 'text-emerald-700' : 'text-rose-700'
                                  }
                                >
                                  {r.passFail}
                                </strong>
                              )}
                              {r.passFail ? ' • ' : ''}
                              សិស្សជាក់ស្ដែង
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Official Summary Line */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-[11px] tabular-nums">
              <div>
                សិស្សក្នុងបញ្ជី៖ <strong>{toKhmerNum(officialStats.total)}</strong> នាក់ (ស្រី{' '}
                <strong>{toKhmerNum(officialStats.totalF)}</strong>)
              </div>
              <div>
                សិស្សរៀនជាក់ស្ដែង៖ <strong>{toKhmerNum(officialStats.active)}</strong> នាក់ (ស្រី{' '}
                <strong>{toKhmerNum(officialStats.activeF)}</strong>)
              </div>
              <div>
                សិស្សជាប់៖ <strong className="text-emerald-700">{toKhmerNum(officialStats.pass)}</strong>{' '}
                (ស្រី {toKhmerNum(officialStats.passF)}) • ធ្លាក់៖{' '}
                <strong className="text-rose-700">{toKhmerNum(officialStats.fail)}</strong>
              </div>
              <div>
                សិស្សបោះបង់៖ <strong className="text-rose-700">{toKhmerNum(officialStats.dropout)}</strong>{' '}
                នាក់ (ស្រី {toKhmerNum(officialStats.dropoutF)})
              </div>
            </div>

            {/* Official Signature Footer */}
            <div className="grid grid-cols-2 gap-6 pt-5 text-xs leading-relaxed">
              <div className="text-center space-y-1">
                <div className="mt-5">បានឃើញ និងឯកភាព</div>
                <div className="font-bold">នាយកសាលា</div>
              </div>
              <div className="text-center space-y-0.5">
                <div>{dt.lunarLine}</div>
                <div>{dt.solarLine}</div>
                <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់</div>
                <div className="pt-10 font-bold">{user.nameKh}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 6: OFFICIAL HONOR ROLL (តារាងកិត្តិយស TOP 5)                  */}
      {/* ================================================================= */}
      {examView === 'honorRoll' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-amber-950">ជ្រើសរើសសម័យប្រឡង៖</span>
              <select
                value={honorPeriod}
                onChange={(e) => setHonorPeriod(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white font-bold text-slate-900"
              >
                {ALL_REPORT_PERIODS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <select
                value={honorTopN}
                onChange={(e) => setHonorTopN(Number(e.target.value) || 5)}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white font-semibold"
              >
                <option value={5}>ចំណាត់ថ្នាក់លេខ ១ ដល់ ៥</option>
                <option value={3}>ចំណាត់ថ្នាក់លេខ ១ ដល់ ៣</option>
                <option value={10}>ចំណាត់ថ្នាក់លេខ ១ ដល់ ១០</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handlePrintSection(
                    honorPrintRef.current,
                    `តារាងកិត្តិយស_${activeClass}_${getPeriodShortLabel(honorPeriod)}`,
                    false
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>បោះពុម្ពតារាងកិត្តិយស</span>
              </button>
              <ExportActionBar
                printRef={honorPrintRef}
                fileName={`តារាងកិត្តិយស_${activeClass}_${getPeriodShortLabel(honorPeriod)}`}
                orientation="portrait"
                shareTitle={`តារាងកិត្តិយស ${getPeriodLabel(honorPeriod)} ថ្នាក់ទី ${activeClass}`}
                shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear}`}
                compact
              />
            </div>
          </div>

          {/* Printable Official Honor Roll A4 Frame */}
          <div
            ref={honorPrintRef}
            className="bg-white rounded-xl border-2 border-amber-600 p-6 md:p-8 max-w-[210mm] mx-auto text-slate-900 space-y-4"
          >
            {/* Top Center National Motto */}
            <div className="text-center leading-relaxed">
              <div className="font-muol text-sm md:text-base font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="font-muol text-xs md:text-sm font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            </div>

            {/* Left Org Header */}
            <div className="text-left text-xs leading-relaxed font-semibold space-y-0.5">
              <div>
                {formatKhmerOfficialPlaceLine(
                  'មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត',
                  orgInfo.province || ''
                )}
              </div>
              <div>
                {formatKhmerOfficialPlaceLine(
                  'ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក',
                  orgInfo.district || ''
                )}
              </div>
              <div className="font-bold">{orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}</div>
              <div className="font-bold">ថ្នាក់ទី {toKhmerNum(activeClass)}</div>
            </div>

            {/* Honor Roll Banner Title */}
            <div className="text-center py-2 border-y-2 border-amber-500/60 bg-amber-50/60 rounded-lg">
              <div className="font-muol text-lg md:text-xl font-bold text-amber-800">
                តារាងកិត្តិយស
              </div>
              <div className="text-xs md:text-sm font-bold text-slate-800 mt-1">
                {getPeriodLabel(honorPeriod)} • ឆ្នាំសិក្សា {toKhmerNum(academicYear)}
              </div>
            </div>

            {honorTopStudents.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                មិនទាន់មានទិន្នន័យពិន្ទុសម្រាប់ {getPeriodLabel(honorPeriod)} ថ្នាក់ {activeClass} ទេ
              </div>
            ) : (
              <div className="space-y-4 pt-2">
                {/* Rank 1 Featured Center Card */}
                {honorTopStudents[0] && (
                  <div className="flex justify-center">
                    <div className="w-60 rounded-xl border-2 border-amber-500 bg-amber-50/60 p-4 text-center space-y-1.5">
                      <div className="font-muol text-sm font-bold text-amber-800">
                        ចំណាត់ថ្នាក់លេខ {toKhmerNum(honorTopStudents[0].rank || 1)}
                      </div>
                      <div className="w-20 h-20 mx-auto rounded-full border-2 border-amber-500 bg-white overflow-hidden flex items-center justify-center">
                        {honorTopStudents[0].student.profile?.photo ? (
                          <img
                            src={honorTopStudents[0].student.profile.photo}
                            alt={honorTopStudents[0].student.studentName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Trophy className="w-9 h-9 text-amber-500" />
                        )}
                      </div>
                      <div className="font-bold text-sm text-slate-900">
                        {honorTopStudents[0].student.studentName}
                      </div>
                      <div className="text-xs text-slate-600 tabular-nums">
                        មធ្យមភាគ៖{' '}
                        <strong className="text-amber-800">
                          {formatKhmerScore(honorTopStudents[0].average)}
                        </strong>
                      </div>
                      <div className="text-[11px] font-bold text-emerald-700">
                        និទ្ទេស៖{' '}
                        {formatGradeDisplay(
                          honorTopStudents[0].letterGrade as any,
                          honorTopStudents[0].khmerGrade as any,
                          gradeScale
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Ranks 2..N Grid */}
                {honorTopStudents.length > 1 && (
                  <div className="grid grid-cols-2 gap-4 max-w-xl mx-auto">
                    {honorTopStudents.slice(1).map((item, idx) => (
                      <div
                        key={item.student.id}
                        className="rounded-xl border border-amber-400/80 bg-slate-50/70 p-3.5 text-center space-y-1"
                      >
                        <div className="font-muol text-xs font-bold text-amber-800">
                          ចំណាត់ថ្នាក់លេខ {toKhmerNum(item.rank || idx + 2)}
                        </div>
                        <div className="w-16 h-16 mx-auto rounded-full border border-amber-400 bg-white overflow-hidden flex items-center justify-center">
                          {item.student.profile?.photo ? (
                            <img
                              src={item.student.profile.photo}
                              alt={item.student.studentName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Award className="w-7 h-7 text-amber-600" />
                          )}
                        </div>
                        <div className="font-bold text-xs text-slate-900">
                          {item.student.studentName}
                        </div>
                        <div className="text-[11px] text-slate-600 tabular-nums">
                          មធ្យមភាគ៖{' '}
                          <strong className="text-slate-900">{formatKhmerScore(item.average)}</strong>
                        </div>
                        <div className="text-[11px] font-bold text-emerald-700">
                          និទ្ទេស៖{' '}
                          {formatGradeDisplay(
                            item.letterGrade as any,
                            item.khmerGrade as any,
                            gradeScale
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Official Signature Footer */}
            <div className="grid grid-cols-2 gap-6 pt-6 text-xs leading-relaxed">
              <div className="text-center space-y-1">
                <div className="mt-5">បានឃើញ និងឯកភាព</div>
                <div className="font-bold">នាយកសាលា</div>
              </div>
              <div className="text-center space-y-0.5">
                <div>{dt.lunarLine}</div>
                <div>{dt.solarLine}</div>
                <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់</div>
                <div className="pt-10 font-bold">{user.nameKh}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
