import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Package,
  Trash2,
  Send,
  FileText,
  ImagePlus,
  X,
  MessageSquare,
  Eye,
  Reply,
  Image as ImageIcon,
  Plus,
  Share2,
  Clock,
  Users,
  TrendingUp,
  Download,
  HandCoins,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type {
  Employee,
  FinanceMaterialRequest,
  FinanceSchoolConfig,
  FinanceTeacherRequest,
  OrgInfo,
  SchoolFinanceData,
  StaffReport,
  StaffReportSolutionItem,
  SuggestionRecord,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import {
  exportElementAsJpg,
  exportElementToPdf,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { canRequestOnBehalfOfStaff, canUserManageFinance } from '../utils/workspaceNavigation';
import { ExportActionBar, ShareModal } from './ExportActionBar';
import { AttendanceTrendsView } from './AttendanceTrendsView';
import { useUi } from './UiFeedback';
import { usePersistedDraft } from '../utils/persistentDraftStore';
import { confirmReplaceOnImport } from '../utils/exportClear';
import {
  createDefaultCashScheduleRows,
  createDefaultSchoolFinanceData,
  exportFinanceHtmlToPdf,
  type FinancePreviewDoc,
  getFinancePreviewScopedCss,
  printFinanceBuiltHtml,
} from './financeDefaults';
import { MaterialRequestPanel, TeacherBudgetRequestPanel } from './FinanceRequestPanels';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

/* ===================== 7. RESOURCE REQUESTS (Official Finance A4 Forms) ===================== */
type ResourceRequestSubTab = 'material' | 'budget';

export function ResourceRequestView({
  user,
  orgInfo,
  staffList,
  onChanged,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  onChanged: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}) {
  const { notify } = useUi();
  const canManageFinance = useMemo(() => canUserManageFinance(user), [user]);
  const canProxyStaff = useMemo(() => canRequestOnBehalfOfStaff(user), [user]);

  const [subTab, setSubTab] = useState<ResourceRequestSubTab>(() =>
    externalSubTab === 'budget' ? 'budget' : 'material'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (externalSubTab === 'material' || externalSubTab === 'budget') {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);

  const principalDefaultName = useMemo(() => {
    const p = staffList.find((s) => (s.duty || '').includes('នាយក') && !(s.duty || '').includes('រង'));
    return p?.nameKh || 'នាយកសាលា';
  }, [staffList]);

  const [data, setData] = useState<SchoolFinanceData>(() =>
    createDefaultSchoolFinanceData(orgInfo, principalDefaultName)
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<FinancePreviewDoc | null>(null);
  const [exportingPreviewPdf, setExportingPreviewPdf] = useState(false);

  const orgInfoRef = useRef(orgInfo);
  orgInfoRef.current = orgInfo;
  const principalDefaultNameRef = useRef(principalDefaultName);
  principalDefaultNameRef.current = principalDefaultName;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const loadFinanceData = useCallback(async () => {
    setLoading(true);
    try {
      const curOrg = orgInfoRef.current;
      const curPrincipal = principalDefaultNameRef.current;
      const res = await apiGet<{
        success: boolean;
        data: SchoolFinanceData | null;
        studentCounts?: { highSchool: number; lowerSecondary: number; total: number };
      }>('/api/finance');
      if (res.success && res.data && res.data.config) {
        const defaults = createDefaultSchoolFinanceData(curOrg, curPrincipal, res.studentCounts);
        const normalizedConfig: FinanceSchoolConfig = {
          ...defaults.config,
          ...res.data.config,
        };
        setData({
          ...defaults,
          ...res.data,
          config: normalizedConfig,
          cashScheduleRows: Array.isArray(res.data.cashScheduleRows)
            ? res.data.cashScheduleRows
            : createDefaultCashScheduleRows(normalizedConfig.cashierName),
          budgetLines: Array.isArray(res.data.budgetLines) ? res.data.budgetLines : [],
          budgetNotices: Array.isArray(res.data.budgetNotices) ? res.data.budgetNotices : [],
          bankWithdrawals: Array.isArray(res.data.bankWithdrawals) ? res.data.bankWithdrawals : [],
          teacherRequests: Array.isArray(res.data.teacherRequests) ? res.data.teacherRequests : [],
          cashCounts: Array.isArray(res.data.cashCounts) ? res.data.cashCounts : [],
          procurementItems: Array.isArray(res.data.procurementItems) ? res.data.procurementItems : [],
          materialRequests: Array.isArray(res.data.materialRequests) ? res.data.materialRequests : [],
          materialDistributions: Array.isArray(res.data.materialDistributions)
            ? res.data.materialDistributions
            : [],
          ledgerEntries: Array.isArray(res.data.ledgerEntries) ? res.data.ledgerEntries : [],
          quotations: Array.isArray(res.data.quotations) ? res.data.quotations : [],
          committeeMinutes: Array.isArray(res.data.committeeMinutes) ? res.data.committeeMinutes : [],
        });
      } else {
        setData(createDefaultSchoolFinanceData(curOrg, curPrincipal, res.studentCounts));
      }
    } catch {
      notifyRef.current('មិនអាចទាញទម្រង់ស្នើសុំពីម៉ាស៊ីនមេបានទេ!', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData]);

  const saveFinanceData = useCallback(
    async (next: SchoolFinanceData, toastMsg?: string) => {
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; data?: SchoolFinanceData; message?: string }>(
          '/api/finance/save',
          { data: next, updatedBy: user.nameKh }
        );
        if (res.success && res.data) {
          setData(res.data);
          if (toastMsg) notify(toastMsg, 'success');
          onChanged();
        } else {
          notify(res.message || 'រក្សាទុកមិនបានសម្រេច!', 'error');
        }
      } catch {
        notify('មានបញ្ហាក្នុងការរក្សាទុកសំណើ!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [user.nameKh, notify, onChanged]
  );

  const submitMaterialRequestApi = useCallback(
    async (req: FinanceMaterialRequest, isEdit = false) => {
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; data?: SchoolFinanceData; message?: string }>(
          '/api/finance/material-request',
          { request: req, seedData: data, isEdit }
        );
        if (res.success && res.data) {
          setData(res.data);
          notify(
            isEdit ? 'បានកែប្រែពាក្យស្នើសុំសម្ភារៈជោគជ័យ!' : 'បានដាក់ពាក្យស្នើសុំសម្ភារៈជោគជ័យ!',
            'success'
          );
          onChanged();
        } else {
          notify(res.message || 'មិនអាចដាក់សំណើបានទេ!', 'error');
        }
      } catch {
        notify('មានបញ្ហាក្នុងការផ្ញើពាក្យស្នើសុំសម្ភារៈ!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [data, notify, onChanged]
  );

  const submitTeacherBudgetRequestApi = useCallback(
    async (req: FinanceTeacherRequest, isEdit = false) => {
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; data?: SchoolFinanceData; message?: string }>(
          '/api/finance/teacher-request',
          { request: req, seedData: data, isEdit }
        );
        if (res.success && res.data) {
          setData(res.data);
          notify(
            isEdit ? 'បានកែប្រែពាក្យស្នើសុំថវិកាជោគជ័យ!' : 'បានដាក់ពាក្យស្នើសុំថវិកាជោគជ័យ!',
            'success'
          );
          onChanged();
        } else {
          notify(res.message || 'មិនអាចដាក់សំណើបានទេ!', 'error');
        }
      } catch {
        notify('មានបញ្ហាក្នុងការផ្ញើពាក្យស្នើសុំថវិកា!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [data, notify, onChanged]
  );

  const launcherItems: LauncherItem[] = [
    {
      id: 'material',
      label: '១. ពាក្យស្នើសុំសម្ភារៈ (A4)',
      desc: 'បង្កើត និងគ្រប់គ្រងពាក្យស្នើសុំសម្ភារៈផ្លូវការ A4 ភ្ជាប់ផ្ទាល់ជាមួយផ្នែកគណនេយ្យ',
      icon: Package,
      colorKey: 'blue',
      badge: toKhmerNum(data.materialRequests?.length || 0),
    },
    {
      id: 'budget',
      label: '២. ពាក្យស្នើសុំថវិកា (A4)',
      desc: 'បង្កើត និងតាមដានពាក្យស្នើសុំថវិកាផ្លូវការ A4 តាមគណនេយ្យសាលា',
      icon: HandCoins,
      colorKey: 'amber',
      badge: toKhmerNum(data.teacherRequests?.length || 0),
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === subTab)?.label || launcherItems[0].label;

  const refreshBtn = (
    <button
      type="button"
      onClick={() => void loadFinanceData()}
      disabled={loading}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
    >
      <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
      ធ្វើថ្មី
    </button>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ស្នើសុំថវិកា / សម្ភារៈ (ទម្រង់រដ្ឋបាល A4 ផ្លូវការ)"
          subtitle={
            canProxyStaff
              ? 'ភ្ជាប់ផ្ទាល់ជាមួយផ្នែកគណនេយ្យ និងហិរញ្ញវត្ថុសាលា · អាចជ្រើសឈ្មោះបុគ្គលិកស្នើសុំជំនួសបាន'
              : 'ប្រើប្រាស់ទម្រង់ពាក្យស្នើសុំផ្លូវការ A4 ដែលភ្ជាប់ផ្ទាល់ជាមួយផ្នែកគណនេយ្យ និងហិរញ្ញវត្ថុសាលា'
          }
          headerIcon={<Package className="w-6 h-6" />}
          headerColorKey="amber"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setSubTab(id === 'budget' ? 'budget' : 'material');
            setShowLauncher(false);
          }}
          topRightExtra={refreshBtn}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="ស្នើសុំថវិកា / សម្ភារៈ"
            rightExtra={refreshBtn}
          />

          {subTab === 'material' ? (
            <MaterialRequestPanel
              data={data}
              orgInfo={orgInfo}
              user={user}
              staffList={staffList}
              canManageFinance={canManageFinance}
              saving={saving}
              onSaveData={saveFinanceData}
              onSubmitMaterialRequest={submitMaterialRequestApi}
              onPreviewDocument={setPreviewDoc}
              onNotify={notify}
            />
          ) : (
            <TeacherBudgetRequestPanel
              data={data}
              orgInfo={orgInfo}
              user={user}
              staffList={staffList}
              canManageFinance={canManageFinance}
              saving={saving}
              onSaveData={saveFinanceData}
              onSubmitTeacherRequest={submitTeacherBudgetRequestApi}
              onPreviewDocument={setPreviewDoc}
              onNotify={notify}
            />
          )}
        </>
      )}

      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="w-full max-w-6xl max-h-[92vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  មើលទម្រង់រដ្ឋបាលផ្លូវការ — {previewDoc.title}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    printFinanceBuiltHtml(previewDoc.title, previewDoc.bodyHtml, previewDoc.landscape)
                  }
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  បោះពុម្ព A4
                </button>
                <button
                  type="button"
                  disabled={exportingPreviewPdf}
                  onClick={async () => {
                    setExportingPreviewPdf(true);
                    try {
                      await exportFinanceHtmlToPdf(
                        previewDoc.bodyHtml,
                        previewDoc.pdfFilename,
                        previewDoc.landscape
                      );
                      notify('បានទាញយកឯកសារ PDF ផ្លូវការជោគជ័យ!', 'success');
                    } finally {
                      setExportingPreviewPdf(false);
                    }
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingPreviewPdf ? 'កំពុងបង្កើត PDF...' : 'ទាញយក PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  title="បិទ"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 dark:bg-slate-950 p-4 sm:p-6">
              <style>{getFinancePreviewScopedCss(previewDoc.landscape)}</style>
              <div
                className={`fin-doc-sheet mx-auto bg-white text-slate-900 border border-slate-200 shadow-md rounded-sm ${
                  previewDoc.landscape ? 'max-w-[1080px] p-6 sm:p-8' : 'max-w-[794px] p-7 sm:p-10'
                }`}
                dangerouslySetInnerHTML={{ __html: previewDoc.bodyHtml }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ===================== 8. STAFF REPORTS (v6 Max 3 Images + Dynamic Challenges/Solutions + Targeting + PDF Export) ===================== */
export function StaffReportView({
  user,
  orgInfo,
  staffList,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}) {
  const { notify, confirmAction } = useUi();
  const [reportSection, setReportSection] = useState<'work' | 'trends'>(() =>
    externalSubTab === 'trends' ? 'trends' : 'work'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (externalSubTab === 'work' || externalSubTab === 'trends') {
      setReportSection(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(reportSection);
  }, [reportSection, onSubTabChange]);
  const [reports, setReports] = useState<StaffReport[]>([]);
  const {
    draft: repDraft,
    setDraft: setRepDraft,
    updateField: updateRepField,
    clearDraft: clearRepDraft,
  } = usePersistedDraft<{
    mode: 'MONTHLY' | 'REALTIME';
    monthYear: string;
    dateMode: 'today' | 'custom';
    customDate: string;
    timeMode: 'live' | 'custom';
    customTime: string;
    completedWork: string;
    challengeRows: string[];
    solutionRows: StaffReportSolutionItem[];
    nextPlan: string;
    targetMode: 'ALL' | 'CUSTOM';
    selectedTargets: string[];
  }>(`staff_report:${user.nameKh}`, () => {
    const d = new Date();
    return {
      mode: 'MONTHLY',
      monthYear: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      dateMode: 'today',
      customDate: getTodayYMDLocal(),
      timeMode: 'live',
      customTime: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
      completedWork: '',
      challengeRows: [''],
      solutionRows: [{ challengeIndex: 1, status: 'បានដោះស្រាយ', solution: '', solver: user.nameKh }],
      nextPlan: '',
      targetMode: 'ALL',
      selectedTargets: [],
    };
  });

  const mode = repDraft.mode;
  const monthYear = repDraft.monthYear;
  const dateMode = repDraft.dateMode;
  const customDate = repDraft.customDate;
  const timeMode = repDraft.timeMode;
  const customTime = repDraft.customTime;
  const completedWork = repDraft.completedWork;
  const challengeRows = Array.isArray(repDraft.challengeRows) && repDraft.challengeRows.length > 0
    ? repDraft.challengeRows
    : [''];
  const solutionRows: StaffReportSolutionItem[] =
    Array.isArray(repDraft.solutionRows) && repDraft.solutionRows.length > 0
      ? repDraft.solutionRows
      : [{ challengeIndex: 1, status: 'បានដោះស្រាយ', solution: '', solver: user.nameKh }];
  const nextPlan = repDraft.nextPlan;
  const targetMode = repDraft.targetMode;
  const selectedTargets = Array.isArray(repDraft.selectedTargets) ? repDraft.selectedTargets : [];

  const setMode = (val: 'MONTHLY' | 'REALTIME') => updateRepField('mode', val);
  const setMonthYear = (val: string) => updateRepField('monthYear', val);
  const setDateMode = (val: 'today' | 'custom') => updateRepField('dateMode', val);
  const setCustomDate = (val: string) => updateRepField('customDate', val);
  const setTimeMode = (val: 'live' | 'custom') => updateRepField('timeMode', val);
  const setCustomTime = (val: string) => updateRepField('customTime', val);
  const setCompletedWork = (val: string) => updateRepField('completedWork', val);
  const setChallengeRows = (val: string[] | ((prev: string[]) => string[])) =>
    setRepDraft((prev) => ({
      ...prev,
      challengeRows: typeof val === 'function' ? val(prev.challengeRows) : val,
    }));
  const setSolutionRows = (
    val:
      | StaffReportSolutionItem[]
      | ((prev: StaffReportSolutionItem[]) => StaffReportSolutionItem[])
  ) =>
    setRepDraft((prev) => ({
      ...prev,
      solutionRows: typeof val === 'function' ? val(prev.solutionRows) : val,
    }));
  const setNextPlan = (val: string) => updateRepField('nextPlan', val);
  const setTargetMode = (val: 'ALL' | 'CUSTOM') => updateRepField('targetMode', val);
  const setSelectedTargets = (val: string[] | ((prev: string[]) => string[])) =>
    setRepDraft((prev) => ({
      ...prev,
      selectedTargets: typeof val === 'function' ? val(prev.selectedTargets) : val,
    }));

  const [liveTimeLabel, setLiveTimeLabel] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [images, setImages] = useState<string[]>([]); // v6: up to 3 images (kept out of LocalStorage)
  const [targetSearch, setTargetSearch] = useState('');

  const [pdfReport, setPdfReport] = useState<StaffReport | null>(null);
  const [shareReport, setShareReport] = useState<StaffReport | null>(null);
  const reportPdfRef = useRef<HTMLDivElement>(null);
  const reportListRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      setLiveTimeLabel(
        `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
      );
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    const res = await apiGet<{ success: boolean; reports: StaffReport[] }>('/api/reports');
    if (res.success) setReports(res.reports || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remaining = 3 - images.length;
    if (remaining <= 0) {
      notify('អាចបញ្ចូលរូបភាពបានយ៉ាងច្រើន ៣ សន្លឹកប៉ុណ្ណោះ!', 'warning');
      return;
    }
    const picked = files.slice(0, remaining);
    if (files.length > remaining) {
      notify('បានជ្រើសរើសយករូបភាពគ្រប់ ៣ សន្លឹកអតិបរមា!', 'info');
    }
    picked.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setImages((prev) => (prev.length < 3 ? [...prev, reader.result as string] : prev));
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const filteredStaffForTarget = staffList.filter(
    (s) =>
      !targetSearch.trim() ||
      s.nameKh.toLowerCase().includes(targetSearch.toLowerCase()) ||
      (s.duty || '').toLowerCase().includes(targetSearch.toLowerCase())
  );

  const toggleTarget = (name: string) => {
    setSelectedTargets((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completedWork.trim()) {
      notify('សូមបំពេញលទ្ធផលការងារដែលបានអនុវត្ត!', 'warning');
      return;
    }
    if (targetMode === 'CUSTOM' && selectedTargets.length === 0) {
      notify('សូមជ្រើសរើសអ្នកទទួលរបាយការណ៍យ៉ាងតិច ១ នាក់!', 'warning');
      return;
    }

    const cleanedChallenges = challengeRows.map((c) => c.trim()).filter(Boolean);
    const cleanedSolutions: StaffReportSolutionItem[] = solutionRows
      .filter((s) => s.solution.trim() || s.status === 'គ្មានដំណោះស្រាយ')
      .map((s) => ({
        challengeIndex: Math.min(Math.max(1, s.challengeIndex ?? 1), Math.max(1, challengeRows.length)),
        status: s.status,
        solution: s.solution.trim(),
        solver: (s.solver || '').trim() || user.nameKh,
      }));

    const serializedChallenges = cleanedChallenges
      .map((c, idx) => `${toKhmerNum(idx + 1)}. ${c}`)
      .join('\n');

    const serializedSolutions = cleanedSolutions
      .map(
        (s, idx) =>
          `${toKhmerNum(idx + 1)}. [បញ្ហាទី ${toKhmerNum(s.challengeIndex ?? 1)} - ${s.status}] ${
            s.solution || 'មិនទាន់មានដំណោះស្រាយ'
          } (អ្នកដោះស្រាយ៖ ${s.solver || user.nameKh})`
      )
      .join('\n');

    const now = new Date();
    const effectiveDate = dateMode === 'today' ? getTodayYMDLocal() : customDate || getTodayYMDLocal();
    const effectiveTime =
      timeMode === 'live'
        ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
        : customTime || liveTimeLabel;

    const res = await apiPost<{ success: boolean; message: string }>('/api/reports', {
      mode,
      reporterName: user.nameKh,
      monthYear: mode === 'REALTIME' ? effectiveDate.slice(0, 7) : monthYear,
      reportDate: mode === 'REALTIME' ? effectiveDate : undefined,
      reportTime: mode === 'REALTIME' ? effectiveTime : undefined,
      duty: user.duty || 'បុគ្គលិក',
      completedWork: completedWork.trim(),
      challenges: serializedChallenges,
      solutions: serializedSolutions,
      challengeItems: cleanedChallenges,
      solutionItems: cleanedSolutions,
      nextPlan: nextPlan.trim(),
      images,
      targetMode,
      targets: targetMode === 'CUSTOM' ? selectedTargets : [],
    });
    if (res.success) {
      clearRepDraft({ mode });
      setImages([]);
      notify(res.message, 'success');
      load();
    }
  };

  const handleDownloadPdf = async (rep: StaffReport) => {
    setPdfReport(rep);
    setTimeout(async () => {
      await exportElementToPdf(reportPdfRef.current, `របាយការណ៍_${rep.reporterName}_${rep.monthYear}.pdf`);
      notify('បានទាញយករបាយការណ៍ជា PDF រួចរាល់!', 'success');
    }, 150);
  };

  const handleDownloadJpg = async (rep: StaffReport) => {
    setPdfReport(rep);
    setTimeout(async () => {
      await exportElementAsJpg(reportPdfRef.current, `របាយការណ៍_${rep.reporterName}_${rep.monthYear}`);
      notify('បានទាញយករបាយការណ៍ជា JPG រួចរាល់!', 'success');
    }, 150);
  };

  const visibleReports = user.isAdmin
    ? reports
    : reports.filter(
        (r) =>
          r.reporterName === user.nameKh ||
          r.targetMode === 'ALL' ||
          (Array.isArray(r.targets) && r.targets.includes(user.nameKh))
      );

  const handleExportAllReportsExcel = () => {
    if (!visibleReports.length) {
      notify('គ្មានទិន្នន័យរបាយការណ៍សម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    exportObjectsToExcel(
      visibleReports.map((r, i) => ({
        'ល.រ': i + 1,
        អ្នករាយការណ៍: r.reporterName,
        តួនាទី: r.duty,
        ប្រភេទ: r.mode === 'MONTHLY' ? 'ប្រចាំខែ' : 'ភ្លាមៗ',
        ខែឆ្នាំ: r.monthYear,
        កាលបរិច្ឆេទរាយការណ៍: r.reportDate
          ? `${r.reportDate}${r.reportTime ? ` ${r.reportTime}` : ''}`
          : r.createdAt,
        គោលដៅផ្ញើ:
          r.targetMode === 'CUSTOM' && r.targets?.length
            ? r.targets.join(', ')
            : 'សាធារណៈ (ALL)',
        លទ្ធផលការងារ: r.completedWork,
        បញ្ហាប្រឈម: r.challenges || '',
        ដំណោះស្រាយ: r.solutions || '',
        ទិសដៅបន្ត: r.nextPlan || '',
      })),
      'StaffReports',
      `របាយការណ៍ការងារបុគ្គលិក_${getTodayYMDLocal()}.xlsx`
    );
  };

  const launcherItems: LauncherItem[] = [
    {
      id: 'work',
      label: 'របាយការណ៍ការងារ',
      desc: 'បំពេញរបាយការណ៍ការងារប្រចាំខែ ឬភ្លាមៗ បញ្ហាប្រឈម ដំណោះស្រាយ រូបភាព និង PDF',
      icon: FileText,
      colorKey: 'rose',
      badge: toKhmerNum(visibleReports.length),
    },
    {
      id: 'trends',
      label: 'និន្នាការអត្រាវត្តមានប្រចាំខែ',
      desc: 'ក្រាហ្វវិភាគនិន្នាការ និងអត្រាវត្តមានបុគ្គលិកប្រចាំខែ',
      icon: TrendingUp,
      colorKey: 'emerald',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === reportSection)?.label || launcherItems[0].label;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="របាយការណ៍ការងារ និងនិន្នាការវត្តមាន"
          subtitle="ជ្រើសរើសមុខងាររបាយការណ៍លទ្ធផលការងារបុគ្គលិក ឬនិន្នាការអត្រាវត្តមានប្រចាំខែ"
          headerIcon={<FileText className="w-6 h-6" />}
          headerColorKey="rose"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setReportSection(id === 'trends' ? 'trends' : 'work');
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="របាយការណ៍"
          />

      {reportSection === 'trends' ? (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5">
          <AttendanceTrendsView
            orgInfo={orgInfo}
            isAdmin={user.isAdmin}
            defaultEmployee={user.isAdmin ? 'ALL' : user.nameKh}
          />
        </section>
      ) : (
        <>
      <datalist id="staff-report-solver-list">
        {staffList.map((s) => (
          <option key={s.id || s.nameKh} value={s.nameKh} />
        ))}
      </datalist>

      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-muol text-sm md:text-base text-slate-900">📑 មុខងាររាយការណ៍ការងារ</h2>
            <p className="text-xs text-slate-500">
              រាយការណ៍ប្រចាំខែ ឬភ្លាមៗ • បន្ថែមបញ្ហាប្រឈម & ដំណោះស្រាយជាជួរ • ជ្រើសរើសអ្នកទទួល • រូបភាព ៣ សន្លឹក • PDF
            </p>
          </div>
          <div className="flex gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('MONTHLY')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                mode === 'MONTHLY' ? 'bg-sky-700 text-white' : 'text-slate-700'
              }`}
            >
              របាយការណ៍ប្រចាំខែ
            </button>
            <button
              type="button"
              onClick={() => setMode('REALTIME')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                mode === 'REALTIME' ? 'bg-sky-700 text-white' : 'text-slate-700'
              }`}
            >
              របាយការណ៍ភ្លាមៗ
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} data-persisted-form="manual" className="space-y-3 text-xs">
          {mode === 'MONTHLY' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ខែ / ឆ្នាំ</label>
                <input
                  type="month"
                  value={monthYear}
                  onChange={(e) => setMonthYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  រូបភាពភ្ជាប់ ({toKhmerNum(images.length)} / ៣ សន្លឹក)
                </label>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-sky-400 bg-sky-50 hover:bg-sky-100 text-sky-900 font-bold cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  <span>បញ្ចូលរូបភាព (បានច្រើនបំផុត ៣ សន្លឹក)</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={images.length >= 3}
                    onChange={handleImagePick}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-3 space-y-3">
              <div className="flex items-center gap-1.5 font-bold text-sky-900">
                <Clock className="w-4 h-4" />
                <span>កំណត់កាលបរិច្ឆេទ និងម៉ោងរាយការណ៍ភ្លាមៗ</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-slate-700">
                    <span>កាលបរិច្ឆេទ៖</span>
                    <button
                      type="button"
                      onClick={() => setDateMode('today')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        dateMode === 'today' ? 'bg-sky-700 text-white' : 'bg-white border border-slate-300'
                      }`}
                    >
                      ថ្ងៃនេះ
                    </button>
                    <button
                      type="button"
                      onClick={() => setDateMode('custom')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        dateMode === 'custom' ? 'bg-sky-700 text-white' : 'bg-white border border-slate-300'
                      }`}
                    >
                      កំណត់ផ្ទាល់
                    </button>
                  </div>
                  {dateMode === 'today' ? (
                    <div className="px-3 py-2 rounded-xl border border-sky-200 bg-white font-mono-num font-bold text-sky-900">
                      {getTodayYMDLocal()} (ស្វ័យប្រវត្តិ)
                    </div>
                  ) : (
                    <input
                      type="date"
                      value={customDate}
                      onChange={(e) => setCustomDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-slate-700">
                    <span>ម៉ោង៖</span>
                    <button
                      type="button"
                      onClick={() => setTimeMode('live')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        timeMode === 'live' ? 'bg-sky-700 text-white' : 'bg-white border border-slate-300'
                      }`}
                    >
                      ម៉ោងផ្ទាល់
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeMode('custom')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                        timeMode === 'custom' ? 'bg-sky-700 text-white' : 'bg-white border border-slate-300'
                      }`}
                    >
                      កំណត់ផ្ទាល់
                    </button>
                  </div>
                  {timeMode === 'live' ? (
                    <div className="px-3 py-2 rounded-xl border border-sky-200 bg-white font-mono-num font-bold text-emerald-700">
                      {liveTimeLabel} (ម៉ោងជាក់ស្ដែង)
                    </div>
                  ) : (
                    <input
                      type="time"
                      value={customTime}
                      onChange={(e) => setCustomTime(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">
                    រូបភាពភ្ជាប់ ({toKhmerNum(images.length)} / ៣ សន្លឹក)
                  </label>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-sky-400 bg-white hover:bg-sky-50 text-sky-900 font-bold cursor-pointer">
                    <ImagePlus className="w-4 h-4" />
                    <span>បញ្ចូលរូបភាព (max ៣)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={images.length >= 3}
                      onChange={handleImagePick}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {images.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              {images.map((src, idx) => (
                <div key={idx} className="relative border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                  <img src={src} alt={`Attachment ${idx + 1}`} className="w-full h-28 object-cover" />
                  <button
                    type="button"
                    onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-red-600 text-white shadow"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">១. លទ្ធផលការងារដែលបានអនុវត្ត *</label>
            <textarea
              rows={2}
              value={completedWork}
              onChange={(e) => setCompletedWork(e.target.value)}
              placeholder="សរសេរលទ្ធផលការងារដែលបានអនុវត្ត..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              required
            />
          </div>

          {/* Dynamic Challenges */}
          <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-950">២. បញ្ហាប្រឈម ({toKhmerNum(challengeRows.length)} ចំណុច)</span>
              <button
                type="button"
                onClick={() => setChallengeRows((prev) => [...prev, ''])}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>បន្ថែមបញ្ហាប្រឈម</span>
              </button>
            </div>
            <div className="space-y-1.5">
              {challengeRows.map((ch, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="px-2 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-bold shrink-0">
                    បញ្ហាទី {toKhmerNum(idx + 1)}
                  </span>
                  <input
                    type="text"
                    value={ch}
                    onChange={(e) =>
                      setChallengeRows((prev) => prev.map((item, i) => (i === idx ? e.target.value : item)))
                    }
                    placeholder="ពិពណ៌នាបញ្ហាប្រឈម..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-white"
                  />
                  {challengeRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setChallengeRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100"
                      title="ដកបញ្ហានេះចេញ"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Dynamic Solutions linked to Challenges */}
          <div className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-emerald-950">
                ៣. ដំណោះស្រាយ ({toKhmerNum(solutionRows.length)} ជួរ)
              </span>
              <button
                type="button"
                onClick={() =>
                  setSolutionRows((prev) => [
                    ...prev,
                    {
                      challengeIndex: Math.min(prev.length + 1, Math.max(1, challengeRows.length)),
                      status: 'បានដោះស្រាយ',
                      solution: '',
                      solver: user.nameKh,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>បន្ថែមដំណោះស្រាយ</span>
              </button>
            </div>
            <div className="space-y-2">
              {solutionRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-white border border-emerald-200 rounded-lg p-2"
                >
                  <select
                    value={row.challengeIndex}
                    onChange={(e) =>
                      setSolutionRows((prev) =>
                        prev.map((it, i) =>
                          i === idx ? { ...it, challengeIndex: Number(e.target.value) || 1 } : it
                        )
                      )
                    }
                    className="md:col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
                  >
                    {challengeRows.map((_, cIdx) => (
                      <option key={cIdx} value={cIdx + 1}>
                        បញ្ហាទី {toKhmerNum(cIdx + 1)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={row.status}
                    onChange={(e) =>
                      setSolutionRows((prev) =>
                        prev.map((it, i) =>
                          i === idx
                            ? { ...it, status: e.target.value as StaffReportSolutionItem['status'] }
                            : it
                        )
                      )
                    }
                    className="md:col-span-2 px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    <option value="បានដោះស្រាយ">បានដោះស្រាយ</option>
                    <option value="គ្មានដំណោះស្រាយ">គ្មានដំណោះស្រាយ</option>
                  </select>
                  <input
                    type="text"
                    value={row.solution}
                    onChange={(e) =>
                      setSolutionRows((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, solution: e.target.value } : it))
                      )
                    }
                    placeholder="ខ្លឹមសារដំណោះស្រាយ ឬវិធានការ..."
                    className="md:col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <div className="md:col-span-3 flex items-center gap-1">
                    <input
                      type="text"
                      list="staff-report-solver-list"
                      value={row.solver || ''}
                      onChange={(e) =>
                        setSolutionRows((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, solver: e.target.value } : it))
                        )
                      }
                      placeholder="អ្នកដោះស្រាយ..."
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    {solutionRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSolutionRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 shrink-0"
                        title="ដកជួរនេះចេញ"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">៤. ទិសដៅអនុវត្តបន្ត</label>
            <textarea
              rows={2}
              value={nextPlan}
              onChange={(e) => setNextPlan(e.target.value)}
              placeholder="ទិសដៅ និងផែនការការងារបន្ទាប់..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            />
          </div>

          {/* Target Recipients Selector */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <Users className="w-4 h-4 text-sky-700" />
                <span>គោលដៅផ្ញើរបាយការណ៍ & ជូនដំណឹង</span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetMode('ALL')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    targetMode === 'ALL'
                      ? 'bg-red-600 text-white'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  📢 សាធារណៈ (ALL — Login & កណ្ដឹង)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('CUSTOM')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    targetMode === 'CUSTOM'
                      ? 'bg-sky-700 text-white'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  👤 ជ្រើសអ្នកទទួលផ្ទាល់ ({toKhmerNum(selectedTargets.length)})
                </button>
              </div>
            </div>

            {targetMode === 'CUSTOM' && (
              <div className="space-y-2 pt-1 border-t border-slate-200">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះបុគ្គលិក ឬតួនាទី..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedTargets(filteredStaffForTarget.map((s) => s.nameKh))}
                    className="px-2.5 py-1.5 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-bold text-[11px]"
                  >
                    ជ្រើសទាំងអស់
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTargets([])}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-[11px]"
                  >
                    សម្អាត
                  </button>
                </div>
                <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                  {filteredStaffForTarget.map((s) => {
                    const checked = selectedTargets.includes(s.nameKh);
                    return (
                      <label
                        key={s.id || s.nameKh}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                          checked
                            ? 'bg-sky-50 border-sky-300 text-sky-950 font-bold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTarget(s.nameKh)}
                          className="w-3.5 h-3.5 rounded text-sky-700"
                        />
                        <span className="truncate">{s.nameKh}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold"
          >
            <Send className="w-4 h-4" />
            <span>ផ្ញើរបាយការណ៍</span>
          </button>
        </form>
      </section>

      {/* Report List */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-900">📋 ប្រវត្តិរបាយការណ៍ដែលបានផ្ញើ</h3>
          <ExportActionBar
            compact
            onExportExcel={handleExportAllReportsExcel}
            printRef={reportListRef}
            fileName={`របាយការណ៍ការងារ_${getTodayYMDLocal()}`}
            orientation="portrait"
            shareTitle="ប្រវត្តិរបាយការណ៍ការងារបុគ្គលិក"
            shareText={`របាយការណ៍សរុប ${toKhmerNum(visibleReports.length)} ច្បាប់`}
            clearModuleKey="reports"
            clearModuleLabel="ប្រវត្តិរបាយការណ៍ការងារបុគ្គលិក"
            userForClear={user}
            canClearOnExport={user.isAdmin}
            onAfterClear={load}
          />
        </div>
        <div ref={reportListRef} className="space-y-3 bg-white">
          {visibleReports.map((r) => (
            <div key={r.id} className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-slate-900 text-sm">{r.reporterName}</span>
                  <span className="text-slate-500">
                    ({r.duty}) •{' '}
                    {r.mode === 'MONTHLY'
                      ? `ប្រចាំខែ ${r.monthYear}`
                      : `ភ្លាមៗ ${r.reportDate || ''}${r.reportTime ? ` (${r.reportTime})` : ''}`}{' '}
                    • <span className="font-mono-num">{r.createdAt}</span>
                  </span>
                  {r.targetMode === 'CUSTOM' && r.targets?.length ? (
                    <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 font-bold text-[10px]">
                      ជូនចំពោះ {toKhmerNum(r.targets.length)} នាក់
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 font-bold text-[10px]">
                      សាធារណៈ ALL
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 print:hidden">
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadJpg(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>JPG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfReport(r);
                      setShareReport(r);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>ចែករំលែក</span>
                  </button>
                  {user.isAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (await confirmAction('លុបរបាយការណ៍នេះ?')) {
                          setReports((prev) => prev.filter((item) => item.id !== r.id));
                          try {
                            await apiDelete(`/api/reports/${r.id}`);
                            notify('បានលុបរបាយការណ៍!', 'success');
                            void load();
                          } catch {
                            void load();
                          }
                        }
                      }}
                      className="p-1.5 rounded-lg bg-red-50 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-slate-700">
                <div className="whitespace-pre-line">
                  <b>លទ្ធផល៖</b> {r.completedWork}
                </div>
                <div className="whitespace-pre-line">
                  <b>ទិសដៅបន្ត៖</b> {r.nextPlan || '-'}
                </div>
                <div className="whitespace-pre-line">
                  <b>បញ្ហាប្រឈម៖</b> {r.challenges || '-'}
                </div>
                <div className="whitespace-pre-line">
                  <b>ដំណោះស្រាយ៖</b> {r.solutions || '-'}
                </div>
              </div>
              {r.images && r.images.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {r.images.map((img, i) => (
                    <img
                      key={i}
                      src={img}
                      alt={`រូបភាព ${i + 1}`}
                      className="w-24 h-20 object-cover rounded-lg border border-slate-200"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Hidden/Offscreen Clean PDF Template for html2canvas */}
      {pdfReport && (
        <div className="fixed -left-[9999px] top-0 w-[780px] bg-white p-8" ref={reportPdfRef}>
          <div className="text-center font-muol text-sm space-y-1">
            <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
            <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          </div>
          <div className="mt-3 text-xs font-bold">
            <div>{orgInfo.parentOrg} {orgInfo.district}</div>
            <div>{orgInfo.orgName}</div>
          </div>
          <div className="text-center font-muol text-base my-4">
            របាយការណ៍លទ្ធផលការងារ (
            {pdfReport.mode === 'REALTIME' && pdfReport.reportDate
              ? `${pdfReport.reportDate}${pdfReport.reportTime ? ` ${pdfReport.reportTime}` : ''}`
              : pdfReport.monthYear}
            )
          </div>
          <div className="text-xs space-y-2 leading-relaxed">
            <div>
              អ្នករាយការណ៍៖ <b>{pdfReport.reporterName}</b> — តួនាទី៖ <b>{pdfReport.duty}</b> • កាលបរិច្ឆេទ៖{' '}
              {pdfReport.createdAt}
            </div>
            <div className="border border-slate-300 rounded p-2.5">
              <b>១. លទ្ធផលការងារដែលបានអនុវត្ត៖</b>
              <div className="whitespace-pre-line mt-1">{pdfReport.completedWork}</div>
            </div>
            <div className="border border-slate-300 rounded p-2.5">
              <b>២. បញ្ហាប្រឈម៖</b>
              <div className="whitespace-pre-line mt-1">{pdfReport.challenges || '-'}</div>
            </div>
            <div className="border border-slate-300 rounded p-2.5">
              <b>៣. ដំណោះស្រាយ៖</b>
              <div className="whitespace-pre-line mt-1">{pdfReport.solutions || '-'}</div>
            </div>
            <div className="border border-slate-300 rounded p-2.5">
              <b>៤. ទិសដៅអនុវត្តបន្ត៖</b>
              <div className="whitespace-pre-line mt-1">{pdfReport.nextPlan || '-'}</div>
            </div>
            {pdfReport.images?.length > 0 && (
              <div>
                <b>រូបភាពសកម្មភាព៖</b>
                <div className="grid grid-cols-3 gap-2 mt-2">
                  {pdfReport.images.map((src, i) => (
                    <img key={i} src={src} alt="Report" className="w-full h-36 object-cover border rounded" />
                  ))}
                </div>
              </div>
            )}
            {(() => {
              const repDates = getKhmerFormattedDates(
                pdfReport.reportDate || undefined,
                orgInfo.placeShort
              );
              return (
                <div className="grid grid-cols-2 gap-4 pt-6 text-center text-xs">
                  <div>
                    <div className="font-bold">បានឃើញ និងឯកភាព</div>
                    <div className="font-bold mt-1">នាយកសាលា</div>
                    <div className="h-14" />
                  </div>
                  <div>
                    <div>{repDates.lunarLine}</div>
                    <div>{repDates.solarLine}</div>
                    <div className="font-bold mt-1">ហត្ថលេខាអ្នករាយការណ៍</div>
                    <div className="h-10" />
                    <div className="font-bold">{pdfReport.reporterName}</div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {shareReport && (
        <ShareModal
          open={Boolean(shareReport)}
          onClose={() => setShareReport(null)}
          title={`របាយការណ៍លទ្ធផលការងារ — ${shareReport.reporterName}`}
          text={`${shareReport.duty} • ${shareReport.monthYear}\n${shareReport.completedWork}`}
          fileName={`របាយការណ៍_${shareReport.reporterName}_${shareReport.monthYear}`}
          printRef={reportPdfRef}
          orientation="portrait"
          onExportExcel={() =>
            exportObjectsToExcel(
              [
                {
                  អ្នករាយការណ៍: shareReport.reporterName,
                  តួនាទី: shareReport.duty,
                  ខែឆ្នាំ: shareReport.monthYear,
                  កាលបរិច្ឆេទ: shareReport.createdAt,
                  លទ្ធផលការងារ: shareReport.completedWork,
                  បញ្ហាប្រឈម: shareReport.challenges || '',
                  ដំណោះស្រាយ: shareReport.solutions || '',
                  ទិសដៅបន្ត: shareReport.nextPlan || '',
                },
              ],
              'Report',
              `របាយការណ៍_${shareReport.reporterName}_${shareReport.monthYear}.xlsx`
            )
          }
        />
      )}
        </>
      )}
        </>
      )}
    </div>
  );
}

/* ===================== 9. SUGGESTIONS (v6 Read, Reply, Targeting, Admin Delete Suggestion & Reply) ===================== */
export function SuggestionView({
  user,
  staffList,
}: {
  user: UserSession;
  staffList: Employee[];
}) {
  const { notify, confirmAction } = useUi();
  const [suggestions, setSuggestions] = useState<SuggestionRecord[]>([]);
  const {
    draft: sugDraft,
    setDraft: setSugDraft,
    updateField: updateSugField,
    clearDraft: clearSugDraft,
  } = usePersistedDraft<{
    category: string;
    title: string;
    content: string;
    isAnonymous: boolean;
    targetMode: 'ALL' | 'CUSTOM';
    selectedTargets: string[];
    replyDrafts: Record<string, string>;
  }>(`suggestion:${user.nameKh}`, () => ({
    category: 'បរិយាកាសសាលា',
    title: '',
    content: '',
    isAnonymous: false,
    targetMode: 'ALL',
    selectedTargets: [],
    replyDrafts: {},
  }));

  const category = sugDraft.category;
  const title = sugDraft.title;
  const content = sugDraft.content;
  const isAnonymous = sugDraft.isAnonymous;
  const targetMode = sugDraft.targetMode;
  const selectedTargets = Array.isArray(sugDraft.selectedTargets) ? sugDraft.selectedTargets : [];
  const replyDrafts = sugDraft.replyDrafts || {};

  const setCategory = (val: string) => updateSugField('category', val);
  const setTitle = (val: string) => updateSugField('title', val);
  const setContent = (val: string) => updateSugField('content', val);
  const setIsAnonymous = (val: boolean) => updateSugField('isAnonymous', val);
  const setTargetMode = (val: 'ALL' | 'CUSTOM') => updateSugField('targetMode', val);
  const setSelectedTargets = (val: string[] | ((prev: string[]) => string[])) =>
    setSugDraft((prev) => ({
      ...prev,
      selectedTargets: typeof val === 'function' ? val(prev.selectedTargets) : val,
    }));
  const setReplyDrafts = (
    val:
      | Record<string, string>
      | ((prev: Record<string, string>) => Record<string, string>)
  ) =>
    setSugDraft((prev) => ({
      ...prev,
      replyDrafts: typeof val === 'function' ? val(prev.replyDrafts || {}) : val,
    }));
  const [targetSearch, setTargetSearch] = useState('');
  const sugPrintRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await apiGet<{ success: boolean; suggestions: SuggestionRecord[] }>('/api/suggestions');
    if (res.success) setSuggestions(res.suggestions || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filteredStaffForTarget = staffList.filter(
    (s) =>
      !targetSearch.trim() ||
      s.nameKh.toLowerCase().includes(targetSearch.toLowerCase()) ||
      (s.duty || '').toLowerCase().includes(targetSearch.toLowerCase())
  );

  const toggleTarget = (name: string) => {
    setSelectedTargets((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      notify('សូមបំពេញចំណងជើង និងខ្លឹមសារសំណូមពរ!', 'warning');
      return;
    }
    if (targetMode === 'CUSTOM' && selectedTargets.length === 0) {
      notify('សូមជ្រើសរើសអ្នកទទួលសំណូមពរយ៉ាងតិច ១ នាក់!', 'warning');
      return;
    }
    const res = await apiPost<{ success: boolean; message: string }>('/api/suggestions', {
      senderName: user.nameKh,
      category,
      title: title.trim(),
      content: content.trim(),
      isAnonymous,
      targetMode,
      targets: targetMode === 'CUSTOM' ? selectedTargets : [],
    });
    if (res.success) {
      const hasPendingReplies = Object.values(replyDrafts).some((v) => v && v.trim().length > 0);
      if (hasPendingReplies) {
        setSugDraft((prev) => ({ ...prev, title: '', content: '', selectedTargets: [] }));
      } else {
        clearSugDraft({ category });
      }
      notify(res.message, 'success');
      load();
    }
  };

  const handleMarkRead = async (id: string) => {
    await apiPost(`/api/suggestions/${id}/read`, { userName: user.nameKh });
    notify('បានកត់ត្រាថាបានអានសំណូមពរ!', 'success');
    load();
  };

  const handleReply = async (id: string) => {
    const msg = (replyDrafts[id] || '').trim();
    if (!msg) return;
    const res = await apiPost<{ success: boolean; message: string }>(`/api/suggestions/${id}/reply`, {
      author: user.nameKh,
      authorRole: user.isAdmin ? 'Admin / គណៈគ្រប់គ្រង' : user.duty || 'បុគ្គលិក',
      message: msg,
    });
    if (res.success) {
      setReplyDrafts((prev) => ({ ...prev, [id]: '' }));
      notify(res.message, 'success');
      load();
    }
  };

  const handleDeleteSuggestion = async (id: string) => {
    const ok = await confirmAction('តើ Admin ពិតជាចង់លុបសំណូមពរនេះមែនទេ?');
    if (!ok) return;
    setSuggestions((prev) => prev.filter((s) => s.id !== id));
    try {
      await apiDelete(`/api/suggestions/${id}`);
      notify('បានលុបសំណូមពរ!', 'success');
      void load();
    } catch {
      void load();
    }
  };

  const handleDeleteReply = async (sugId: string, replyId: string) => {
    const ok = await confirmAction('តើ Admin ពិតជាចង់លុបការឆ្លើយតបនេះមែនទេ?');
    if (!ok) return;
    setSuggestions((prev) =>
      prev.map((s) =>
        s.id === sugId
          ? { ...s, replies: (s.replies || []).filter((rp) => rp.id !== replyId) }
          : s
      )
    );
    try {
      await apiDelete(`/api/suggestions/${sugId}/replies/${replyId}`);
      notify('បានលុបការឆ្លើយតប!', 'success');
      void load();
    } catch {
      void load();
    }
  };

  const handleExportSuggestionsExcel = () => {
    if (!suggestions.length) {
      notify('គ្មានសំណូមពរសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    exportObjectsToExcel(
      suggestions.map((s, i) => ({
        'ល.រ': i + 1,
        កាលបរិច្ឆេទ: s.createdAt,
        អ្នកផ្ញើ: s.senderName,
        ប្រភេទ: s.category,
        គោលដៅផ្ញើ:
          s.targetMode === 'CUSTOM' && s.targets?.length
            ? s.targets.join(', ')
            : 'សាធារណៈ (ALL)',
        ចំណងជើង: s.title,
        ខ្លឹមសារ: s.content,
        ចំនួនអាន: s.readBy?.length || 0,
        ការឆ្លើយតប: (s.replies || []).map((r) => `${r.author}: ${r.message}`).join(' | '),
      })),
      'Suggestions',
      `ប្រអប់សំណូមពរ_${getTodayYMDLocal()}.xlsx`
    );
  };

  const handleImportSuggestionsExcel = async (file: File) => {
    try {
      const rows = await readExcelFileToObjects(file);
      if (!rows.length) {
        notify('ឯកសារ Excel មិនមានទិន្នន័យសំណូមពរទេ!', 'warning');
        return;
      }
      const confirmed = await confirmReplaceOnImport(confirmAction, 'ប្រអប់សំណូមពរ និងការឆ្លើយតប');
      if (!confirmed) return;
      const res = await apiPost<{ success: boolean; message: string }>('/api/suggestions/import', {
        isAdmin: user.isAdmin,
        rows,
        mode: 'replace',
      });
      if (res.success) {
        notify(res.message, 'success');
        load();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារ Excel បានទេ!', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
        <div>
          <h2 className="font-muol text-sm md:text-base text-slate-900 flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-amber-700" />
            <span>ប្រអប់សំណូមពរ និងការឆ្លើយតប</span>
          </h2>
          <p className="text-xs text-slate-500">
            បុគ្គលិកអាចលើកសំណូមពរ ជ្រើសគោលដៅអ្នកទទួល អាន និងឆ្លើយតបគ្នាទៅវិញទៅមក (Admin មានសិទ្ធិលុប)
          </p>
        </div>

        <form onSubmit={handleSubmit} data-persisted-form="manual" className="space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
            >
              <option value="បរិយាកាសសាលា">បរិយាកាសសាលា</option>
              <option value="សម្ភារៈបង្រៀន">សម្ភារៈបង្រៀន</option>
              <option value="រដ្ឋបាល និងវិន័យ">រដ្ឋបាល និងវិន័យ</option>
              <option value="ផ្សេងៗ">ផ្សេងៗ</option>
            </select>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ចំណងជើងសំណូមពរ..."
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white md:col-span-2"
              required
            />
          </div>
          <textarea
            rows={2}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="ខ្លឹមសារសំណូមពរ..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
            required
          />

          {/* Target Recipients Selector */}
          <div className="bg-amber-50/40 border border-amber-200 rounded-xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                <Users className="w-4 h-4 text-amber-700" />
                <span>គោលដៅផ្ញើសំណូមពរ & កណ្ដឹងជូនដំណឹង</span>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setTargetMode('ALL')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    targetMode === 'ALL'
                      ? 'bg-red-600 text-white'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  📢 សាធារណៈ (ALL — Login & កណ្ដឹង)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode('CUSTOM')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold ${
                    targetMode === 'CUSTOM'
                      ? 'bg-amber-600 text-white'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  👤 ជ្រើសអ្នកទទួលផ្ទាល់ ({toKhmerNum(selectedTargets.length)})
                </button>
              </div>
            </div>

            {targetMode === 'CUSTOM' && (
              <div className="space-y-2 pt-1 border-t border-amber-200">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={targetSearch}
                    onChange={(e) => setTargetSearch(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះបុគ្គលិក ឬតួនាទី..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedTargets(filteredStaffForTarget.map((s) => s.nameKh))}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 font-bold text-[11px]"
                  >
                    ជ្រើសទាំងអស់
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTargets([])}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-[11px]"
                  >
                    សម្អាត
                  </button>
                </div>
                <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                  {filteredStaffForTarget.map((s) => {
                    const checked = selectedTargets.includes(s.nameKh);
                    return (
                      <label
                        key={s.id || s.nameKh}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                          checked
                            ? 'bg-amber-50 border-amber-400 text-amber-950 font-bold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTarget(s.nameKh)}
                          className="w-3.5 h-3.5 rounded text-amber-700"
                        />
                        <span className="truncate">{s.nameKh}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              <span>ផ្ញើដោយលាក់ឈ្មោះ (អនាមិក)</span>
            </label>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              <Send className="w-3.5 h-3.5" />
              <span>ផ្ញើសំណូមពរ</span>
            </button>
          </div>
        </form>
      </section>

      {/* Suggestion Thread Feed */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-slate-900">
            💬 បញ្ជីសំណូមពរ ({toKhmerNum(suggestions.length)})
          </h3>
          <ExportActionBar
            compact
            onExportExcel={handleExportSuggestionsExcel}
            showImport={user.isAdmin}
            onImportExcelFile={handleImportSuggestionsExcel}
            printRef={sugPrintRef}
            fileName={`ប្រអប់សំណូមពរ_${getTodayYMDLocal()}`}
            orientation="portrait"
            shareTitle="ប្រអប់សំណូមពរ និងការឆ្លើយតប"
            shareText={`ចំនួនសំណូមពរសរុប ${toKhmerNum(suggestions.length)}`}
            clearModuleKey="suggestions"
            clearModuleLabel="ប្រអប់សំណូមពរ និងការឆ្លើយតប"
            userForClear={user}
            canClearOnExport={user.isAdmin}
            onAfterClear={load}
          />
        </div>
        <div ref={sugPrintRef} className="space-y-3 bg-white">
          {suggestions.map((s) => {
            const isRead = s.readBy?.includes(user.nameKh);
            return (
              <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{s.title}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                        {s.category}
                      </span>
                      {s.targetMode === 'CUSTOM' && s.targets?.length ? (
                        <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 font-bold text-[10px]">
                          ជូនចំពោះ {toKhmerNum(s.targets.length)} នាក់
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 font-bold text-[10px]">
                          សាធារណៈ ALL
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      ដោយ៖ <b>{s.senderName}</b> • <span className="font-mono-num">{s.createdAt}</span> • អានរួច{' '}
                      {toKhmerNum(s.readBy?.length || 0)} នាក់
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleMarkRead(s.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold border ${
                        isRead
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isRead ? 'បានអានរួច' : 'អានសំណូមពរ'}</span>
                    </button>

                    {/* v6 #9: Admin delete suggestion button */}
                    {user.isAdmin && (
                      <button
                        type="button"
                        onClick={() => handleDeleteSuggestion(s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>លុបសំណូមពរ</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 leading-relaxed">
                  {s.content}
                </p>

                {/* Replies */}
                {s.replies && s.replies.length > 0 && (
                  <div className="pl-3 md:pl-5 space-y-2">
                    {s.replies.map((rep) => (
                      <div key={rep.id} className="bg-blue-50/60 border border-blue-200 rounded-xl p-2.5 flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-blue-950">
                            {rep.author} <span className="font-normal text-slate-500">({rep.authorRole})</span> •{' '}
                            <span className="font-mono-num text-[10px] text-slate-400">{rep.createdAt}</span>
                          </div>
                          <p className="text-slate-700 mt-0.5">{rep.message}</p>
                        </div>
                        {/* v6 #9: Admin delete reply button */}
                        {user.isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteReply(s.id, rep.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white border border-red-200 text-red-600 hover:bg-red-50 text-[11px] font-bold shrink-0"
                            title="លុបការឆ្លើយតប (Admin)"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>លុបឆ្លើយតប</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Reply Input */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={replyDrafts[s.id] || ''}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    placeholder="សរសេរការឆ្លើយតបតាមសំណូមពរ..."
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleReply(s.id)}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>ឆ្លើយតប</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
