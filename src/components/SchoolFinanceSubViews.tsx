import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  Package,
  Plus,
  Printer,
  Save,
  Scale,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import type {
  Employee,
  FinanceCashCount,
  FinanceCommitteeMinute,
  FinanceLedgerEntry,
  FinanceMaterialDistribution,
  FinanceMaterialRequest,
  FinanceProcurementItem,
  FinanceProcurementPlanDoc,
  FinanceQuarter,
  FinanceQuotationComparison,
  FinanceSchoolLevel,
  OrgInfo,
  SchoolFinanceData,
  UserSession,
} from '../types';
import { getKhmerFormattedDates, toKhmerNum } from '../utils/khmer';
import { canRequestOnBehalfOfStaff } from '../utils/workspaceNavigation';
import { MaterialRequestPanel } from './FinanceRequestPanels';
import {
  buildCashCountSheetHtml,
  buildFinanceCommitteeMinuteHtml,
  buildLedgerBookHtml,
  buildMaterialDistributionHtml,
  buildMefExecutionReportHtml,
  buildPaymentVoucherHtml,
  buildProcurementPlanDocHtml,
  buildProcurementPlanHtml,
  buildQuotationComparisonHtml,
  computeRemainingForDistribution,
  computeRemainingProcurementForMaterialRequest,
  computeRemainingTeacherRequestItems,
  exportCashCountSheetPdf,
  exportFinanceCommitteeMinutePdf,
  exportLedgerBookPdf,
  exportMaterialDistributionPdf,
  exportMefExecutionReportPdf,
  exportPaymentVoucherPdf,
  exportProcurementPlanDocPdf,
  exportProcurementPlanPdf,
  exportQuotationComparisonPdf,
  FINANCE_QUARTERS,
  type FinancePreviewDoc,
  formatRiels,
  formatRielsKh,
  formatRielsNumLatin,
  getAccountDef,
  getQuarterLabel,
  getSchoolLevelLabel,
  getSchoolLevelShort,
  getTodaySolarKhmer,
  getTodayYmdLocal,
  KHR_DENOMINATIONS,
  MEF_ACCOUNT_CODES,
  normMaterialItemKey,
  normMaterialText,
  numberToKhmerWords,
  printCashCountSheet,
  printFinanceCommitteeMinute,
  printLedgerBook,
  printMaterialDistribution,
  printMefExecutionReport,
  printPaymentVoucher,
  printProcurementPlan,
  printProcurementPlanDoc,
  printQuotationComparison,
} from './financeDefaults';

interface SharedSubViewProps {
  data: SchoolFinanceData;
  orgInfo: OrgInfo;
  user: UserSession;
  staffList: Employee[];
  canManageFinance: boolean;
  levelFilter: FinanceSchoolLevel;
  quarterFilter: FinanceQuarter | 'ALL';
  onSaveData: (next: SchoolFinanceData, toastMsg?: string) => Promise<void>;
  onSubmitMaterialRequest?: (req: FinanceMaterialRequest, isEdit?: boolean) => Promise<void>;
  onPreviewDocument?: (doc: FinancePreviewDoc) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const INPUT_CLS =
  'w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';

// ============================================================================
// TAB 5: CASH COUNT SHEET (តារាងរាប់សាច់ប្រាក់ — MEF / MoEYS)
// ============================================================================
export function CashCountPanel({
  data,
  orgInfo,
  canManageFinance,
  levelFilter,
  quarterFilter,
  onSaveData,
  onPreviewDocument,
  onNotify,
}: SharedSubViewProps) {
  const computedCashBalance = useMemo(() => {
    return data.ledgerEntries
      .filter((e) => e.bookType === 'CASH' && (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter))
      .reduce((s, e) => s + (e.incomeRiels || 0) - (e.expenseRiels || 0), 0);
  }, [data.ledgerEntries, levelFilter]);

  const initialCcDate = getTodayYmdLocal();
  const initialCcKhDates = getKhmerFormattedDates(new Date(initialCcDate), orgInfo.placeShort || 'ស្រែណូយ');
  const [editingCashCountId, setEditingCashCountId] = useState<string | null>(null);
  const [countDate, setCountDate] = useState(initialCcDate);
  const [countTime, setCountTime] = useState('16:30');
  const [quarter, setQuarter] = useState<FinanceQuarter>(quarterFilter === 'ALL' ? 'Q1' : quarterFilter);
  const [schoolLevel, setSchoolLevel] = useState<FinanceSchoolLevel>(levelFilter);
  const [counts, setCounts] = useState<Record<number, number>>(() => {
    const init: Record<number, number> = {};
    KHR_DENOMINATIONS.forEach((d) => {
      init[d] = 0;
    });
    return init;
  });
  const [bookBalanceOverride, setBookBalanceOverride] = useState<string>('');
  const [varianceReason, setVarianceReason] = useState(
    'សាច់ប្រាក់ជាក់ស្ដែងក្នុងហិបដែក និងសមតុល្យសៀវភៅសាច់ប្រាក់ត្រូវគ្នា ១០០%'
  );
  const [amountInWords, setAmountInWords] = useState(() => numberToKhmerWords(0));
  const [wordsManual, setWordsManual] = useState(false);
  const [cashierName, setCashierName] = useState(() => data.config.cashierName || 'ធន់ លាប');
  const [cashierManual, setCashierManual] = useState(false);
  const [viceChairRole, setViceChairRole] = useState('អនុប្រធាន គ.ម.ស');
  const [approverRole, setApproverRole] = useState('ប្រធាន គ.ម.ស');
  const [lunarDate, setLunarDate] = useState(initialCcKhDates.lunarLine);
  const [solarDate, setSolarDate] = useState(initialCcKhDates.solarLine);
  const [datesManual, setDatesManual] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const physicalTotal = useMemo(
    () => KHR_DENOMINATIONS.reduce((sum, d) => sum + d * (counts[d] || 0), 0),
    [counts]
  );
  const totalSheets = useMemo(
    () => KHR_DENOMINATIONS.reduce((s, d) => s + (counts[d] || 0), 0),
    [counts]
  );
  const effectiveBookBalance =
    bookBalanceOverride.trim() !== '' ? Number(bookBalanceOverride) || 0 : computedCashBalance;
  const variance = physicalTotal - effectiveBookBalance;

  useEffect(() => {
    if (!wordsManual) {
      setAmountInWords(numberToKhmerWords(physicalTotal));
    }
  }, [physicalTotal, wordsManual]);

  useEffect(() => {
    if (!cashierManual && !editingCashCountId) {
      setCashierName(data.config.cashierName || 'ធន់ លាប');
    }
  }, [cashierManual, editingCashCountId, data.config.cashierName]);

  const handleCountDateChange = (ymd: string) => {
    setCountDate(ymd);
    if (!datesManual && ymd) {
      const parsed = new Date(ymd);
      if (!Number.isNaN(parsed.getTime())) {
        const kh = getKhmerFormattedDates(parsed, orgInfo.placeShort || 'ស្រែណូយ');
        setLunarDate(kh.lunarLine);
        setSolarDate(kh.solarLine);
      }
    }
  };

  const resetCashCountForm = () => {
    const ymd = getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    const resetCounts: Record<number, number> = {};
    KHR_DENOMINATIONS.forEach((d) => {
      resetCounts[d] = 0;
    });
    setEditingCashCountId(null);
    setCountDate(ymd);
    setCountTime('16:30');
    setQuarter(quarterFilter === 'ALL' ? 'Q1' : quarterFilter);
    setSchoolLevel(levelFilter);
    setCounts(resetCounts);
    setBookBalanceOverride('');
    setVarianceReason('សាច់ប្រាក់ជាក់ស្ដែងក្នុងហិបដែក និងសមតុល្យសៀវភៅសាច់ប្រាក់ត្រូវគ្នា ១០០%');
    setWordsManual(false);
    setAmountInWords(numberToKhmerWords(0));
    setCashierManual(false);
    setCashierName(data.config.cashierName || 'ធន់ លាប');
    setViceChairRole('អនុប្រធាន គ.ម.ស');
    setApproverRole('ប្រធាន គ.ម.ស');
    setDatesManual(false);
    setLunarDate(kh.lunarLine);
    setSolarDate(kh.solarLine);
  };

  const buildCashCountFromForm = (existing?: FinanceCashCount): FinanceCashCount => {
    const nextNum = String((data.cashCounts?.length || 0) + 1).padStart(3, '0');
    const ymd = countDate || getTodayYmdLocal();
    const khCcDates = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    return {
      id: existing?.id || `CC-${Date.now()}`,
      docNumber: existing?.docNumber || `${toKhmerNum(nextNum)}/${toKhmerNum(data.fiscalYear)} តរស.វសណ`,
      countDate: ymd,
      countTime,
      lunarDate: lunarDate.trim() || khCcDates.lunarLine,
      solarDate: solarDate.trim() || khCcDates.solarLine,
      schoolLevel,
      quarter,
      denominations: KHR_DENOMINATIONS.map((d) => ({ denomination: d, count: counts[d] || 0 })),
      physicalCashTotal: physicalTotal,
      bookCashBalance: effectiveBookBalance,
      varianceRiels: variance,
      varianceReason: varianceReason.trim(),
      cashierName: cashierName.trim() || data.config.cashierName || 'ធន់ លាប',
      accountantName: existing?.accountantName || data.config.accountantName,
      verifierName: existing?.verifierName || data.config.principalName,
      amountInWords: amountInWords.trim() || numberToKhmerWords(physicalTotal),
      viceChairRole: viceChairRole.trim() || 'អនុប្រធាន គ.ម.ស',
      treasurerRole: 'ហេរញ្ញិក',
      approverRole: approverRole.trim() || 'ប្រធាន គ.ម.ស',
      createdAt: existing?.createdAt || getTodayYmdLocal(),
    };
  };

  const handleSaveCashCount = async () => {
    if (!canManageFinance) {
      onNotify('មានតែ Admin ឬគណនេយ្យករទេដែលអាចរក្សាទុកតារាងរាប់សាច់ប្រាក់!', 'error');
      return;
    }
    const existing = editingCashCountId
      ? (data.cashCounts || []).find((c) => c.id === editingCashCountId)
      : undefined;
    const record = buildCashCountFromForm(existing);
    const nextList = existing
      ? (data.cashCounts || []).map((c) => (c.id === existing.id ? record : c))
      : [record, ...(data.cashCounts || [])];
    await onSaveData(
      { ...data, cashCounts: nextList },
      existing ? 'បានកែប្រែកំណត់ហេតុរាប់សាច់ប្រាក់ជោគជ័យ!' : 'បានរក្សាទុកកំណត់ហេតុរាប់សាច់ប្រាក់ជោគជ័យ!'
    );
    if (existing) resetCashCountForm();
  };

  const handleEditCashCount = (cc: FinanceCashCount) => {
    const nextCounts: Record<number, number> = {};
    KHR_DENOMINATIONS.forEach((d) => {
      const found = cc.denominations.find((x) => x.denomination === d);
      nextCounts[d] = found?.count || 0;
    });
    setEditingCashCountId(cc.id);
    setCountDate(cc.countDate || getTodayYmdLocal());
    setCountTime(cc.countTime || '16:30');
    setQuarter(cc.quarter || 'Q1');
    setSchoolLevel(cc.schoolLevel || 'COMBINED');
    setCounts(nextCounts);
    setBookBalanceOverride(cc.bookCashBalance !== undefined ? String(cc.bookCashBalance) : '');
    setVarianceReason(cc.varianceReason || '');
    setAmountInWords(cc.amountInWords || numberToKhmerWords(cc.physicalCashTotal));
    setWordsManual(Boolean(cc.amountInWords));
    setCashierName(cc.cashierName || data.config.cashierName || 'ធន់ លាប');
    setCashierManual(Boolean(cc.cashierName));
    setViceChairRole(cc.viceChairRole || 'អនុប្រធាន គ.ម.ស');
    setApproverRole(cc.approverRole || 'ប្រធាន គ.ម.ស');
    setLunarDate(cc.lunarDate || '');
    setSolarDate(cc.solarDate || '');
    setDatesManual(Boolean(cc.lunarDate || cc.solarDate));
    onNotify('បានផ្ទុកទិន្នន័យតារាងរាប់សាច់ប្រាក់ចូលទម្រង់កែប្រែ!', 'info');
  };

  const handleDelete = async (id: string) => {
    if (editingCashCountId === id) resetCashCountForm();
    await onSaveData(
      { ...data, cashCounts: data.cashCounts.filter((c) => c.id !== id) },
      'បានលុបកំណត់ហេតុរាប់សាច់ប្រាក់!'
    );
  };

  const handleExportPdf = async (cc: FinanceCashCount) => {
    setExportingId(cc.id);
    try {
      await exportCashCountSheetPdf(cc, orgInfo, data.config);
      onNotify('បានទាញយកឯកសារ PDF តារាងរាប់សាច់ប្រាក់ជោគជ័យ!', 'success');
    } catch {
      onNotify('មានបញ្ហាក្នុងការបង្កើត PDF!', 'error');
    } finally {
      setExportingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Banknote Counter */}
        <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {editingCashCountId
                  ? 'កែប្រែរបាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់ (A4 ផ្លូវការ)'
                  : 'តារាងរាប់សាច់ប្រាក់ជាក់ស្ដែងក្នុងបេឡា (របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់)'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                បញ្ចូលចំនួនសន្លឹកក្រដាសប្រាក់រៀលនីមួយៗ ដើម្បីផ្ទៀងផ្ទាត់ និងបោះពុម្ពរបាយការណ៍ A4 ផ្លូវការ
              </p>
            </div>
            <div className="flex items-center gap-2">
              {editingCashCountId && (
                <button
                  type="button"
                  onClick={resetCashCountForm}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                >
                  បោះបង់កែប្រែ
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const reset: Record<number, number> = {};
                  KHR_DENOMINATIONS.forEach((d) => {
                    reset[d] = 0;
                  });
                  setCounts(reset);
                }}
                className={BTN_SECONDARY}
              >
                សម្អាតចំនួនសន្លឹក
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ថ្ងៃខែឆ្នាំរាប់ (ប្រចាំថ្ងៃ)
              </label>
              <input
                type="date"
                value={countDate}
                onChange={(e) => handleCountDateChange(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ម៉ោងរាប់
              </label>
              <input type="time" value={countTime} onChange={(e) => setCountTime(e.target.value)} className={INPUT_CLS} />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                កម្រិតសាលា
              </label>
              <select
                value={schoolLevel}
                onChange={(e) => setSchoolLevel(e.target.value as FinanceSchoolLevel)}
                className={INPUT_CLS}
              >
                <option value="COMBINED">រួមទាំងពីរកម្រិត</option>
                <option value="HIGH_SCHOOL">វិទ្យាល័យ</option>
                <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ត្រីមាស
              </label>
              <select
                value={quarter}
                onChange={(e) => setQuarter(e.target.value as FinanceQuarter)}
                className={INPUT_CLS}
              >
                {FINANCE_QUARTERS.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-amber-50 dark:bg-slate-800/70 text-slate-800 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                  <th className="py-2 px-3 text-center w-12">ល.រ</th>
                  <th className="py-2 px-3 text-center">ប្រភេទក្រដាសប្រាក់</th>
                  <th className="py-2 px-3 text-center w-32">ចំនួនសន្លឹក</th>
                  <th className="py-2 px-3 text-right">ចំនួនទឹកប្រាក់</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {KHR_DENOMINATIONS.map((denom, idx) => {
                  const qty = counts[denom] || 0;
                  return (
                    <tr key={denom} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-1.5 px-3 text-center text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="py-1.5 px-3 text-center font-semibold text-slate-800 dark:text-slate-200 bg-amber-50/60 dark:bg-slate-800/30 tabular-nums">
                        {formatRielsNumLatin(denom)} ៛
                      </td>
                      <td className="py-1.5 px-3 text-center">
                        <input
                          type="number"
                          min={0}
                          value={qty === 0 ? '' : qty}
                          placeholder="0"
                          onChange={(e) =>
                            setCounts((prev) => ({
                              ...prev,
                              [denom]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                            }))
                          }
                          className="w-24 px-2 py-1 text-center text-xs font-semibold tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                        />
                      </td>
                      <td className="py-1.5 px-3 text-right font-bold text-slate-900 dark:text-slate-100 bg-amber-50/60 dark:bg-slate-800/30 tabular-nums">
                        {formatRielsNumLatin(denom * qty)} ៛
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                ក. សាច់ប្រាក់រាប់ជាក់ស្ដែង ({formatRielsNumLatin(totalSheets)} សន្លឹក)
              </div>
              <div className="text-base font-bold text-blue-700 dark:text-blue-400 tabular-nums mt-0.5">
                {formatRielsNumLatin(physicalTotal)} ៛
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">ខ. សមតុល្យសៀវភៅសាច់ប្រាក់</div>
              <input
                type="number"
                value={bookBalanceOverride}
                placeholder={String(computedCashBalance)}
                onChange={(e) => setBookBalanceOverride(e.target.value)}
                className="w-full mt-0.5 px-2 py-1 text-sm font-bold tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">គ. លម្អៀង (ក - ខ)</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  variance === 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {variance === 0 ? '០ ៛ · ត្រូវគ្នា ១០០%' : `${variance > 0 ? '+' : ''}${formatRielsNumLatin(variance)} ៛`}
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-1 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  ចំនួនទឹកប្រាក់ជាអក្សរ (បង្ហាញលើតារាងសរុប)
                </label>
                {wordsManual && (
                  <button
                    type="button"
                    onClick={() => {
                      setWordsManual(false);
                      setAmountInWords(numberToKhmerWords(physicalTotal));
                    }}
                    className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    បំប្លែងស្វ័យប្រវត្តិ
                  </button>
                )}
              </div>
              <input
                type="text"
                value={amountInWords}
                onChange={(e) => {
                  setWordsManual(true);
                  setAmountInWords(e.target.value);
                }}
                className={INPUT_CLS}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ឈ្មោះហេរញ្ញិក (អ្នករាប់)
                </label>
                <input
                  type="text"
                  value={cashierName}
                  onChange={(e) => {
                    setCashierManual(true);
                    setCashierName(e.target.value);
                  }}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  តួនាទីអ្នកពិនិត្យត្រឹមត្រូវ
                </label>
                <input
                  type="text"
                  value={viceChairRole}
                  onChange={(e) => setViceChairRole(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  តួនាទីអ្នកឯកភាព
                </label>
                <input
                  type="text"
                  value={approverRole}
                  onChange={(e) => setApproverRole(e.target.value)}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    ថ្ងៃខែឆ្នាំចន្ទគតិ
                  </label>
                  {datesManual && (
                    <button
                      type="button"
                      onClick={() => {
                        setDatesManual(false);
                        const kh = getKhmerFormattedDates(
                          new Date(countDate || getTodayYmdLocal()),
                          orgInfo.placeShort || 'ស្រែណូយ'
                        );
                        setLunarDate(kh.lunarLine);
                        setSolarDate(kh.solarLine);
                      }}
                      className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      គណនាស្វ័យប្រវត្តិ
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={lunarDate}
                  onChange={(e) => {
                    setDatesManual(true);
                    setLunarDate(e.target.value);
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
                  value={solarDate}
                  onChange={(e) => {
                    setDatesManual(true);
                    setSolarDate(e.target.value);
                  }}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                កំណត់សម្គាល់ / មូលហេតុលម្អៀង
              </label>
              <input
                type="text"
                value={varianceReason}
                onChange={(e) => setVarianceReason(e.target.value)}
                className={INPUT_CLS}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onPreviewDocument && (
                <button
                  type="button"
                  onClick={() => {
                    const draftCc = buildCashCountFromForm();
                    onPreviewDocument({
                      title: `របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់ — ${draftCc.countDate}`,
                      bodyHtml: buildCashCountSheetHtml(draftCc, orgInfo, data.config),
                      pdfFilename: `របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់_${draftCc.countDate}.pdf`,
                      landscape: false,
                    });
                  }}
                  className={BTN_SECONDARY}
                >
                  <Eye className="w-3.5 h-3.5" />
                  មើលគំរូ A4
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const draftCc = buildCashCountFromForm();
                  printCashCountSheet(draftCc, orgInfo, data.config);
                }}
                className={BTN_SECONDARY}
              >
                <Printer className="w-3.5 h-3.5" />
                បោះពុម្ពភ្លាម
              </button>
              {canManageFinance && (
                <button type="button" onClick={handleSaveCashCount} className={`${BTN_PRIMARY} flex-1`}>
                  <Banknote className="w-4 h-4" />
                  {editingCashCountId ? 'រក្សាទុកការកែប្រែ' : 'រក្សាទុកកំណត់ហេតុរាប់ប្រាក់'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Saved Cash Count Records */}
        <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              ប្រវត្តិតារាងរាប់សាច់ប្រាក់ផ្លូវការ ({toKhmerNum(data.cashCounts.length)})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              បោះពុម្ព ឬទាញយក PDF របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់សម្រាប់ភ្ជាប់របាយការណ៍
            </p>
          </div>

          {data.cashCounts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">មិនទាន់មានកំណត់ហេតុរាប់សាច់ប្រាក់នៅឡើយ</div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.cashCounts.map((cc) => (
                <div key={cc.id} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        ប្រចាំថ្ងៃ {toKhmerNum(cc.countDate)} · {cc.cashierName || data.config.cashierName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {getSchoolLevelShort(cc.schoolLevel)} · {getQuarterLabel(cc.quarter)} · {toKhmerNum(cc.countTime)}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="text-xs font-bold text-blue-700 dark:text-blue-400">
                        {formatRielsNumLatin(cc.physicalCashTotal)} ៛
                      </div>
                      <div
                        className={`text-[11px] font-semibold ${
                          cc.varianceRiels === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {cc.varianceRiels === 0 ? 'ត្រូវគ្នា ១០០%' : `លម្អៀង ${formatRielsNumLatin(cc.varianceRiels)} ៛`}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onPreviewDocument && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewDocument({
                            title: `របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់ — ${cc.countDate}`,
                            bodyHtml: buildCashCountSheetHtml(cc, orgInfo, data.config),
                            pdfFilename: `របាយការណ៍ស្ដីពីប្រភេទក្រដាសប្រាក់_${cc.countDate}.pdf`,
                            landscape: false,
                          })
                        }
                        className={BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        មើលទម្រង់ A4
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => printCashCountSheet(cc, orgInfo, data.config)}
                      className={BTN_SECONDARY}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      បោះពុម្ព A4
                    </button>
                    <button
                      type="button"
                      disabled={exportingId === cc.id}
                      onClick={() => handleExportPdf(cc)}
                      className={BTN_SECONDARY}
                    >
                      <Download className="w-3.5 h-3.5" />
                      {exportingId === cc.id ? 'កំពុងបង្កើត...' : 'PDF'}
                    </button>
                    {canManageFinance && (
                      <button
                        type="button"
                        onClick={() => handleEditCashCount(cc)}
                        className={BTN_SECONDARY}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        កែប្រែ
                      </button>
                    )}
                    {canManageFinance && (
                      <button
                        type="button"
                        onClick={() => handleDelete(cc.id)}
                        className="ml-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                        title="លុប"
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
    </div>
  );
}

// ============================================================================
// TAB 6: PROCUREMENT PLAN + MATERIAL REQUEST + MATERIAL DISTRIBUTION
// ============================================================================
export function ProcurementAndMaterialsPanel({
  data,
  orgInfo,
  user,
  staffList,
  canManageFinance,
  levelFilter,
  quarterFilter,
  onSaveData,
  onSubmitMaterialRequest,
  onPreviewDocument,
  onNotify,
}: SharedSubViewProps) {
  const [section, setSection] = useState<'procurement' | 'request' | 'distribution'>('procurement');
  const [busyPdf, setBusyPdf] = useState(false);
  const canProxyStaff = useMemo(() => canRequestOnBehalfOfStaff(user), [user]);

  const [procLevelFilter, setProcLevelFilter] = useState<FinanceSchoolLevel>(levelFilter);
  const [procQuarterFilter, setProcQuarterFilter] = useState<FinanceQuarter | 'ALL'>(quarterFilter);

  useEffect(() => {
    setProcLevelFilter(levelFilter);
  }, [levelFilter]);

  useEffect(() => {
    setProcQuarterFilter(quarterFilter);
  }, [quarterFilter]);

  // Procurement form state
  const [prLevel, setPrLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>(
    levelFilter === 'LOWER_SECONDARY' ? 'LOWER_SECONDARY' : 'HIGH_SCHOOL'
  );
  const [prQuarter, setPrQuarter] = useState<FinanceQuarter>(quarterFilter === 'ALL' ? 'Q1' : quarterFilter);
  const [prAccount, setPrAccount] = useState('60028');
  const [prActivityCode, setPrActivityCode] = useState('1');
  const [prSubActivityCode, setPrSubActivityCode] = useState('1.1');
  const [prActivityTitle, setPrActivityTitle] = useState('កិច្ចដំណើរការរដ្ឋបាល');
  const [prRequesterName, setPrRequesterName] = useState(user.nameKh);
  const [prRequesterRole, setPrRequesterRole] = useState(user.duty || 'ជាលេខាធិការ');
  const [prName, setPrName] = useState('');
  const [prSpec, setPrSpec] = useState('');
  const [prUnit, setPrUnit] = useState('រ៉ាម');
  const [prQty, setPrQty] = useState(10);
  const [prPrice, setPrPrice] = useState(20000);
  const [prSupplier, setPrSupplier] = useState('');
  const [prMonth, setPrMonth] = useState('មករា');

  const [prSourceRef, setPrSourceRef] = useState<{ teacherRequestId: string; itemIndex: number } | null>(null);

  // Material Distribution form state
  const [mdTitle, setMdTitle] = useState('តារាងបែងចែកសម្ភារៈការិយាល័យ និងសម្ភារៈបង្រៀនប្រចាំត្រីមាស');
  const [mdLevel, setMdLevel] = useState<FinanceSchoolLevel>('COMBINED');
  const [mdQuarter, setMdQuarter] = useState<FinanceQuarter>('Q1');
  const [mdRows, setMdRows] = useState<
    Array<{
      recipientName: string;
      departmentOrClass: string;
      itemName: string;
      unit: string;
      quantity: number;
      sourceMaterialRequestId?: string;
      sourceProcurementItemId?: string;
    }>
  >([{ recipientName: '', departmentOrClass: '', itemName: '', unit: 'រ៉ាម', quantity: 1 }]);

  const [selectedTeacherReqForProc, setSelectedTeacherReqForProc] = useState('');

  // Stage 1 -> Stage 2 pool (Teacher budget requests -> Procurement plan)
  const teacherReqPool = useMemo(
    () => computeRemainingTeacherRequestItems(data.teacherRequests, data.procurementItems),
    [data.teacherRequests, data.procurementItems]
  );

  // Stage 2 -> Stage 3 pool (Procurement -> Material Requests)
  const procForMaterialReqPool = useMemo(
    () => computeRemainingProcurementForMaterialRequest(data.procurementItems, data.materialRequests),
    [data.procurementItems, data.materialRequests]
  );

  // Stage 2 & 3 -> Stage 4 pool (Material stock & requests -> Material Distribution, live with staged mdRows)
  const distributionPool = useMemo(
    () =>
      computeRemainingForDistribution(
        data.procurementItems,
        data.materialRequests,
        data.materialDistributions,
        mdRows
      ),
    [data.procurementItems, data.materialRequests, data.materialDistributions, mdRows]
  );

  const distributionSavedPool = useMemo(
    () =>
      computeRemainingForDistribution(
        data.procurementItems,
        data.materialRequests,
        data.materialDistributions,
        []
      ),
    [data.procurementItems, data.materialRequests, data.materialDistributions]
  );

  const filteredProcurement = useMemo(
    () =>
      data.procurementItems.filter(
        (it) =>
          (procLevelFilter === 'COMBINED' || it.schoolLevel === procLevelFilter) &&
          (procQuarterFilter === 'ALL' || it.quarter === procQuarterFilter)
      ),
    [data.procurementItems, procLevelFilter, procQuarterFilter]
  );

  const savedProcurementPlans = data.procurementPlans || [];

  const handleSaveProcurementPlan = async () => {
    if (filteredProcurement.length === 0) {
      onNotify('មិនទាន់មានមុខសម្ភារៈក្នុងតារាងគ្រោងទិញសម្រាប់រក្សាទុកទេ!', 'error');
      return;
    }
    const first = filteredProcurement[0];
    const khDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
    const nextNum = String(savedProcurementPlans.length + 1).padStart(3, '0');
    const levelDesc =
      procLevelFilter === 'HIGH_SCHOOL'
        ? 'វិទ្យាល័យ'
        : procLevelFilter === 'LOWER_SECONDARY'
          ? 'អនុវិទ្យាល័យ'
          : 'វិទ្យាល័យ និងអនុវិទ្យាល័យ';
    const doc: FinanceProcurementPlanDoc = {
      id: `PPD-${Date.now()}`,
      docNumber: `${toKhmerNum(nextNum)}/${toKhmerNum(data.fiscalYear)} តគទ.វសណ`,
      title: `បញ្ជីរាយមុខទំនិញ-សកម្មភាព ដែលស្នើសុំទិញ សម្រាប់${levelDesc}`,
      schoolLevel: procLevelFilter,
      quarter: procQuarterFilter,
      fiscalYear: data.config.fiscalYear,
      requesterName: first?.requesterName || prRequesterName.trim() || data.config.accountantName,
      requesterRole: first?.requesterRole || prRequesterRole.trim() || 'លេខាធិការ',
      activityCode: first?.activityCode || prActivityCode.trim() || '១',
      subActivityCode: first?.subActivityCode || prSubActivityCode.trim() || '១.១',
      activityTitle: first?.activityTitle || prActivityTitle.trim() || 'កិច្ចដំណើរការរដ្ឋបាល',
      lunarDate: khDates.lunarLine,
      solarDate: khDates.solarLine,
      items: filteredProcurement.map((it) => ({ ...it })),
      totalRiels: filteredProcurement.reduce((s, it) => s + (it.totalRiels || 0), 0),
      createdAt: getTodayYmdLocal(),
    };
    await onSaveData(
      { ...data, procurementPlans: [doc, ...savedProcurementPlans] },
      'បានរក្សាទុកតារាងគ្រោងទិញសម្ភារៈសម្រាប់បោះពុម្ពម្ដងទៀត!'
    );
  };

  const handleDeleteSavedProcurementPlan = async (planId: string) => {
    await onSaveData(
      { ...data, procurementPlans: savedProcurementPlans.filter((p) => p.id !== planId) },
      'បានលុបតារាងគ្រោងទិញដែលបានរក្សាទុក!'
    );
  };

  const handleAddProcurement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prName.trim()) {
      onNotify('សូមបញ្ចូលឈ្មោះសម្ភារៈ!', 'error');
      return;
    }
    const qtyNum = Math.max(1, Number(prQty) || 1);
    if (prSourceRef) {
      const refEntry = teacherReqPool.entries.find(
        (x) => x.requestId === prSourceRef.teacherRequestId && x.itemIndex === prSourceRef.itemIndex
      );
      if (refEntry && qtyNum > refEntry.remainingQty) {
        onNotify(
          `ចំនួនសម្ភារៈ "${prName.trim()}" (${toKhmerNum(qtyNum)}) លើសចំនួនដែលនៅសល់ក្នុងពាក្យស្នើសុំ (${toKhmerNum(refEntry.remainingQty)} ${refEntry.unit})!`,
          'error'
        );
        return;
      }
    }
    const item: FinanceProcurementItem = {
      id: `PR-${Date.now()}`,
      schoolLevel: prLevel,
      quarter: prQuarter,
      accountCode: prAccount,
      activityCode: prActivityCode.trim() || undefined,
      subActivityCode: prSubActivityCode.trim() || undefined,
      activityTitle: prActivityTitle.trim() || undefined,
      requesterName: prRequesterName.trim() || undefined,
      requesterRole: prRequesterRole.trim() || undefined,
      itemName: prName.trim(),
      specification: prSpec.trim(),
      unit: prUnit.trim() || 'ឯកតា',
      quantity: qtyNum,
      unitPriceRiels: Math.max(0, Number(prPrice) || 0),
      totalRiels: qtyNum * Math.max(0, Number(prPrice) || 0),
      supplierName: prSupplier.trim(),
      plannedMonth: prMonth.trim(),
      status: 'PLANNED',
      ...(prSourceRef
        ? {
            sourceTeacherRequestId: prSourceRef.teacherRequestId,
            sourceTeacherRequestItemIndex: prSourceRef.itemIndex,
          }
        : {}),
    };
    await onSaveData(
      { ...data, procurementItems: [item, ...data.procurementItems] },
      'បានបន្ថែមមុខសម្ភារៈចូលតារាងគ្រោងទិញ!'
    );
    setPrName('');
    setPrSpec('');
    setPrSourceRef(null);
  };

  const handleCreateDistribution = async (e: React.FormEvent) => {
    e.preventDefault();
    const validRows = mdRows.filter((r) => r.recipientName.trim() && r.itemName.trim());
    if (validRows.length === 0) {
      onNotify('សូមបញ្ចូលឈ្មោះអ្នកទទួល និងឈ្មោះសម្ភារៈយ៉ាងតិច ១ ជួរ!', 'error');
      return;
    }

    // Prevent duplicate rows for the same recipient + item + unit
    const seenPairs = new Set<string>();
    for (const r of validRows) {
      const pairKey = `${normMaterialText(r.recipientName)}__${normMaterialItemKey(r.itemName, r.unit)}`;
      if (seenPairs.has(pairKey)) {
        onNotify(
          `អ្នកទទួល "${r.recipientName}" និងសម្ភារៈ "${r.itemName}" មានជាន់គ្នាក្នុងតារាង! សូមបញ្ចូលក្នុងជួរតែមួយ។`,
          'error'
        );
        return;
      }
      seenPairs.add(pairKey);
    }

    // Validate total quantity per catalog item does not exceed remaining stock
    const totalsByItem = new Map<string, { itemName: string; unit: string; qty: number }>();
    for (const r of validRows) {
      const key = normMaterialItemKey(r.itemName, r.unit);
      const prev = totalsByItem.get(key);
      totalsByItem.set(key, {
        itemName: r.itemName.trim(),
        unit: r.unit.trim() || 'ឯកតា',
        qty: (prev?.qty || 0) + Math.max(1, Number(r.quantity) || 1),
      });
    }
    for (const [key, reqAgg] of totalsByItem.entries()) {
      const catalogEntry = distributionSavedPool.catalog.find((c) => c.key === key);
      if (catalogEntry && reqAgg.qty > catalogEntry.remainingAfterSaved) {
        onNotify(
          `ចំនួនបែងចែក "${reqAgg.itemName}" (${toKhmerNum(reqAgg.qty)}) លើសចំនួនដែលនៅសល់ (${toKhmerNum(catalogEntry.remainingAfterSaved)} ${catalogEntry.unit})!`,
          'error'
        );
        return;
      }
    }

    const nextNum = String(data.materialDistributions.length + 1).padStart(3, '0');
    const khMdDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
    const doc: FinanceMaterialDistribution = {
      id: `MD-${Date.now()}`,
      docNumber: `${toKhmerNum(nextNum)}/${toKhmerNum(data.fiscalYear)} តបស.វសណ`,
      distributionDate: getTodayYmdLocal(),
      lunarDate: khMdDates.lunarLine,
      solarDate: khMdDates.solarLine,
      schoolLevel: mdLevel,
      quarter: mdQuarter,
      title: mdTitle.trim() || 'តារាងបែងចែកសម្ភារៈ',
      rows: validRows.map((r) => ({
        recipientName: r.recipientName.trim(),
        departmentOrClass: r.departmentOrClass.trim() || '-',
        itemName: r.itemName.trim(),
        unit: r.unit.trim() || 'ឯកតា',
        quantity: Math.max(1, Number(r.quantity) || 1),
        receivedDate: getTodayYmdLocal(),
        ...(r.sourceMaterialRequestId ? { sourceMaterialRequestId: r.sourceMaterialRequestId } : {}),
        ...(r.sourceProcurementItemId ? { sourceProcurementItemId: r.sourceProcurementItemId } : {}),
      })),
      preparedBy: data.config.accountantName,
      approvedBy: data.config.principalName,
      createdAt: getTodayYmdLocal(),
    };

    const nextDistributions = [doc, ...data.materialDistributions];
    const postDistCheck = computeRemainingForDistribution(
      data.procurementItems,
      data.materialRequests,
      nextDistributions,
      []
    );
    const stillPendingIds = new Set(postDistCheck.pendingRequests.map((p) => p.request.id));
    const touchedRequestIds = new Set(
      validRows.map((r) => r.sourceMaterialRequestId).filter((id): id is string => Boolean(id))
    );
    const updatedMaterialRequests = data.materialRequests.map((mr) => {
      if (
        mr.status !== 'REJECTED' &&
        mr.status !== 'ISSUED' &&
        (touchedRequestIds.has(mr.id) || !stillPendingIds.has(mr.id)) &&
        !stillPendingIds.has(mr.id)
      ) {
        return { ...mr, status: 'ISSUED' as const };
      }
      return mr;
    });

    await onSaveData(
      {
        ...data,
        materialDistributions: nextDistributions,
        materialRequests: updatedMaterialRequests,
      },
      'បានរក្សាទុកតារាងបែងចែកសម្ភារៈជោគជ័យ!'
    );
    setMdRows([{ recipientName: '', departmentOrClass: '', itemName: '', unit: 'រ៉ាម', quantity: 1 }]);
  };

  const reconcileMaterialRequestStatuses = (nextDistributions: FinanceMaterialDistribution[]) => {
    const check = computeRemainingForDistribution(
      data.procurementItems,
      data.materialRequests,
      nextDistributions,
      []
    );
    const pendingIds = new Set(check.pendingRequests.map((p) => p.request.id));
    return data.materialRequests.map((mr) => {
      if (mr.status === 'ISSUED' && pendingIds.has(mr.id)) {
        return { ...mr, status: 'APPROVED' as const };
      }
      return mr;
    });
  };

  const handleDeleteSavedDistributionRow = async (distId: string, rowIdx: number) => {
    const nextDistributions = data.materialDistributions
      .map((md) => {
        if (md.id !== distId) return md;
        const nextRows = md.rows.filter((_, idx) => idx !== rowIdx);
        return { ...md, rows: nextRows };
      })
      .filter((md) => md.rows.length > 0);
    const updatedMaterialRequests = reconcileMaterialRequestStatuses(nextDistributions);
    await onSaveData(
      {
        ...data,
        materialDistributions: nextDistributions,
        materialRequests: updatedMaterialRequests,
      },
      'បានលុបមុខសម្ភារៈចេញពីតារាងបែងចែកសម្ភារៈ!'
    );
  };

  const handleDeleteSavedDistributionDoc = async (distId: string) => {
    const nextDistributions = data.materialDistributions.filter((md) => md.id !== distId);
    const updatedMaterialRequests = reconcileMaterialRequestStatuses(nextDistributions);
    await onSaveData(
      {
        ...data,
        materialDistributions: nextDistributions,
        materialRequests: updatedMaterialRequests,
      },
      'បានលុបតារាងបែងចែកសម្ភារៈទាំងមូល!'
    );
  };

  const visibleMaterialRequests = canManageFinance || user.isAdmin
    ? data.materialRequests
    : data.materialRequests.filter((r) => r.requesterName === user.nameKh);

  return (
    <div className="space-y-5">
      {/* Sub-navigation segmented buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          {canManageFinance && (
            <button
              type="button"
              onClick={() => setSection('procurement')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                section === 'procurement'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              ១. តារាងគ្រោងទិញសម្ភារៈ ({toKhmerNum(filteredProcurement.length)})
            </button>
          )}
          <button
            type="button"
            onClick={() => setSection('request')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              section === 'request' || (!canManageFinance && section === 'procurement')
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            ២. ពាក្យស្នើសុំសម្ភារៈ ({toKhmerNum(visibleMaterialRequests.length)})
          </button>
          {canManageFinance && (
            <button
              type="button"
              onClick={() => setSection('distribution')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                section === 'distribution'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              ៣. តារាងបែងចែកសម្ភារៈ ({toKhmerNum(data.materialDistributions.length)})
            </button>
          )}
        </div>

        {section === 'procurement' && canManageFinance && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={procLevelFilter}
              onChange={(e) => setProcLevelFilter(e.target.value as FinanceSchoolLevel)}
              title="ជ្រើសរើសកម្រិតសាលាសម្រាប់បង្ហាញលើទម្រង់ផ្លូវការ"
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
            >
              <option value="COMBINED">សម្រាប់៖ វិទ្យាល័យ និងអនុវិទ្យាល័យ</option>
              <option value="HIGH_SCHOOL">សម្រាប់៖ វិទ្យាល័យ</option>
              <option value="LOWER_SECONDARY">សម្រាប់៖ អនុវិទ្យាល័យ</option>
            </select>
            <select
              value={procQuarterFilter}
              onChange={(e) => setProcQuarterFilter(e.target.value as FinanceQuarter | 'ALL')}
              title="ជ្រើសរើសត្រីមាស"
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">គ្រប់ត្រីមាស</option>
              {FINANCE_QUARTERS.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSaveProcurementPlan}
              className={BTN_SECONDARY}
              title="រក្សាទុកទុកបោះពុម្ពម្ដងទៀត"
            >
              <Save className="w-3.5 h-3.5 text-emerald-600" />
              រក្សាទុកតារាងគ្រោងទិញ
            </button>
            {onPreviewDocument && (
              <button
                type="button"
                onClick={() =>
                  onPreviewDocument({
                    title: 'បញ្ជីរាយមុខទំនិញ-សកម្មភាព ដែលស្នើសុំទិញ',
                    bodyHtml: buildProcurementPlanHtml(data.procurementItems, orgInfo, data.config, procLevelFilter, procQuarterFilter),
                    pdfFilename: `បញ្ជីគ្រោងទិញសម្ភារៈ_${data.config.fiscalYear}.pdf`,
                    landscape: false,
                  })
                }
                className={BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" />
                មើលទម្រង់ផ្លូវការ
              </button>
            )}
            <button
              type="button"
              onClick={() => printProcurementPlan(data.procurementItems, orgInfo, data.config, procLevelFilter, procQuarterFilter)}
              className={BTN_SECONDARY}
            >
              <Printer className="w-3.5 h-3.5" />
              បោះពុម្ព A4
            </button>
            <button
              type="button"
              disabled={busyPdf}
              onClick={async () => {
                setBusyPdf(true);
                try {
                  await exportProcurementPlanPdf(data.procurementItems, orgInfo, data.config, procLevelFilter, procQuarterFilter);
                  onNotify('បានទាញយក PDF តារាងគ្រោងទិញសម្ភារៈ!', 'success');
                } finally {
                  setBusyPdf(false);
                }
              }}
              className={BTN_PRIMARY}
            >
              <Download className="w-3.5 h-3.5" />
              ទាញយក PDF
            </button>
          </div>
        )}
      </div>

      {/* SECTION 1: PROCUREMENT PLAN */}
      {section === 'procurement' && canManageFinance && (
        <div className="space-y-5">
          <form
            onSubmit={handleAddProcurement}
            className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  បន្ថែមមុខសម្ភារៈចូលតារាងគ្រោងទិញ (MEF / MoEYS)
                </span>
                {data.teacherRequests.length > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      teacherReqPool.totalRemainingItemCount > 0
                        ? 'bg-blue-50 text-blue-800 border border-blue-200 dark:bg-blue-950/30 dark:text-blue-300 dark:border-blue-800'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                    }`}
                  >
                    {teacherReqPool.totalRemainingItemCount > 0
                      ? `សំណើថវិកា៖ នៅសល់ ${toKhmerNum(teacherReqPool.totalRemainingItemCount)} មុខ · ចំនួនសរុប ${toKhmerNum(teacherReqPool.totalRemainingUnits)}`
                      : 'បានទាញពីពាក្យស្នើសុំថវិកាអស់ហើយ (០ មុខ)'}
                  </span>
                )}
              </div>
              {teacherReqPool.availableGroups.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedTeacherReqForProc}
                    onChange={(e) => {
                      const reqId = e.target.value;
                      setSelectedTeacherReqForProc(reqId);
                      const grp = teacherReqPool.availableGroups.find((g) => g.request.id === reqId);
                      if (!grp) return;
                      const req = grp.request;
                      setPrLevel(req.schoolLevel === 'LOWER_SECONDARY' ? 'LOWER_SECONDARY' : 'HIGH_SCHOOL');
                      setPrQuarter(req.quarter);
                      setPrAccount(req.accountCode || '60028');
                      if (req.activityCode) setPrActivityCode(req.activityCode);
                      if (req.subActivityCode) setPrSubActivityCode(req.subActivityCode);
                      if (req.activityTitle) setPrActivityTitle(req.activityTitle);
                      if (req.requesterName) setPrRequesterName(req.requesterName);
                      if (req.requesterRole) setPrRequesterRole(req.requesterRole);
                      if (grp.remainingItems.length > 0) {
                        const first = grp.remainingItems[0];
                        setPrName(first.itemName);
                        setPrUnit(first.unit);
                        setPrQty(first.remainingQty);
                        setPrPrice(first.unitPriceRiels);
                        setPrSpec(req.purpose || '');
                        setPrSourceRef({ teacherRequestId: req.id, itemIndex: first.itemIndex });
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 text-slate-900 dark:text-slate-100 max-w-xs"
                  >
                    <option value="">
                      — ទាញពីពាក្យស្នើសុំថវិកា (នៅសល់ {toKhmerNum(teacherReqPool.availableGroups.length)} ច្បាប់) —
                    </option>
                    {teacherReqPool.availableGroups.map((g) => (
                      <option key={g.request.id} value={g.request.id}>
                        {g.request.requesterName} · {g.request.docNumber} (នៅសល់ {toKhmerNum(g.remainingItemCount)} មុខ · ចំនួន {toKhmerNum(g.remainingTotalQty)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedTeacherReqForProc}
                    onClick={async () => {
                      const grp = teacherReqPool.availableGroups.find(
                        (g) => g.request.id === selectedTeacherReqForProc
                      );
                      if (!grp || grp.remainingItems.length === 0) {
                        onNotify('ពាក្យស្នើសុំនេះត្រូវបានទាញចូលតារាងគ្រោងទិញអស់ហើយ!', 'info');
                        return;
                      }
                      const req = grp.request;
                      const newItems: FinanceProcurementItem[] = grp.remainingItems.map((it, i) => ({
                        id: `PR-${Date.now()}-${i}`,
                        schoolLevel: req.schoolLevel === 'LOWER_SECONDARY' ? 'LOWER_SECONDARY' : 'HIGH_SCHOOL',
                        quarter: req.quarter,
                        accountCode: req.accountCode || '60028',
                        activityCode: req.activityCode || undefined,
                        subActivityCode: req.subActivityCode || undefined,
                        activityTitle: req.activityTitle || undefined,
                        requesterName: req.requesterName || undefined,
                        requesterRole: req.requesterRole || undefined,
                        itemName: it.itemName,
                        specification: req.purpose || '',
                        unit: it.unit,
                        quantity: it.remainingQty,
                        unitPriceRiels: it.unitPriceRiels,
                        totalRiels: it.remainingQty * it.unitPriceRiels,
                        supplierName: '',
                        plannedMonth: prMonth.trim() || 'មករា',
                        status: 'PLANNED',
                        sourceTeacherRequestId: req.id,
                        sourceTeacherRequestItemIndex: it.itemIndex,
                      }));
                      await onSaveData(
                        { ...data, procurementItems: [...newItems, ...data.procurementItems] },
                        `បានទាញមុខសម្ភារៈដែលនៅសល់ ${toKhmerNum(newItems.length)} មុខ ចូលតារាងគ្រោងទិញ!`
                      );
                      setSelectedTeacherReqForProc('');
                      setPrSourceRef(null);
                      setPrName('');
                      setPrSpec('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    ទាញទាំងអស់ដែលនៅសល់
                  </button>
                </div>
              )}
            </div>
            {teacherReqPool.availableEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value=""
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const [reqId, idxStr] = val.split('::');
                    const entry = teacherReqPool.availableEntries.find(
                      (x) => x.requestId === reqId && x.itemIndex === Number(idxStr)
                    );
                    if (!entry) return;
                    setPrLevel(entry.schoolLevel);
                    setPrQuarter(entry.quarter);
                    setPrAccount(entry.accountCode || '60028');
                    if (entry.activityCode) setPrActivityCode(entry.activityCode);
                    if (entry.subActivityCode) setPrSubActivityCode(entry.subActivityCode);
                    if (entry.activityTitle) setPrActivityTitle(entry.activityTitle);
                    if (entry.requesterName) setPrRequesterName(entry.requesterName);
                    if (entry.requesterRole) setPrRequesterRole(entry.requesterRole);
                    setPrName(entry.itemName);
                    setPrUnit(entry.unit);
                    setPrQty(entry.remainingQty);
                    setPrPrice(entry.unitPriceRiels);
                    setPrSpec(entry.purpose || '');
                    setPrSourceRef({ teacherRequestId: entry.requestId, itemIndex: entry.itemIndex });
                  }}
                  className={INPUT_CLS}
                >
                  <option value="">
                    — ជ្រើសមុខសម្ភារៈ ១ មុខពីពាក្យស្នើសុំថវិកា (នៅសល់ {toKhmerNum(teacherReqPool.totalRemainingItemCount)} មុខ · ចំនួន {toKhmerNum(teacherReqPool.totalRemainingUnits)}) —
                  </option>
                  {teacherReqPool.availableEntries.map((entry) => (
                    <option key={`${entry.requestId}-${entry.itemIndex}`} value={`${entry.requestId}::${entry.itemIndex}`}>
                      {entry.itemName} — នៅសល់ {toKhmerNum(entry.remainingQty)} {entry.unit} (ដើម {toKhmerNum(entry.originalQty)} · {formatRiels(entry.unitPriceRiels)}) — {entry.requesterName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <datalist id="finance-unit-presets-sub">
              <option value="កេស" />
              <option value="ដុំ" />
              <option value="ដប" />
              <option value="ឡូ" />
              <option value="ប្រអប់" />
              <option value="រ៉ាម" />
              <option value="ដើម" />
              <option value="កញ្ចប់" />
              <option value="ឯកតា" />
            </datalist>
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <select value={prLevel} onChange={(e) => setPrLevel(e.target.value as any)} className={INPUT_CLS}>
                <option value="HIGH_SCHOOL">វិទ្យាល័យ</option>
                <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ</option>
              </select>
              <select value={prQuarter} onChange={(e) => setPrQuarter(e.target.value as any)} className={INPUT_CLS}>
                {FINANCE_QUARTERS.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
              <select value={prAccount} onChange={(e) => setPrAccount(e.target.value)} className={INPUT_CLS}>
                {MEF_ACCOUNT_CODES.map((a) => (
                  <option key={a.accountCode} value={a.accountCode}>
                    {toKhmerNum(a.accountCode)} · {a.shortName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="ឈ្មោះទំនិញ/សម្ភារៈ *"
                value={prName}
                onChange={(e) => {
                  const val = e.target.value;
                  setPrName(val);
                  if (prSourceRef) {
                    const refEntry = teacherReqPool.entries.find(
                      (x) => x.requestId === prSourceRef.teacherRequestId && x.itemIndex === prSourceRef.itemIndex
                    );
                    if (!refEntry || normMaterialText(refEntry.itemName) !== normMaterialText(val)) {
                      setPrSourceRef(null);
                    }
                  }
                }}
                className={`${INPUT_CLS} md:col-span-2`}
              />
              <input
                type="text"
                placeholder="ផ្សេងៗ / លក្ខណៈបច្ចេកទេស"
                value={prSpec}
                onChange={(e) => setPrSpec(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="text"
                list="finance-unit-presets-sub"
                placeholder="ឯកតា (កេស/ដុំ/ដប/ឡូ/រ៉ាម)"
                value={prUnit}
                onChange={(e) => setPrUnit(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="number"
                min={1}
                max={
                  prSourceRef
                    ? teacherReqPool.entries.find(
                        (x) => x.requestId === prSourceRef.teacherRequestId && x.itemIndex === prSourceRef.itemIndex
                      )?.remainingQty
                    : undefined
                }
                placeholder="ចំនួន"
                value={prQty}
                onChange={(e) => {
                  const raw = Math.max(1, Number(e.target.value) || 1);
                  if (prSourceRef) {
                    const refEntry = teacherReqPool.entries.find(
                      (x) => x.requestId === prSourceRef.teacherRequestId && x.itemIndex === prSourceRef.itemIndex
                    );
                    if (refEntry && refEntry.remainingQty > 0) {
                      setPrQty(Math.min(raw, refEntry.remainingQty));
                      return;
                    }
                  }
                  setPrQty(raw);
                }}
                className={INPUT_CLS}
              />
              <input
                type="number"
                min={0}
                placeholder="តម្លៃរាយ (៛)"
                value={prPrice}
                onChange={(e) => setPrPrice(Number(e.target.value))}
                className={INPUT_CLS}
              />
              <input
                type="text"
                placeholder="សកម្មភាពទី (ឧ. ១)"
                value={prActivityCode}
                onChange={(e) => setPrActivityCode(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="text"
                placeholder="សកម្មភាពរង (ឧ. ១.១)"
                value={prSubActivityCode}
                onChange={(e) => setPrSubActivityCode(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="text"
                placeholder="ឈ្មោះសកម្មភាព"
                value={prActivityTitle}
                onChange={(e) => setPrActivityTitle(e.target.value)}
                className={INPUT_CLS}
              />
              {canProxyStaff && (
                <select
                  value={staffList.some((s) => s.nameKh === prRequesterName) ? prRequesterName : ''}
                  onChange={(e) => {
                    const name = e.target.value;
                    if (!name) return;
                    const emp = staffList.find((s) => s.nameKh === name);
                    setPrRequesterName(name);
                    if (emp?.duty) setPrRequesterRole(emp.duty);
                  }}
                  title="ជ្រើសរើសបុគ្គលិកស្នើសុំ"
                  className={INPUT_CLS}
                >
                  <option value="">— ជ្រើសបុគ្គលិក —</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.nameKh}>
                      {s.nameKh}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                placeholder="អ្នកស្នើសុំ"
                value={prRequesterName}
                onChange={(e) => setPrRequesterName(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="text"
                placeholder="តួនាទីអ្នកស្នើសុំ"
                value={prRequesterRole}
                onChange={(e) => setPrRequesterRole(e.target.value)}
                className={INPUT_CLS}
              />
              <input
                type="text"
                placeholder="អ្នកផ្គត់ផ្គង់"
                value={prSupplier}
                onChange={(e) => setPrSupplier(e.target.value)}
                className={INPUT_CLS}
              />
              <input type="text" placeholder="ខែគ្រោងទិញ" value={prMonth} onChange={(e) => setPrMonth(e.target.value)} className={INPUT_CLS} />
              <button type="submit" className={`${BTN_PRIMARY} md:col-span-2`}>
                <Plus className="w-3.5 h-3.5" />
                បន្ថែម ({formatRiels((Number(prQty) || 0) * (Number(prPrice) || 0))})
              </button>
            </div>
          </form>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                  <th className="py-2.5 px-3 text-center w-10">ល.រ</th>
                  <th className="py-2.5 px-3 text-left">កម្រិត · ត្រីមាស</th>
                  <th className="py-2.5 px-3 text-center">អនុគណនី</th>
                  <th className="py-2.5 px-3 text-left">សម្ភារៈ និងបច្ចេកទេស</th>
                  <th className="py-2.5 px-3 text-center">ចំនួន</th>
                  <th className="py-2.5 px-3 text-right">តម្លៃឯកតា</th>
                  <th className="py-2.5 px-3 text-right">សរុប (រៀល)</th>
                  <th className="py-2.5 px-3 text-left">អ្នកផ្គត់ផ្គង់</th>
                  <th className="py-2.5 px-3 text-center">ស្ថានភាព</th>
                  <th className="py-2.5 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredProcurement.map((it, idx) => {
                  const reqPoolItem = procForMaterialReqPool.items.find((p) => p.procurement.id === it.id);
                  const distStockItem = distributionSavedPool.catalog.find(
                    (c) => c.key === normMaterialItemKey(it.itemName, it.unit)
                  );
                  return (
                  <tr key={it.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{toKhmerNum(idx + 1)}</td>
                    <td className="py-2 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {getSchoolLevelShort(it.schoolLevel)} · {getQuarterLabel(it.quarter)}
                    </td>
                    <td className="py-2 px-3 text-center font-mono font-semibold text-blue-700 dark:text-blue-400">
                      {toKhmerNum(it.accountCode)}
                    </td>
                    <td className="py-2 px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{it.itemName}</div>
                      {it.specification && <div className="text-[11px] text-slate-500">{it.specification}</div>}
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {toKhmerNum(it.quantity)} {it.unit}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        ស្នើសុំនៅសល់ {toKhmerNum(reqPoolItem?.remainingAfterSaved ?? it.quantity)} · ចែកនៅសល់{' '}
                        {toKhmerNum(distStockItem?.remainingAfterSaved ?? it.quantity)}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{formatRiels(it.unitPriceRiels)}</td>
                    <td className="py-2 px-3 text-right font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatRiels(it.totalRiels)}
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{it.supplierName || '-'}</td>
                    <td className="py-2 px-3 text-center">
                      <select
                        value={it.status}
                        onChange={(e) => {
                          const status = e.target.value as FinanceProcurementItem['status'];
                          onSaveData({
                            ...data,
                            procurementItems: data.procurementItems.map((x) =>
                              x.id === it.id ? { ...x, status } : x
                            ),
                          });
                        }}
                        className="px-2 py-1 text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="PLANNED">គ្រោងទិញ</option>
                        <option value="QUOTED">សម្រង់តម្លៃ</option>
                        <option value="APPROVED">អនុម័តរួច</option>
                        <option value="PURCHASED">បានទិញរួច</option>
                      </select>
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          onSaveData({
                            ...data,
                            procurementItems: data.procurementItems.filter((x) => x.id !== it.id),
                          })
                        }
                        className="p-1 text-slate-400 hover:text-red-600"
                        title="លុប"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
                {filteredProcurement.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      មិនទាន់មានទិន្នន័យគ្រោងទិញសម្ភារៈសម្រាប់តម្រងនេះទេ
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Saved Procurement Plans Archive for easy re-printing */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  បញ្ជីតារាងគ្រោងទិញសម្ភារៈដែលបានរក្សាទុក ({toKhmerNum(savedProcurementPlans.length)})
                </div>
                <div className="text-[11px] text-slate-500">
                  រក្សាទុកឯកសារតារាងគ្រោងទិញផ្លូវការ ដើម្បីងាយស្រួលមើល ឬបោះពុម្ពម្ដងទៀត
                </div>
              </div>
              <button
                type="button"
                onClick={handleSaveProcurementPlan}
                className={BTN_SECONDARY}
              >
                <Save className="w-3.5 h-3.5 text-emerald-600" />
                រក្សាទុកតារាងបច្ចុប្បន្ន
              </button>
            </div>
            {savedProcurementPlans.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-500">
                មិនទាន់មានតារាងគ្រោងទិញសម្ភារៈដែលបានរក្សាទុកទេ — ចុចប៊ូតុង «រក្សាទុកតារាងគ្រោងទិញ» ខាងលើដើម្បីរក្សាទុក។
              </div>
            ) : (
              <div className="space-y-2">
                {savedProcurementPlans.map((planDoc) => (
                  <div
                    key={planDoc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {planDoc.docNumber} — {planDoc.title}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {planDoc.schoolLevel === 'HIGH_SCHOOL'
                          ? 'វិទ្យាល័យ'
                          : planDoc.schoolLevel === 'LOWER_SECONDARY'
                            ? 'អនុវិទ្យាល័យ'
                            : 'វិទ្យាល័យ និងអនុវិទ្យាល័យ'}{' '}
                        · {planDoc.quarter === 'ALL' ? 'ប្រចាំឆ្នាំ' : getQuarterLabel(planDoc.quarter)} ·{' '}
                        {toKhmerNum(planDoc.items.length)} មុខ · សរុប {formatRiels(planDoc.totalRiels)} · ថ្ងៃរក្សាទុក{' '}
                        {toKhmerNum(planDoc.createdAt)}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {onPreviewDocument && (
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewDocument({
                              title: `${planDoc.docNumber} — ${planDoc.title}`,
                              bodyHtml: buildProcurementPlanDocHtml(planDoc, orgInfo, data.config),
                              pdfFilename: `បញ្ជីគ្រោងទិញសម្ភារៈ_${planDoc.docNumber}.pdf`,
                              landscape: false,
                            })
                          }
                          className={BTN_SECONDARY}
                        >
                          <Eye className="w-3.5 h-3.5" />
                          មើលទម្រង់ A4
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => printProcurementPlanDoc(planDoc, orgInfo, data.config)}
                        className={BTN_SECONDARY}
                      >
                        <Printer className="w-3.5 h-3.5" />
                        បោះពុម្ពម្ដងទៀត (A4)
                      </button>
                      <button
                        type="button"
                        disabled={busyPdf}
                        onClick={async () => {
                          setBusyPdf(true);
                          try {
                            await exportProcurementPlanDocPdf(planDoc, orgInfo, data.config);
                            onNotify('បានទាញយក PDF តារាងគ្រោងទិញសម្ភារៈ!', 'success');
                          } finally {
                            setBusyPdf(false);
                          }
                        }}
                        className={BTN_PRIMARY}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSavedProcurementPlan(planDoc.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        title="លុបតារាងដែលបានរក្សាទុក"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: MATERIAL REQUESTS */}
      {(section === 'request' || !canManageFinance) && (
        <MaterialRequestPanel
          data={data}
          orgInfo={orgInfo}
          user={user}
          staffList={staffList}
          canManageFinance={canManageFinance}
          onSaveData={onSaveData}
          onSubmitMaterialRequest={onSubmitMaterialRequest}
          onPreviewDocument={onPreviewDocument}
          onNotify={onNotify}
        />
      )}

      {/* SECTION 3: MATERIAL DISTRIBUTION SHEET */}
      {section === 'distribution' && canManageFinance && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateDistribution}
            className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  បង្កើតតារាងបែងចែកសម្ភារៈផ្លូវការ
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                    distributionPool.availableItemCount > 0
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                  }`}
                >
                  {distributionPool.availableItemCount > 0
                    ? `ស្តុកសម្រាប់ចែក៖ នៅសល់ ${toKhmerNum(distributionPool.availableItemCount)} មុខ · ចំនួនសរុប ${toKhmerNum(distributionPool.availableTotalUnits)}`
                    : 'សម្ភារៈក្នុងស្តុកត្រូវបានបែងចែកអស់ហើយ (០ មុខ)'}
                </span>
              </div>
              {distributionPool.pendingRequests.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const mrId = e.target.value;
                    if (!mrId) return;
                    const pending = distributionPool.pendingRequests.find((p) => p.request.id === mrId);
                    if (!pending || pending.remainingItems.length === 0) return;
                    const mr = pending.request;
                    setMdRows((prev) => {
                      const next = prev.filter((x) => x.recipientName.trim() || x.itemName.trim());
                      for (const it of pending.remainingItems) {
                        const pairKey = `${normMaterialText(mr.requesterName)}__${normMaterialItemKey(it.itemName, it.unit)}`;
                        const existIdx = next.findIndex(
                          (x) =>
                            `${normMaterialText(x.recipientName)}__${normMaterialItemKey(x.itemName, x.unit)}` === pairKey
                        );
                        if (existIdx >= 0) {
                          next[existIdx] = {
                            ...next[existIdx],
                            quantity: Math.max(1, Number(next[existIdx].quantity) || 0) + it.remainingQty,
                            sourceMaterialRequestId: next[existIdx].sourceMaterialRequestId || mr.id,
                            sourceProcurementItemId: next[existIdx].sourceProcurementItemId || it.sourceProcurementItemId,
                          };
                        } else {
                          next.push({
                            recipientName: mr.requesterName || '',
                            departmentOrClass: mr.departmentOrClass || mr.requesterRole || '',
                            itemName: it.itemName,
                            unit: it.unit || 'ឯកតា',
                            quantity: it.remainingQty,
                            sourceMaterialRequestId: mr.id,
                            sourceProcurementItemId: it.sourceProcurementItemId,
                          });
                        }
                      }
                      return next;
                    });
                    onNotify(
                      `បានទាញមុខសម្ភារៈដែលនៅសល់ ${toKhmerNum(pending.remainingItemCount)} មុខ (${toKhmerNum(pending.remainingTotalQty)}) ពីពាក្យស្នើសុំរបស់ ${mr.requesterName}!`,
                      'success'
                    );
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 text-slate-900 dark:text-slate-100 max-w-sm"
                >
                  <option value="">
                    — ទាញពីពាក្យស្នើសុំសម្ភារៈ (នៅសល់ {toKhmerNum(distributionPool.pendingRequestCount)} ច្បាប់ · {toKhmerNum(distributionPool.pendingRequestTotalItems)} មុខ) —
                  </option>
                  {distributionPool.pendingRequests.map((p) => (
                    <option key={p.request.id} value={p.request.id}>
                      {p.request.docNumber} · {p.request.requesterName} (នៅសល់ {toKhmerNum(p.remainingItemCount)} មុខ · ចំនួន {toKhmerNum(p.remainingTotalQty)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {distributionPool.availableCatalog.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mr-1">នៅសល់ក្នុងស្តុក៖</span>
                {distributionPool.availableCatalog.map((c) => (
                  <span
                    key={c.key}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] text-slate-700 dark:text-slate-300"
                  >
                    <span>{c.itemName}:</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {toKhmerNum(c.remainingAfterStaged)} {c.unit}
                    </span>
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={mdTitle}
                onChange={(e) => setMdTitle(e.target.value)}
                placeholder="ចំណងជើងតារាងបែងចែក"
                className={`${INPUT_CLS} md:col-span-2`}
              />
              <select value={mdLevel} onChange={(e) => setMdLevel(e.target.value as any)} className={INPUT_CLS}>
                <option value="COMBINED">ទាំងពីរកម្រិត</option>
                <option value="HIGH_SCHOOL">វិទ្យាល័យ</option>
                <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ</option>
              </select>
              <select value={mdQuarter} onChange={(e) => setMdQuarter(e.target.value as any)} className={INPUT_CLS}>
                {FINANCE_QUARTERS.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
            <datalist id="finance-material-catalog-names">
              {distributionPool.availableCatalog.map((m) => (
                <option key={m.key} value={m.itemName} />
              ))}
            </datalist>
            <datalist id="finance-unit-presets-dist">
              <option value="កេស" />
              <option value="ដុំ" />
              <option value="ដប" />
              <option value="ឡូ" />
              <option value="ប្រអប់" />
              <option value="រ៉ាម" />
              <option value="ដើម" />
              <option value="កញ្ចប់" />
              <option value="គ្រឿង" />
              <option value="ក្បាល" />
              <option value="ឯកតា" />
            </datalist>
            <div className="space-y-2">
              {mdRows.map((r, idx) => {
                const rowKey = normMaterialItemKey(r.itemName, r.unit);
                const rowCatalog = r.itemName.trim()
                  ? distributionPool.catalog.find((c) => c.key === rowKey)
                  : undefined;
                const rowMaxAllowed = rowCatalog
                  ? rowCatalog.remainingAfterStaged + Math.max(0, Number(r.quantity) || 0)
                  : undefined;
                const selectOptions = distributionPool.catalog.filter(
                  (c) => c.remainingAfterStaged > 0 || (r.itemName.trim() && c.key === rowKey)
                );
                return (
                <div key={idx} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-start">
                  <input
                    type="text"
                    placeholder="ឈ្មោះអ្នកទទួល/អង្គភាព *"
                    value={r.recipientName}
                    onChange={(e) =>
                      setMdRows((prev) => prev.map((x, i) => (i === idx ? { ...x, recipientName: e.target.value } : x)))
                    }
                    className={`${INPUT_CLS} md:col-span-3`}
                  />
                  <input
                    type="text"
                    placeholder="ថ្នាក់/ក្រុមបច្ចេកទេស"
                    value={r.departmentOrClass}
                    onChange={(e) =>
                      setMdRows((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, departmentOrClass: e.target.value } : x))
                      )
                    }
                    className={`${INPUT_CLS} md:col-span-2`}
                  />
                  <div className="md:col-span-4 space-y-1">
                    {selectOptions.length > 0 && (
                      <select
                        value={selectOptions.some((m) => m.key === rowKey) ? rowKey : ''}
                        onChange={(e) => {
                          const key = e.target.value;
                          if (!key) return;
                          const picked = distributionPool.catalog.find((m) => m.key === key);
                          if (!picked) return;
                          const currentOwnQty = rowKey === picked.key ? Math.max(0, Number(r.quantity) || 0) : 0;
                          const maxForRow = picked.remainingAfterStaged + currentOwnQty;
                          if (maxForRow <= 0) {
                            onNotify('មុខសម្ភារៈនេះត្រូវបានបែងចែកអស់ចំនួនហើយ!', 'info');
                            return;
                          }
                          setMdRows((prev) =>
                            prev.map((x, i) =>
                              i === idx
                                ? {
                                    ...x,
                                    itemName: picked.itemName,
                                    unit: picked.unit,
                                    quantity: Math.min(Math.max(1, Number(x.quantity) || 1), maxForRow),
                                    sourceProcurementItemId: picked.primaryProcurementId,
                                  }
                                : x
                            )
                          );
                        }}
                        className={`${INPUT_CLS} bg-slate-50 dark:bg-slate-900`}
                      >
                        <option value="">
                          — ជ្រើសពីបញ្ជីមុខសម្ភារៈ (នៅសល់ {toKhmerNum(distributionPool.availableItemCount)} មុខ · {toKhmerNum(distributionPool.availableTotalUnits)}) —
                        </option>
                        {selectOptions.map((m) => (
                          <option key={m.key} value={m.key}>
                            {m.itemName} ({m.unit}) — នៅសល់ {toKhmerNum(m.remainingAfterStaged)} {m.unit}
                          </option>
                        ))}
                      </select>
                    )}
                    <input
                      type="text"
                      list="finance-material-catalog-names"
                      placeholder="ឈ្មោះសម្ភារៈ *"
                      value={r.itemName}
                      onChange={(e) => {
                        const val = e.target.value;
                        const matched = distributionPool.catalog.find(
                          (m) => normMaterialText(m.itemName) === normMaterialText(val)
                        );
                        setMdRows((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? {
                                  ...x,
                                  itemName: val,
                                  unit: matched ? matched.unit : x.unit,
                                  sourceProcurementItemId: matched?.primaryProcurementId,
                                }
                              : x
                          )
                        );
                      }}
                      className={INPUT_CLS}
                    />
                  </div>
                  <input
                    type="text"
                    list="finance-unit-presets-dist"
                    placeholder="ឯកតា"
                    value={r.unit}
                    onChange={(e) =>
                      setMdRows((prev) => prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))
                    }
                    className={`${INPUT_CLS} md:col-span-1`}
                  />
                  <div className="md:col-span-2 space-y-1">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={rowMaxAllowed && rowMaxAllowed > 0 ? rowMaxAllowed : undefined}
                        value={r.quantity}
                        onChange={(e) => {
                          const raw = Math.max(1, Number(e.target.value) || 1);
                          const capped =
                            rowMaxAllowed !== undefined && rowMaxAllowed > 0 ? Math.min(raw, rowMaxAllowed) : raw;
                          setMdRows((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, quantity: capped } : x))
                          );
                        }}
                        className={INPUT_CLS}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setMdRows((prev) =>
                            prev.length > 1
                              ? prev.filter((_, i) => i !== idx)
                              : [{ recipientName: '', departmentOrClass: '', itemName: '', unit: 'រ៉ាម', quantity: 1 }]
                          )
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
                        title={mdRows.length > 1 ? 'លុបសម្ភារៈជួរនេះ' : 'សម្អាតជួរនេះ'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {rowCatalog && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        នៅសល់៖ <span className="font-bold text-emerald-700 dark:text-emerald-400">{toKhmerNum(rowCatalog.remainingAfterStaged)} {rowCatalog.unit}</span>
                      </div>
                    )}
                  </div>
                </div>
                );
              })}
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setMdRows((prev) => [
                      ...prev,
                      { recipientName: '', departmentOrClass: '', itemName: '', unit: 'រ៉ាម', quantity: 1 },
                    ])
                  }
                  className={BTN_SECONDARY}
                >
                  <Plus className="w-3.5 h-3.5" />
                  បន្ថែមអ្នកទទួល
                </button>
                <button type="submit" className={BTN_PRIMARY}>
                  <ClipboardList className="w-3.5 h-3.5" />
                  រក្សាទុកតារាងបែងចែកសម្ភារៈ
                </button>
              </div>
            </div>
          </form>

          <div className="space-y-3">
            {data.materialDistributions.map((md) => (
              <div
                key={md.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {md.docNumber} — {md.title}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {getSchoolLevelShort(md.schoolLevel)} · {getQuarterLabel(md.quarter)} · {toKhmerNum(md.distributionDate)} · ចំនួន {toKhmerNum(md.rows.length)} ជួរ
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onPreviewDocument && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewDocument({
                            title: `តារាងបែងចែកសម្ភារៈ — ${md.docNumber}`,
                            bodyHtml: buildMaterialDistributionHtml(md, orgInfo, data.config),
                            pdfFilename: `តារាងបែងចែកសម្ភារៈ_${md.docNumber}.pdf`,
                            landscape: true,
                          })
                        }
                        className={BTN_SECONDARY}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        មើលទម្រង់
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => printMaterialDistribution(md, orgInfo, data.config)}
                      className={BTN_SECONDARY}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      បោះពុម្ព A4
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await exportMaterialDistributionPdf(md, orgInfo, data.config);
                        onNotify('បានទាញយក PDF តារាងបែងចែកសម្ភារៈ!', 'success');
                      }}
                      className={BTN_PRIMARY}
                    >
                      <Download className="w-3.5 h-3.5" />
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSavedDistributionDoc(md.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold"
                      title="លុបតារាងបែងចែកនេះ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      លុបតារាង
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/60 border-y border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        <th className="py-1.5 px-2 text-center w-8">ល.រ</th>
                        <th className="py-1.5 px-2 text-left">អ្នកទទួល</th>
                        <th className="py-1.5 px-2 text-left">ថ្នាក់/ផ្នែក</th>
                        <th className="py-1.5 px-2 text-left">សម្ភារៈ</th>
                        <th className="py-1.5 px-2 text-center">ចំនួន</th>
                        <th className="py-1.5 px-2 text-center w-10">លុប</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {md.rows.map((r, i) => (
                        <tr key={i}>
                          <td className="py-1.5 px-2 text-center text-slate-500">{toKhmerNum(i + 1)}</td>
                          <td className="py-1.5 px-2 font-semibold">{r.recipientName}</td>
                          <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400">{r.departmentOrClass}</td>
                          <td className="py-1.5 px-2">{r.itemName}</td>
                          <td className="py-1.5 px-2 text-center font-semibold tabular-nums">
                            {toKhmerNum(r.quantity)} {r.unit}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteSavedDistributionRow(md.id, i)}
                              className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                              title="លុបសម្ភារៈនេះ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// TAB 7: CASH BOOK, BANK BOOK & PAYMENT VOUCHERS (MEF / MoEYS)
// ============================================================================
export function LedgerAndVouchersPanel({
  data,
  orgInfo,
  user,
  canManageFinance,
  levelFilter,
  quarterFilter,
  onSaveData,
  onPreviewDocument,
  onNotify,
}: SharedSubViewProps) {
  const [bookType, setBookType] = useState<'CASH' | 'BANK'>('CASH');
  const [entryDate, setEntryDate] = useState(getTodayYmdLocal());
  const [schoolLevel, setSchoolLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>('HIGH_SCHOOL');
  const [quarter, setQuarter] = useState<FinanceQuarter>(quarterFilter === 'ALL' ? 'Q1' : quarterFilter);
  const [accountCode, setAccountCode] = useState('6001');
  const [txType, setTxType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');

  const rowsWithBalance = useMemo(() => {
    const filtered = data.ledgerEntries
      .filter(
        (e) =>
          e.bookType === bookType &&
          (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter) &&
          (quarterFilter === 'ALL' || e.quarter === quarterFilter)
      )
      .sort((a, b) => a.entryDate.localeCompare(b.entryDate));
    let running = 0;
    return filtered.map((e) => {
      running += (e.incomeRiels || 0) - (e.expenseRiels || 0);
      return { ...e, balance: running };
    });
  }, [data.ledgerEntries, bookType, levelFilter, quarterFilter]);

  const totalIncome = rowsWithBalance.reduce((s, r) => s + (r.incomeRiels || 0), 0);
  const totalExpense = rowsWithBalance.reduce((s, r) => s + (r.expenseRiels || 0), 0);
  const closingBalance = totalIncome - totalExpense;

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Math.max(0, Number(amount) || 0);
    if (!description.trim() || numAmt <= 0) {
      onNotify('សូមបញ្ចូលបរិយាយប្រតិបត្តិការ និងទឹកប្រាក់ឱ្យបានត្រឹមត្រូវ!', 'error');
      return;
    }
    const prefix = `${txType === 'INCOME' ? 'RV' : 'PV'}-${bookType === 'CASH' ? 'C' : 'B'}`;
    const seq = String(data.ledgerEntries.filter((x) => x.bookType === bookType).length + 1).padStart(3, '0');
    const newEntry: FinanceLedgerEntry = {
      id: `LG-${Date.now()}`,
      bookType,
      entryDate,
      voucherNo: `${prefix}-${seq}`,
      schoolLevel,
      quarter,
      accountCode,
      description: description.trim(),
      counterparty: counterparty.trim() || '-',
      incomeRiels: txType === 'INCOME' ? numAmt : 0,
      expenseRiels: txType === 'EXPENSE' ? numAmt : 0,
      invoiceRef: invoiceRef.trim(),
      createdBy: user.nameKh,
    };
    await onSaveData(
      { ...data, ledgerEntries: [...data.ledgerEntries, newEntry] },
      `បានកត់ត្រា${bookType === 'CASH' ? 'សៀវភៅសាច់ប្រាក់' : 'សៀវភៅធនាគារ'} (${newEntry.voucherNo}) ជោគជ័យ!`
    );
    setAmount('');
    setDescription('');
    setCounterparty('');
    setInvoiceRef('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setBookType('CASH')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              bookType === 'CASH'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            សៀវភៅកត់ត្រាសាច់ប្រាក់ (Cash Book)
          </button>
          <button
            type="button"
            onClick={() => setBookType('BANK')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              bookType === 'BANK'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            សៀវភៅកត់ត្រាធនាគារ (Bank Book)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPreviewDocument && (
            <button
              type="button"
              onClick={() =>
                onPreviewDocument({
                  title: bookType === 'CASH' ? 'សៀវភៅកត់ត្រាសាច់ប្រាក់ (Cash Book)' : 'សៀវភៅកត់ត្រាធនាគារ (Bank Book)',
                  bodyHtml: buildLedgerBookHtml(data.ledgerEntries, bookType, orgInfo, data.config, levelFilter, quarterFilter),
                  pdfFilename: `${bookType === 'CASH' ? 'សៀវភៅសាច់ប្រាក់' : 'សៀវភៅធនាគារ'}_${data.config.fiscalYear}.pdf`,
                  landscape: true,
                })
              }
              className={BTN_SECONDARY}
            >
              <Eye className="w-3.5 h-3.5" />
              មើលទម្រង់ផ្លូវការ
            </button>
          )}
          <button
            type="button"
            onClick={() => printLedgerBook(data.ledgerEntries, bookType, orgInfo, data.config, levelFilter, quarterFilter)}
            className={BTN_SECONDARY}
          >
            <Printer className="w-3.5 h-3.5" />
            បោះពុម្ពសៀវភៅ A4
          </button>
          <button
            type="button"
            onClick={async () => {
              await exportLedgerBookPdf(data.ledgerEntries, bookType, orgInfo, data.config, levelFilter, quarterFilter);
              onNotify('បានទាញយក PDF សៀវភៅគណនេយ្យជោគជ័យ!', 'success');
            }}
            className={BTN_PRIMARY}
          >
            <Download className="w-3.5 h-3.5" />
            ទាញយក PDF
          </button>
        </div>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">សរុបចំណូល ({bookType === 'CASH' ? 'សាច់ប្រាក់' : 'ធនាគារ'})</div>
          <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
            {formatRiels(totalIncome)}
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">សរុបចំណាយ ({bookType === 'CASH' ? 'សាច់ប្រាក់' : 'ធនាគារ'})</div>
          <div className="text-lg font-bold text-red-700 dark:text-red-400 tabular-nums mt-0.5">
            {formatRiels(totalExpense)}
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] text-slate-500">សមតុល្យបច្ចុប្បន្ន</div>
          <div className="text-lg font-bold text-blue-700 dark:text-blue-400 tabular-nums mt-0.5">
            {formatRiels(closingBalance)}
          </div>
        </div>
      </div>

      {/* Add Ledger Entry Form */}
      {canManageFinance && (
        <form
          onSubmit={handleAddEntry}
          className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
            កត់ត្រាប្រតិបត្តិការថ្មីចូល{bookType === 'CASH' ? 'សៀវភៅសាច់ប្រាក់' : 'សៀវភៅធនាគារ'} (បង្កើតប័ណ្ណទូទាត់ដោយស្វ័យប្រវត្តិ)
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className={INPUT_CLS} />
            <select value={txType} onChange={(e) => setTxType(e.target.value as any)} className={INPUT_CLS}>
              <option value="EXPENSE">ចំណាយ (ប័ណ្ណទូទាត់ PV)</option>
              <option value="INCOME">ចំណូល (បង្កាន់ដៃ RV)</option>
            </select>
            <select value={schoolLevel} onChange={(e) => setSchoolLevel(e.target.value as any)} className={INPUT_CLS}>
              <option value="HIGH_SCHOOL">វិទ្យាល័យ</option>
              <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ</option>
            </select>
            <select value={quarter} onChange={(e) => setQuarter(e.target.value as any)} className={INPUT_CLS}>
              {FINANCE_QUARTERS.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
            <select value={accountCode} onChange={(e) => setAccountCode(e.target.value)} className={INPUT_CLS}>
              {MEF_ACCOUNT_CODES.map((a) => (
                <option key={a.accountCode} value={a.accountCode}>
                  {toKhmerNum(a.accountCode)} · {a.shortName}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={100}
              placeholder="ទឹកប្រាក់ (រៀល) *"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={INPUT_CLS}
            />
            <input
              type="text"
              placeholder="បរិយាយប្រតិបត្តិការ *"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${INPUT_CLS} md:col-span-3`}
            />
            <input
              type="text"
              placeholder="អ្នកទទួល/អ្នកផ្គត់ផ្គង់"
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              className={INPUT_CLS}
            />
            <input
              type="text"
              placeholder="លេខវិក្កយបត្រ/សែក"
              value={invoiceRef}
              onChange={(e) => setInvoiceRef(e.target.value)}
              className={INPUT_CLS}
            />
            <button type="submit" className={BTN_PRIMARY}>
              <BookOpen className="w-3.5 h-3.5" />
              កត់ត្រាប្រតិបត្តិការ
            </button>
          </div>
        </form>
      )}

      {/* Ledger Table */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
              <th className="py-2.5 px-3 text-center w-10">ល.រ</th>
              <th className="py-2.5 px-3 text-center">ថ្ងៃខែឆ្នាំ</th>
              <th className="py-2.5 px-3 text-center">សក្ខីបត្រ</th>
              <th className="py-2.5 px-3 text-center">កម្រិត · អនុគណនី</th>
              <th className="py-2.5 px-3 text-left">បរិយាយប្រតិបត្តិការ & ភាគី</th>
              <th className="py-2.5 px-3 text-right">ចំណូល</th>
              <th className="py-2.5 px-3 text-right">ចំណាយ</th>
              <th className="py-2.5 px-3 text-right">សមតុល្យបន្ត</th>
              <th className="py-2.5 px-3 text-center">ប័ណ្ណទូទាត់</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {rowsWithBalance.map((r, idx) => (
              <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{toKhmerNum(idx + 1)}</td>
                <td className="py-2 px-3 text-center whitespace-nowrap tabular-nums">{toKhmerNum(r.entryDate)}</td>
                <td className="py-2 px-3 text-center font-mono font-bold text-slate-800 dark:text-slate-200">{r.voucherNo}</td>
                <td className="py-2 px-3 text-center whitespace-nowrap">
                  {getSchoolLevelShort(r.schoolLevel)} · <span className="font-semibold text-blue-700 dark:text-blue-400">{toKhmerNum(r.accountCode)}</span>
                </td>
                <td className="py-2 px-3">
                  <div className="font-medium text-slate-900 dark:text-slate-100">{r.description}</div>
                  <div className="text-[11px] text-slate-500">
                    {r.counterparty}{r.invoiceRef ? ` · យោង៖ ${r.invoiceRef}` : ''}
                  </div>
                </td>
                <td className="py-2 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                  {r.incomeRiels > 0 ? formatRiels(r.incomeRiels) : '-'}
                </td>
                <td className="py-2 px-3 text-right tabular-nums text-red-700 dark:text-red-400 font-semibold">
                  {r.expenseRiels > 0 ? formatRiels(r.expenseRiels) : '-'}
                </td>
                <td className="py-2 px-3 text-right tabular-nums font-bold text-slate-900 dark:text-slate-100">
                  {formatRiels(r.balance)}
                </td>
                <td className="py-2 px-3">
                  <div className="flex items-center justify-center gap-1">
                    {onPreviewDocument && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewDocument({
                            title: `ប័ណ្ណទូទាត់ — ${r.voucherNo}`,
                            bodyHtml: buildPaymentVoucherHtml(r, orgInfo, data.config),
                            pdfFilename: `ប័ណ្ណទូទាត់_${r.voucherNo}.pdf`,
                            landscape: false,
                          })
                        }
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                        title="មើលទម្រង់ប័ណ្ណទូទាត់"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => printPaymentVoucher(r, orgInfo, data.config)}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                      title="បោះពុម្ពប័ណ្ណទូទាត់"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await exportPaymentVoucherPdf(r, orgInfo, data.config);
                        onNotify(`បានទាញយក PDF ប័ណ្ណ ${r.voucherNo}!`, 'success');
                      }}
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-blue-700 dark:text-blue-400"
                      title="ទាញយក PDF ប័ណ្ណទូទាត់"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {canManageFinance && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveData({
                            ...data,
                            ledgerEntries: data.ledgerEntries.filter((x) => x.id !== r.id),
                          })
                        }
                        className="p-1.5 text-slate-400 hover:text-red-600"
                        title="លុប"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {rowsWithBalance.length === 0 && (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  មិនទាន់មានប្រតិបត្តិការក្នុងសៀវភៅនេះនៅឡើយ
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// TAB 8: OFFICIAL MEF / MoEYS REPORTS, 3-VENDOR QUOTATIONS & COMMITTEE MINUTES
// ============================================================================
export function MefReportsPanel({
  data,
  orgInfo,
  canManageFinance,
  levelFilter,
  quarterFilter,
  onSaveData,
  onPreviewDocument,
  onNotify,
}: SharedSubViewProps) {
  const [sub, setSub] = useState<'execution' | 'quotation' | 'minutes'>('execution');

  // New Quotation state
  const [qtTitle, setQtTitle] = useState('');
  const [v1, setV1] = useState('បណ្ណាគារ ទី ១');
  const [v2, setV2] = useState('បណ្ណាគារ ទី ២');
  const [v3, setV3] = useState('បណ្ណាគារ ទី ៣');
  const [qtItemName, setQtItemName] = useState('');
  const [qtUnit, setQtUnit] = useState('រ៉ាម');
  const [qtQty, setQtQty] = useState(20);
  const [qtP1, setQtP1] = useState(20000);
  const [qtP2, setQtP2] = useState(21000);
  const [qtP3, setQtP3] = useState(22000);

  // New Minute state
  const [cmAgenda, setCmAgenda] = useState('');
  const [cmDiscussion, setCmDiscussion] = useState('');
  const [cmResText, setCmResText] = useState('');

  const executionRows = useMemo(() => {
    return MEF_ACCOUNT_CODES.map((acct) => {
      const planned = data.budgetLines
        .filter((b) => b.accountCode === acct.accountCode && (levelFilter === 'COMBINED' || b.schoolLevel === levelFilter))
        .reduce((sum, b) => {
          if (quarterFilter === 'Q1') return sum + b.q1Amount;
          if (quarterFilter === 'Q2') return sum + b.q2Amount;
          if (quarterFilter === 'Q3') return sum + b.q3Amount;
          if (quarterFilter === 'Q4') return sum + b.q4Amount;
          return sum + b.q1Amount + b.q2Amount + b.q3Amount + b.q4Amount;
        }, 0);
      const actual = data.ledgerEntries
        .filter(
          (e) =>
            e.accountCode === acct.accountCode &&
            e.expenseRiels > 0 &&
            !e.description.includes('ដកប្រាក់ពីធនាគារ') &&
            (levelFilter === 'COMBINED' || e.schoolLevel === levelFilter) &&
            (quarterFilter === 'ALL' || e.quarter === quarterFilter)
        )
        .reduce((sum, e) => sum + e.expenseRiels, 0);
      return { acct, planned, actual, remaining: planned - actual };
    }).filter((r) => r.planned > 0 || r.actual > 0);
  }, [data.budgetLines, data.ledgerEntries, levelFilter, quarterFilter]);

  const totPlanned = executionRows.reduce((s, r) => s + r.planned, 0);
  const totActual = executionRows.reduce((s, r) => s + r.actual, 0);

  const handleAddQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qtTitle.trim() || !qtItemName.trim()) {
      onNotify('សូមបញ្ចូលចំណងជើង និងឈ្មោះសម្ភារៈប្រៀបធៀប!', 'error');
      return;
    }
    const totals = [qtQty * qtP1, qtQty * qtP2, qtQty * qtP3];
    const minIdx = (totals.indexOf(Math.min(...totals)) + 1) as 1 | 2 | 3;
    const chosen = minIdx === 1 ? v1 : minIdx === 2 ? v2 : v3;
    const seq = String((data.quotations?.length || 0) + 1).padStart(3, '0');
    const khQtDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
    const newQt: FinanceQuotationComparison = {
      id: `QT-${Date.now()}`,
      docNumber: `${toKhmerNum(seq)}/${toKhmerNum(data.fiscalYear)} តបត.វសណ`,
      date: getTodayYmdLocal(),
      lunarDate: khQtDates.lunarLine,
      solarDate: khQtDates.solarLine,
      schoolLevel: levelFilter,
      quarter: quarterFilter === 'ALL' ? 'Q1' : quarterFilter,
      title: qtTitle.trim(),
      vendor1Name: v1.trim(),
      vendor2Name: v2.trim(),
      vendor3Name: v3.trim(),
      selectedVendorIndex: minIdx,
      selectionReason: `${chosen} ផ្ដល់តម្លៃសមរម្យទាបជាងគេ គុណភាពត្រឹមត្រូវ និងចេញវិក្កយបត្រផ្លូវការ។`,
      items: [
        {
          itemName: qtItemName.trim(),
          unit: qtUnit.trim() || 'ឯកតា',
          quantity: Math.max(1, Number(qtQty) || 1),
          vendor1Price: Math.max(0, Number(qtP1) || 0),
          vendor2Price: Math.max(0, Number(qtP2) || 0),
          vendor3Price: Math.max(0, Number(qtP3) || 0),
        },
      ],
    };
    await onSaveData(
      { ...data, quotations: [newQt, ...(data.quotations || [])] },
      'បានបង្កើតតារាងប្រៀបធៀបសម្រង់តម្លៃ ៣ ហាង!'
    );
    setQtTitle('');
    setQtItemName('');
  };

  const handleAddMinute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmAgenda.trim()) {
      onNotify('សូមបញ្ចូលរបៀបវារៈកិច្ចប្រជុំ!', 'error');
      return;
    }
    const seq = String((data.committeeMinutes?.length || 0) + 1).padStart(3, '0');
    const khCmDates = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
    const newCm: FinanceCommitteeMinute = {
      id: `CM-${Date.now()}`,
      docNumber: `${toKhmerNum(seq)}/${toKhmerNum(data.fiscalYear)} កហ.គហស`,
      meetingDate: getTodayYmdLocal(),
      meetingTime: '០៨:៣០ នាទីព្រឹក',
      location: `បន្ទប់ប្រជុំ${orgInfo.orgName}`,
      lunarDate: khCmDates.lunarLine,
      solarDate: khCmDates.solarLine,
      schoolLevel: levelFilter,
      quarter: quarterFilter === 'ALL' ? 'Q1' : quarterFilter,
      agendaTitle: cmAgenda.trim(),
      chairperson: data.config.principalName,
      secretary: data.config.accountantName,
      attendeesText: `${data.config.principalName} (ប្រធាន), ${data.config.committeeChairName}, ${data.config.accountantName} (គណនេយ្យករ), ${data.config.cashierName} (បេឡាករ)។`,
      discussionSummary: cmDiscussion.trim() || 'អង្គប្រជុំបានពិនិត្យ និងពិភាក្សាឯកភាពលើរបៀបវារៈហិរញ្ញវត្ថុសាលា។',
      resolutions: cmResText
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
    };
    await onSaveData(
      { ...data, committeeMinutes: [newCm, ...(data.committeeMinutes || [])] },
      'បានរក្សាទុកកំណត់ហេតុគណៈកម្មការហិរញ្ញវត្ថុ!'
    );
    setCmAgenda('');
    setCmDiscussion('');
    setCmResText('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSub('execution')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              sub === 'execution'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            ១. របាយការណ៍អនុវត្តថវិកា (MEF/MoEYS)
          </button>
          <button
            type="button"
            onClick={() => setSub('quotation')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              sub === 'quotation'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            ២. សម្រង់តម្លៃ ៣ ហាង ({toKhmerNum(data.quotations.length)})
          </button>
          <button
            type="button"
            onClick={() => setSub('minutes')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              sub === 'minutes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            ៣. កំណត់ហេតុគណៈកម្មការហិរញ្ញវត្ថុ ({toKhmerNum(data.committeeMinutes.length)})
          </button>
        </div>

        {sub === 'execution' && (
          <div className="flex flex-wrap items-center gap-2">
            {onPreviewDocument && (
              <button
                type="button"
                onClick={() =>
                  onPreviewDocument({
                    title: 'របាយការណ៍អនុវត្តចំណាយថវិកា (MEF/MoEYS)',
                    bodyHtml: buildMefExecutionReportHtml(data, orgInfo, levelFilter, quarterFilter),
                    pdfFilename: `របាយការណ៍អនុវត្តថវិកា_MEF_MoEYS_${data.fiscalYear}.pdf`,
                    landscape: true,
                  })
                }
                className={BTN_SECONDARY}
              >
                <Eye className="w-3.5 h-3.5" />
                មើលទម្រង់ផ្លូវការ
              </button>
            )}
            <button
              type="button"
              onClick={() => printMefExecutionReport(data, orgInfo, levelFilter, quarterFilter)}
              className={BTN_SECONDARY}
            >
              <Printer className="w-3.5 h-3.5" />
              បោះពុម្ពរបាយការណ៍ A4
            </button>
            <button
              type="button"
              onClick={async () => {
                await exportMefExecutionReportPdf(data, orgInfo, levelFilter, quarterFilter);
                onNotify('បានទាញយក PDF របាយការណ៍ MEF/MoEYS!', 'success');
              }}
              className={BTN_PRIMARY}
            >
              <Download className="w-3.5 h-3.5" />
              ទាញយក PDF
            </button>
          </div>
        )}
      </div>

      {/* 1. MEF/MoEYS Execution Report */}
      {sub === 'execution' && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-x-auto">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                របាយការណ៍ប្រតិបត្តិការថវិកាដំណើរការសាលារៀន (SOF — ទម្រង់ MEF & MoEYS)
              </div>
              <div className="text-[11px] text-slate-500">
                {getSchoolLevelLabel(levelFilter)} · {quarterFilter === 'ALL' ? 'បូកសរុបប្រចាំឆ្នាំ' : getQuarterLabel(quarterFilter)} · ឆ្នាំថវិកា {toKhmerNum(data.fiscalYear)}
              </div>
            </div>
            <div className="text-xs font-bold text-blue-700 dark:text-blue-400 tabular-nums">
              អនុវត្តបាន {totPlanned > 0 ? toKhmerNum(((totActual / totPlanned) * 100).toFixed(1)) : '០'}%
            </div>
          </div>
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                <th className="py-2.5 px-3 text-center w-10">ល.រ</th>
                <th className="py-2.5 px-3 text-center w-16">ជំពូក</th>
                <th className="py-2.5 px-3 text-center w-20">អនុគណនី</th>
                <th className="py-2.5 px-3 text-left">មុខសញ្ញាចំណាយតាមប្លង់គណនេយ្យសាធារណៈ</th>
                <th className="py-2.5 px-3 text-right">ឥណទានគ្រោង</th>
                <th className="py-2.5 px-3 text-right">ចំណាយជាក់ស្ដែង</th>
                <th className="py-2.5 px-3 text-right">ឥណទាននៅសល់</th>
                <th className="py-2.5 px-3 text-center w-20">អត្រា (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {executionRows.map((r, idx) => {
                const pct = r.planned > 0 ? ((r.actual / r.planned) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={r.acct.accountCode} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3 text-center text-slate-500 tabular-nums">{toKhmerNum(idx + 1)}</td>
                    <td className="py-2 px-3 text-center font-semibold">{toKhmerNum(r.acct.chapterCode)}</td>
                    <td className="py-2 px-3 text-center font-mono font-bold text-blue-700 dark:text-blue-400">
                      {toKhmerNum(r.acct.accountCode)}
                    </td>
                    <td className="py-2 px-3 text-slate-800 dark:text-slate-200">{r.acct.accountName}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{formatRiels(r.planned)}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatRiels(r.actual)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRiels(r.remaining)}
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums font-semibold">{toKhmerNum(pct)}%</td>
                  </tr>
                );
              })}
              <tr className="bg-slate-50 dark:bg-slate-800/70 font-bold">
                <td colSpan={4} className="py-2.5 px-3 text-right">
                  សរុបរួម (រៀល)
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">{formatRiels(totPlanned)}</td>
                <td className="py-2.5 px-3 text-right tabular-nums text-blue-700 dark:text-blue-400">
                  {formatRiels(totActual)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">{formatRiels(totPlanned - totActual)}</td>
                <td className="py-2.5 px-3 text-center tabular-nums">
                  {totPlanned > 0 ? toKhmerNum(((totActual / totPlanned) * 100).toFixed(1)) : '០'}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* 2. 3-Vendor Quotation Comparison */}
      {sub === 'quotation' && (
        <div className="space-y-4">
          {canManageFinance && (
            <form
              onSubmit={handleAddQuotation}
              className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                បង្កើតតារាងប្រៀបធៀបសម្រង់តម្លៃ ៣ ហាង (លទ្ធកម្មសាធារណៈ MEF)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  type="text"
                  placeholder="ចំណងជើងលទ្ធកម្ម *"
                  value={qtTitle}
                  onChange={(e) => setQtTitle(e.target.value)}
                  className={`${INPUT_CLS} md:col-span-4`}
                />
                <input type="text" placeholder="ហាងទី ១" value={v1} onChange={(e) => setV1(e.target.value)} className={INPUT_CLS} />
                <input type="text" placeholder="ហាងទី ២" value={v2} onChange={(e) => setV2(e.target.value)} className={INPUT_CLS} />
                <input type="text" placeholder="ហាងទី ៣" value={v3} onChange={(e) => setV3(e.target.value)} className={INPUT_CLS} />
                <input
                  type="text"
                  placeholder="ឈ្មោះសម្ភារៈ *"
                  value={qtItemName}
                  onChange={(e) => setQtItemName(e.target.value)}
                  className={INPUT_CLS}
                />
                <input type="text" placeholder="ឯកតា" value={qtUnit} onChange={(e) => setQtUnit(e.target.value)} className={INPUT_CLS} />
                <input
                  type="number"
                  min={1}
                  placeholder="ចំនួន"
                  value={qtQty}
                  onChange={(e) => setQtQty(Number(e.target.value))}
                  className={INPUT_CLS}
                />
                <input
                  type="number"
                  placeholder="តម្លៃហាង ១ (៛)"
                  value={qtP1}
                  onChange={(e) => setQtP1(Number(e.target.value))}
                  className={INPUT_CLS}
                />
                <input
                  type="number"
                  placeholder="តម្លៃហាង ២ (៛)"
                  value={qtP2}
                  onChange={(e) => setQtP2(Number(e.target.value))}
                  className={INPUT_CLS}
                />
                <input
                  type="number"
                  placeholder="តម្លៃហាង ៣ (៛)"
                  value={qtP3}
                  onChange={(e) => setQtP3(Number(e.target.value))}
                  className={INPUT_CLS}
                />
                <button type="submit" className={BTN_PRIMARY}>
                  <Scale className="w-3.5 h-3.5" />
                  បង្កើតតារាងប្រៀបធៀប
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {data.quotations.map((qt) => (
              <div
                key={qt.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {qt.docNumber} — {qt.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {qt.vendor1Name} · {qt.vendor2Name} · {qt.vendor3Name} · ជ្រើសរើស៖{' '}
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {qt.selectedVendorIndex === 1 ? qt.vendor1Name : qt.selectedVendorIndex === 2 ? qt.vendor2Name : qt.vendor3Name}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onPreviewDocument && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDocument({
                          title: `តារាងប្រៀបធៀបសម្រង់តម្លៃ — ${qt.docNumber}`,
                          bodyHtml: buildQuotationComparisonHtml(qt, orgInfo, data.config),
                          pdfFilename: `តារាងប្រៀបធៀបសម្រង់តម្លៃ_${qt.docNumber}.pdf`,
                          landscape: true,
                        })
                      }
                      className={BTN_SECONDARY}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      មើលទម្រង់
                    </button>
                  )}
                  <button type="button" onClick={() => printQuotationComparison(qt, orgInfo, data.config)} className={BTN_SECONDARY}>
                    <Printer className="w-3.5 h-3.5" />
                    បោះពុម្ព A4
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportQuotationComparisonPdf(qt, orgInfo, data.config);
                      onNotify('បានទាញយក PDF សម្រង់តម្លៃ ៣ ហាង!', 'success');
                    }}
                    className={BTN_PRIMARY}
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Finance Committee Meeting Minutes */}
      {sub === 'minutes' && (
        <div className="space-y-4">
          {canManageFinance && (
            <form
              onSubmit={handleAddMinute}
              className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                បង្កើតកំណត់ហេតុប្រជុំគណៈកម្មការគ្រប់គ្រងហិរញ្ញវត្ថុសាលារៀន
              </div>
              <input
                type="text"
                placeholder="របៀបវារៈ / ប្រធានបទកិច្ចប្រជុំ *"
                value={cmAgenda}
                onChange={(e) => setCmAgenda(e.target.value)}
                className={INPUT_CLS}
              />
              <textarea
                rows={2}
                placeholder="សង្ខេបខ្លឹមសារពិភាក្សា..."
                value={cmDiscussion}
                onChange={(e) => setCmDiscussion(e.target.value)}
                className={INPUT_CLS}
              />
              <textarea
                rows={3}
                placeholder="សេចក្ដីសម្រេចរបស់អង្គប្រជុំ (មួយជួរ = មួយចំណុច)..."
                value={cmResText}
                onChange={(e) => setCmResText(e.target.value)}
                className={INPUT_CLS}
              />
              <button type="submit" className={BTN_PRIMARY}>
                <Users className="w-3.5 h-3.5" />
                រក្សាទុកកំណត់ហេតុប្រជុំ
              </button>
            </form>
          )}

          <div className="space-y-3">
            {data.committeeMinutes.map((cm) => (
              <div
                key={cm.id}
                className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {cm.docNumber} — {cm.agendaTitle}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    ថ្ងៃទី {toKhmerNum(cm.meetingDate)} · {getQuarterLabel(cm.quarter)} · សេចក្ដីសម្រេច {toKhmerNum(cm.resolutions.length)} ចំណុច
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onPreviewDocument && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDocument({
                          title: `កំណត់ហេតុប្រជុំគណៈកម្មការហិរញ្ញវត្ថុ — ${cm.docNumber}`,
                          bodyHtml: buildFinanceCommitteeMinuteHtml(cm, orgInfo, data.config),
                          pdfFilename: `កំណត់ហេតុគណៈកម្មការហិរញ្ញវត្ថុ_${cm.docNumber}.pdf`,
                          landscape: false,
                        })
                      }
                      className={BTN_SECONDARY}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      មើលទម្រង់
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => printFinanceCommitteeMinute(cm, orgInfo, data.config)}
                    className={BTN_SECONDARY}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    បោះពុម្ព A4
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportFinanceCommitteeMinutePdf(cm, orgInfo, data.config);
                      onNotify('បានទាញយក PDF កំណត់ហេតុប្រជុំ!', 'success');
                    }}
                    className={BTN_PRIMARY}
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// Re-export icons for convenience if needed
export { FileSpreadsheet, FileText, formatRielsKh, getAccountDef };
