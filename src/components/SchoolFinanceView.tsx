import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Banknote,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileBarChart2,
  HandCoins,
  Landmark,
  Megaphone,
  Package,
  Plus,
  Printer,
  RefreshCw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Employee,
  FinanceBankWithdrawal,
  FinanceBudgetLine,
  FinanceBudgetNotice,
  FinanceBudgetSource,
  FinanceCashScheduleRow,
  FinanceLedgerEntry,
  FinanceMaterialRequest,
  FinanceQuarter,
  FinanceSchoolConfig,
  FinanceSchoolLevel,
  FinanceTeacherRequest,
  OrgInfo,
  SchoolFinanceData,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { getKhmerFormattedDates, isLeadershipOrAdmin, toKhmerNum } from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import { useUi } from './UiFeedback';
import {
  buildBankWithdrawalHtml,
  buildBudgetArrivalNoticeHtml,
  buildBudgetMatrixRows,
  buildCashScheduleHtml,
  buildQuarterlyPlanHtml,
  createDefaultCashScheduleRows,
  createDefaultSchoolFinanceData,
  exportBankWithdrawalRequestPdf,
  exportBudgetArrivalNoticePdf,
  exportCashSchedulePdf,
  exportFinanceHtmlToPdf,
  exportQuarterlyBudgetPlanPdf,
  FINANCE_QUARTERS,
  type FinancePreviewDoc,
  formatRiels,
  formatRielsNumLatin,
  getAccountDef,
  getBudgetSourceLabel,
  getFinancePreviewScopedCss,
  getQuarterLabel,
  getSchoolLevelLabel,
  getSchoolLevelShort,
  getTodaySolarKhmer,
  getTodayYmdLocal,
  MEF_ACCOUNT_CODES,
  numberToKhmerWords,
  PLAN_MATRIX_ACTIVITIES,
  printBankWithdrawalRequest,
  printBudgetArrivalNotice,
  printCashSchedule,
  printFinanceBuiltHtml,
  printQuarterlyBudgetPlan,
} from './financeDefaults';
import { TeacherBudgetRequestPanel } from './FinanceRequestPanels';
import {
  CashCountPanel,
  LedgerAndVouchersPanel,
  MefReportsPanel,
  ProcurementAndMaterialsPanel,
} from './SchoolFinanceSubViews';

interface SchoolFinanceViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  activeAcademicYear: string;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type FinanceSubTab =
  | 'plan'
  | 'cash_schedule'
  | 'notices'
  | 'bank_withdrawal'
  | 'teacher_request'
  | 'cash_count'
  | 'procurement'
  | 'ledger'
  | 'reports';

const INPUT_CLS =
  'w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';

export function SchoolFinanceView({
  user,
  orgInfo,
  staffList,
  activeAcademicYear,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: SchoolFinanceViewProps) {
  const { notify, confirmAction } = useUi();

  const canManageFinance = useMemo(() => {
    if (isLeadershipOrAdmin(user) || hasGrantedTab(user, 'finance')) return true;
    const duty = String(user.duty || '');
    return duty.includes('គណនេយ្យ') || duty.includes('បេឡា') || duty.includes('ហិរញ្ញវត្ថុ');
  }, [user]);

  const principalDefaultName = useMemo(() => {
    const p = staffList.find((s) => (s.duty || '').includes('នាយក') && !(s.duty || '').includes('រង'));
    return p?.nameKh || 'នាយកសាលា';
  }, [staffList]);

  const isPermittedFinanceTab = useCallback(
    (tabId: unknown): tabId is FinanceSubTab => {
      if (tabId === 'notices' || tabId === 'teacher_request' || tabId === 'procurement') return true;
      if (
        canManageFinance &&
        (tabId === 'plan' ||
          tabId === 'cash_schedule' ||
          tabId === 'bank_withdrawal' ||
          tabId === 'cash_count' ||
          tabId === 'ledger' ||
          tabId === 'reports')
      ) {
        return true;
      }
      return false;
    },
    [canManageFinance]
  );

  const [subTab, setSubTab] = useState<FinanceSubTab>(() =>
    isPermittedFinanceTab(externalSubTab)
      ? externalSubTab
      : canManageFinance
        ? 'plan'
        : 'teacher_request'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur > 0 && isPermittedFinanceTab(externalSubTab)) {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab, isPermittedFinanceTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const [levelFilter, setLevelFilter] = useState<FinanceSchoolLevel>('COMBINED');
  const [quarterFilter, setQuarterFilter] = useState<FinanceQuarter | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<FinancePreviewDoc | null>(null);
  const [exportingPreviewPdf, setExportingPreviewPdf] = useState(false);

  const [data, setData] = useState<SchoolFinanceData>(() =>
    createDefaultSchoolFinanceData(orgInfo, principalDefaultName)
  );
  const [configDraft, setConfigDraft] = useState<FinanceSchoolConfig>(data.config);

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
        const normalized: SchoolFinanceData = {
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
          procurementPlans: Array.isArray(res.data.procurementPlans) ? res.data.procurementPlans : [],
          materialRequests: Array.isArray(res.data.materialRequests) ? res.data.materialRequests : [],
          materialDistributions: Array.isArray(res.data.materialDistributions)
            ? res.data.materialDistributions
            : [],
          ledgerEntries: Array.isArray(res.data.ledgerEntries) ? res.data.ledgerEntries : [],
          quotations: Array.isArray(res.data.quotations) ? res.data.quotations : [],
          committeeMinutes: Array.isArray(res.data.committeeMinutes) ? res.data.committeeMinutes : [],
        };
        setData(normalized);
        setConfigDraft(normalized.config);
      } else {
        const seeded = createDefaultSchoolFinanceData(curOrg, curPrincipal, res.studentCounts);
        setData(seeded);
        setConfigDraft(seeded.config);
      }
    } catch {
      notifyRef.current('មិនអាចទាញទិន្នន័យគណនេយ្យពីម៉ាស៊ីនមេបានទេ!', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinanceData();
  }, [loadFinanceData, activeAcademicYear]);

  const persistFinanceData = useCallback(
    async (next: SchoolFinanceData, toastMsg?: string): Promise<boolean> => {
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; data?: SchoolFinanceData; message?: string }>(
          '/api/finance/save',
          { data: next, updatedBy: user.nameKh }
        );
        if (res.success && res.data) {
          const normalized: SchoolFinanceData = {
            ...res.data,
            cashScheduleRows: Array.isArray(res.data.cashScheduleRows)
              ? res.data.cashScheduleRows
              : Array.isArray(next.cashScheduleRows)
                ? next.cashScheduleRows
                : [],
          };
          setData(normalized);
          setConfigDraft(normalized.config);
          if (toastMsg) notify(toastMsg, 'success');
          return true;
        }
        notify(res.message || 'រក្សាទុកមិនបានសម្រេច!', 'error');
        return false;
      } catch {
        notify('មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យគណនេយ្យ!', 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [user.nameKh, notify]
  );

  const saveFinanceData = useCallback(
    async (next: SchoolFinanceData, toastMsg?: string): Promise<void> => {
      await persistFinanceData(next, toastMsg);
    },
    [persistFinanceData]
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
        } else {
          notify(res.message || 'មិនអាចដាក់សំណើបានទេ!', 'error');
        }
      } catch {
        notify('មានបញ្ហាក្នុងការផ្ញើពាក្យស្នើសុំថវិកា!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [data, notify]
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
        } else {
          notify(res.message || 'មិនអាចដាក់សំណើបានទេ!', 'error');
        }
      } catch {
        notify('មានបញ្ហាក្នុងការផ្ញើពាក្យស្នើសុំសម្ភារៈ!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [data, notify]
  );

  // ---------------- KPI METRICS ----------------
  const kpis = useMemo(() => {
    const filteredLines = data.budgetLines.filter(
      (b) => levelFilter === 'COMBINED' || b.schoolLevel === levelFilter
    );
    const plannedTotal = filteredLines.reduce((sum, b) => {
      if (quarterFilter === 'Q1') return sum + (b.q1Amount || 0);
      if (quarterFilter === 'Q2') return sum + (b.q2Amount || 0);
      if (quarterFilter === 'Q3') return sum + (b.q3Amount || 0);
      if (quarterFilter === 'Q4') return sum + (b.q4Amount || 0);
      return sum + (b.q1Amount || 0) + (b.q2Amount || 0) + (b.q3Amount || 0) + (b.q4Amount || 0);
    }, 0);

    const hsPlanned = data.budgetLines
      .filter((b) => b.schoolLevel === 'HIGH_SCHOOL')
      .reduce((s, b) => s + b.q1Amount + b.q2Amount + b.q3Amount + b.q4Amount, 0);
    const lsPlanned = data.budgetLines
      .filter((b) => b.schoolLevel === 'LOWER_SECONDARY')
      .reduce((s, b) => s + b.q1Amount + b.q2Amount + b.q3Amount + b.q4Amount, 0);

    const bankBalance = data.ledgerEntries
      .filter((e) => e.bookType === 'BANK' && (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter))
      .reduce((s, e) => s + (e.incomeRiels || 0) - (e.expenseRiels || 0), 0);

    const cashBalance = data.ledgerEntries
      .filter((e) => e.bookType === 'CASH' && (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter))
      .reduce((s, e) => s + (e.incomeRiels || 0) - (e.expenseRiels || 0), 0);

    const actualSpent = data.ledgerEntries
      .filter(
        (e) =>
          e.expenseRiels > 0 &&
          !e.description.includes('ដកប្រាក់ពីធនាគារ') &&
          (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter) &&
          (quarterFilter === 'ALL' || e.quarter === quarterFilter)
      )
      .reduce((s, e) => s + e.expenseRiels, 0);

    return { plannedTotal, hsPlanned, lsPlanned, bankBalance, cashBalance, actualSpent };
  }, [data.budgetLines, data.ledgerEntries, levelFilter, quarterFilter]);

  // ---------------- TAB 1: QUARTERLY BUDGET PLAN STATE ----------------
  const [blLevel, setBlLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>('HIGH_SCHOOL');
  const [blActivityCode, setBlActivityCode] = useState('1.1');
  const [blAccount, setBlAccount] = useState('60028');
  const [blActivity, setBlActivity] = useState('កិច្ចដំណើរការរដ្ឋបាល និងសម្ភារៈបង្រៀន-រៀន');
  const [blQ1, setBlQ1] = useState('1000000');
  const [blQ2, setBlQ2] = useState('1000000');
  const [blQ3, setBlQ3] = useState('1000000');
  const [blQ4, setBlQ4] = useState('1000000');
  const [showDetailedBudgetLines, setShowDetailedBudgetLines] = useState(true);

  const filteredBudgetLines = useMemo(
    () => data.budgetLines.filter((b) => levelFilter === 'COMBINED' || b.schoolLevel === levelFilter),
    [data.budgetLines, levelFilter]
  );

  const matrixRows = useMemo(() => buildBudgetMatrixRows(filteredBudgetLines), [filteredBudgetLines]);
  const matrixTotals = useMemo(
    () =>
      matrixRows.reduce(
        (acc, r) => ({
          q1Hs: acc.q1Hs + r.q1Hs,
          q1Ls: acc.q1Ls + r.q1Ls,
          q1Tot: acc.q1Tot + r.q1Tot,
          q2Hs: acc.q2Hs + r.q2Hs,
          q2Ls: acc.q2Ls + r.q2Ls,
          q2Tot: acc.q2Tot + r.q2Tot,
          q3Hs: acc.q3Hs + r.q3Hs,
          q3Ls: acc.q3Ls + r.q3Ls,
          q3Tot: acc.q3Tot + r.q3Tot,
          q4Hs: acc.q4Hs + r.q4Hs,
          q4Ls: acc.q4Ls + r.q4Ls,
          q4Tot: acc.q4Tot + r.q4Tot,
        }),
        { q1Hs: 0, q1Ls: 0, q1Tot: 0, q2Hs: 0, q2Ls: 0, q2Tot: 0, q3Hs: 0, q3Ls: 0, q3Tot: 0, q4Hs: 0, q4Ls: 0, q4Tot: 0 }
      ),
    [matrixRows]
  );

  const handleAddBudgetLine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blActivity.trim()) {
      onNotifyError('សូមបញ្ចូលបរិយាយសកម្មភាពចំណាយ!');
      return;
    }
    const acct = getAccountDef(blAccount);
    const newLine: FinanceBudgetLine = {
      id: `BL-${Date.now()}`,
      schoolLevel: blLevel,
      activityCode: blActivityCode.trim() || undefined,
      chapterCode: acct.chapterCode,
      accountCode: acct.accountCode,
      accountName: acct.accountName,
      activityDesc: blActivity.trim(),
      source: 'SOB_STATE',
      q1Amount: Math.max(0, Number(blQ1) || 0),
      q2Amount: Math.max(0, Number(blQ2) || 0),
      q3Amount: Math.max(0, Number(blQ3) || 0),
      q4Amount: Math.max(0, Number(blQ4) || 0),
    };
    await saveFinanceData(
      { ...data, budgetLines: [...data.budgetLines, newLine] },
      'បានបន្ថែមខ្ទង់ផែនការចំណាយប្រចាំត្រីមាសជោគជ័យ!'
    );
    setBlActivity('');
  };

  const onNotifyError = (msg: string) => notify(msg, 'error');

  // ---------------- CASH SCHEDULE STATE (តារាងដាក់-ដកសាច់ប្រាក់) ----------------
  const [scheduleDraft, setScheduleDraft] = useState<FinanceCashScheduleRow[]>(() =>
    Array.isArray(data.cashScheduleRows)
      ? data.cashScheduleRows
      : createDefaultCashScheduleRows(data.config.cashierName)
  );
  const [scheduleDirty, setScheduleDirty] = useState(false);

  useEffect(() => {
    setScheduleDraft(
      Array.isArray(data.cashScheduleRows)
        ? data.cashScheduleRows
        : createDefaultCashScheduleRows(data.config.cashierName)
    );
    setScheduleDirty(false);
  }, [data.cashScheduleRows, data.config.cashierName]);

  const handleSaveSchedule = async () => {
    const ok = await persistFinanceData(
      { ...data, cashScheduleRows: scheduleDraft },
      'បានរក្សាទុកតារាងទិន្នន័យ ដាក់ និងដកសាច់ប្រាក់ជោគជ័យ!'
    );
    if (ok) setScheduleDirty(false);
  };

  const handleDeleteScheduleRow = async (row: FinanceCashScheduleRow) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបជួរ «${row.stageName || toKhmerNum(row.code)}» ចេញពីតារាងដាក់ និងដកសាច់ប្រាក់មែនទេ?`,
      'បញ្ជាក់ការលុបជួរ',
      true
    );
    if (!ok) return;
    const prevRows = scheduleDraft;
    const nextRows = scheduleDraft.filter((x) => x.id !== row.id);
    setScheduleDraft(nextRows);
    const saved = await persistFinanceData(
      { ...data, cashScheduleRows: nextRows },
      'បានលុបជួរទិន្នន័យ ដាក់ និងដកសាច់ប្រាក់រួចរាល់!'
    );
    if (saved) {
      setScheduleDirty(false);
    } else {
      setScheduleDraft(prevRows);
    }
  };

  const handleClearAllScheduleRows = async () => {
    if (scheduleDraft.length === 0) return;
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបជួរទិន្នន័យទាំង ${toKhmerNum(scheduleDraft.length)} ចេញពីតារាងដាក់ និងដកសាច់ប្រាក់មែនទេ?`,
      'បញ្ជាក់ការលុបទាំងអស់',
      true
    );
    if (!ok) return;
    const prevRows = scheduleDraft;
    setScheduleDraft([]);
    const saved = await persistFinanceData(
      { ...data, cashScheduleRows: [] },
      'បានលុបទិន្នន័យតារាងដាក់ និងដកសាច់ប្រាក់ទាំងអស់រួចរាល់!'
    );
    if (saved) {
      setScheduleDirty(false);
    } else {
      setScheduleDraft(prevRows);
    }
  };

  const handleAddScheduleRow = () => {
    const nextCode = scheduleDraft.reduce((m, r) => Math.max(m, Number(r.code) || 0), 0) + 1;
    setScheduleDraft((prev) => [
      ...prev,
      {
        id: `CS-${Date.now()}`,
        code: nextCode,
        stageName: `ថវិកាលើកទី${toKhmerNum(nextCode)}`,
        fundType: 'ថវិកាដំណើរការសាលារៀន SOF',
        depositDate: getTodayYmdLocal(),
        withdrawDate: '',
        withdrawerName: data.config.cashierName,
        withdrawerRole: 'ហេរញ្ញិក',
        refNo: '',
        amountRiels: 0,
        quarter: 'Q1',
        schoolLevel: 'COMBINED',
      },
    ]);
    setScheduleDirty(true);
  };

  // ---------------- TAB 2: BUDGET ARRIVAL NOTICE STATE ----------------
  const initialNoticeDate = getTodayYmdLocal();
  const initialKhDates = getKhmerFormattedDates(
    new Date(initialNoticeDate),
    orgInfo.placeShort || 'ស្រែណូយ'
  );
  const [editingNoticeId, setEditingNoticeId] = useState<string | null>(null);
  const [bnDocNumber, setBnDocNumber] = useState('');
  const [bnLevel, setBnLevel] = useState<FinanceSchoolLevel>('COMBINED');
  const [bnQuarter, setBnQuarter] = useState<FinanceQuarter>('Q1');
  const [bnSource, setBnSource] = useState<FinanceBudgetSource>('SIG_SUPPORT');
  const [bnTransferDate, setBnTransferDate] = useState(initialNoticeDate);
  const [bnRef, setBnRef] = useState('');
  const [bnHsAmount, setBnHsAmount] = useState('27211500');
  const [bnLsAmount, setBnLsAmount] = useState('0');
  const [bnAmountWords, setBnAmountWords] = useState(() => numberToKhmerWords(27211500));
  const [bnWordsManual, setBnWordsManual] = useState(false);
  const [bnPurpose, setBnPurpose] = useState(
    `សម្រាប់ដំណើរការសាលារៀន(SOF) ឆមាសទី១ ឆ្នាំសិក្សា ${toKhmerNum(activeAcademicYear || data.fiscalYear)} ។`
  );
  const [bnLunarDate, setBnLunarDate] = useState(initialKhDates.lunarLine);
  const [bnSolarDate, setBnSolarDate] = useState(initialKhDates.solarLine);
  const [bnDatesManual, setBnDatesManual] = useState(false);
  const [bnSignerRole, setBnSignerRole] = useState('ប្រធាន គ ម ស');
  const [bnSignerName, setBnSignerName] = useState('');
  const [bnIncludeBankMeta, setBnIncludeBankMeta] = useState(false);

  const bnTotalAmount = useMemo(() => {
    const hsAmt = bnLevel === 'LOWER_SECONDARY' ? 0 : Math.max(0, Number(bnHsAmount) || 0);
    const lsAmt = bnLevel === 'HIGH_SCHOOL' ? 0 : Math.max(0, Number(bnLsAmount) || 0);
    return hsAmt + lsAmt;
  }, [bnLevel, bnHsAmount, bnLsAmount]);

  useEffect(() => {
    if (!bnWordsManual) {
      setBnAmountWords(numberToKhmerWords(bnTotalAmount));
    }
  }, [bnTotalAmount, bnWordsManual]);

  const handleBnTransferDateChange = (ymd: string) => {
    setBnTransferDate(ymd);
    if (!bnDatesManual && ymd) {
      const parsed = new Date(ymd);
      if (!Number.isNaN(parsed.getTime())) {
        const kh = getKhmerFormattedDates(parsed, orgInfo.placeShort || 'ស្រែណូយ');
        setBnLunarDate(kh.lunarLine);
        setBnSolarDate(kh.solarLine);
      }
    }
  };

  const resetNoticeForm = () => {
    const ymd = getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    setEditingNoticeId(null);
    setBnDocNumber('');
    setBnLevel('COMBINED');
    setBnQuarter('Q1');
    setBnSource('SIG_SUPPORT');
    setBnTransferDate(ymd);
    setBnRef('');
    setBnHsAmount('0');
    setBnLsAmount('0');
    setBnWordsManual(false);
    setBnAmountWords(numberToKhmerWords(0));
    setBnPurpose(
      `សម្រាប់ដំណើរការសាលារៀន(SOF) ឆមាសទី១ ឆ្នាំសិក្សា ${toKhmerNum(activeAcademicYear || data.fiscalYear)} ។`
    );
    setBnDatesManual(false);
    setBnLunarDate(kh.lunarLine);
    setBnSolarDate(kh.solarLine);
    setBnSignerRole('ប្រធាន គ ម ស');
    setBnSignerName('');
  };

  const buildNoticeFromForm = (existing?: FinanceBudgetNotice): FinanceBudgetNotice => {
    const hsAmt = bnLevel === 'LOWER_SECONDARY' ? 0 : Math.max(0, Number(bnHsAmount) || 0);
    const lsAmt = bnLevel === 'HIGH_SCHOOL' ? 0 : Math.max(0, Number(bnLsAmount) || 0);
    const totalAmt = hsAmt + lsAmt;
    const noticeYmd = bnTransferDate || getTodayYmdLocal();
    const khNoticeDates = getKhmerFormattedDates(new Date(noticeYmd), orgInfo.placeShort || 'ស្រែណូយ');
    const accountStr = !bnIncludeBankMeta
      ? ''
      : bnLevel === 'HIGH_SCHOOL'
        ? data.config.highSchoolAccountNo
        : bnLevel === 'LOWER_SECONDARY'
          ? data.config.lowerSecondaryAccountNo
          : `${data.config.highSchoolAccountNo} / ${data.config.lowerSecondaryAccountNo}`;
    return {
      id: existing?.id || `BN-${Date.now()}`,
      docNumber: bnDocNumber.trim(),
      noticeDate: noticeYmd,
      lunarDate: bnLunarDate.trim() || khNoticeDates.lunarLine,
      solarDate: bnSolarDate.trim() || khNoticeDates.solarLine,
      schoolLevel: bnLevel,
      quarter: bnQuarter,
      fiscalYear: data.fiscalYear,
      source: bnSource,
      transferDate: noticeYmd,
      transferRef: bnRef.trim(),
      bankName: bnIncludeBankMeta ? data.config.bankName : '',
      accountNo: accountStr,
      amountRiels: totalAmt,
      amountInWords: bnAmountWords.trim() || numberToKhmerWords(totalAmt),
      highSchoolShareRiels: hsAmt,
      lowerSecondaryShareRiels: lsAmt,
      purposeSummary: bnPurpose.trim(),
      signerRole: bnSignerRole.trim() || 'ប្រធាន គ ម ស',
      signerName: bnSignerName.trim(),
      syncedToLedger: existing?.syncedToLedger ?? false,
      createdBy: existing?.createdBy || user.nameKh,
      createdAt: existing?.createdAt || getTodayYmdLocal(),
    };
  };

  const handleCreateBudgetNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bnTotalAmount <= 0) {
      notify('សូមបញ្ចូលចំនួនទឹកប្រាក់ថវិកាចូលឱ្យធំជាង ០!', 'error');
      return;
    }
    if (!bnPurpose.trim()) {
      notify('សូមបញ្ចូលគោលបំណង «សម្រាប់៖»!', 'error');
      return;
    }
    const existing = editingNoticeId
      ? data.budgetNotices.find((n) => n.id === editingNoticeId)
      : undefined;
    const notice = buildNoticeFromForm(existing);
    const nextList = existing
      ? data.budgetNotices.map((n) => (n.id === existing.id ? notice : n))
      : [notice, ...data.budgetNotices];

    await saveFinanceData(
      { ...data, budgetNotices: nextList },
      existing
        ? 'បានកែប្រែសេចក្ដីជូនដំណឹងថវិកាចូលជោគជ័យ!'
        : 'បានបង្កើតសេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀនជោគជ័យ!'
    );
    resetNoticeForm();
  };

  const handleEditBudgetNotice = (n: FinanceBudgetNotice) => {
    setEditingNoticeId(n.id);
    setBnDocNumber(n.docNumber || '');
    setBnLevel(n.schoolLevel);
    setBnQuarter(n.quarter);
    setBnSource(n.source);
    setBnTransferDate(n.transferDate || n.noticeDate || getTodayYmdLocal());
    setBnRef(n.transferRef || '');
    if (n.schoolLevel === 'HIGH_SCHOOL') {
      setBnHsAmount(String(n.highSchoolShareRiels ?? n.amountRiels ?? 0));
      setBnLsAmount('0');
    } else if (n.schoolLevel === 'LOWER_SECONDARY') {
      setBnHsAmount('0');
      setBnLsAmount(String(n.lowerSecondaryShareRiels ?? n.amountRiels ?? 0));
    } else {
      const hs = n.highSchoolShareRiels ?? n.amountRiels ?? 0;
      const ls = n.lowerSecondaryShareRiels ?? 0;
      setBnHsAmount(String(hs));
      setBnLsAmount(String(ls));
    }
    setBnAmountWords(n.amountInWords || numberToKhmerWords(n.amountRiels));
    setBnWordsManual(Boolean(n.amountInWords));
    setBnPurpose(n.purposeSummary || '');
    setBnLunarDate(n.lunarDate || '');
    setBnSolarDate(n.solarDate || '');
    setBnDatesManual(true);
    setBnSignerRole(n.signerRole || 'ប្រធាន គ ម ស');
    setBnSignerName(n.signerName || '');
    setBnIncludeBankMeta(Boolean(n.bankName || n.accountNo));
    notify('បានផ្ទុកទិន្នន័យសេចក្ដីជូនដំណឹងចូលទម្រង់កែប្រែ!', 'info');
  };

  const handleDeleteBudgetNotice = async (notice: FinanceBudgetNotice) => {
    const ok = await confirmAction(
      `លុបសេចក្ដីជូនដំណឹង (${formatRiels(notice.amountRiels)} · ${notice.transferDate}) ចេញពីបញ្ជី?`,
      'បញ្ជាក់ការលុបសេចក្ដីជូនដំណឹង',
      true
    );
    if (!ok) return;
    if (editingNoticeId === notice.id) resetNoticeForm();
    await saveFinanceData(
      { ...data, budgetNotices: data.budgetNotices.filter((n) => n.id !== notice.id) },
      'បានលុបសេចក្ដីជូនដំណឹងរួចរាល់!'
    );
  };

  const handleSyncNoticeToBankBook = async (notice: FinanceBudgetNotice) => {
    if (notice.syncedToLedger) return;
    const newEntries: FinanceLedgerEntry[] = [];
    const baseCount = data.ledgerEntries.filter((x) => x.bookType === 'BANK').length;
    if (notice.schoolLevel === 'COMBINED') {
      if ((notice.highSchoolShareRiels || 0) > 0) {
        newEntries.push({
          id: `LG-BN-HS-${Date.now()}`,
          bookType: 'BANK',
          entryDate: notice.transferDate,
          voucherNo: `RV-B-${String(baseCount + 1).padStart(3, '0')}`,
          schoolLevel: 'HIGH_SCHOOL',
          quarter: notice.quarter,
          accountCode: '6001',
          description: `ទទួល${getBudgetSourceLabel(notice.source)} ${getQuarterLabel(notice.quarter)} — កម្រិតវិទ្យាល័យ`,
          counterparty: 'រតនាគារជាតិ / មន្ទីរអប់រំខេត្ត',
          incomeRiels: notice.highSchoolShareRiels || 0,
          expenseRiels: 0,
          invoiceRef: notice.transferRef,
          createdBy: user.nameKh,
        });
      }
      if ((notice.lowerSecondaryShareRiels || 0) > 0) {
        newEntries.push({
          id: `LG-BN-LS-${Date.now() + 1}`,
          bookType: 'BANK',
          entryDate: notice.transferDate,
          voucherNo: `RV-B-${String(baseCount + 2).padStart(3, '0')}`,
          schoolLevel: 'LOWER_SECONDARY',
          quarter: notice.quarter,
          accountCode: '6001',
          description: `ទទួល${getBudgetSourceLabel(notice.source)} ${getQuarterLabel(notice.quarter)} — កម្រិតអនុវិទ្យាល័យ`,
          counterparty: 'រតនាគារជាតិ / មន្ទីរអប់រំខេត្ត',
          incomeRiels: notice.lowerSecondaryShareRiels || 0,
          expenseRiels: 0,
          invoiceRef: notice.transferRef,
          createdBy: user.nameKh,
        });
      }
    } else {
      newEntries.push({
        id: `LG-BN-${Date.now()}`,
        bookType: 'BANK',
        entryDate: notice.transferDate,
        voucherNo: `RV-B-${String(baseCount + 1).padStart(3, '0')}`,
        schoolLevel: notice.schoolLevel,
        quarter: notice.quarter,
        accountCode: '6001',
        description: `ទទួល${getBudgetSourceLabel(notice.source)} ${getQuarterLabel(notice.quarter)}`,
        counterparty: 'រតនាគារជាតិ / មន្ទីរអប់រំខេត្ត',
        incomeRiels: notice.amountRiels,
        expenseRiels: 0,
        invoiceRef: notice.transferRef,
        createdBy: user.nameKh,
      });
    }
    await saveFinanceData(
      {
        ...data,
        budgetNotices: data.budgetNotices.map((n) => (n.id === notice.id ? { ...n, syncedToLedger: true } : n)),
        ledgerEntries: [...data.ledgerEntries, ...newEntries],
      },
      'បានកត់ត្រាថវិកាចូលទៅក្នុងសៀវភៅធនាគារដោយស្វ័យប្រវត្តិ!'
    );
  };

  // ---------------- TAB 3: BANK WITHDRAWAL STATE ----------------
  const initialBwDate = getTodayYmdLocal();
  const initialBwKhDates = getKhmerFormattedDates(
    new Date(initialBwDate),
    orgInfo.placeShort || 'ស្រែណូយ'
  );
  const [editingWithdrawalId, setEditingWithdrawalId] = useState<string | null>(null);
  const [bwLevel, setBwLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>('HIGH_SCHOOL');
  const [bwQuarter, setBwQuarter] = useState<FinanceQuarter>('Q1');
  const [bwRequestDate, setBwRequestDate] = useState(initialBwDate);
  const [bwCheque, setBwCheque] = useState('501832');
  const [bwBankName, setBwBankName] = useState(() => data.config.bankName);
  const [bwBankManual, setBwBankManual] = useState(false);
  const [bwAccountNo, setBwAccountNo] = useState(() => data.config.highSchoolAccountNo);
  const [bwAccountManual, setBwAccountManual] = useState(false);
  const [bwRequesterName, setBwRequesterName] = useState(() => data.config.cashierName || 'ធន់ លាប');
  const [bwRequesterRole, setBwRequesterRole] = useState('ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ');
  const [bwRecipientTitle, setBwRecipientTitle] = useState(() => `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
  const [bwApproverRole, setBwApproverRole] = useState('ប្រធាន គ.ម.ស');
  const [bwPurpose, setBwPurpose] = useState('ដំណើរការសាលារៀន (SOF) សម្រាប់ត្រីមាសទី១');
  const [bwItems, setBwItems] = useState<Array<{ accountCode: string; description: string; amountRiels: number }>>([
    { accountCode: '60028', description: 'ដំណើរការសាលារៀន (SOF) សម្រាប់ត្រីមាសទី១', amountRiels: 16211500 },
  ]);
  const [bwAmountWords, setBwAmountWords] = useState(() => numberToKhmerWords(16211500));
  const [bwWordsManual, setBwWordsManual] = useState(false);
  const [bwLunarDate, setBwLunarDate] = useState(initialBwKhDates.lunarLine);
  const [bwSolarDate, setBwSolarDate] = useState(initialBwKhDates.solarLine);
  const [bwDatesManual, setBwDatesManual] = useState(false);

  const bwTotalAmount = useMemo(
    () => bwItems.reduce((s, i) => s + Math.max(0, Number(i.amountRiels) || 0), 0),
    [bwItems]
  );

  useEffect(() => {
    if (!bwWordsManual) {
      setBwAmountWords(numberToKhmerWords(bwTotalAmount));
    }
  }, [bwTotalAmount, bwWordsManual]);

  useEffect(() => {
    if (!bwBankManual && !editingWithdrawalId) {
      setBwBankName(data.config.bankName);
    }
  }, [bwBankManual, editingWithdrawalId, data.config.bankName]);

  useEffect(() => {
    if (!bwAccountManual && !editingWithdrawalId) {
      setBwAccountNo(
        bwLevel === 'HIGH_SCHOOL' ? data.config.highSchoolAccountNo : data.config.lowerSecondaryAccountNo
      );
    }
  }, [bwLevel, bwAccountManual, editingWithdrawalId, data.config.highSchoolAccountNo, data.config.lowerSecondaryAccountNo]);

  const handleBwRequestDateChange = (ymd: string) => {
    setBwRequestDate(ymd);
    if (!bwDatesManual && ymd) {
      const parsed = new Date(ymd);
      if (!Number.isNaN(parsed.getTime())) {
        const kh = getKhmerFormattedDates(parsed, orgInfo.placeShort || 'ស្រែណូយ');
        setBwLunarDate(kh.lunarLine);
        setBwSolarDate(kh.solarLine);
      }
    }
  };

  const resetWithdrawalForm = () => {
    const ymd = getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    setEditingWithdrawalId(null);
    setBwLevel('HIGH_SCHOOL');
    setBwQuarter('Q1');
    setBwRequestDate(ymd);
    setBwCheque('');
    setBwBankName(data.config.bankName);
    setBwBankManual(false);
    setBwAccountNo(data.config.highSchoolAccountNo);
    setBwAccountManual(false);
    setBwRequesterName(data.config.cashierName || 'ធន់ លាប');
    setBwRequesterRole('ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ');
    setBwRecipientTitle(`លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setBwApproverRole('ប្រធាន គ.ម.ស');
    setBwPurpose('');
    setBwItems([{ accountCode: '60028', description: '', amountRiels: 0 }]);
    setBwWordsManual(false);
    setBwAmountWords(numberToKhmerWords(0));
    setBwDatesManual(false);
    setBwLunarDate(kh.lunarLine);
    setBwSolarDate(kh.solarLine);
  };

  const buildWithdrawalFromForm = (existing?: FinanceBankWithdrawal): FinanceBankWithdrawal => {
    const valid = bwItems
      .filter((i) => Number(i.amountRiels) > 0)
      .map((i) => ({
        accountCode: i.accountCode || '60028',
        description: i.description.trim() || bwPurpose.trim(),
        amountRiels: Math.max(0, Number(i.amountRiels) || 0),
      }));
    const total = valid.reduce((s, i) => s + i.amountRiels, 0);
    const seq = String(data.bankWithdrawals.length + 1).padStart(3, '0');
    const reqYmd = bwRequestDate || getTodayYmdLocal();
    const khWdDates = getKhmerFormattedDates(new Date(reqYmd), orgInfo.placeShort || 'ស្រែណូយ');
    const resolvedAccount =
      bwAccountNo.trim() ||
      (bwLevel === 'HIGH_SCHOOL' ? data.config.highSchoolAccountNo : data.config.lowerSecondaryAccountNo);
    return {
      id: existing?.id || `BW-${Date.now()}`,
      docNumber: existing?.docNumber || `${toKhmerNum(seq)}/${toKhmerNum(data.fiscalYear)} សដប.វសណ`,
      requestDate: reqYmd,
      lunarDate: bwLunarDate.trim() || khWdDates.lunarLine,
      solarDate: bwSolarDate.trim() || khWdDates.solarLine,
      schoolLevel: bwLevel,
      quarter: bwQuarter,
      bankName: bwBankName.trim() || data.config.bankName,
      bankBranch: existing?.bankBranch || `សាខា${orgInfo.province}`,
      accountNo: resolvedAccount,
      chequeOrSlipNo: bwCheque.trim() || `CHK-${seq}`,
      withdrawerPrimary: existing?.withdrawerPrimary || data.config.principalName,
      withdrawerPrimaryRole: existing?.withdrawerPrimaryRole || 'នាយកសាលា',
      withdrawerSecondary: bwRequesterName.trim() || data.config.cashierName || 'ធន់ លាប',
      withdrawerSecondaryRole: bwRequesterRole.trim() || 'ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ',
      purpose: bwPurpose.trim(),
      items: valid.length > 0 ? valid : [{ accountCode: '60028', description: bwPurpose.trim(), amountRiels: total }],
      totalAmountRiels: total,
      amountInWords: bwAmountWords.trim() || numberToKhmerWords(total),
      recipientTitle: bwRecipientTitle.trim() || `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`,
      approverRole: bwApproverRole.trim() || 'ប្រធាន គ.ម.ស',
      placeName: orgInfo.placeShort || 'ស្រែណូយ',
      status: existing?.status || 'PENDING',
      syncedToLedger: existing?.syncedToLedger ?? false,
      approvedBy: existing?.approvedBy,
      approvedAt: existing?.approvedAt,
      createdBy: existing?.createdBy || user.nameKh,
      createdAt: existing?.createdAt || getTodayYmdLocal(),
    };
  };

  const handleCreateBankWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bwPurpose.trim() || bwTotalAmount <= 0) {
      notify('សូមបំពេញគោលបំណង និងចំនួនទឹកប្រាក់ត្រូវដកឱ្យធំជាង ០!', 'error');
      return;
    }
    const existing = editingWithdrawalId
      ? data.bankWithdrawals.find((w) => w.id === editingWithdrawalId)
      : undefined;
    const wd = buildWithdrawalFromForm(existing);
    const nextList = existing
      ? data.bankWithdrawals.map((w) => (w.id === existing.id ? wd : w))
      : [wd, ...data.bankWithdrawals];
    await saveFinanceData(
      { ...data, bankWithdrawals: nextList },
      existing
        ? 'បានកែប្រែពាក្យស្នើសុំដកប្រាក់ពីធនាគារជោគជ័យ!'
        : 'បានបង្កើតពាក្យស្នើសុំដកប្រាក់ពីធនាគារជោគជ័យ!'
    );
    resetWithdrawalForm();
  };

  const handleEditBankWithdrawal = (wd: FinanceBankWithdrawal) => {
    setEditingWithdrawalId(wd.id);
    setBwLevel(wd.schoolLevel);
    setBwQuarter(wd.quarter);
    setBwRequestDate(wd.requestDate || getTodayYmdLocal());
    setBwCheque(wd.chequeOrSlipNo || '');
    setBwBankName(wd.bankName || data.config.bankName);
    setBwBankManual(true);
    setBwAccountNo(wd.accountNo || '');
    setBwAccountManual(true);
    setBwRequesterName(wd.withdrawerSecondary || data.config.cashierName || 'ធន់ លាប');
    setBwRequesterRole(wd.withdrawerSecondaryRole || 'ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ');
    setBwRecipientTitle(wd.recipientTitle || `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setBwApproverRole(wd.approverRole || 'ប្រធាន គ.ម.ស');
    setBwPurpose(wd.purpose || '');
    setBwItems(
      wd.items && wd.items.length > 0
        ? wd.items.map((it) => ({ ...it }))
        : [{ accountCode: '60028', description: wd.purpose || '', amountRiels: wd.totalAmountRiels || 0 }]
    );
    setBwAmountWords(wd.amountInWords || numberToKhmerWords(wd.totalAmountRiels));
    setBwWordsManual(Boolean(wd.amountInWords));
    setBwLunarDate(wd.lunarDate || '');
    setBwSolarDate(wd.solarDate || '');
    setBwDatesManual(true);
    notify('បានផ្ទុកទិន្នន័យពាក្យស្នើសុំដកប្រាក់ចូលទម្រង់កែប្រែ!', 'info');
  };

  const handleDeleteBankWithdrawal = async (wd: FinanceBankWithdrawal) => {
    const ok = await confirmAction(
      `លុបពាក្យស្នើសុំដកប្រាក់ (${formatRiels(wd.totalAmountRiels)} · សែក ${wd.chequeOrSlipNo || '-'}) ចេញពីបញ្ជី?`,
      'បញ្ជាក់ការលុបពាក្យស្នើសុំដកប្រាក់',
      true
    );
    if (!ok) return;
    if (editingWithdrawalId === wd.id) resetWithdrawalForm();
    await saveFinanceData(
      { ...data, bankWithdrawals: data.bankWithdrawals.filter((w) => w.id !== wd.id) },
      'បានលុបពាក្យស្នើសុំដកប្រាក់រួចរាល់!'
    );
  };

  const handleMarkWithdrawnAndSync = async (wd: FinanceBankWithdrawal) => {
    const bankCount = data.ledgerEntries.filter((x) => x.bookType === 'BANK').length;
    const cashCount = data.ledgerEntries.filter((x) => x.bookType === 'CASH').length;
    const bankEntry: FinanceLedgerEntry = {
      id: `LG-WD-B-${Date.now()}`,
      bookType: 'BANK',
      entryDate: getTodayYmdLocal(),
      voucherNo: `PV-B-${String(bankCount + 1).padStart(3, '0')}`,
      schoolLevel: wd.schoolLevel,
      quarter: wd.quarter,
      accountCode: wd.items[0]?.accountCode || '6001',
      description: `ដកប្រាក់ពីធនាគារចូលបេឡាសាច់ប្រាក់ (${wd.chequeOrSlipNo}) — ${wd.purpose}`,
      counterparty: data.config.cashierName,
      incomeRiels: 0,
      expenseRiels: wd.totalAmountRiels,
      invoiceRef: wd.chequeOrSlipNo,
      createdBy: user.nameKh,
    };
    const cashEntry: FinanceLedgerEntry = {
      id: `LG-WD-C-${Date.now() + 1}`,
      bookType: 'CASH',
      entryDate: getTodayYmdLocal(),
      voucherNo: `RV-C-${String(cashCount + 1).padStart(3, '0')}`,
      schoolLevel: wd.schoolLevel,
      quarter: wd.quarter,
      accountCode: wd.items[0]?.accountCode || '6001',
      description: `ទទួលសាច់ប្រាក់ដកពីធនាគារ (${wd.chequeOrSlipNo})`,
      counterparty: wd.bankName,
      incomeRiels: wd.totalAmountRiels,
      expenseRiels: 0,
      invoiceRef: wd.chequeOrSlipNo,
      createdBy: user.nameKh,
    };
    await saveFinanceData(
      {
        ...data,
        bankWithdrawals: data.bankWithdrawals.map((x) =>
          x.id === wd.id
            ? { ...x, status: 'WITHDRAWN', syncedToLedger: true, approvedBy: user.nameKh, approvedAt: getTodayYmdLocal() }
            : x
        ),
        ledgerEntries: [...data.ledgerEntries, bankEntry, cashEntry],
      },
      'បានបញ្ជាក់ការដកប្រាក់ និងកត់ត្រាចូលសៀវភៅធនាគារ & សៀវភៅសាច់ប្រាក់ដោយស្វ័យប្រវត្តិ!'
    );
  };

  // ---------------- TAB 4: TEACHER BUDGET REQUEST (shared TeacherBudgetRequestPanel) ----------------

  const TABS: Array<{
    id: FinanceSubTab;
    label: string;
    desc: string;
    colorKey: string;
    icon: React.ComponentType<{ className?: string }>;
    adminOnly?: boolean;
  }> = [
    {
      id: 'plan',
      label: 'ផែនការចំណាយត្រីមាស',
      desc: 'រៀបចំផែនការថវិកា SOF តាមកម្រិតវិទ្យាល័យ និងអនុវិទ្យាល័យ',
      colorKey: 'blue',
      icon: ClipboardList,
      adminOnly: true,
    },
    {
      id: 'cash_schedule',
      label: 'តារាងដាក់-ដកសាច់ប្រាក់',
      desc: 'តាមដានកាលវិភាគទទួលថវិកាចូល និងដកសាច់ប្រាក់តាមដំណាក់កាល',
      colorKey: 'cyan',
      icon: ArrowDownToLine,
      adminOnly: true,
    },
    {
      id: 'notices',
      label: 'ជូនដំណឹងថវិកាចូល',
      desc: 'បង្កើត និងបោះពុម្ពសេចក្ដីជូនដំណឹងថវិកាចូលគណនីសាលា',
      colorKey: 'amber',
      icon: Megaphone,
    },
    {
      id: 'bank_withdrawal',
      label: 'ដកប្រាក់ធនាគារ',
      desc: 'រៀបចំពាក្យស្នើសុំដកប្រាក់ពីធនាគារ និងកត់ចូលសៀវភៅស្វ័យប្រវត្តិ',
      colorKey: 'indigo',
      icon: Landmark,
      adminOnly: true,
    },
    {
      id: 'teacher_request',
      label: 'ស្នើសុំថវិកាគ្រូ',
      desc: 'ដាក់ពាក្យស្នើសុំថវិកាសកម្មភាពបង្រៀន និងតាមដានការអនុម័ត',
      colorKey: 'violet',
      icon: HandCoins,
    },
    {
      id: 'cash_count',
      label: 'តារាងរាប់សាច់ប្រាក់',
      desc: 'រាប់សាច់ប្រាក់តាមប្រភេទក្រដាសប្រាក់ និងបោះពុម្ពកំណត់ហេតុ',
      colorKey: 'teal',
      icon: Banknote,
      adminOnly: true,
    },
    {
      id: 'procurement',
      label: 'គ្រោងទិញ · ស្នើសុំ · បែងចែកសម្ភារៈ',
      desc: 'ស្នើសុំសម្ភារៈ កត់ត្រាការទិញ និងបែងចែកដល់គ្រូប្រើប្រាស់',
      colorKey: 'emerald',
      icon: Package,
    },
    {
      id: 'ledger',
      label: 'សៀវភៅសាច់ប្រាក់ & ធនាគារ',
      desc: 'កត់ត្រាចំណូល-ចំណាយ និងបោះពុម្ពបង្កាន់ដៃទទួល-ចំណាយ',
      colorKey: 'fuchsia',
      icon: BookOpen,
      adminOnly: true,
    },
    {
      id: 'reports',
      label: 'របាយការណ៍ MEF/MoEYS',
      desc: 'សំយោគរបាយការណ៍ប្រចាំខែ ត្រីមាស និងប្រចាំឆ្នាំ MEF/MoEYS',
      colorKey: 'rose',
      icon: FileBarChart2,
      adminOnly: true,
    },
  ];

  const handleGenerateNoticeFromSchedule = (row: FinanceCashScheduleRow) => {
    const q = row.quarter || 'Q1';
    const amt = Number(row.amountRiels) || 0;
    const ymd = row.depositDate || getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    setEditingNoticeId(null);
    setBnQuarter(q);
    setBnLevel('COMBINED');
    setBnSource('SIG_SUPPORT');
    setBnTransferDate(ymd);
    setBnRef(row.refNo || '');
    setBnHsAmount(String(amt));
    setBnLsAmount('0');
    setBnWordsManual(false);
    setBnAmountWords(numberToKhmerWords(amt));
    setBnPurpose(row.fundType || row.stageName);
    setBnDatesManual(false);
    setBnLunarDate(kh.lunarLine);
    setBnSolarDate(kh.solarLine);
    setSubTab('notices');
    notify(`បានបំពេញទិន្នន័យពី "${row.stageName}" ចូលទម្រង់សេចក្ដីជូនដំណឹង!`, 'info');
  };

  const handleGenerateWithdrawalFromSchedule = (row: FinanceCashScheduleRow) => {
    const q = row.quarter || 'Q1';
    const amt = Number(row.amountRiels) || 0;
    const reqYmd = row.withdrawDate || row.depositDate || getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(reqYmd), orgInfo.placeShort || 'ស្រែណូយ');
    const lvl: 'HIGH_SCHOOL' | 'LOWER_SECONDARY' =
      row.schoolLevel === 'LOWER_SECONDARY' ? 'LOWER_SECONDARY' : 'HIGH_SCHOOL';
    setEditingWithdrawalId(null);
    setBwQuarter(q);
    setBwLevel(lvl);
    setBwRequestDate(reqYmd);
    setBwDatesManual(false);
    setBwLunarDate(kh.lunarLine);
    setBwSolarDate(kh.solarLine);
    setBwBankName(data.config.bankName);
    setBwBankManual(false);
    setBwAccountNo(lvl === 'HIGH_SCHOOL' ? data.config.highSchoolAccountNo : data.config.lowerSecondaryAccountNo);
    setBwAccountManual(false);
    setBwRequesterName(row.withdrawerName || data.config.cashierName || 'ធន់ លាប');
    setBwRequesterRole(
      row.withdrawerRole ? (row.withdrawerRole.startsWith('ជា') ? row.withdrawerRole : `ជា${row.withdrawerRole}`) : 'ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ'
    );
    setBwCheque(row.refNo || '');
    setBwPurpose(row.fundType || row.stageName);
    setBwItems([
      {
        accountCode: '60028',
        description: row.fundType || row.stageName,
        amountRiels: amt,
      },
    ]);
    setBwWordsManual(false);
    setBwAmountWords(numberToKhmerWords(amt));
    setSubTab('bank_withdrawal');
    notify(`បានបំពេញទិន្នន័យពី "${row.stageName}" ចូលពាក្យស្នើសុំដកប្រាក់!`, 'info');
  };

  const visibleTabs = TABS.filter((t) => !t.adminOnly || canManageFinance);
  const pendingTeacherReqCount = data.teacherRequests.filter((r) => r.status === 'PENDING').length;
  const financeLauncherItems: LauncherItem[] = visibleTabs.map((t) => ({
    id: t.id,
    label: t.label,
    desc: t.desc,
    icon: t.icon,
    colorKey: t.colorKey,
    badge:
      t.id === 'teacher_request' && pendingTeacherReqCount > 0
        ? `${toKhmerNum(pendingTeacherReqCount)} រង់ចាំ`
        : undefined,
  }));
  const activeFinanceLabel =
    visibleTabs.find((t) => t.id === subTab)?.label || 'គណនេយ្យ និងហិរញ្ញវត្ថុ';

  const financeHeaderActions = (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void loadFinanceData()} disabled={loading} className={BTN_SECONDARY}>
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        ធ្វើថ្មី
      </button>
      {canManageFinance && (
        <button
          type="button"
          onClick={() => {
            setConfigDraft(data.config);
            setConfigOpen(true);
          }}
          className={BTN_SECONDARY}
        >
          <Settings className="w-3.5 h-3.5" />
          កំណត់គណនី & គណៈកម្មការ
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-5 pb-12">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ការគ្រប់គ្រងគណនេយ្យ និងហិរញ្ញវត្ថុសាលារៀន (MEF · MoEYS)"
          subtitle={`${orgInfo.orgName} · ឆ្នាំថវិកា ${toKhmerNum(data.fiscalYear)} · ${data.config.bankName}`}
          headerIcon={<Landmark className="w-6 h-6" />}
          headerColorKey="emerald"
          items={financeLauncherItems}
          topRightExtra={financeHeaderActions}
          onSelect={(id) => {
            setSubTab(id as FinanceSubTab);
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="គណនេយ្យ & ហិរញ្ញវត្ថុ"
            activeLabel={activeFinanceLabel}
            rightExtra={financeHeaderActions}
          />

          {/* Compact Filter & KPI Bar */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'COMBINED', label: 'សរុបរួមទាំងពីរកម្រិត' },
                    { id: 'HIGH_SCHOOL', label: 'វិទ្យាល័យ (ថ្នាក់ទី១០–១២)' },
                    { id: 'LOWER_SECONDARY', label: 'អនុវិទ្យាល័យ (ថ្នាក់ទី៧–៩)' },
                  ] as const
                ).map((lv) => (
                  <button
                    key={lv.id}
                    type="button"
                    onClick={() => setLevelFilter(lv.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      levelFilter === lv.id
                        ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {lv.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap">ត្រីមាស៖</span>
                <select
                  value={quarterFilter}
                  onChange={(e) => setQuarterFilter(e.target.value as FinanceQuarter | 'ALL')}
                  className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                >
                  <option value="ALL">គ្រប់ត្រីមាស (ប្រចាំឆ្នាំ)</option>
                  {FINANCE_QUARTERS.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label} ({q.months})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  ផែនការថវិកា ({getSchoolLevelShort(levelFilter)})
                </div>
                <div className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {formatRiels(kpis.plannedTotal)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  វិទ្យាល័យ {formatRiels(kpis.hsPlanned)} · អនុ. {formatRiels(kpis.lsPlanned)}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">សមតុល្យក្នុងគណនីធនាគារ</div>
                <div className="text-base font-bold text-blue-700 dark:text-blue-400 tabular-nums mt-0.5">
                  {formatRiels(kpis.bankBalance)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {data.config.highSchoolAccountNo}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">សមតុល្យសាច់ប្រាក់ក្នុងបេឡា</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                  {formatRiels(kpis.cashBalance)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  តាមសៀវភៅសាច់ប្រាក់សាលា
                </div>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">ចំណាយជាក់ស្ដែងសរុប</div>
                <div className="text-base font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                  {formatRiels(kpis.actualSpent)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  អនុវត្តបាន {kpis.plannedTotal > 0 ? toKhmerNum(((kpis.actualSpent / kpis.plannedTotal) * 100).toFixed(1)) : '០'}% · សំណើគ្រូរង់ចាំ {toKhmerNum(pendingTeacherReqCount)}
                </div>
              </div>
            </div>
          </div>

      {/* ===================================================================== */}
      {/* TAB 1: QUARTERLY BUDGET & EXPENDITURE PLAN BY SCHOOL LEVEL            */}
      {/* ===================================================================== */}
      {subTab === 'plan' && canManageFinance && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                ផែនការចំណាយថវិកាដំណើរការសាលារៀនតាមត្រីមាស (SOF)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                បែងចែកច្បាស់លាស់រវាងកម្រិតវិទ្យាល័យ (ថ្នាក់ទី១០–១២) និងកម្រិតអនុវិទ្យាល័យ (ថ្នាក់ទី៧–៩) តាមអនុគណនី MEF/MoEYS
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setPreviewDoc({
                    title: 'ផែនការចំណាយលម្អិតថវិកាតាមត្រីមាស',
                    bodyHtml: buildQuarterlyPlanHtml(data.budgetLines, orgInfo, data.config, levelFilter),
                    pdfFilename: `ផែនការចំណាយត្រីមាស_${data.config.fiscalYear}_${levelFilter}.pdf`,
                    landscape: true,
                  })
                }
                className={BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" />
                មើលទម្រង់ផ្លូវការ
              </button>
              <button
                type="button"
                onClick={() => printQuarterlyBudgetPlan(data.budgetLines, orgInfo, data.config, levelFilter)}
                className={BTN_SECONDARY}
              >
                <Printer className="w-3.5 h-3.5" />
                បោះពុម្ព A4
              </button>
              <button
                type="button"
                onClick={async () => {
                  await exportQuarterlyBudgetPlanPdf(data.budgetLines, orgInfo, data.config, levelFilter);
                  notify('បានទាញយក PDF ផែនការចំណាយប្រចាំត្រីមាស!', 'success');
                }}
                className={BTN_PRIMARY}
              >
                <Download className="w-3.5 h-3.5" />
                ទាញយក PDF
              </button>
            </div>
          </div>

          <form
            onSubmit={handleAddBudgetLine}
            className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
              បន្ថែមខ្ទង់ផែនការចំណាយថ្មីតាមត្រីមាស
            </div>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <select value={blLevel} onChange={(e) => setBlLevel(e.target.value as any)} className={INPUT_CLS}>
                <option value="HIGH_SCHOOL">កម្រិតវិទ្យាល័យ (១០–១២)</option>
                <option value="LOWER_SECONDARY">អនុ.ក្នុងវិទ្យាល័យ (៧–៩)</option>
              </select>
              <select
                value={blActivityCode}
                onChange={(e) => {
                  const code = e.target.value;
                  setBlActivityCode(code);
                  const found = PLAN_MATRIX_ACTIVITIES.find((a) => a.activityCode === code);
                  if (found) {
                    setBlAccount(found.accountCode);
                    setBlActivity(found.title);
                  }
                }}
                className={INPUT_CLS}
              >
                {PLAN_MATRIX_ACTIVITIES.map((a) => (
                  <option key={a.activityCode} value={a.activityCode}>
                    កូដ {toKhmerNum(a.activityCode)} ({toKhmerNum(a.accountCode)})
                  </option>
                ))}
                <option value="">កូដផ្ទាល់ខ្លួន</option>
              </select>
              <select
                value={blAccount}
                onChange={(e) => setBlAccount(e.target.value)}
                className={`${INPUT_CLS} md:col-span-2`}
              >
                {MEF_ACCOUNT_CODES.map((a) => (
                  <option key={a.accountCode} value={a.accountCode}>
                    អនុគណនី {toKhmerNum(a.accountCode)} — {a.accountName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="បរិយាយសកម្មភាពចំណាយ *"
                value={blActivity}
                onChange={(e) => setBlActivity(e.target.value)}
                className={`${INPUT_CLS} md:col-span-2`}
              />
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">ត្រីមាសទី ១ (៛)</label>
                <input type="number" min={0} value={blQ1} onChange={(e) => setBlQ1(e.target.value)} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">ត្រីមាសទី ២ (៛)</label>
                <input type="number" min={0} value={blQ2} onChange={(e) => setBlQ2(e.target.value)} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">ត្រីមាសទី ៣ (៛)</label>
                <input type="number" min={0} value={blQ3} onChange={(e) => setBlQ3(e.target.value)} className={INPUT_CLS} />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 mb-0.5">ត្រីមាសទី ៤ (៛)</label>
                <input type="number" min={0} value={blQ4} onChange={(e) => setBlQ4(e.target.value)} className={INPUT_CLS} />
              </div>
              <div className="col-span-2 flex items-end">
                <button type="submit" disabled={saving} className={`${BTN_PRIMARY} w-full`}>
                  <Plus className="w-3.5 h-3.5" />
                  បន្ថែមខ្ទង់ ({formatRiels((Number(blQ1) || 0) + (Number(blQ2) || 0) + (Number(blQ3) || 0) + (Number(blQ4) || 0))})
                </button>
              </div>
            </div>
          </form>

          {/* Official 3-Tier Quarterly Matrix View */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-4">
            <div className="text-center font-bold text-sm text-slate-900 dark:text-slate-100">
              ផែនការចំណាយលម្អិតថវិកាតាមត្រីមាសរបស់សាលារៀនឆ្នាំ{toKhmerNum(data.fiscalYear)}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse border border-slate-300 dark:border-slate-700">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100">
                    <th rowSpan={3} className="border border-slate-300 dark:border-slate-700 px-2 py-2 text-center min-w-[110px]">
                      លេខកូដ និងអនុគណនី
                    </th>
                    <th colSpan={6} className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-bold">
                      ថវិកាឆមាសទី ១
                    </th>
                    <th colSpan={6} className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-bold">
                      ថវិកាឆមាសទី ២
                    </th>
                  </tr>
                  <tr className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    <th colSpan={3} className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-center">
                      <div>ថវិកាត្រីមាសទី ១</div>
                      <div className="text-[10px] font-normal text-slate-500">(មករា – មីនា)</div>
                    </th>
                    <th colSpan={3} className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-center">
                      <div>ថវិកាត្រីមាសទី ២</div>
                      <div className="text-[10px] font-normal text-slate-500">(មេសា – មិថុនា)</div>
                    </th>
                    <th colSpan={3} className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-center">
                      <div>ថវិកាត្រីមាសទី ៣</div>
                      <div className="text-[10px] font-normal text-slate-500">(កក្កដា – កញ្ញា)</div>
                    </th>
                    <th colSpan={3} className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 text-center">
                      <div>ថវិកាត្រីមាសទី ៤</div>
                      <div className="text-[10px] font-normal text-slate-500">(តុលា – ធ្នូ)</div>
                    </th>
                  </tr>
                  <tr className="text-[10px] text-slate-900 dark:text-slate-100">
                    {[0, 1, 2, 3].map((qIdx) => (
                      <React.Fragment key={qIdx}>
                        <th className="border border-slate-300 dark:border-slate-700 bg-orange-50 dark:bg-orange-950/30 px-1.5 py-1 text-center whitespace-nowrap">
                          វិទ្យាល័យ
                        </th>
                        <th className="border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-center whitespace-nowrap">
                          អនុ.ក្នុងវិទ្យាល័យ
                        </th>
                        <th className="border border-slate-300 dark:border-slate-700 bg-emerald-50 dark:bg-emerald-950/30 px-1.5 py-1 text-center whitespace-nowrap">
                          សរុប
                        </th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrixRows.map((r) => (
                    <tr key={r.key} className="text-slate-900 dark:text-slate-100">
                      <td
                        className={`border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center font-bold whitespace-nowrap tabular-nums ${
                          r.highlightYellow
                            ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-950 dark:text-amber-100'
                            : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                        }`}
                      >
                        {r.labelKh}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q1Hs > 0 ? formatRielsNumLatin(r.q1Hs) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q1Ls > 0 ? formatRielsNumLatin(r.q1Ls) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums font-bold bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                        {r.q1Tot > 0 ? formatRielsNumLatin(r.q1Tot) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q2Hs > 0 ? formatRielsNumLatin(r.q2Hs) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q2Ls > 0 ? formatRielsNumLatin(r.q2Ls) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums font-bold bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                        {r.q2Tot > 0 ? formatRielsNumLatin(r.q2Tot) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q3Hs > 0 ? formatRielsNumLatin(r.q3Hs) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q3Ls > 0 ? formatRielsNumLatin(r.q3Ls) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums font-bold bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                        {r.q3Tot > 0 ? formatRielsNumLatin(r.q3Tot) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q4Hs > 0 ? formatRielsNumLatin(r.q4Hs) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">
                        {r.q4Ls > 0 ? formatRielsNumLatin(r.q4Ls) : '-'}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums font-bold bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                        {r.q4Tot > 0 ? formatRielsNumLatin(r.q4Tot) : '-'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-indigo-50 dark:bg-indigo-950/40 font-bold text-slate-900 dark:text-slate-100">
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center">សរុបរួម</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q1Hs)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q1Ls)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q1Tot)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q2Hs)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q2Ls)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q2Tot)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q3Hs)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q3Ls)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q3Tot)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q4Hs)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q4Ls)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 text-right tabular-nums">{formatRielsNumLatin(matrixTotals.q4Tot)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Bottom 3-column summary table matching Screenshot 8 */}
            <div className="max-w-lg">
              <table className="w-full text-xs border-collapse border border-slate-700 dark:border-slate-600">
                <tbody>
                  <tr>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 font-bold">ថវិកាប្រចាំឆ្នាំសរុប</td>
                    <td className="border-2 border-emerald-700 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q1Tot + matrixTotals.q2Tot + matrixTotals.q3Tot + matrixTotals.q4Tot)}
                    </td>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q1Tot + matrixTotals.q2Tot + matrixTotals.q3Tot + matrixTotals.q4Tot)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 font-bold">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី១</td>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q1Tot)}
                    </td>
                    <td rowSpan={2} className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-center font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q1Tot + matrixTotals.q2Tot)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 font-bold">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី២</td>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q2Tot)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 font-bold">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី៣</td>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q3Tot)}
                    </td>
                    <td rowSpan={2} className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-center font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q3Tot + matrixTotals.q4Tot)}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 font-bold">ថវិកាសម្រាប់ចំណាយក្នុងត្រីមាសទី៤</td>
                    <td className="border border-slate-700 dark:border-slate-600 px-3 py-1.5 text-right font-bold tabular-nums">
                      {formatRielsNumLatin(matrixTotals.q4Tot)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                បញ្ជីខ្ទង់ចំណាយលម្អិត ({toKhmerNum(filteredBudgetLines.length)} ជួរ)
              </span>
              <button
                type="button"
                onClick={() => setShowDetailedBudgetLines((v) => !v)}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                {showDetailedBudgetLines ? 'បង្រួមបញ្ជីលម្អិត' : 'ពង្រីកបញ្ជីលម្អិត'}
              </button>
            </div>
            {showDetailedBudgetLines && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                      <th className="py-2.5 px-3 text-center w-10">ល.រ</th>
                      <th className="py-2.5 px-3 text-left">កម្រិតសាលា</th>
                      <th className="py-2.5 px-3 text-center">លេខកូដ · អនុគណនី</th>
                      <th className="py-2.5 px-3 text-left">បរិយាយមុខចំណាយ និងសកម្មភាព</th>
                      <th className="py-2.5 px-3 text-right">ត្រីមាស ១</th>
                      <th className="py-2.5 px-3 text-right">ត្រីមាស ២</th>
                      <th className="py-2.5 px-3 text-right">ត្រីមាស ៣</th>
                      <th className="py-2.5 px-3 text-right">ត្រីមាស ៤</th>
                      <th className="py-2.5 px-3 text-right">សរុបឆ្នាំ</th>
                      <th className="py-2.5 px-2 w-9"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredBudgetLines.map((l, idx) => {
                      const rowTot = l.q1Amount + l.q2Amount + l.q3Amount + l.q4Amount;
                      return (
                        <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{toKhmerNum(idx + 1)}</td>
                          <td className="py-2 px-3 font-semibold whitespace-nowrap text-slate-800 dark:text-slate-200">
                            {getSchoolLevelShort(l.schoolLevel)}
                          </td>
                          <td className="py-2 px-3 text-center font-mono font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                            {l.activityCode ? `${toKhmerNum(l.activityCode)} (${toKhmerNum(l.accountCode)})` : toKhmerNum(l.accountCode)}
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{l.accountName}</div>
                            <div className="text-[11px] text-slate-500">{l.activityDesc}</div>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatRiels(l.q1Amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatRiels(l.q2Amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatRiels(l.q3Amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{formatRiels(l.q4Amount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-blue-700 dark:text-blue-400">
                            {formatRiels(rowTot)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await confirmAction('តើអ្នកពិតជាចង់លុបខ្ទង់ផែនការចំណាយនេះមែនទេ?', 'លុបខ្ទង់ផែនការ', true);
                                if (!ok) return;
                                await saveFinanceData(
                                  { ...data, budgetLines: data.budgetLines.filter((x) => x.id !== l.id) },
                                  'បានលុបខ្ទង់ផែនការចំណាយ!'
                                );
                              }}
                              className="p-1 text-slate-400 hover:text-red-600"
                              title="លុប"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-50 dark:bg-slate-800/70 font-bold">
                      <td colSpan={4} className="py-2.5 px-3 text-right">
                        សរុបរួមផែនការចំណាយតាមត្រីមាស (រៀល)
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatRiels(filteredBudgetLines.reduce((s, l) => s + l.q1Amount, 0))}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatRiels(filteredBudgetLines.reduce((s, l) => s + l.q2Amount, 0))}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatRiels(filteredBudgetLines.reduce((s, l) => s + l.q3Amount, 0))}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {formatRiels(filteredBudgetLines.reduce((s, l) => s + l.q4Amount, 0))}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-blue-700 dark:text-blue-400">
                        {formatRiels(
                          filteredBudgetLines.reduce((s, l) => s + l.q1Amount + l.q2Amount + l.q3Amount + l.q4Amount, 0)
                        )}
                      </td>
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1B: CASH DEPOSIT & WITHDRAWAL SCHEDULE (តារាងដាក់ និងដកសាច់ប្រាក់) */}
      {/* ===================================================================== */}
      {subTab === 'cash_schedule' && canManageFinance && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                សូមបញ្ចូលទិន្នន័យ ដាក់ និងដកសាច់ប្រាក់ឱ្យបានត្រឹមត្រូវ
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                តារាងមេតាមដានការផ្ទេរចូល និងដកប្រាក់តាមដំណាក់កាល/មូលនិធិ ({toKhmerNum(scheduleDraft.length)} ជួរ) — ចុចប៊ូតុង សជណ ឬ សុំដក ដើម្បីបង្កើតលិខិតរដ្ឋបាលភ្លាមៗ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={handleAddScheduleRow} className={BTN_SECONDARY}>
                <Plus className="w-3.5 h-3.5" />
                បន្ថែមជួរ
              </button>
              {scheduleDraft.length > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleClearAllScheduleRows()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-700 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  លុបទាំងអស់
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setPreviewDoc({
                    title: 'តារាងតាមដានការដាក់ និងដកសាច់ប្រាក់',
                    bodyHtml: buildCashScheduleHtml(scheduleDraft, orgInfo, data.config),
                    pdfFilename: `តារាងដាក់_ដកសាច់ប្រាក់_${data.config.fiscalYear}.pdf`,
                    landscape: true,
                  })
                }
                className={BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" />
                មើលទម្រង់ផ្លូវការ
              </button>
              <button
                type="button"
                onClick={() => printCashSchedule(scheduleDraft, orgInfo, data.config)}
                className={BTN_SECONDARY}
              >
                <Printer className="w-3.5 h-3.5" />
                បោះពុម្ព A4
              </button>
              <button
                type="button"
                onClick={async () => {
                  await exportCashSchedulePdf(scheduleDraft, orgInfo, data.config);
                  notify('បានទាញយក PDF តារាងដាក់-ដកសាច់ប្រាក់!', 'success');
                }}
                className={BTN_SECONDARY}
              >
                <Download className="w-3.5 h-3.5" />
                PDF
              </button>
              <button
                type="button"
                disabled={saving || !scheduleDirty}
                onClick={() => void handleSaveSchedule()}
                className={BTN_PRIMARY}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {scheduleDirty ? 'រក្សាទុកតារាង *' : 'បានរក្សាទុក'}
              </button>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr className="bg-slate-800 dark:bg-slate-950 text-white">
                  <th className="border border-slate-700 px-2 py-2 text-center w-14">លេខកូដ</th>
                  <th className="border border-slate-700 px-2 py-2 text-left min-w-[165px]">ឈ្មោះដំណាក់កាល/មូលនិធិ</th>
                  <th className="border border-slate-700 px-2 py-2 text-left min-w-[215px]">ប្រភេទមូលនិធិ / ចំណាយ</th>
                  <th className="border border-slate-700 px-2 py-2 text-center whitespace-nowrap">កាលបរិច្ឆេទដាក់ប្រាក់</th>
                  <th className="border border-slate-700 px-2 py-2 text-center whitespace-nowrap">កាលបរិច្ឆេទដកប្រាក់</th>
                  <th className="border border-slate-700 px-2 py-2 text-center min-w-[95px]">ឈ្មោះអ្នកដកថវិកា</th>
                  <th className="border border-slate-700 px-2 py-2 text-center min-w-[80px]">តួនាទី</th>
                  <th className="border border-slate-700 px-2 py-2 text-center min-w-[130px]">លេខយោង</th>
                  <th className="border border-slate-700 px-2 py-2 text-right min-w-[110px]">ចំនួនទឹកប្រាក់ (៛)</th>
                  <th className="border border-slate-700 px-2 py-2 text-center whitespace-nowrap">បង្កើតលិខិត</th>
                </tr>
              </thead>
              <tbody>
                {scheduleDraft.map((row, idx) => {
                  const updateRow = (patch: Partial<FinanceCashScheduleRow>) => {
                    setScheduleDraft((prev) => prev.map((x) => (x.id === row.id ? { ...x, ...patch } : x)));
                    setScheduleDirty(true);
                  };
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="border border-slate-200 dark:border-slate-700 p-1 text-center">
                        <input
                          type="number"
                          value={row.code}
                          onChange={(e) => updateRow({ code: Number(e.target.value) || idx + 1 })}
                          className="w-11 px-1 py-1 text-center text-[11px] font-semibold bg-transparent border border-transparent focus:border-blue-500 rounded tabular-nums"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1 bg-amber-50/90 dark:bg-amber-950/30 text-slate-900 dark:text-amber-100 font-semibold">
                        <input
                          type="text"
                          value={row.stageName}
                          onChange={(e) => updateRow({ stageName: e.target.value })}
                          className="w-full px-1.5 py-1 text-[11px] font-semibold bg-transparent text-slate-900 dark:text-amber-100 focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="text"
                          value={row.fundType}
                          onChange={(e) => updateRow({ fundType: e.target.value })}
                          className="w-full px-1.5 py-1 text-[11px] bg-transparent focus:outline-none focus:ring-1 focus:ring-blue-500 rounded"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="date"
                          value={row.depositDate}
                          onChange={(e) => updateRow({ depositDate: e.target.value })}
                          className="px-1 py-1 text-[11px] bg-transparent focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="date"
                          value={row.withdrawDate}
                          onChange={(e) => updateRow({ withdrawDate: e.target.value })}
                          className="px-1 py-1 text-[11px] bg-transparent focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="text"
                          value={row.withdrawerName}
                          onChange={(e) => updateRow({ withdrawerName: e.target.value })}
                          className="w-full px-1.5 py-1 text-[11px] text-center bg-transparent focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="text"
                          value={row.withdrawerRole}
                          onChange={(e) => updateRow({ withdrawerRole: e.target.value })}
                          className="w-full px-1.5 py-1 text-[11px] text-center bg-transparent focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1">
                        <input
                          type="text"
                          value={row.refNo}
                          onChange={(e) => updateRow({ refNo: e.target.value })}
                          className="w-full px-1.5 py-1 text-[11px] text-center font-mono bg-transparent focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1 bg-blue-50/80 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200 font-bold">
                        <input
                          type="number"
                          min={0}
                          value={row.amountRiels}
                          onChange={(e) => updateRow({ amountRiels: Math.max(0, Number(e.target.value) || 0) })}
                          className="w-full px-1.5 py-1 text-[11px] text-right font-bold tabular-nums bg-transparent text-blue-900 dark:text-blue-200 focus:outline-none"
                        />
                      </td>
                      <td className="border border-slate-200 dark:border-slate-700 p-1 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleGenerateNoticeFromSchedule(row)}
                            className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold hover:bg-emerald-100 whitespace-nowrap shrink-0"
                            title="បង្កើតសេចក្ដីជូនដំណឹងថវិកាចូល"
                          >
                            សជណ
                          </button>
                          <button
                            type="button"
                            onClick={() => handleGenerateWithdrawalFromSchedule(row)}
                            className="px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-semibold hover:bg-blue-100 whitespace-nowrap shrink-0"
                            title="បង្កើតពាក្យស្នើសុំដកប្រាក់ពីធនាគារ"
                          >
                            សុំដក
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleDeleteScheduleRow(row)}
                            className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-40"
                            title="លុបជួរ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {scheduleDraft.length === 0 && (
                  <tr>
                    <td
                      colSpan={10}
                      className="border border-slate-200 dark:border-slate-700 px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                    >
                      មិនទាន់មានទិន្នន័យ ដាក់ និងដកសាច់ប្រាក់ទេ — សូមចុច «បន្ថែមជួរ» ដើម្បីបញ្ចូលទិន្នន័យថ្មី។
                    </td>
                  </tr>
                )}
                <tr className="bg-slate-50 dark:bg-slate-800/70 font-bold text-slate-900 dark:text-slate-100">
                  <td colSpan={8} className="border border-slate-200 dark:border-slate-700 px-3 py-2 text-right">
                    សរុបទឹកប្រាក់តាមតារាង (រៀល)
                  </td>
                  <td className="border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-right tabular-nums text-blue-800 dark:text-blue-300">
                    {formatRiels(scheduleDraft.reduce((s, r) => s + (Number(r.amountRiels) || 0), 0))}
                  </td>
                  <td className="border border-slate-200 dark:border-slate-700" />
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: OFFICIAL BUDGET ARRIVAL NOTICE (សេចក្ដីជូនដំណឹងថវិកាចូល)     */}
      {/* ===================================================================== */}
      {subTab === 'notices' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {canManageFinance && (
            <form
              onSubmit={handleCreateBudgetNotice}
              className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {editingNoticeId
                      ? 'កែប្រែសេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀន'
                      : 'បង្កើតសេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀន'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    ទម្រង់ផ្លូវការ គ.ម.ស / SOF សម្រាប់បិទផ្សាយ និងបោះពុម្ព A4
                  </div>
                </div>
                {editingNoticeId && (
                  <button type="button" onClick={resetNoticeForm} className={BTN_SECONDARY}>
                    បោះបង់កែប្រែ
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    ថ្ងៃទទួលប្រាក់ក្នុងធនាគារ
                  </label>
                  <input
                    type="date"
                    value={bnTransferDate}
                    onChange={(e) => handleBnTransferDateChange(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    លេខលិខិត (ជម្រើស)
                  </label>
                  <input
                    type="text"
                    placeholder="ទុកទទេដើម្បីមិនបង្ហាញ"
                    value={bnDocNumber}
                    onChange={(e) => setBnDocNumber(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កម្រិតសាលា</label>
                  <select value={bnLevel} onChange={(e) => setBnLevel(e.target.value as any)} className={INPUT_CLS}>
                    <option value="COMBINED">រួមទាំងពីរកម្រិត</option>
                    <option value="HIGH_SCHOOL">វិទ្យាល័យ (១០–១២)</option>
                    <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ (៧–៩)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ត្រីមាស</label>
                  <select value={bnQuarter} onChange={(e) => setBnQuarter(e.target.value as any)} className={INPUT_CLS}>
                    {FINANCE_QUARTERS.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ប្រភពថវិកា</label>
                  <select value={bnSource} onChange={(e) => setBnSource(e.target.value as any)} className={INPUT_CLS}>
                    <option value="SIG_SUPPORT">ថវិកាដំណើរការសាលារៀន (SOF / SIG)</option>
                    <option value="SOB_STATE">ថវិកាដំណើរការសាលារៀន (SOF / ថវិការដ្ឋ)</option>
                    <option value="COMMUNITY_DONOR">ថវិកាសប្បុរសជន / សហគមន៍</option>
                    <option value="OTHER">ប្រភពស្របច្បាប់ផ្សេងៗ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">លេខយោងផ្ទេរប្រាក់ (ជម្រើស)</label>
                  <input type="text" placeholder="FT... / TR-..." value={bnRef} onChange={(e) => setBnRef(e.target.value)} className={INPUT_CLS} />
                </div>
                {bnLevel !== 'LOWER_SECONDARY' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {bnLevel === 'COMBINED' ? 'ចំនួនប្រាក់ (ឬចំណែកវិទ្យាល័យ)' : 'ចំនួនថវិកា (រៀល)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={bnHsAmount}
                      onChange={(e) => setBnHsAmount(e.target.value)}
                      className={`${INPUT_CLS} tabular-nums font-semibold`}
                    />
                  </div>
                )}
                {bnLevel !== 'HIGH_SCHOOL' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {bnLevel === 'COMBINED' ? 'ចំណែកអនុវិទ្យាល័យ (រៀល)' : 'ចំនួនថវិកា (រៀល)'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={bnLsAmount}
                      onChange={(e) => setBnLsAmount(e.target.value)}
                      className={`${INPUT_CLS} tabular-nums font-semibold`}
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    ចំនួនទឹកប្រាក់ជាអក្សរ (សរុប៖ <span className="text-blue-700 dark:text-blue-400 font-bold tabular-nums">{formatRielsNumLatin(bnTotalAmount)} រៀល</span>)
                  </label>
                  {bnWordsManual && (
                    <button
                      type="button"
                      onClick={() => {
                        setBnWordsManual(false);
                        setBnAmountWords(numberToKhmerWords(bnTotalAmount));
                      }}
                      className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      បង្កើតស្វ័យប្រវត្តិ
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={bnAmountWords}
                  onChange={(e) => {
                    setBnWordsManual(true);
                    setBnAmountWords(e.target.value);
                  }}
                  placeholder="ម្ភៃប្រាំពីរលាន ពីរយដប់មួយពាន់ ប្រាំរយ រៀលគត់"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  សម្រាប់៖ (គោលបំណងប្រើប្រាស់ថវិកា)
                </label>
                <textarea
                  rows={2}
                  value={bnPurpose}
                  onChange={(e) => setBnPurpose(e.target.value)}
                  placeholder="សម្រាប់ដំណើរការសាលារៀន(SOF) ឆមាសទី១ ឆ្នាំសិក្សា ..."
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      ថ្ងៃខែឆ្នាំចន្ទគតិ (លើហត្ថលេខា)
                    </label>
                    {bnDatesManual && (
                      <button
                        type="button"
                        onClick={() => {
                          setBnDatesManual(false);
                          const kh = getKhmerFormattedDates(
                            new Date(bnTransferDate || getTodayYmdLocal()),
                            orgInfo.placeShort || 'ស្រែណូយ'
                          );
                          setBnLunarDate(kh.lunarLine);
                          setBnSolarDate(kh.solarLine);
                        }}
                        className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        គណនាស្វ័យប្រវត្តិ
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={bnLunarDate}
                    onChange={(e) => {
                      setBnDatesManual(true);
                      setBnLunarDate(e.target.value);
                    }}
                    className={INPUT_CLS}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    ទីកន្លែង និងកាលបរិច្ឆេទសុរិយគតិ
                  </label>
                  <input
                    type="text"
                    value={bnSolarDate}
                    onChange={(e) => {
                      setBnDatesManual(true);
                      setBnSolarDate(e.target.value);
                    }}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    តួនាទីអ្នកចុះហត្ថលេខា
                  </label>
                  <input
                    type="text"
                    value={bnSignerRole}
                    onChange={(e) => setBnSignerRole(e.target.value)}
                    placeholder="ប្រធាន គ ម ស"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    ឈ្មោះអ្នកចុះហត្ថលេខា (ជម្រើស)
                  </label>
                  <input
                    type="text"
                    value={bnSignerName}
                    onChange={(e) => setBnSignerName(e.target.value)}
                    placeholder="ទុកទទេបើដាក់ត្រឹមតួនាទី"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={bnIncludeBankMeta}
                  onChange={(e) => setBnIncludeBankMeta(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>បង្ហាញឈ្មោះធនាគារ និងលេខគណនីក្នុងខ្លឹមសារលិខិត</span>
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const draftNotice = buildNoticeFromForm();
                    setPreviewDoc({
                      title: 'សេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀន',
                      bodyHtml: buildBudgetArrivalNoticeHtml(draftNotice, orgInfo, data.config),
                      pdfFilename: `សេចក្ដីជូនដំណឹងថវិកាចូល_${draftNotice.transferDate || data.fiscalYear}.pdf`,
                      landscape: false,
                    });
                  }}
                  className={BTN_SECONDARY}
                >
                  <Eye className="w-3.5 h-3.5" />
                  មើលគំរូ A4
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const draftNotice = buildNoticeFromForm();
                    printBudgetArrivalNotice(draftNotice, orgInfo, data.config);
                  }}
                  className={BTN_SECONDARY}
                >
                  <Printer className="w-3.5 h-3.5" />
                  បោះពុម្ពភ្លាម
                </button>
                <button type="submit" disabled={saving} className={`${BTN_PRIMARY} flex-1`}>
                  <Megaphone className="w-4 h-4" />
                  {editingNoticeId ? 'រក្សាទុកការកែប្រែ' : 'រក្សាទុក និងចេញសេចក្ដីជូនដំណឹង'}
                </button>
              </div>
            </form>
          )}

          <div
            className={`${
              canManageFinance ? 'lg:col-span-7' : 'lg:col-span-12'
            } border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3`}
          >
            <div className="border-b border-slate-200 dark:border-slate-800 pb-2">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                សេចក្ដីជូនដំណឹងពីការចូលនៃថវិកាសាលារៀន ({toKhmerNum(data.budgetNotices.length)})
              </div>
              <div className="text-[11px] text-slate-500">
                ឯកសាររដ្ឋបាលផ្លូវការសម្រាប់បិទផ្សាយនៅក្ដារខៀនតម្លាភាពសាលារៀនតាមគោលការណ៍ MoEYS/MEF
              </div>
            </div>
            {data.budgetNotices.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                មិនទាន់មានសេចក្ដីជូនដំណឹងថវិកាចូលទេ។ សូមបំពេញទម្រង់ខាងឆ្វេងដើម្បីបង្កើតថ្មី។
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.budgetNotices.map((n) => (
                  <div key={n.id} className="py-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {getQuarterLabel(n.quarter)} ({getSchoolLevelShort(n.schoolLevel)})
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {getBudgetSourceLabel(n.source)} · ថ្ងៃទទួល {toKhmerNum(n.transferDate)}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-bold text-blue-700 dark:text-blue-400">
                          {formatRielsNumLatin(n.amountRiels)} ៛
                        </div>
                        {n.schoolLevel === 'COMBINED' && (n.lowerSecondaryShareRiels || 0) > 0 && (
                          <div className="text-[10px] text-slate-500">
                            វិទ្យាល័យ {formatRiels(n.highSchoolShareRiels || 0)} · អនុ. {formatRiels(n.lowerSecondaryShareRiels || 0)}
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {(n.purposeSummary || '').replace(/\bSOB\b/gi, 'SOF')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: 'សេចក្ដីជូនដំណឹងថវិកាចូល',
                            bodyHtml: buildBudgetArrivalNoticeHtml(n, orgInfo, data.config),
                            pdfFilename: `សេចក្ដីជូនដំណឹងថវិកាចូល_${n.quarter}_${n.fiscalYear}.pdf`,
                            landscape: false,
                          })
                        }
                        className={BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        មើលទម្រង់ A4
                      </button>
                      <button
                        type="button"
                        onClick={() => printBudgetArrivalNotice(n, orgInfo, data.config)}
                        className={BTN_SECONDARY}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        បោះពុម្ព A4
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await exportBudgetArrivalNoticePdf(n, orgInfo, data.config);
                          notify('បានទាញយក PDF សេចក្ដីជូនដំណឹងថវិកាចូល!', 'success');
                        }}
                        className={BTN_SECONDARY}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      {canManageFinance && (
                        <button
                          type="button"
                          onClick={() => handleEditBudgetNotice(n)}
                          className={BTN_SECONDARY}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          កែប្រែ
                        </button>
                      )}
                      {canManageFinance && !n.syncedToLedger && (
                        <button
                          type="button"
                          onClick={() => void handleSyncNoticeToBankBook(n)}
                          className={BTN_PRIMARY}
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                          កត់ចូលសៀវភៅធនាគារ
                        </button>
                      )}
                      {n.syncedToLedger && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          បានកត់ចូលសៀវភៅធនាគាររួច
                        </span>
                      )}
                      {canManageFinance && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteBudgetNotice(n)}
                          className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          លុប
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: BANK WITHDRAWAL REQUEST (ពាក្យស្នើសុំដកប្រាក់ពីធនាគារ)         */}
      {/* ===================================================================== */}
      {subTab === 'bank_withdrawal' && canManageFinance && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={handleCreateBankWithdrawal}
            className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {editingWithdrawalId
                  ? 'កែប្រែពាក្យស្នើសុំដកប្រាក់ពីគណនីធនាគារ'
                  : 'បង្កើតពាក្យស្នើសុំដកប្រាក់ពីគណនីធនាគារ'}
              </div>
              {editingWithdrawalId && (
                <button
                  type="button"
                  onClick={resetWithdrawalForm}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                >
                  បោះបង់កែប្រែ
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  គណនីកម្រិតសាលា
                </label>
                <select value={bwLevel} onChange={(e) => setBwLevel(e.target.value as any)} className={INPUT_CLS}>
                  <option value="HIGH_SCHOOL">វិទ្យាល័យ ({data.config.highSchoolAccountNo})</option>
                  <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ ({data.config.lowerSecondaryAccountNo})</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ត្រីមាស
                </label>
                <select value={bwQuarter} onChange={(e) => setBwQuarter(e.target.value as any)} className={INPUT_CLS}>
                  {FINANCE_QUARTERS.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  លេខមូលប្បទានបត្រ (សែក)
                </label>
                <input
                  type="text"
                  placeholder="ឧ. 501832"
                  value={bwCheque}
                  onChange={(e) => setBwCheque(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ចុះថ្ងៃទី (ស្នើសុំដកប្រាក់)
                </label>
                <input
                  type="date"
                  value={bwRequestDate}
                  onChange={(e) => handleBwRequestDateChange(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ឈ្មោះធនាគារ
                </label>
                <input
                  type="text"
                  value={bwBankName}
                  onChange={(e) => {
                    setBwBankManual(true);
                    setBwBankName(e.target.value);
                  }}
                  placeholder="អេស៊ីលីដា ភីអ៊ិលស៊ី ACLEDA Bank Plc."
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  លេខគណនីធនាគារ
                </label>
                <input
                  type="text"
                  value={bwAccountNo}
                  onChange={(e) => {
                    setBwAccountManual(true);
                    setBwAccountNo(e.target.value);
                  }}
                  placeholder="3813-02-161919-19"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ឈ្មោះអ្នកស្នើសុំ
                </label>
                <input
                  type="text"
                  value={bwRequesterName}
                  onChange={(e) => setBwRequesterName(e.target.value)}
                  placeholder="ធន់ លាប"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  តួនាទីអ្នកស្នើសុំ
                </label>
                <input
                  type="text"
                  value={bwRequesterRole}
                  onChange={(e) => setBwRequesterRole(e.target.value)}
                  placeholder="ជាគ្រូទទួលបន្ទុកផ្នែកគណនេយ្យ"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  សូមគោរពជូន
                </label>
                <input
                  type="text"
                  value={bwRecipientTitle}
                  onChange={(e) => setBwRecipientTitle(e.target.value)}
                  placeholder="លោកនាយកវិទ្យាល័យ ស្រែណូយ"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  អ្នកឯកភាព (ខាងឆ្វេង)
                </label>
                <input
                  type="text"
                  value={bwApproverRole}
                  onChange={(e) => setBwApproverRole(e.target.value)}
                  placeholder="ប្រធាន គ.ម.ស"
                  className={INPUT_CLS}
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  សម្រាប់៖ (គោលបំណងដកប្រាក់) *
                </label>
                <input
                  type="text"
                  placeholder="ដំណើរការសាលារៀន (SOF) សម្រាប់ត្រីមាសទី១"
                  value={bwPurpose}
                  onChange={(e) => setBwPurpose(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  ខ្ទង់ចំណាយត្រូវដកប្រាក់
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBwItems((prev) => [...prev, { accountCode: '60028', description: '', amountRiels: 500000 }])
                  }
                  className="text-[11px] font-semibold text-blue-700 hover:underline"
                >
                  + បន្ថែមខ្ទង់
                </button>
              </div>
              {bwItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={it.accountCode}
                    onChange={(e) =>
                      setBwItems((prev) => prev.map((x, i) => (i === idx ? { ...x, accountCode: e.target.value } : x)))
                    }
                    className={`${INPUT_CLS} col-span-3`}
                  >
                    {MEF_ACCOUNT_CODES.map((a) => (
                      <option key={a.accountCode} value={a.accountCode}>
                        {toKhmerNum(a.accountCode)}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="បរិយាយ"
                    value={it.description}
                    onChange={(e) =>
                      setBwItems((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))
                    }
                    className={`${INPUT_CLS} col-span-4`}
                  />
                  <input
                    type="number"
                    min={0}
                    value={it.amountRiels}
                    onChange={(e) =>
                      setBwItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, amountRiels: Number(e.target.value) || 0 } : x))
                      )
                    }
                    className={`${INPUT_CLS} col-span-4 tabular-nums font-semibold`}
                  />
                  <button
                    type="button"
                    disabled={bwItems.length <= 1}
                    onClick={() => setBwItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
                    title="លុបជួរ"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  ចំនួនទឹកប្រាក់ជាអក្សរ (សរុប៖{' '}
                  <span className="text-blue-700 dark:text-blue-400 font-bold tabular-nums">
                    {formatRielsNumLatin(bwTotalAmount)} រៀល
                  </span>
                  )
                </label>
                {bwWordsManual && (
                  <button
                    type="button"
                    onClick={() => {
                      setBwWordsManual(false);
                      setBwAmountWords(numberToKhmerWords(bwTotalAmount));
                    }}
                    className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    បង្កើតស្វ័យប្រវត្តិ
                  </button>
                )}
              </div>
              <input
                type="text"
                value={bwAmountWords}
                onChange={(e) => {
                  setBwWordsManual(true);
                  setBwAmountWords(e.target.value);
                }}
                placeholder="ដប់ប្រាំមួយលានពីររយដប់មួយពាន់ប្រាំរយរៀលគត់"
                className={INPUT_CLS}
              />
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    ថ្ងៃខែឆ្នាំចន្ទគតិ (លើហត្ថលេខា)
                  </label>
                  {bwDatesManual && (
                    <button
                      type="button"
                      onClick={() => {
                        setBwDatesManual(false);
                        const kh = getKhmerFormattedDates(
                          new Date(bwRequestDate || getTodayYmdLocal()),
                          orgInfo.placeShort || 'ស្រែណូយ'
                        );
                        setBwLunarDate(kh.lunarLine);
                        setBwSolarDate(kh.solarLine);
                      }}
                      className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      គណនាស្វ័យប្រវត្តិ
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={bwLunarDate}
                  onChange={(e) => {
                    setBwDatesManual(true);
                    setBwLunarDate(e.target.value);
                  }}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ទីកន្លែង និងកាលបរិច្ឆេទសុរិយគតិ
                </label>
                <input
                  type="text"
                  value={bwSolarDate}
                  onChange={(e) => {
                    setBwDatesManual(true);
                    setBwSolarDate(e.target.value);
                  }}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const draftWd = buildWithdrawalFromForm();
                  setPreviewDoc({
                    title: 'ពាក្យស្នើសុំដកប្រាក់ពីគណនីធនាគារ',
                    bodyHtml: buildBankWithdrawalHtml(draftWd, orgInfo, data.config),
                    pdfFilename: `ពាក្យស្នើសុំដកប្រាក់ពីធនាគារ_${draftWd.requestDate || data.fiscalYear}.pdf`,
                    landscape: false,
                  });
                }}
                className={BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" />
                មើលគំរូ A4
              </button>
              <button
                type="button"
                onClick={() => {
                  const draftWd = buildWithdrawalFromForm();
                  printBankWithdrawalRequest(draftWd, orgInfo, data.config);
                }}
                className={BTN_SECONDARY}
              >
                <Printer className="w-3.5 h-3.5" />
                បោះពុម្ពភ្លាម
              </button>
              <button type="submit" disabled={saving} className={`${BTN_PRIMARY} flex-1`}>
                <Landmark className="w-4 h-4" />
                {editingWithdrawalId ? 'រក្សាទុកការកែប្រែ' : 'រក្សាទុក និងបង្កើតពាក្យស្នើសុំ'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
              បញ្ជីពាក្យស្នើសុំដកប្រាក់ពីធនាគារ ({toKhmerNum(data.bankWithdrawals.length)})
            </div>
            {data.bankWithdrawals.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                មិនទាន់មានពាក្យស្នើសុំដកប្រាក់ទេ។ សូមបំពេញទម្រង់ខាងឆ្វេងដើម្បីបង្កើតថ្មី។
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.bankWithdrawals.map((wd) => (
                  <div key={wd.id} className="py-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {getQuarterLabel(wd.quarter)} ({getSchoolLevelShort(wd.schoolLevel)}) · សែក {wd.chequeOrSlipNo || '-'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          គណនី {wd.accountNo} · អ្នកស្នើសុំ {wd.withdrawerSecondary || data.config.cashierName} · {toKhmerNum(wd.requestDate)}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-sm font-bold text-blue-700 dark:text-blue-400">
                          {formatRielsNumLatin(wd.totalAmountRiels)} ៛
                        </div>
                        <div
                          className={`text-[11px] font-bold ${
                            wd.status === 'WITHDRAWN'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : wd.status === 'REJECTED'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {wd.status === 'WITHDRAWN'
                            ? 'បានដកប្រាក់ចូលបេឡារួច'
                            : wd.status === 'APPROVED'
                              ? 'បានអនុម័ត'
                              : wd.status === 'REJECTED'
                                ? 'បានបដិសេធ'
                                : 'រង់ចាំអនុម័ត'}
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {(wd.purpose || '')
                        .replace(/\bSOB\b/gi, 'SOF')
                        .replace(/\s*\(កម្រិត(?:វិទ្យាល័យ|អនុវិទ្យាល័យ)\)/g, '')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: 'ពាក្យស្នើសុំដកប្រាក់ពីគណនីធនាគារ',
                            bodyHtml: buildBankWithdrawalHtml(wd, orgInfo, data.config),
                            pdfFilename: `ពាក្យស្នើសុំដកប្រាក់ពីធនាគារ_${wd.quarter}_${wd.requestDate}.pdf`,
                            landscape: false,
                          })
                        }
                        className={BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        មើលទម្រង់ A4
                      </button>
                      <button
                        type="button"
                        onClick={() => printBankWithdrawalRequest(wd, orgInfo, data.config)}
                        className={BTN_SECONDARY}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        បោះពុម្ព A4
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await exportBankWithdrawalRequestPdf(wd, orgInfo, data.config);
                          notify('បានទាញយក PDF ពាក្យស្នើសុំដកប្រាក់!', 'success');
                        }}
                        className={BTN_SECONDARY}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditBankWithdrawal(wd)}
                        className={BTN_SECONDARY}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        កែប្រែ
                      </button>
                      {wd.status !== 'WITHDRAWN' && (
                        <button
                          type="button"
                          onClick={() => void handleMarkWithdrawnAndSync(wd)}
                          className={BTN_PRIMARY}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          បញ្ជាក់ដកប្រាក់ & កត់ចូលសៀវភៅ
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteBankWithdrawal(wd)}
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        លុប
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: TEACHER BUDGET REQUEST (ពាក្យស្នើសុំថវិការបស់គ្រូ)            */}
      {/* ===================================================================== */}
      {subTab === 'teacher_request' && (
        <TeacherBudgetRequestPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          levelFilter={levelFilter}
          quarterFilter={quarterFilter}
          saving={saving}
          onSaveData={saveFinanceData}
          onSubmitTeacherRequest={submitTeacherBudgetRequestApi}
          onPreviewDocument={setPreviewDoc}
          onNotify={notify}
        />
      )}

      {/* TABS 5–8 DELEGATED TO SUBVIEWS */}
      {subTab === 'cash_count' && canManageFinance && (
        <CashCountPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          levelFilter={levelFilter}
          quarterFilter={quarterFilter}
          onSaveData={saveFinanceData}
          onPreviewDocument={setPreviewDoc}
          onNotify={notify}
        />
      )}

      {subTab === 'procurement' && (
        <ProcurementAndMaterialsPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          levelFilter={levelFilter}
          quarterFilter={quarterFilter}
          onSaveData={saveFinanceData}
          onSubmitMaterialRequest={submitMaterialRequestApi}
          onPreviewDocument={setPreviewDoc}
          onNotify={notify}
        />
      )}

      {subTab === 'ledger' && canManageFinance && (
        <LedgerAndVouchersPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          levelFilter={levelFilter}
          quarterFilter={quarterFilter}
          onSaveData={saveFinanceData}
          onPreviewDocument={setPreviewDoc}
          onNotify={notify}
        />
      )}

      {subTab === 'reports' && canManageFinance && (
        <MefReportsPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          levelFilter={levelFilter}
          quarterFilter={quarterFilter}
          onSaveData={saveFinanceData}
          onPreviewDocument={setPreviewDoc}
          onNotify={notify}
        />
      )}
        </>
      )}

      {/* FINANCE CONFIG MODAL (Bank Accounts, Signatories, School-Level Budgets) */}
      {configOpen && canManageFinance && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfigOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-700" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ការកំណត់គណនីធនាគារ និងសមាសភាពចុះហត្ថលេខាផ្លូវការ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfigOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឆ្នាំថវិកា</label>
                <input
                  type="text"
                  value={configDraft.fiscalYear}
                  onChange={(e) => setConfigDraft({ ...configDraft, fiscalYear: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឈ្មោះធនាគារដៃគូ</label>
                <input
                  type="text"
                  value={configDraft.bankName}
                  onChange={(e) => setConfigDraft({ ...configDraft, bankName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  លេខគណនីធនាគារ (វិទ្យាល័យ)
                </label>
                <input
                  type="text"
                  value={configDraft.highSchoolAccountNo}
                  onChange={(e) => setConfigDraft({ ...configDraft, highSchoolAccountNo: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  លេខគណនីធនាគារ (អនុវិទ្យាល័យ)
                </label>
                <input
                  type="text"
                  value={configDraft.lowerSecondaryAccountNo}
                  onChange={(e) => setConfigDraft({ ...configDraft, lowerSecondaryAccountNo: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">នាយកសាលា</label>
                <input
                  type="text"
                  value={configDraft.principalName}
                  onChange={(e) => setConfigDraft({ ...configDraft, principalName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">គណនេយ្យករសាលា</label>
                <input
                  type="text"
                  value={configDraft.accountantName}
                  onChange={(e) => setConfigDraft({ ...configDraft, accountantName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">បេឡាករសាលា</label>
                <input
                  type="text"
                  value={configDraft.cashierName}
                  onChange={(e) => setConfigDraft({ ...configDraft, cashierName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ប្រធានគណៈកម្មការគ្រប់គ្រងសាលា (គ ម ស)
                </label>
                <input
                  type="text"
                  value={configDraft.committeeChairName}
                  onChange={(e) => setConfigDraft({ ...configDraft, committeeChairName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  អនុប្រធាន គ.ម.ស
                </label>
                <input
                  type="text"
                  value={configDraft.committeeViceChairName || ''}
                  onChange={(e) => setConfigDraft({ ...configDraft, committeeViceChairName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  អ្នកគ្រប់គ្រងឃ្លាំង / ឆ្មាំឃ្លាំង
                </label>
                <input
                  type="text"
                  value={configDraft.stockkeeperName || ''}
                  onChange={(e) => setConfigDraft({ ...configDraft, stockkeeperName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">មន្ទីរអប់រំខេត្ត</label>
                <input
                  type="text"
                  value={configDraft.provincialDeptName}
                  onChange={(e) => setConfigDraft({ ...configDraft, provincialDeptName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ការិយាល័យអប់រំស្រុក</label>
                <input
                  type="text"
                  value={configDraft.districtOfficeName}
                  onChange={(e) => setConfigDraft({ ...configDraft, districtOfficeName: e.target.value })}
                  className={INPUT_CLS}
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button type="button" onClick={() => setConfigOpen(false)} className={BTN_SECONDARY}>
                បោះបង់
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  await saveFinanceData(
                    { ...data, fiscalYear: configDraft.fiscalYear, config: configDraft },
                    'បានរក្សាទុកការកំណត់គណនេយ្យ និងហិរញ្ញវត្ថុជោគជ័យ!'
                  );
                  setConfigOpen(false);
                }}
                className={BTN_PRIMARY}
              >
                រក្សាទុកការកំណត់
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LIVE OFFICIAL A4 DOCUMENT PREVIEW MODAL */}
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
                  onClick={() => printFinanceBuiltHtml(previewDoc.title, previewDoc.bodyHtml, previewDoc.landscape)}
                  className={BTN_SECONDARY}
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
                      await exportFinanceHtmlToPdf(previewDoc.bodyHtml, previewDoc.pdfFilename, previewDoc.landscape);
                      notify('បានទាញយកឯកសារ PDF ផ្លូវការជោគជ័យ!', 'success');
                    } finally {
                      setExportingPreviewPdf(false);
                    }
                  }}
                  className={BTN_PRIMARY}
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
