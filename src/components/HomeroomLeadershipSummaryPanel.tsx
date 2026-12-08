import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type {
  HomeroomClassReportEntry,
  HomeroomExamSheet,
  HomeroomSemesterConfig,
  OrgInfo,
  StudentDailyAttendanceRecord,
  StudentMonthlyEntry,
  StudentRecord,
} from '../types';
import {
  formatKhmerOfficialPlaceLine,
  getPeriodLabel,
  getPeriodShortLabel,
  KHMER_GRADES,
  LETTER_GRADES,
} from '../utils/homeroomGrading';
import {
  buildAllSubjectsMatrixSheetAoA,
  buildTieredOverallRows,
  buildTieredUnifiedStatusRows,
  computeSchoolSubjectsSummary,
  parseGradeLevelNum,
  sortClassNamesByGrade,
  type AutoDropoutRosterLike,
  type AutoPromotionRosterLike,
  type AutoTransferRosterLike,
  type ReportDataSourceMode,
  type ReportTier,
  type TFCount,
} from '../utils/homeroomReportSummary';
import { getKhmerFormattedDates, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { HomeroomSubjectMatrixTable } from './HomeroomSubjectMatrixTable';

interface HomeroomLeadershipSummaryPanelProps {
  orgInfo: OrgInfo;
  academicYear: string;
  reportPeriod: string;
  schoolClasses: string[];
  studentsByClass: Map<string, StudentRecord[]>;
  reportsByClass: Record<string, HomeroomClassReportEntry>;
  exams: HomeroomExamSheet[];
  semesterConfigs: HomeroomSemesterConfig[];
  monthlyEntries: StudentMonthlyEntry[];
  dailyAttendance: StudentDailyAttendanceRecord[];
  timetableSubjectsByClass?: Record<string, string[]>;
  autoDropoutsAll?: AutoDropoutRosterLike[];
  autoTransfersAll?: AutoTransferRosterLike[];
  autoPromotionsAll?: AutoPromotionRosterLike[];
}

type LevelScopeFilter = 'ALL' | '7-9' | '10-12';
type SectionFocus = 'ALL' | 'OVERALL' | 'SUBJECTS' | 'STATUS';

function tfCell(tf: TFCount, accentClass = 'text-slate-900') {
  return (
    <>
      <strong className={accentClass}>{toKhmerNum(tf.t)}</strong>{' '}
      <span className="text-rose-600 text-[10px]">(ស:{toKhmerNum(tf.f)})</span>
    </>
  );
}

function tierRowStyle(tier: ReportTier): string {
  if (tier === 'grand') return 'bg-indigo-100 font-bold text-indigo-950';
  if (tier === 'level79') return 'bg-emerald-50 font-bold text-emerald-950';
  if (tier === 'level1012') return 'bg-sky-50 font-bold text-sky-950';
  if (tier === 'grade') return 'bg-slate-100 font-bold text-slate-900';
  return 'bg-white';
}

export const HomeroomLeadershipSummaryPanel: React.FC<HomeroomLeadershipSummaryPanelProps> = ({
  orgInfo,
  academicYear,
  reportPeriod,
  schoolClasses,
  studentsByClass,
  reportsByClass,
  exams,
  semesterConfigs,
  monthlyEntries,
  dailyAttendance,
  timetableSubjectsByClass = {},
  autoDropoutsAll,
  autoTransfersAll,
  autoPromotionsAll,
}) => {
  const [sourceMode, setSourceMode] = useState<ReportDataSourceMode>('HYBRID');
  const [levelScope, setLevelScope] = useState<LevelScopeFilter>('ALL');
  const [sectionFocus, setSectionFocus] = useState<SectionFocus>('ALL');
  const [scaleMode, setScaleMode] = useState<'ABCDEF' | 'KHMER'>('ABCDEF');
  const [showGradeSubtotals, setShowGradeSubtotals] = useState<boolean>(true);
  const [selectedSubject, setSelectedSubject] = useState<string>('');
  const [subjectViewMode, setSubjectViewMode] = useState<'matrix' | 'detail'>('matrix');

  const summaryWrapRef = useRef<HTMLDivElement | null>(null);

  const orderedAllClasses = useMemo(() => sortClassNamesByGrade(schoolClasses), [schoolClasses]);

  const scopedClasses = useMemo(() => {
    if (levelScope === 'ALL') return orderedAllClasses;
    return orderedAllClasses.filter((cls) => {
      const g = parseGradeLevelNum(cls);
      if (g === null) return false;
      return levelScope === '7-9' ? g <= 9 : g >= 10;
    });
  }, [orderedAllClasses, levelScope]);

  const gradeBuckets = scaleMode === 'ABCDEF' ? [...LETTER_GRADES] : [...KHMER_GRADES];

  // 1. OVERALL GRADES (TIERED)
  const overallRows = useMemo(
    () =>
      buildTieredOverallRows({
        classes: scopedClasses,
        studentsByClass,
        exams,
        semesterConfigs,
        monthlyEntries,
        reportsByClass,
        periodKey: reportPeriod,
        scaleMode,
        sourceMode,
        showGradeSubtotals,
        alwaysShowLevels: true,
      }),
    [
      scopedClasses,
      studentsByClass,
      exams,
      semesterConfigs,
      monthlyEntries,
      reportsByClass,
      reportPeriod,
      scaleMode,
      sourceMode,
      showGradeSubtotals,
    ]
  );

  // 2. SUBJECT GRADES (PER-CLASS + 7-9 + 10-12 + GRAND)
  const subjectsSummary = useMemo(
    () =>
      computeSchoolSubjectsSummary({
        classes: scopedClasses,
        studentsByClass,
        exams,
        semesterConfigs,
        reportsByClass,
        timetableSubjectsByClass,
        periodKey: reportPeriod,
        sourceMode,
      }),
    [
      scopedClasses,
      studentsByClass,
      exams,
      semesterConfigs,
      reportsByClass,
      timetableSubjectsByClass,
      reportPeriod,
      sourceMode,
    ]
  );

  useEffect(() => {
    if (subjectsSummary.subjectNames.length === 0) {
      setSelectedSubject('');
      return;
    }
    if (!selectedSubject || !subjectsSummary.subjectNames.includes(selectedSubject)) {
      setSelectedSubject(subjectsSummary.subjectNames[0]);
    }
  }, [subjectsSummary.subjectNames, selectedSubject]);

  const selectedSubjectTieredRows = useMemo(() => {
    if (!selectedSubject) return [];
    return subjectsSummary.getTieredRowsForSubject(selectedSubject, {
      showGradeSubtotals,
      alwaysShowLevels: true,
    });
  }, [subjectsSummary, selectedSubject, showGradeSubtotals]);

  const allSubjectsMatrixTieredRows = useMemo(
    () =>
      subjectsSummary.getAllSubjectsMatrixTieredRows({
        showGradeSubtotals,
        alwaysShowLevels: true,
      }),
    [subjectsSummary, showGradeSubtotals]
  );

  // 3. UNIFIED STATUS ROWS (DROPOUTS, TRANSFERS IN/OUT, PROMOTION / RE-EXAM / REPEAT)
  const statusRows = useMemo(
    () =>
      buildTieredUnifiedStatusRows({
        classes: scopedClasses,
        studentsByClass,
        reportsByClass,
        exams,
        semesterConfigs,
        monthlyEntries,
        dailyAttendance,
        autoDropouts: autoDropoutsAll,
        autoTransfers: autoTransfersAll,
        autoPromotions: autoPromotionsAll,
        sourceMode,
        showGradeSubtotals,
        alwaysShowLevels: true,
      }),
    [
      scopedClasses,
      studentsByClass,
      reportsByClass,
      exams,
      semesterConfigs,
      monthlyEntries,
      dailyAttendance,
      autoDropoutsAll,
      autoTransfersAll,
      autoPromotionsAll,
      sourceMode,
      showGradeSubtotals,
    ]
  );

  // KPI AGGREGATES
  const kpi = useMemo(() => {
    const overallGrand = overallRows.find((r) => r.tier === 'grand');
    const overall79 = overallRows.find((r) => r.tier === 'level79');
    const overall1012 = overallRows.find((r) => r.tier === 'level1012');
    const statusGrand = statusRows.find((r) => r.tier === 'grand');

    const totalStudents = overallGrand?.total ?? statusGrand?.listed.t ?? 0;
    const totalFemale = overallGrand?.female ?? statusGrand?.listed.f ?? 0;
    const activeStudents = overallGrand?.active ?? 0;
    const passT = overallGrand?.pass.t ?? 0;
    const passRate = activeStudents > 0 ? (passT / activeStudents) * 100 : 0;

    return {
      totalStudents,
      totalFemale,
      level79Total: overall79?.total ?? 0,
      level1012Total: overall1012?.total ?? 0,
      passT,
      passF: overallGrand?.pass.f ?? 0,
      failT: overallGrand?.fail.t ?? 0,
      failF: overallGrand?.fail.f ?? 0,
      passRate,
      dropoutT: statusGrand?.dropout.t ?? 0,
      dropoutF: statusGrand?.dropout.f ?? 0,
      transferInT: statusGrand?.transferIn.t ?? 0,
      transferInF: statusGrand?.transferIn.f ?? 0,
      transferOutT: statusGrand?.transferOut.t ?? 0,
      transferOutF: statusGrand?.transferOut.f ?? 0,
      promotedT: statusGrand?.promoted.t ?? 0,
      promotedF: statusGrand?.promoted.f ?? 0,
      reExamT: statusGrand?.reExam.t ?? 0,
      reExamF: statusGrand?.reExam.f ?? 0,
      repeatT: statusGrand?.repeat.t ?? 0,
      repeatF: statusGrand?.repeat.f ?? 0,
    };
  }, [overallRows, statusRows]);

  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);

  const handleExportMultiSheetExcel = () => {
    const wb = XLSX.utils.book_new();

    // Sheet 1: Overall ABCDEF Grades
    const overallSheetData = overallRows.map((r) => {
      const obj: Record<string, string | number> = {
        'ថ្នាក់ / កម្រិត': r.label,
        ក្នុងបញ្ជី_សរុប: r.total,
        ក្នុងបញ្ជី_ស្រី: r.female,
        ជាក់ស្ដែង_សរុប: r.active,
        ជាក់ស្ដែង_ស្រី: r.activeF,
      };
      for (const b of gradeBuckets) {
        obj[`${b}_សរុប`] = r.counts[b]?.t ?? 0;
        obj[`${b}_ស្រី`] = r.counts[b]?.f ?? 0;
      }
      obj['ជាប់_សរុប'] = r.pass.t;
      obj['ជាប់_ស្រី'] = r.pass.f;
      obj['ធ្លាក់_សរុប'] = r.fail.t;
      obj['ធ្លាក់_ស្រី'] = r.fail.f;
      obj['បោះបង់_សរុប'] = r.dropout.t;
      obj['បោះបង់_ស្រី'] = r.dropout.f;
      return obj;
    });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(overallSheetData),
      'និទ្ទេសABCDEFរួម'.slice(0, 31)
    );

    // Sheet 2A: All Subjects Horizontal Matrix (Classes x Subjects x ABCDEF)
    if (subjectsSummary.subjectNames.length > 0 && allSubjectsMatrixTieredRows.length > 0) {
      const matAoA = buildAllSubjectsMatrixSheetAoA(
        allSubjectsMatrixTieredRows,
        subjectsSummary.subjectNames
      );
      const wsMat = XLSX.utils.aoa_to_sheet(matAoA.aoa);
      wsMat['!merges'] = matAoA.merges;
      XLSX.utils.book_append_sheet(wb, wsMat, 'និទ្ទេសមុខវិជ្ជា_តារាងរួម'.slice(0, 31));
    }

    // Sheet 2B: All Subjects by Level 7-9 / 10-12 / Grand
    const subjectMatrixData: Record<string, string | number>[] = [];
    subjectsSummary.allSubjectsMatrix.forEach((m, idx) => {
      const pushRow = (lvlLabel: string, bucket: typeof m.grand) => {
        subjectMatrixData.push({
          'ល.រ': idx + 1,
          មុខវិជ្ជា: m.subject,
          កម្រិតថ្នាក់: lvlLabel,
          ប្រឡង_សរុប: bucket.totalStudents,
          ប្រឡង_ស្រី: bucket.femaleStudents,
          A_សរុប: bucket.counts.A.t,
          A_ស្រី: bucket.counts.A.f,
          B_សរុប: bucket.counts.B.t,
          B_ស្រី: bucket.counts.B.f,
          C_សរុប: bucket.counts.C.t,
          C_ស្រី: bucket.counts.C.f,
          D_សរុប: bucket.counts.D.t,
          D_ស្រី: bucket.counts.D.f,
          E_សរុប: bucket.counts.E.t,
          E_ស្រី: bucket.counts.E.f,
          F_សរុប: bucket.counts.F.t,
          F_ស្រី: bucket.counts.F.f,
        });
      };
      if (levelScope !== '10-12') pushRow('កម្រិតថ្នាក់ទី ៧-៩', m.level79);
      if (levelScope !== '7-9') pushRow('កម្រិតថ្នាក់ទី ១០-១២', m.level1012);
      pushRow('សរុបរួមទាំងអស់', m.grand);
    });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(subjectMatrixData),
      'និទ្ទេសមុខវិជ្ជា_កម្រិត'.slice(0, 31)
    );

    // Sheet 3: Selected Subject per-class breakdown
    if (selectedSubject) {
      const subjClassData = selectedSubjectTieredRows.map((r) => ({
        មុខវិជ្ជា: selectedSubject,
        'ថ្នាក់ / កម្រិត': r.label,
        ប្រឡង_សរុប: r.totalStudents,
        ប្រឡង_ស្រី: r.femaleStudents,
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
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(subjClassData),
        `មុខវិជ្ជា_${selectedSubject}`.slice(0, 31)
      );
    }

    // Sheet 4: Dropouts, Transfers, Promotion Status
    const statusData = statusRows.map((r) => ({
      'ថ្នាក់ / កម្រិត': r.label,
      ដើមឆ្នាំ_សរុប: r.start.t,
      ដើមឆ្នាំ_ស្រី: r.start.f,
      បោះបង់_សរុប: r.dropout.t,
      បោះបង់_ស្រី: r.dropout.f,
      ផ្ទេរចូល_សរុប: r.transferIn.t,
      ផ្ទេរចូល_ស្រី: r.transferIn.f,
      ផ្ទេរចេញ_សរុប: r.transferOut.t,
      ផ្ទេរចេញ_ស្រី: r.transferOut.f,
      ឡើងថ្នាក់_សរុប: r.promoted.t,
      ឡើងថ្នាក់_ស្រី: r.promoted.f,
      ប្រឡងឡើងថ្នាក់_សរុប: r.reExam.t,
      ប្រឡងឡើងថ្នាក់_ស្រី: r.reExam.f,
      ត្រួតថ្នាក់_សរុប: r.repeat.t,
      ត្រួតថ្នាក់_ស្រី: r.repeat.f,
      ដំណាច់ឆ្នាំ_សរុប: r.end.t,
      ដំណាច់ឆ្នាំ_ស្រី: r.end.f,
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(statusData),
      'បោះបង់_ផ្ទេរ_ឡើងថ្នាក់'.slice(0, 31)
    );

    XLSX.writeFile(
      wb,
      `របាយការណ៍សរុបសាលា_${getPeriodShortLabel(reportPeriod)}_${academicYear}.xlsx`
    );
  };

  const showOverallSection = sectionFocus === 'ALL' || sectionFocus === 'OVERALL';
  const showSubjectSection = sectionFocus === 'ALL' || sectionFocus === 'SUBJECTS';
  const showStatusSection = sectionFocus === 'ALL' || sectionFocus === 'STATUS';

  return (
    <div className="space-y-4">
      {/* LEADERSHIP CONTROLS BAR */}
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-emerald-50/40 p-3 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-900 text-white text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              ADMIN / នាយក / នាយករង
            </span>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              របាយការណ៍សរុបរួមតាមថ្នាក់ • កម្រិត ៧-៩ • កម្រិត ១០-១២ • សរុបរួម
            </h3>
          </div>

          <ExportActionBar
            onExportExcel={handleExportMultiSheetExcel}
            showPrint
            showPng
            printRef={summaryWrapRef}
            fileName={`របាយការណ៍សរុបរួមសាលា_${getPeriodShortLabel(reportPeriod)}_${academicYear}`}
            orientation="landscape"
            shareTitle={`របាយការណ៍សរុបរួមសាលា (${getPeriodLabel(reportPeriod)})`}
            shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear} • សិស្សសរុប ${kpi.totalStudents} នាក់`}
            compact
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
          {/* Source mode */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-600">ប្រភពទិន្នន័យ៖</span>
            <select
              value={sourceMode}
              onChange={(e) => setSourceMode(e.target.value as ReportDataSourceMode)}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white font-bold text-indigo-950"
            >
              <option value="HYBRID">រួមបញ្ចូល (បញ្ចូលផ្ទាល់ + ស្វ័យប្រវត្តិ)</option>
              <option value="AUTO">ស្វ័យប្រវត្តិ (ព័ត៌មានសិស្ស & ប្រឡង)</option>
              <option value="MANUAL">បញ្ចូលដោយគ្រូបន្ទុកថ្នាក់ផ្ទាល់</option>
            </select>
          </div>

          {/* Level scope */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-600">កម្រិតថ្នាក់សិក្សា៖</span>
            <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-300">
              {(
                [
                  { id: 'ALL', label: 'ទាំងអស់ (៧-១២)' },
                  { id: '7-9', label: 'កម្រិត ៧-៩' },
                  { id: '10-12', label: 'កម្រិត ១០-១២' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLevelScope(opt.id)}
                  className={`flex-1 px-2 py-1 rounded-md font-bold whitespace-nowrap transition-colors ${
                    levelScope === opt.id
                      ? 'bg-emerald-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Section focus */}
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-600">តារាងបង្ហាញ៖</span>
            <select
              value={sectionFocus}
              onChange={(e) => setSectionFocus(e.target.value as SectionFocus)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
            >
              <option value="ALL">ទាំងអស់ (៣ តារាងរួម)</option>
              <option value="OVERALL">១. និទ្ទេស ABCDEF រួម</option>
              <option value="SUBJECTS">២. និទ្ទេសមុខវិជ្ជា ABCDEF</option>
              <option value="STATUS">៣. បោះបង់ · ផ្ទេរ · ឡើង/ប្រឡង/ត្រួតថ្នាក់</option>
            </select>
          </div>

          {/* Scale + grade subtotals */}
          <div className="flex flex-col justify-end gap-1.5">
            <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-300">
              <button
                type="button"
                onClick={() => setScaleMode('ABCDEF')}
                className={`flex-1 px-2 py-1 rounded-md font-bold whitespace-nowrap ${
                  scaleMode === 'ABCDEF' ? 'bg-indigo-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                និទ្ទេស ABCDEF
              </button>
              <button
                type="button"
                onClick={() => setScaleMode('KHMER')}
                className={`flex-1 px-2 py-1 rounded-md font-bold whitespace-nowrap ${
                  scaleMode === 'KHMER' ? 'bg-indigo-700 text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                ល្អ / មធ្យម / ខ្សោយ
              </button>
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showGradeSubtotals}
                onChange={(e) => setShowGradeSubtotals(e.target.checked)}
                className="rounded border-slate-300 text-indigo-700"
              />
              <span>បង្ហាញជួរសរុបតាមកម្រិតថ្នាក់ (៧, ៨, ៩, ១០, ១១, ១២)</span>
            </label>
          </div>
        </div>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print:hidden">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
            <span>សិស្សសរុប ({toKhmerNum(scopedClasses.length)} ថ្នាក់)</span>
            <Building2 className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {toKhmerNum(kpi.totalStudents)}{' '}
            <span className="text-xs font-semibold text-rose-600">
              (ស្រី {toKhmerNum(kpi.totalFemale)})
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600 flex flex-wrap gap-x-2">
            <span>៧-៩: {toKhmerNum(kpi.level79Total)}</span>
            <span>•</span>
            <span>១០-១២: {toKhmerNum(kpi.level1012Total)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-900">
            <span>ជាប់ / ធ្លាក់ ({getPeriodShortLabel(reportPeriod)})</span>
            <BarChart3 className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="mt-1 text-lg font-bold text-emerald-900 tabular-nums">
            ជាប់ {toKhmerNum(kpi.passT)}{' '}
            <span className="text-xs font-semibold text-emerald-700">
              ({toKhmerNum(kpi.passRate.toFixed(1))}%)
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-700">
            ស្រីជាប់ {toKhmerNum(kpi.passF)} • ធ្លាក់ {toKhmerNum(kpi.failT)} (ស:{toKhmerNum(kpi.failF)})
          </div>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-rose-900">
            <span>បោះបង់ & ផ្ទេរចេញ/ចូល</span>
            <ArrowLeftRight className="w-4 h-4 text-rose-700" />
          </div>
          <div className="mt-1 text-lg font-bold text-rose-800 tabular-nums">
            បោះបង់ {toKhmerNum(kpi.dropoutT)}{' '}
            <span className="text-xs font-semibold">(ស:{toKhmerNum(kpi.dropoutF)})</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-700">
            ចូល {toKhmerNum(kpi.transferInT)} (ស:{toKhmerNum(kpi.transferInF)}) • ចេញ{' '}
            {toKhmerNum(kpi.transferOutT)} (ស:{toKhmerNum(kpi.transferOutF)})
          </div>
        </div>

        <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-teal-950">
            <span>ឡើងថ្នាក់ / ប្រឡង / ត្រួតថ្នាក់</span>
            <Award className="w-4 h-4 text-teal-700" />
          </div>
          <div className="mt-1 text-lg font-bold text-teal-900 tabular-nums">
            ឡើង {toKhmerNum(kpi.promotedT)}{' '}
            <span className="text-xs font-semibold text-rose-600">(ស:{toKhmerNum(kpi.promotedF)})</span>
          </div>
          <div className="mt-1 text-[11px] text-slate-700">
            ប្រឡងឡើង {toKhmerNum(kpi.reExamT)} (ស:{toKhmerNum(kpi.reExamF)}) • ត្រួត{' '}
            {toKhmerNum(kpi.repeatT)} (ស:{toKhmerNum(kpi.repeatF)})
          </div>
        </div>
      </div>

      {/* PRINTABLE OFFICIAL DOCUMENT */}
      <div ref={summaryWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-6">
        {/* OFFICIAL HEADER */}
        <div className="text-center space-y-0.5">
          <div className="font-muol text-xs md:text-sm font-bold">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div className="font-muol text-[11px] font-bold">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          <div className="text-left text-[11px] font-semibold pt-1">
            <div>{formatKhmerOfficialPlaceLine('មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត', orgInfo.province || '')}</div>
            <div>{formatKhmerOfficialPlaceLine('ការិយាល័យអប់រំ យុវជន និងកីឡា ស្រុក', orgInfo.district || '')}</div>
            <div className="font-bold">{orgInfo.orgName}</div>
          </div>
          <h4 className="font-muol text-sm font-bold pt-1">
            របាយការណ៍សរុបរួមលទ្ធផលសិក្សា និងចលនាសិស្ស ({getPeriodLabel(reportPeriod)})
          </h4>
          <div className="text-xs text-slate-600">
            ឆ្នាំសិក្សា {toKhmerNum(academicYear)} •{' '}
            {levelScope === 'ALL'
              ? 'កម្រិតថ្នាក់ទី ៧-៩ និង ១០-១២'
              : levelScope === '7-9'
              ? 'កម្រិតបឋមភូមិ (ថ្នាក់ទី ៧-៩)'
              : 'កម្រិតទុតិយភូមិ (ថ្នាក់ទី ១០-១២)'}
          </div>
        </div>

        {/* ================================================================= */}
        {/* SECTION 1: OVERALL ABCDEF GRADE DISTRIBUTION                      */}
        {/* ================================================================= */}
        {showOverallSection && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 border-b border-slate-200 pb-1.5">
              <BarChart3 className="w-4 h-4 text-emerald-700" />
              <span>១. តារាងសរុបចំនួនសិស្សតាមនិទ្ទេស ABCDEF រួម ({getPeriodLabel(reportPeriod)})</span>
            </div>
            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th className="min-w-[160px]">ថ្នាក់ / កម្រិត</th>
                    <th>ក្នុងបញ្ជី</th>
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
                  {overallRows.length === 0 ? (
                    <tr>
                      <td colSpan={gradeBuckets.length + 6} className="text-center py-6 text-slate-400">
                        មិនមានទិន្នន័យសម្រាប់កម្រិតដែលបានជ្រើសទេ
                      </td>
                    </tr>
                  ) : (
                    overallRows.map((row) => (
                      <tr key={row.key} className={tierRowStyle(row.tier)}>
                        <td className="font-bold whitespace-nowrap">{row.label}</td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {tfCell({ t: row.total, f: row.female })}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {tfCell({ t: row.active, f: row.activeF })}
                        </td>
                        {gradeBuckets.map((g) => (
                          <td key={g} className="text-center tabular-nums whitespace-nowrap">
                            {tfCell(row.counts[g] || { t: 0, f: 0 })}
                          </td>
                        ))}
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {tfCell(row.pass, 'text-emerald-800')}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {tfCell(row.fail, 'text-rose-800')}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {tfCell(row.dropout, 'text-amber-900')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 2: SUBJECT ABCDEF GRADE DISTRIBUTION                      */}
        {/* ================================================================= */}
        {showSubjectSection && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <BookOpen className="w-4 h-4 text-indigo-700" />
                <span>
                  ២. និទ្ទេសតាមមុខវិជ្ជា ABCDEF ({getPeriodLabel(reportPeriod)})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 print:hidden text-xs">
                <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setSubjectViewMode('matrix')}
                    className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition-colors ${
                      subjectViewMode === 'matrix'
                        ? 'bg-indigo-700 text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    តារាងមុខវិជ្ជាទាំងអស់ (ថ្នាក់ × ABCDEF)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSubjectViewMode('detail')}
                    className={`px-2.5 py-1 rounded-md font-bold whitespace-nowrap transition-colors ${
                      subjectViewMode === 'detail'
                        ? 'bg-indigo-700 text-white'
                        : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    មើលតាមមុខវិជ្ជានីមួយៗ / កម្រិត
                  </button>
                </div>
                {subjectViewMode === 'detail' && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-600">មុខវិជ្ជា៖</span>
                    <select
                      value={selectedSubject}
                      onChange={(e) => setSelectedSubject(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50/40 font-bold text-indigo-950"
                    >
                      {subjectsSummary.subjectNames.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {subjectViewMode === 'matrix' ? (
              <HomeroomSubjectMatrixTable
                rows={allSubjectsMatrixTieredRows}
                subjectNames={subjectsSummary.subjectNames}
                emptyMessage="មិនទាន់មានទិន្នន័យនិទ្ទេសមុខវិជ្ជាសម្រាប់បង្ហាញទេ"
              />
            ) : (
              <div className="space-y-4">
                {/* 2A: PER-CLASS + GRADE + 7-9 + 10-12 + GRAND FOR SELECTED SUBJECT */}
                <div className="overflow-x-auto">
                  <table className="official-table text-[11px] w-full">
                    <thead>
                      <tr>
                        <th className="min-w-[160px]">ថ្នាក់ / កម្រិត</th>
                        <th>ប្រឡង (សរុប/ស្រី)</th>
                        {LETTER_GRADES.map((g) => (
                          <th key={g}>និទ្ទេស {g}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {selectedSubjectTieredRows.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="text-center py-5 text-slate-400">
                            មិនទាន់មានទិន្នន័យនិទ្ទេសមុខវិជ្ជាទេ
                          </td>
                        </tr>
                      ) : (
                        selectedSubjectTieredRows.map((row) => (
                          <tr key={row.key} className={tierRowStyle(row.tier)}>
                            <td className="font-bold whitespace-nowrap">{row.label}</td>
                            <td className="text-center tabular-nums whitespace-nowrap">
                              {tfCell({ t: row.totalStudents, f: row.femaleStudents })}
                            </td>
                            {LETTER_GRADES.map((g) => (
                              <td key={g} className="text-center tabular-nums whitespace-nowrap">
                                {tfCell(row.counts[g])}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 2B: ALL SUBJECTS SUMMARY ACROSS 7-9, 10-12, AND GRAND TOTAL */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-800">
                    តារាងសរុបគ្រប់មុខវិជ្ជាតាមកម្រិតថ្នាក់ (៧-៩ • ១០-១២ • សរុបរួម)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="official-table text-[11px] w-full">
                      <thead>
                        <tr>
                          <th className="w-10">ល.រ</th>
                          <th className="min-w-[150px]">មុខវិជ្ជា</th>
                          <th className="min-w-[140px]">កម្រិតថ្នាក់</th>
                          <th>ប្រឡង (សរុប/ស្រី)</th>
                          {LETTER_GRADES.map((g) => (
                            <th key={g}>និទ្ទេស {g}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {subjectsSummary.allSubjectsMatrix.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="text-center py-5 text-slate-400">
                              មិនទាន់មានទិន្នន័យមុខវិជ្ជាទេ
                            </td>
                          </tr>
                        ) : (
                          subjectsSummary.allSubjectsMatrix.map((item, idx) => {
                            const subRows: Array<{
                              key: string;
                              label: string;
                              cls: string;
                              bucket: typeof item.grand;
                            }> = [];
                            if (levelScope !== '10-12') {
                              subRows.push({
                                key: '7-9',
                                label: 'កម្រិតថ្នាក់ទី ៧-៩',
                                cls: 'bg-emerald-50/60 text-emerald-950 font-semibold',
                                bucket: item.level79,
                              });
                            }
                            if (levelScope !== '7-9') {
                              subRows.push({
                                key: '10-12',
                                label: 'កម្រិតថ្នាក់ទី ១០-១២',
                                cls: 'bg-sky-50/60 text-sky-950 font-semibold',
                                bucket: item.level1012,
                              });
                            }
                            subRows.push({
                              key: 'grand',
                              label: 'សរុបរួមទាំងអស់',
                              cls: 'bg-indigo-50/70 text-indigo-950 font-bold',
                              bucket: item.grand,
                            });

                            return subRows.map((sr, srIdx) => (
                              <tr key={`${item.subject}-${sr.key}`} className={sr.cls}>
                                {srIdx === 0 && (
                                  <>
                                    <td
                                      rowSpan={subRows.length}
                                      className="text-center tabular-nums bg-white align-middle"
                                    >
                                      {toKhmerNum(idx + 1)}
                                    </td>
                                    <td
                                      rowSpan={subRows.length}
                                      className="font-bold bg-white align-middle whitespace-nowrap"
                                    >
                                      {item.subject}
                                    </td>
                                  </>
                                )}
                                <td className="whitespace-nowrap">{sr.label}</td>
                                <td className="text-center tabular-nums whitespace-nowrap">
                                  {tfCell({ t: sr.bucket.totalStudents, f: sr.bucket.femaleStudents })}
                                </td>
                                {LETTER_GRADES.map((g) => (
                                  <td key={g} className="text-center tabular-nums whitespace-nowrap">
                                    {tfCell(sr.bucket.counts[g])}
                                  </td>
                                ))}
                              </tr>
                            ));
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* SECTION 3: DROPOUTS, TRANSFERS, PROMOTED, RE-EXAM, REPEAT         */}
        {/* ================================================================= */}
        {showStatusSection && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 border-b border-slate-200 pb-1.5">
              <UserX className="w-4 h-4 text-rose-700" />
              <span>
                ៣. តារាងសរុបសិស្សបោះបង់ ផ្ទេរចេញ/ចូល ឡើងថ្នាក់ ប្រឡងឡើងថ្នាក់ និងត្រួតថ្នាក់
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="official-table text-[11px] w-full">
                <thead>
                  <tr>
                    <th rowSpan={2} className="min-w-[160px]">
                      ថ្នាក់ / កម្រិត
                    </th>
                    <th colSpan={2}>ដើមឆ្នាំ</th>
                    <th colSpan={2} className="bg-rose-50 text-rose-950">
                      សិស្សបោះបង់
                    </th>
                    <th colSpan={2} className="bg-sky-50 text-sky-950">
                      ផ្ទេរចូល
                    </th>
                    <th colSpan={2} className="bg-amber-50 text-amber-950">
                      ផ្ទេរចេញ
                    </th>
                    <th colSpan={2} className="bg-emerald-50 text-emerald-950">
                      ឡើងថ្នាក់
                    </th>
                    <th colSpan={2} className="bg-orange-50 text-orange-950">
                      ប្រឡងឡើងថ្នាក់
                    </th>
                    <th colSpan={2} className="bg-purple-50 text-purple-950">
                      ត្រួតថ្នាក់
                    </th>
                    <th colSpan={2} className="bg-indigo-50 text-indigo-950">
                      ដំណាច់ឆ្នាំ
                    </th>
                  </tr>
                  <tr>
                    {Array.from({ length: 8 }).map((_, i) => (
                      <React.Fragment key={i}>
                        <th>សរុប</th>
                        <th>ស្រី</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {statusRows.length === 0 ? (
                    <tr>
                      <td colSpan={17} className="text-center py-6 text-slate-400">
                        មិនមានទិន្នន័យសម្រាប់កម្រិតដែលបានជ្រើសទេ
                      </td>
                    </tr>
                  ) : (
                    statusRows.map((row) => (
                      <tr key={row.key} className={tierRowStyle(row.tier)}>
                        <td className="font-bold whitespace-nowrap">{row.label}</td>
                        <td className="text-center tabular-nums">{toKhmerNum(row.start.t)}</td>
                        <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.start.f)}</td>

                        <td className="text-center tabular-nums font-bold text-rose-700">
                          {toKhmerNum(row.dropout.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.dropout.f)}</td>

                        <td className="text-center tabular-nums font-bold text-sky-700">
                          {toKhmerNum(row.transferIn.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">
                          {toKhmerNum(row.transferIn.f)}
                        </td>

                        <td className="text-center tabular-nums font-bold text-amber-800">
                          {toKhmerNum(row.transferOut.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">
                          {toKhmerNum(row.transferOut.f)}
                        </td>

                        <td className="text-center tabular-nums font-bold text-emerald-800">
                          {toKhmerNum(row.promoted.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">
                          {toKhmerNum(row.promoted.f)}
                        </td>

                        <td className="text-center tabular-nums font-bold text-orange-800">
                          {toKhmerNum(row.reExam.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.reExam.f)}</td>

                        <td className="text-center tabular-nums font-bold text-purple-800">
                          {toKhmerNum(row.repeat.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-600">{toKhmerNum(row.repeat.f)}</td>

                        <td className="text-center tabular-nums font-bold text-indigo-950">
                          {toKhmerNum(row.end.t)}
                        </td>
                        <td className="text-center tabular-nums text-rose-700">{toKhmerNum(row.end.f)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* OFFICIAL SIGNATURE FOOTER */}
        <div className="hidden print:flex justify-between items-end pt-6 px-4 text-[11px]">
          <div className="text-center min-w-[210px] space-y-0.5">
            <div className="font-bold">បានពិនិត្យត្រឹមត្រូវ</div>
            <div className="mt-1 font-bold">នាយករង</div>
          </div>
          <div className="text-center min-w-[230px] space-y-0.5">
            <div>{dt.lunarLine}</div>
            <div>{dt.solarLine}</div>
            <div className="font-bold mt-1">នាយកសាលា</div>
          </div>
        </div>
      </div>
    </div>
  );
};
