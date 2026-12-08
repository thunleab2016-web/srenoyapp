import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  TrendingUp,
  ShieldCheck,
  Download,
  Upload,
  RotateCcw,
  Save,
  X,
  Cloud,
  FileDown,
  FileSpreadsheet,
  Loader2,
} from 'lucide-react';
import type { MasterImportRowInput, OrgInfo } from '../types';
import { apiGet, apiPost } from '../utils/api';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import {
  exportAoAToExcel,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import {
  exportDetailedAttendancePdf,
  exportOfficialAttendancePdf,
} from '../utils/attendancePdfExport';
import { KH_MONTHS, getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { AttendanceTrendsView } from './AttendanceTrendsView';
import { AttendanceQuickTrendCard } from './AttendanceQuickTrendCard';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

type SessionStatus = 'PRESENT' | 'LEAVE' | 'MISSION' | 'OFF' | 'ABSENT' | '';

interface OfficialDailyRow {
  no: string;
  name: string;
  gender: string;
  duty: string;
  subject: string;
  isDenied: boolean;
  morningOff: boolean;
  afternoonOff: boolean;
  morningStatus?: SessionStatus;
  afternoonStatus?: SessionStatus;
  mIn: string;
  mOut: string;
  aIn: string;
  aOut: string;
  lateText: string;
  earlyText: string;
  certText: string;
  otherText: string;
}

interface OfficialPeriodRow {
  no: string;
  name: string;
  gender: string;
  duty: string;
  isDenied: boolean;
  workingDays?: number;
  presentDays: number;
  totalAbsent: number;
  leaveDays: number;
  absentDays: number;
  lateCount: number;
  earlyCount: number;
  missionDays: number;
  actionNote: string;
  leaveType: string;
  leaveReason?: string;
  missionName?: string;
  otherNote: string;
}

interface OfficialReportResponse {
  success: boolean;
  periodType: 'daily' | 'weekly' | 'monthly';
  date?: string;
  orgInfo: OrgInfo;
  dateTitleKh?: string;
  periodSubtitle?: string;
  signDateKh: string;
  summary?: {
    totalAbsent: { total: number; female: number };
    withLeave: { total: number; female: number };
    withoutLeave: { total: number; female: number };
    unpaidLeave: { total: number; female: number };
    otherAbsent: { total: number; female: number };
  };
  totals?: {
    workingDays?: number;
    presentDays: number;
    totalAbsent: number;
    leaveDays: number;
    absentDays: number;
    lateCount: number;
    earlyCount: number;
    missionDays: number;
  };
  rows: any[];
}

interface RecoveryBackupItem {
  id: string;
  createdAt: string;
  label: string;
  sizeBytes: number;
  counts: {
    employees: number;
    attendance: number;
    leaves: number;
    missions: number;
    students: number;
  };
}

interface BackupListResponse {
  success: boolean;
  currentCounts?: {
    employees: number;
    attendance: number;
    leaves: number;
    missions: number;
    students: number;
  };
  backups?: RecoveryBackupItem[];
  cloudBackup?: {
    available: boolean;
    updatedAt?: string;
    counts?: {
      employees: number;
      attendance: number;
      leaves: number;
      missions: number;
      students: number;
    };
  };
}

interface DetailedRow {
  date: string;
  dateKh: string;
  empId: string;
  empName: string;
  department: string;
  timeDetails: string;
  statusTags: Array<{ code: string; label: string }>;
  isAbsent: boolean;
  isLate: boolean;
  isEarly: boolean;
  note: string;
}

function computeWeekRange(month: number, year: number, weekNum: number): { start: string; end: string } {
  const lastDay = new Date(year, month, 0).getDate();
  const sDay = Math.min((weekNum - 1) * 7 + 1, lastDay);
  const eDay = weekNum === 5 ? lastDay : Math.min(weekNum * 7, lastDay);
  const mStr = String(month).padStart(2, '0');
  return {
    start: `${year}-${mStr}-${String(sDay).padStart(2, '0')}`,
    end: `${year}-${mStr}-${String(eDay).padStart(2, '0')}`,
  };
}

function getDailySessionCell(
  timeVal: string,
  status: SessionStatus | undefined,
  fallbackOff: boolean
): { text: string; className: string } {
  if (timeVal) {
    return { text: timeVal, className: '' };
  }
  if (status === 'LEAVE') {
    return { text: 'ច្បាប់', className: 'bg-purple-100 text-purple-900 text-[10px]' };
  }
  if (status === 'MISSION') {
    return { text: 'បេសកកម្ម', className: 'bg-sky-100 text-sky-900 text-[10px]' };
  }
  if (status === 'OFF') {
    return { text: 'OFF', className: 'bg-slate-200/80 text-slate-600 text-[10px]' };
  }
  if (status === 'ABSENT') {
    return { text: '', className: 'bg-red-50/70' };
  }
  if (fallbackOff) {
    return { text: '', className: 'bg-blue-100' };
  }
  return { text: '', className: '' };
}

export function AttendanceReportView({
  orgInfo,
  stampUrl,
  isAdmin = true,
  isSuperAdmin = false,
  initialSubTab = 'official',
  initialStatusFilter = 'ALL',
  filterSignal = 0,
  onDataRestored,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: {
  orgInfo: OrgInfo;
  stampUrl?: string;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  initialSubTab?: 'official' | 'filter' | 'trends';
  initialStatusFilter?: string;
  filterSignal?: number;
  onDataRestored?: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<'official' | 'filter' | 'trends'>(() => {
    if (
      externalSubTab === 'official' ||
      externalSubTab === 'filter' ||
      externalSubTab === 'trends'
    ) {
      return externalSubTab;
    }
    return initialSubTab;
  });
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !((externalSubTabSignal && externalSubTabSignal > 0) || (filterSignal && filterSignal > 0))
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);
  const [trendsGranularity, setTrendsGranularity] = useState<'weekly' | 'monthly'>('weekly');
  const [trendsGranularitySignal, setTrendsGranularitySignal] = useState(0);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Backup & Recovery Modal State
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [backupData, setBackupData] = useState<BackupListResponse | null>(null);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  // Official tab state
  const now = useMemo(() => new Date(), []);
  const [periodType, setPeriodType] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [dailyDate, setDailyDate] = useState(getTodayYMDLocal);
  const [monthSel, setMonthSel] = useState(now.getMonth() + 1);
  const [yearSel, setYearSel] = useState(now.getFullYear());
  const [weekNum, setWeekNum] = useState(() => Math.min(5, Math.ceil(now.getDate() / 7)));
  const [weekStart, setWeekStart] = useState(() =>
    computeWeekRange(now.getMonth() + 1, now.getFullYear(), Math.min(5, Math.ceil(now.getDate() / 7))).start
  );
  const [weekEnd, setWeekEnd] = useState(() =>
    computeWeekRange(now.getMonth() + 1, now.getFullYear(), Math.min(5, Math.ceil(now.getDate() / 7))).end
  );
  const [officialData, setOfficialData] = useState<OfficialReportResponse | null>(null);
  const [loadingOfficial, setLoadingOfficial] = useState(false);

  // Filter tab state
  const [dateMode, setDateMode] = useState<'today' | 'this_month' | 'custom'>('today');
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [startDate, setStartDate] = useState(getTodayYMDLocal);
  const [endDate, setEndDate] = useState(getTodayYMDLocal);
  const [searchQ, setSearchQ] = useState('');
  const [detailedRows, setDetailedRows] = useState<DetailedRow[]>([]);
  const [loadingDetailed, setLoadingDetailed] = useState(false);

  const officialPrintRef = useRef<HTMLDivElement>(null);
  const detailedPrintRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (filterSignal > 0) {
      setSubTab(initialSubTab);
      setStatusFilter(initialStatusFilter);
      setDateMode('today');
      setShowLauncher(false);
    }
  }, [filterSignal, initialSubTab, initialStatusFilter]);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (
      externalSubTab === 'official' ||
      externalSubTab === 'filter' ||
      externalSubTab === 'trends'
    ) {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);

  const handleWeekParamsChange = (nextMonth: number, nextYear: number, nextWeek: number) => {
    setMonthSel(nextMonth);
    setYearSel(nextYear);
    setWeekNum(nextWeek);
    const { start, end } = computeWeekRange(nextMonth, nextYear, nextWeek);
    setWeekStart(start);
    setWeekEnd(end);
  };

  const fetchOfficial = useCallback(async () => {
    setLoadingOfficial(true);
    try {
      const qs = new URLSearchParams({
        periodType,
        date: dailyDate,
        month: String(monthSel),
        year: String(yearSel),
        weekNum: String(weekNum),
        weekStart,
        weekEnd,
      });
      const res = await apiGet<OfficialReportResponse>(
        `/api/reports/attendance-official?${qs.toString()}`
      );
      if (res.success) setOfficialData(res);
    } finally {
      setLoadingOfficial(false);
    }
  }, [periodType, dailyDate, monthSel, yearSel, weekNum, weekStart, weekEnd]);

  const fetchDetailed = useCallback(async () => {
    setLoadingDetailed(true);
    try {
      const qs = new URLSearchParams({
        dateMode,
        startDate,
        endDate,
        statusFilter,
        searchQuery: '',
      });
      const res = await apiGet<{ success: boolean; rows: DetailedRow[] }>(
        `/api/reports/attendance-detailed?${qs.toString()}`
      );
      if (res.success) setDetailedRows(res.rows || []);
    } finally {
      setLoadingDetailed(false);
    }
  }, [dateMode, startDate, endDate, statusFilter]);

  const fetchBackups = useCallback(async () => {
    setLoadingBackups(true);
    try {
      const res = await apiGet<BackupListResponse>('/api/backups/list');
      if (res.success) setBackupData(res);
    } catch {
      notify('មិនអាចទាញបញ្ជីឯកសារបម្រុងទុកបានទេ!', 'error');
    } finally {
      setLoadingBackups(false);
    }
  }, [notify]);

  const handleCreateBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/backups/create', {
        label: 'manual',
      });
      notify(res.message, res.success ? 'success' : 'error');
      if (res.success) await fetchBackups();
    } catch (err: any) {
      notify(err?.message || 'មិនអាចបង្កើតចំណុចបម្រុងទុកបានទេ!', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (payload: { backupId?: string; source?: 'cloud'; snapshot?: any }, desc: string) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់ស្ដារទិន្នន័យពី «${desc}» មកវិញមែនទេ? ទិន្នន័យចាស់ទាំងអស់ក្នុងប្រព័ន្ធនឹងត្រូវលុបចេញ និងជំនួសដោយទិន្នន័យថ្មីនេះ។`
    );
    if (!ok) return;
    setBackupBusy(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/backups/restore', payload);
      notify(res.message, res.success ? 'success' : 'error');
      if (res.success) {
        await Promise.all([fetchBackups(), fetchOfficial(), fetchDetailed()]);
        onDataRestored?.();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចស្ដារទិន្នន័យមកវិញបានទេ!', 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await handleRestoreBackup({ snapshot: parsed }, file.name);
    } catch {
      notify('ឯកសារបម្រុងទុក (.json) មិនត្រឹមត្រូវទេ!', 'error');
    }
  };

  useEffect(() => {
    fetchOfficial();
  }, [fetchOfficial]);

  useEffect(() => {
    if (subTab === 'filter') {
      fetchDetailed();
    }
  }, [subTab, fetchDetailed]);

  useEffect(() => {
    if (backupModalOpen) {
      fetchBackups();
    }
  }, [backupModalOpen, fetchBackups]);

  const filteredDetailed = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return detailedRows;
    return detailedRows.filter((r) =>
      `${r.empName} ${r.empId} ${r.department} ${r.note}`.toLowerCase().includes(q)
    );
  }, [detailedRows, searchQ]);

  const detailedCounts = useMemo(() => {
    let absent = 0;
    let late = 0;
    let early = 0;
    filteredDetailed.forEach((r) => {
      if (r.isAbsent) absent++;
      if (r.isLate) late++;
      if (r.isEarly) early++;
    });
    return { total: filteredDetailed.length, absent, late, early };
  }, [filteredDetailed]);

  const info = officialData?.orgInfo || orgInfo;
  const topLeftLine1 = `${info.parentOrg}${info.district ? ` ${info.district}` : ''}`;
  const signTitle = /វិទ្យាល័យ|សាលា/.test(info.orgName) ? 'នាយកសាលា' : `ប្រធាន${info.orgName}`;
  const officialTargetYmd = useMemo(() => {
    if (periodType === 'daily') return dailyDate || getTodayYMDLocal();
    if (periodType === 'weekly') return weekEnd || getTodayYMDLocal();
    const today = getTodayYMDLocal();
    const ymPrefix = `${yearSel}-${String(monthSel).padStart(2, '0')}`;
    if (today.startsWith(ymPrefix)) return today;
    const lastDay = new Date(yearSel, monthSel, 0).getDate();
    return `${ymPrefix}-${String(lastDay).padStart(2, '0')}`;
  }, [periodType, dailyDate, weekEnd, yearSel, monthSel]);
  const officialDtFmt = useMemo(
    () => getKhmerFormattedDates(officialTargetYmd, info.placeShort),
    [officialTargetYmd, info.placeShort]
  );
  const officialSolarSignLine =
    officialData?.signDateKh && !officialData.signDateKh.includes('....')
      ? officialData.signDateKh
      : officialDtFmt.solarLine;
  const detailedDtFmt = useMemo(
    () => getKhmerFormattedDates(dateMode === 'custom' ? endDate : undefined, info.placeShort),
    [dateMode, endDate, info.placeShort]
  );

  const handleExportOfficialExcel = () => {
    if (!officialData) {
      notify('សូមចុច «🔍 បង្ហាញបញ្ជី» ជាមុនសិន!', 'warning');
      return;
    }
    if (officialData.periodType === 'daily') {
      const rows = officialData.rows as OfficialDailyRow[];
      const s = officialData.summary!;
      const aoa: (string | number)[][] = [
        [topLeftLine1, '', '', '', '', '', '', '', '', 'ព្រះរាជាណាចក្រកម្ពុជា', '', '', ''],
        [info.orgName, '', '', '', '', '', '', '', '', 'ជាតិ សាសនា ព្រះមហាក្សត្រ', '', '', ''],
        ['សម្រង់វត្តមាន ប្រចាំថ្ងៃ របស់មន្ត្រីរាជការស៊ីវិល'],
        [officialData.dateTitleKh || ''],
        ['ល.រ', 'គោត្តនាម និងនាម', 'ភេទ', 'តួនាទីភារកិច្ច', 'មុខវិជ្ជា', 'ម៉ោងចូល', '', '', '', 'មកយឺត', 'ចេញមុន', 'លិខិតបញ្ជាក់', 'ផ្សេងៗ'],
        ['', '', '', '', '', 'ព្រឹក', '', 'រសៀល', '', '', '', '', ''],
        ['', '', '', '', '', 'ចូល', 'ចេញ', 'ចូល', 'ចេញ', '', '', '', ''],
      ];
      rows.forEach((x) => {
        const mFill =
          x.morningStatus === 'LEAVE'
            ? 'ច្បាប់'
            : x.morningStatus === 'MISSION'
            ? 'បេសកកម្ម'
            : x.morningStatus === 'OFF'
            ? 'OFF'
            : '';
        const aFill =
          x.afternoonStatus === 'LEAVE'
            ? 'ច្បាប់'
            : x.afternoonStatus === 'MISSION'
            ? 'បេសកកម្ម'
            : x.afternoonStatus === 'OFF'
            ? 'OFF'
            : '';
        aoa.push([
          x.no,
          x.name,
          x.gender,
          x.duty,
          x.subject,
          x.mIn || mFill,
          x.mOut || mFill,
          x.aIn || aFill,
          x.aOut || aFill,
          x.lateText,
          x.earlyText,
          x.certText,
          x.otherText,
        ]);
      });
      aoa.push(['សរុបអវត្តមាន', `${toKhmerNum(s.totalAbsent.total)} នាក់`, 'ស្រី', `${toKhmerNum(s.totalAbsent.female)} នាក់`, '', '', '', '', '', officialDtFmt.lunarLine]);
      aoa.push(['មានច្បាប់', `${toKhmerNum(s.withLeave.total)} នាក់`, 'ស្រី', `${toKhmerNum(s.withLeave.female)} នាក់`, '', '', '', '', '', officialSolarSignLine]);
      aoa.push(['គ្មានច្បាប់', `${toKhmerNum(s.withoutLeave.total)} នាក់`, 'ស្រី', `${toKhmerNum(s.withoutLeave.female)} នាក់`, '', '', '', '', '', signTitle]);
      aoa.push(['ទំនេរគ្មានបៀវត្ស', `${toKhmerNum(s.unpaidLeave.total)} នាក់`, 'ស្រី', `${toKhmerNum(s.unpaidLeave.female)} នាក់`]);
      aoa.push(['ផ្សេងៗ', `${toKhmerNum(s.otherAbsent.total)} នាក់`, 'ស្រី', `${toKhmerNum(s.otherAbsent.female)} នាក់`]);

      const merges = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 4 } },
        { s: { r: 0, c: 9 }, e: { r: 0, c: 12 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: 4 } },
        { s: { r: 1, c: 9 }, e: { r: 1, c: 12 } },
        { s: { r: 2, c: 0 }, e: { r: 2, c: 12 } },
        { s: { r: 3, c: 0 }, e: { r: 3, c: 12 } },
        { s: { r: 4, c: 0 }, e: { r: 6, c: 0 } },
        { s: { r: 4, c: 1 }, e: { r: 6, c: 1 } },
        { s: { r: 4, c: 2 }, e: { r: 6, c: 2 } },
        { s: { r: 4, c: 3 }, e: { r: 6, c: 3 } },
        { s: { r: 4, c: 4 }, e: { r: 6, c: 4 } },
        { s: { r: 4, c: 5 }, e: { r: 4, c: 8 } },
        { s: { r: 5, c: 5 }, e: { r: 5, c: 6 } },
        { s: { r: 5, c: 7 }, e: { r: 5, c: 8 } },
        { s: { r: 4, c: 9 }, e: { r: 6, c: 9 } },
        { s: { r: 4, c: 10 }, e: { r: 6, c: 10 } },
        { s: { r: 4, c: 11 }, e: { r: 6, c: 11 } },
        { s: { r: 4, c: 12 }, e: { r: 6, c: 12 } },
      ];
      const cols = [
        { wch: 5 }, { wch: 20 }, { wch: 6 }, { wch: 15 }, { wch: 14 },
        { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 8 },
        { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 26 },
      ];
      exportAoAToExcel(aoa, 'DailyAttendance', `សម្រង់វត្តមានប្រចាំថ្ងៃ_${dailyDate}.xlsx`, { merges, cols });
      return;
    }

    // Weekly or Monthly Excel (14 columns: workingDays, presentDays, absent[total/leave/unexcused], late, early, missionDays, leaveReason, missionName)
    const rows = officialData.rows as OfficialPeriodRow[];
    const t = officialData.totals || {
      workingDays: 0,
      presentDays: 0,
      totalAbsent: 0,
      leaveDays: 0,
      absentDays: 0,
      lateCount: 0,
      earlyCount: 0,
      missionDays: 0,
    };
    const title =
      officialData.periodType === 'weekly'
        ? 'សម្រង់វត្តមាន ប្រចាំសប្តាហ៍ របស់មន្ត្រីរាជការស៊ីវិល'
        : 'សម្រង់វត្តមាន ប្រចាំខែ របស់មន្ត្រីរាជការស៊ីវិល';

    const aoa: (string | number)[][] = [
      [topLeftLine1, '', '', '', '', '', '', '', '', '', 'ព្រះរាជាណាចក្រកម្ពុជា', '', '', ''],
      [info.orgName, '', '', '', '', '', '', '', '', '', 'ជាតិ សាសនា ព្រះមហាក្សត្រ', '', '', ''],
      [title],
      [officialData.periodSubtitle || ''],
      ['ល.រ', 'គោត្តនាម និងនាម', 'ភេទ', 'តួនាទី', 'ថ្ងៃចូលធ្វើការ', 'វត្តមាន', 'អវត្តមាន', '', '', 'ម៉ោងវត្តមាន', '', 'បេសកកម្ម', 'មូលហេតុសុំច្បាប់', 'ឈ្មោះបេសកកម្ម'],
      ['', '', '', '', '', '', 'សរុប', 'សុំច្បាប់', 'អត់ច្បាប់', 'មកយឺត', 'ចេញមុន', '', '', ''],
    ];

    rows.forEach((x) => {
      aoa.push([
        x.no,
        x.name,
        x.gender,
        x.duty,
        (x.workingDays ?? 0) > 0 ? toKhmerNum(x.workingDays!) : '',
        x.presentDays > 0 ? toKhmerNum(x.presentDays) : '',
        x.totalAbsent > 0 ? toKhmerNum(x.totalAbsent) : '',
        x.leaveDays > 0 ? toKhmerNum(x.leaveDays) : '',
        x.absentDays > 0 ? toKhmerNum(x.absentDays) : '',
        x.lateCount > 0 ? toKhmerNum(x.lateCount) : '',
        x.earlyCount > 0 ? toKhmerNum(x.earlyCount) : '',
        x.missionDays > 0 ? toKhmerNum(x.missionDays) : '',
        x.leaveReason || x.leaveType || '',
        x.missionName || '',
      ]);
    });

    aoa.push([
      'សរុបរួម',
      '',
      '',
      '',
      toKhmerNum(t.workingDays ?? 0),
      toKhmerNum(t.presentDays),
      toKhmerNum(t.totalAbsent),
      toKhmerNum(t.leaveDays),
      toKhmerNum(t.absentDays),
      toKhmerNum(t.lateCount),
      toKhmerNum(t.earlyCount),
      toKhmerNum(t.missionDays),
      '',
      '',
    ]);
    aoa.push(['', '', '', '', '', '', '', '', '', '', '', officialDtFmt.lunarLine]);
    aoa.push(['', '', '', '', '', '', '', '', '', '', '', officialSolarSignLine]);
    aoa.push(['', '', '', '', '', '', '', '', '', '', '', signTitle]);

    const merges = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 5 } },
      { s: { r: 0, c: 10 }, e: { r: 0, c: 13 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 5 } },
      { s: { r: 1, c: 10 }, e: { r: 1, c: 13 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 13 } },
      { s: { r: 3, c: 0 }, e: { r: 3, c: 13 } },
      { s: { r: 4, c: 0 }, e: { r: 5, c: 0 } },
      { s: { r: 4, c: 1 }, e: { r: 5, c: 1 } },
      { s: { r: 4, c: 2 }, e: { r: 5, c: 2 } },
      { s: { r: 4, c: 3 }, e: { r: 5, c: 3 } },
      { s: { r: 4, c: 4 }, e: { r: 5, c: 4 } },
      { s: { r: 4, c: 5 }, e: { r: 5, c: 5 } },
      { s: { r: 4, c: 6 }, e: { r: 4, c: 8 } },
      { s: { r: 4, c: 9 }, e: { r: 4, c: 10 } },
      { s: { r: 4, c: 11 }, e: { r: 5, c: 11 } },
      { s: { r: 4, c: 12 }, e: { r: 5, c: 12 } },
      { s: { r: 4, c: 13 }, e: { r: 5, c: 13 } },
    ];
    const cols = [
      { wch: 5 }, { wch: 22 }, { wch: 6 }, { wch: 15 }, { wch: 11 }, { wch: 9 },
      { wch: 8 }, { wch: 9 }, { wch: 9 }, { wch: 8 }, { wch: 8 },
      { wch: 10 }, { wch: 24 }, { wch: 26 },
    ];
    exportAoAToExcel(
      aoa,
      officialData.periodType === 'weekly' ? 'WeeklyAttendance' : 'MonthlyAttendance',
      `${officialData.periodType === 'weekly' ? 'សម្រង់វត្តមានប្រចាំសប្តាហ៍' : 'សម្រង់វត្តមានប្រចាំខែ'}_${monthSel}_${yearSel}.xlsx`,
      { merges, cols }
    );
  };

  const handleExportOfficialPdf = async () => {
    if (!officialData) {
      notify('សូមចុច «🔍 បង្ហាញបញ្ជី» ជាមុនសិន!', 'warning');
      return;
    }
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const periodLabel =
        officialData.periodType === 'daily'
          ? 'ប្រចាំថ្ងៃ'
          : officialData.periodType === 'weekly'
          ? 'ប្រចាំសប្តាហ៍'
          : 'ប្រចាំខែ';
      const fileName = `សម្រង់វត្តមាន_${periodLabel}_${officialTargetYmd}.pdf`;
      await exportOfficialAttendancePdf({
        periodType: officialData.periodType,
        orgInfo: info,
        stampUrl,
        dateTitleKh: officialData.dateTitleKh,
        periodSubtitle: officialData.periodSubtitle,
        lunarLine: officialDtFmt.lunarLine,
        solarLine: officialSolarSignLine,
        signTitle,
        fileName,
        dailyRows:
          officialData.periodType === 'daily'
            ? (officialData.rows as OfficialDailyRow[])
            : undefined,
        dailySummary: officialData.periodType === 'daily' ? officialData.summary : undefined,
        periodRows:
          officialData.periodType !== 'daily'
            ? (officialData.rows as OfficialPeriodRow[])
            : undefined,
        periodTotals: officialData.periodType !== 'daily' ? officialData.totals : undefined,
      });
      notify('ទាញយកឯកសារ PDF បញ្ជីវត្តមានផ្លូវការបានជោគជ័យ!', 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? `មិនអាចបង្កើតឯកសារ PDF បានទេ៖ ${err.message}`
          : 'មិនអាចបង្កើតឯកសារ PDF បានទេ!',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportDetailedPdf = async () => {
    if (!filteredDetailed.length) {
      notify('គ្មានទិន្នន័យសម្រាប់ទាញយក PDF ទេ!', 'warning');
      return;
    }
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const statusLabels: Record<string, string> = {
        ALL: 'គ្រប់ស្ថានភាព',
        ON_TIME: 'មកទាន់ពេល',
        LATE: 'មកយឺត',
        EARLY: 'ចេញមុន',
        ABSENT: 'អវត្តមាន',
        LEAVE: 'ច្បាប់សម្រាក',
        MISSION: 'បេសកកម្ម',
      };
      const rangeText =
        dateMode === 'today'
          ? `ថ្ងៃនេះ (${getTodayYMDLocal()})`
          : dateMode === 'this_month'
          ? `ប្រចាំខែបច្ចុប្បន្ន`
          : `ចាប់ពី ${startDate} ដល់ ${endDate}`;
      const statusText = statusLabels[statusFilter] || statusFilter;
      const qPart = searchQ.trim() ? ` • ស្វែងរក៖ «${searchQ.trim()}»` : '';
      const subtitle = `${rangeText} • ស្ថានភាព៖ ${statusText}${qPart}`;

      await exportDetailedAttendancePdf({
        orgInfo: info,
        stampUrl,
        subtitle,
        lunarLine: detailedDtFmt.lunarLine,
        solarLine: detailedDtFmt.solarLine,
        signTitle,
        fileName: `របាយការណ៍វត្តមានលម្អិត_${getTodayYMDLocal()}.pdf`,
        rows: filteredDetailed,
        counts: detailedCounts,
      });
      notify('ទាញយកឯកសារ PDF របាយការណ៍លម្អិតបានជោគជ័យ!', 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? `មិនអាចបង្កើតឯកសារ PDF បានទេ៖ ${err.message}`
          : 'មិនអាចបង្កើតឯកសារ PDF បានទេ!',
        'error'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const canQuickExportPdf = subTab === 'official' || subTab === 'filter';
  const isPdfButtonDisabled =
    exportingPdf ||
    (subTab === 'official' ? loadingOfficial || !officialData : loadingDetailed || !filteredDetailed.length);

  const launcherItems: LauncherItem[] = [
    {
      id: 'official',
      label: 'បញ្ជីវត្តមានផ្លូវការ (ថ្ងៃ / សប្តាហ៍ / ខែ)',
      desc: 'សម្រង់វត្តមានផ្លូវការប្រចាំថ្ងៃ សប្តាហ៍ និងប្រចាំខែ សម្រាប់បោះពុម្ព A4 / PDF / Excel',
      icon: FileSpreadsheet,
      colorKey: 'emerald',
    },
    {
      id: 'filter',
      label: 'តារាងច្រោះទិន្នន័យលម្អិត',
      desc: 'ស្វែងរក និងច្រោះមើលវត្តមាន មកយឺត ចេញមុន អវត្តមាន ច្បាប់ និងបេសកកម្ម',
      icon: Search,
      colorKey: 'blue',
    },
    {
      id: 'trends',
      label: 'ក្រាហ្វនិន្នាការវត្តមាន (សប្តាហ៍ / ខែ)',
      desc: 'តាមដានក្រាហ្វភាគរយអត្រាវត្តមាន និងប្រៀបធៀបតាមសប្តាហ៍ ឬខែ',
      icon: TrendingUp,
      colorKey: 'violet',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === subTab)?.label || launcherItems[0].label;

  const backupActionButton = isAdmin ? (
    <button
      type="button"
      onClick={() => setBackupModalOpen(true)}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
    >
      <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
      <span>បម្រុងទុក & ស្ដារទិន្នន័យ</span>
    </button>
  ) : null;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="របាយការណ៍វត្តមានបុគ្គលិក"
          subtitle="ជ្រើសរើសប្រភេទរបាយការណ៍វត្តមានផ្លូវការ តារាងច្រោះលម្អិត ឬក្រាហ្វនិន្នាការវត្តមាន"
          headerIcon={<FileSpreadsheet className="w-6 h-6" />}
          headerColorKey="emerald"
          columns={3}
          items={launcherItems}
          onSelect={(id) => {
            if (id === 'official' || id === 'filter' || id === 'trends') {
              setSubTab(id);
              setShowLauncher(false);
            }
          }}
          topRightExtra={backupActionButton}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="របាយការណ៍វត្តមាន"
            rightExtra={
              <>
                {canQuickExportPdf && (
                  <button
                    type="button"
                    disabled={isPdfButtonDisabled}
                    onClick={() =>
                      subTab === 'official' ? handleExportOfficialPdf() : handleExportDetailedPdf()
                    }
                    title="នាំចេញរបាយការណ៍វត្តមានជាឯកសារ PDF ទម្រង់ A4 សម្រាប់បោះពុម្ព"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-xs transition-colors"
                  >
                    {exportingPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <FileDown className="w-4 h-4 shrink-0" />
                    )}
                    <span>{exportingPdf ? 'កំពុងបង្កើត PDF...' : 'ទាញយក PDF'}</span>
                  </button>
                )}
                {backupActionButton}
              </>
            }
          />

          <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">

      {/* ================= SUBTAB 1: OFFICIAL REPORT (DAILY / WEEKLY / MONTHLY) ================= */}
      {subTab === 'official' && (
        <div className="space-y-4">
          <AttendanceQuickTrendCard
            onOpenFullTrends={(gran) => {
              setTrendsGranularity(gran);
              setTrendsGranularitySignal((n) => n + 1);
              setSubTab('trends');
            }}
          />
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 items-end text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ប្រភេទបញ្ជី</label>
                <select
                  value={periodType}
                  onChange={(e) => setPeriodType(e.target.value as 'daily' | 'weekly' | 'monthly')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="daily">📅 បញ្ជីវត្តមានប្រចាំថ្ងៃ</option>
                  <option value="weekly">📆 បញ្ជីវត្តមានប្រចាំសប្តាហ៍</option>
                  <option value="monthly">🗓️ បញ្ជីវត្តមានប្រចាំខែ</option>
                </select>
              </div>

              {periodType === 'daily' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ជ្រើសរើសថ្ងៃទី</label>
                  <input
                    type="date"
                    value={dailyDate}
                    onChange={(e) => setDailyDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono-num"
                  />
                </div>
              )}

              {periodType !== 'daily' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ខែ</label>
                    <select
                      value={monthSel}
                      onChange={(e) =>
                        handleWeekParamsChange(Number(e.target.value), yearSel, weekNum)
                      }
                      className="w-full px-2 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                    >
                      {KH_MONTHS.map((mName, idx) => (
                        <option key={mName} value={idx + 1}>
                          {mName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ឆ្នាំ</label>
                    <select
                      value={yearSel}
                      onChange={(e) =>
                        handleWeekParamsChange(monthSel, Number(e.target.value), weekNum)
                      }
                      className="w-full px-2 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                    >
                      {[2025, 2026, 2027].map((y) => (
                        <option key={y} value={y}>
                          {toKhmerNum(y)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {periodType === 'weekly' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">សប្តាហ៍ទី</label>
                  <select
                    value={weekNum}
                    onChange={(e) =>
                      handleWeekParamsChange(monthSel, yearSel, Number(e.target.value))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                  >
                    <option value={1}>សប្តាហ៍ទី ១ (ថ្ងៃ ១-៧)</option>
                    <option value={2}>សប្តាហ៍ទី ២ (ថ្ងៃ ៨-១៤)</option>
                    <option value={3}>សប្តាហ៍ទី ៣ (ថ្ងៃ ១៥-២១)</option>
                    <option value={4}>សប្តាហ៍ទី ៤ (ថ្ងៃ ២២-២៨)</option>
                    <option value={5}>សប្តាហ៍ទី ៥ (ថ្ងៃ ២៩-ចុងខែ)</option>
                  </select>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={fetchOfficial}
                  disabled={loadingOfficial}
                  className="w-full inline-flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 rounded-xl font-bold shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingOfficial ? 'animate-spin' : ''}`} />
                  <span>{loadingOfficial ? 'កំពុងបង្កើត...' : '🔍 បង្ហាញបញ្ជី'}</span>
                </button>
              </div>
            </div>

            {periodType === 'weekly' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ចាប់ពីថ្ងៃទី
                  </label>
                  <input
                    type="date"
                    value={weekStart}
                    onChange={(e) => setWeekStart(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ដល់ថ្ងៃទី
                  </label>
                  <input
                    type="date"
                    value={weekEnd}
                    onChange={(e) => setWeekEnd(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-mono-num"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-200 text-xs">
              <ExportActionBar
                onExportPdf={handleExportOfficialPdf}
                onExportExcel={handleExportOfficialExcel}
                onImportExcelFile={
                  isAdmin
                    ? async (file) => {
                        const raw = await readExcelFileToObjects(file);
                        const pick = (r: Record<string, string>, keys: string[]) => {
                          for (const k of keys) if (r[k]?.trim()) return r[k].trim();
                          return '';
                        };
                        const rows: MasterImportRowInput[] = raw
                          .map((r) => ({
                            date: pick(r, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី']),
                            time: pick(r, ['time', 'ម៉ោង']) || '07:00:00',
                            employee: pick(r, ['employee', 'ឈ្មោះបុគ្គលិក', 'គោត្តនាម និងនាម', 'គោត្តនាម-នាម']),
                            session: pick(r, ['session', 'វេន']) || 'វេនព្រឹក',
                            type: pick(r, ['type', 'ប្រភេទ']) || 'ចូល',
                            distance: pick(r, ['distance', 'ចម្ងាយ']) || '0 m',
                            status: pick(r, ['status', 'ស្ថានភាព']) || 'ទាន់ពេល',
                            method: pick(r, ['method', 'វិធីសាស្ត្រ']) || 'Excel Import',
                            reason: pick(r, ['reason', 'ផ្សេងៗ']),
                          }))
                          .filter((r) => r.date && r.employee);
                        if (!rows.length) {
                          notify('មិនមានទិន្នន័យកាលបរិច្ឆេទ និងឈ្មោះបុគ្គលិកក្នុង Excel ទេ!', 'warning');
                          return;
                        }
                        const ok = await confirmReplaceOnImport(confirmAction, 'វត្តមានបុគ្គលិក');
                        if (!ok) return;
                        const res = await apiPost<{ success: boolean; message: string }>('/api/master-data/import', {
                          isAdmin: true,
                          mode: 'replace',
                          rows,
                        });
                        notify(res.message, res.success ? 'success' : 'error');
                        if (res.success) fetchOfficial();
                      }
                    : undefined
                }
                showImport={isAdmin}
                printRef={officialPrintRef}
                fileName={`សម្រង់វត្តមាន_${periodType}_${getTodayYMDLocal()}`}
                orientation="landscape"
                shareTitle={`សម្រង់វត្តមានផ្លូវការ (${periodType})`}
                shareText={`${officialData?.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'} • ${officialData?.dateTitleKh || getTodayYMDLocal()}`}
                clearModuleKey="attendance"
                clearModuleLabel="ទិន្នន័យវត្តមានបុគ្គលិក"
                clearAuth={{ isAdmin, canManage: isAdmin }}
                canClearOnExport={isAdmin}
                onAfterClear={() => {
                  void fetchOfficial();
                }}
              />
            </div>
          </div>

          {/* Official Preview Container */}
          <div className="bg-white border border-slate-300 rounded-xl p-4 overflow-x-auto text-slate-900">
            {!officialData ? (
              <p className="text-center text-slate-400 text-xs py-8">
                កំពុងទាញយកបញ្ជីវត្តមាន...
              </p>
            ) : (
              <div ref={officialPrintRef} className="bg-white p-2 min-w-[900px] text-slate-900">
                {/* National & Org Header */}
                <div className="flex justify-between items-start mb-2 text-[11px]">
                  <div className="text-left leading-relaxed">
                    <div className="font-bold">{topLeftLine1}</div>
                    <div className="font-bold">{info.orgName}</div>
                  </div>
                  <div className="text-center font-muol leading-relaxed">
                    <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                    <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                  </div>
                </div>

                {officialData.periodType === 'daily' ? (
                  <>
                    <div className="text-center mb-3">
                      <div className="font-bold text-[13px]">
                        សម្រង់វត្តមាន ប្រចាំថ្ងៃ របស់មន្ត្រីរាជការស៊ីវិល
                      </div>
                      <div className="text-xs font-semibold">{officialData.dateTitleKh}</div>
                    </div>

                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">ល.រ</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">គោត្តនាម និងនាម</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">ភេទ</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">តួនាទីភារកិច្ច</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">មុខវិជ្ជា</th>
                          <th colSpan={4} className="border border-slate-700 bg-slate-100 p-1 text-center">ម៉ោងចូល</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">មកយឺត</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">ចេញមុន</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">លិខិតបញ្ជាក់</th>
                          <th rowSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">ផ្សេងៗ</th>
                        </tr>
                        <tr>
                          <th colSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ព្រឹក</th>
                          <th colSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">រសៀល</th>
                        </tr>
                        <tr>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">ចូល</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">ចេញ</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">ចូល</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">ចេញ</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(officialData.rows as OfficialDailyRow[]).map((r, i) => {
                          const isShadeDarkSubject =
                            !r.subject &&
                            ['នាយក', 'នាយករង', 'លេខាធិការ', 'គណនេយ្យ', 'លេខា'].includes(r.duty);
                          if (r.isDenied) {
                            return (
                              <tr key={`${r.name}-${i}`}>
                                <td className="border border-slate-700 p-1 text-center">{r.no}</td>
                                <td className="border border-slate-700 p-1 whitespace-nowrap font-semibold">{r.name}</td>
                                <td className="border border-slate-700 p-1 text-center">{r.gender}</td>
                                <td className="border border-slate-700 p-1 text-center">{r.duty}</td>
                                <td className="border border-slate-700 p-1 bg-sky-700" />
                                <td colSpan={8} className="border border-slate-700 p-1 text-center text-slate-600">
                                  {r.otherText}
                                </td>
                              </tr>
                            );
                          }
                          const mInCell = getDailySessionCell(r.mIn, r.morningStatus, r.morningOff);
                          const mOutCell = getDailySessionCell(r.mOut, r.morningStatus, r.morningOff);
                          const aInCell = getDailySessionCell(r.aIn, r.afternoonStatus, r.afternoonOff);
                          const aOutCell = getDailySessionCell(r.aOut, r.afternoonStatus, r.afternoonOff);
                          return (
                            <tr key={`${r.name}-${i}`}>
                              <td className="border border-slate-700 p-1 text-center">{r.no}</td>
                              <td className="border border-slate-700 p-1 whitespace-nowrap font-semibold">{r.name}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.gender}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.duty}</td>
                              <td
                                className={`border border-slate-700 p-1 text-center ${
                                  isShadeDarkSubject ? 'bg-sky-700' : ''
                                }`}
                              >
                                {isShadeDarkSubject ? '' : r.subject}
                              </td>
                              <td
                                className={`border border-slate-700 p-1 text-center font-mono-num font-bold ${mInCell.className}`}
                              >
                                {mInCell.text}
                              </td>
                              <td
                                className={`border border-slate-700 p-1 text-center font-mono-num font-bold ${mOutCell.className}`}
                              >
                                {mOutCell.text}
                              </td>
                              <td
                                className={`border border-slate-700 p-1 text-center font-mono-num font-bold ${aInCell.className}`}
                              >
                                {aInCell.text}
                              </td>
                              <td
                                className={`border border-slate-700 p-1 text-center font-mono-num font-bold ${aOutCell.className}`}
                              >
                                {aOutCell.text}
                              </td>
                              <td className="border border-slate-700 p-1 text-center text-amber-800">{r.lateText}</td>
                              <td className="border border-slate-700 p-1 text-center text-blue-800">{r.earlyText}</td>
                              <td className="border border-slate-700 p-1 text-center font-semibold">{r.certText}</td>
                              <td className="border border-slate-700 p-1">{r.otherText}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <div className="flex flex-wrap items-center gap-3 mt-2 text-[10px] text-slate-600 no-print">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-purple-100 border border-purple-300 inline-block" />
                        សុំច្បាប់ (ហាយឡាយតែវេនដែលសុំ)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-sky-100 border border-sky-300 inline-block" />
                        បេសកកម្ម
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-slate-200 border border-slate-300 inline-block" />
                        ឈប់តាមកាលវិភាគ (OFF)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-3 h-3 rounded bg-red-50 border border-red-200 inline-block" />
                        អវត្តមានគ្មានច្បាប់
                      </span>
                    </div>

                    {officialData.summary && (
                      <div className="flex justify-between items-start mt-3 text-[11px] leading-relaxed">
                        <div className="space-y-0.5 min-w-[260px]">
                          <div className="flex justify-between gap-4">
                            <span>សរុបអវត្តមាន</span>
                            <span>
                              <b>{toKhmerNum(officialData.summary.totalAbsent.total)}</b> នាក់ &nbsp; ស្រី{' '}
                              <b>{toKhmerNum(officialData.summary.totalAbsent.female)}</b> នាក់
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span>មានច្បាប់</span>
                            <span>
                              <b>{toKhmerNum(officialData.summary.withLeave.total)}</b> នាក់ &nbsp; ស្រី{' '}
                              <b>{toKhmerNum(officialData.summary.withLeave.female)}</b> នាក់
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span>គ្មានច្បាប់</span>
                            <span>
                              <b>{toKhmerNum(officialData.summary.withoutLeave.total)}</b> នាក់ &nbsp; ស្រី{' '}
                              <b>{toKhmerNum(officialData.summary.withoutLeave.female)}</b> នាក់
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span>ទំនេរគ្មានបៀវត្ស</span>
                            <span>
                              <b>{toKhmerNum(officialData.summary.unpaidLeave.total)}</b> នាក់ &nbsp; ស្រី{' '}
                              <b>{toKhmerNum(officialData.summary.unpaidLeave.female)}</b> នាក់
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span>ផ្សេងៗ</span>
                            <span>
                              <b>{toKhmerNum(officialData.summary.otherAbsent.total)}</b> នាក់ &nbsp; ស្រី{' '}
                              <b>{toKhmerNum(officialData.summary.otherAbsent.female)}</b> នាក់
                            </span>
                          </div>
                        </div>
                        <div className="text-center min-w-[250px] space-y-0.5">
                          <div>{officialDtFmt.lunarLine}</div>
                          <div>{officialSolarSignLine}</div>
                          <div className="font-bold mt-1">{signTitle}</div>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="text-center mb-3">
                      <div className="font-bold text-[13px]">
                        {officialData.periodType === 'weekly'
                          ? 'សម្រង់វត្តមាន ប្រចាំសប្តាហ៍ របស់មន្ត្រីរាជការស៊ីវិល'
                          : 'សម្រង់វត្តមាន ប្រចាំខែ របស់មន្ត្រីរាជការស៊ីវិល'}
                      </div>
                      <div className="text-xs font-bold">{officialData.periodSubtitle}</div>
                    </div>

                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ល.រ</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">គោត្តនាម និងនាម</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ភេទ</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">តួនាទី</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ថ្ងៃចូលធ្វើការ</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">វត្តមាន</th>
                          <th colSpan={3} className="border border-slate-700 bg-slate-100 p-1 text-center">អវត្តមាន</th>
                          <th colSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ម៉ោងវត្តមាន</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">បេសកកម្ម</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">មូលហេតុសុំច្បាប់</th>
                          <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1 text-center">ឈ្មោះបេសកកម្ម</th>
                        </tr>
                        <tr>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">សរុប</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">សុំច្បាប់</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">គ្មានច្បាប់</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">មកយឺត</th>
                          <th className="border border-slate-700 bg-slate-100 p-1 text-center">ចេញមុន</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(officialData.rows as OfficialPeriodRow[]).map((r, i) =>
                          r.isDenied ? (
                            <tr key={`${r.name}-${i}`}>
                              <td className="border border-slate-700 p-1 text-center">{r.no}</td>
                              <td className="border border-slate-700 p-1 whitespace-nowrap font-semibold">{r.name}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.gender}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.duty}</td>
                              <td colSpan={10} className="border border-slate-700 p-1 text-center text-slate-600">
                                {r.leaveType}
                              </td>
                            </tr>
                          ) : (
                            <tr key={`${r.name}-${i}`}>
                              <td className="border border-slate-700 p-1 text-center">{r.no}</td>
                              <td className="border border-slate-700 p-1 whitespace-nowrap font-semibold">{r.name}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.gender}</td>
                              <td className="border border-slate-700 p-1 text-center">{r.duty}</td>
                              <td className="border border-slate-700 p-1 text-center font-bold text-slate-800 tabular-nums">
                                {(r.workingDays ?? 0) > 0 ? toKhmerNum(r.workingDays!) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center font-bold text-emerald-700 tabular-nums">
                                {r.presentDays > 0 ? toKhmerNum(r.presentDays) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center font-bold tabular-nums">
                                {r.totalAbsent > 0 ? toKhmerNum(r.totalAbsent) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center text-purple-800 tabular-nums">
                                {r.leaveDays > 0 ? toKhmerNum(r.leaveDays) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center text-red-700 tabular-nums">
                                {r.absentDays > 0 ? toKhmerNum(r.absentDays) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center text-amber-800 tabular-nums">
                                {r.lateCount > 0 ? toKhmerNum(r.lateCount) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center text-blue-800 tabular-nums">
                                {r.earlyCount > 0 ? toKhmerNum(r.earlyCount) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-center font-bold text-sky-700 tabular-nums">
                                {r.missionDays > 0 ? toKhmerNum(r.missionDays) : ''}
                              </td>
                              <td className="border border-slate-700 p-1 text-[10px] text-purple-950">
                                {r.leaveReason || r.leaveType}
                              </td>
                              <td className="border border-slate-700 p-1 text-[10px] text-sky-950">
                                {r.missionName || ''}
                              </td>
                            </tr>
                          )
                        )}
                        {officialData.totals && (
                          <tr className="bg-blue-50 font-bold">
                            <td colSpan={4} className="border border-slate-700 p-1.5 text-right">
                              សរុបរួមបុគ្គលិកទាំងអស់៖
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.workingDays ?? 0)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.presentDays)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.totalAbsent)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.leaveDays)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.absentDays)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.lateCount)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.earlyCount)}
                            </td>
                            <td className="border border-slate-700 p-1 text-center tabular-nums">
                              {toKhmerNum(officialData.totals.missionDays)}
                            </td>
                            <td colSpan={2} className="border border-slate-700 p-1" />
                          </tr>
                        )}
                      </tbody>
                    </table>

                    <div className="flex justify-end mt-3 text-[11px] leading-relaxed">
                      <div className="text-center min-w-[260px] space-y-0.5">
                        <div>{officialDtFmt.lunarLine}</div>
                        <div>{officialSolarSignLine}</div>
                        <div className="font-bold mt-1">{signTitle}</div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= SUBTAB 2: DETAILED FILTER ================= */}
      {subTab === 'filter' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-blue-900 text-sm">ច្រោះតាមស្ថានភាព និងផ្នែក</h3>
            <ExportActionBar
              onExportPdf={handleExportDetailedPdf}
              onExportExcel={() => {
                if (!filteredDetailed.length) {
                  notify('គ្មានទិន្នន័យសម្រាប់ទាញយក!', 'warning');
                  return;
                }
                const rows = filteredDetailed.map((r, i) => ({
                  'ល.រ': i + 1,
                  ថ្ងៃ: r.date,
                  ឈ្មោះ: r.empName,
                  ផ្នែក: r.department,
                  ម៉ោង: r.timeDetails,
                  ស្ថានភាព: r.statusTags.map((t) => t.label).join(', '),
                  សម្គាល់: r.note,
                }));
                exportObjectsToExcel(rows, 'Report', `របាយការណ៍លម្អិត_${getTodayYMDLocal()}.xlsx`);
              }}
              printRef={detailedPrintRef}
              fileName={`របាយការណ៍លម្អិត_${getTodayYMDLocal()}`}
              orientation="landscape"
              shareTitle="របាយការណ៍វត្តមានលម្អិត — វិទ្យាល័យ ស្រែណូយ"
              shareText={`ចំនួន ${filteredDetailed.length} កំណត់ត្រា`}
              clearModuleKey="attendance"
              clearModuleLabel="ទិន្នន័យវត្តមានបុគ្គលិក"
              clearAuth={{ isAdmin, canManage: isAdmin }}
              canClearOnExport={isAdmin}
              onAfterClear={() => {
                void fetchDetailed();
              }}
              compact
            />
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទ</label>
                <select
                  value={dateMode}
                  onChange={(e) => setDateMode(e.target.value as 'today' | 'this_month' | 'custom')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="today">ថ្ងៃនេះ</option>
                  <option value="this_month">ខែនេះ</option>
                  <option value="custom">ចន្លោះថ្ងៃ</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ស្ថានភាព</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="ALL">ទាំងអស់</option>
                  <option value="ON_TIME">មកទាន់ពេល</option>
                  <option value="ABSENT">អវត្តមាន</option>
                  <option value="LATE">មកយឺត</option>
                  <option value="EARLY">ចេញមុន</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ស្វែងរក</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="ឈ្មោះ ឬ ផ្នែក..."
                    className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              </div>
              <div>
                <button
                  type="button"
                  onClick={fetchDetailed}
                  disabled={loadingDetailed}
                  className="w-full bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 rounded-xl font-bold"
                >
                  {loadingDetailed ? 'កំពុងវិភាគ...' : '🔍 ច្រោះ'}
                </button>
              </div>
            </div>

            {dateMode === 'custom' && (
              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ចាប់ពី</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ដល់</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-mono-num"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 font-semibold">
              សរុប៖ <b>{toKhmerNum(detailedCounts.total)}</b>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 font-semibold">
              អវត្តមាន៖ <b>{toKhmerNum(detailedCounts.absent)}</b>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
              មកយឺត៖ <b>{toKhmerNum(detailedCounts.late)}</b>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-semibold">
              ចេញមុន៖ <b>{toKhmerNum(detailedCounts.early)}</b>
            </span>
          </div>

          <div ref={detailedPrintRef} className="overflow-x-auto border border-slate-200 rounded-xl bg-white p-2">
            <div className="hidden print:block text-center pb-2 mb-2 border-b border-slate-200">
              <div className="font-muol text-xs text-slate-900">{info.orgName}</div>
              <div className="font-bold text-xs text-slate-800">របាយការណ៍លម្អិតវត្តមានបុគ្គលិក</div>
            </div>
            <table className="official-table">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th>ថ្ងៃ</th>
                  <th>ឈ្មោះ</th>
                  <th>ផ្នែក</th>
                  <th>ម៉ោង</th>
                  <th>ស្ថានភាព</th>
                  <th>សម្គាល់</th>
                </tr>
              </thead>
              <tbody>
                {filteredDetailed.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-6 text-slate-400">
                      ពុំមានទិន្នន័យទេ
                    </td>
                  </tr>
                ) : (
                  filteredDetailed.map((r, i) => (
                    <tr key={`${r.date}-${r.empName}-${i}`}>
                      <td className="text-center tabular-nums">{toKhmerNum(i + 1)}</td>
                      <td className="text-center font-mono-num whitespace-nowrap">{r.date}</td>
                      <td className="font-bold whitespace-nowrap">{r.empName}</td>
                      <td>{r.department}</td>
                      <td className="text-xs font-mono-num">{r.timeDetails}</td>
                      <td className="whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          {r.statusTags.map((t, ti) => {
                            const cls =
                              t.code === 'ABSENT'
                                ? 'bg-red-100 text-red-700'
                                : t.code === 'LATE'
                                ? 'bg-amber-100 text-amber-800'
                                : t.code === 'EARLY'
                                ? 'bg-blue-100 text-blue-700'
                                : t.code === 'PRESENT'
                                ? 'bg-emerald-100 text-emerald-700'
                                : t.code === 'LEAVE'
                                ? 'bg-purple-100 text-purple-700'
                                : t.code === 'MISSION'
                                ? 'bg-sky-100 text-sky-700'
                                : 'bg-slate-100 text-slate-600';
                            return (
                              <span
                                key={`${t.code}-${ti}`}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${cls}`}
                              >
                                {t.label}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td className="text-xs">{r.note || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="hidden print:flex justify-end mt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
              <div className="text-center min-w-[240px] space-y-0.5">
                <div>{detailedDtFmt.lunarLine}</div>
                <div>{detailedDtFmt.solarLine}</div>
                <div className="font-bold mt-1">{signTitle}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUBTAB 3: WEEKLY & MONTHLY PERFORMANCE TRENDS (RECHARTS) ================= */}
      {subTab === 'trends' && (
        <AttendanceTrendsView
          orgInfo={orgInfo}
          isAdmin={isAdmin}
          initialGranularity={trendsGranularity}
          granularitySignal={trendsGranularitySignal}
        />
      )}
          </section>
        </>
      )}

      {/* ================= BACKUP & DATA RECOVERY MODAL ================= */}
      {backupModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-emerald-800 text-white px-5 py-3.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>បម្រុងទុក និងស្ដារទិន្នន័យវត្តមានឡើងវិញ</span>
              </div>
              <button
                type="button"
                onClick={() => setBackupModalOpen(false)}
                aria-label="បិទ"
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">ទិន្នន័យបច្ចុប្បន្នក្នុងប្រព័ន្ធ</span>
                  <button
                    type="button"
                    onClick={fetchBackups}
                    disabled={loadingBackups}
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin' : ''}`} />
                    <span>ផ្ទុកឡើងវិញ</span>
                  </button>
                </div>
                {backupData?.currentCounts && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 tabular-nums">
                    <div className="bg-white border border-slate-200 rounded-lg p-2 text-center">
                      <div className="text-[10px] text-slate-500">បុគ្គលិក</div>
                      <div className="font-bold text-sm text-slate-900">
                        {toKhmerNum(backupData.currentCounts.employees)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2 text-center">
                      <div className="text-[10px] text-slate-500">វត្តមាន</div>
                      <div className="font-bold text-sm text-emerald-700">
                        {toKhmerNum(backupData.currentCounts.attendance)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2 text-center">
                      <div className="text-[10px] text-slate-500">សុំច្បាប់</div>
                      <div className="font-bold text-sm text-purple-700">
                        {toKhmerNum(backupData.currentCounts.leaves)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2 text-center">
                      <div className="text-[10px] text-slate-500">បេសកកម្ម</div>
                      <div className="font-bold text-sm text-sky-700">
                        {toKhmerNum(backupData.currentCounts.missions)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-lg p-2 text-center">
                      <div className="text-[10px] text-slate-500">សិស្ស</div>
                      <div className="font-bold text-sm text-violet-700">
                        {toKhmerNum(backupData.currentCounts.students)}
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={handleCreateBackup}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>បង្កើតចំណុចបម្រុងទុកឥឡូវនេះ</span>
                  </button>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={async () => {
                      setBackupBusy(true);
                      try {
                        const res = await fetch('/api/backups/download', { cache: 'no-store' });
                        if (!res.ok) throw new Error('download failed');
                        const blob = await res.blob();
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = `attendance_backup_${getTodayYMDLocal()}.json`;
                        link.click();
                        URL.revokeObjectURL(url);
                        notify('បានទាញយកឯកសារបម្រុងទុក (.json) រួចរាល់!', 'success');
                        await confirmClearModuleAfterExport({
                          moduleKey: 'full_backup',
                          moduleLabel: 'ទិន្នន័យប្រព័ន្ធទាំងមូល (Backup JSON)',
                          auth: { isAdmin, canManage: isAdmin },
                          confirmAction,
                          notify,
                          onCleared: () => {
                            void fetchBackups();
                            void fetchOfficial();
                          },
                        });
                      } catch {
                        notify('មិនអាចទាញយកឯកសារបម្រុងទុកបានទេ!', 'error');
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold disabled:opacity-60"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ទាញយកឯកសារបម្រុងទុក (.json)</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5 text-amber-700" />
                    <span>ស្ដារពីឯកសារ (.json)</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleUploadBackupFile}
                      disabled={backupBusy}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {backupData?.cloudBackup?.available && (
                <div className="bg-sky-50 border border-sky-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-bold text-sky-950 flex items-center gap-1.5">
                      <Cloud className="w-4 h-4 text-sky-700" />
                      <span>ចំណុចបម្រុងទុកស្វ័យប្រវត្តិលើពពក (Cloud)</span>
                    </div>
                    <div className="text-[11px] text-sky-800 tabular-nums">
                      ធ្វើបច្ចុប្បន្នភាព៖ {backupData.cloudBackup.updatedAt || '-'} · វត្តមាន{' '}
                      {toKhmerNum(backupData.cloudBackup.counts?.attendance || 0)} · សុំច្បាប់{' '}
                      {toKhmerNum(backupData.cloudBackup.counts?.leaves || 0)} · បេសកកម្ម{' '}
                      {toKhmerNum(backupData.cloudBackup.counts?.missions || 0)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => handleRestoreBackup({ source: 'cloud' }, 'ចំណុចបម្រុងទុកលើពពក')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>ស្ដារពីពពក</span>
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="font-bold text-slate-800">
                  ប្រវត្តិចំណុចបម្រុងទុកស្វ័យប្រវត្តិ ({toKhmerNum(backupData?.backups?.length || 0)})
                  {!isSuperAdmin && (
                    <span className="font-normal text-slate-500 ml-1">
                      (រក្សាទុកដោយស្វ័យប្រវត្តិរាល់ពេលមានការកែប្រែទិន្នន័យ)
                    </span>
                  )}
                </div>
                {loadingBackups && !backupData ? (
                  <div className="text-center py-6 text-slate-400">កំពុងផ្ទុកបញ្ជីបម្រុងទុក...</div>
                ) : !backupData?.backups?.length ? (
                  <div className="text-center py-6 text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
                    មិនទាន់មានចំណុចបម្រុងទុកទេ — សូមចុច «បង្កើតចំណុចបម្រុងទុកឥឡូវនេះ»
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                    {backupData.backups.map((b) => (
                      <div
                        key={b.id}
                        className="px-3 py-2.5 bg-white hover:bg-slate-50 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 font-mono-num">
                            {b.createdAt}{' '}
                            <span className="ml-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-sans">
                              {b.label === 'manual'
                                ? 'រក្សាទុកដោយដៃ'
                                : b.label === 'pre-restore'
                                ? 'មុនពេលស្ដារ'
                                : 'ស្វ័យប្រវត្តិ'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            វត្តមាន {toKhmerNum(b.counts.attendance)} · សុំច្បាប់{' '}
                            {toKhmerNum(b.counts.leaves)} · បេសកកម្ម{' '}
                            {toKhmerNum(b.counts.missions)} · សិស្ស {toKhmerNum(b.counts.students)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={backupBusy}
                          onClick={() => handleRestoreBackup({ backupId: b.id }, b.createdAt)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold disabled:opacity-50 shrink-0"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>ស្ដារមកវិញ</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
