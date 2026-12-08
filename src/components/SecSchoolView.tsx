import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
  Users,
  GraduationCap,
  School,
  X,
  CheckSquare,
  Square,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { OrgInfo, UserSession } from '../types';
import { apiGet, apiPost } from '../utils/api';
import { toKhmerNum } from '../utils/khmer';
import {
  DEFAULT_ACADEMIC_YEAR,
  toKhmerAcademicYear,
  type AcademicYear,
} from '../utils/academicYear';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import {
  createDebouncedSync,
  readDraftRecord,
  removeDraftRecord,
  writeDraftRecord,
  type DebouncedSync,
} from '../utils/persistentDraftStore';

interface SecSchoolSummary {
  totalStudents: number;
  femaleStudents: number;
  lowerSecStudents: number;
  lowerSecFemale: number;
  upperSecStudents: number;
  upperSecFemale: number;
  scienceStudents?: number;
  scienceFemale?: number;
  socialStudents?: number;
  socialFemale?: number;
  vocationalStudents?: number;
  vocationalFemale?: number;
  g10Science?: number;
  g10Social?: number;
  g11Science?: number;
  g11Social?: number;
  g12Science?: number;
  g12Social?: number;
  totalClasses: number;
  totalStaff: number;
  femaleStaff: number;
  teachingStaff: number;
  nonTeachingStaff: number;
  contractStaff: number;
  disabilityStudents: number;
  healthStudents: number;
  vulnerableStudents: number;
  directorName: string;
  viceDirectorCount: number;
  utmX: string;
  utmY: string;
  generatedAt: string;
}

interface SecSchoolApiResponse {
  success: boolean;
  message?: string;
  autoData?: Record<string, string | boolean>;
  savedData?: Record<string, string | boolean>;
  mergedData?: Record<string, string | boolean>;
  summary?: SecSchoolSummary;
  updatedAt?: string;
}

interface SecSchoolViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  activeAcademicYear?: AcademicYear;
}

const SEC_PAGES = [
  { id: 'page1', num: 1, numKh: '១', shortTitle: 'អត្តសញ្ញាណ និង ២.(ក) ថ្នាក់ ៧-៩', label: 'ទំព័រ ១៖ អត្តសញ្ញាណ សាវតារ និង សិស្ស ២.(ក) ថ្នាក់ ៧-៩' },
  { id: 'page2', num: 2, numKh: '២', shortTitle: 'សិស្ស ២.(ក) ថ្នាក់ ១០, ១១, ១២', label: 'ទំព័រ ២៖ សិស្សតាមអាយុ ២.(ក) ថ្នាក់ ១០, ១១, ១២' },
  { id: 'page3', num: 3, numKh: '៣', shortTitle: 'ពិការ ជនជាតិដើម ភៀសសឹក ២.(ខ)-(ឃ)', label: 'ទំព័រ ៣៖ ពិការភាព ជនជាតិដើម ភៀសសឹក ២.(ខ)-(ឃ)' },
  { id: 'page4', num: 4, numKh: '៤', shortTitle: 'លទ្ធផលប្រឡង ២.(ង)-(ឆ) និង បន្ទប់រៀន ៣', label: 'ទំព័រ ៤៖ លទ្ធផលប្រឡង ២.(ង)-(ឆ) និង បន្ទប់រៀន ៣.(ក)-(ខ២)' },
  { id: 'page5', num: 5, numKh: '៥', shortTitle: 'បុគ្គលិក ៤.(ក)-៤.(គ)', label: 'ទំព័រ ៥៖ បុគ្គលិក ៤.(ក)-៤.(គ)' },
  { id: 'page6', num: 6, numKh: '៦', shortTitle: 'កម្រិតវប្បធម៌ ៤.(ឃ)-(ង) និង អគារ ៥.(ក)', label: 'ទំព័រ ៦៖ កម្រិតវប្បធម៌ មុខវិជ្ជា ៤.(ឃ)-(ង) និង អគារ ៥.(ក)' },
  { id: 'page7', num: 7, numKh: '៧', shortTitle: 'បន្ទប់ សម្ភារៈ អនាម័យ ៥.(ក)-(ឆ)', label: 'ទំព័រ ៧៖ បន្ទប់ សម្ភារៈ ផ្ទៃដី លាងដៃ បង្គន់ ទឹក ឧបករណ៍ ៥.(ក)-(ឆ)' },
  { id: 'page8', num: 8, numKh: '៨', shortTitle: 'អ៊ីនធឺណិត កីឡា ៥.(ជ)-(ញ) និង ៦.(ក)', label: 'ទំព័រ ៨៖ អ៊ីនធឺណិត កីឡា អន្តេវាសិក ៥.(ជ)-(ញ) និង សហគមន៍ ៦.(ក)' },
  { id: 'page9', num: 9, numKh: '៩', shortTitle: 'ហិរញ្ញប្បទាន ៦.(ខ) ថ្នាំព្រូន ៧ និង ហត្ថលេខា', label: 'ទំព័រ ៩៖ ហិរញ្ញប្បទាន ៦.(ខ) ថ្នាំព្រូន ៧ និង ហត្ថលេខា' },
];

type SecViewMode = 'single' | 'grid';
type PrintScope = 'all' | 'current' | 'custom';
type MarginPreset = 'minimal' | 'tight' | 'standard';

export function SecSchoolView({ user, orgInfo, activeAcademicYear }: SecSchoolViewProps) {
  const { notify, confirmAction } = useUi();
  const yearCode = activeAcademicYear || DEFAULT_ACADEMIC_YEAR;
  const yearKh = toKhmerAcademicYear(yearCode);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDataRef = useRef<Record<string, string | boolean> | null>(null);
  const hasUnsavedLocalRef = useRef(false);
  const iframeReadyRef = useRef(false);
  const localDraftKey = `sec_school_unsaved:${yearCode}`;

  const debouncedLocalBackupRef = useRef<
    DebouncedSync<[string, Record<string, string | boolean>]> | null
  >(null);
  if (!debouncedLocalBackupRef.current) {
    debouncedLocalBackupRef.current = createDebouncedSync(
      (key: string, payload: Record<string, string | boolean>) => {
        writeDraftRecord(key, payload);
      },
      300,
      2500
    );
  }

  const [loading, setLoading] = useState(true);
  const [autoFilling, setAutoFilling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveLabel, setSaveLabel] = useState('កំពុងផ្ទុក...');
  const [updatedAt, setUpdatedAt] = useState('');
  const [summary, setSummary] = useState<SecSchoolSummary | null>(null);
  const [activePageId, setActivePageId] = useState<string>('page1');
  const [viewMode, setViewMode] = useState<SecViewMode>('single');

  // Screen zoom state (default: Fit Width so paper fills the container cleanly without big side borders)
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [zoomPercent, setZoomPercent] = useState<number>(100);

  // Print modal state
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printScope, setPrintScope] = useState<PrintScope>('all');
  const [customPrintPages, setCustomPrintPages] = useState<string[]>(SEC_PAGES.map((p) => p.id));
  const [showRunningHeader, setShowRunningHeader] = useState(true);
  const [autoFitA4, setAutoFitA4] = useState(true);
  const [includeGuideOnPrint, setIncludeGuideOnPrint] = useState(false);
  const [marginPreset, setMarginPreset] = useState<MarginPreset>('tight');
  const [printScaleMode, setPrintScaleMode] = useState<'auto' | 'manual'>('auto');
  const [printScalePercent, setPrintScalePercent] = useState<number>(100);

  const activePageMeta = useMemo(
    () => SEC_PAGES.find((p) => p.id === activePageId) || SEC_PAGES[0],
    [activePageId]
  );

  const postToIframe = useCallback((payload: Record<string, unknown>) => {
    const win = iframeRef.current?.contentWindow;
    if (win) {
      win.postMessage(payload, '*');
    }
  }, []);

  const persistFormData = useCallback(
    async (data: Record<string, string | boolean>, showToast = false) => {
      setSaving(true);
      setSaveLabel('កំពុងរក្សាទុក...');
      try {
        const res = await apiPost<{ success: boolean; updatedAt?: string; message?: string }>(
          '/api/sec-school',
          { data }
        );
        if (res.success) {
          debouncedLocalBackupRef.current?.cancel();
          hasUnsavedLocalRef.current = false;
          removeDraftRecord(localDraftKey);
          setUpdatedAt(res.updatedAt || '');
          setSaveLabel('បានរក្សាទុក ✓');
          if (showToast) notify('បានរក្សាទុកទិន្នន័យតារាង SEC_School ជោគជ័យ!', 'success');
        } else {
          setSaveLabel('រក្សាទុកមិនបានសម្រេច');
          if (showToast) notify(res.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
        }
      } catch {
        setSaveLabel('រក្សាទុកមិនបានសម្រេច');
      } finally {
        setSaving(false);
      }
    },
    [notify, localDraftKey]
  );

  const loadSecSchool = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<SecSchoolApiResponse>('/api/sec-school');
      if (res.success && res.mergedData) {
        const localDraft = readDraftRecord<Record<string, string | boolean>>(localDraftKey);
        const hasLocalOverlay =
          localDraft?.data &&
          typeof localDraft.data === 'object' &&
          Object.keys(localDraft.data).length > 0;
        const effectiveData = hasLocalOverlay
          ? { ...res.mergedData, ...localDraft.data }
          : res.mergedData;

        latestDataRef.current = effectiveData;
        setSummary(res.summary || null);
        setUpdatedAt(res.updatedAt || '');
        setSaveLabel(hasLocalOverlay ? 'កំពុងសមកាលកម្មទិន្នន័យព្រាង...' : 'បានទាញទិន្នន័យស្វ័យប្រវត្តិ ✓');
        if (iframeReadyRef.current) {
          postToIframe({ type: 'SEC_APPLY_DATA', data: effectiveData });
        }
        if (hasLocalOverlay) {
          persistFormData(effectiveData, false);
        }
      } else {
        setSaveLabel('មិនអាចផ្ទុកទិន្នន័យបាន');
      }
    } catch {
      setSaveLabel('មានបញ្ហាការតភ្ជាប់');
    } finally {
      setLoading(false);
    }
  }, [postToIframe, localDraftKey, persistFormData]);

  useEffect(() => {
    loadSecSchool();
  }, [loadSecSchool]);

  // Listen to messages from the official 9-page iframe form
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'SEC_READY') {
        iframeReadyRef.current = true;
        postToIframe({ type: 'SEC_SET_YEAR', yearKh });
        postToIframe({ type: 'SEC_SET_ORG', schoolName: orgInfo.orgName });
        postToIframe({ type: 'SEC_SET_LAYOUT', mode: 'single' });
        postToIframe({ type: 'SEC_SET_ZOOM', mode: 'fit' });
        if (latestDataRef.current) {
          postToIframe({ type: 'SEC_APPLY_DATA', data: latestDataRef.current });
        }
      } else if (msg.type === 'SEC_LAYOUT_SYNC' && (msg.mode === 'single' || msg.mode === 'grid')) {
        setViewMode(msg.mode);
        if (typeof msg.pageId === 'string' && msg.pageId.startsWith('page')) {
          setActivePageId(msg.pageId);
        }
      } else if (msg.type === 'SEC_PAGE_SYNC' && typeof msg.pageId === 'string') {
        if (msg.pageId.startsWith('page')) {
          setActivePageId(msg.pageId);
        }
      } else if (msg.type === 'SEC_ZOOM_SYNC' && typeof msg.zoomPercent === 'number') {
        setZoomPercent(msg.zoomPercent);
        if (msg.mode === 'fit' || msg.mode === 'manual') {
          setZoomMode(msg.mode);
        }
      } else if (msg.type === 'SEC_CHANGED' && msg.data && typeof msg.data === 'object') {
        latestDataRef.current = msg.data;
        hasUnsavedLocalRef.current = true;
        debouncedLocalBackupRef.current?.(localDraftKey, msg.data);
        setSaveLabel('កំពុងកែប្រែ...');
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(() => {
          persistFormData(msg.data, false);
        }, 800);
      } else if (msg.type === 'SEC_DATA_RESPONSE' && msg.data) {
        const data = msg.data as Record<string, string | boolean>;
        if (msg.requestId === 'export-json') {
          const code = String(data.school_code || data.sch_name_now || orgInfo.orgName || 'SEC_School')
            .replace(/\s+/g, '_');
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `ASCF_SEC_${yearCode}_${code}.json`;
          a.click();
          URL.revokeObjectURL(url);
          notify('បានទាញយកឯកសារ JSON តារាង SEC_School ជោគជ័យ!', 'success');
          void confirmClearModuleAfterExport({
            moduleKey: 'sec_school',
            moduleLabel: 'ស្ថិតិអប់រំ (SEC_School)',
            user,
            auth: { isAdmin: user.isAdmin, canManage: true },
            confirmAction,
            notify,
            onCleared: () => {
              if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
              postToIframe({ type: 'SEC_RESET' });
              debouncedLocalBackupRef.current?.cancel();
              hasUnsavedLocalRef.current = false;
              removeDraftRecord(localDraftKey);
              latestDataRef.current = {};
              setUpdatedAt('');
              setSaveLabel('បានសម្អាត');
            },
          });
        } else if (msg.requestId === 'manual-save') {
          latestDataRef.current = data;
          persistFormData(data, true);
        }
      }
    };

    const flushLocalBackup = () => {
      if (debouncedLocalBackupRef.current?.isPending()) {
        debouncedLocalBackupRef.current.flush();
      } else if (hasUnsavedLocalRef.current && latestDataRef.current) {
        writeDraftRecord(localDraftKey, latestDataRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushLocalBackup();
    };
    const periodicBackup = window.setInterval(flushLocalBackup, 4000);

    window.addEventListener('message', onMessage);
    window.addEventListener('beforeunload', flushLocalBackup);
    window.addEventListener('pagehide', flushLocalBackup);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(periodicBackup);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('beforeunload', flushLocalBackup);
      window.removeEventListener('pagehide', flushLocalBackup);
      document.removeEventListener('visibilitychange', onVisibility);
      flushLocalBackup();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [orgInfo.orgName, notify, confirmAction, user, persistFormData, postToIframe, yearCode, yearKh, localDraftKey]);

  useEffect(() => {
    if (iframeReadyRef.current) {
      postToIframe({ type: 'SEC_SET_YEAR', yearKh });
      postToIframe({ type: 'SEC_SET_ORG', schoolName: orgInfo.orgName });
    }
  }, [yearKh, orgInfo.orgName, postToIframe]);

  const handleAutoFillFromDb = async (resetManual = false) => {
    if (resetManual) {
      const ok = await confirmAction(
        'សកម្មភាពនេះនឹងសម្អាតទិន្នន័យដែលបានបំពេញដោយដៃ (ទំព័រ ៧-៩) ហើយជំនួសដោយទិន្នន័យស្វ័យប្រវត្តិថ្មីពីប្រព័ន្ធ។',
        'ទាញទិន្នន័យស្វ័យប្រវត្តិឡើងវិញទាំងស្រុង?',
        true
      );
      if (!ok) return;
    }

    setAutoFilling(true);
    try {
      const res = await apiPost<SecSchoolApiResponse>('/api/sec-school/autofill', { resetManual });
      if (res.success && res.mergedData) {
        if (resetManual) {
          debouncedLocalBackupRef.current?.cancel();
          hasUnsavedLocalRef.current = false;
          removeDraftRecord(localDraftKey);
        }
        latestDataRef.current = res.mergedData;
        setSummary(res.summary || null);
        setUpdatedAt(res.updatedAt || '');
        setSaveLabel('បានទាញទិន្នន័យស្វ័យប្រវត្តិ ✓');
        postToIframe({ type: 'SEC_APPLY_DATA', data: res.mergedData });
        notify(
          res.message || 'បានទាញទិន្នន័យពីប្រព័ន្ធចូលតារាង SEC_School ដោយស្វ័យប្រវត្តិជោគជ័យ!',
          'success'
        );
      } else {
        notify(res.message || 'មិនអាចទាញទិន្នន័យស្វ័យប្រវត្តិបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការទាញទិន្នន័យស្វ័យប្រវត្តិ!', 'error');
    } finally {
      setAutoFilling(false);
    }
  };

  const handleResetAll = async () => {
    const ok = await confirmAction(
      'ទិន្នន័យក្នុងទម្រង់ជំរឿនទាំង ៩ ទំព័រនឹងត្រូវសម្អាត (អ្នកអាចចុច «ទាញទិន្នន័យស្វ័យប្រវត្តិ» ឡើងវិញបានគ្រប់ពេល)។',
      'សម្អាតទិន្នន័យតារាង SEC_School ទាំងអស់?',
      true
    );
    if (!ok) return;
    postToIframe({ type: 'SEC_RESET' });
    debouncedLocalBackupRef.current?.cancel();
    hasUnsavedLocalRef.current = false;
    removeDraftRecord(localDraftKey);
    latestDataRef.current = {};
    await persistFormData({}, false);
    setSaveLabel('បានសម្អាត');
    notify('បានសម្អាតទម្រង់តារាង SEC_School រួចរាល់!', 'info');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = JSON.parse(String(ev.target?.result || '{}'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('invalid');
        }
        const ok = await confirmReplaceOnImport(confirmAction, 'ស្ថិតិអប់រំ (SEC_School)');
        if (!ok) return;
        latestDataRef.current = parsed;
        postToIframe({ type: 'SEC_APPLY_DATA', data: parsed });
        await persistFormData(parsed, false);
        notify('បាននាំចូលទិន្នន័យ JSON ចូលតារាង SEC_School ជោគជ័យ!', 'success');
      } catch {
        notify('ឯកសារ JSON មិនត្រឹមត្រូវទេ!', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleSwitchMode = (mode: SecViewMode) => {
    setViewMode(mode);
    postToIframe({ type: 'SEC_SET_LAYOUT', mode, pageId: activePageId });
  };

  const handleScrollToPage = (pageId: string) => {
    if (!pageId) return;
    setActivePageId(pageId);
    if (viewMode === 'grid') {
      setViewMode('single');
      postToIframe({ type: 'SEC_SET_LAYOUT', mode: 'single', pageId });
    }
    postToIframe({ type: 'SEC_SET_ACTIVE_PAGE', pageId });
  };

  const handleSetManualZoom = (nextPercent: number) => {
    const clamped = Math.min(150, Math.max(55, Math.round(nextPercent)));
    if (viewMode === 'grid') {
      setViewMode('single');
      postToIframe({ type: 'SEC_SET_LAYOUT', mode: 'single' });
    }
    setZoomMode('manual');
    setZoomPercent(clamped);
    postToIframe({ type: 'SEC_SET_ZOOM', mode: 'manual', scale: clamped / 100 });
  };

  const handleFitWidth = () => {
    if (viewMode === 'grid') {
      setViewMode('single');
      postToIframe({ type: 'SEC_SET_LAYOUT', mode: 'single' });
    }
    setZoomMode('fit');
    postToIframe({ type: 'SEC_SET_ZOOM', mode: 'fit' });
  };

  const handleQuickPrintCurrentPage = () => {
    postToIframe({
      type: 'SEC_PRINT',
      pages: [activePageId],
      includeGuide: false,
      showRunningHeader: true,
      autoFitA4: true,
      marginPreset,
      printScale: printScaleMode === 'manual' ? printScalePercent / 100 : 'auto',
    });
  };

  const toggleCustomPrintPage = (pageId: string) => {
    setCustomPrintPages((prev) =>
      prev.includes(pageId)
        ? prev.filter((id) => id !== pageId)
        : SEC_PAGES.map((p) => p.id).filter((id) => id === pageId || prev.includes(id))
    );
  };

  const selectedPrintPageList = useMemo(() => {
    if (printScope === 'all') return SEC_PAGES.map((p) => p.id);
    if (printScope === 'current') return [activePageId];
    return customPrintPages;
  }, [printScope, activePageId, customPrintPages]);

  const totalPrintSheets = selectedPrintPageList.length + (includeGuideOnPrint ? 1 : 0);

  const handleConfirmPrint = () => {
    if (totalPrintSheets === 0) {
      notify('សូមជ្រើសរើសយ៉ាងតិច ១ ទំព័រ ដើម្បីបោះពុម្ព!', 'error');
      return;
    }
    setShowPrintModal(false);
    postToIframe({
      type: 'SEC_PRINT',
      pages: selectedPrintPageList,
      includeGuide: includeGuideOnPrint,
      showRunningHeader,
      autoFitA4,
      marginPreset,
      printScale: printScaleMode === 'manual' ? printScalePercent / 100 : 'auto',
    });
  };

  return (
    <div className="space-y-4">
      {/* Header & Auto-Fill Controls Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        <div className="px-4 py-3.5 md:px-5 md:py-4 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0 shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base md:text-lg font-bold text-slate-900">
                  តារាងជំរឿនសាលារៀន ASCF SEC_School (ឆ្នាំសិក្សា {yearKh})
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                  {saving || loading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3" />
                  )}
                  <span>{saveLabel}</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {orgInfo.orgName} · បង្ហាញគ្រប់ផ្នែកតជាប់គ្នាស្អាតគ្មានចន្លោះទំនេរ អូសមើល និងពង្រីក/ពង្រួមពេញក្រដាស A4
                {updatedAt ? ` · រក្សាទុកចុងក្រោយ៖ ${updatedAt}` : ''}
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleAutoFillFromDb(false)}
              disabled={autoFilling || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
              title="ទាញទិន្នន័យសិស្ស បុគ្គលិក ថ្នាក់រៀន នាយក/នាយករង GPS និងមុខវិជ្ជាថ្មីបំផុតពីមូលដ្ឋានទិន្នន័យ (រក្សាទុកផ្នែកអគារ/សម្ភារៈដែលបានបំពេញដោយដៃ)"
            >
              {autoFilling ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>ទាញទិន្នន័យស្វ័យប្រវត្តិ</span>
            </button>

            <button
              type="button"
              onClick={() => postToIframe({ type: 'SEC_REQUEST_DATA', requestId: 'manual-save' })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
            >
              <Save className="w-4 h-4" />
              <span>រក្សាទុក</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPrintModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs transition"
            >
              <Printer className="w-4 h-4" />
              <span>បោះពុម្ព / PDF (A4)</span>
            </button>
          </div>
        </div>

        {/* Live Auto-Fill Summary Strip */}
        {summary && (
          <div className="px-4 py-3 md:px-5 bg-slate-50/80 border-b border-slate-200/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <GraduationCap className="w-3.5 h-3.5 text-blue-600" />
                <span>សិស្សសរុប (៧-១២)</span>
              </div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {toKhmerNum(summary.totalStudents)} នាក់
                <span className="text-[11px] font-semibold text-pink-600 ml-1">
                  (ស្រី {toKhmerNum(summary.femaleStudents)})
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <School className="w-3.5 h-3.5 text-indigo-600" />
                <span>បឋមភូមិ / ទុតិយភូមិ</span>
              </div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {toKhmerNum(summary.lowerSecStudents)} / {toKhmerNum(summary.upperSecStudents)}
                <span className="text-[11px] font-normal text-slate-500 ml-1">
                  ({toKhmerNum(summary.totalClasses)} ថ្នាក់)
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>បុគ្គលិកសរុប</span>
              </div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {toKhmerNum(summary.totalStaff)} នាក់
                <span className="text-[11px] font-semibold text-pink-600 ml-1">
                  (ស្រី {toKhmerNum(summary.femaleStaff)})
                </span>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[11px] text-slate-500">បង្រៀន / មិនបង្រៀន</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {toKhmerNum(summary.teachingStaff)} / {toKhmerNum(summary.nonTeachingStaff)}
                {summary.contractStaff > 0 && (
                  <span className="text-[11px] font-medium text-amber-700 ml-1">
                    (+កិច្ចសន្យា {toKhmerNum(summary.contractStaff)})
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="text-[11px] text-slate-500">ពិការ / សុខភាព / លំបាក</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {toKhmerNum(summary.disabilityStudents)} · {toKhmerNum(summary.healthStudents)} ·{' '}
                {toKhmerNum(summary.vulnerableStudents)}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Database className="w-3.5 h-3.5 text-slate-600" />
                <span>គណៈគ្រប់គ្រង & GPS</span>
              </div>
              <div className="mt-0.5 text-xs font-bold text-slate-900 truncate">
                {summary.directorName || '—'} (+{toKhmerNum(summary.viceDirectorCount)} នាយករង)
              </div>
              {summary.utmX && summary.utmY && (
                <div className="text-[10px] text-slate-500 font-mono-num truncate">
                  UTM: {summary.utmX}, {summary.utmY}
                </div>
              )}
            </div>
          </div>
        )}

        {summary && summary.upperSecStudents > 0 && (
          <div className="px-4 py-2 md:px-5 bg-white border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 tabular-nums">
              <span>
                <strong className="text-indigo-800">សិស្សវិទ្យាសាស្ត្រ៖</strong>{' '}
                <strong className="text-slate-900">{toKhmerNum(summary.scienceStudents || 0)} នាក់</strong>{' '}
                <span className="text-slate-500">
                  (ស្រី {toKhmerNum(summary.scienceFemale || 0)} · ទី១១៖ {toKhmerNum(summary.g11Science || 0)}, ទី១២៖ {toKhmerNum(summary.g12Science || 0)}
                  {(summary.g10Science || 0) > 0 ? `, ទី១០៖ ${toKhmerNum(summary.g10Science || 0)}` : ''})
                </span>
              </span>
              <span aria-hidden="true" className="text-slate-300">|</span>
              <span>
                <strong className="text-emerald-800">សិស្សថ្នាក់សង្គម៖</strong>{' '}
                <strong className="text-slate-900">{toKhmerNum(summary.socialStudents || 0)} នាក់</strong>{' '}
                <span className="text-slate-500">
                  (ស្រី {toKhmerNum(summary.socialFemale || 0)} · ទី១១៖ {toKhmerNum(summary.g11Social || 0)}, ទី១២៖ {toKhmerNum(summary.g12Social || 0)}
                  {(summary.g10Social || 0) > 0 ? `, ទី១០៖ ${toKhmerNum(summary.g10Social || 0)}` : ''})
                </span>
              </span>
              {(summary.vocationalStudents || 0) > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">|</span>
                  <span>
                    <strong className="text-amber-800">វិជ្ជាជីវៈ៖</strong>{' '}
                    <strong className="text-slate-900">{toKhmerNum(summary.vocationalStudents || 0)} នាក់</strong>{' '}
                    <span className="text-slate-500">(ស្រី {toKhmerNum(summary.vocationalFemale || 0)})</span>
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleScrollToPage('page2')}
              className="text-xs font-bold text-indigo-700 hover:text-indigo-900 hover:underline whitespace-nowrap shrink-0"
            >
              មើលតារាង ២.(ក) ទំព័រ ២ →
            </button>
          </div>
        )}

        {/* Secondary Navigation, Zoom & View Utility Bar */}
        <div className="px-4 py-2.5 md:px-5 flex flex-wrap items-center justify-between gap-2 bg-white border-b border-slate-200/80">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            {/* View Mode Toggle: Scroll All (default) vs Grid Overview */}
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => handleSwitchMode('single')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  viewMode === 'single'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="បង្ហាញគ្រប់ ៩ ទំព័រតគ្នា អាចអូសចុះឡើងបានទាំងអស់"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>គ្រប់ទំព័រ (អូសមើល)</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('grid')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="មើលសង្ខេបក្រដាស A4 ទាំង ៩ សន្លឹកជាក្រឡាចត្រង្គ"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>ក្រឡាចត្រង្គ</span>
              </button>
            </div>

            {/* Interactive Paper Zoom In / Zoom Out / Fit Width */}
            <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200/80">
              <button
                type="button"
                onClick={() => handleSetManualZoom(zoomPercent - 10)}
                disabled={zoomPercent <= 55}
                className="p-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 disabled:opacity-40 transition"
                title="ពង្រួមក្រដាស (−១០%)"
                aria-label="ពង្រួមក្រដាស"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>

              <input
                type="range"
                min={55}
                max={145}
                step={5}
                value={zoomPercent}
                onChange={(e) => handleSetManualZoom(Number(e.target.value))}
                aria-label="កម្រិតពង្រីក ឬពង្រួមក្រដាស"
                className="w-20 sm:w-24 accent-blue-700 cursor-pointer mx-1"
              />

              <span className="min-w-[42px] text-center text-xs font-bold text-slate-800 tabular-nums">
                {zoomPercent}%
              </span>

              <button
                type="button"
                onClick={() => handleSetManualZoom(zoomPercent + 10)}
                disabled={zoomPercent >= 150}
                className="p-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 disabled:opacity-40 transition"
                title="ពង្រីកក្រដាស (+១០%)"
                aria-label="ពង្រីកក្រដាស"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleFitWidth}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  zoomMode === 'fit' && viewMode !== 'grid'
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-white text-slate-700 hover:bg-slate-50 border border-slate-200'
                }`}
                title="ពង្រីកក្រដាសឱ្យពេញទទឹងអេក្រង់ដោយស្វ័យប្រវត្តិ"
              >
                <Maximize2 className="w-3 h-3" />
                <span>ពេញក្រដាស</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => postToIframe({ type: 'SEC_TOGGLE_GUIDE' })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>សេចក្ដីណែនាំ</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleAutoFillFromDb(true)}
              disabled={autoFilling}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
              title="សម្អាតទាំងអស់ រួចទាញទិន្នន័យស្វ័យប្រវត្តិឡើងវិញ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoFilling ? 'animate-spin' : ''}`} />
              <span>ទាញថ្មីទាំងស្រុង</span>
            </button>

            <button
              type="button"
              onClick={() => postToIframe({ type: 'SEC_REQUEST_DATA', requestId: 'export-json' })}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>រក្សាទុក JSON</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>នាំចូល JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={handleImportJson}
            />

            <button
              type="button"
              onClick={handleResetAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>សម្អាត</span>
            </button>
          </div>
        </div>

        {/* Quick Scroll Jump Bar (All 9 pages stay visible; clicking scrolls smoothly to that section) */}
        <div className="px-4 py-2 md:px-5 bg-slate-50 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-500 mr-0.5">រំកិលរហ័សទៅទំព័រ៖</span>
            <div className="flex flex-wrap items-center gap-1">
              {SEC_PAGES.map((p) => {
                const isActive = p.id === activePageId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleScrollToPage(p.id)}
                    title={p.label}
                    className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-bold border transition ${
                      isActive
                        ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:border-blue-400 hover:text-blue-700'
                    }`}
                  >
                    {p.numKh}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between md:justify-end gap-2">
            <div className="text-xs font-semibold text-slate-700 truncate max-w-md">
              <span className="text-blue-700 font-bold">ទំព័រ {activePageMeta.numKh}/៩៖</span>{' '}
              <span>{activePageMeta.shortTitle}</span>
            </div>

            <button
              type="button"
              onClick={handleQuickPrintCurrentPage}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-300 text-xs font-bold transition shrink-0"
              title={`បោះពុម្ពតែសន្លឹក A4 ទំព័រទី ${activePageMeta.numKh} នេះ`}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>បោះពុម្ពទំព័រ {activePageMeta.numKh}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Official 9-Page Scrollable Full-Width MoEYS Form Embedded Frame */}
      <div className="bg-slate-200 rounded-2xl border border-slate-300 shadow-inner overflow-hidden relative">
        {loading && (
          <div className="absolute inset-0 z-10 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-slate-700">
            <Loader2 className="w-7 h-7 animate-spin text-blue-700" />
            <span className="text-xs font-bold">កំពុងទាញទិន្នន័យចូលតារាង SEC_School ដោយស្វ័យប្រវត្តិ...</span>
          </div>
        )}
        <iframe
          ref={iframeRef}
          src="/sec-school-form.html?embedded=1"
          title={`តារាងជំរឿនសាលារៀន ASCF SEC ${yearKh}`}
          className="w-full h-[84vh] min-h-[820px] border-0 block bg-slate-200"
        />
      </div>

      {/* A4 Print Options & Scale Modal */}
      {showPrintModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPrintModal(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                  <Printer className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    បោះពុម្ពតារាង SEC_School ជាក្រដាស A4 ពេញស្អាត
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    តម្រៀបផ្នែកនីមួយៗជាប់គ្នាស្អាតលើសន្លឹក A4 គ្មានចន្លោះទំនេរធំ ការពារកុំឱ្យតារាងដាច់ និងភ្ជាប់ក្បាលទំព័រស្វ័យប្រវត្តិ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition"
                aria-label="បិទ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-5">
              {/* 1. Scope Selection */}
              <div>
                <div className="text-xs font-bold text-slate-800 mb-2">១. ជ្រើសរើសផ្នែកត្រូវបោះពុម្ព</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintScope('all')}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition ${
                      printScope === 'all'
                        ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600 text-blue-900'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">គ្រប់ផ្នែកទាំងអស់</div>
                    <div className="text-[11px] opacity-75 mt-0.5">ផ្នែក ១ ដល់ ៧ + ហត្ថលេខា (តម្រៀបពេញ A4)</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPrintScope('current')}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition ${
                      printScope === 'current'
                        ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600 text-blue-900'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">តែទំព័រកំពុងមើល</div>
                    <div className="text-[11px] opacity-75 mt-0.5 truncate">
                      ទំព័រទី {activePageMeta.numKh} ({activePageMeta.shortTitle})
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPrintScope('custom')}
                    className={`text-left px-3.5 py-2.5 rounded-xl border transition ${
                      printScope === 'custom'
                        ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600 text-blue-900'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">ជ្រើសទំព័រតាមត្រូវការ</div>
                    <div className="text-[11px] opacity-75 mt-0.5">
                      បានជ្រើស {toKhmerNum(customPrintPages.length)} / ៩ ទំព័រ
                    </div>
                  </button>
                </div>

                {/* Custom Page Selector Grid */}
                {printScope === 'custom' && (
                  <div className="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-bold text-slate-600">
                        ជ្រើសរើសសន្លឹក A4 ដែលចង់បោះពុម្ព៖
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCustomPrintPages(SEC_PAGES.map((p) => p.id))}
                          className="text-[11px] font-bold text-blue-700 hover:underline"
                        >
                          ជ្រើសទាំងអស់
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setCustomPrintPages([])}
                          className="text-[11px] font-bold text-slate-500 hover:underline"
                        >
                          ដោះទាំងអស់
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {SEC_PAGES.map((p) => {
                        const checked = customPrintPages.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => toggleCustomPrintPage(p.id)}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-left text-xs transition ${
                              checked
                                ? 'bg-white border-blue-500 text-slate-900 font-semibold'
                                : 'bg-slate-100/70 border-slate-200 text-slate-500'
                            }`}
                          >
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-blue-700 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{p.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Margin & Print Scale Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <div className="text-xs font-bold text-slate-800 mb-2">
                    ២. គែមក្រដាស A4 (ការពារសល់គែមសធំ)
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMarginPreset('minimal')}
                      className={`px-2 py-2 rounded-lg border text-[11px] font-bold text-center transition ${
                        marginPreset === 'minimal'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      ពេញគែម
                      <div className="text-[10px] font-normal opacity-80">1.5mm</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarginPreset('tight')}
                      className={`px-2 py-2 rounded-lg border text-[11px] font-bold text-center transition ${
                        marginPreset === 'tight'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      គែមស្ដើង
                      <div className="text-[10px] font-normal opacity-80">2.5mm (ណែនាំ)</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMarginPreset('standard')}
                      className={`px-2 py-2 rounded-lg border text-[11px] font-bold text-center transition ${
                        marginPreset === 'standard'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      ស្ដង់ដារ
                      <div className="text-[10px] font-normal opacity-80">5mm</div>
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-800">
                      ៣. ពង្រីក/ពង្រួមពេលបោះពុម្ព
                    </span>
                    <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setPrintScaleMode('auto')}
                        className={`px-2 py-0.5 rounded-md transition ${
                          printScaleMode === 'auto' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        ស្វ័យប្រវត្តិ
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintScaleMode('manual')}
                        className={`px-2 py-0.5 rounded-md transition ${
                          printScaleMode === 'manual' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        កំណត់ %
                      </button>
                    </div>
                  </div>
                  {printScaleMode === 'auto' ? (
                    <div className="text-[11px] text-slate-600 py-1.5">
                      តម្រឹមទទឹង និងកម្ពស់ពេញក្រដាស A4 ដោយស្វ័យប្រវត្តិ (១០០% មិនសល់គែមសធំ)
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setPrintScalePercent((v) => Math.max(80, v - 2))}
                        className="p-1 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        min={80}
                        max={115}
                        step={1}
                        value={printScalePercent}
                        onChange={(e) => setPrintScalePercent(Number(e.target.value))}
                        className="flex-1 accent-blue-700 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setPrintScalePercent((v) => Math.min(115, v + 2))}
                        className="p-1 rounded-md bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[38px] text-right text-xs font-bold text-blue-700 tabular-nums">
                        {printScalePercent}%
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* 4. Formatting Safeguards */}
              <div>
                <div className="text-xs font-bold text-slate-800 mb-2">
                  ៤. ចំណងជើង និងការការពារដាច់តារាង
                </div>
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showRunningHeader}
                      onChange={(e) => setShowRunningHeader(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-blue-700 rounded"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">
                        បង្ហាញចំណងជើងក្បាលទំព័រ និងលេខទំព័រលើគ្រប់សន្លឹក A4
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        ឈ្មោះសាលា លេខកូដ ឆ្នាំសិក្សា ចំណងជើងផ្នែក និងលេខទំព័រ (១/៩ – ៩/៩)
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoFitA4}
                      onChange={(e) => setAutoFitA4(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-blue-700 rounded"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">
                        ការពារកុំឱ្យតារាងដាច់នៅចន្លោះក្រដាស (Auto-Fit ១ សន្លឹក A4 គត់)
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        ធានាថារាល់ទំព័រចេញមកពេញ ១ សន្លឹក A4 ដោយមិនហៀរ ឬដាច់តារាងពាក់កណ្ដាល
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeGuideOnPrint}
                      onChange={(e) => setIncludeGuideOnPrint(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-blue-700 rounded"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-slate-800">
                        ភ្ជាប់ទំព័រសេចក្ដីណែនាំបំពេញតារាង (+១ សន្លឹក A4)
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-600">
                សរុបក្រដាសត្រូវបោះពុម្ព៖{' '}
                <span className="font-bold text-blue-700">{toKhmerNum(totalPrintSheets)} សន្លឹក A4</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintModal(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition"
                >
                  បោះបង់
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPrint}
                  disabled={totalPrintSheets === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs disabled:opacity-50 transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>បោះពុម្ពឥឡូវនេះ (A4)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


