import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { OperationAuditEntry, OrgInfo } from '../types';
import { apiGet } from '../utils/api';
import { exportAoAToExcel, exportElementToPdf } from '../utils/export';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport } from '../utils/exportClear';

interface AuditLogsStats {
  totalCount: number;
  todayCount: number;
  createCount: number;
  updateCount: number;
  deleteCount: number;
  uniqueActorsCount: number;
}

interface AuditLogsResponse {
  success: boolean;
  message?: string;
  total: number;
  filteredTotal: number;
  logs: OperationAuditEntry[];
  modules: string[];
  actors: string[];
  stats: AuditLogsStats;
}

interface AdminAuditLogsTabProps {
  currentUserName?: string;
  orgInfo: OrgInfo;
}

const PAGE_SIZE = 40;

function getTodayYmdLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getOffsetYmdLocal(daysBack: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysBack);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getActionMeta(method: string): { label: string; colorClass: string } {
  const m = String(method || '').toUpperCase();
  if (m === 'DELETE') {
    return { label: 'លុបទិន្នន័យ', colorClass: 'text-red-700 bg-red-50 border-red-200' };
  }
  if (m === 'PUT' || m === 'PATCH') {
    return { label: 'កែប្រែទិន្នន័យ', colorClass: 'text-amber-800 bg-amber-50 border-amber-200' };
  }
  return { label: 'កត់ត្រា / បន្ថែម', colorClass: 'text-emerald-800 bg-emerald-50 border-emerald-200' };
}

export function AdminAuditLogsTab({ currentUserName, orgInfo }: AdminAuditLogsTabProps) {
  const { notify, confirmAction } = useUi();
  const [logs, setLogs] = useState<OperationAuditEntry[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [stats, setStats] = useState<AuditLogsStats>({
    totalCount: 0,
    todayCount: 0,
    createCount: 0,
    updateCount: 0,
    deleteCount: 0,
    uniqueActorsCount: 0,
  });
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [actorFilter, setActorFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [quickRange, setQuickRange] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [page, setPage] = useState(1);
  const [exportingPdf, setExportingPdf] = useState(false);

  const exportAreaRef = useRef<HTMLDivElement | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (currentUserName) params.set('userName', currentUserName);
      params.set('limit', '2000');
      const res = await apiGet<AuditLogsResponse>(`/api/audit-logs?${params.toString()}`);
      if (!res.success) {
        setError(res.message || 'មិនអាចទាញប្រវត្តិសកម្មភាពបានទេ!');
        return;
      }
      setLogs(Array.isArray(res.logs) ? res.logs : []);
      setModules(Array.isArray(res.modules) ? res.modules : []);
      setActors(Array.isArray(res.actors) ? res.actors : []);
      setFilteredTotal(res.filteredTotal ?? (res.logs?.length || 0));
      if (res.stats) setStats(res.stats);
    } catch (err: any) {
      setError(err?.message || 'មានបញ្ហាក្នុងការទាញប្រវត្តិសកម្មភាព!');
    } finally {
      setLoading(false);
    }
  }, [currentUserName]);

  useEffect(() => {
    loadAuditLogs();
  }, [loadAuditLogs]);

  const applyQuickRange = (preset: 'all' | 'today' | '7d' | '30d') => {
    setQuickRange(preset);
    setPage(1);
    if (preset === 'all') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === 'today') {
      const today = getTodayYmdLocal();
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === '7d') {
      setDateFrom(getOffsetYmdLocal(6));
      setDateTo(getTodayYmdLocal());
    } else if (preset === '30d') {
      setDateFrom(getOffsetYmdLocal(29));
      setDateTo(getTodayYmdLocal());
    }
  };

  const resetFilters = () => {
    setSearch('');
    setModuleFilter('ALL');
    setMethodFilter('ALL');
    setActorFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setQuickRange('all');
    setPage(1);
  };

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (moduleFilter !== 'ALL' && entry.module !== moduleFilter) return false;
      if (actorFilter !== 'ALL' && entry.actor !== actorFilter) return false;
      if (methodFilter !== 'ALL') {
        const em = String(entry.method || '').toUpperCase();
        if (methodFilter === 'UPDATE') {
          if (em !== 'PUT' && em !== 'PATCH') return false;
        } else if (em !== methodFilter) {
          return false;
        }
      }
      const entryDate = String(entry.timestamp || '').slice(0, 10);
      if (dateFrom && entryDate < dateFrom) return false;
      if (dateTo && entryDate > dateTo) return false;
      if (q) {
        const hay = `${entry.actor || ''} ${entry.module || ''} ${entry.summary || ''} ${entry.path || ''} ${entry.timestamp || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, moduleFilter, methodFilter, actorFilter, dateFrom, dateTo]);

  useEffect(() => {
    setPage(1);
  }, [search, moduleFilter, methodFilter, actorFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageLogs = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredLogs.slice(start, start + PAGE_SIZE);
  }, [filteredLogs, safePage]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      moduleFilter !== 'ALL' ||
      methodFilter !== 'ALL' ||
      actorFilter !== 'ALL' ||
      dateFrom ||
      dateTo
  );

  const handleExportExcel = () => {
    if (filteredLogs.length === 0) {
      notify('មិនមានទិន្នន័យប្រវត្តិសកម្មភាពសម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }
    const headerRows: (string | number)[][] = [
      [`ប្រវត្តិសកម្មភាពប្រព័ន្ធ (Audit Logs) — ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`],
      [`កាលបរិច្ឆេទនាំចេញ: ${getTodayYmdLocal()} | ចំនួនកំណត់ត្រា: ${filteredLogs.length}`],
      [],
      ['ល.រ', 'កាលបរិច្ឆេទ និងម៉ោង', 'អ្នកអនុវត្ត', 'ផ្នែកប្រព័ន្ធ', 'ប្រភេទសកម្មភាព', 'ព័ត៌មានលម្អិត', 'ផ្លូវ API'],
    ];
    const dataRows = filteredLogs.map((row, idx) => [
      idx + 1,
      row.timestamp,
      row.actor,
      row.module,
      getActionMeta(row.method).label,
      row.summary,
      row.path,
    ]);
    exportAoAToExcel([...headerRows, ...dataRows], 'AuditLogs', `Audit-Logs-${getTodayYmdLocal()}.xlsx`, {
      cols: [
        { wch: 6 },
        { wch: 20 },
        { wch: 22 },
        { wch: 24 },
        { wch: 18 },
        { wch: 46 },
        { wch: 28 },
      ],
    });
    notify('បានទាញយកឯកសារ Excel ប្រវត្តិសកម្មភាពជោគជ័យ!', 'success');
    void confirmClearModuleAfterExport({
      moduleKey: 'audit_logs',
      moduleLabel: 'កំណត់ហេតុសកម្មភាព (Audit Logs)',
      auth: { isAdmin: true, canManage: true },
      confirmAction,
      notify,
      onCleared: loadAuditLogs,
    });
  };

  const handleExportPdf = async () => {
    if (filteredLogs.length === 0 || !exportAreaRef.current) {
      notify('មិនមានទិន្នន័យប្រវត្តិសកម្មភាពសម្រាប់ទាញយក PDF ទេ!', 'warning');
      return;
    }
    setExportingPdf(true);
    try {
      await exportElementToPdf(
        exportAreaRef.current,
        `Audit-Logs-${getTodayYmdLocal()}.pdf`,
        'landscape'
      );
      notify('បានទាញយកឯកសារ PDF ប្រវត្តិសកម្មភាពជោគជ័យ!', 'success');
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយកឯកសារ PDF បានទេ!', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header strip + top actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-200">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <History className="w-4 h-4 text-blue-700 shrink-0" />
            <span>ប្រវត្តិសកម្មភាពកែសម្រួលទិន្នន័យ (Audit Logs)</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            កត់ត្រាដោយស្វ័យប្រវត្តិនូវរាល់ការបន្ថែម កែប្រែ និងលុបទិន្នន័យរបស់អ្នកប្រើប្រាស់គ្រប់ផ្នែកក្នុងប្រព័ន្ធ (រក្សាទុកអតិបរមា ២,០០០ កំណត់ត្រាថ្មីបំផុត)
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={loadAuditLogs}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>ផ្ទុកឡើងវិញ</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={loading || filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={loading || exportingPdf || filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportingPdf ? 'កំពុងបង្កើត...' : 'PDF'}</span>
          </button>
        </div>
      </div>

      {/* Single-elevation 4-metric hairline strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">សកម្មភាពសរុប</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold text-slate-900 font-mono-num tabular-nums">
              {stats.totalCount.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
              អ្នកប្រើ {stats.uniqueActorsCount} នាក់
            </span>
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">សកម្មភាពថ្ងៃនេះ</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold text-blue-700 font-mono-num tabular-nums">
              {stats.todayCount.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
              {getTodayYmdLocal()}
            </span>
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">កត់ត្រាថ្មី / កែប្រែ</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold text-emerald-700 font-mono-num tabular-nums">
              {(stats.createCount + stats.updateCount).toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
              កែប្រែ {stats.updateCount}
            </span>
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] font-medium text-slate-500">លុបទិន្នន័យ</div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-bold text-red-700 font-mono-num tabular-nums">
              {stats.deleteCount.toLocaleString()}
            </span>
            <span className="text-[11px] text-slate-500 font-mono-num tabular-nums">
              បង្ហាញ {filteredLogs.length} / {filteredTotal}
            </span>
          </div>
        </div>
      </div>

      {/* Filter toolbar */}
      <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-3 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          <div className="relative lg:col-span-4">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ស្វែងរកអ្នកអនុវត្ត ផ្នែក ឬព័ត៌មានលម្អិត..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>

          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            aria-label="ជ្រើសរើសផ្នែកប្រព័ន្ធ"
            className="lg:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">ផ្នែកប្រព័ន្ធទាំងអស់ ({modules.length})</option>
            {modules.map((mod) => (
              <option key={mod} value={mod}>
                {mod}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            aria-label="ជ្រើសរើសអ្នកអនុវត្ត"
            className="lg:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">អ្នកអនុវត្តទាំងអស់ ({actors.length})</option>
            {actors.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="ប្រភេទសកម្មភាព"
            className="lg:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-medium focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">គ្រប់ប្រភេទ</option>
            <option value="POST">កត់ត្រា / បន្ថែម</option>
            <option value="UPDATE">កែប្រែទិន្នន័យ</option>
            <option value="DELETE">លុបទិន្នន័យ</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'ទាំងអស់' },
                { id: 'today', label: 'ថ្ងៃនេះ' },
                { id: '7d', label: '៧ ថ្ងៃ' },
                { id: '30d', label: '៣០ ថ្ងៃ' },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyQuickRange(preset.id)}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  quickRange === preset.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}

            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setQuickRange('all');
                }}
                aria-label="ពីកាលបរិច្ឆេទ"
                className="px-2 py-1 rounded-md border border-slate-300 bg-white font-mono-num tabular-nums text-[11px]"
              />
              <span className="text-slate-400">–</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setQuickRange('all');
                }}
                aria-label="ដល់កាលបរិច្ឆេទ"
                className="px-2 py-1 rounded-md border border-slate-300 bg-white font-mono-num tabular-nums text-[11px]"
              />
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>សម្អាតតម្រង</span>
            </button>
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="border border-red-200 bg-red-50 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="text-red-800 font-semibold">{error}</div>
          <button
            type="button"
            onClick={loadAuditLogs}
            className="px-3 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white font-semibold whitespace-nowrap shrink-0"
          >
            សាកល្បងម្ដងទៀត
          </button>
        </div>
      )}

      {/* Table container (also captured cleanly for PDF export) */}
      <div ref={exportAreaRef} className="border border-slate-200 rounded-xl bg-white overflow-hidden">
        {/* Print / PDF official header */}
        <div className="hidden print:block px-4 pt-4 pb-3 border-b border-slate-300 text-center">
          <div className="text-xs font-semibold text-slate-600">
            {orgInfo.parentOrg} • {orgInfo.district}
          </div>
          <div className="font-muol text-sm text-slate-900 mt-0.5">{orgInfo.orgName}</div>
          <div className="text-xs font-bold text-slate-800 mt-1">
            របាយការណ៍ប្រវត្តិសកម្មភាពកែសម្រួលទិន្នន័យ (Audit Logs)
          </div>
          <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
            កាលបរិច្ឆេទនាំចេញ: {getTodayYmdLocal()} • ចំនួនកំណត់ត្រា: {filteredLogs.length}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                <th className="py-2.5 px-3 w-12 text-right font-mono-num">ល.រ</th>
                <th className="py-2.5 px-3 w-40 whitespace-nowrap">កាលបរិច្ឆេទ និងម៉ោង</th>
                <th className="py-2.5 px-3 w-40 whitespace-nowrap">អ្នកអនុវត្ត</th>
                <th className="py-2.5 px-3 w-44 whitespace-nowrap">ផ្នែកប្រព័ន្ធ</th>
                <th className="py-2.5 px-3 w-32 whitespace-nowrap">ប្រភេទ</th>
                <th className="py-2.5 px-3 min-w-[260px]">ព័ត៌មានលម្អិត</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-6 bg-slate-200 rounded ml-auto" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-28 bg-slate-200 rounded" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-24 bg-slate-200 rounded" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-28 bg-slate-200 rounded" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-4 w-20 bg-slate-200 rounded" />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="h-3.5 w-3/4 bg-slate-200 rounded" />
                    </td>
                  </tr>
                ))
              ) : pageLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center">
                    <div className="inline-flex flex-col items-center gap-2 max-w-sm">
                      <ShieldCheck className="w-7 h-7 text-slate-300" />
                      <div className="text-xs font-bold text-slate-700">
                        {hasActiveFilters
                          ? 'រកមិនឃើញប្រវត្តិសកម្មភាពដែលត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ'
                          : 'មិនទាន់មានកំណត់ត្រាប្រវត្តិសកម្មភាពនៅឡើយទេ'}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {hasActiveFilters
                          ? 'សូមសាកល្បងកែសម្រួលពាក្យស្វែងរក ផ្នែកប្រព័ន្ធ ឬចន្លោះកាលបរិច្ឆេទឡើងវិញ។'
                          : 'រាល់ការបន្ថែម កែប្រែ ឬលុបទិន្នន័យរបស់អ្នកប្រើប្រាស់ក្នុងប្រព័ន្ធនឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។'}
                      </p>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="mt-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                        >
                          បង្ហាញប្រវត្តិសកម្មភាពទាំងអស់
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                pageLogs.map((entry, idx) => {
                  const rowNum = (safePage - 1) * PAGE_SIZE + idx + 1;
                  const meta = getActionMeta(entry.method);
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-slate-50/90 transition-colors align-top"
                    >
                      <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-slate-500">
                        {rowNum}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num tabular-nums text-slate-700 whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                        {entry.actor || 'អ្នកប្រើប្រាស់'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 font-medium whitespace-nowrap">
                        {entry.module || 'ប្រព័ន្ធទូទៅ'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.colorClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-800">
                        <div className="font-medium leading-snug break-words">{entry.summary}</div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5 break-all">
                          {entry.method} {entry.path}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination bar */}
      {!loading && filteredLogs.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600">
          <div className="font-mono-num tabular-nums">
            បង្ហាញ {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredLogs.length)} នៃ{' '}
            {filteredLogs.length.toLocaleString()} កំណត់ត្រា
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>មុន</span>
            </button>
            <span className="px-2 font-mono-num tabular-nums font-bold text-slate-800">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <span>បន្ទាប់</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
