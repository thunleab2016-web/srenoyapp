import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  HandCoins,
  Package,
  Printer,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import type {
  Employee,
  FinanceLedgerEntry,
  FinanceLineItem,
  FinanceMaterialRequest,
  FinanceQuarter,
  FinanceSchoolLevel,
  FinanceTeacherRequest,
  OrgInfo,
  SchoolFinanceData,
  UserSession,
} from '../types';
import { getKhmerFormattedDates, toKhmerNum } from '../utils/khmer';
import { canRequestOnBehalfOfStaff } from '../utils/workspaceNavigation';
import { useUi } from './UiFeedback';
import {
  buildMaterialRequestHtml,
  buildTeacherBudgetRequestHtml,
  computeRemainingProcurementForMaterialRequest,
  exportMaterialRequestPdf,
  exportTeacherBudgetRequestPdf,
  FINANCE_QUARTERS,
  type FinancePreviewDoc,
  formatRielsNumLatin,
  getQuarterLabel,
  getSchoolLevelShort,
  getTodayYmdLocal,
  MEF_ACCOUNT_CODES,
  normMaterialItemKey,
  numberToKhmerWords,
  printMaterialRequest,
  printTeacherBudgetRequest,
  TEACHER_BUDGET_ACTIVITY_OPTIONS,
} from './financeDefaults';

const INPUT_CLS =
  'w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600';
const BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50';

export interface MaterialRequestPanelProps {
  data: SchoolFinanceData;
  orgInfo: OrgInfo;
  user: UserSession;
  staffList: Employee[];
  canManageFinance: boolean;
  saving?: boolean;
  onSaveData: (next: SchoolFinanceData, toastMsg?: string) => Promise<void>;
  onSubmitMaterialRequest?: (req: FinanceMaterialRequest, isEdit?: boolean) => Promise<void>;
  onPreviewDocument?: (doc: FinancePreviewDoc) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function MaterialRequestPanel({
  data,
  orgInfo,
  user,
  staffList,
  canManageFinance,
  saving = false,
  onSaveData,
  onSubmitMaterialRequest,
  onPreviewDocument,
  onNotify,
}: MaterialRequestPanelProps) {
  const canProxyStaff = useMemo(() => canRequestOnBehalfOfStaff(user), [user]);
  const initMrDates = useMemo(
    () => getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ'),
    [orgInfo.placeShort]
  );
  const defaultMrStockkeeper =
    data.config.stockkeeperName && data.config.stockkeeperName !== 'ឆ្មាំឃ្លាំង'
      ? data.config.stockkeeperName
      : data.config.cashierName || 'ធន់ លាប';

  const defaultStaff = useMemo(() => {
    if (canProxyStaff && user.nameKh === 'Admin' && staffList[0]) return staffList[0];
    return staffList.find((s) => s.nameKh === user.nameKh);
  }, [canProxyStaff, user.nameKh, staffList]);

  const [editingMrId, setEditingMrId] = useState<string | null>(null);
  const [mrLevel, setMrLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>('HIGH_SCHOOL');
  const [mrQuarter, setMrQuarter] = useState<FinanceQuarter>('Q1');
  const [mrRequestDate, setMrRequestDate] = useState(getTodayYmdLocal());
  const [mrRequesterName, setMrRequesterName] = useState(() => defaultStaff?.nameKh || user.nameKh);
  const [mrRequesterRole, setMrRequesterRole] = useState(
    () => defaultStaff?.duty || user.duty || 'គ្រូបង្រៀន'
  );
  const [mrDept, setMrDept] = useState(() =>
    defaultStaff?.homeroomClass
      ? `ថ្នាក់ទី ${defaultStaff.homeroomClass}`
      : user.homeroomClass
        ? `ថ្នាក់ទី ${user.homeroomClass}`
        : ''
  );
  const [mrRecipientTitle, setMrRecipientTitle] = useState(
    () => `លោកនាយក ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`
  );
  const [mrStockkeeperName, setMrStockkeeperName] = useState(defaultMrStockkeeper);
  const [mrApproverRole, setMrApproverRole] = useState('ប្រធាន គ.ម.ស');
  const [mrLunarDate, setMrLunarDate] = useState('');
  const [mrSolarDate, setMrSolarDate] = useState(initMrDates.solarLine);
  const [mrDatesManual, setMrDatesManual] = useState(false);
  const [mrPurpose, setMrPurpose] = useState('');
  const [mrItems, setMrItems] = useState<
    Array<{ itemName: string; unit: string; quantityRequested: number; sourceProcurementItemId?: string }>
  >([{ itemName: '', unit: 'រ៉ាម', quantityRequested: 1 }]);

  const selectedStaffOption = useMemo(
    () => (staffList.some((s) => s.nameKh === mrRequesterName) ? mrRequesterName : ''),
    [staffList, mrRequesterName]
  );

  const handleSelectStaffProxy = (nameKh: string) => {
    if (!nameKh) return;
    const emp = staffList.find((s) => s.nameKh === nameKh);
    setMrRequesterName(nameKh);
    if (emp) {
      setMrRequesterRole(emp.duty || 'គ្រូបង្រៀន');
      setMrDept(emp.homeroomClass ? `ថ្នាក់ទី ${emp.homeroomClass}` : '');
    }
  };

  const handleMrDateChange = (ymd: string) => {
    setMrRequestDate(ymd);
    if (!mrDatesManual && ymd) {
      const parsed = new Date(`${ymd}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        const kh = getKhmerFormattedDates(parsed, orgInfo.placeShort || 'ស្រែណូយ');
        setMrSolarDate(kh.solarLine);
      }
    }
  };

  const resetMrForm = () => {
    setEditingMrId(null);
    const today = getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(), orgInfo.placeShort || 'ស្រែណូយ');
    setMrRequestDate(today);
    setMrRequesterName(defaultStaff?.nameKh || user.nameKh);
    setMrRequesterRole(defaultStaff?.duty || user.duty || 'គ្រូបង្រៀន');
    setMrDept(
      defaultStaff?.homeroomClass
        ? `ថ្នាក់ទី ${defaultStaff.homeroomClass}`
        : user.homeroomClass
          ? `ថ្នាក់ទី ${user.homeroomClass}`
          : ''
    );
    setMrRecipientTitle(`លោកនាយក ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setMrStockkeeperName(defaultMrStockkeeper);
    setMrApproverRole('ប្រធាន គ.ម.ស');
    setMrLunarDate('');
    setMrSolarDate(kh.solarLine);
    setMrDatesManual(false);
    setMrPurpose('');
    setMrItems([{ itemName: '', unit: 'រ៉ាម', quantityRequested: 1 }]);
  };

  const procurementPool = useMemo(
    () =>
      computeRemainingProcurementForMaterialRequest(
        data.procurementItems,
        data.materialRequests,
        editingMrId || undefined,
        mrItems
      ),
    [data.procurementItems, data.materialRequests, editingMrId, mrItems]
  );

  const procurementPurposeOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ label: string; value: string }> = [];
    const formatPurpose = (raw: string) => {
      const clean = raw.trim();
      if (!clean) return '';
      if (clean.startsWith('ដើម្បី')) return clean;
      return `ដើម្បីបែងចែកបម្រើការប្រើប្រាស់ផ្នែក ${clean}`;
    };
    for (const pr of data.procurementItems) {
      const candidates = [pr.specification, pr.activityTitle, pr.note];
      for (const c of candidates) {
        const val = formatPurpose(c || '');
        if (!val || seen.has(val)) continue;
        seen.add(val);
        list.push({ label: `${val} (${pr.itemName})`, value: val });
      }
    }
    return list;
  }, [data.procurementItems]);

  const buildMaterialRequestFromForm = (
    validItems: Array<{ itemName: string; unit: string; quantityRequested: number; sourceProcurementItemId?: string }>
  ): FinanceMaterialRequest => {
    const existing = editingMrId ? data.materialRequests.find((x) => x.id === editingMrId) : undefined;
    const nextNum = String(data.materialRequests.length + 1).padStart(3, '0');
    const khMrDates = getKhmerFormattedDates(
      mrRequestDate ? new Date(`${mrRequestDate}T00:00:00`) : new Date(),
      orgInfo.placeShort || 'ស្រែណូយ'
    );
    return {
      id: existing?.id || `MR-${Date.now()}`,
      docNumber: existing?.docNumber || `${toKhmerNum(nextNum)}/${toKhmerNum(data.fiscalYear)} សសស`,
      requestDate: mrRequestDate || getTodayYmdLocal(),
      lunarDate: mrLunarDate.trim(),
      solarDate: mrSolarDate.trim() || khMrDates.solarLine,
      requesterName: canProxyStaff ? mrRequesterName.trim() || user.nameKh : user.nameKh,
      requesterRole: mrRequesterRole.trim() || 'គ្រូបង្រៀន',
      departmentOrClass: mrDept.trim(),
      schoolLevel: mrLevel,
      quarter: mrQuarter,
      purpose: mrPurpose.trim() || 'ដើម្បីបែងចែកបម្រើការប្រើប្រាស់ផ្នែក កិច្ចការងាររដ្ឋបាល',
      recipientTitle: mrRecipientTitle.trim() || `លោកនាយក ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`,
      stockkeeperName: mrStockkeeperName.trim() || defaultMrStockkeeper,
      approverRole: mrApproverRole.trim() || 'ប្រធាន គ.ម.ស',
      items: validItems.map((i) => ({
        itemName: i.itemName.trim(),
        unit: i.unit.trim() || 'ឯកតា',
        quantityRequested: Math.max(1, Number(i.quantityRequested) || 1),
        quantityApproved: Math.max(1, Number(i.quantityRequested) || 1),
        ...(i.sourceProcurementItemId ? { sourceProcurementItemId: i.sourceProcurementItemId } : {}),
      })),
      status: existing?.status || 'PENDING',
      approvedBy: existing?.approvedBy,
      createdAt: existing?.createdAt || getTodayYmdLocal(),
    };
  };

  const handleEditMaterialRequest = (mr: FinanceMaterialRequest) => {
    setEditingMrId(mr.id);
    setMrLevel(mr.schoolLevel);
    setMrQuarter(mr.quarter);
    setMrRequestDate(mr.requestDate || getTodayYmdLocal());
    setMrRequesterName(mr.requesterName || user.nameKh);
    setMrRequesterRole(mr.requesterRole || 'គ្រូបង្រៀន');
    setMrDept(mr.departmentOrClass || '');
    setMrRecipientTitle(mr.recipientTitle || `លោកនាយក ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setMrStockkeeperName(mr.stockkeeperName || defaultMrStockkeeper);
    setMrApproverRole(mr.approverRole || 'ប្រធាន គ.ម.ស');
    setMrLunarDate(mr.lunarDate && !mr.lunarDate.includes('....') ? mr.lunarDate : '');
    setMrSolarDate(mr.solarDate || initMrDates.solarLine);
    setMrDatesManual(true);
    setMrPurpose(mr.purpose || '');
    setMrItems(
      mr.items.length > 0
        ? mr.items.map((it) => ({
            itemName: it.itemName,
            unit: it.unit,
            quantityRequested: it.quantityRequested,
            sourceProcurementItemId: it.sourceProcurementItemId,
          }))
        : [{ itemName: '', unit: 'រ៉ាម', quantityRequested: 1 }]
    );
  };

  const handlePickProcurementItem = (procurementId: string) => {
    const foundStatus = procurementPool.items.find((p) => p.procurement.id === procurementId);
    if (!foundStatus || foundStatus.remainingAfterStaged <= 0) {
      onNotify('មុខសម្ភារៈនេះត្រូវបានជ្រើសរើសអស់ចំនួនហើយ!', 'info');
      return;
    }
    const p = foundStatus.procurement;
    const takeQty = foundStatus.remainingAfterStaged;
    const targetKey = normMaterialItemKey(p.itemName, p.unit);

    if (!mrPurpose.trim()) {
      const rawHint = (p.specification || p.activityTitle || '').trim();
      if (rawHint) {
        setMrPurpose(
          rawHint.startsWith('ដើម្បី') ? rawHint : `ដើម្បីបែងចែកបម្រើការប្រើប្រាស់ផ្នែក ${rawHint}`
        );
      }
    }

    setMrItems((prev) => {
      const nonEmpty = prev.filter((x) => x.itemName.trim());
      const existingIdx = nonEmpty.findIndex(
        (x) =>
          (x.sourceProcurementItemId && x.sourceProcurementItemId === p.id) ||
          normMaterialItemKey(x.itemName, x.unit) === targetKey
      );
      if (existingIdx >= 0) {
        return nonEmpty.map((x, i) =>
          i === existingIdx
            ? {
                ...x,
                sourceProcurementItemId: x.sourceProcurementItemId || p.id,
                quantityRequested: Math.max(1, Number(x.quantityRequested) || 0) + takeQty,
              }
            : x
        );
      }
      return [
        ...nonEmpty,
        {
          itemName: p.itemName,
          unit: p.unit || 'ឯកតា',
          quantityRequested: takeQty,
          sourceProcurementItemId: p.id,
        },
      ];
    });
  };

  const handleAddMaterialRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = mrItems.filter((i) => i.itemName.trim());
    if (!mrPurpose.trim() || validItems.length === 0) {
      onNotify('សូមបំពេញមូលហេតុ/គោលបំណង និងមុខសម្ភារៈយ៉ាងតិច ១ មុខ!', 'error');
      return;
    }

    // Prevent duplicate items in the same submission
    const seenKeys = new Set<string>();
    for (const it of validItems) {
      const k = it.sourceProcurementItemId || normMaterialItemKey(it.itemName, it.unit);
      if (seenKeys.has(k)) {
        onNotify(`មុខសម្ភារៈ "${it.itemName}" មានជាន់គ្នាក្នុងបញ្ជី! សូមបញ្ចូលក្នុងជួរតែមួយ។`, 'error');
        return;
      }
      seenKeys.add(k);
    }

    // Validate against remaining procurement stock when linked/matched
    const savedPool = computeRemainingProcurementForMaterialRequest(
      data.procurementItems,
      data.materialRequests,
      editingMrId || undefined,
      []
    );
    for (const it of validItems) {
      const reqQty = Math.max(1, Number(it.quantityRequested) || 1);
      const matchedPool = it.sourceProcurementItemId
        ? savedPool.items.find((p) => p.procurement.id === it.sourceProcurementItemId)
        : undefined;
      if (matchedPool && reqQty > matchedPool.remainingAfterSaved) {
        onNotify(
          `ចំនួនស្នើសុំ "${it.itemName}" (${toKhmerNum(reqQty)}) លើសចំនួនដែលនៅសល់ (${toKhmerNum(matchedPool.remainingAfterSaved)} ${it.unit})!`,
          'error'
        );
        return;
      }
    }

    const req = buildMaterialRequestFromForm(validItems);
    if (canManageFinance) {
      if (editingMrId) {
        await onSaveData(
          {
            ...data,
            materialRequests: data.materialRequests.map((x) => (x.id === editingMrId ? req : x)),
          },
          'បានកែប្រែពាក្យស្នើសុំសម្ភារៈជោគជ័យ!'
        );
      } else {
        await onSaveData(
          { ...data, materialRequests: [req, ...data.materialRequests] },
          'បានបង្កើតពាក្យស្នើសុំសម្ភារៈជោគជ័យ!'
        );
      }
    } else if (onSubmitMaterialRequest) {
      await onSubmitMaterialRequest(req, Boolean(editingMrId));
    }
    resetMrForm();
  };

  const visibleMaterialRequests = useMemo(
    () =>
      canManageFinance || user.isAdmin
        ? data.materialRequests
        : data.materialRequests.filter((r) => r.requesterName === user.nameKh),
    [canManageFinance, user.isAdmin, user.nameKh, data.materialRequests]
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <form
        onSubmit={handleAddMaterialRequest}
        className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {editingMrId ? 'កែប្រែពាក្យស្នើសុំសម្ភារៈផ្លូវការ (A4)' : 'បង្កើតពាក្យស្នើសុំសម្ភារៈផ្លូវការ (A4)'}
          </div>
          {editingMrId && (
            <button
              type="button"
              onClick={resetMrForm}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              បោះបង់ការកែប្រែ
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កម្រិតសាលា</label>
            <select value={mrLevel} onChange={(e) => setMrLevel(e.target.value as any)} className={INPUT_CLS}>
              <option value="HIGH_SCHOOL">វិទ្យាល័យ</option>
              <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ត្រីមាស</label>
            <select value={mrQuarter} onChange={(e) => setMrQuarter(e.target.value as any)} className={INPUT_CLS}>
              {FINANCE_QUARTERS.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>

          {canProxyStaff && (
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-blue-700 dark:text-blue-400 mb-1">
                ជ្រើសរើសបុគ្គលិក (ស្នើសុំជំនួស)
              </label>
              <select
                value={selectedStaffOption}
                onChange={(e) => handleSelectStaffProxy(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">— ជ្រើសឈ្មោះបុគ្គលិក ឬវាយបញ្ចូលខាងក្រោម —</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.nameKh}>
                    {s.nameKh}
                    {s.duty ? ` (${s.duty})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កាលបរិច្ឆេទស្នើសុំ</label>
            <input
              type="date"
              value={mrRequestDate}
              onChange={(e) => handleMrDateChange(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឈ្មោះអ្នកស្នើសុំ</label>
            <input
              type="text"
              value={mrRequesterName}
              readOnly={!canProxyStaff}
              onChange={(e) => {
                if (canProxyStaff) setMrRequesterName(e.target.value);
              }}
              placeholder="ឧ. នួន រតនា"
              className={`${INPUT_CLS} ${!canProxyStaff ? 'bg-slate-50 dark:bg-slate-900/60 font-semibold' : ''}`}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">តួនាទី</label>
            <input
              type="text"
              value={mrRequesterRole}
              onChange={(e) => setMrRequesterRole(e.target.value)}
              placeholder="ឧ. គ្រូបង្រៀន"
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ថ្នាក់ / ក្រុមបច្ចេកទេស</label>
            <input
              type="text"
              value={mrDept}
              onChange={(e) => setMrDept(e.target.value)}
              placeholder="ស្រេចចិត្ត"
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">សូមគោរពជូន</label>
            <input
              type="text"
              value={mrRecipientTitle}
              onChange={(e) => setMrRecipientTitle(e.target.value)}
              placeholder="លោកនាយក វិទ្យាល័យ ស្រែណូយ"
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">បញ្ជីមុខសម្ភារៈ</span>
            <div className="flex items-center gap-2">
              {procurementPool.availableCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = procurementPool.availableItems.filter(
                      (p) => p.procurement.schoolLevel === mrLevel && p.procurement.quarter === mrQuarter
                    );
                    const source = matched.length > 0 ? matched : procurementPool.availableItems;
                    setMrItems((prev) => {
                      const next = prev.filter((x) => x.itemName.trim());
                      for (const st of source) {
                        const p = st.procurement;
                        const takeQty = st.remainingAfterStaged;
                        if (takeQty <= 0) continue;
                        const targetKey = normMaterialItemKey(p.itemName, p.unit);
                        const existIdx = next.findIndex(
                          (x) =>
                            (x.sourceProcurementItemId && x.sourceProcurementItemId === p.id) ||
                            normMaterialItemKey(x.itemName, x.unit) === targetKey
                        );
                        if (existIdx >= 0) {
                          next[existIdx] = {
                            ...next[existIdx],
                            sourceProcurementItemId: next[existIdx].sourceProcurementItemId || p.id,
                            quantityRequested: Math.max(1, Number(next[existIdx].quantityRequested) || 0) + takeQty,
                          };
                        } else {
                          next.push({
                            itemName: p.itemName,
                            unit: p.unit || 'ឯកតា',
                            quantityRequested: takeQty,
                            sourceProcurementItemId: p.id,
                          });
                        }
                      }
                      return next.length > 0 ? next : [{ itemName: '', unit: 'រ៉ាម', quantityRequested: 1 }];
                    });
                    onNotify(`បានទាញមុខសម្ភារៈ ${toKhmerNum(source.length)} មុខដែលនៅសល់ពីតារាងគ្រោងទិញ!`, 'success');
                  }}
                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  + ទាញទាំងអស់ ({toKhmerNum(procurementPool.availableCount)} មុខ · {toKhmerNum(procurementPool.availableUnits)})
                </button>
              )}
              <button
                type="button"
                onClick={() => setMrItems((prev) => [...prev, { itemName: '', unit: 'គ្រឿង', quantityRequested: 1 }])}
                className="text-[11px] font-semibold text-blue-700 hover:underline"
              >
                + បន្ថែមជួរ
              </button>
            </div>
          </div>

          {data.procurementItems.length > 0 && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                <span className="font-bold text-emerald-800 dark:text-emerald-300">
                  {procurementPool.availableCount > 0
                    ? `ស្តុកពីតារាងគ្រោងទិញ៖ នៅសល់ ${toKhmerNum(procurementPool.availableCount)} មុខ · ចំនួនសរុប ${toKhmerNum(procurementPool.availableUnits)}`
                    : 'សម្ភារៈពីតារាងគ្រោងទិញត្រូវបានជ្រើសរើសអស់ហើយ (០ មុខ)'}
                </span>
              </div>

              {procurementPool.availableCount > 0 && (
                <>
                  <select
                    value=""
                    onChange={(e) => {
                      const pid = e.target.value;
                      if (!pid) return;
                      handlePickProcurementItem(pid);
                    }}
                    className={`${INPUT_CLS} border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-950`}
                  >
                    <option value="">
                      — ជ្រើសមុខសម្ភារៈពីតារាងគ្រោងទិញ (នៅសល់ {toKhmerNum(procurementPool.availableCount)} មុខ · {toKhmerNum(procurementPool.availableUnits)}) —
                    </option>
                    {procurementPool.availableItems.map((st) => (
                      <option key={st.procurement.id} value={st.procurement.id}>
                        {st.procurement.itemName} — នៅសល់ {toKhmerNum(st.remainingAfterStaged)} {st.procurement.unit} (ដើម {toKhmerNum(st.originalQty)}) · {getSchoolLevelShort(st.procurement.schoolLevel)}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1.5">
                    {procurementPool.availableItems.map((st) => (
                      <button
                        key={st.procurement.id}
                        type="button"
                        onClick={() => handlePickProcurementItem(st.procurement.id)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200 transition-colors"
                      >
                        <span>+ {st.procurement.itemName}:</span>
                        <span className="font-bold">នៅសល់ {toKhmerNum(st.remainingAfterStaged)} {st.procurement.unit}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <datalist id="finance-procurement-item-names-mr">
            {procurementPool.availableItems.map((st) => (
              <option key={st.procurement.id} value={st.procurement.itemName} />
            ))}
          </datalist>
          <datalist id="finance-unit-presets-mr">
            <option value="គ្រឿង" />
            <option value="កេស" />
            <option value="ក្បាល" />
            <option value="រ៉ាម" />
            <option value="ដុំ" />
            <option value="ដើម" />
            <option value="ប្រអប់" />
            <option value="កញ្ចប់" />
            <option value="ដប" />
            <option value="ឯកតា" />
          </datalist>
          {mrItems.map((it, idx) => {
            const linkedStatus = it.sourceProcurementItemId
              ? procurementPool.items.find((p) => p.procurement.id === it.sourceProcurementItemId)
              : undefined;
            const maxAllowed = linkedStatus ? linkedStatus.remainingAfterSaved : undefined;
            const overLimit = maxAllowed !== undefined && it.quantityRequested > maxAllowed;
            return (
              <div key={idx} className="space-y-1">
                <div className="grid grid-cols-12 gap-1.5 items-center">
                  <input
                    type="text"
                    list="finance-procurement-item-names-mr"
                    placeholder="ឈ្មោះសម្ភារៈ"
                    value={it.itemName}
                    onChange={(e) => {
                      const val = e.target.value;
                      const matchedProc = procurementPool.availableItems.find(
                        (st) => st.procurement.itemName.trim() === val.trim()
                      );
                      setMrItems((prev) =>
                        prev.map((x, i) =>
                          i === idx
                            ? {
                                ...x,
                                itemName: val,
                                unit: matchedProc ? matchedProc.procurement.unit : x.unit,
                                sourceProcurementItemId: matchedProc ? matchedProc.procurement.id : undefined,
                              }
                            : x
                        )
                      );
                    }}
                    className={`${INPUT_CLS} col-span-6`}
                  />
                  <input
                    type="number"
                    min={1}
                    max={maxAllowed}
                    value={it.quantityRequested}
                    onChange={(e) => {
                      const raw = Math.max(1, Number(e.target.value) || 1);
                      const nextVal = maxAllowed !== undefined ? Math.min(raw, Math.max(1, maxAllowed)) : raw;
                      setMrItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, quantityRequested: nextVal } : x))
                      );
                    }}
                    className={`${INPUT_CLS} col-span-2 ${overLimit ? 'border-red-500 text-red-600' : ''}`}
                  />
                  <input
                    type="text"
                    list="finance-unit-presets-mr"
                    placeholder="ឯកតា"
                    value={it.unit}
                    onChange={(e) =>
                      setMrItems((prev) => prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))
                    }
                    className={`${INPUT_CLS} ${mrItems.length > 1 ? 'col-span-3' : 'col-span-4'}`}
                  />
                  {mrItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setMrItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 inline-flex items-center justify-center p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      title="លុបជួរនេះ"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {maxAllowed !== undefined && (
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 pl-1">
                    អតិបរមាដែលអាចស្នើសុំបាន៖ <span className="font-bold text-emerald-700 dark:text-emerald-400">{toKhmerNum(maxAllowed)} {it.unit}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
            មូលហេតុ *
          </label>
          {procurementPurposeOptions.length > 0 && (
            <select
              value={procurementPurposeOptions.some((o) => o.value === mrPurpose) ? mrPurpose : ''}
              onChange={(e) => {
                if (e.target.value) setMrPurpose(e.target.value);
              }}
              className={`${INPUT_CLS} border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20`}
            >
              <option value="">— ទាញមូលហេតុពីតារាងគ្រោងទិញសម្ភារៈ ({toKhmerNum(procurementPurposeOptions.length)}) —</option>
              {procurementPurposeOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            placeholder="ឧ. ដើម្បីបែងចែកបម្រើការប្រើប្រាស់ផ្នែក កិច្ចការងាររដ្ឋបាល"
            value={mrPurpose}
            onChange={(e) => setMrPurpose(e.target.value)}
            className={INPUT_CLS}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឈ្មោះឆ្មាំឃ្លាំង</label>
            <input
              type="text"
              value={mrStockkeeperName}
              onChange={(e) => setMrStockkeeperName(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">តួនាទីអ្នកអនុម័ត</label>
            <input
              type="text"
              value={mrApproverRole}
              onChange={(e) => setMrApproverRole(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កាលបរិច្ឆេទសុរិយគតិ</label>
            <input
              type="text"
              value={mrSolarDate}
              onChange={(e) => {
                setMrDatesManual(true);
                setMrSolarDate(e.target.value);
              }}
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onPreviewDocument && (
            <button
              type="button"
              onClick={() => {
                const validItems = mrItems.filter((i) => i.itemName.trim());
                const draft = buildMaterialRequestFromForm(
                  validItems.length > 0 ? validItems : [{ itemName: 'សម្ភារៈ', unit: 'គ្រឿង', quantityRequested: 1 }]
                );
                onPreviewDocument({
                  title: `ពាក្យស្នើសុំសម្ភារៈ — ${draft.requesterName}`,
                  bodyHtml: buildMaterialRequestHtml(draft, orgInfo, data.config),
                  pdfFilename: `ពាក្យស្នើសុំសម្ភារៈ_${draft.requesterName}.pdf`,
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
              const validItems = mrItems.filter((i) => i.itemName.trim());
              const draft = buildMaterialRequestFromForm(
                validItems.length > 0 ? validItems : [{ itemName: 'សម្ភារៈ', unit: 'គ្រឿង', quantityRequested: 1 }]
              );
              printMaterialRequest(draft, orgInfo, data.config);
            }}
            className={BTN_SECONDARY}
          >
            <Printer className="w-3.5 h-3.5" />
            បោះពុម្ពភ្លាម
          </button>
          <button type="submit" disabled={saving} className={`${BTN_PRIMARY} flex-1`}>
            <Package className="w-4 h-4" />
            {editingMrId ? 'រក្សាទុកការកែប្រែ' : 'រក្សាទុក និងដាក់ពាក្យស្នើសុំសម្ភារៈ'}
          </button>
        </div>
      </form>

      <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
          បញ្ជីពាក្យស្នើសុំសម្ភារៈដែលបានរក្សាទុក ({toKhmerNum(visibleMaterialRequests.length)})
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {visibleMaterialRequests.map((mr) => {
            const canEditThis =
              canManageFinance ||
              (mr.status === 'PENDING' && (user.isAdmin || mr.requesterName === user.nameKh));
            return (
              <div key={mr.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {mr.requesterName}
                      {mr.departmentOrClass ? ` (${mr.departmentOrClass})` : ''} · {mr.docNumber}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {getSchoolLevelShort(mr.schoolLevel)} · {getQuarterLabel(mr.quarter)} · {toKhmerNum(mr.requestDate)} · {mr.purpose}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-bold ${
                      mr.status === 'ISSUED' || mr.status === 'APPROVED'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : mr.status === 'REJECTED'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {mr.status === 'PENDING'
                      ? 'រង់ចាំអនុម័ត'
                      : mr.status === 'APPROVED'
                        ? 'បានអនុម័ត'
                        : mr.status === 'ISSUED'
                          ? 'បានបើកផ្ដល់រួច'
                          : 'បានបដិសេធ'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-700 dark:text-slate-300">
                  {mr.items.map((x, idx) => (
                    <span key={idx}>
                      {idx > 0 ? ' · ' : ''}
                      {x.itemName} ({x.quantityRequested} {x.unit})
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onPreviewDocument && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDocument({
                          title: `ពាក្យស្នើសុំសម្ភារៈ — ${mr.requesterName}`,
                          bodyHtml: buildMaterialRequestHtml(mr, orgInfo, data.config),
                          pdfFilename: `ពាក្យស្នើសុំសម្ភារៈ_${mr.requesterName}.pdf`,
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
                    onClick={() => printMaterialRequest(mr, orgInfo, data.config)}
                    className={BTN_SECONDARY}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    បោះពុម្ព A4
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportMaterialRequestPdf(mr, orgInfo, data.config);
                      onNotify('បានទាញយក PDF ពាក្យស្នើសុំសម្ភារៈ!', 'success');
                    }}
                    className={BTN_SECONDARY}
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                  {canEditThis && (
                    <button
                      type="button"
                      onClick={() => handleEditMaterialRequest(mr)}
                      className={BTN_SECONDARY}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      កែប្រែ
                    </button>
                  )}
                  {canManageFinance && mr.status === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSaveData(
                          {
                            ...data,
                            materialRequests: data.materialRequests.map((x) =>
                              x.id === mr.id ? { ...x, status: 'APPROVED', approvedBy: user.nameKh } : x
                            ),
                          },
                          'បានអនុម័តពាក្យស្នើសុំសម្ភារៈ!'
                        )
                      }
                      className={BTN_PRIMARY}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      អនុម័ត
                    </button>
                  )}
                  {canManageFinance && mr.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSaveData(
                          {
                            ...data,
                            materialRequests: data.materialRequests.map((x) =>
                              x.id === mr.id ? { ...x, status: 'ISSUED' } : x
                            ),
                          },
                          'បានបញ្ជាក់ការប្រគល់សម្ភារៈរួច!'
                        )
                      }
                      className={BTN_SECONDARY}
                    >
                      <Truck className="w-3.5 h-3.5" />
                      បញ្ជាក់បើកផ្ដល់រួច
                    </button>
                  )}
                  {canManageFinance && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editingMrId === mr.id) resetMrForm();
                        onSaveData(
                          {
                            ...data,
                            materialRequests: data.materialRequests.filter((x) => x.id !== mr.id),
                          },
                          'បានលុបពាក្យស្នើសុំសម្ភារៈ!'
                        );
                      }}
                      className="ml-auto inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      title="លុប"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      លុប
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {visibleMaterialRequests.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500">មិនទាន់មានពាក្យស្នើសុំសម្ភារៈ</div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface TeacherBudgetRequestPanelProps {
  data: SchoolFinanceData;
  orgInfo: OrgInfo;
  user: UserSession;
  staffList: Employee[];
  canManageFinance: boolean;
  levelFilter?: FinanceSchoolLevel;
  quarterFilter?: FinanceQuarter | 'ALL';
  saving?: boolean;
  onSaveData: (next: SchoolFinanceData, toastMsg?: string) => Promise<void>;
  onSubmitTeacherRequest?: (req: FinanceTeacherRequest, isEdit?: boolean) => Promise<void>;
  onPreviewDocument?: (doc: FinancePreviewDoc) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function TeacherBudgetRequestPanel({
  data,
  orgInfo,
  user,
  staffList,
  canManageFinance,
  levelFilter = 'COMBINED',
  quarterFilter = 'ALL',
  saving = false,
  onSaveData,
  onSubmitTeacherRequest,
  onPreviewDocument,
  onNotify,
}: TeacherBudgetRequestPanelProps) {
  const { confirmAction } = useUi();
  const canProxyStaff = useMemo(() => canRequestOnBehalfOfStaff(user), [user]);

  const initialTrDate = getTodayYmdLocal();
  const initialTrKhDates = useMemo(
    () => getKhmerFormattedDates(new Date(initialTrDate), orgInfo.placeShort || 'ស្រែណូយ'),
    [initialTrDate, orgInfo.placeShort]
  );

  const defaultStaff = useMemo(() => {
    if (canProxyStaff && user.nameKh === 'Admin' && staffList[0]) return staffList[0];
    return staffList.find((s) => s.nameKh === user.nameKh);
  }, [canProxyStaff, user.nameKh, staffList]);

  const [editingTeacherReqId, setEditingTeacherReqId] = useState<string | null>(null);
  const [trLevel, setTrLevel] = useState<'HIGH_SCHOOL' | 'LOWER_SECONDARY'>('HIGH_SCHOOL');
  const [trQuarter, setTrQuarter] = useState<FinanceQuarter>('Q1');
  const [trRequestDate, setTrRequestDate] = useState(initialTrDate);
  const [trRequesterName, setTrRequesterName] = useState(
    () => defaultStaff?.nameKh || user.nameKh || ''
  );
  const [trRequesterRole, setTrRequesterRole] = useState(
    () => defaultStaff?.duty || user.duty || 'ជាលេខាធិការ'
  );
  const [trAccount, setTrAccount] = useState('60028');
  const [trActivityCode, setTrActivityCode] = useState('1');
  const [trSubActivityCode, setTrSubActivityCode] = useState('1.1');
  const [trActivityTitle, setTrActivityTitle] = useState('កិច្ចដំណើរការរដ្ឋបាល');
  const [trDept, setTrDept] = useState(() =>
    defaultStaff?.homeroomClass
      ? `ថ្នាក់ទី ${defaultStaff.homeroomClass}`
      : defaultStaff?.duty || user.duty || 'សាលារៀន'
  );
  const [trRecipientTitle, setTrRecipientTitle] = useState(
    () => `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`
  );
  const [trTreasurerName, setTrTreasurerName] = useState(() => data.config.cashierName || 'ធន់ លាប');
  const [trTreasurerManual, setTrTreasurerManual] = useState(false);
  const [trApproverRole, setTrApproverRole] = useState('ប្រធាន គ.ម.ស');
  const [trPurpose, setTrPurpose] = useState('');
  const [trItems, setTrItems] = useState<FinanceLineItem[]>([
    { description: '', unit: 'រ៉ាម', quantity: 1, unitPriceRiels: 20000, totalRiels: 20000 },
  ]);
  const [trAmountWords, setTrAmountWords] = useState(() => numberToKhmerWords(20000));
  const [trWordsManual, setTrWordsManual] = useState(false);
  const [trLunarDate, setTrLunarDate] = useState(initialTrKhDates.lunarLine);
  const [trSolarDate, setTrSolarDate] = useState(initialTrKhDates.solarLine);
  const [trDatesManual, setTrDatesManual] = useState(false);

  const selectedStaffOption = useMemo(
    () => (staffList.some((s) => s.nameKh === trRequesterName) ? trRequesterName : ''),
    [staffList, trRequesterName]
  );

  const handleSelectStaffProxy = (nameKh: string) => {
    if (!nameKh) return;
    const emp = staffList.find((s) => s.nameKh === nameKh);
    setTrRequesterName(nameKh);
    if (emp) {
      setTrRequesterRole(emp.duty || 'គ្រូបង្រៀន');
      setTrDept(
        emp.homeroomClass ? `ថ្នាក់ទី ${emp.homeroomClass}` : emp.duty || 'សាលារៀន'
      );
    }
  };

  const trTotalAmount = useMemo(
    () => trItems.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPriceRiels) || 0), 0),
    [trItems]
  );

  useEffect(() => {
    if (!trWordsManual) {
      setTrAmountWords(numberToKhmerWords(trTotalAmount));
    }
  }, [trTotalAmount, trWordsManual]);

  useEffect(() => {
    if (!trTreasurerManual && !editingTeacherReqId) {
      setTrTreasurerName(data.config.cashierName || 'ធន់ លាប');
    }
  }, [trTreasurerManual, editingTeacherReqId, data.config.cashierName]);

  const handleTrRequestDateChange = (ymd: string) => {
    setTrRequestDate(ymd);
    if (!trDatesManual && ymd) {
      const parsed = new Date(ymd);
      if (!Number.isNaN(parsed.getTime())) {
        const kh = getKhmerFormattedDates(parsed, orgInfo.placeShort || 'ស្រែណូយ');
        setTrLunarDate(kh.lunarLine);
        setTrSolarDate(kh.solarLine);
      }
    }
  };

  const resetTeacherRequestForm = () => {
    const ymd = getTodayYmdLocal();
    const kh = getKhmerFormattedDates(new Date(ymd), orgInfo.placeShort || 'ស្រែណូយ');
    setEditingTeacherReqId(null);
    setTrLevel('HIGH_SCHOOL');
    setTrQuarter('Q1');
    setTrRequestDate(ymd);
    setTrRequesterName(defaultStaff?.nameKh || user.nameKh || '');
    setTrRequesterRole(defaultStaff?.duty || user.duty || 'ជាលេខាធិការ');
    setTrAccount('60028');
    setTrActivityCode('1');
    setTrSubActivityCode('1.1');
    setTrActivityTitle('កិច្ចដំណើរការរដ្ឋបាល');
    setTrDept(
      defaultStaff?.homeroomClass
        ? `ថ្នាក់ទី ${defaultStaff.homeroomClass}`
        : defaultStaff?.duty || user.duty || 'សាលារៀន'
    );
    setTrRecipientTitle(`លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setTrTreasurerName(data.config.cashierName || 'ធន់ លាប');
    setTrTreasurerManual(false);
    setTrApproverRole('ប្រធាន គ.ម.ស');
    setTrPurpose('');
    setTrItems([{ description: '', unit: 'រ៉ាម', quantity: 1, unitPriceRiels: 20000, totalRiels: 20000 }]);
    setTrWordsManual(false);
    setTrAmountWords(numberToKhmerWords(20000));
    setTrDatesManual(false);
    setTrLunarDate(kh.lunarLine);
    setTrSolarDate(kh.solarLine);
  };

  const buildTeacherRequestFromForm = (existing?: FinanceTeacherRequest): FinanceTeacherRequest => {
    const valid = trItems
      .filter((i) => (i.description.trim() || trPurpose.trim()) && (Number(i.quantity) || 0) > 0)
      .map((i) => {
        const qty = Number(i.quantity) || 1;
        const price = Number(i.unitPriceRiels) || 0;
        return {
          ...i,
          description: i.description.trim() || trPurpose.trim(),
          unit: i.unit.trim() || 'ឯកតា',
          quantity: qty,
          unitPriceRiels: price,
          totalRiels: qty * price,
        };
      });
    const total = valid.reduce((s, i) => s + i.totalRiels, 0);
    const seq = String(data.teacherRequests.length + 1).padStart(3, '0');
    const reqYmd = trRequestDate || getTodayYmdLocal();
    const khTrDates = getKhmerFormattedDates(new Date(reqYmd), orgInfo.placeShort || 'ស្រែណូយ');
    return {
      id: existing?.id || `TR-${Date.now()}`,
      docNumber: existing?.docNumber || `${toKhmerNum(seq)}/${toKhmerNum(data.fiscalYear)} សសថ`,
      requestDate: reqYmd,
      lunarDate: trLunarDate.trim() || khTrDates.lunarLine,
      solarDate: trSolarDate.trim() || khTrDates.solarLine,
      requesterName: canProxyStaff ? trRequesterName.trim() || user.nameKh : user.nameKh,
      requesterRole: trRequesterRole.trim() || user.duty || 'ជាលេខាធិការ',
      departmentOrClass: trDept.trim() || 'សាលារៀន',
      schoolLevel: trLevel,
      quarter: trQuarter,
      accountCode: trAccount,
      activityCode: trActivityCode.trim() || undefined,
      subActivityCode: trSubActivityCode.trim() || undefined,
      activityTitle: trActivityTitle.trim() || undefined,
      purpose: trPurpose.trim(),
      items: valid,
      totalAmountRiels: total,
      amountInWords: trAmountWords.trim() || numberToKhmerWords(total),
      recipientTitle: trRecipientTitle.trim() || `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`,
      approverRole: trApproverRole.trim() || 'ប្រធាន គ.ម.ស',
      treasurerName: trTreasurerName.trim() || data.config.cashierName || 'ធន់ លាប',
      treasurerRole: 'ហេរញ្ញិក',
      status: existing?.status || 'PENDING',
      reviewedBy: existing?.reviewedBy,
      reviewedAt: existing?.reviewedAt,
      voucherNo: existing?.voucherNo,
      createdAt: existing?.createdAt || reqYmd,
    };
  };

  const handleSubmitTeacherRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = trItems.filter((i) => i.description.trim() && (Number(i.quantity) || 0) > 0);
    if (!trPurpose.trim() || valid.length === 0 || trTotalAmount <= 0) {
      onNotify('សូមបញ្ចូលគោលបំណង និងមុខទំនិញ/សកម្មភាពចំណាយយ៉ាងតិច ១ ជួរ!', 'error');
      return;
    }
    const existing = editingTeacherReqId
      ? data.teacherRequests.find((r) => r.id === editingTeacherReqId)
      : undefined;
    const req = buildTeacherRequestFromForm(existing);
    if (canManageFinance) {
      const nextList = existing
        ? data.teacherRequests.map((r) => (r.id === existing.id ? req : r))
        : [req, ...data.teacherRequests];
      await onSaveData(
        { ...data, teacherRequests: nextList },
        existing ? 'បានកែប្រែពាក្យស្នើសុំថវិកាជោគជ័យ!' : 'បានបង្កើតពាក្យស្នើសុំថវិកាជោគជ័យ!'
      );
    } else if (onSubmitTeacherRequest) {
      await onSubmitTeacherRequest(req, Boolean(existing));
    }
    resetTeacherRequestForm();
  };

  const handleEditTeacherRequest = (req: FinanceTeacherRequest) => {
    setEditingTeacherReqId(req.id);
    setTrLevel(req.schoolLevel);
    setTrQuarter(req.quarter);
    setTrRequestDate(req.requestDate || getTodayYmdLocal());
    setTrRequesterName(req.requesterName || user.nameKh);
    setTrRequesterRole(req.requesterRole || 'ជាលេខាធិការ');
    setTrAccount(req.accountCode || '60028');
    setTrActivityCode(req.activityCode || '1');
    setTrSubActivityCode(req.subActivityCode || '1.1');
    setTrActivityTitle(req.activityTitle || 'កិច្ចដំណើរការរដ្ឋបាល');
    setTrDept(req.departmentOrClass || '');
    setTrRecipientTitle(req.recipientTitle || `លោកនាយក${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`);
    setTrTreasurerName(req.treasurerName || data.config.cashierName || 'ធន់ លាប');
    setTrTreasurerManual(Boolean(req.treasurerName));
    setTrApproverRole(req.approverRole || 'ប្រធាន គ.ម.ស');
    setTrPurpose(req.purpose || '');
    setTrItems(
      req.items && req.items.length > 0
        ? req.items.map((it) => ({ ...it }))
        : [
            {
              description: req.purpose || '',
              unit: 'ឯកតា',
              quantity: 1,
              unitPriceRiels: req.totalAmountRiels || 0,
              totalRiels: req.totalAmountRiels || 0,
            },
          ]
    );
    setTrAmountWords(req.amountInWords || numberToKhmerWords(req.totalAmountRiels));
    setTrWordsManual(Boolean(req.amountInWords));
    setTrLunarDate(req.lunarDate || '');
    setTrSolarDate(req.solarDate || '');
    setTrDatesManual(Boolean(req.lunarDate || req.solarDate));
    onNotify('បានផ្ទុកទិន្នន័យពាក្យស្នើសុំថវិកាចូលទម្រង់កែប្រែ!', 'info');
  };

  const handleDeleteTeacherRequest = async (req: FinanceTeacherRequest) => {
    const ok = await confirmAction(
      `លុបពាក្យស្នើសុំថវិការបស់ ${req.requesterName} (${formatRielsNumLatin(req.totalAmountRiels)} ៛) ចេញពីបញ្ជី?`,
      'បញ្ជាក់ការលុបពាក្យស្នើសុំថវិកា',
      true
    );
    if (!ok) return;
    if (editingTeacherReqId === req.id) resetTeacherRequestForm();
    await onSaveData(
      { ...data, teacherRequests: data.teacherRequests.filter((r) => r.id !== req.id) },
      'បានលុបពាក្យស្នើសុំថវិការួចរាល់!'
    );
  };

  const handleDisburseTeacherRequest = async (req: FinanceTeacherRequest) => {
    const cashCount = data.ledgerEntries.filter((x) => x.bookType === 'CASH').length;
    const voucherNo = `PV-C-${String(cashCount + 1).padStart(3, '0')}`;
    const ledgerItem: FinanceLedgerEntry = {
      id: `LG-TR-${Date.now()}`,
      bookType: 'CASH',
      entryDate: getTodayYmdLocal(),
      voucherNo,
      schoolLevel: req.schoolLevel,
      quarter: req.quarter,
      accountCode: req.accountCode,
      description: `ទូទាត់ពាក្យស្នើសុំថវិកា (${req.docNumber}) — ${req.purpose}`,
      counterparty: req.requesterName,
      incomeRiels: 0,
      expenseRiels: req.totalAmountRiels,
      invoiceRef: req.docNumber,
      createdBy: user.nameKh,
    };
    await onSaveData(
      {
        ...data,
        teacherRequests: data.teacherRequests.map((x) =>
          x.id === req.id
            ? {
                ...x,
                status: 'DISBURSED',
                reviewedBy: user.nameKh,
                reviewedAt: getTodayYmdLocal(),
                voucherNo,
              }
            : x
        ),
        ledgerEntries: [...data.ledgerEntries, ledgerItem],
      },
      `បានបើកផ្ដល់ថវិកា និងចេញប័ណ្ណទូទាត់ ${voucherNo} ចូលសៀវភៅសាច់ប្រាក់ជោគជ័យ!`
    );
  };

  const visibleTeacherRequests = useMemo(() => {
    return data.teacherRequests.filter((r) => {
      if (!canManageFinance && !user.isAdmin && r.requesterName !== user.nameKh) return false;
      if (levelFilter !== 'COMBINED' && r.schoolLevel !== levelFilter) return false;
      if (quarterFilter !== 'ALL' && r.quarter !== quarterFilter) return false;
      return true;
    });
  }, [data.teacherRequests, canManageFinance, user.isAdmin, user.nameKh, levelFilter, quarterFilter]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <form
        onSubmit={handleSubmitTeacherRequest}
        className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {editingTeacherReqId
              ? 'កែប្រែពាក្យស្នើសុំថវិការបស់គ្រូ (A4 ផ្លូវការ)'
              : 'ពាក្យស្នើសុំថវិការបស់លោកគ្រូ-អ្នកគ្រូ (ឯកសាររដ្ឋបាលផ្លូវការ)'}
          </div>
          {editingTeacherReqId && (
            <button
              type="button"
              onClick={resetTeacherRequestForm}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              បោះបង់ការកែប្រែ
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កម្រិតសាលា</label>
            <select value={trLevel} onChange={(e) => setTrLevel(e.target.value as any)} className={INPUT_CLS}>
              <option value="HIGH_SCHOOL">វិទ្យាល័យ (ថ្នាក់ទី១០–១២)</option>
              <option value="LOWER_SECONDARY">អនុវិទ្យាល័យ (ថ្នាក់ទី៧–៩)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ត្រីមាស</label>
            <select value={trQuarter} onChange={(e) => setTrQuarter(e.target.value as any)} className={INPUT_CLS}>
              {FINANCE_QUARTERS.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>

          {canProxyStaff && (
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-blue-700 dark:text-blue-400 mb-1">
                ជ្រើសរើសបុគ្គលិក (ស្នើសុំជំនួស)
              </label>
              <select
                value={selectedStaffOption}
                onChange={(e) => handleSelectStaffProxy(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="">— ជ្រើសឈ្មោះបុគ្គលិក ឬវាយបញ្ចូលខាងក្រោម —</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.nameKh}>
                    {s.nameKh}
                    {s.duty ? ` (${s.duty})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">កាលបរិច្ឆេទស្នើសុំ</label>
            <input
              type="date"
              value={trRequestDate}
              onChange={(e) => handleTrRequestDateChange(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឈ្មោះអ្នកស្នើសុំ</label>
            <input
              type="text"
              value={trRequesterName}
              readOnly={!canProxyStaff}
              onChange={(e) => {
                if (canProxyStaff) setTrRequesterName(e.target.value);
              }}
              placeholder="ឈ្មោះគ្រូ / បុគ្គលិក"
              className={`${INPUT_CLS} ${!canProxyStaff ? 'bg-slate-50 dark:bg-slate-900/60 font-semibold' : ''}`}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              តួនាទី / ផ្នែក (បង្ហាញលើលិខិត)
            </label>
            <input
              type="text"
              value={trDept}
              onChange={(e) => setTrDept(e.target.value)}
              placeholder="ឧ. ជាលេខាធិការ ឬ ថ្នាក់ទី ១២A"
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">សូមគោរពជូន (អ្នកទទួលលិខិត)</label>
            <input
              type="text"
              value={trRecipientTitle}
              onChange={(e) => setTrRecipientTitle(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-blue-700 dark:text-blue-400 mb-1">
              ជ្រើសរើសតារាងអនុគណនី / សកម្មភាព / សកម្មភាពរង (តាមគោលការណ៍ផ្លូវការ)
            </label>
            <select
              value={(() => {
                const subNorm =
                  trAccount.trim() === '62038' && trSubActivityCode.trim() === '3.1'
                    ? '3.10'
                    : trSubActivityCode.trim();
                const matched = TEACHER_BUDGET_ACTIVITY_OPTIONS.find(
                  (o) =>
                    o.accountCode === trAccount.trim() &&
                    o.activityCode === trActivityCode.trim() &&
                    o.subActivityCode === subNorm
                );
                return matched
                  ? `${matched.accountCode}|${matched.activityCode}|${matched.subActivityCode}`
                  : 'CUSTOM';
              })()}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'CUSTOM') return;
                const [acc, act, sub] = val.split('|');
                const found = TEACHER_BUDGET_ACTIVITY_OPTIONS.find(
                  (o) => o.accountCode === acc && o.activityCode === act && o.subActivityCode === sub
                );
                if (found) {
                  setTrAccount(found.accountCode);
                  setTrActivityCode(found.activityCode);
                  setTrSubActivityCode(found.subActivityCode);
                  setTrActivityTitle(found.title);
                }
              }}
              className={`${INPUT_CLS} border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/20 font-semibold`}
            >
              {TEACHER_BUDGET_ACTIVITY_OPTIONS.map((opt) => (
                <option
                  key={`${opt.accountCode}-${opt.subActivityCode}`}
                  value={`${opt.accountCode}|${opt.activityCode}|${opt.subActivityCode}`}
                >
                  អនុគណនី {opt.accountCode} · សកម្មភាពទី {opt.activityCode} · សកម្មភាពរង {opt.subActivityCode} — {opt.title}
                </option>
              ))}
              <option value="CUSTOM">កំណត់ដោយខ្លួនឯង (ផ្សេងៗ)</option>
            </select>
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">អនុគណនីចំណាយ (MEF)</label>
            <select
              value={trAccount}
              onChange={(e) => {
                const code = e.target.value;
                setTrAccount(code);
                const firstPreset = TEACHER_BUDGET_ACTIVITY_OPTIONS.find((o) => o.accountCode === code);
                if (firstPreset) {
                  setTrActivityCode(firstPreset.activityCode);
                  setTrSubActivityCode(firstPreset.subActivityCode);
                  setTrActivityTitle(firstPreset.title);
                }
              }}
              className={INPUT_CLS}
            >
              {MEF_ACCOUNT_CODES.map((a) => (
                <option key={a.accountCode} value={a.accountCode}>
                  {a.accountCode} — {a.accountName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">សកម្មភាពទី</label>
            {(['1', '2', '3'].includes(trActivityCode.trim()) || trActivityCode.trim() === '') ? (
              <select
                value={trActivityCode.trim() || '1'}
                onChange={(e) => {
                  const act = e.target.value;
                  if (act === '__CUSTOM__') {
                    setTrActivityCode('4');
                    return;
                  }
                  setTrActivityCode(act);
                  const matchingCurrentAcc = TEACHER_BUDGET_ACTIVITY_OPTIONS.find(
                    (o) => o.activityCode === act && o.accountCode === trAccount.trim()
                  );
                  const fallbackPreset =
                    matchingCurrentAcc ||
                    TEACHER_BUDGET_ACTIVITY_OPTIONS.find((o) => o.activityCode === act);
                  if (fallbackPreset) {
                    setTrAccount(fallbackPreset.accountCode);
                    setTrSubActivityCode(fallbackPreset.subActivityCode);
                    setTrActivityTitle(fallbackPreset.title);
                  }
                }}
                className={INPUT_CLS}
              >
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="__CUSTOM__">ផ្សេងៗ (វាយបញ្ចូល)</option>
              </select>
            ) : (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  placeholder="1"
                  value={trActivityCode}
                  onChange={(e) => setTrActivityCode(e.target.value)}
                  className={INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={() => setTrActivityCode('1')}
                  className="px-2 py-2 rounded-lg border border-slate-300 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 shrink-0"
                  title="ត្រឡប់ទៅបញ្ជីជ្រើស"
                >
                  បញ្ជី
                </button>
              </div>
            )}
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">សកម្មភាពរង</label>
            {(() => {
              const subNorm =
                trAccount.trim() === '62038' && trSubActivityCode.trim() === '3.1'
                  ? '3.10'
                  : trSubActivityCode.trim();
              const isPresetSub =
                subNorm === '' ||
                TEACHER_BUDGET_ACTIVITY_OPTIONS.some((o) => o.subActivityCode === subNorm);
              if (!isPresetSub) {
                return (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      placeholder="1.1"
                      value={trSubActivityCode}
                      onChange={(e) => setTrSubActivityCode(e.target.value)}
                      className={INPUT_CLS}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const first = TEACHER_BUDGET_ACTIVITY_OPTIONS[0];
                        setTrAccount(first.accountCode);
                        setTrActivityCode(first.activityCode);
                        setTrSubActivityCode(first.subActivityCode);
                        setTrActivityTitle(first.title);
                      }}
                      className="px-2 py-2 rounded-lg border border-slate-300 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 shrink-0"
                      title="ត្រឡប់ទៅបញ្ជីជ្រើស"
                    >
                      បញ្ជី
                    </button>
                  </div>
                );
              }
              return (
                <select
                  value={subNorm || '1.1'}
                  onChange={(e) => {
                    const sub = e.target.value;
                    if (sub === '__CUSTOM__') {
                      setTrSubActivityCode('ផ្សេងៗ');
                      return;
                    }
                    const found = TEACHER_BUDGET_ACTIVITY_OPTIONS.find(
                      (o) => o.subActivityCode === sub
                    );
                    if (found) {
                      setTrAccount(found.accountCode);
                      setTrActivityCode(found.activityCode);
                      setTrSubActivityCode(found.subActivityCode);
                      setTrActivityTitle(found.title);
                    } else {
                      setTrSubActivityCode(sub);
                    }
                  }}
                  className={INPUT_CLS}
                >
                  {TEACHER_BUDGET_ACTIVITY_OPTIONS.map((opt) => (
                    <option key={opt.subActivityCode} value={opt.subActivityCode}>
                      {opt.subActivityCode} — {opt.title}
                    </option>
                  ))}
                  <option value="__CUSTOM__">ផ្សេងៗ (វាយបញ្ចូល)</option>
                </select>
              );
            })()}
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ឈ្មោះសកម្មភាព</label>
            <input
              type="text"
              placeholder="កិច្ចដំណើរការរដ្ឋបាល"
              value={trActivityTitle}
              onChange={(e) => setTrActivityTitle(e.target.value)}
              className={INPUT_CLS}
            />
            <div className="mt-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300">
              សម្រាប់៖ <strong className="text-blue-700 dark:text-blue-400">អនុគណនី {trAccount} សកម្មភាពទី {trActivityCode} សកម្មភាពរង {trSubActivityCode}</strong> {trActivityTitle}
            </div>
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              ដើម្បី (គោលបំណងស្នើសុំថវិកា) *
            </label>
            <input
              type="text"
              placeholder="ឧ. ក្រូណូ ក្រដាសរ៉ាម សឺមីក្រដាស សឺមីប្លាស្ទិកគីប..."
              value={trPurpose}
              onChange={(e) => setTrPurpose(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
        </div>

        <datalist id="finance-unit-presets-tr">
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

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">តារាងបរិយាយចំណាយ</span>
            <button
              type="button"
              onClick={() =>
                setTrItems((prev) => [
                  ...prev,
                  { description: '', unit: 'ឯកតា', quantity: 1, unitPriceRiels: 10000, totalRiels: 10000 },
                ])
              }
              className="text-[11px] font-semibold text-blue-700 hover:underline"
            >
              + បន្ថែមជួរ
            </button>
          </div>
          {trItems.map((it, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <input
                type="text"
                placeholder="មុខទំនិញ/សេវា"
                value={it.description}
                onChange={(e) =>
                  setTrItems((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                  )
                }
                className={`${INPUT_CLS} col-span-5`}
              />
              <input
                type="text"
                list="finance-unit-presets-tr"
                placeholder="ឯកតា"
                value={it.unit}
                onChange={(e) =>
                  setTrItems((prev) => prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))
                }
                className={`${INPUT_CLS} col-span-2`}
              />
              <input
                type="number"
                min={1}
                value={it.quantity}
                onChange={(e) =>
                  setTrItems((prev) =>
                    prev.map((x, i) => {
                      if (i !== idx) return x;
                      const qty = Number(e.target.value) || 1;
                      return { ...x, quantity: qty, totalRiels: qty * x.unitPriceRiels };
                    })
                  )
                }
                className={`${INPUT_CLS} col-span-2`}
              />
              <input
                type="number"
                min={0}
                value={it.unitPriceRiels}
                onChange={(e) =>
                  setTrItems((prev) =>
                    prev.map((x, i) => {
                      if (i !== idx) return x;
                      const price = Number(e.target.value) || 0;
                      return { ...x, unitPriceRiels: price, totalRiels: x.quantity * price };
                    })
                  )
                }
                className={`${INPUT_CLS} ${trItems.length > 1 ? 'col-span-2' : 'col-span-3'}`}
              />
              {trItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTrItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 inline-flex items-center justify-center p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  title="លុបជួរនេះ"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-200">
            <span>សរុបស្នើសុំ៖</span>
            <strong className="text-blue-700 dark:text-blue-400 tabular-nums">
              {formatRielsNumLatin(trTotalAmount)} រៀល
            </strong>
          </div>
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                ចំនួនទឹកប្រាក់ជាអក្សរ
              </label>
              {trWordsManual && (
                <button
                  type="button"
                  onClick={() => {
                    setTrWordsManual(false);
                    setTrAmountWords(numberToKhmerWords(trTotalAmount));
                  }}
                  className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  បំប្លែងស្វ័យប្រវត្តិ
                </button>
              )}
            </div>
            <input
              type="text"
              value={trAmountWords}
              onChange={(e) => {
                setTrWordsManual(true);
                setTrAmountWords(e.target.value);
              }}
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">ហេរញ្ញិក (បានពិនិត្យត្រឹមត្រូវ)</label>
            <input
              type="text"
              value={trTreasurerName}
              onChange={(e) => {
                setTrTreasurerManual(true);
                setTrTreasurerName(e.target.value);
              }}
              className={INPUT_CLS}
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">តួនាទីអ្នកឯកភាព</label>
            <input
              type="text"
              value={trApproverRole}
              onChange={(e) => setTrApproverRole(e.target.value)}
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                ថ្ងៃខែឆ្នាំចន្ទគតិ (លើហត្ថលេខា)
              </label>
              {trDatesManual && (
                <button
                  type="button"
                  onClick={() => {
                    setTrDatesManual(false);
                    const kh = getKhmerFormattedDates(
                      new Date(trRequestDate || getTodayYmdLocal()),
                      orgInfo.placeShort || 'ស្រែណូយ'
                    );
                    setTrLunarDate(kh.lunarLine);
                    setTrSolarDate(kh.solarLine);
                  }}
                  className="text-[10px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  គណនាស្វ័យប្រវត្តិ
                </button>
              )}
            </div>
            <input
              type="text"
              value={trLunarDate}
              onChange={(e) => {
                setTrDatesManual(true);
                setTrLunarDate(e.target.value);
              }}
              className={INPUT_CLS}
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              ទីកន្លែង និងកាលបរិច្ឆេទសុរិយគតិ
            </label>
            <input
              type="text"
              value={trSolarDate}
              onChange={(e) => {
                setTrDatesManual(true);
                setTrSolarDate(e.target.value);
              }}
              className={INPUT_CLS}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {onPreviewDocument && (
            <button
              type="button"
              onClick={() => {
                const draftReq = buildTeacherRequestFromForm();
                onPreviewDocument({
                  title: `ពាក្យស្នើសុំថវិកា — ${draftReq.requesterName}`,
                  bodyHtml: buildTeacherBudgetRequestHtml(draftReq, orgInfo, data.config),
                  pdfFilename: `ពាក្យស្នើសុំថវិកា_${draftReq.requesterName}.pdf`,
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
              const draftReq = buildTeacherRequestFromForm();
              printTeacherBudgetRequest(draftReq, orgInfo, data.config);
            }}
            className={BTN_SECONDARY}
          >
            <Printer className="w-3.5 h-3.5" />
            បោះពុម្ពភ្លាម
          </button>
          <button type="submit" disabled={saving} className={`${BTN_PRIMARY} flex-1`}>
            <HandCoins className="w-4 h-4" />
            {editingTeacherReqId ? 'រក្សាទុកការកែប្រែ' : 'ដាក់ពាក្យស្នើសុំថវិកា'}
          </button>
        </div>
      </form>

      <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="text-xs font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
          បញ្ជីពាក្យស្នើសុំថវិការបស់គ្រូ ({toKhmerNum(visibleTeacherRequests.length)})
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {visibleTeacherRequests.map((req) => {
            const canEditThis =
              canManageFinance ||
              (req.status === 'PENDING' && (user.isAdmin || req.requesterName === user.nameKh));
            return (
              <div key={req.id} className="py-3.5 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {req.requesterName} ({req.departmentOrClass})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {getSchoolLevelShort(req.schoolLevel)} · {getQuarterLabel(req.quarter)} · អនុគណនី {req.accountCode}
                      {req.activityCode ? ` · សកម្មភាពទី ${req.activityCode}` : ''}
                      {req.subActivityCode ? ` · សកម្មភាពរង ${req.subActivityCode}` : ''}
                      {req.activityTitle ? ` (${req.activityTitle})` : ''} · {toKhmerNum(req.requestDate)}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-sm font-bold text-blue-700 dark:text-blue-400">
                      {formatRielsNumLatin(req.totalAmountRiels)} ៛
                    </div>
                    <div
                      className={`text-[11px] font-bold ${
                        req.status === 'DISBURSED'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : req.status === 'APPROVED'
                            ? 'text-blue-700 dark:text-blue-400'
                            : req.status === 'REJECTED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                      }`}
                    >
                      {req.status === 'PENDING'
                        ? 'រង់ចាំអនុម័ត'
                        : req.status === 'APPROVED'
                          ? 'បានអនុម័ត (រង់ចាំបើកប្រាក់)'
                          : req.status === 'DISBURSED'
                            ? `បានបើកប្រាក់រួច (${req.voucherNo || 'PV'})`
                            : 'បានបដិសេធ'}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{req.purpose}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {onPreviewDocument && (
                    <button
                      type="button"
                      onClick={() =>
                        onPreviewDocument({
                          title: `ពាក្យស្នើសុំថវិកា — ${req.requesterName}`,
                          bodyHtml: buildTeacherBudgetRequestHtml(req, orgInfo, data.config),
                          pdfFilename: `ពាក្យស្នើសុំថវិកា_${req.requesterName}.pdf`,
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
                    onClick={() => printTeacherBudgetRequest(req, orgInfo, data.config)}
                    className={BTN_SECONDARY}
                  >
                    <Printer className="w-3.5 h-3.5" />
                    បោះពុម្ព A4
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportTeacherBudgetRequestPdf(req, orgInfo, data.config);
                      onNotify('បានទាញយក PDF ពាក្យស្នើសុំថវិកា!', 'success');
                    }}
                    className={BTN_SECONDARY}
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                  {canEditThis && (
                    <button
                      type="button"
                      onClick={() => handleEditTeacherRequest(req)}
                      className={BTN_SECONDARY}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      កែប្រែ
                    </button>
                  )}
                  {canManageFinance && req.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveData(
                            {
                              ...data,
                              teacherRequests: data.teacherRequests.map((x) =>
                                x.id === req.id
                                  ? { ...x, status: 'APPROVED', reviewedBy: user.nameKh, reviewedAt: getTodayYmdLocal() }
                                  : x
                              ),
                            },
                            'បានអនុម័តពាក្យស្នើសុំថវិកា!'
                          )
                        }
                        className={BTN_PRIMARY}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        អនុម័ត
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveData(
                            {
                              ...data,
                              teacherRequests: data.teacherRequests.map((x) =>
                                x.id === req.id
                                  ? { ...x, status: 'REJECTED', reviewedBy: user.nameKh, reviewedAt: getTodayYmdLocal() }
                                  : x
                              ),
                            },
                            'បានបដិសេធសំណើថវិកា!'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-semibold hover:bg-red-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        បដិសេធ
                      </button>
                    </>
                  )}
                  {canManageFinance && req.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() => void handleDisburseTeacherRequest(req)}
                      className={BTN_PRIMARY}
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      បើកប្រាក់ & ចេញប័ណ្ណទូទាត់
                    </button>
                  )}
                  {canManageFinance && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTeacherRequest(req)}
                      className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      លុប
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {visibleTeacherRequests.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-500">មិនទាន់មានពាក្យស្នើសុំថវិកា</div>
          )}
        </div>
      </div>
    </div>
  );
}
