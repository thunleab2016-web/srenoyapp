import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Calculator,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  HomeroomClassReportEntry,
  HomeroomManualGradeCounts,
  HomeroomManualPeriodGradeEntry,
  HomeroomManualSubjectRow,
  HomeroomPromotionReason,
  HomeroomPromotionStatus,
  HomeroomReportDropoutEntry,
  HomeroomReportMovementRow,
  HomeroomReportPromotionEntry,
  HomeroomReportTransferEntry,
  OrgInfo,
  StudentRecord,
} from '../types';
import { exportAoAToExcel, exportObjectsToExcel, readExcelFileToObjects } from '../utils/export';
import {
  ALL_REPORT_PERIODS,
  computeMovementRowDerived,
  DROPOUT_MONTH_OPTIONS,
  DROPOUT_REASON_OPTIONS,
  extractStudentVillage,
  FALLBACK_EXAM_SUBJECTS,
  formatDropoutReasonDisplay,
  formatKhmerOfficialPlaceLine,
  getPeriodLabel,
  getPeriodShortLabel,
  LETTER_GRADES,
  makeEmptyGradeCounts,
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
import { getKhmerFormattedDates, isFemStr, normalizeClassCode, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { HomeroomSubjectMatrixTable } from './HomeroomSubjectMatrixTable';
import { useUi } from './UiFeedback';

export type ReportSubTab =
  | 'overallGrades'
  | 'subjectGrades'
  | 'dropouts'
  | 'transfers'
  | 'promotionsAndMovement';

interface HomeroomManualReportsPanelProps {
  orgInfo: OrgInfo;
  academicYear: string;
  activeTab: ReportSubTab;
  reportPeriod: string;
  activeClass: string;
  targetClasses: string[];
  studentsByClass: Map<string, StudentRecord[]>;
  reportsByClass: Record<string, HomeroomClassReportEntry>;
  saving: boolean;
  timetableSubjectsByClass?: Record<string, string[]>;
  onSaveReport: (
    className: string,
    partial: Partial<HomeroomClassReportEntry>,
    immediate?: boolean
  ) => Promise<void>;
  onPrefillFromAuto: (className: string, scope: ReportSubTab) => Promise<void>;
}

const emptyGradeEntry = (): HomeroomManualPeriodGradeEntry => ({
  totalStudents: 0,
  femaleStudents: 0,
  activeStudents: 0,
  activeFemale: 0,
  passTotal: 0,
  passFemale: 0,
  failTotal: 0,
  failFemale: 0,
  dropoutTotal: 0,
  dropoutFemale: 0,
  counts: makeEmptyGradeCounts(),
});

const emptyMovementRow = (className: string): HomeroomReportMovementRow => ({
  className,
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
});

function parseIntCell(val: unknown): number {
  const n = Math.floor(Number(String(val ?? '').replace(/[^\d.-]/g, '')));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function getGradeColNum(row: Record<string, string>, keys: string[]): number {
  for (const k of keys) {
    if (row[k] !== undefined && row[k] !== '') return parseIntCell(row[k]);
  }
  return 0;
}

export const HomeroomManualReportsPanel: React.FC<HomeroomManualReportsPanelProps> = ({
  orgInfo,
  academicYear,
  activeTab,
  reportPeriod,
  activeClass,
  targetClasses,
  studentsByClass,
  reportsByClass,
  saving,
  timetableSubjectsByClass,
  onSaveReport,
  onPrefillFromAuto,
}) => {
  const { notify } = useUi();
  const [newSubjectName, setNewSubjectName] = useState('');
  const [selectedTimetableSubject, setSelectedTimetableSubject] = useState('');
  const [removedSubjectsByKey, setRemovedSubjectsByKey] = useState<Record<string, string[]>>({});

  const overallWrapRef = useRef<HTMLDivElement | null>(null);
  const subjectWrapRef = useRef<HTMLDivElement | null>(null);
  const dropoutWrapRef = useRef<HTMLDivElement | null>(null);
  const transferWrapRef = useRef<HTMLDivElement | null>(null);
  const movementWrapRef = useRef<HTMLDivElement | null>(null);
  const promotionWrapRef = useRef<HTMLDivElement | null>(null);

  const normActiveClass = normalizeClassCode(activeClass);
  const activeReport = reportsByClass[normActiveClass];
  const classStudents = studentsByClass.get(normActiveClass) || [];
  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
  const periodSubjectKey = `${normActiveClass}__${reportPeriod}`;

  const classTimetableSubjects = useMemo(() => {
    const list = timetableSubjectsByClass?.[normActiveClass] || [];
    return list.filter((s) => Boolean(s && s.trim() && !/^(រដ្ឋបាល|ប្រចាំការ|សម្អាត|គ្មាន)$/i.test(s.trim())));
  }, [timetableSubjectsByClass, normActiveClass]);

  const allTimetableSubjects = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const pushUnique = (raw: string) => {
      const s = String(raw || '').trim();
      if (!s || /^(រដ្ឋបាល|ប្រចាំការ|សម្អាត|គ្មាន)$/i.test(s)) return;
      if (!seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    };
    for (const s of classTimetableSubjects) pushUnique(s);
    for (const list of Object.values(timetableSubjectsByClass || {})) {
      for (const s of list || []) pushUnique(s);
    }
    for (const s of FALLBACK_EXAM_SUBJECTS) pushUnique(s);
    return out;
  }, [classTimetableSubjects, timetableSubjectsByClass]);

  // -------------------------------------------------------------------------
  // 1. OVERALL ABCDEF GRADE DISTRIBUTION (Editable per class & period)
  // -------------------------------------------------------------------------
  const overallClassesToShow = useMemo(
    () => sortClassNamesByGrade(targetClasses.length > 0 ? targetClasses : activeClass ? [activeClass] : []),
    [targetClasses, activeClass]
  );

  const getOverallEntry = (cls: string): HomeroomManualPeriodGradeEntry => {
    const rep = reportsByClass[normalizeClassCode(cls)];
    return rep?.manualOverallGrades?.[reportPeriod] || emptyGradeEntry();
  };

  const updateOverallField = (
    cls: string,
    patch: Partial<HomeroomManualPeriodGradeEntry>,
    bucket?: { letter: (typeof LETTER_GRADES)[number]; field: 't' | 'f'; val: number }
  ) => {
    const norm = normalizeClassCode(cls);
    const rep = reportsByClass[norm];
    const current = rep?.manualOverallGrades?.[reportPeriod] || emptyGradeEntry();
    const nextCounts: HomeroomManualGradeCounts = {
      A: { ...current.counts.A },
      B: { ...current.counts.B },
      C: { ...current.counts.C },
      D: { ...current.counts.D },
      E: { ...current.counts.E },
      F: { ...current.counts.F },
    };
    if (bucket) {
      nextCounts[bucket.letter][bucket.field] = Math.max(0, bucket.val);
    }
    const nextEntry: HomeroomManualPeriodGradeEntry = {
      ...current,
      ...patch,
      counts: nextCounts,
    };
    void onSaveReport(cls, {
      manualOverallGrades: {
        ...(rep?.manualOverallGrades || {}),
        [reportPeriod]: nextEntry,
      },
    });
  };

  interface ManualOverallTierRow {
    key: string;
    clsName?: string;
    label: string;
    tier: ReportTier;
    entry: HomeroomManualPeriodGradeEntry;
  }

  const overallTieredRows = useMemo(() => {
    const makeEmpty = (
      key: string,
      label: string,
      tier: ReportTier,
      clsName?: string
    ): ManualOverallTierRow => ({
      key,
      clsName,
      label,
      tier,
      entry: emptyGradeEntry(),
    });
    const addInto = (target: ManualOverallTierRow, src: ManualOverallTierRow) => {
      target.entry.totalStudents += src.entry.totalStudents;
      target.entry.femaleStudents += src.entry.femaleStudents;
      target.entry.activeStudents += src.entry.activeStudents;
      target.entry.activeFemale += src.entry.activeFemale;
      target.entry.passTotal += src.entry.passTotal;
      target.entry.passFemale += src.entry.passFemale;
      target.entry.failTotal += src.entry.failTotal;
      target.entry.failFemale += src.entry.failFemale;
      target.entry.dropoutTotal += src.entry.dropoutTotal;
      target.entry.dropoutFemale += src.entry.dropoutFemale;
      for (const g of LETTER_GRADES) {
        target.entry.counts[g].t += src.entry.counts[g].t;
        target.entry.counts[g].f += src.entry.counts[g].f;
      }
    };
    const classItems: ManualOverallTierRow[] = overallClassesToShow.map((cls) => ({
      key: `man-cls-${cls}`,
      clsName: cls,
      label: `ថ្នាក់ទី ${cls}`,
      tier: 'class',
      entry: getOverallEntry(cls),
    }));
    return buildTieredClassRows(classItems, makeEmpty, addInto, {
      showGradeSubtotals: true,
    });
  }, [overallClassesToShow, reportsByClass, reportPeriod]);

  const handleExportOverallExcel = () => {
    const rows = overallClassesToShow.map((cls) => {
      const e = getOverallEntry(cls);
      return {
        ថ្នាក់ទី: cls,
        ក្នុងបញ្ជី_សរុប: e.totalStudents,
        ក្នុងបញ្ជី_ស្រី: e.femaleStudents,
        ជាក់ស្ដែង_សរុប: e.activeStudents,
        ជាក់ស្ដែង_ស្រី: e.activeFemale,
        A_សរុប: e.counts.A.t,
        A_ស្រី: e.counts.A.f,
        B_សរុប: e.counts.B.t,
        B_ស្រី: e.counts.B.f,
        C_សរុប: e.counts.C.t,
        C_ស្រី: e.counts.C.f,
        D_សរុប: e.counts.D.t,
        D_ស្រី: e.counts.D.f,
        E_សរុប: e.counts.E.t,
        E_ស្រី: e.counts.E.f,
        F_សរុប: e.counts.F.t,
        F_ស្រី: e.counts.F.f,
        ជាប់_សរុប: e.passTotal,
        ជាប់_ស្រី: e.passFemale,
        ធ្លាក់_សរុប: e.failTotal,
        ធ្លាក់_ស្រី: e.failFemale,
        បោះបង់_សរុប: e.dropoutTotal,
        បោះបង់_ស្រី: e.dropoutFemale,
      };
    });
    exportObjectsToExcel(
      rows,
      'ManualGrades',
      `បញ្ចូលនិទ្ទេសរួម_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`
    );
  };

  const handleImportOverallExcel = async (file: File) => {
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    let updated = 0;
    for (const row of objs) {
      const clsRaw = (row['ថ្នាក់ទី'] || row['ថ្នាក់'] || row['className'] || activeClass).trim();
      if (!clsRaw) continue;
      const norm = normalizeClassCode(clsRaw);
      const rep = reportsByClass[norm];
      const entry: HomeroomManualPeriodGradeEntry = {
        totalStudents: getGradeColNum(row, ['ក្នុងបញ្ជី_សរុប', 'សិស្សក្នុងបញ្ជី', 'total']),
        femaleStudents: getGradeColNum(row, ['ក្នុងបញ្ជី_ស្រី', 'សិស្សស្រី']),
        activeStudents: getGradeColNum(row, ['ជាក់ស្ដែង_សរុប', 'ជាក់ស្ដែង']),
        activeFemale: getGradeColNum(row, ['ជាក់ស្ដែង_ស្រី']),
        passTotal: getGradeColNum(row, ['ជាប់_សរុប', 'ជាប់']),
        passFemale: getGradeColNum(row, ['ជាប់_ស្រី']),
        failTotal: getGradeColNum(row, ['ធ្លាក់_សរុប', 'ធ្លាក់']),
        failFemale: getGradeColNum(row, ['ធ្លាក់_ស្រី']),
        dropoutTotal: getGradeColNum(row, ['បោះបង់_សរុប', 'បោះបង់']),
        dropoutFemale: getGradeColNum(row, ['បោះបង់_ស្រី']),
        counts: {
          A: { t: getGradeColNum(row, ['A_សរុប', 'A']), f: getGradeColNum(row, ['A_ស្រី']) },
          B: { t: getGradeColNum(row, ['B_សរុប', 'B']), f: getGradeColNum(row, ['B_ស្រី']) },
          C: { t: getGradeColNum(row, ['C_សរុប', 'C']), f: getGradeColNum(row, ['C_ស្រី']) },
          D: { t: getGradeColNum(row, ['D_សរុប', 'D']), f: getGradeColNum(row, ['D_ស្រី']) },
          E: { t: getGradeColNum(row, ['E_សរុប', 'E']), f: getGradeColNum(row, ['E_ស្រី']) },
          F: { t: getGradeColNum(row, ['F_សរុប', 'F']), f: getGradeColNum(row, ['F_ស្រី']) },
        },
      };
      await onSaveReport(clsRaw, {
        manualOverallGrades: {
          ...(rep?.manualOverallGrades || {}),
          [reportPeriod]: entry,
        },
      });
      updated++;
    }
    notify(`បាននាំចូលទិន្នន័យនិទ្ទេសរួម ${updated} ថ្នាក់ជោគជ័យ!`, 'success');
  };

  // -------------------------------------------------------------------------
  // 2. SUBJECT ABCDEF GRADE DISTRIBUTION (Editable per activeClass & period)
  // -------------------------------------------------------------------------
  const subjectRows: HomeroomManualSubjectRow[] = useMemo(() => {
    const saved = activeReport?.manualSubjectGrades?.[reportPeriod] || [];
    const removedSet = new Set(removedSubjectsByKey[periodSubjectKey] || []);
    const merged: HomeroomManualSubjectRow[] = [...saved];
    const existingNames = new Set(saved.map((r) => r.subject.trim()));
    for (const subj of allTimetableSubjects) {
      if (!existingNames.has(subj) && !removedSet.has(subj)) {
        existingNames.add(subj);
        merged.push({
          subject: subj,
          totalStudents: 0,
          femaleStudents: 0,
          counts: makeEmptyGradeCounts(),
        });
      }
    }
    return merged;
  }, [activeReport, reportPeriod, allTimetableSubjects, removedSubjectsByKey, periodSubjectKey]);

  const subjectTotals = useMemo(() => {
    const counts = makeEmptyGradeCounts();
    let totalStudents = 0;
    let femaleStudents = 0;
    for (const r of subjectRows) {
      totalStudents += r.totalStudents;
      femaleStudents += r.femaleStudents;
      for (const g of LETTER_GRADES) {
        counts[g].t += r.counts[g].t;
        counts[g].f += r.counts[g].f;
      }
    }
    return { totalStudents, femaleStudents, counts };
  }, [subjectRows]);

  const manualSubjectsMatrixSummary = useMemo(() => {
    if (overallClassesToShow.length <= 1) return null;
    return computeSchoolSubjectsSummary({
      classes: overallClassesToShow,
      studentsByClass,
      exams: [],
      semesterConfigs: [],
      reportsByClass,
      timetableSubjectsByClass,
      periodKey: reportPeriod,
      sourceMode: 'MANUAL',
    });
  }, [overallClassesToShow, studentsByClass, reportsByClass, timetableSubjectsByClass, reportPeriod]);

  const manualSubjectsMatrixRows = useMemo(() => {
    if (!manualSubjectsMatrixSummary) return [];
    return manualSubjectsMatrixSummary.getAllSubjectsMatrixTieredRows({
      showGradeSubtotals: true,
    });
  }, [manualSubjectsMatrixSummary]);

  const saveSubjectRows = (nextRows: HomeroomManualSubjectRow[], immediate = false) => {
    if (!activeClass) return;
    void onSaveReport(
      activeClass,
      {
        manualSubjectGrades: {
          ...(activeReport?.manualSubjectGrades || {}),
          [reportPeriod]: nextRows,
        },
      },
      immediate
    );
  };

  const handleAddSubjectByName = (rawName: string) => {
    const name = rawName.trim();
    if (!name) return;
    setRemovedSubjectsByKey((prev) => ({
      ...prev,
      [periodSubjectKey]: (prev[periodSubjectKey] || []).filter((s) => s !== name),
    }));
    if (subjectRows.some((s) => s.subject.trim() === name)) {
      notify(`មុខវិជ្ជា «${name}» មាននៅក្នុងតារាងរួចហើយ!`, 'warning');
      return;
    }
    saveSubjectRows(
      [
        ...subjectRows,
        { subject: name, totalStudents: 0, femaleStudents: 0, counts: makeEmptyGradeCounts() },
      ],
      true
    );
  };

  const handleLoadAllTimetableSubjects = () => {
    setRemovedSubjectsByKey((prev) => {
      const copy = { ...prev };
      delete copy[periodSubjectKey];
      return copy;
    });
    const saved = activeReport?.manualSubjectGrades?.[reportPeriod] || [];
    const merged: HomeroomManualSubjectRow[] = [...saved];
    const existing = new Set(merged.map((r) => r.subject.trim()));
    for (const subj of allTimetableSubjects) {
      if (!existing.has(subj)) {
        existing.add(subj);
        merged.push({
          subject: subj,
          totalStudents: 0,
          femaleStudents: 0,
          counts: makeEmptyGradeCounts(),
        });
      }
    }
    saveSubjectRows(merged, true);
    notify(`បានបង្ហាញមុខវិជ្ជាទាំងអស់ពីកាលវិភាគ (${merged.length} មុខវិជ្ជា)!`, 'success');
  };

  const handleExportSubjectExcel = () => {
    const rows = subjectRows.map((r, idx) => ({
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
      `បញ្ចូលនិទ្ទេសមុខវិជ្ជា_${activeClass}_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`
    );
  };

  const handleImportSubjectExcel = async (file: File) => {
    if (!activeClass) return;
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    const parsed: HomeroomManualSubjectRow[] = objs
      .map((row) => ({
        subject: (row['មុខវិជ្ជា'] || row['subject'] || '').trim(),
        totalStudents: getGradeColNum(row, ['សិស្សសរុប', 'សរុប', 'totalStudents']),
        femaleStudents: getGradeColNum(row, ['ស្រីសរុប', 'ស្រី', 'femaleStudents']),
        counts: {
          A: { t: getGradeColNum(row, ['A_សរុប', 'A']), f: getGradeColNum(row, ['A_ស្រី']) },
          B: { t: getGradeColNum(row, ['B_សរុប', 'B']), f: getGradeColNum(row, ['B_ស្រី']) },
          C: { t: getGradeColNum(row, ['C_សរុប', 'C']), f: getGradeColNum(row, ['C_ស្រី']) },
          D: { t: getGradeColNum(row, ['D_សរុប', 'D']), f: getGradeColNum(row, ['D_ស្រី']) },
          E: { t: getGradeColNum(row, ['E_សរុប', 'E']), f: getGradeColNum(row, ['E_ស្រី']) },
          F: { t: getGradeColNum(row, ['F_សរុប', 'F']), f: getGradeColNum(row, ['F_ស្រី']) },
        },
      }))
      .filter((r) => Boolean(r.subject));
    if (parsed.length === 0) {
      notify('រកមិនឃើញជួរមុខវិជ្ជានៅក្នុងឯកសារ Excel ទេ!', 'warning');
      return;
    }
    saveSubjectRows(parsed);
    notify(`បាននាំចូលនិទ្ទេសមុខវិជ្ជា ${parsed.length} មុខវិជ្ជាជោគជ័យ!`, 'success');
  };

  // -------------------------------------------------------------------------
  // 3. DROPOUTS LIST (Manual Entry + Student Picker + Export/Import)
  // -------------------------------------------------------------------------
  const dropoutRows: HomeroomReportDropoutEntry[] = activeReport?.manualDropouts || [];

  const saveDropouts = (nextRows: HomeroomReportDropoutEntry[], immediate = false) => {
    if (!activeClass) return;
    void onSaveReport(activeClass, { manualDropouts: nextRows }, immediate);
  };

  const handleAddDropoutRow = () => {
    const next: HomeroomReportDropoutEntry = {
      id: `MDROP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: '',
      studentName: '',
      gender: 'ប្រុស',
      dob: '',
      className: activeClass,
      reason: 'ជួយការងារឪពុកម្ដាយ',
      reasonDetail: '',
      village: '',
      semester: 'ឆមាសទី១',
      month: 'វិច្ឆិកា',
      contactedGuardian: '',
      guardianNote: '',
    };
    saveDropouts([...dropoutRows, next], true);
  };

  const handleExportDropoutExcel = () => {
    const rows = dropoutRows.map((d, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: d.studentId || '',
      ឈ្មោះសិស្ស: d.studentName,
      ភេទ: d.gender,
      ថ្ងៃខែឆ្នាំកំណើត: d.dob,
      ថ្នាក់ទី: d.className || activeClass,
      មកពីភូមិ: d.village,
      មូលហេតុបោះបង់: d.reason,
      បញ្ជាក់មូលហេតុបន្ថែម: d.reasonDetail || '',
      បោះបង់អំឡុង: d.semester,
      បោះបង់អំឡុងខែ: d.month,
      បានទាក់ទងអាណាព្យាបាល: d.contactedGuardian || '',
      កំណត់សម្គាល់: d.guardianNote || '',
    }));
    exportObjectsToExcel(
      rows,
      'ManualDropouts',
      `បញ្ជីសិស្សបោះបង់_${activeClass}_${academicYear}.xlsx`
    );
  };

  const handleImportDropoutExcel = async (file: File) => {
    if (!activeClass) return;
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    const parsed: HomeroomReportDropoutEntry[] = objs
      .map((r, i) => ({
        id: `MDROP-IMP-${Date.now()}-${i}`,
        studentId: r['អត្តលេខ'] || '',
        studentName: (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim(),
        gender: (r['ភេទ'] || 'ប្រុស').trim(),
        dob: (r['ថ្ងៃខែឆ្នាំកំណើត'] || '').trim(),
        className: (r['ថ្នាក់ទី'] || activeClass).trim(),
        village: (r['មកពីភូមិ'] || r['ភូមិ'] || '').trim(),
        reason: (r['មូលហេតុបោះបង់'] || r['មូលហេតុ'] || 'ផ្សេងៗ').trim(),
        reasonDetail: (r['បញ្ជាក់មូលហេតុបន្ថែម'] || '').trim(),
        semester:
          r['បោះបង់អំឡុង'] === 'ឆមាសទី២' ? ('ឆមាសទី២' as const) : ('ឆមាសទី១' as const),
        month: (r['បោះបង់អំឡុងខែ'] || '').trim(),
        contactedGuardian: (r['បានទាក់ទងអាណាព្យាបាល'] || '') as HomeroomReportDropoutEntry['contactedGuardian'],
        guardianNote: (r['កំណត់សម្គាល់'] || '').trim(),
      }))
      .filter((r) => Boolean(r.studentName));
    if (parsed.length === 0) {
      notify('រកមិនឃើញឈ្មោះសិស្សក្នុងឯកសារ Excel ទេ!', 'warning');
      return;
    }
    saveDropouts(parsed);
    notify(`បាននាំចូលបញ្ជីសិស្សបោះបង់ ${parsed.length} នាក់ជោគជ័យ!`, 'success');
  };

  // -------------------------------------------------------------------------
  // 4. TRANSFERS LIST (Manual Entry + Student Picker + Export/Import)
  // -------------------------------------------------------------------------
  const transferRows: HomeroomReportTransferEntry[] = activeReport?.manualTransfers || [];

  const saveTransfers = (nextRows: HomeroomReportTransferEntry[], immediate = false) => {
    if (!activeClass) return;
    void onSaveReport(activeClass, { manualTransfers: nextRows }, immediate);
  };

  const handleAddTransferRow = () => {
    const next: HomeroomReportTransferEntry = {
      id: `MTR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: '',
      studentName: '',
      gender: 'ប្រុស',
      dob: '',
      className: activeClass,
      transferType: 'ផ្ទេរចូល',
      semester: 'ឆមាសទី១',
      fromToPlace: '',
      reason: '',
      note: '',
    };
    saveTransfers([...transferRows, next], true);
  };

  const handleExportTransferExcel = () => {
    const rows = transferRows.map((t, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: t.studentId || '',
      ឈ្មោះសិស្ស: t.studentName,
      ភេទ: t.gender,
      ថ្ងៃខែឆ្នាំកំណើត: t.dob,
      ថ្នាក់ទី: t.className || activeClass,
      ប្រភេទផ្ទេរ: t.transferType,
      អំឡុង: t.semester,
      'មកពី / ទៅ': t.fromToPlace || '',
      មូលហេតុផ្ទេរ: t.reason || '',
      ផ្សេងៗ: t.note || '',
    }));
    exportObjectsToExcel(
      rows,
      'ManualTransfers',
      `បញ្ជីសិស្សផ្ទេរ_${activeClass}_${academicYear}.xlsx`
    );
  };

  const handleImportTransferExcel = async (file: File) => {
    if (!activeClass) return;
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    const parsed: HomeroomReportTransferEntry[] = objs
      .map((r, i) => ({
        id: `MTR-IMP-${Date.now()}-${i}`,
        studentId: r['អត្តលេខ'] || '',
        studentName: (r['ឈ្មោះសិស្ស'] || r['គោត្តនាម-នាម'] || r['ឈ្មោះ'] || '').trim(),
        gender: (r['ភេទ'] || 'ប្រុស').trim(),
        dob: (r['ថ្ងៃខែឆ្នាំកំណើត'] || '').trim(),
        className: (r['ថ្នាក់ទី'] || activeClass).trim(),
        transferType:
          (r['ប្រភេទផ្ទេរ'] || r['ផ្ទេរចេញ/ចូល'] || '').includes('ចូល')
            ? ('ផ្ទេរចូល' as const)
            : ('ផ្ទេរចេញ' as const),
        semester:
          r['អំឡុង'] === 'ឆមាសទី២' ? ('ឆមាសទី២' as const) : ('ឆមាសទី១' as const),
        fromToPlace: (r['មកពី / ទៅ'] || r['មកពី/ទៅ'] || '').trim(),
        reason: (r['មូលហេតុផ្ទេរ'] || r['មូលហេតុ'] || '').trim(),
        note: (r['ផ្សេងៗ'] || '').trim(),
      }))
      .filter((r) => Boolean(r.studentName));
    if (parsed.length === 0) {
      notify('រកមិនឃើញឈ្មោះសិស្សផ្ទេរក្នុងឯកសារ Excel ទេ!', 'warning');
      return;
    }
    saveTransfers(parsed);
    notify(`បាននាំចូលបញ្ជីសិស្សផ្ទេរ ${parsed.length} នាក់ជោគជ័យ!`, 'success');
  };

  // -------------------------------------------------------------------------
  // 5A. ANNUAL MOVEMENT TABLE (Manual Entry + Sync from Tabs 3/4 + Export/Import)
  // -------------------------------------------------------------------------
  const movementRow: HomeroomReportMovementRow =
    activeReport?.manualMovement || emptyMovementRow(activeClass);
  const movementDerived = computeMovementRowDerived(movementRow);

  const saveMovementRow = (nextRow: HomeroomReportMovementRow) => {
    if (!activeClass) return;
    void onSaveReport(activeClass, { manualMovement: nextRow });
  };

  const syncMovementFromLists = () => {
    const drop1 = dropoutRows.filter((d) => d.semester !== 'ឆមាសទី២');
    const drop2 = dropoutRows.filter((d) => d.semester === 'ឆមាសទី២');
    const in1 = transferRows.filter((t) => t.transferType === 'ផ្ទេរចូល' && t.semester !== 'ឆមាសទី២');
    const out1 = transferRows.filter((t) => t.transferType === 'ផ្ទេរចេញ' && t.semester !== 'ឆមាសទី២');
    const in2 = transferRows.filter((t) => t.transferType === 'ផ្ទេរចូល' && t.semester === 'ឆមាសទី២');
    const out2 = transferRows.filter((t) => t.transferType === 'ផ្ទេរចេញ' && t.semester === 'ឆមាសទី២');

    const countTF = (list: Array<{ gender: string }>) => ({
      t: list.length,
      f: list.filter((x) => isFemStr(x.gender)).length,
    });

    const d1 = countTF(drop1);
    const d2 = countTF(drop2);
    const i1 = countTF(in1);
    const o1 = countTF(out1);
    const i2 = countTF(in2);
    const o2 = countTF(out2);

    saveMovementRow({
      ...movementRow,
      className: activeClass,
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
    });
    notify('បានគណនាតារាងចលនាសិស្សពីបញ្ជីបោះបង់ និងផ្ទេរចេញ/ចូលរួចរាល់!', 'success');
  };

  const handleExportMovementExcel = () => {
    const d = computeMovementRowDerived(movementRow);
    exportObjectsToExcel(
      [
        {
          ថ្នាក់ទី: activeClass,
          ដើមឆ្នាំ_សរុប: movementRow.startTotal,
          ដើមឆ្នាំ_ស្រី: movementRow.startFemale,
          បោះបង់ឆ១_សរុប: movementRow.dropSem1Total,
          បោះបង់ឆ១_ស្រី: movementRow.dropSem1Female,
          ផ្ទេរចូលឆ១_សរុប: movementRow.inSem1Total,
          ផ្ទេរចូលឆ១_ស្រី: movementRow.inSem1Female,
          ផ្ទេរចេញឆ១_សរុប: movementRow.outSem1Total,
          ផ្ទេរចេញឆ១_ស្រី: movementRow.outSem1Female,
          នៅសល់ឆ១_សរុប: d.remSem1Total,
          នៅសល់ឆ១_ស្រី: d.remSem1Female,
          បោះបង់ឆ២_សរុប: movementRow.dropSem2Total,
          បោះបង់ឆ២_ស្រី: movementRow.dropSem2Female,
          ផ្ទេរចូលឆ២_សរុប: movementRow.inSem2Total,
          ផ្ទេរចូលឆ២_ស្រី: movementRow.inSem2Female,
          ផ្ទេរចេញឆ២_សរុប: movementRow.outSem2Total,
          ផ្ទេរចេញឆ២_ស្រី: movementRow.outSem2Female,
          ដំណាច់ឆ្នាំ_សរុប: d.endTotal,
          ដំណាច់ឆ្នាំ_ស្រី: d.endFemale,
        },
      ],
      'ManualMovement',
      `ចលនាសិស្សប្រចាំឆ្នាំ_${activeClass}_${academicYear}.xlsx`
    );
  };

  const handleImportMovementExcel = async (file: File) => {
    if (!activeClass) return;
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
    const row = objs[0];
    saveMovementRow({
      className: activeClass,
      startTotal: getGradeColNum(row, ['ដើមឆ្នាំ_សរុប', 'ដើមឆ្នាំ']),
      startFemale: getGradeColNum(row, ['ដើមឆ្នាំ_ស្រី']),
      dropSem1Total: getGradeColNum(row, ['បោះបង់ឆ១_សរុប', 'បោះបង់ឆ១']),
      dropSem1Female: getGradeColNum(row, ['បោះបង់ឆ១_ស្រី']),
      inSem1Total: getGradeColNum(row, ['ផ្ទេរចូលឆ១_សរុប', 'ផ្ទេរចូលឆ១']),
      inSem1Female: getGradeColNum(row, ['ផ្ទេរចូលឆ១_ស្រី']),
      outSem1Total: getGradeColNum(row, ['ផ្ទេរចេញឆ១_សរុប', 'ផ្ទេរចេញឆ១']),
      outSem1Female: getGradeColNum(row, ['ផ្ទេរចេញឆ១_ស្រី']),
      dropSem2Total: getGradeColNum(row, ['បោះបង់ឆ២_សរុប', 'បោះបង់ឆ២']),
      dropSem2Female: getGradeColNum(row, ['បោះបង់ឆ២_ស្រី']),
      inSem2Total: getGradeColNum(row, ['ផ្ទេរចូលឆ២_សរុប', 'ផ្ទេរចូលឆ២']),
      inSem2Female: getGradeColNum(row, ['ផ្ទេរចូលឆ២_ស្រី']),
      outSem2Total: getGradeColNum(row, ['ផ្ទេរចេញឆ២_សរុប', 'ផ្ទេរចេញឆ២']),
      outSem2Female: getGradeColNum(row, ['ផ្ទេរចេញឆ២_ស្រី']),
    });
    notify(`បាននាំចូលតារាងចលនាសិស្សថ្នាក់ ${activeClass} ជោគជ័យ!`, 'success');
  };

  // -------------------------------------------------------------------------
  // 5B. PROMOTION / RE-EXAM / REPEAT ROSTER (Manual Entry)
  // -------------------------------------------------------------------------
  const promotionRows: HomeroomReportPromotionEntry[] = activeReport?.manualPromotions || [];

  const savePromotions = (nextRows: HomeroomReportPromotionEntry[], immediate = false) => {
    if (!activeClass) return;
    void onSaveReport(activeClass, { manualPromotions: nextRows }, immediate);
  };

  const handleAddPromotionRow = () => {
    const next: HomeroomReportPromotionEntry = {
      id: `MPROM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      studentId: '',
      studentName: '',
      gender: 'ប្រុស',
      dob: '',
      className: activeClass,
      annualAverage: '',
      annualAbsences: '0',
      annualStatus: 'ឡើងថ្នាក់',
      reason: '',
      reasonDetail: '',
      note: '',
    };
    savePromotions([...promotionRows, next], true);
  };

  const handleExportPromotionExcel = () => {
    const rows = promotionRows.map((p, i) => ({
      'ល.រ': i + 1,
      អត្តលេខ: p.studentId || '',
      ឈ្មោះសិស្ស: p.studentName,
      ភេទ: p.gender,
      ថ្ងៃខែឆ្នាំកំណើត: p.dob,
      ថ្នាក់ទី: p.className || activeClass,
      មធ្យមភាគប្រចាំឆ្នាំ: p.annualAverage,
      អវត្តមានប្រចាំឆ្នាំ: p.annualAbsences,
      ស្ថានភាពប្រចាំឆ្នាំ: p.annualStatus,
      មូលហេតុ: p.annualStatus === 'ឡើងថ្នាក់' ? '' : p.reason || '',
      បញ្ជាក់មូលហេតុបន្ថែម: p.annualStatus === 'ឡើងថ្នាក់' ? '' : p.reasonDetail || '',
      ផ្សេងៗ: p.note || '',
    }));
    exportObjectsToExcel(
      rows,
      'ManualPromotions',
      `បញ្ជីសិស្សឡើងថ្នាក់_ត្រួតថ្នាក់_${activeClass}_${academicYear}.xlsx`
    );
  };

  const handleImportPromotionExcel = async (file: File) => {
    if (!activeClass) return;
    const objs = await readExcelFileToObjects(file);
    if (objs.length === 0) {
      notify('ឯកសារ Excel មិនមានទិន្នន័យទេ!', 'warning');
      return;
    }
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
          className: (r['ថ្នាក់ទី'] || activeClass).trim(),
          annualAverage: String(r['មធ្យមភាគប្រចាំឆ្នាំ'] || '').trim(),
          annualAbsences: String(r['អវត្តមានប្រចាំឆ្នាំ'] || '0').trim(),
          annualStatus,
          reason: (annualStatus === 'ឡើងថ្នាក់' ? '' : (r['មូលហេតុ'] || '')) as HomeroomPromotionReason,
          reasonDetail: annualStatus === 'ឡើងថ្នាក់' ? '' : String(r['បញ្ជាក់មូលហេតុបន្ថែម'] || '').trim(),
          note: String(r['ផ្សេងៗ'] || '').trim(),
        };
      })
      .filter((r) => Boolean(r.studentName));
    if (parsed.length === 0) {
      notify('រកមិនឃើញឈ្មោះសិស្សក្នុងឯកសារ Excel ទេ!', 'warning');
      return;
    }
    savePromotions(parsed);
    notify(`បាននាំចូលបញ្ជីសិស្សឡើងថ្នាក់/ត្រួតថ្នាក់ ${parsed.length} នាក់ជោគជ័យ!`, 'success');
  };

  if (!activeClass) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-slate-500">
        មិនទាន់មានថ្នាក់ទីត្រូវបានជ្រើសរើសសម្រាប់បញ្ចូលរបាយការណ៍ទេ។
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ================================================================= */}
      {/* TAB 1: OVERALL ABCDEF GRADE DISTRIBUTION (MANUAL)                 */}
      {/* ================================================================= */}
      {activeTab === 'overallGrades' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-emerald-950">
                បញ្ចូលរបាយការណ៍និទ្ទេស ABCDEF រួម ({getPeriodLabel(reportPeriod)})
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => onPrefillFromAuto(activeClass, 'overallGrades')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                ទាញទិន្នន័យបឋមពីការប្រឡង
              </button>
            </div>
            <ExportActionBar
              onExportExcel={handleExportOverallExcel}
              onImportExcelFile={handleImportOverallExcel}
              showPrint
              showPng
              printRef={overallWrapRef}
              fileName={`បញ្ចូលនិទ្ទេសរួម_${activeClass}_${getPeriodShortLabel(reportPeriod)}`}
              orientation="landscape"
              shareTitle={`របាយការណ៍និទ្ទេស ABCDEF រួម ${getPeriodLabel(reportPeriod)}`}
              shareText={`${orgInfo.orgName} • ថ្នាក់ទី ${activeClass} • ឆ្នាំសិក្សា ${academicYear}`}
              compact
            />
          </div>

          <div ref={overallWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="text-center space-y-0.5">
              <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="text-left text-[11px] font-semibold pt-1">
                <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                <div className="font-bold">{orgInfo.orgName}</div>
              </div>
              <h4 className="font-muol text-sm font-bold pt-1">
                តារាងបញ្ចូលចំនួនសិស្សតាមនិទ្ទេស ABCDEF រួម {getPeriodLabel(reportPeriod)}
              </h4>
              <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
            </div>

            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th rowSpan={2} className="min-w-[95px]">ថ្នាក់ទី</th>
                    <th colSpan={2}>ក្នុងបញ្ជី</th>
                    <th colSpan={2}>ជាក់ស្ដែង</th>
                    {LETTER_GRADES.map((g) => (
                      <th key={g} colSpan={2}>និទ្ទេស {g}</th>
                    ))}
                    <th colSpan={2} className="bg-emerald-50 text-emerald-950">ជាប់</th>
                    <th colSpan={2} className="bg-rose-50 text-rose-950">ធ្លាក់</th>
                    <th colSpan={2} className="bg-amber-50 text-amber-950">បោះបង់</th>
                  </tr>
                  <tr>
                    <th>សរុប</th>
                    <th>ស្រី</th>
                    <th>សរុប</th>
                    <th>ស្រី</th>
                    {LETTER_GRADES.map((g) => (
                      <React.Fragment key={g}>
                        <th>សរុប</th>
                        <th>ស្រី</th>
                      </React.Fragment>
                    ))}
                    <th className="bg-emerald-50">សរុប</th>
                    <th className="bg-emerald-50">ស្រី</th>
                    <th className="bg-rose-50">សរុប</th>
                    <th className="bg-rose-50">ស្រី</th>
                    <th className="bg-amber-50">សរុប</th>
                    <th className="bg-amber-50">ស្រី</th>
                  </tr>
                </thead>
                <tbody>
                  {overallTieredRows.map((row) => {
                    const e = row.entry;
                    if (row.tier !== 'class' || !row.clsName) {
                      const tierBg =
                        row.tier === 'grand'
                          ? 'bg-indigo-100 font-bold text-indigo-950'
                          : row.tier === 'level79'
                          ? 'bg-emerald-50 font-bold text-emerald-950'
                          : row.tier === 'level1012'
                          ? 'bg-sky-50 font-bold text-sky-950'
                          : 'bg-slate-100 font-bold text-slate-900';
                      return (
                        <tr key={row.key} className={tierBg}>
                          <td className="text-left px-2 whitespace-nowrap">{row.label}</td>
                          <td className="text-center tabular-nums">{toKhmerNum(e.totalStudents)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.femaleStudents)}</td>
                          <td className="text-center tabular-nums">{toKhmerNum(e.activeStudents)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.activeFemale)}</td>
                          {LETTER_GRADES.map((g) => (
                            <React.Fragment key={g}>
                              <td className="text-center tabular-nums">{toKhmerNum(e.counts[g].t)}</td>
                              <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.counts[g].f)}</td>
                            </React.Fragment>
                          ))}
                          <td className="text-center tabular-nums text-emerald-800">{toKhmerNum(e.passTotal)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.passFemale)}</td>
                          <td className="text-center tabular-nums text-rose-800">{toKhmerNum(e.failTotal)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.failFemale)}</td>
                          <td className="text-center tabular-nums text-amber-900">{toKhmerNum(e.dropoutTotal)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(e.dropoutFemale)}</td>
                        </tr>
                      );
                    }
                    const cls = row.clsName;
                    const numInput = (val: number, onChange: (n: number) => void, tint = '') => (
                      <input
                        type="number"
                        min={0}
                        value={val}
                        onChange={(ev) => onChange(Math.max(0, parseInt(ev.target.value || '0', 10) || 0))}
                        className={`w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0 print:bg-transparent ${tint}`}
                      />
                    );
                    return (
                      <tr key={row.key}>
                        <td className="font-bold text-center whitespace-nowrap">{row.label}</td>
                        <td className="text-center">{numInput(e.totalStudents, (n) => updateOverallField(cls, { totalStudents: n }))}</td>
                        <td className="text-center">{numInput(e.femaleStudents, (n) => updateOverallField(cls, { femaleStudents: n }), 'text-rose-700')}</td>
                        <td className="text-center">{numInput(e.activeStudents, (n) => updateOverallField(cls, { activeStudents: n }))}</td>
                        <td className="text-center">{numInput(e.activeFemale, (n) => updateOverallField(cls, { activeFemale: n }), 'text-rose-700')}</td>
                        {LETTER_GRADES.map((g) => (
                          <React.Fragment key={g}>
                            <td className="text-center">
                              {numInput(e.counts[g].t, (n) =>
                                updateOverallField(cls, {}, { letter: g, field: 't', val: n })
                              )}
                            </td>
                            <td className="text-center">
                              {numInput(
                                e.counts[g].f,
                                (n) => updateOverallField(cls, {}, { letter: g, field: 'f', val: n }),
                                'text-rose-700'
                              )}
                            </td>
                          </React.Fragment>
                        ))}
                        <td className="text-center bg-emerald-50/40">{numInput(e.passTotal, (n) => updateOverallField(cls, { passTotal: n }), 'text-emerald-800 font-bold')}</td>
                        <td className="text-center bg-emerald-50/40">{numInput(e.passFemale, (n) => updateOverallField(cls, { passFemale: n }), 'text-rose-700')}</td>
                        <td className="text-center bg-rose-50/40">{numInput(e.failTotal, (n) => updateOverallField(cls, { failTotal: n }), 'text-rose-800 font-bold')}</td>
                        <td className="text-center bg-rose-50/40">{numInput(e.failFemale, (n) => updateOverallField(cls, { failFemale: n }), 'text-rose-700')}</td>
                        <td className="text-center bg-amber-50/40">{numInput(e.dropoutTotal, (n) => updateOverallField(cls, { dropoutTotal: n }), 'text-amber-900 font-bold')}</td>
                        <td className="text-center bg-amber-50/40">{numInput(e.dropoutFemale, (n) => updateOverallField(cls, { dropoutFemale: n }), 'text-rose-700')}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px]">
              <div className="text-center min-w-[230px] space-y-0.5">
                <div>{dt.lunarLine}</div>
                <div>{dt.solarLine}</div>
                <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: SUBJECT ABCDEF GRADE DISTRIBUTION (MANUAL)                 */}
      {/* ================================================================= */}
      {activeTab === 'subjectGrades' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-indigo-950">
                បញ្ចូលនិទ្ទេសមុខវិជ្ជា ABCDEF • ថ្នាក់ទី {activeClass} ({getPeriodLabel(reportPeriod)})
              </span>
              <button
                type="button"
                disabled={saving}
                onClick={() => onPrefillFromAuto(activeClass, 'subjectGrades')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-300 font-bold"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                ទាញទិន្នន័យបឋមពីការប្រឡង
              </button>
            </div>
            <ExportActionBar
              onExportExcel={handleExportSubjectExcel}
              onImportExcelFile={handleImportSubjectExcel}
              showPrint
              showPng
              printRef={subjectWrapRef}
              fileName={`បញ្ចូលនិទ្ទេសមុខវិជ្ជា_${activeClass}_${getPeriodShortLabel(reportPeriod)}`}
              orientation="landscape"
              shareTitle={`របាយការណ៍និទ្ទេសមុខវិជ្ជា ABCDEF ថ្នាក់ទី ${activeClass}`}
              shareText={`${getPeriodLabel(reportPeriod)} • ឆ្នាំសិក្សា ${academicYear}`}
              compact
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden rounded-xl border border-slate-200 bg-white p-2.5">
            <select
              value={selectedTimetableSubject}
              onChange={(e) => {
                const picked = e.target.value;
                setSelectedTimetableSubject(picked);
                if (picked) {
                  handleAddSubjectByName(picked);
                  setSelectedTimetableSubject('');
                }
              }}
              className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-indigo-50/40 text-xs font-semibold text-indigo-950 min-w-[230px]"
            >
              <option value="">-- ជ្រើសមុខវិជ្ជាពីកាលវិភាគ ({toKhmerNum(allTimetableSubjects.length)}) --</option>
              {allTimetableSubjects.map((subj) => {
                const inClassTt = classTimetableSubjects.includes(subj);
                const alreadyInTable = subjectRows.some((r) => r.subject.trim() === subj);
                return (
                  <option key={subj} value={subj}>
                    {subj}
                    {inClassTt ? ' (កាលវិភាគថ្នាក់)' : ' (កាលវិភាគ/ស្តង់ដារ)'}
                    {alreadyInTable ? ' — មានក្នុងតារាង' : ''}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              onClick={handleLoadAllTimetableSubjects}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              បង្ហាញមុខវិជ្ជាទាំងអស់ពីកាលវិភាគ
            </button>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newSubjectName}
                onChange={(e) => setNewSubjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubjectByName(newSubjectName);
                    setNewSubjectName('');
                  }
                }}
                placeholder="ឬវាយឈ្មោះមុខវិជ្ជាថ្មី..."
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-48"
              />
              <button
                type="button"
                onClick={() => {
                  handleAddSubjectByName(newSubjectName);
                  setNewSubjectName('');
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                បន្ថែមមុខវិជ្ជា
              </button>
            </div>
          </div>

          <div ref={subjectWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="text-center space-y-0.5">
              <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="text-left text-[11px] font-semibold pt-1">
                <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                <div className="font-bold">{orgInfo.orgName}</div>
              </div>
              <h4 className="font-muol text-sm font-bold pt-1">
                តារាងចំនួនសិស្សតាមនិទ្ទេសមុខវិជ្ជា ABCDEF • ថ្នាក់ទី {activeClass} ({getPeriodLabel(reportPeriod)})
              </h4>
              <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
            </div>

            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th rowSpan={2} className="w-10">ល.រ</th>
                    <th rowSpan={2} className="min-w-[140px]">មុខវិជ្ជា</th>
                    <th colSpan={2}>សិស្សប្រឡង</th>
                    {LETTER_GRADES.map((g) => (
                      <th key={g} colSpan={2}>និទ្ទេស {g}</th>
                    ))}
                    <th rowSpan={2} className="w-12 print:hidden">លុប</th>
                  </tr>
                  <tr>
                    <th>សរុប</th>
                    <th>ស្រី</th>
                    {LETTER_GRADES.map((g) => (
                      <React.Fragment key={g}>
                        <th>សរុប</th>
                        <th>ស្រី</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {subjectRows.map((row, idx) => {
                    const updateRow = (updater: (r: HomeroomManualSubjectRow) => HomeroomManualSubjectRow) => {
                      const next = subjectRows.map((item, i) => (i === idx ? updater(item) : item));
                      saveSubjectRows(next);
                    };
                    return (
                      <tr key={`${row.subject}-${idx}`}>
                        <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="font-bold whitespace-nowrap">{row.subject}</td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0}
                            value={row.totalStudents}
                            onChange={(e) =>
                              updateRow((r) => ({ ...r, totalStudents: Math.max(0, parseInt(e.target.value || '0', 10) || 0) }))
                            }
                            className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0"
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="number"
                            min={0}
                            value={row.femaleStudents}
                            onChange={(e) =>
                              updateRow((r) => ({ ...r, femaleStudents: Math.max(0, parseInt(e.target.value || '0', 10) || 0) }))
                            }
                            className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] text-rose-700 tabular-nums print:border-0"
                          />
                        </td>
                        {LETTER_GRADES.map((g) => (
                          <React.Fragment key={g}>
                            <td className="text-center">
                              <input
                                type="number"
                                min={0}
                                value={row.counts[g].t}
                                onChange={(e) => {
                                  const v = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
                                  updateRow((r) => ({
                                    ...r,
                                    counts: { ...r.counts, [g]: { ...r.counts[g], t: v } },
                                  }));
                                }}
                                className="w-10 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0"
                              />
                            </td>
                            <td className="text-center">
                              <input
                                type="number"
                                min={0}
                                value={row.counts[g].f}
                                onChange={(e) => {
                                  const v = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
                                  updateRow((r) => ({
                                    ...r,
                                    counts: { ...r.counts, [g]: { ...r.counts[g], f: v } },
                                  }));
                                }}
                                className="w-10 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] text-rose-700 tabular-nums print:border-0"
                              />
                            </td>
                          </React.Fragment>
                        ))}
                        <td className="text-center print:hidden">
                          <button
                            type="button"
                            onClick={() => {
                              setRemovedSubjectsByKey((prev) => ({
                                ...prev,
                                [periodSubjectKey]: Array.from(
                                  new Set([...(prev[periodSubjectKey] || []), row.subject.trim()])
                                ),
                              }));
                              saveSubjectRows(subjectRows.filter((_, i) => i !== idx), true);
                            }}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            title="លុបមុខវិជ្ជា"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {subjectRows.length > 0 && (
                    <tr className="bg-indigo-50/70 font-bold">
                      <td className="text-center" colSpan={2}>សរុបរួម ({toKhmerNum(subjectRows.length)} មុខវិជ្ជា)</td>
                      <td className="text-center tabular-nums">{toKhmerNum(subjectTotals.totalStudents)}</td>
                      <td className="text-center tabular-nums text-rose-700">{toKhmerNum(subjectTotals.femaleStudents)}</td>
                      {LETTER_GRADES.map((g) => (
                        <React.Fragment key={g}>
                          <td className="text-center tabular-nums">{toKhmerNum(subjectTotals.counts[g].t)}</td>
                          <td className="text-center tabular-nums text-rose-700">{toKhmerNum(subjectTotals.counts[g].f)}</td>
                        </React.Fragment>
                      ))}
                      <td className="print:hidden" />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {overallClassesToShow.length > 1 &&
            manualSubjectsMatrixSummary &&
            manualSubjectsMatrixSummary.subjectNames.length > 0 && (
              <div className="bg-white rounded-xl border border-indigo-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h5 className="font-bold text-xs sm:text-sm text-indigo-950">
                      តារាងសរុបនិទ្ទេសមុខវិជ្ជា ABCDEF គ្រប់ថ្នាក់ (តាមថ្នាក់ • កម្រិតថ្នាក់នីមួយៗ • ៧-៩ • ១០-១២ • សរុបរួម)
                    </h5>
                    <div className="text-[11px] text-slate-600">
                      សរុបដោយស្វ័យប្រវត្តិពីទិន្នន័យដែលបានបញ្ចូលតាមថ្នាក់នីមួយៗ ({getPeriodLabel(reportPeriod)})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const matAoA = buildAllSubjectsMatrixSheetAoA(
                        manualSubjectsMatrixRows,
                        manualSubjectsMatrixSummary.subjectNames
                      );
                      exportAoAToExcel(
                        matAoA.aoa,
                        'ManualSubjectMatrix',
                        `តារាងសរុបនិទ្ទេសមុខវិជ្ជា_គ្រប់ថ្នាក់_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`,
                        { merges: matAoA.merges }
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold print:hidden"
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" />
                    នាំចេញតារាងរួម (Excel)
                  </button>
                </div>
                <HomeroomSubjectMatrixTable
                  rows={manualSubjectsMatrixRows}
                  subjectNames={manualSubjectsMatrixSummary.subjectNames}
                />
              </div>
            )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: DROPOUTS LIST (MANUAL ENTRY)                               */}
      {/* ================================================================= */}
      {activeTab === 'dropouts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/40 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-rose-950">
                បញ្ចូលបញ្ជីឈ្មោះសិស្សបោះបង់ការសិក្សា • ថ្នាក់ទី {activeClass} ({toKhmerNum(dropoutRows.length)} នាក់)
              </span>
              <button
                type="button"
                onClick={handleAddDropoutRow}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                បន្ថែមសិស្សបោះបង់
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onPrefillFromAuto(activeClass, 'dropouts')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 font-bold"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                ទាញពីព័ត៌មានសិស្ស
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await onSaveReport(activeClass, { manualDropouts: dropoutRows }, true);
                  notify('បានរក្សាទុកបញ្ជីសិស្សបោះបង់ជោគជ័យ!', 'success');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
              >
                <Save className="w-3.5 h-3.5" />
                រក្សាទុក
              </button>
            </div>

            <ExportActionBar
              onExportExcel={handleExportDropoutExcel}
              onImportExcelFile={handleImportDropoutExcel}
              showPrint
              showPng
              printRef={dropoutWrapRef}
              fileName={`បញ្ចូលសិស្សបោះបង់_${activeClass}_${academicYear}`}
              orientation="landscape"
              shareTitle={`បញ្ជីឈ្មោះសិស្សបោះបង់ការសិក្សា ថ្នាក់ទី ${activeClass}`}
              shareText={`សរុប ${dropoutRows.length} នាក់ • ឆ្នាំសិក្សា ${academicYear}`}
              compact
            />
          </div>

          <div ref={dropoutWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="text-center space-y-0.5">
              <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="text-left text-[11px] font-semibold pt-1">
                <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
                <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
                <div className="font-bold">{orgInfo.orgName}</div>
              </div>
              <h4 className="font-muol text-sm font-bold pt-1">
                បញ្ជីឈ្មោះសិស្សបោះបង់ការសិក្សា • ថ្នាក់ទី {activeClass}
              </h4>
              <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
            </div>

            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="min-w-[170px]">ឈ្មោះសិស្ស</th>
                    <th className="w-16">ភេទ</th>
                    <th className="w-28">ថ្ងៃខែឆ្នាំកំណើត</th>
                    <th className="w-20">ថ្នាក់ទី</th>
                    <th className="min-w-[115px]">មកពីភូមិ</th>
                    <th className="min-w-[190px]">មូលហេតុបោះបង់</th>
                    <th className="w-28">បោះបង់អំឡុង</th>
                    <th className="w-24">ខែ</th>
                    <th className="min-w-[140px]">ទាក់ទងអាណាព្យាបាល</th>
                    <th className="w-10 print:hidden">លុប</th>
                  </tr>
                </thead>
                <tbody>
                  {dropoutRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="text-center py-6 text-slate-400">
                        មិនទាន់មានទិន្នន័យសិស្សបោះបង់ទេ — ចុច «បន្ថែមសិស្សបោះបង់» ឬ «នាំចូល Excel»
                      </td>
                    </tr>
                  ) : (
                    dropoutRows.map((row, idx) => {
                      const optDef = DROPOUT_REASON_OPTIONS.find((o) => o.value === row.reason);
                      const updateRow = (patch: Partial<HomeroomReportDropoutEntry>) => {
                        saveDropouts(dropoutRows.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
                      };
                      return (
                        <tr key={row.id}>
                          <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                          <td>
                            <div className="space-y-1 print:hidden">
                              <select
                                value={row.studentId || ''}
                                onChange={(e) => {
                                  const sid = e.target.value;
                                  const picked = classStudents.find(
                                    (s) => (s.id || s.studentId) === sid
                                  );
                                  if (picked) {
                                    updateRow({
                                      studentId: picked.id || picked.studentId,
                                      studentName: picked.studentName,
                                      gender: picked.gender || 'ប្រុស',
                                      dob: picked.dob || '',
                                      className: picked.className || activeClass,
                                      village: extractStudentVillage(picked) || row.village,
                                    });
                                  }
                                }}
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] bg-slate-50"
                              >
                                <option value="">-- ជ្រើសពីបញ្ជីសិស្ស --</option>
                                {classStudents.map((s) => (
                                  <option key={s.id || s.studentId} value={s.id || s.studentId}>
                                    {s.studentName} ({s.gender})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={row.studentName}
                                onChange={(e) => updateRow({ studentName: e.target.value })}
                                placeholder="ឬវាយឈ្មោះសិស្ស..."
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] font-bold"
                              />
                            </div>
                            <span className="hidden print:inline font-bold">{row.studentName}</span>
                          </td>
                          <td className="text-center">
                            <select
                              value={row.gender}
                              onChange={(e) => updateRow({ gender: e.target.value })}
                              className="w-full px-1 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            >
                              <option value="ប្រុស">ប្រុស</option>
                              <option value="ស្រី">ស្រី</option>
                            </select>
                            <span className="hidden print:inline">{row.gender}</span>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.dob}
                              onChange={(e) => updateRow({ dob: e.target.value })}
                              placeholder="DD/MM/YYYY"
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] text-center tabular-nums print:hidden"
                            />
                            <span className="hidden print:inline">{row.dob || '—'}</span>
                          </td>
                          <td className="text-center font-bold">{row.className || activeClass}</td>
                          <td>
                            <input
                              type="text"
                              value={row.village}
                              onChange={(e) => updateRow({ village: e.target.value })}
                              placeholder="ភូមិ..."
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            />
                            <span className="hidden print:inline">{row.village || '—'}</span>
                          </td>
                          <td>
                            <div className="space-y-1 print:hidden">
                              <select
                                value={row.reason}
                                onChange={(e) => updateRow({ reason: e.target.value })}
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
                                  value={row.reasonDetail || ''}
                                  onChange={(e) => updateRow({ reasonDetail: e.target.value })}
                                  placeholder={optDef.detailPlaceholder || 'បញ្ជាក់បន្ថែម...'}
                                  className="w-full px-1.5 py-1 border border-rose-200 rounded text-[11px]"
                                />
                              )}
                            </div>
                            <span className="hidden print:inline">
                              {formatDropoutReasonDisplay(row.reason, row.reasonDetail)}
                            </span>
                          </td>
                          <td>
                            <select
                              value={row.semester}
                              onChange={(e) =>
                                updateRow({
                                  semester: e.target.value as HomeroomReportDropoutEntry['semester'],
                                })
                              }
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            >
                              <option value="">-- ជ្រើស --</option>
                              <option value="ឆមាសទី១">ឆមាសទី១</option>
                              <option value="ឆមាសទី២">ឆមាសទី២</option>
                            </select>
                            <span className="hidden print:inline">{row.semester || '—'}</span>
                          </td>
                          <td>
                            <select
                              value={row.month}
                              onChange={(e) => updateRow({ month: e.target.value })}
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            >
                              <option value="">-- ខែ --</option>
                              {DROPOUT_MONTH_OPTIONS.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                            <span className="hidden print:inline">{row.month || '—'}</span>
                          </td>
                          <td>
                            <select
                              value={row.contactedGuardian || ''}
                              onChange={(e) =>
                                updateRow({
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
                            <span className="hidden print:inline">{row.contactedGuardian || '—'}</span>
                          </td>
                          <td className="text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => saveDropouts(dropoutRows.filter((_, i) => i !== idx))}
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                              title="លុបជួរនេះ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
                <div className="font-bold mt-1">គ្រូបន្ទុកថ្នាក់</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: TRANSFERS IN / OUT (MANUAL ENTRY)                          */}
      {/* ================================================================= */}
      {activeTab === 'transfers' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-sky-950">
                បញ្ចូលបញ្ជីឈ្មោះសិស្សផ្ទេរចេញ / ផ្ទេរចូល • ថ្នាក់ទី {activeClass} ({toKhmerNum(transferRows.length)} នាក់)
              </span>
              <button
                type="button"
                onClick={handleAddTransferRow}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                បន្ថែមសិស្សផ្ទេរ
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => onPrefillFromAuto(activeClass, 'transfers')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-300 font-bold"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                ទាញពីព័ត៌មានសិស្ស
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await onSaveReport(activeClass, { manualTransfers: transferRows }, true);
                  notify('បានរក្សាទុកបញ្ជីសិស្សផ្ទេរជោគជ័យ!', 'success');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
              >
                <Save className="w-3.5 h-3.5" />
                រក្សាទុក
              </button>
            </div>

            <ExportActionBar
              onExportExcel={handleExportTransferExcel}
              onImportExcelFile={handleImportTransferExcel}
              showPrint
              showPng
              printRef={transferWrapRef}
              fileName={`បញ្ចូលសិស្សផ្ទេរ_${activeClass}_${academicYear}`}
              orientation="landscape"
              shareTitle={`បញ្ជីឈ្មោះសិស្សផ្ទេរចេញ/ផ្ទេរចូល ថ្នាក់ទី ${activeClass}`}
              shareText={`សរុប ${transferRows.length} នាក់ • ឆ្នាំសិក្សា ${academicYear}`}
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
                បញ្ជីឈ្មោះសិស្សផ្ទេរចេញ / ផ្ទេរចូល • ថ្នាក់ទី {activeClass}
              </h4>
              <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
            </div>

            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th className="w-9">ល.រ</th>
                    <th className="min-w-[165px]">ឈ្មោះសិស្ស</th>
                    <th className="w-16">ភេទ</th>
                    <th className="w-28">ថ្ងៃខែឆ្នាំកំណើត</th>
                    <th className="w-16">ថ្នាក់ទី</th>
                    <th className="w-28">ផ្ទេរចេញ / ចូល</th>
                    <th className="w-28">អំឡុង</th>
                    <th className="min-w-[140px]">មកពី / ទៅ</th>
                    <th className="min-w-[140px]">មូលហេតុផ្ទេរ</th>
                    <th className="min-w-[110px]">ផ្សេងៗ</th>
                    <th className="w-10 print:hidden">លុប</th>
                  </tr>
                </thead>
                <tbody>
                  {transferRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="text-center py-6 text-slate-400">
                        មិនទាន់មានទិន្នន័យសិស្សផ្ទេរទេ — ចុច «បន្ថែមសិស្សផ្ទេរ» ឬ «នាំចូល Excel»
                      </td>
                    </tr>
                  ) : (
                    transferRows.map((row, idx) => {
                      const updateRow = (patch: Partial<HomeroomReportTransferEntry>) => {
                        saveTransfers(transferRows.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
                      };
                      return (
                        <tr key={row.id}>
                          <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                          <td>
                            <div className="space-y-1 print:hidden">
                              <select
                                value={row.studentId || ''}
                                onChange={(e) => {
                                  const sid = e.target.value;
                                  const picked = classStudents.find((s) => (s.id || s.studentId) === sid);
                                  if (picked) {
                                    updateRow({
                                      studentId: picked.id || picked.studentId,
                                      studentName: picked.studentName,
                                      gender: picked.gender || 'ប្រុស',
                                      dob: picked.dob || '',
                                      className: picked.className || activeClass,
                                    });
                                  }
                                }}
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] bg-slate-50"
                              >
                                <option value="">-- ជ្រើសពីបញ្ជីសិស្ស --</option>
                                {classStudents.map((s) => (
                                  <option key={s.id || s.studentId} value={s.id || s.studentId}>
                                    {s.studentName} ({s.gender})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={row.studentName}
                                onChange={(e) => updateRow({ studentName: e.target.value })}
                                placeholder="ឬវាយឈ្មោះ..."
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] font-bold"
                              />
                            </div>
                            <span className="hidden print:inline font-bold">{row.studentName}</span>
                          </td>
                          <td className="text-center">
                            <select
                              value={row.gender}
                              onChange={(e) => updateRow({ gender: e.target.value })}
                              className="w-full px-1 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            >
                              <option value="ប្រុស">ប្រុស</option>
                              <option value="ស្រី">ស្រី</option>
                            </select>
                            <span className="hidden print:inline">{row.gender}</span>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.dob}
                              onChange={(e) => updateRow({ dob: e.target.value })}
                              placeholder="DD/MM/YYYY"
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] text-center tabular-nums print:hidden"
                            />
                            <span className="hidden print:inline">{row.dob || '—'}</span>
                          </td>
                          <td className="text-center font-bold">{row.className || activeClass}</td>
                          <td>
                            <select
                              value={row.transferType}
                              onChange={(e) =>
                                updateRow({ transferType: e.target.value as 'ផ្ទេរចូល' | 'ផ្ទេរចេញ' })
                              }
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] font-bold print:hidden"
                            >
                              <option value="ផ្ទេរចូល">ផ្ទេរចូល</option>
                              <option value="ផ្ទេរចេញ">ផ្ទេរចេញ</option>
                            </select>
                            <span className="hidden print:inline font-bold">{row.transferType}</span>
                          </td>
                          <td>
                            <select
                              value={row.semester}
                              onChange={(e) =>
                                updateRow({ semester: e.target.value as HomeroomReportTransferEntry['semester'] })
                              }
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            >
                              <option value="">-- ជ្រើស --</option>
                              <option value="ឆមាសទី១">ឆមាសទី១</option>
                              <option value="ឆមាសទី២">ឆមាសទី២</option>
                            </select>
                            <span className="hidden print:inline">{row.semester || '—'}</span>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.fromToPlace || ''}
                              onChange={(e) => updateRow({ fromToPlace: e.target.value })}
                              placeholder="ឈ្មោះសាលា/ខេត្ត..."
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            />
                            <span className="hidden print:inline">{row.fromToPlace || '—'}</span>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.reason || ''}
                              onChange={(e) => updateRow({ reason: e.target.value })}
                              placeholder="មូលហេតុផ្ទេរ..."
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            />
                            <span className="hidden print:inline">{row.reason || '—'}</span>
                          </td>
                          <td>
                            <input
                              type="text"
                              value={row.note || ''}
                              onChange={(e) => updateRow({ note: e.target.value })}
                              placeholder="ផ្សេងៗ..."
                              className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                            />
                            <span className="hidden print:inline">{row.note || '—'}</span>
                          </td>
                          <td className="text-center print:hidden">
                            <button
                              type="button"
                              onClick={() => saveTransfers(transferRows.filter((_, i) => i !== idx))}
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                              title="លុបជួរនេះ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
      )}

      {/* ================================================================= */}
      {/* TAB 5: ANNUAL MOVEMENT TABLE + PROMOTION / RE-EXAM / REPEAT       */}
      {/* ================================================================= */}
      {activeTab === 'promotionsAndMovement' && (
        <div className="space-y-5">
          {/* PART A: ANNUAL MOVEMENT TABLE */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/40 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-amber-950">
                  ក. តារាងរបាយការណ៍ចលនាសិស្សប្រចាំឆ្នាំ • ថ្នាក់ទី {activeClass}
                </span>
                <button
                  type="button"
                  onClick={syncMovementFromLists}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  គណនាពីបញ្ជីបោះបង់/ផ្ទេរ
                </button>
              </div>
              <ExportActionBar
                onExportExcel={handleExportMovementExcel}
                onImportExcelFile={handleImportMovementExcel}
                showPrint
                showPng
                printRef={movementWrapRef}
                fileName={`ចលនាសិស្សប្រចាំឆ្នាំ_${activeClass}_${academicYear}`}
                orientation="landscape"
                shareTitle={`របាយការណ៍ចលនាសិស្សប្រចាំឆ្នាំ ថ្នាក់ទី ${activeClass}`}
                shareText={`ដំណាច់ឆ្នាំសល់ ${movementDerived.endTotal} នាក់ (ស្រី ${movementDerived.endFemale})`}
                compact
              />
            </div>

            <div ref={movementWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="text-center space-y-0.5">
                <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                <h4 className="font-muol text-sm font-bold pt-1">
                  តារាងសង្ខេបចលនាសិស្សប្រចាំឆ្នាំ • ថ្នាក់ទី {activeClass}
                </h4>
                <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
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
                    <tr>
                      <td className="font-bold text-center whitespace-nowrap">ថ្នាក់ទី {activeClass}</td>
                      {(
                        [
                          ['startTotal', 'startFemale'],
                          ['dropSem1Total', 'dropSem1Female'],
                          ['inSem1Total', 'inSem1Female'],
                          ['outSem1Total', 'outSem1Female'],
                        ] as const
                      ).map(([tKey, fKey]) => (
                        <React.Fragment key={tKey}>
                          <td className="text-center">
                            <input
                              type="number"
                              min={0}
                              value={movementRow[tKey]}
                              onChange={(e) =>
                                saveMovementRow({
                                  ...movementRow,
                                  [tKey]: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                })
                              }
                              className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0"
                            />
                          </td>
                          <td className="text-center">
                            <input
                              type="number"
                              min={0}
                              value={movementRow[fKey]}
                              onChange={(e) =>
                                saveMovementRow({
                                  ...movementRow,
                                  [fKey]: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                })
                              }
                              className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] text-rose-700 tabular-nums print:border-0"
                            />
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="text-center font-bold bg-emerald-50/50 tabular-nums">
                        {toKhmerNum(movementDerived.remSem1Total)}
                      </td>
                      <td className="text-center font-bold text-rose-700 bg-emerald-50/50 tabular-nums">
                        {toKhmerNum(movementDerived.remSem1Female)}
                      </td>
                      {(
                        [
                          ['dropSem2Total', 'dropSem2Female'],
                          ['inSem2Total', 'inSem2Female'],
                          ['outSem2Total', 'outSem2Female'],
                        ] as const
                      ).map(([tKey, fKey]) => (
                        <React.Fragment key={tKey}>
                          <td className="text-center">
                            <input
                              type="number"
                              min={0}
                              value={movementRow[tKey]}
                              onChange={(e) =>
                                saveMovementRow({
                                  ...movementRow,
                                  [tKey]: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                })
                              }
                              className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] tabular-nums print:border-0"
                            />
                          </td>
                          <td className="text-center">
                            <input
                              type="number"
                              min={0}
                              value={movementRow[fKey]}
                              onChange={(e) =>
                                saveMovementRow({
                                  ...movementRow,
                                  [fKey]: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                                })
                              }
                              className="w-11 px-1 py-0.5 text-center border border-slate-200 rounded text-[11px] text-rose-700 tabular-nums print:border-0"
                            />
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="text-center font-bold bg-indigo-50/60 text-indigo-950 tabular-nums">
                        {toKhmerNum(movementDerived.endTotal)}
                      </td>
                      <td className="text-center font-bold text-rose-700 bg-indigo-50/60 tabular-nums">
                        {toKhmerNum(movementDerived.endFemale)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* PART B: PROMOTION / RE-EXAM / REPEAT ROSTER */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/40 p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-teal-950">
                  ខ. បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ / ប្រឡងឡើងថ្នាក់ / ត្រួតថ្នាក់ • ថ្នាក់ទី {activeClass} ({toKhmerNum(promotionRows.length)} នាក់)
                </span>
                <button
                  type="button"
                  onClick={handleAddPromotionRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  បន្ថែមជួរសិស្ស
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => onPrefillFromAuto(activeClass, 'promotionsAndMovement')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-100 text-teal-800 border border-teal-300 font-bold"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  ទាញពីព័ត៌មានសិស្ស/ប្រឡង
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    await onSaveReport(activeClass, { manualPromotions: promotionRows }, true);
                    notify('បានរក្សាទុកបញ្ជីឡើងថ្នាក់/ត្រួតថ្នាក់ជោគជ័យ!', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                >
                  <Save className="w-3.5 h-3.5" />
                  រក្សាទុក
                </button>
              </div>
              <ExportActionBar
                onExportExcel={handleExportPromotionExcel}
                onImportExcelFile={handleImportPromotionExcel}
                showPrint
                showPng
                printRef={promotionWrapRef}
                fileName={`បញ្ជីឡើងថ្នាក់_ត្រួតថ្នាក់_${activeClass}_${academicYear}`}
                orientation="landscape"
                shareTitle={`បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ ប្រឡងឡើងថ្នាក់ និងត្រួតថ្នាក់ ថ្នាក់ទី ${activeClass}`}
                shareText={`ឆ្នាំសិក្សា ${academicYear}`}
                compact
              />
            </div>

            <div ref={promotionWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="text-center space-y-0.5">
                <div className="font-muol text-xs font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                <h4 className="font-muol text-sm font-bold pt-1">
                  បញ្ជីឈ្មោះសិស្សឡើងថ្នាក់ / ប្រឡងឡើងថ្នាក់ / ត្រួតថ្នាក់ • ថ្នាក់ទី {activeClass}
                </h4>
                <div className="text-xs text-slate-600">ឆ្នាំសិក្សា {toKhmerNum(academicYear)}</div>
              </div>

              <div className="overflow-x-auto">
                <table className="official-table text-[11px] w-full">
                  <thead>
                    <tr>
                      <th className="w-9">ល.រ</th>
                      <th className="min-w-[165px]">ឈ្មោះសិស្ស</th>
                      <th className="w-16">ភេទ</th>
                      <th className="w-28">ថ្ងៃខែឆ្នាំកំណើត</th>
                      <th className="w-24">មធ្យមភាគឆ្នាំ</th>
                      <th className="w-24">អវត្តមានឆ្នាំ</th>
                      <th className="w-36">ស្ថានភាពប្រចាំឆ្នាំ</th>
                      <th className="min-w-[200px]">មូលហេតុ (ប្រឡងឡើងថ្នាក់/ត្រួតថ្នាក់)</th>
                      <th className="min-w-[100px]">ផ្សេងៗ</th>
                      <th className="w-10 print:hidden">លុប</th>
                    </tr>
                  </thead>
                  <tbody>
                    {promotionRows.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="text-center py-6 text-slate-400">
                          មិនទាន់មានទិន្នន័យទេ — ចុច «ទាញពីព័ត៌មានសិស្ស/ប្រឡង» ឬ «បន្ថែមជួរសិស្ស»
                        </td>
                      </tr>
                    ) : (
                      promotionRows.map((row, idx) => {
                        const showReason =
                          row.annualStatus === 'ប្រឡងឡើងថ្នាក់' || row.annualStatus === 'ត្រួតថ្នាក់';
                        const updateRow = (patch: Partial<HomeroomReportPromotionEntry>) => {
                          savePromotions(promotionRows.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
                        };
                        return (
                          <tr key={row.id}>
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td>
                              <div className="space-y-1 print:hidden">
                                <select
                                  value={row.studentId || ''}
                                  onChange={(e) => {
                                    const sid = e.target.value;
                                    const picked = classStudents.find((s) => (s.id || s.studentId) === sid);
                                    if (picked) {
                                      updateRow({
                                        studentId: picked.id || picked.studentId,
                                        studentName: picked.studentName,
                                        gender: picked.gender || 'ប្រុស',
                                        dob: picked.dob || '',
                                        className: picked.className || activeClass,
                                      });
                                    }
                                  }}
                                  className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] bg-slate-50"
                                >
                                  <option value="">-- ជ្រើសពីបញ្ជីសិស្ស --</option>
                                  {classStudents.map((s) => (
                                    <option key={s.id || s.studentId} value={s.id || s.studentId}>
                                      {s.studentName}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  value={row.studentName}
                                  onChange={(e) => updateRow({ studentName: e.target.value })}
                                  placeholder="ឈ្មោះសិស្ស..."
                                  className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] font-bold"
                                />
                              </div>
                              <span className="hidden print:inline font-bold">{row.studentName}</span>
                            </td>
                            <td className="text-center">
                              <select
                                value={row.gender}
                                onChange={(e) => updateRow({ gender: e.target.value })}
                                className="w-full px-1 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              >
                                <option value="ប្រុស">ប្រុស</option>
                                <option value="ស្រី">ស្រី</option>
                              </select>
                              <span className="hidden print:inline">{row.gender}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={row.dob}
                                onChange={(e) => updateRow({ dob: e.target.value })}
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] text-center tabular-nums print:hidden"
                              />
                              <span className="hidden print:inline">{row.dob || '—'}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={row.annualAverage}
                                onChange={(e) => updateRow({ annualAverage: e.target.value })}
                                placeholder="0.00"
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] text-center tabular-nums print:hidden"
                              />
                              <span className="hidden print:inline">{row.annualAverage || '—'}</span>
                            </td>
                            <td>
                              <input
                                type="text"
                                value={row.annualAbsences}
                                onChange={(e) => updateRow({ annualAbsences: e.target.value })}
                                placeholder="0"
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] text-center tabular-nums print:hidden"
                              />
                              <span className="hidden print:inline">{row.annualAbsences || '0'}</span>
                            </td>
                            <td>
                              <select
                                value={row.annualStatus}
                                onChange={(e) => {
                                  const st = e.target.value as HomeroomPromotionStatus;
                                  updateRow({
                                    annualStatus: st,
                                    reason: st === 'ឡើងថ្នាក់' ? '' : row.reason || 'ធ្លាក់មធ្យមភាគ',
                                    reasonDetail: st === 'ឡើងថ្នាក់' ? '' : row.reasonDetail || '',
                                  });
                                }}
                                className={`w-full px-1.5 py-1 border rounded text-[11px] font-bold print:hidden ${
                                  row.annualStatus === 'ឡើងថ្នាក់'
                                    ? 'border-emerald-300 text-emerald-800 bg-emerald-50/40'
                                    : row.annualStatus === 'ប្រឡងឡើងថ្នាក់'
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
                              <span className="hidden print:inline font-bold">{row.annualStatus}</span>
                            </td>
                            <td>
                              {showReason ? (
                                <div className="space-y-1 print:hidden">
                                  <select
                                    value={row.reason || ''}
                                    onChange={(e) =>
                                      updateRow({ reason: e.target.value as HomeroomPromotionReason })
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
                                  {row.reason === 'ផ្សេងៗ' && (
                                    <input
                                      type="text"
                                      value={row.reasonDetail || ''}
                                      onChange={(e) => updateRow({ reasonDetail: e.target.value })}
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
                                  {row.reason === 'ផ្សេងៗ' && row.reasonDetail
                                    ? `ផ្សេងៗ (${row.reasonDetail})`
                                    : row.reason || '—'}
                                </span>
                              )}
                            </td>
                            <td>
                              <input
                                type="text"
                                value={row.note || ''}
                                onChange={(e) => updateRow({ note: e.target.value })}
                                className="w-full px-1.5 py-1 border border-slate-200 rounded text-[11px] print:hidden"
                              />
                              <span className="hidden print:inline">{row.note || '—'}</span>
                            </td>
                            <td className="text-center print:hidden">
                              <button
                                type="button"
                                onClick={() => savePromotions(promotionRows.filter((_, i) => i !== idx))}
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                title="លុបជួរនេះ"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

      {saving && (
        <div className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-lg print:hidden">
          <Save className="w-3.5 h-3.5 animate-pulse" />
          កំពុងរក្សាទុក...
        </div>
      )}
    </div>
  );
};
