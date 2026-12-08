import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderSearch,
  Link2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Unlink,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  ExamLiveSheetConfig,
  ExamLiveSheetTabMapping,
  HomeroomExamSheet,
  UserSession,
} from '../types';
import { apiPost } from '../utils/api';
import {
  ENTRY_EXAM_PERIODS,
  MONTHLY_EXAM_PERIODS,
  TEST_EXAM_PERIODS,
  getPeriodLabel,
} from '../utils/homeroomGrading';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';

interface DiscoveredTab {
  gid: string;
  name: string;
}

interface ParsedExamTabImportSummary {
  periodKey: string;
  periodLabel: string;
  gid: string;
  sheetName: string;
  success: boolean;
  message: string;
  classesUpdated: string[];
  matchedStudents: number;
  unmatchedRows: number;
  subjectCount: number;
}

interface SyncExamResponse {
  success: boolean;
  message: string;
  config?: ExamLiveSheetConfig;
  importedSheetsCount?: number;
  importedScoresCount?: number;
  periodSummaries?: ParsedExamTabImportSummary[];
  updatedExams?: HomeroomExamSheet[];
}

interface DiscoverExamResponse {
  success: boolean;
  tabs: DiscoveredTab[];
  suggestedMappings: ExamLiveSheetTabMapping[];
  message: string;
}

interface HomeroomExamLinkSyncPanelProps {
  user: UserSession;
  academicYear: string;
  activeClass: string;
  savedPeriodSet: Set<string>;
  initialConfig: ExamLiveSheetConfig | null;
  onConfigChange?: (cfg: ExamLiveSheetConfig | null) => void;
  onSyncedExams?: (sheets: HomeroomExamSheet[]) => void;
  onSelectPeriod?: (periodKey: string) => void;
  onClose?: () => void;
}

const PERIOD_GROUPS: Array<{
  title: string;
  items: Array<{ key: string; label: string }>;
}> = [
  {
    title: 'ការធ្វើតេស្ត (វិនិច្ឆ័យ / ស្តង់ដា)',
    items: TEST_EXAM_PERIODS.map((p) => ({ key: p.key, label: p.label })),
  },
  {
    title: 'ប្រឡងប្រចាំខែ',
    items: MONTHLY_EXAM_PERIODS.map((p) => ({ key: p.key, label: p.label })),
  },
  {
    title: 'ប្រឡងឆមាស និង ប្រចាំឆ្នាំ',
    items: [
      { key: 'SEM1_EXAM', label: 'ប្រឡងឆមាសទី១' },
      { key: 'SEM2_EXAM', label: 'ប្រឡងឆមាសទី២' },
      { key: 'ANNUAL_EXAM', label: 'ប្រឡងប្រចាំឆ្នាំសិក្សា' },
    ],
  },
];

function extractGidClient(rawUrl: string): string {
  const m = String(rawUrl || '').match(/[#?&]gid=(\d+)/i);
  return m?.[1] || '';
}

export const HomeroomExamLinkSyncPanel: React.FC<HomeroomExamLinkSyncPanelProps> = ({
  user,
  academicYear,
  activeClass,
  savedPeriodSet,
  initialConfig,
  onConfigChange,
  onSyncedExams,
  onSelectPeriod,
  onClose,
}) => {
  const { notify } = useUi();

  const [url, setUrl] = useState<string>(initialConfig?.url || '');
  const [discoveredTabs, setDiscoveredTabs] = useState<DiscoveredTab[]>(
    initialConfig?.discoveredTabs || []
  );
  const [tabMappings, setTabMappings] = useState<ExamLiveSheetTabMapping[]>(
    initialConfig?.tabMappings || []
  );
  const [suggestedCache, setSuggestedCache] = useState<ExamLiveSheetTabMapping[]>([]);
  const [classScope, setClassScope] = useState<string>(
    user.isAdmin ? initialConfig?.classScope || 'ALL' : activeClass || 'ALL'
  );

  // Quick single-tab pull state
  const [quickPeriodKey, setQuickPeriodKey] = useState<string>('DIAGNOSTIC');
  const [quickTabValue, setQuickTabValue] = useState<string>(''); // "gid:<id>" or "name:<name>"

  const [discovering, setDiscovering] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingSingle, setSyncingSingle] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [lastSummaries, setLastSummaries] = useState<ParsedExamTabImportSummary[]>([]);
  const [lastStatusMessage, setLastStatusMessage] = useState<string>(
    initialConfig?.lastMessage || ''
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(initialConfig?.lastSyncedAt || '');

  // Keep synced with external initialConfig updates if user hasn't edited locally or after save
  useEffect(() => {
    if (!initialConfig) return;
    setUrl((prev) => prev || initialConfig.url || '');
    if (initialConfig.discoveredTabs?.length) {
      setDiscoveredTabs((prev) => (prev.length > 0 ? prev : initialConfig.discoveredTabs || []));
    }
    if (initialConfig.tabMappings?.length) {
      setTabMappings((prev) => (prev.length > 0 ? prev : initialConfig.tabMappings || []));
    }
    if (user.isAdmin && initialConfig.classScope) {
      setClassScope(initialConfig.classScope);
    }
    if (initialConfig.lastMessage) setLastStatusMessage(initialConfig.lastMessage);
    if (initialConfig.lastSyncedAt) setLastSyncedAt(initialConfig.lastSyncedAt);
  }, [initialConfig, user.isAdmin]);

  useEffect(() => {
    if (!user.isAdmin && activeClass) {
      setClassScope(activeClass);
    }
  }, [user.isAdmin, activeClass]);

  const mappingByPeriod = useMemo(() => {
    const map = new Map<string, ExamLiveSheetTabMapping>();
    for (const m of tabMappings) {
      if (m.periodKey) map.set(m.periodKey, m);
    }
    return map;
  }, [tabMappings]);

  const mappedCount = useMemo(
    () => tabMappings.filter((m) => Boolean(m.periodKey) && (Boolean(m.gid) || Boolean(m.sheetName))).length,
    [tabMappings]
  );

  // Sync quickTabValue when quickPeriodKey changes if mapped
  useEffect(() => {
    const mapped = mappingByPeriod.get(quickPeriodKey);
    if (mapped?.gid) {
      setQuickTabValue(`gid:${mapped.gid}`);
    } else if (mapped?.sheetName) {
      setQuickTabValue(`name:${mapped.sheetName}`);
    }
  }, [quickPeriodKey, mappingByPeriod]);

  const handleSetMappingForPeriod = (periodKey: string, selectedTabKey: string) => {
    setTabMappings((prev) => {
      const rest = prev.filter((m) => m.periodKey !== periodKey);
      if (!selectedTabKey) return rest;
      if (selectedTabKey.startsWith('gid:')) {
        const gid = selectedTabKey.slice(4);
        const tab = discoveredTabs.find((t) => t.gid === gid);
        return [...rest, { periodKey, gid, sheetName: tab?.name || '' }];
      }
      const sheetName = selectedTabKey.startsWith('name:')
        ? selectedTabKey.slice(5)
        : selectedTabKey;
      const tab = discoveredTabs.find((t) => t.name === sheetName);
      return [...rest, { periodKey, gid: tab?.gid || '', sheetName }];
    });
  };

  const handleDiscoverTabs = async (applySuggestions = false) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet មុនសិន!', 'warning');
      return;
    }
    setDiscovering(true);
    try {
      const res = await apiPost<DiscoverExamResponse>('/api/homeroom/exams/live-sheet/discover', {
        url: cleanUrl,
      });
      if (!res.success) {
        notify(res.message || 'មិនអាចស្វែងរក Tab ក្នុង Link បានទេ!', 'error');
        return;
      }
      const tabs = res.tabs || [];
      const suggested = res.suggestedMappings || [];
      setDiscoveredTabs(tabs);
      setSuggestedCache(suggested);

      if (tabs.length > 0 && (applySuggestions || tabMappings.length === 0)) {
        setTabMappings(suggested);
      }
      if (!quickTabValue && tabs.length > 0) {
        const mappedForQuick = suggested.find((m) => m.periodKey === quickPeriodKey);
        if (mappedForQuick?.gid) {
          setQuickTabValue(`gid:${mappedForQuick.gid}`);
        } else {
          setQuickTabValue(`gid:${tabs[0].gid}`);
        }
      }
      notify(res.message || `រកឃើញ ${toKhmerNum(tabs.length)} Tab`, 'success');
    } catch (err: any) {
      notify(err?.message || 'បរាជ័យក្នុងការស្វែងរក Tab ពី Link!', 'error');
    } finally {
      setDiscovering(false);
    }
  };

  const handleApplyAutoSuggestions = () => {
    if (suggestedCache.length > 0) {
      setTabMappings(suggestedCache);
      notify(`បានផ្គូផ្គង Tab ស្វ័យប្រវត្តិចំនួន ${toKhmerNum(suggestedCache.length)} ប្រភេទ!`, 'success');
      return;
    }
    void handleDiscoverTabs(true);
  };

  const handleSaveConfig = async () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet មុននឹងរក្សាទុក!', 'warning');
      return;
    }
    setSavingConfig(true);
    try {
      const res = await apiPost<{
        success: boolean;
        config?: ExamLiveSheetConfig;
        message?: string;
      }>('/api/homeroom/exams/live-sheet/config', {
        url: cleanUrl,
        discoveredTabs,
        tabMappings,
        classScope: user.isAdmin ? classScope : activeClass || 'ALL',
      });
      if (res.success) {
        if (res.config) {
          onConfigChange?.(res.config);
          setLastStatusMessage(res.config.lastMessage || res.message || '');
        }
        notify(res.message || 'បានរក្សាទុកការកំណត់ Link និង Tab ជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកការកំណត់បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុកការកំណត់បានទេ!', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await apiPost<{
        success: boolean;
        config?: ExamLiveSheetConfig;
        message?: string;
      }>('/api/homeroom/exams/live-sheet/config', { disconnect: true });
      if (res.success) {
        setUrl('');
        setDiscoveredTabs([]);
        setTabMappings([]);
        setSuggestedCache([]);
        setLastSummaries([]);
        setLastSyncedAt('');
        setLastStatusMessage(res.message || 'បានផ្ដាច់ Link រួចរាល់');
        onConfigChange?.(res.config || null);
        notify(res.message || 'បានផ្ដាច់ Link ជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចផ្ដាច់ Link បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចផ្ដាច់ Link បានទេ!', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSyncSingleTab = async () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet មុនសិន!', 'warning');
      return;
    }
    let gid = '';
    let sheetName = '';
    if (quickTabValue.startsWith('gid:')) {
      gid = quickTabValue.slice(4);
      sheetName = discoveredTabs.find((t) => t.gid === gid)?.name || '';
    } else if (quickTabValue.startsWith('name:')) {
      sheetName = quickTabValue.slice(5);
      gid = discoveredTabs.find((t) => t.name === sheetName)?.gid || '';
    } else {
      const mapped = mappingByPeriod.get(quickPeriodKey);
      gid = mapped?.gid || extractGidClient(cleanUrl) || '0';
      sheetName = mapped?.sheetName || discoveredTabs.find((t) => t.gid === gid)?.name || '';
    }

    setSyncingSingle(true);
    try {
      const res = await apiPost<SyncExamResponse>('/api/homeroom/exams/live-sheet/sync', {
        url: cleanUrl,
        academicYear,
        className: user.isAdmin ? classScope : activeClass,
        periodKey: quickPeriodKey,
        gid,
        sheetName,
        discoveredTabs,
        saveConfig: false,
      });
      if (res.periodSummaries) setLastSummaries(res.periodSummaries);
      if (res.config) {
        setLastStatusMessage(res.config.lastMessage || res.message);
        setLastSyncedAt(res.config.lastSyncedAt || '');
        if (user.isAdmin) onConfigChange?.(res.config);
      }
      if (res.updatedExams?.length) {
        onSyncedExams?.(res.updatedExams);
        onSelectPeriod?.(quickPeriodKey);
      }
      notify(res.message || 'បានទាញពិន្ទុជោគជ័យ!', res.success ? 'success' : 'error');
    } catch (err: any) {
      notify(err?.message || 'បរាជ័យក្នុងការទាញពិន្ទុពី Tab!', 'error');
    } finally {
      setSyncingSingle(false);
    }
  };

  const handleSyncAllMappedTabs = async () => {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet មុនសិន!', 'warning');
      return;
    }
    setSyncingAll(true);
    try {
      const res = await apiPost<SyncExamResponse>('/api/homeroom/exams/live-sheet/sync', {
        url: cleanUrl,
        academicYear,
        className: user.isAdmin ? classScope : activeClass,
        tabMappings,
        discoveredTabs,
        saveConfig: user.isAdmin,
      });
      if (res.periodSummaries) setLastSummaries(res.periodSummaries);
      if (res.config) {
        if (res.config.discoveredTabs?.length && discoveredTabs.length === 0) {
          setDiscoveredTabs(res.config.discoveredTabs);
        }
        if (res.config.tabMappings?.length && tabMappings.length === 0) {
          setTabMappings(res.config.tabMappings);
        }
        setLastStatusMessage(res.config.lastMessage || res.message);
        setLastSyncedAt(res.config.lastSyncedAt || '');
        if (user.isAdmin) onConfigChange?.(res.config);
      }
      if (res.updatedExams?.length) {
        onSyncedExams?.(res.updatedExams);
        const firstOk = res.periodSummaries?.find((s) => s.success && s.matchedStudents > 0);
        if (firstOk) onSelectPeriod?.(firstOk.periodKey);
      }
      notify(res.message || 'បានទាញពិន្ទុពីគ្រប់ Tab ជោគជ័យ!', res.success ? 'success' : 'error');
    } catch (err: any) {
      notify(err?.message || 'បរាជ័យក្នុងការទាញពិន្ទុពី Link!', 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  return (
    <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 p-4 space-y-4 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-indigo-700 text-white flex items-center justify-center shrink-0">
            <Link2 className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-indigo-950">
              ទាញយកពិន្ទុប្រឡង និងលទ្ធផលតេស្តពី Link Google Sheet (តាម Tab)
            </h4>
            <p className="text-[11px] text-slate-600">
              គាំទ្រទម្រង់តារាងពិន្ទុ GEIP 3.1.5 និងតារាងពិន្ទុទូទៅ៖ តេស្តដើមឆ្នាំ/ស្តង់ដា ប្រឡងប្រចាំខែ ឆមាសទី១-ទី២ និងប្រចាំឆ្នាំ
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            <X className="w-3.5 h-3.5" />
            <span>បិទ</span>
          </button>
        )}
      </div>

      {/* Step 1: URL + Discover + Scope */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end text-xs">
        <div className="lg:col-span-6 space-y-1">
          <label className="font-bold text-slate-700 block">
            តំណ Link Google Sheet (ត្រូវបើក Share: Anyone with the link - Viewer)
          </label>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/..."
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="lg:col-span-3 space-y-1">
          <label className="font-bold text-slate-700 block">វិសាលភាពថ្នាក់ពេលទាញយក</label>
          {user.isAdmin ? (
            <select
              value={classScope}
              onChange={(e) => setClassScope(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
            >
              <option value="ALL">គ្រប់ថ្នាក់ទាំងអស់ក្នុង Tab</option>
              {activeClass && <option value={activeClass}>តែថ្នាក់ {activeClass}</option>}
            </select>
          ) : (
            <div className="px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-100 font-bold text-slate-800">
              ថ្នាក់ {activeClass || '—'}
            </div>
          )}
        </div>

        <div className="lg:col-span-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={discovering}
            onClick={() => void handleDiscoverTabs(false)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold disabled:opacity-60 whitespace-nowrap"
          >
            <FolderSearch className="w-3.5 h-3.5" />
            <span>{discovering ? 'កំពុងស្វែងរក...' : 'ស្វែងរក Tab'}</span>
          </button>

          {discoveredTabs.length > 0 && (
            <button
              type="button"
              onClick={handleApplyAutoSuggestions}
              title="ផ្គូផ្គង Tab ស្វ័យប្រវត្តិទៅតាមឈ្មោះខែ ឆមាស និងតេស្ត"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-800 font-bold whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>ផ្គូផ្គងស្វ័យប្រវត្តិ</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Single-Tab Pull */}
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 flex flex-wrap items-end gap-2.5 text-xs">
        <div className="flex-1 min-w-[200px] space-y-1">
          <label className="font-bold text-emerald-950 block">
            ទាញលឿន ១ Tab ផ្ទាល់ — ជ្រើសរើសប្រភេទប្រឡង/តេស្តក្នុងប្រព័ន្ធ
          </label>
          <select
            value={quickPeriodKey}
            onChange={(e) => setQuickPeriodKey(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-bold text-slate-900"
          >
            {ENTRY_EXAM_PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label} {savedPeriodSet.has(p.key) ? '✓' : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[220px] space-y-1">
          <label className="font-bold text-emerald-950 block">
            ជ្រើសរើស Tab ពី Google Sheet ({toKhmerNum(discoveredTabs.length)} Tab)
          </label>
          {discoveredTabs.length > 0 ? (
            <select
              value={quickTabValue}
              onChange={(e) => setQuickTabValue(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white font-semibold text-slate-900"
            >
              <option value="">-- ជ្រើសរើស Tab --</option>
              {discoveredTabs.map((t) => (
                <option key={t.gid} value={`gid:${t.gid}`}>
                  {t.name} (gid: {t.gid})
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={quickTabValue.replace(/^(gid:|name:)/, '')}
              onChange={(e) => {
                const v = e.target.value.trim();
                if (/^\d+$/.test(v)) setQuickTabValue(`gid:${v}`);
                else setQuickTabValue(v ? `name:${v}` : '');
              }}
              placeholder="ចុច «ស្វែងរក Tab» ឬវាយឈ្មោះ Tab / gid..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-slate-900"
            />
          )}
        </div>

        <button
          type="button"
          disabled={syncingSingle || syncingAll}
          onClick={() => void handleSyncSingleTab()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-60 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{syncingSingle ? 'កំពុងទាញ...' : 'ទាញ Tab នេះឥឡូវ'}</span>
        </button>
      </div>

      {/* Tab-to-Period Mapping Matrix */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-800">
            កំណត់ការផ្គូផ្គង Tab តាមប្រភេទតេស្ត ខែ ឆមាស និងប្រចាំឆ្នាំ (បានកំណត់{' '}
            {toKhmerNum(mappedCount)} Tab)
          </span>
          {tabMappings.length > 0 && (
            <button
              type="button"
              onClick={() => setTabMappings([])}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:text-rose-900"
            >
              <Trash2 className="w-3 h-3" />
              <span>សម្អាតការផ្គូផ្គង</span>
            </button>
          )}
        </div>

        {discoveredTabs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white/80 p-3 text-xs text-slate-600">
            សូមបញ្ចូលតំណ Link Google Sheet រួចចុច <strong>«ស្វែងរក Tab»</strong> ដើម្បីមើលបញ្ជី Tab ទាំងអស់ក្នុងឯកសារ ហើយផ្គូផ្គងទៅកាន់ តេស្តដើមឆ្នាំ តេស្តស្តង់ដា ប្រចាំខែ ឆមាស និងប្រចាំឆ្នាំ។
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {PERIOD_GROUPS.map((group) => (
              <div
                key={group.title}
                className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2"
              >
                <div className="text-[11px] font-bold text-indigo-900 border-b border-slate-100 pb-1">
                  {group.title}
                </div>
                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                  {group.items.map((item) => {
                    const mapped = mappingByPeriod.get(item.key);
                    const selectVal = mapped?.gid
                      ? `gid:${mapped.gid}`
                      : mapped?.sheetName
                      ? `name:${mapped.sheetName}`
                      : '';
                    return (
                      <div key={item.key} className="grid grid-cols-12 gap-1.5 items-center text-[11px]">
                        <span
                          className={`col-span-5 font-semibold truncate ${
                            mapped ? 'text-indigo-900' : 'text-slate-600'
                          }`}
                          title={item.label}
                        >
                          {item.label} {savedPeriodSet.has(item.key) ? '✓' : ''}
                        </span>
                        <select
                          value={selectVal}
                          onChange={(e) => handleSetMappingForPeriod(item.key, e.target.value)}
                          className={`col-span-7 px-2 py-1 rounded border text-[11px] truncate ${
                            mapped
                              ? 'border-indigo-300 bg-indigo-50/70 font-semibold text-indigo-950'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          <option value="">-- មិនភ្ជាប់ --</option>
                          {discoveredTabs.map((t) => (
                            <option key={t.gid} value={`gid:${t.gid}`}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-indigo-100 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {user.isAdmin && (
            <>
              <button
                type="button"
                disabled={savingConfig || !url.trim()}
                onClick={() => void handleSaveConfig()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-900 font-bold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingConfig ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកការកំណត់ Link & Tab'}</span>
              </button>

              {initialConfig?.url && (
                <button
                  type="button"
                  disabled={disconnecting}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold disabled:opacity-50"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>{disconnecting ? 'កំពុងផ្ដាច់...' : 'ផ្ដាច់ Link'}</span>
                </button>
              )}
            </>
          )}
        </div>

        <button
          type="button"
          disabled={syncingAll || syncingSingle || !url.trim()}
          onClick={() => void handleSyncAllMappedTabs()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold shadow-xs disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
          <span>
            {syncingAll
              ? 'កំពុងទាញពិន្ទុពីគ្រប់ Tab...'
              : `ទាញយកគ្រប់ Tab ដែលបានកំណត់ (${toKhmerNum(mappedCount)})`}
          </span>
        </button>
      </div>

      {/* Sync Result Summary */}
      {(lastStatusMessage || lastSummaries.length > 0) && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 text-xs">
          {lastStatusMessage && (
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
              <span>{lastStatusMessage}</span>
              {lastSyncedAt && (
                <span className="text-[11px] text-slate-500">ទាញចុងក្រោយ៖ {lastSyncedAt}</span>
              )}
            </div>
          )}

          {lastSummaries.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
              {lastSummaries.map((s, idx) => (
                <div
                  key={`${s.periodKey}-${s.gid}-${idx}`}
                  className={`rounded-lg border p-2 text-[11px] flex items-start gap-2 ${
                    s.success
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                      : 'border-amber-200 bg-amber-50/70 text-amber-950'
                  }`}
                >
                  {s.success ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold truncate">
                      {s.periodLabel || getPeriodLabel(s.periodKey)} ← {s.sheetName || s.gid}
                    </div>
                    <div className="text-slate-700 mt-0.5">{s.message}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
