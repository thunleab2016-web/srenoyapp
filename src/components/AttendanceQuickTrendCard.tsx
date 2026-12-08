import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, ChevronDown, ChevronUp, RefreshCw, TrendingUp } from 'lucide-react';
import { apiGet } from '../utils/api';
import { getTodayYMDLocal, toKhmerNum } from '../utils/khmer';

interface TrendDatum {
  key: string;
  label: string;
  tooltipTitle: string;
  expectedWorkDays: number;
  presentDays: number;
  missionDays: number;
  leaveDays: number;
  absentDays: number;
  attendanceRate: number | null;
  punctualityRate: number | null;
  hasData: boolean;
}

interface QuickTrendsApiResponse {
  success: boolean;
  summary: {
    staffCount: number;
    expectedWorkDays: number;
    presentDays: number;
    missionDays: number;
    leaveDays: number;
    absentDays: number;
    overallAttendanceRate: number | null;
    overallPunctualityRate: number | null;
    bestMonth?: { month: number; label: string; rate: number | null } | null;
    bestWeek?: { weekKey: string; label: string; rate: number | null } | null;
  };
  monthly: Array<{
    year?: number;
    month: number;
    monthKey: string;
    monthLabel: string;
    expectedWorkDays: number;
    presentDays: number;
    missionDays: number;
    leaveDays: number;
    absentDays: number;
    attendanceRate: number | null;
    punctualityRate: number | null;
    hasData: boolean;
  }>;
  weekly?: Array<{
    weekKey: string;
    weekStart: string;
    weekEnd: string;
    weekLabel: string;
    weekRangeLabel: string;
    expectedWorkDays: number;
    presentDays: number;
    missionDays: number;
    leaveDays: number;
    absentDays: number;
    attendanceRate: number | null;
    punctualityRate: number | null;
    hasData: boolean;
  }>;
}

interface AttendanceQuickTrendCardProps {
  onOpenFullTrends: (granularity: 'weekly' | 'monthly') => void;
}

function getDateDaysBack(todayYmd: string, days: number): string {
  const dt = new Date(`${todayYmd}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return todayYmd;
  dt.setDate(dt.getDate() - days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return `${val.toFixed(1)}%`;
}

export function AttendanceQuickTrendCard({ onOpenFullTrends }: AttendanceQuickTrendCardProps) {
  const todayYmd = useMemo(() => getTodayYMDLocal(), []);
  const currentYear = useMemo(() => parseInt(todayYmd.slice(0, 4), 10) || new Date().getFullYear(), [todayYmd]);

  const [granularity, setGranularity] = useState<'weekly' | 'monthly'>('weekly');
  const [collapsed, setCollapsed] = useState(false);
  const [data, setData] = useState<QuickTrendsApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const startDate =
        granularity === 'weekly' ? getDateDaysBack(todayYmd, 83) : `${currentYear}-01-01`;
      const endDate = granularity === 'weekly' ? todayYmd : `${currentYear}-12-31`;
      const qs = new URLSearchParams({
        year: String(currentYear),
        startDate,
        endDate,
        employee: 'ALL',
        duty: 'ALL',
      });
      const res = await apiGet<QuickTrendsApiResponse>(`/api/reports/attendance-trends?${qs.toString()}`);
      if (res.success) {
        setData(res);
      } else {
        setError('មិនអាចទាញទិន្នន័យនិន្នាការបានទេ');
      }
    } catch (err: any) {
      setError(err?.message || 'មានបញ្ហាក្នុងការទាញនិន្នាការវត្តមាន');
    } finally {
      setLoading(false);
    }
  }, [granularity, todayYmd, currentYear]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const chartSeries = useMemo<TrendDatum[]>(() => {
    if (!data) return [];
    if (granularity === 'weekly') {
      const allWeeks = data.weekly || [];
      const activeWeeks = allWeeks.filter((w) => w.hasData);
      const source = activeWeeks.length > 0 ? activeWeeks.slice(-12) : allWeeks.slice(-8);
      return source.map((w) => ({
        key: w.weekKey,
        label: w.weekLabel,
        tooltipTitle: `សប្តាហ៍ ${w.weekRangeLabel}`,
        expectedWorkDays: w.expectedWorkDays,
        presentDays: w.presentDays,
        missionDays: w.missionDays,
        leaveDays: w.leaveDays,
        absentDays: w.absentDays,
        attendanceRate: w.attendanceRate,
        punctualityRate: w.punctualityRate,
        hasData: w.hasData,
      }));
    }
    return (data.monthly || []).map((m) => ({
      key: m.monthKey,
      label: m.monthLabel,
      tooltipTitle: `ខែ${m.monthLabel} ${toKhmerNum(m.year || currentYear)}`,
      expectedWorkDays: m.expectedWorkDays,
      presentDays: m.presentDays,
      missionDays: m.missionDays,
      leaveDays: m.leaveDays,
      absentDays: m.absentDays,
      attendanceRate: m.attendanceRate,
      punctualityRate: m.punctualityRate,
      hasData: m.hasData,
    }));
  }, [data, granularity, currentYear]);

  const hasPoints = chartSeries.some((p) => p.hasData);
  const summary = data?.summary;
  const bestLabel =
    granularity === 'weekly'
      ? summary?.bestWeek
        ? `${summary.bestWeek.label} (${formatPct(summary.bestWeek.rate)})`
        : '—'
      : summary?.bestMonth
      ? `ខែ${summary.bestMonth.label} (${formatPct(summary.bestMonth.rate)})`
      : '—';

  return (
    <div className="border border-slate-200 rounded-xl bg-white overflow-hidden no-print">
      {/* Compact Header Bar */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-emerald-700 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
              និន្នាការអត្រាវត្តមានរហ័ស ({granularity === 'weekly' ? '១២ សប្តាហ៍ចុងក្រោយ' : `ប្រចាំខែ ឆ្នាំ ${toKhmerNum(currentYear)}`})
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Weekly / Monthly Segmented Switch */}
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setGranularity('weekly')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                granularity === 'weekly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ប្រចាំសប្តាហ៍
            </button>
            <button
              type="button"
              onClick={() => setGranularity('monthly')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                granularity === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ប្រចាំខែ
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenFullTrends(granularity)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <span>វិភាគលម្អិត</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={loadSummary}
            disabled={loading}
            aria-label="ផ្ទុកក្រាហ្វឡើងវិញ"
            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'បង្ហាញក្រាហ្វ' : 'បង្រួមក្រាហ្វ'}
            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 shrink-0"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="p-4 space-y-3">
          {/* Hairline 3-metric KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50 text-xs">
            <div className="px-3.5 py-2 flex items-baseline justify-between gap-2">
              <span className="text-slate-500 font-medium">អត្រាវត្តមានមធ្យម</span>
              <span className="text-base font-bold text-emerald-700 font-mono-num tabular-nums">
                {formatPct(summary?.overallAttendanceRate)}
              </span>
            </div>
            <div className="px-3.5 py-2 flex items-baseline justify-between gap-2">
              <span className="text-slate-500 font-medium">អត្រាមកទាន់ពេល</span>
              <span className="text-base font-bold text-blue-700 font-mono-num tabular-nums">
                {formatPct(summary?.overallPunctualityRate)}
              </span>
            </div>
            <div className="px-3.5 py-2 flex items-baseline justify-between gap-2">
              <span className="text-slate-500 font-medium">
                {granularity === 'weekly' ? 'សប្តាហ៍ខ្ពស់បំផុត' : 'ខែខ្ពស់បំផុត'}
              </span>
              <span className="text-xs font-bold text-slate-900 font-mono-num tabular-nums truncate">
                {bestLabel}
              </span>
            </div>
          </div>

          {error ? (
            <div className="py-6 text-center text-xs text-red-700 bg-red-50/60 border border-red-200 rounded-lg">
              {error}
            </div>
          ) : loading && !data ? (
            <div className="h-[220px] w-full bg-slate-50 rounded-lg animate-pulse" />
          ) : !hasPoints ? (
            <div className="h-[180px] flex flex-col items-center justify-center text-center bg-slate-50/70 rounded-lg border border-dashed border-slate-200 px-4">
              <div className="text-xs font-bold text-slate-700">
                មិនទាន់មានទិន្នន័យវត្តមានសម្រាប់បង្ហាញក្រាហ្វនៅឡើយទេ
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                សូមប្តូរទៅទិដ្ឋភាពប្រចាំខែ ឬចុះវត្តមានដើម្បីមើលនិន្នាការ។
              </p>
            </div>
          ) : (
            <div className="w-full h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartSeries} margin={{ top: 10, right: 16, left: -6, bottom: 2 }}>
                  <defs>
                    <linearGradient id="quickAttRateFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={42}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const pt = payload[0]?.payload as TrendDatum | undefined;
                      if (!pt) return null;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-md p-2.5 text-xs space-y-1 min-w-[195px] tabular-nums">
                          <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                            {pt.tooltipTitle}
                          </div>
                          {!pt.hasData ? (
                            <div className="text-slate-500">មិនទាន់មានទិន្នន័យ</div>
                          ) : (
                            <>
                              <div className="flex justify-between gap-3">
                                <span className="text-emerald-700 font-semibold">អត្រាវត្តមាន៖</span>
                                <span className="font-bold font-mono-num text-slate-900">
                                  {formatPct(pt.attendanceRate)}
                                </span>
                              </div>
                              <div className="flex justify-between gap-3">
                                <span className="text-blue-700 font-semibold">អត្រាទាន់ពេល៖</span>
                                <span className="font-bold font-mono-num text-slate-900">
                                  {formatPct(pt.punctualityRate)}
                                </span>
                              </div>
                              <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 flex justify-between gap-3">
                                <span>វត្តមាន/បេសកកម្ម៖</span>
                                <span className="font-mono-num">
                                  {toKhmerNum(pt.presentDays)} / {toKhmerNum(pt.missionDays)}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 flex justify-between gap-3">
                                <span>ច្បាប់/គ្មានច្បាប់៖</span>
                                <span className="font-mono-num">
                                  {toKhmerNum(pt.leaveDays)} / {toKhmerNum(pt.absentDays)}
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    }}
                  />
                  <ReferenceLine
                    y={90}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    label={{
                      value: 'គោលដៅ 90%',
                      position: 'insideTopRight',
                      fill: '#64748b',
                      fontSize: 10,
                    }}
                  />
                  <Bar
                    dataKey="attendanceRate"
                    name="អត្រាវត្តមាន (%)"
                    fill="#d1fae5"
                    stroke="#059669"
                    strokeWidth={1}
                    barSize={22}
                    radius={[3, 3, 0, 0]}
                  />
                  <Area
                    type="monotone"
                    dataKey="attendanceRate"
                    name="និន្នាការវត្តមាន (%)"
                    stroke="#059669"
                    strokeWidth={2.2}
                    fill="url(#quickAttRateFill)"
                    dot={{ r: 3.5, fill: '#059669', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5.5 }}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="punctualityRate"
                    name="អត្រាទាន់ពេល (%)"
                    stroke="#2563eb"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                    dot={{ r: 3, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 1.5 }}
                    activeDot={{ r: 5 }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
