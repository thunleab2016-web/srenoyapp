import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowUpDown,
  BarChart3,
  Bookmark,
  Calendar,
  RefreshCw,
  Search,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import type { OrgInfo } from '../types';
import { auth } from '../lib/firebase';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';

interface MonthlyTrendPoint {
  year?: number;
  month: number;
  monthKey: string;
  monthLabel: string;
  monthLabelEn: string;
  expectedWorkDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  earlyOutDays: number;
  missionDays: number;
  leaveDays: number;
  absentDays: number;
  attendanceRate: number | null;
  punctualityRate: number | null;
  absenceRate: number | null;
  hasData: boolean;
}

interface StaffPerformanceRow {
  id: string;
  name: string;
  gender: string;
  duty: string;
  subject: string;
  expectedWorkDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  earlyOutDays: number;
  missionDays: number;
  leaveDays: number;
  absentDays: number;
  attendanceRate: number | null;
  punctualityRate: number | null;
  monthlyRates: Array<{
    month: number;
    monthKey?: string;
    rate: number | null;
    presentDays: number;
    expectedWorkDays: number;
  }>;
}

interface WeeklyTrendPoint {
  weekKey: string;
  weekStart: string;
  weekEnd: string;
  weekLabel: string;
  weekRangeLabel: string;
  expectedWorkDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  earlyOutDays: number;
  missionDays: number;
  leaveDays: number;
  absentDays: number;
  attendanceRate: number | null;
  punctualityRate: number | null;
  absenceRate: number | null;
  hasData: boolean;
}

interface UnifiedChartPoint {
  key: string;
  axisLabel: string;
  tooltipTitle: string;
  expectedWorkDays: number;
  presentDays: number;
  onTimeDays: number;
  lateDays: number;
  earlyOutDays: number;
  missionDays: number;
  leaveDays: number;
  absentDays: number;
  attendanceRate: number | null;
  punctualityRate: number | null;
  absenceRate: number | null;
  hasData: boolean;
}

interface AttendanceTrendsResponse {
  success: boolean;
  year: number;
  rangeStart: string;
  rangeEnd: string;
  spansMultipleYears?: boolean;
  employeeFilter: string;
  dutyFilter: string;
  availableYears: number[];
  duties: string[];
  staffOptions: Array<{ id: string; name: string; duty: string }>;
  summary: {
    staffCount: number;
    activeMonthsCount: number;
    totalMonthsCount?: number;
    activeWeeksCount?: number;
    totalWeeksCount?: number;
    expectedWorkDays: number;
    presentDays: number;
    onTimeDays: number;
    lateDays: number;
    earlyOutDays: number;
    missionDays: number;
    leaveDays: number;
    absentDays: number;
    overallAttendanceRate: number | null;
    overallPunctualityRate: number | null;
    bestMonth: { month: number; label: string; rate: number | null } | null;
    lowestMonth: { month: number; label: string; rate: number | null } | null;
    bestWeek?: { weekKey: string; label: string; rate: number | null } | null;
    lowestWeek?: { weekKey: string; label: string; rate: number | null } | null;
  };
  monthly: MonthlyTrendPoint[];
  weekly?: WeeklyTrendPoint[];
  staffBreakdown: StaffPerformanceRow[];
}

interface SavedRangeItem {
  id: number;
  label: string;
  startDate: string;
  endDate: string;
  dutyFilter: string;
  employeeFilter: string;
}

interface AttendanceTrendsViewProps {
  orgInfo: OrgInfo;
  isAdmin?: boolean;
  defaultEmployee?: string;
  initialGranularity?: 'weekly' | 'monthly';
  granularitySignal?: number;
}

type GranularityMode = 'weekly' | 'monthly';
type ChartMode = 'rates' | 'volume';
type SortKey = 'attendanceRate' | 'punctualityRate' | 'absentDays' | 'name';
type PresetKey =
  | 'last_4_weeks'
  | 'last_8_weeks'
  | 'last_12_weeks'
  | 'full_year'
  | 'this_month'
  | 'last_3_months'
  | 'term_1'
  | 'term_2'
  | 'custom';

function formatRate(rate: number | null): string {
  if (rate === null || Number.isNaN(rate)) return '—';
  return `${rate.toFixed(1)}%`;
}

function getPerformanceLabel(rate: number | null): { text: string; tone: string } {
  if (rate === null) return { text: 'មិនទាន់មានទិន្នន័យ', tone: 'text-slate-500' };
  if (rate >= 90) return { text: 'ល្អប្រសើរ', tone: 'text-emerald-700' };
  if (rate >= 75) return { text: 'មធ្យម', tone: 'text-amber-700' };
  return { text: 'ត្រូវតាមដាន', tone: 'text-red-700' };
}

function formatYmdDisplay(ymd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, d] = ymd.split('-');
  return `${toKhmerNum(d)}/${toKhmerNum(m)}/${toKhmerNum(y)}`;
}

function getMonthBounds(year: number, month1Based: number): { start: string; end: string } {
  const mStr = String(month1Based).padStart(2, '0');
  const lastDay = new Date(year, month1Based, 0).getDate();
  return {
    start: `${year}-${mStr}-01`,
    end: `${year}-${mStr}-${String(lastDay).padStart(2, '0')}`,
  };
}

function shiftMonthStart(todayYMD: string, monthsBack: number): string {
  const y = parseInt(todayYMD.slice(0, 4), 10);
  const m = parseInt(todayYMD.slice(5, 7), 10);
  const d = new Date(y, m - 1 - monthsBack, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function shiftDaysBack(todayYMD: string, daysBack: number): string {
  const dt = new Date(`${todayYMD}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return todayYMD;
  dt.setDate(dt.getDate() - daysBack);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function AttendanceTrendsView({
  orgInfo,
  isAdmin = true,
  defaultEmployee = 'ALL',
  initialGranularity = 'weekly',
  granularitySignal = 0,
}: AttendanceTrendsViewProps) {
  const { notify } = useUi();
  const todayYMD = useMemo(() => getTodayYMDLocal(), []);
  const currentYear = useMemo(() => parseInt(todayYMD.slice(0, 4), 10) || new Date().getFullYear(), [todayYMD]);
  const currentMonth = useMemo(() => parseInt(todayYMD.slice(5, 7), 10) || 1, [todayYMD]);

  const [granularity, setGranularity] = useState<GranularityMode>(initialGranularity);
  const [year, setYear] = useState<number>(currentYear);
  const [startDate, setStartDate] = useState<string>(() =>
    initialGranularity === 'weekly' ? shiftDaysBack(getTodayYMDLocal(), 83) : `${currentYear}-01-01`
  );
  const [endDate, setEndDate] = useState<string>(() =>
    initialGranularity === 'weekly' ? getTodayYMDLocal() : `${currentYear}-12-31`
  );
  const [activePreset, setActivePreset] = useState<PresetKey>(
    initialGranularity === 'weekly' ? 'last_12_weeks' : 'full_year'
  );

  const [employeeFilter, setEmployeeFilter] = useState<string>(defaultEmployee || 'ALL');
  const [dutyFilter, setDutyFilter] = useState<string>('ALL');
  const [chartMode, setChartMode] = useState<ChartMode>('rates');
  const [searchQ, setSearchQ] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('attendanceRate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [data, setData] = useState<AttendanceTrendsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (granularitySignal > 0) {
      setGranularity(initialGranularity);
      if (initialGranularity === 'weekly') {
        setYear(currentYear);
        setStartDate(shiftDaysBack(todayYMD, 83));
        setEndDate(todayYMD);
        setActivePreset('last_12_weeks');
      } else {
        setYear(currentYear);
        setStartDate(`${currentYear}-01-01`);
        setEndDate(`${currentYear}-12-31`);
        setActivePreset('full_year');
      }
    }
  }, [granularitySignal, initialGranularity, currentYear, todayYMD]);

  // Optional saved date ranges for signed-in Google accounts
  const [isFirebaseSignedIn, setIsFirebaseSignedIn] = useState<boolean>(Boolean(auth.currentUser));
  const [savedRanges, setSavedRanges] = useState<SavedRangeItem[]>([]);
  const [showSaveInput, setShowSaveInput] = useState(false);
  const [newRangeLabel, setNewRangeLabel] = useState('');
  const [savingRange, setSavingRange] = useState(false);

  const printRef = useRef<HTMLDivElement>(null);
  const dtFmt = useMemo(
    () => getKhmerFormattedDates(undefined, orgInfo.placeShort),
    [orgInfo.placeShort]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setIsFirebaseSignedIn(Boolean(fbUser));
    });
    return () => unsub();
  }, []);

  const fetchSavedRanges = useCallback(async () => {
    if (!isFirebaseSignedIn) {
      setSavedRanges([]);
      return;
    }
    try {
      const res = await apiGet<{ success: boolean; ranges?: SavedRangeItem[] }>('/api/reports/saved-ranges');
      if (res.success && Array.isArray(res.ranges)) {
        setSavedRanges(res.ranges);
      }
    } catch {
      // Silently ignore when unauthenticated or unavailable
    }
  }, [isFirebaseSignedIn]);

  useEffect(() => {
    fetchSavedRanges();
  }, [fetchSavedRanges]);

  const loadTrends = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({
        year: String(year),
        startDate,
        endDate,
        employee: employeeFilter,
        duty: dutyFilter,
      });
      const res = await apiGet<AttendanceTrendsResponse>(
        `/api/reports/attendance-trends?${qs.toString()}`
      );
      if (res.success) {
        setData(res);
      } else {
        setErrorMsg('មិនអាចទាញទិន្នន័យនិន្នាការវត្តមានបានទេ។');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'មានបញ្ហាក្នុងការទាញទិន្នន័យនិន្នាការវត្តមាន។');
    } finally {
      setLoading(false);
    }
  }, [year, startDate, endDate, employeeFilter, dutyFilter]);

  useEffect(() => {
    loadTrends();
  }, [loadTrends]);

  const handleYearChange = (nextYear: number) => {
    setYear(nextYear);
    setStartDate(`${nextYear}-01-01`);
    setEndDate(`${nextYear}-12-31`);
    setActivePreset('full_year');
  };

  const handleStartDateChange = (nextStart: string) => {
    if (!nextStart) return;
    setStartDate(nextStart);
    if (endDate && nextStart > endDate) {
      setEndDate(nextStart);
    }
    const parsedY = parseInt(nextStart.slice(0, 4), 10);
    if (Number.isFinite(parsedY)) setYear(parsedY);
    setActivePreset('custom');
  };

  const handleEndDateChange = (nextEnd: string) => {
    if (!nextEnd) return;
    setEndDate(nextEnd);
    if (startDate && nextEnd < startDate) {
      setStartDate(nextEnd);
    }
    const parsedY = parseInt(nextEnd.slice(0, 4), 10);
    if (Number.isFinite(parsedY)) setYear(parsedY);
    setActivePreset('custom');
  };

  const handleGranularityChange = (next: GranularityMode) => {
    setGranularity(next);
    if (next === 'weekly' && activePreset === 'full_year') {
      setYear(currentYear);
      setStartDate(shiftDaysBack(todayYMD, 83));
      setEndDate(todayYMD);
      setActivePreset('last_12_weeks');
    } else if (
      next === 'monthly' &&
      (activePreset === 'last_4_weeks' || activePreset === 'last_8_weeks' || activePreset === 'last_12_weeks')
    ) {
      setYear(currentYear);
      setStartDate(`${currentYear}-01-01`);
      setEndDate(`${currentYear}-12-31`);
      setActivePreset('full_year');
    }
  };

  const applyPreset = (preset: PresetKey) => {
    if (preset === 'last_4_weeks') {
      setGranularity('weekly');
      setYear(currentYear);
      setStartDate(shiftDaysBack(todayYMD, 27));
      setEndDate(todayYMD);
    } else if (preset === 'last_8_weeks') {
      setGranularity('weekly');
      setYear(currentYear);
      setStartDate(shiftDaysBack(todayYMD, 55));
      setEndDate(todayYMD);
    } else if (preset === 'last_12_weeks') {
      setGranularity('weekly');
      setYear(currentYear);
      setStartDate(shiftDaysBack(todayYMD, 83));
      setEndDate(todayYMD);
    } else if (preset === 'full_year') {
      setStartDate(`${year}-01-01`);
      setEndDate(`${year}-12-31`);
    } else if (preset === 'this_month') {
      const bounds = getMonthBounds(currentYear, currentMonth);
      setYear(currentYear);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    } else if (preset === 'last_3_months') {
      setYear(currentYear);
      setStartDate(shiftMonthStart(todayYMD, 2));
      setEndDate(todayYMD);
    } else if (preset === 'term_1') {
      // Academic Semester 1 in Cambodia: Nov -> Mar
      const termStartYear = currentMonth >= 11 ? currentYear : year - 1;
      setYear(termStartYear + 1);
      setStartDate(`${termStartYear}-11-01`);
      setEndDate(`${termStartYear + 1}-03-31`);
    } else if (preset === 'term_2') {
      // Academic Semester 2 in Cambodia: Apr -> Aug
      setStartDate(`${year}-04-01`);
      setEndDate(`${year}-08-31`);
    }
    setActivePreset(preset);
  };

  const handleSaveCurrentRange = async () => {
    const cleanLabel = newRangeLabel.trim();
    if (!cleanLabel) {
      notify('សូមបញ្ចូលឈ្មោះសម្រាប់ចន្លោះកាលបរិច្ឆេទនេះ!', 'warning');
      return;
    }
    setSavingRange(true);
    try {
      const res = await apiPost<{ success: boolean; range?: SavedRangeItem; message?: string }>(
        '/api/reports/saved-ranges',
        {
          label: cleanLabel,
          startDate,
          endDate,
          dutyFilter,
          employeeFilter,
        }
      );
      if (res.success && res.range) {
        setSavedRanges((prev) => [res.range!, ...prev]);
        setNewRangeLabel('');
        setShowSaveInput(false);
        notify('បានរក្សាទុកចន្លោះកាលបរិច្ឆេទដោយជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
    } finally {
      setSavingRange(false);
    }
  };

  const handleDeleteSavedRange = async (id: number) => {
    try {
      const res = await apiDelete<{ success: boolean }>(`/api/reports/saved-ranges/${id}`);
      if (res.success) {
        setSavedRanges((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      notify('មិនអាចលុបធាតុនេះបានទេ!', 'error');
    }
  };

  const handleApplySavedRange = (item: SavedRangeItem) => {
    setStartDate(item.startDate);
    setEndDate(item.endDate);
    const parsedY = parseInt(item.endDate.slice(0, 4), 10);
    if (Number.isFinite(parsedY)) setYear(parsedY);
    setDutyFilter(item.dutyFilter || 'ALL');
    setEmployeeFilter(item.employeeFilter || 'ALL');
    setActivePreset('custom');
  };

  const handleSort = (nextKey: SortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === 'name' ? 'asc' : 'desc');
    }
  };

  const filteredStaff = useMemo(() => {
    if (!data) return [];
    const q = searchQ.trim().toLowerCase();
    const list = q
      ? data.staffBreakdown.filter((s) =>
          `${s.name} ${s.duty} ${s.subject}`.toLowerCase().includes(q)
        )
      : [...data.staffBreakdown];

    list.sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'name') {
        return a.name.localeCompare(b.name, 'km') * dir;
      }
      const va = a[sortKey] ?? -1;
      const vb = b[sortKey] ?? -1;
      if (va === vb) return a.name.localeCompare(b.name, 'km');
      return (va - vb) * dir;
    });
    return list;
  }, [data, searchQ, sortKey, sortDir]);

  const effectiveRangeStart = data?.rangeStart || startDate;
  const effectiveRangeEnd = data?.rangeEnd || endDate;
  const rangeDisplayLabel = `${formatYmdDisplay(effectiveRangeStart)} — ${formatYmdDisplay(effectiveRangeEnd)}`;

  const handleExportExcel = () => {
    if (!data) {
      notify('មិនទាន់មានទិន្នន័យសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    if (granularity === 'weekly' && data.weekly && data.weekly.length > 0) {
      const weeklyRows = data.weekly.map((w) => ({
        សប្តាហ៍: w.weekRangeLabel,
        ចាប់ពីថ្ងៃ: w.weekStart,
        ដល់ថ្ងៃ: w.weekEnd,
        ថ្ងៃត្រូវធ្វើការ: w.expectedWorkDays,
        វត្តមាន: w.presentDays,
        ទាន់ពេល: w.onTimeDays,
        មកយឺត: w.lateDays,
        បេសកកម្ម: w.missionDays,
        មានច្បាប់: w.leaveDays,
        អវត្តមានគ្មានច្បាប់: w.absentDays,
        'អត្រាវត្តមាន (%)': w.attendanceRate ?? '',
        'អត្រាទាន់ពេល (%)': w.punctualityRate ?? '',
      }));
      exportObjectsToExcel(
        weeklyRows,
        `WeeklyTrends_${effectiveRangeStart}_${effectiveRangeEnd}`,
        `និន្នាការវត្តមានប្រចាំសប្តាហ៍_${effectiveRangeStart}_ដល់_${effectiveRangeEnd}.xlsx`
      );
      return;
    }
    const monthlyRows = data.monthly.map((m) => ({
      ខែ: m.year ? `${m.monthLabel} (${m.year})` : `${m.monthLabel} ${year}`,
      ថ្ងៃត្រូវធ្វើការ: m.expectedWorkDays,
      វត្តមាន: m.presentDays,
      ទាន់ពេល: m.onTimeDays,
      មកយឺត: m.lateDays,
      បេសកកម្ម: m.missionDays,
      មានច្បាប់: m.leaveDays,
      អវត្តមានគ្មានច្បាប់: m.absentDays,
      'អត្រាវត្តមាន (%)': m.attendanceRate ?? '',
      'អត្រាទាន់ពេល (%)': m.punctualityRate ?? '',
    }));
    exportObjectsToExcel(
      monthlyRows,
      `MonthlyTrends_${effectiveRangeStart}_${effectiveRangeEnd}`,
      `និន្នាការអត្រាវត្តមាន_${effectiveRangeStart}_ដល់_${effectiveRangeEnd}.xlsx`
    );
  };

  const chartSeries = useMemo<UnifiedChartPoint[]>(() => {
    if (!data) return [];
    if (granularity === 'weekly') {
      const rawWeeks = data.weekly || [];
      const activeWeeks = rawWeeks.filter((w) => w.hasData);
      const source = rawWeeks.length > 18 && activeWeeks.length > 0 ? activeWeeks : rawWeeks;
      return source.map((w) => ({
        key: w.weekKey,
        axisLabel: w.weekLabel,
        tooltipTitle: `សប្តាហ៍ ${w.weekRangeLabel} (${w.weekStart})`,
        expectedWorkDays: w.expectedWorkDays,
        presentDays: w.presentDays,
        onTimeDays: w.onTimeDays,
        lateDays: w.lateDays,
        earlyOutDays: w.earlyOutDays,
        missionDays: w.missionDays,
        leaveDays: w.leaveDays,
        absentDays: w.absentDays,
        attendanceRate: w.attendanceRate,
        punctualityRate: w.punctualityRate,
        absenceRate: w.absenceRate,
        hasData: w.hasData,
      }));
    }
    return (data.monthly || []).map((m) => {
      const ptYear = m.year || year;
      return {
        key: m.monthKey,
        axisLabel: m.monthLabel,
        tooltipTitle: `ខែ${m.monthLabel} ${!data.spansMultipleYears ? toKhmerNum(ptYear) : ''} (${m.monthLabelEn})`,
        expectedWorkDays: m.expectedWorkDays,
        presentDays: m.presentDays,
        onTimeDays: m.onTimeDays,
        lateDays: m.lateDays,
        earlyOutDays: m.earlyOutDays,
        missionDays: m.missionDays,
        leaveDays: m.leaveDays,
        absentDays: m.absentDays,
        attendanceRate: m.attendanceRate,
        punctualityRate: m.punctualityRate,
        absenceRate: m.absenceRate,
        hasData: m.hasData,
      };
    });
  }, [data, granularity, year]);

  const summary = data?.summary;
  const totalMonthsInRange = summary?.totalMonthsCount || data?.monthly?.length || 12;
  const totalWeeksInRange = summary?.totalWeeksCount || data?.weekly?.length || 0;
  const hasAnyData = Boolean(summary && summary.expectedWorkDays > 0);
  const overallStatus = getPerformanceLabel(summary?.overallAttendanceRate ?? null);
  const hasActiveFilters =
    employeeFilter !== 'ALL' ||
    dutyFilter !== 'ALL' ||
    (granularity === 'monthly' &&
      (startDate !== `${currentYear}-01-01` || endDate !== `${currentYear}-12-31`));

  return (
    <div className="space-y-5">
      {/* Header & Interactive Filter Controls */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="font-muol text-sm md:text-base text-slate-900">
              {granularity === 'weekly'
                ? 'និន្នាការអត្រាវត្តមានបុគ្គលិកប្រចាំសប្តាហ៍'
                : 'និន្នាការអត្រាវត្តមានបុគ្គលិកប្រចាំខែ'}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>{orgInfo.orgName}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-medium text-slate-700">{rangeDisplayLabel}</span>
              {employeeFilter !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-800">{employeeFilter}</span>
                </>
              )}
              {dutyFilter !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-800">{dutyFilter}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ExportActionBar
              compact
              onExportExcel={handleExportExcel}
              printRef={printRef}
              fileName={`និន្នាការអត្រាវត្តមាន_${effectiveRangeStart}_${effectiveRangeEnd}`}
              orientation="landscape"
              shareTitle={`និន្នាការអត្រាវត្តមាន (${effectiveRangeStart} — ${effectiveRangeEnd})`}
              shareText={`${orgInfo.orgName} — អត្រាវត្តមានមធ្យម ${formatRate(summary?.overallAttendanceRate ?? null)}`}
              clearModuleKey="attendance"
              clearModuleLabel="ទិន្នន័យវត្តមានបុគ្គលិក"
              clearAuth={{ isAdmin, canManage: isAdmin }}
              canClearOnExport={isAdmin}
            />
          </div>
        </div>

        {/* Date Range & Filter Bar */}
        <div className="flex flex-wrap items-end gap-2.5 text-xs">
          {/* Start Date Picker */}
          <div className="min-w-[148px] flex-1 sm:flex-none">
            <label
              htmlFor="trends-start-date"
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 mb-1"
            >
              <Calendar className="w-3 h-3 text-slate-400" />
              <span>ចាប់ពីថ្ងៃទី</span>
            </label>
            <input
              id="trends-start-date"
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(e) => handleStartDateChange(e.target.value)}
              className="w-full px-2.5 py-2 min-h-[38px] border border-slate-300 rounded-lg bg-white font-semibold text-slate-900 tabular-nums"
            />
          </div>

          {/* End Date Picker */}
          <div className="min-w-[148px] flex-1 sm:flex-none">
            <label
              htmlFor="trends-end-date"
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 mb-1"
            >
              <Calendar className="w-3 h-3 text-slate-400" />
              <span>ដល់ថ្ងៃទី</span>
            </label>
            <input
              id="trends-end-date"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => handleEndDateChange(e.target.value)}
              className="w-full px-2.5 py-2 min-h-[38px] border border-slate-300 rounded-lg bg-white font-semibold text-slate-900 tabular-nums"
            />
          </div>

          {/* Quick Year Selector */}
          <div className="min-w-[106px]">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">ឆ្នាំ</label>
            <select
              value={year}
              onChange={(e) => handleYearChange(Number(e.target.value))}
              className="w-full px-2.5 py-2 min-h-[38px] border border-slate-300 rounded-lg bg-white font-semibold text-slate-900 tabular-nums"
            >
              {(data?.availableYears || [currentYear - 1, currentYear, currentYear + 1]).map((y) => (
                <option key={y} value={y}>
                  {toKhmerNum(y)} ({y})
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[155px] flex-1 sm:flex-none">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">តួនាទី / ផ្នែក</label>
            <select
              value={dutyFilter}
              onChange={(e) => {
                setDutyFilter(e.target.value);
                setEmployeeFilter('ALL');
              }}
              className="w-full px-2.5 py-2 min-h-[38px] border border-slate-300 rounded-lg bg-white font-medium text-slate-900"
            >
              <option value="ALL">តួនាទីទាំងអស់</option>
              {(data?.duties || []).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[180px] flex-1 sm:flex-none">
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">បុគ្គលិក</label>
            <select
              value={employeeFilter}
              onChange={(e) => setEmployeeFilter(e.target.value)}
              className="w-full px-2.5 py-2 min-h-[38px] border border-slate-300 rounded-lg bg-white font-medium text-slate-900"
            >
              <option value="ALL">បុគ្គលិកទាំងអស់ ({toKhmerNum(data?.staffOptions?.length || 0)} នាក់)</option>
              {(data?.staffOptions || []).map((st) => (
                <option key={st.id || st.name} value={st.name}>
                  {st.name}
                  {st.duty ? ` (${st.duty})` : ''}
                </option>
              ))}
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setYear(currentYear);
                setStartDate(`${currentYear}-01-01`);
                setEndDate(`${currentYear}-12-31`);
                setActivePreset('full_year');
                setEmployeeFilter('ALL');
                setDutyFilter('ALL');
              }}
              className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>កំណត់ឡើងវិញ</span>
            </button>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* Weekly / Monthly Granularity Segmented Control */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80">
              <button
                type="button"
                onClick={() => handleGranularityChange('weekly')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  granularity === 'weekly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ប្រចាំសប្តាហ៍
              </button>
              <button
                type="button"
                onClick={() => handleGranularityChange('monthly')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  granularity === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ប្រចាំខែ
              </button>
            </div>

            {/* Chart Mode Segmented Control */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setChartMode('rates')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'rates'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>អត្រា (%)</span>
              </button>
              <button
                type="button"
                onClick={() => setChartMode('volume')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'volume'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>ចំនួនថ្ងៃ</span>
              </button>
            </div>

            <button
              type="button"
              onClick={loadTrends}
              disabled={loading}
              aria-label="ផ្ទុកទិន្នន័យឡើងវិញ"
              className="inline-flex items-center justify-center px-3 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Quick Term / Period Presets + Optional Saved Ranges */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500 mr-1">ជម្រើសរហ័ស៖</span>
            {(
              [
                { id: 'last_4_weeks', label: '៤ សប្តាហ៍ចុងក្រោយ' },
                { id: 'last_8_weeks', label: '៨ សប្តាហ៍ចុងក្រោយ' },
                { id: 'last_12_weeks', label: '១២ សប្តាហ៍ចុងក្រោយ' },
                { id: 'this_month', label: 'ខែនេះ' },
                { id: 'last_3_months', label: '៣ ខែចុងក្រោយ' },
                { id: 'full_year', label: `ពេញឆ្នាំ ${toKhmerNum(year)}` },
                { id: 'term_1', label: 'ឆមាសទី ១' },
                { id: 'term_2', label: 'ឆមាសទី ២' },
              ] as const
            ).map((preset) => {
              const active = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset.id)}
                  className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {isFirebaseSignedIn && (
            <div className="flex flex-wrap items-center gap-1.5">
              {showSaveInput ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newRangeLabel}
                    onChange={(e) => setNewRangeLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveCurrentRange();
                    }}
                    placeholder="ឈ្មោះចន្លោះ (ឧ. ត្រីមាសទី ១)"
                    className="px-2.5 py-1 min-h-[30px] text-xs border border-slate-300 rounded-md bg-white text-slate-900 w-44"
                  />
                  <button
                    type="button"
                    disabled={savingRange}
                    onClick={handleSaveCurrentRange}
                    className="px-2.5 py-1 min-h-[30px] rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                  >
                    រក្សាទុក
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSaveInput(false);
                      setNewRangeLabel('');
                    }}
                    className="px-2 py-1 min-h-[30px] rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSaveInput(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  <Bookmark className="w-3 h-3 text-slate-500" />
                  <span>រក្សាទុកចន្លោះនេះ</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Saved Custom Ranges Strip (shown only when user has saved items) */}
        {isFirebaseSignedIn && savedRanges.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 text-[11px]">
            <span className="text-slate-500 font-semibold mr-1">ចន្លោះដែលបានរក្សាទុក៖</span>
            {savedRanges.map((item) => {
              const isSelected =
                item.startDate === startDate &&
                item.endDate === endDate &&
                (item.dutyFilter || 'ALL') === dutyFilter &&
                (item.employeeFilter || 'ALL') === employeeFilter;
              return (
                <div
                  key={item.id}
                  className={`inline-flex items-center rounded-md border overflow-hidden ${
                    isSelected
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleApplySavedRange(item)}
                    className="px-2 py-1 font-semibold hover:bg-slate-50 whitespace-nowrap"
                    title={`${item.startDate} — ${item.endDate}`}
                  >
                    {item.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSavedRange(item.id)}
                    aria-label="លុប"
                    className="px-1.5 py-1 text-slate-400 hover:text-red-600 hover:bg-red-50 border-l border-slate-200"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="border border-red-200 bg-red-50/70 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={loadTrends}
            className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800 whitespace-nowrap shrink-0"
          >
            ព្យាយាមម្ដងទៀត
          </button>
        </div>
      )}

      {/* Printable Report Body */}
      <div ref={printRef} className="space-y-6 bg-white">
        {/* KPI Summary Strip */}
        {loading && !data ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="p-4 space-y-2">
                <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
                <div className="h-7 w-20 bg-slate-100 rounded animate-pulse" />
                <div className="h-3 w-28 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50/40">
            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 font-medium">អត្រាវត្តមានមធ្យម</div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num">
                {formatRate(summary?.overallAttendanceRate ?? null)}
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className={`font-semibold ${overallStatus.tone}`}>{overallStatus.text}</span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="text-slate-500 tabular-nums">គោលដៅ 90%</span>
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 font-medium">អត្រាមកទាន់ពេល</div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums font-mono-num">
                {formatRate(summary?.overallPunctualityRate ?? null)}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                ទាន់ពេល {toKhmerNum(summary?.onTimeDays || 0)} · មកយឺត {toKhmerNum(summary?.lateDays || 0)}
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 font-medium">វត្តមាន & បេសកកម្ម</div>
              <div className="text-2xl font-bold text-emerald-700 tabular-nums font-mono-num">
                {toKhmerNum((summary?.presentDays || 0) + (summary?.missionDays || 0))}
                <span className="text-xs font-normal text-slate-500 ml-1">
                  / {toKhmerNum(summary?.expectedWorkDays || 0)} ថ្ងៃ
                </span>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                វត្តមាន {toKhmerNum(summary?.presentDays || 0)} · បេសកកម្ម {toKhmerNum(summary?.missionDays || 0)}
              </div>
            </div>

            <div className="p-4 space-y-1">
              <div className="text-xs text-slate-500 font-medium">ច្បាប់ឈប់សម្រាក & អវត្តមាន</div>
              <div className="text-2xl font-bold text-red-700 tabular-nums font-mono-num">
                {toKhmerNum((summary?.leaveDays || 0) + (summary?.absentDays || 0))}
                <span className="text-xs font-normal text-slate-500 ml-1">ថ្ងៃ</span>
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                មានច្បាប់ {toKhmerNum(summary?.leaveDays || 0)} · គ្មានច្បាប់ {toKhmerNum(summary?.absentDays || 0)}
              </div>
            </div>
          </div>
        )}

        {/* Main Recharts Visualization */}
        <div className="border border-slate-200 rounded-xl p-4 md:p-5 bg-white space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                {chartMode === 'rates'
                  ? `ក្រាហ្វិកនិន្នាការអត្រាវត្តមាន${granularity === 'weekly' ? 'ប្រចាំសប្តាហ៍' : 'ប្រចាំខែ'} និងភាពទាន់ពេល (${rangeDisplayLabel})`
                  : `ក្រាហ្វិកប្រៀបធៀបចំនួនថ្ងៃវត្តមាន${granularity === 'weekly' ? 'ប្រចាំសប្តាហ៍' : 'ប្រចាំខែ'} (${rangeDisplayLabel})`}
              </h4>
              <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 mt-0.5 tabular-nums">
                <span>បុគ្គលិក {toKhmerNum(summary?.staffCount || 0)} នាក់</span>
                <span aria-hidden="true">·</span>
                {granularity === 'weekly' ? (
                  <span>
                    សប្តាហ៍ដែលមានទិន្នន័យ {toKhmerNum(summary?.activeWeeksCount || 0)} / {toKhmerNum(totalWeeksInRange)} សប្តាហ៍
                  </span>
                ) : (
                  <span>
                    ខែដែលមានទិន្នន័យ {toKhmerNum(summary?.activeMonthsCount || 0)} / {toKhmerNum(totalMonthsInRange)} ខែ
                  </span>
                )}
                {granularity === 'weekly' && summary?.bestWeek ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-medium">
                      ខ្ពស់បំផុត៖ សប្តាហ៍ {summary.bestWeek.label} ({formatRate(summary.bestWeek.rate)})
                    </span>
                  </>
                ) : granularity === 'monthly' && summary?.bestMonth ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-medium">
                      ខ្ពស់បំផុត៖ ខែ{summary.bestMonth.label} ({formatRate(summary.bestMonth.rate)})
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          {loading && !data ? (
            <div className="h-[340px] w-full bg-slate-50 rounded-lg animate-pulse" />
          ) : !hasAnyData ? (
            <div className="h-[300px] flex flex-col items-center justify-center text-center px-4 bg-slate-50/70 rounded-lg border border-dashed border-slate-200 space-y-2">
              <TrendingUp className="w-7 h-7 text-slate-400" />
              <div className="text-sm font-bold text-slate-800">
                មិនទាន់មានទិន្នន័យវត្តមានក្នុងចន្លោះ {rangeDisplayLabel} ទេ
              </div>
              <p className="text-xs text-slate-500 max-w-md">
                សូមជ្រើសរើសចន្លោះកាលបរិច្ឆេទផ្សេងទៀត ឬចុះវត្តមាន/នាំចូលទិន្នន័យវត្តមាន ដើម្បីមើលក្រាហ្វិកនិន្នាការ។
              </p>
              {(startDate !== `${currentYear}-01-01` || endDate !== `${currentYear}-12-31`) && (
                <button
                  type="button"
                  onClick={() => handleYearChange(currentYear)}
                  className="mt-1 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  មើលពេញឆ្នាំ {toKhmerNum(currentYear)}
                </button>
              )}
            </div>
          ) : (
            <div className="w-full h-[350px]">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === 'rates' ? (
                  <ComposedChart
                    data={chartSeries}
                    margin={{ top: 14, right: 20, left: 0, bottom: 8 }}
                  >
                    <defs>
                      <linearGradient id="attendanceRateFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="axisLabel"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0]?.payload as UnifiedChartPoint | undefined;
                        if (!pt) return null;
                        return (
                          <div className="bg-white border border-slate-200 rounded-xl shadow-md p-3 text-xs space-y-1.5 min-w-[215px]">
                            <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                              {pt.tooltipTitle}
                            </div>
                            {!pt.hasData ? (
                              <div className="text-slate-500">មិនទាន់មានទិន្នន័យវត្តមាន</div>
                            ) : (
                              <div className="space-y-1 tabular-nums">
                                <div className="flex justify-between gap-4">
                                  <span className="text-emerald-700 font-semibold">អត្រាវត្តមាន៖</span>
                                  <span className="font-bold text-slate-900 font-mono-num">
                                    {formatRate(pt.attendanceRate)}
                                  </span>
                                </div>
                                <div className="flex justify-between gap-4">
                                  <span className="text-blue-700 font-semibold">អត្រាទាន់ពេល៖</span>
                                  <span className="font-bold text-slate-900 font-mono-num">
                                    {formatRate(pt.punctualityRate)}
                                  </span>
                                </div>
                                <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5">
                                  <div className="flex justify-between">
                                    <span>វត្តមាន / បេសកកម្ម៖</span>
                                    <span className="font-mono-num">
                                      {toKhmerNum(pt.presentDays)} / {toKhmerNum(pt.missionDays)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span>មានច្បាប់ / គ្មានច្បាប់៖</span>
                                    <span className="font-mono-num">
                                      {toKhmerNum(pt.leaveDays)} / {toKhmerNum(pt.absentDays)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between">
                                    <span>ថ្ងៃត្រូវធ្វើការសរុប៖</span>
                                    <span className="font-mono-num">{toKhmerNum(pt.expectedWorkDays)}</span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                      iconType="plainline"
                    />
                    <ReferenceLine
                      y={90}
                      stroke="#64748b"
                      strokeDasharray="4 4"
                      label={{
                        value: 'គោលដៅ 90%',
                        position: 'insideTopRight',
                        fill: '#475569',
                        fontSize: 11,
                      }}
                    />
                    <Bar
                      dataKey="attendanceRate"
                      name="អត្រាវត្តមាន (សសរ %)"
                      fill="#d1fae5"
                      stroke="#059669"
                      strokeWidth={1}
                      barSize={granularity === 'weekly' ? 20 : 26}
                      radius={[4, 4, 0, 0]}
                    />
                    <Area
                      type="monotone"
                      dataKey="attendanceRate"
                      name="អត្រាវត្តមាន (%)"
                      stroke="#059669"
                      strokeWidth={2.5}
                      fill="url(#attendanceRateFill)"
                      dot={{ r: 4.5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                      activeDot={{ r: 6.5 }}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="punctualityRate"
                      name="អត្រាទាន់ពេល (%)"
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="5 3"
                      dot={{ r: 3.5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 1.5 }}
                      activeDot={{ r: 6 }}
                      connectNulls={false}
                    />
                  </ComposedChart>
                ) : (
                  <BarChart
                    data={chartSeries}
                    margin={{ top: 14, right: 20, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="axisLabel"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                      interval="preserveStartEnd"
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const pt = payload[0]?.payload as UnifiedChartPoint | undefined;
                        if (!pt) return null;
                        return (
                          <div className="bg-white border border-slate-200 rounded-xl shadow-md p-3 text-xs space-y-1 min-w-[205px] tabular-nums">
                            <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                              {pt.tooltipTitle}
                            </div>
                            <div className="flex justify-between gap-4 text-emerald-700">
                              <span>វត្តមាន៖</span>
                              <span className="font-bold font-mono-num">{toKhmerNum(pt.presentDays)} ថ្ងៃ</span>
                            </div>
                            <div className="flex justify-between gap-4 text-sky-700">
                              <span>បេសកកម្ម៖</span>
                              <span className="font-bold font-mono-num">{toKhmerNum(pt.missionDays)} ថ្ងៃ</span>
                            </div>
                            <div className="flex justify-between gap-4 text-amber-700">
                              <span>មានច្បាប់៖</span>
                              <span className="font-bold font-mono-num">{toKhmerNum(pt.leaveDays)} ថ្ងៃ</span>
                            </div>
                            <div className="flex justify-between gap-4 text-red-700">
                              <span>អវត្តមានគ្មានច្បាប់៖</span>
                              <span className="font-bold font-mono-num">{toKhmerNum(pt.absentDays)} ថ្ងៃ</span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                    <Bar dataKey="presentDays" name="វត្តមាន" stackId="a" fill="#059669" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="missionDays" name="បេសកកម្ម" stackId="a" fill="#0284c7" />
                    <Bar dataKey="leaveDays" name="មានច្បាប់" stackId="a" fill="#d97706" />
                    <Bar dataKey="absentDays" name="អវត្តមានគ្មានច្បាប់" stackId="a" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Staff Performance Breakdown Table */}
        <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
          <div className="p-3.5 md:p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">
                លទ្ធផលអត្រាវត្តមានតាមបុគ្គលិក ({rangeDisplayLabel})
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                ចុចលើឈ្មោះបុគ្គលិកណាមួយ ដើម្បីមើលក្រាហ្វិកនិន្នាការប្រចាំខែផ្ទាល់ខ្លួនខាងលើ
              </p>
            </div>

            {isAdmin && (
              <div className="relative min-w-[220px] flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="ស្វែងរកឈ្មោះ ឬតួនាទី..."
                  className="w-full pl-8 pr-3 py-1.5 min-h-[36px] text-xs border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 text-center font-semibold w-10">ល.រ</th>
                  <th className="py-2.5 px-3 text-left font-semibold">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      <span>គោត្តនាម និងនាម</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-left font-semibold">តួនាទី</th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">ថ្ងៃធ្វើការ</th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">វត្តមាន</th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">បេសកកម្ម</th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">ច្បាប់</th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSort('absentDays')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                    >
                      <span>អវត្តមាន</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSort('punctualityRate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                    >
                      <span>ទាន់ពេល</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSort('attendanceRate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                    >
                      <span>អត្រាវត្តមាន</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-left font-semibold">វាយតម្លៃ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && !data ? (
                  [1, 2, 3, 4, 5].map((n) => (
                    <tr key={n}>
                      <td colSpan={11} className="py-3 px-3">
                        <div className="h-4 bg-slate-100 rounded animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-slate-500">
                      មិនរកឃើញទិន្នន័យបុគ្គលិកទេ
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((row, idx) => {
                    const status = getPerformanceLabel(row.attendanceRate);
                    const isSelected = employeeFilter === row.name;
                    const barPct = Math.max(0, Math.min(100, row.attendanceRate ?? 0));
                    return (
                      <tr
                        key={row.id || row.name}
                        onClick={() => setEmployeeFilter(isSelected ? 'ALL' : row.name)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-center text-slate-500 tabular-nums">
                          {toKhmerNum(idx + 1)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {row.name}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{row.duty}</td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-slate-700">
                          {toKhmerNum(row.expectedWorkDays)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-emerald-700 font-semibold">
                          {toKhmerNum(row.presentDays)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-sky-700">
                          {toKhmerNum(row.missionDays)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-amber-700">
                          {toKhmerNum(row.leaveDays)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-red-700 font-semibold">
                          {toKhmerNum(row.absentDays)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-blue-700">
                          {formatRate(row.punctualityRate)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums font-bold text-slate-900">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="hidden sm:block w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  (row.attendanceRate ?? 0) >= 90
                                    ? 'bg-emerald-600'
                                    : (row.attendanceRate ?? 0) >= 75
                                    ? 'bg-amber-500'
                                    : 'bg-red-600'
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span>{formatRate(row.attendanceRate)}</span>
                          </div>
                        </td>
                        <td className={`py-2.5 px-3 font-semibold whitespace-nowrap ${status.tone}`}>
                          {status.text}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Official Date Footer for Print/PDF */}
        <div className="hidden print:flex justify-end pt-4 text-xs text-slate-700">
          <div className="text-center space-y-0.5">
            <div>{dtFmt.lunarLine}</div>
            <div>{dtFmt.solarLine}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
