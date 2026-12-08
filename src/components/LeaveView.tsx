import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Check,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Printer,
  Send,
  Share2,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AppSettings,
  Employee,
  LeaveRecord,
  LeaveSettings,
  UserSession,
} from '../types';
import { apiDelete, apiPost } from '../utils/api';
import {
  exportElementAsJpg,
  exportElementToPdf,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import {
  KH_MONTHS,
  SESSION_OPTIONS,
  calcLeaveDays,
  canUserApproveLeave,
  computeEndDateKh,
  formatDateKhLocal,
  formatDistrictAdmin,
  getKhmerFormattedDates,
  getParentOrgWithDistrict,
  getTodayYMDLocal,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar, ShareModal } from './ExportActionBar';
import { usePersistedDraft } from '../utils/persistentDraftStore';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { canRequestOnBehalfOfStaff } from '../utils/workspaceNavigation';
import { StaffSignatureBlock } from './StaffSignatureBlock';

interface LeaveRule {
  code: string;
  name: string;
  maxDaysPerRequest: number;
  maxTimesPerYear: number;
  maxDaysPerYear: number;
  genderRestriction: 'ALL' | 'ស្រី';
}

const LEAVE_RULES: LeaveRule[] = [
  {
    code: 'short',
    name: 'រយៈពេលខ្លី',
    maxDaysPerRequest: 7,
    maxTimesPerYear: 0,
    maxDaysPerYear: 0,
    genderRestriction: 'ALL',
  },
  {
    code: 'annual',
    name: 'ប្រចាំឆ្នាំ',
    maxDaysPerRequest: 15,
    maxTimesPerYear: 0,
    maxDaysPerYear: 15,
    genderRestriction: 'ALL',
  },
  {
    code: 'maternity',
    name: 'លំហែមាតុភាព',
    maxDaysPerRequest: 90,
    maxTimesPerYear: 0,
    maxDaysPerYear: 0,
    genderRestriction: 'ស្រី',
  },
  {
    code: 'sick',
    name: 'ព្យាបាលជំងឺ',
    maxDaysPerRequest: 30,
    maxTimesPerYear: 2,
    maxDaysPerYear: 60,
    genderRestriction: 'ALL',
  },
  {
    code: 'personal',
    name: 'ផ្ទាល់ខ្លួន',
    maxDaysPerRequest: 730,
    maxTimesPerYear: 0,
    maxDaysPerYear: 0,
    genderRestriction: 'ALL',
  },
];

interface LeaveViewProps {
  user: UserSession;
  settings: AppSettings;
  staffList: Employee[];
  leaves: LeaveRecord[];
  leaveSettings: LeaveSettings;
  onChanged: () => void;
  onOpenApprovals?: () => void;
}

export function LeaveView({
  user,
  settings,
  staffList,
  leaves,
  leaveSettings,
  onChanged,
  onOpenApprovals,
}: LeaveViewProps) {
  const { notify, confirmAction } = useUi();

  const canProxyStaff = canRequestOnBehalfOfStaff(user);

  const { draft, updateField, clearDraft } = usePersistedDraft<{
    selectedRuleCode: string;
    employee: string;
    startDate: string;
    returnDate: string;
    sessionPeriod: 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ';
    reason: string;
  }>(`leave:${user.nameKh}`, () => ({
    selectedRuleCode: 'short',
    employee: canProxyStaff && user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh,
    startDate: getTodayYMDLocal(),
    returnDate: getTodayYMDLocal(),
    sessionPeriod: 'ពេញមួយថ្ងៃ',
    reason: '',
  }));

  const selectedRuleCode = draft.selectedRuleCode;
  const employee = draft.employee || (canProxyStaff && user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh);
  const startDate = draft.startDate;
  const returnDate = draft.returnDate;
  const sessionPeriod = draft.sessionPeriod;
  const reason = draft.reason;

  const setSelectedRuleCode = (val: string) => updateField('selectedRuleCode', val);
  const setEmployee = (val: string) => updateField('employee', val);
  const setStartDate = (val: string) => updateField('startDate', val);
  const setReturnDate = (val: string) => updateField('returnDate', val);
  const setSessionPeriod = (val: 'ពេលព្រឹក' | 'ពេលរសៀល' | 'ពេញមួយថ្ងៃ') =>
    updateField('sessionPeriod', val);
  const setReason = (val: string) => updateField('reason', val);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [localLeaves, setLocalLeaves] = useState<LeaveRecord[]>(leaves);
  React.useEffect(() => {
    setLocalLeaves(leaves);
  }, [leaves]);

  // Modals
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [historyStaffFilter, setHistoryStaffFilter] = useState<string>(
    user.isAdmin || user.isApprover ? 'ALL' : user.nameKh
  );

  const [monthlyOpen, setMonthlyOpen] = useState<boolean>(false);
  const [filterMonth, setFilterMonth] = useState<string>('ALL');
  const [filterYear, setFilterYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );

  // Inline Reject Prompt State (avoids window.prompt)
  const [rejectTarget, setRejectTarget] = useState<LeaveRecord | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');

  // Official PDF Preview State
  const [previewLeave, setPreviewLeave] = useState<LeaveRecord | null>(null);
  const pdfCardRef = useRef<HTMLDivElement>(null);
  const leaveListPrintRef = useRef<HTMLDivElement>(null);
  const monthlyModalPrintRef = useRef<HTMLDivElement>(null);
  const [sharePdfOpen, setSharePdfOpen] = useState(false);

  const selectedRule = useMemo(
    () => LEAVE_RULES.find((r) => r.code === selectedRuleCode) || LEAVE_RULES[0],
    [selectedRuleCode]
  );

  const targetEmpName = canProxyStaff ? employee : user.nameKh;
  const targetStaff = useMemo(
    () => staffList.find((s) => s.nameKh === targetEmpName) || null,
    [staffList, targetEmpName]
  );

  const isSameDay = Boolean(startDate && returnDate && startDate === returnDate);

  const calculatedDays = useMemo(() => {
    if (!startDate || !returnDate) return 1;
    return calcLeaveDays(startDate, returnDate);
  }, [startDate, returnDate]);

  const currentYearStr = String(new Date().getFullYear());
  const usedApprovedDaysThisYear = useMemo(() => {
    return leaves
      .filter(
        (l) =>
          l.employee === targetEmpName &&
          l.status === 'APPROVED' &&
          l.startDate.startsWith(currentYearStr)
      )
      .reduce((sum, l) => sum + (Number(l.days) || 1), 0);
  }, [leaves, targetEmpName, currentYearStr]);

  const pendingLeavesCount = useMemo(
    () =>
      leaves.filter(
        (l) => l.status === 'PENDING' && canUserApproveLeave(user, l.employee, staffList)
      ).length,
    [leaves, user, staffList]
  );

  const ruleSummaryParts = useMemo(() => {
    const parts = [`📌 ${selectedRule.name}`];
    if (selectedRule.maxDaysPerRequest > 0) {
      parts.push(`យ៉ាងយូរ ${toKhmerNum(selectedRule.maxDaysPerRequest)} ថ្ងៃ/ដង`);
    }
    if (selectedRule.maxTimesPerYear > 0) {
      parts.push(`អតិបរមា ${toKhmerNum(selectedRule.maxTimesPerYear)} ដង/ឆ្នាំ`);
    }
    if (selectedRule.maxDaysPerYear > 0) {
      parts.push(`សរុប ${toKhmerNum(selectedRule.maxDaysPerYear)} ថ្ងៃ/ឆ្នាំ`);
    }
    if (selectedRule.genderRestriction !== 'ALL') {
      parts.push(`សម្រាប់តែភេទ${selectedRule.genderRestriction}`);
    }
    parts.push('ហាមសុំជាន់ថ្ងៃដដែល');
    return parts;
  }, [selectedRule]);

  const validateDatesAgainstRule = (s: string, r: string, rule: LeaveRule): boolean => {
    if (!s || !r) return true;
    if (r < s) {
      notify('ថ្ងៃចូលបម្រើការវិញមិនត្រូវមុនថ្ងៃចាប់ផ្ដើមទេ!', 'warning');
      return false;
    }
    const reqDays = calcLeaveDays(s, r);
    if (rule.maxDaysPerRequest > 0 && reqDays > rule.maxDaysPerRequest) {
      notify(
        `ប្រភេទច្បាប់ «${rule.name}» សុំបានយ៉ាងយូរត្រឹម ${toKhmerNum(rule.maxDaysPerRequest)} ថ្ងៃ!`,
        'warning'
      );
      return false;
    }
    return true;
  };

  const handleSelectRule = (code: string) => {
    setSelectedRuleCode(code);
    const rule = LEAVE_RULES.find((r) => r.code === code) || LEAVE_RULES[0];
    if (startDate && returnDate && !validateDatesAgainstRule(startDate, returnDate, rule)) {
      setReturnDate(startDate);
    }
  };

  const handleStartDateChange = (val: string) => {
    setStartDate(val);
    if (val && (!returnDate || val > returnDate)) {
      setReturnDate(val);
    } else if (val && returnDate) {
      validateDatesAgainstRule(val, returnDate, selectedRule);
    }
  };

  const handleReturnDateChange = (val: string) => {
    if (!val) {
      setReturnDate('');
      return;
    }
    if (!validateDatesAgainstRule(startDate, val, selectedRule)) {
      return;
    }
    setReturnDate(val);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetStaff && !canProxyStaff) {
      notify('រកមិនឃើញព័ត៌មានបុគ្គលិក!', 'error');
      return;
    }
    if (
      selectedRule.genderRestriction !== 'ALL' &&
      targetStaff &&
      targetStaff.gender !== selectedRule.genderRestriction
    ) {
      notify(
        `⛔ ប្រភេទច្បាប់ «${selectedRule.name}» អនុញ្ញាតសម្រាប់តែបុគ្គលិកភេទ${selectedRule.genderRestriction}ប៉ុណ្ណោះ!`,
        'error'
      );
      return;
    }
    if (!startDate || !returnDate) {
      notify('សូមជ្រើសរើសកាលបរិច្ឆេទសុំច្បាប់!', 'warning');
      return;
    }
    if (!validateDatesAgainstRule(startDate, returnDate, selectedRule)) {
      return;
    }
    if (!reason.trim()) {
      notify('សូមបញ្ចូលមូលហេតុសុំច្បាប់!', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiPost<{ success: boolean; message: string; record?: LeaveRecord }>('/api/leaves', {
        employee: targetEmpName,
        leaveType: selectedRule.name,
        startDate,
        returnDate,
        sessionPeriod: isSameDay ? sessionPeriod : '',
        reason: reason.trim(),
      });
      if (res.success) {
        if (res.record) {
          setLocalLeaves((prev) => [res.record!, ...prev.filter((x) => x.id !== res.record!.id)]);
        }
        clearDraft({ employee: targetEmpName });
        notify(res.message, 'success');
        onChanged();
      } else {
        notify(res.message || 'បរាជ័យក្នុងការបញ្ជូន!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការបញ្ជូន!', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (l: LeaveRecord) => {
    try {
      const res = await apiPost<{ success: boolean; message?: string; record?: LeaveRecord }>(
        `/api/leaves/${l.id}/action`,
        {
          action: 'APPROVED',
          approver: user.nameKh,
        }
      );
      if (!res.success) {
        notify(res.message || 'មិនអាចអនុម័តពាក្យសុំច្បាប់នេះបានទេ!', 'error');
        return;
      }
      if (res.record) {
        setLocalLeaves((prev) => prev.map((x) => (x.id === l.id ? res.record! : x)));
      }
      notify(`បានអនុម័តពាក្យសុំច្បាប់របស់ ${l.employee}!`, 'success');
      onChanged();
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអនុម័តពាក្យសុំច្បាប់នេះបានទេ!', 'error');
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    if (!rejectReasonInput.trim()) {
      notify('សូមបំពេញមូលហេតុដែលបដិសេធ!', 'warning');
      return;
    }
    try {
      const res = await apiPost<{ success: boolean; message?: string; record?: LeaveRecord }>(
        `/api/leaves/${rejectTarget.id}/action`,
        {
          action: 'REJECTED',
          approver: user.nameKh,
          rejectReason: rejectReasonInput.trim(),
        }
      );
      if (!res.success) {
        notify(res.message || 'មិនអាចបដិសេធពាក្យសុំច្បាប់នេះបានទេ!', 'error');
        return;
      }
      if (res.record) {
        setLocalLeaves((prev) => prev.map((x) => (x.id === rejectTarget.id ? res.record! : x)));
      }
      notify(`បានបដិសេធពាក្យសុំច្បាប់របស់ ${rejectTarget.employee}!`, 'info');
      setRejectTarget(null);
      setRejectReasonInput('');
      onChanged();
    } catch (err: any) {
      notify(err?.message || 'មិនអាចបដិសេធពាក្យសុំច្បាប់នេះបានទេ!', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmAction('តើអ្នកចង់លុបកំណត់ត្រាសុំច្បាប់នេះមែនទេ?');
    if (!ok) return;
    const prevSnapshot = localLeaves;
    setLocalLeaves((prev) => prev.filter((x) => x.id !== id));
    try {
      await apiDelete(`/api/leaves/${id}`);
      notify('បានលុបកំណត់ត្រាសុំច្បាប់!', 'success');
      onChanged();
    } catch (err: any) {
      setLocalLeaves(prevSnapshot);
      notify(err?.message || 'មិនអាចលុបកំណត់ត្រាសុំច្បាប់បានទេ!', 'error');
    }
  };

  // Visible leaves for inline section
  const visibleLeaves = useMemo(() => {
    if (user.isApprover || user.isAdmin) return localLeaves;
    return localLeaves.filter((l) => l.employee === user.nameKh);
  }, [localLeaves, user]);

  // History modal computations
  const effectiveHistoryStaff =
    user.isAdmin || user.isApprover ? historyStaffFilter : user.nameKh;

  const historySummaryByEmployee = useMemo(() => {
    const map = new Map<string, { nameKh: string; times: number; days: number }>();
    localLeaves.forEach((l) => {
      const prev = map.get(l.employee) || { nameKh: l.employee, times: 0, days: 0 };
      prev.times += 1;
      prev.days += Number(l.days) || 1;
      map.set(l.employee, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.days - a.days);
  }, [localLeaves]);

  const historyDetailRows = useMemo(() => {
    if (effectiveHistoryStaff === 'ALL') return localLeaves;
    return localLeaves.filter((l) => l.employee === effectiveHistoryStaff);
  }, [localLeaves, effectiveHistoryStaff]);

  const historyTotals = useMemo(() => {
    return historyDetailRows.reduce(
      (acc, l) => {
        acc.times += 1;
        acc.days += Number(l.days) || 1;
        return acc;
      },
      { times: 0, days: 0 }
    );
  }, [historyDetailRows]);

  // Monthly modal computations
  const monthlyFilteredRows = useMemo(() => {
    return leaves.filter((l) => {
      if (!user.isAdmin && !user.isApprover && l.employee !== user.nameKh) return false;
      const y = l.startDate?.slice(0, 4);
      const m = String(parseInt(l.startDate?.slice(5, 7) || '0', 10));
      if (filterYear && y !== filterYear) return false;
      if (filterMonth !== 'ALL' && m !== filterMonth) return false;
      return true;
    });
  }, [leaves, filterMonth, filterYear, user]);

  const monthlyTotals = useMemo(() => {
    return monthlyFilteredRows.reduce(
      (acc, l) => {
        acc.times += 1;
        acc.days += Number(l.days) || 1;
        return acc;
      },
      { times: 0, days: 0 }
    );
  }, [monthlyFilteredRows]);

  const handleExportMonthlyExcel = () => {
    if (!monthlyFilteredRows.length) {
      notify('មិនមានទិន្នន័យសម្រាប់នាំចេញ Excel ទេ!', 'warning');
      return;
    }
    const rows = monthlyFilteredRows.map((l, idx) => {
      const emp = staffList.find((s) => s.nameKh === l.employee);
      return {
        'ល.រ': idx + 1,
        'ថ្ងៃស្នើ': l.createdAt,
        'ឈ្មោះបុគ្គលិក': l.employee,
        'ភេទ': emp?.gender || '-',
        'ប្រភេទច្បាប់': l.leaveType,
        'ចាប់ពីថ្ងៃ': l.startDate,
        'ចូលវិញថ្ងៃ': l.returnDate,
        'ពេល': l.startDate === l.returnDate ? l.sessionPeriod || 'ពេញមួយថ្ងៃ' : '-',
        'ចំនួនថ្ងៃ': l.days,
        'មូលហេតុ': l.reason,
        'ស្ថានភាព':
          l.status === 'APPROVED' ? 'អនុម័ត' : l.status === 'REJECTED' ? 'បដិសេធ' : 'រង់ចាំ',
      };
    });
    exportObjectsToExcel(rows, 'MonthlyLeave', `Monthly_Leave_${filterMonth}_${filterYear}.xlsx`);
  };

  // Official PDF Template Computed Fields (matching v5 #pdfTemplate verbatim)
  const pdfContext = useMemo(() => {
    if (!previewLeave) return null;
    const emp = staffList.find((s) => s.nameKh === previewLeave.employee);
    const gender = emp?.gender || 'ប្រុស';
    const pronoun = gender === 'ស្រី' ? 'នាងខ្ញុំ' : 'ខ្ញុំបាទ';
    const duty = emp?.duty || 'គ្រូបង្រៀន';
    const dutyTrim = duty.trim();
    const isDirector = dutyTrim.includes('នាយក') && !dutyTrim.includes('នាយករង');
    const orgInfo = settings.orgInfo;
    const isSchool = /វិទ្យាល័យ|សាលា/.test(orgInfo.orgName || '');
    const normalRecipient = isSchool
      ? `លោកនាយក${orgInfo.orgName}`
      : `ប្រធាន${orgInfo.orgName}`;
    const recipientTitle = isDirector
      ? `ប្រធាន${getParentOrgWithDistrict(orgInfo)}`
      : normalRecipient;

    const reqYear = previewLeave.startDate?.slice(0, 4) || currentYearStr;
    const accDays = leaves
      .filter(
        (l) =>
          l.employee === previewLeave.employee &&
          l.status === 'APPROVED' &&
          l.startDate.startsWith(reqYear)
      )
      .reduce((s, l) => s + (Number(l.days) || 1), 0);

    const requestDateYMD = previewLeave.createdAt?.slice(0, 10) || previewLeave.startDate;
    const dtFmt = getKhmerFormattedDates(requestDateYMD, orgInfo.placeShort);

    const leaveTypeClean = previewLeave.leaveType.startsWith('ច្បាប់')
      ? previewLeave.leaveType.replace(/^ច្បាប់/, '')
      : previewLeave.leaveType;

    const isSame = previewLeave.startDate === previewLeave.returnDate;
    const sessionLabel =
      isSame && previewLeave.sessionPeriod ? ` (${previewLeave.sessionPeriod})` : '';

    return {
      emp,
      pronoun,
      duty,
      recipientTitle,
      accDays: accDays > 0 ? accDays : previewLeave.days,
      dtFmt,
      leaveTypeClean,
      startDateKh: formatDateKhLocal(previewLeave.startDate),
      endDateKh: computeEndDateKh(previewLeave.startDate, previewLeave.returnDate),
      returnDateKh: formatDateKhLocal(previewLeave.returnDate),
      sessionLabel,
      isApproved: previewLeave.status === 'APPROVED',
      orgInfo,
    };
  }, [previewLeave, staffList, settings.orgInfo, leaves, currentYearStr]);

  const openPdfForLeave = (l: LeaveRecord) => {
    if (l.status !== 'APPROVED') {
      notify('⛔ សំណើសុំច្បាប់នេះមិនទាន់ត្រូវបានអនុម័តនៅឡើយទេ (មិនទាន់មានត្រាអនុម័ត)!', 'warning');
      return;
    }
    setHistoryOpen(false);
    setPreviewLeave(l);
  };

  return (
    <div className="space-y-4">
      {/* Main Leave Request Form Card (v5 Layout + v6 Same-day Session Support) */}
      <section className="bg-white rounded-2xl shadow-xs p-5 md:p-6 border border-slate-200 space-y-4">
        <div className="border-b pb-3 flex flex-wrap justify-between items-center gap-2">
          <div>
            <h2 className="text-base md:text-lg font-bold text-blue-900 font-muol">
              📝 ពាក្យសុំច្បាប់ឈប់សម្រាក
            </h2>
            <p className="text-[11px] text-amber-700 font-semibold mt-0.5">
              ℹ️ នាយករងអាចអនុម័តពាក្យសុំច្បាប់បុគ្គលិកបាន ប៉ុន្តែពាក្យសុំច្បាប់របស់នាយករងផ្ទាល់ត្រូវរង់ចាំ នាយក ឬ Admin អនុម័តជាមុនសិន ទើបអាចទាញយក PDF មានត្រាបាន។
            </p>
          </div>
          {user.isApprover && (
            <button
              type="button"
              onClick={() => {
                if (onOpenApprovals) {
                  onOpenApprovals();
                } else {
                  setHistoryStaffFilter('ALL');
                  setHistoryOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                ពិនិត្យសំណើរង់ចាំអនុម័ត
                {pendingLeavesCount > 0 ? ` (${toKhmerNum(pendingLeavesCount)})` : ''}
              </span>
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} data-persisted-form="manual" className="space-y-4">
          {/* Leave Type Rule Buttons + Summary Box */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-bold text-slate-800">
                ជ្រើសរើសប្រភេទនៃការសុំច្បាប់ *
              </label>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-blue-900">
                ប្រើប្រាស់រួចឆ្នាំនេះ៖ {toKhmerNum(usedApprovedDaysThisYear)} /{' '}
                {toKhmerNum(leaveSettings.maxAnnualDays)} ថ្ងៃ
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {LEAVE_RULES.map((rule) => {
                const active = rule.code === selectedRuleCode;
                return (
                  <button
                    key={rule.code}
                    type="button"
                    onClick={() => handleSelectRule(rule.code)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                    }`}
                  >
                    {rule.name}
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] md:text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
              {ruleSummaryParts.join(' • ')}
            </div>
          </div>

          {/* 2-Column Main Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left Column: Staff Selection + Staff Bio Box */}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ឈ្មោះបុគ្គលិក *
                </label>
                {canProxyStaff ? (
                  <select
                    value={employee}
                    onChange={(e) => setEmployee(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                  >
                    {staffList.map((s) => (
                      <option key={s.id} value={s.nameKh}>
                        {s.nameKh}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    readOnly
                    value={user.nameKh}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-100 text-sm font-bold text-slate-900"
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-600">
                <div>
                  អក្សរឡាតាំង:
                  <span className="font-semibold text-slate-900 block mt-0.5">
                    {targetStaff?.nameLatin || '-'}
                  </span>
                </div>
                <div>
                  ភេទ:
                  <span className="font-semibold text-slate-900 block mt-0.5">
                    {targetStaff?.gender || user.gender || '-'}
                  </span>
                </div>
                <div className="col-span-2 pt-1.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    ថ្ងៃខែឆ្នាំកំណើត:{' '}
                    <b className="text-slate-900">{targetStaff?.dob || '-'}</b>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 font-bold">
                    ស្នើសុំ៖ {toKhmerNum(calculatedDays)} ថ្ងៃ
                    {isSameDay ? ` (${sessionPeriod})` : ''}
                  </span>
                </div>
              </div>
            </div>

            {/* Right Column: Dates + v6 Session + Reason */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ចាប់ពីថ្ងៃទី *
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => handleStartDateChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono-num bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ចូលបម្រើការវិញថ្ងៃទី *
                  </label>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => handleReturnDateChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono-num bg-white"
                  />
                </div>
              </div>

              {/* v6 #3: Same-day session period selector (1 session = 1 day) */}
              {isSameDay && (
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-2.5 space-y-1.5 text-xs">
                  <div className="font-bold text-purple-900">
                    🕒 ជ្រើសរើសពេល (ថ្ងៃចាប់ផ្ដើម និងថ្ងៃមកវិញដូចគ្នា — ១ពេលស្មើ ១ថ្ងៃដូចគ្នា)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {SESSION_OPTIONS.map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border cursor-pointer font-semibold text-[11px] ${
                          sessionPeriod === opt.value
                            ? 'bg-purple-700 text-white border-purple-700'
                            : 'bg-white text-slate-800 border-purple-200 hover:bg-purple-100/50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="leaveSessionPeriod"
                          value={opt.value}
                          checked={sessionPeriod === opt.value}
                          onChange={() => setSessionPeriod(opt.value)}
                          className="sr-only"
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  មូលហេតុសុំច្បាប់ *
                </label>
                <textarea
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                  placeholder="បញ្ជាក់ពីមូលហេតុ..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-sm bg-white"
                />
              </div>
            </div>
          </div>

          {/* 3-Button Action Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-200">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold py-2.5 px-4 rounded-xl text-xs md:text-sm shadow-xs"
            >
              <Send className="w-4 h-4" />
              <span>📨 បញ្ជូនសំណើសុំច្បាប់</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setHistoryStaffFilter(user.isAdmin || user.isApprover ? 'ALL' : user.nameKh);
                setHistoryOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 bg-slate-700 hover:bg-slate-800 text-white font-semibold py-2.5 px-4 rounded-xl text-xs md:text-sm shadow-xs"
            >
              <ClipboardList className="w-4 h-4" />
              <span>📋 ប្រវត្តិសុំច្បាប់ & PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setMonthlyOpen(true)}
              className="inline-flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold py-2.5 px-4 rounded-xl text-xs md:text-sm shadow-xs"
            >
              <CalendarDays className="w-4 h-4" />
              <span>📅 បញ្ជីតាមខែ</span>
            </button>
          </div>
        </form>
      </section>

      {/* Inline Rejection Reason Box (when approver clicks Reject) */}
      {rejectTarget && (
        <section className="bg-red-50 border-2 border-red-300 rounded-2xl p-4 space-y-2.5 text-xs shadow-sm">
          <div className="flex justify-between items-center">
            <span className="font-bold text-red-800">
              ❌ បដិសេធសំណើសុំច្បាប់របស់៖ <b>{rejectTarget.employee}</b> ({rejectTarget.startDate})
            </span>
            <button
              type="button"
              onClick={() => {
                setRejectTarget(null);
                setRejectReasonInput('');
              }}
              className="p-1 text-slate-500 hover:text-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block font-semibold text-red-900 mb-1">
              សូមបំពេញមូលហេតុដែលបដិសេធ *
            </label>
            <textarea
              rows={2}
              value={rejectReasonInput}
              onChange={(e) => setRejectReasonInput(e.target.value)}
              placeholder="បញ្ជាក់មូលហេតុបដិសេធ..."
              className="w-full px-3 py-2 border border-red-300 rounded-xl bg-white text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setRejectTarget(null);
                setRejectReasonInput('');
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 font-semibold"
            >
              បោះបង់
            </button>
            <button
              type="button"
              onClick={handleConfirmReject}
              className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold"
            >
              📨 បញ្ជាក់បដិសេធ
            </button>
          </div>
        </section>
      )}

      {/* Quick Leave History Overview Table */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-sm text-slate-900">
              📋 បញ្ជីសំណើសុំច្បាប់ថ្មីៗ ({toKhmerNum(visibleLeaves.length)})
            </h3>
            <span className="text-[11px] text-slate-500">
              ចុច «🖨️ PDF (មានត្រា)» សម្រាប់សំណើដែលបានអនុម័តរួច
            </span>
          </div>
          <ExportActionBar
            onExportExcel={() => {
              const rows = visibleLeaves.map((l, idx) => ({
                'ល.រ': idx + 1,
                ថ្ងៃស្នើ: l.createdAt,
                ឈ្មោះបុគ្គលិក: l.employee,
                ប្រភេទច្បាប់: l.leaveType,
                ថ្ងៃចាប់ផ្ដើម: l.startDate,
                ថ្ងៃចូលវិញ: l.returnDate,
                វេន: l.sessionPeriod || '',
                ចំនួនថ្ងៃ: l.days,
                មូលហេតុ: l.reason,
                ស្ថានភាព: l.status,
              }));
              exportObjectsToExcel(rows, 'Leaves', `ប្រវត្តិសុំច្បាប់_${getTodayYMDLocal()}.xlsx`);
            }}
            onImportExcelFile={
              user.isAdmin
                ? async (file) => {
                    const rows = await readExcelFileToObjects(file);
                    if (!rows.length) {
                      notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                      return;
                    }
                    const confirmed = await confirmReplaceOnImport(confirmAction, 'បញ្ជីសំណើសុំច្បាប់');
                    if (!confirmed) return;
                    const res = await apiPost<{ success: boolean; message: string }>('/api/leaves/import', {
                      isAdmin: user.isAdmin,
                      rows,
                      mode: 'replace',
                    });
                    notify(res.message, res.success ? 'success' : 'error');
                    if (res.success) onChanged();
                  }
                : undefined
            }
            showImport={user.isAdmin}
            printRef={leaveListPrintRef}
            fileName={`បញ្ជីសុំច្បាប់_${getTodayYMDLocal()}`}
            orientation="landscape"
            shareTitle="បញ្ជីសំណើសុំច្បាប់ — វិទ្យាល័យ ស្រែណូយ"
            shareText={`សំណើសុំច្បាប់សរុប ${visibleLeaves.length} ដង`}
            clearModuleKey="leaves"
            clearModuleLabel="ប្រវត្តិសំណើសុំច្បាប់"
            userForClear={user}
            canClearOnExport={user.isAdmin}
            onAfterClear={onChanged}
            compact
          />
        </div>

        <div ref={leaveListPrintRef} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="official-table">
            <thead>
              <tr>
                <th className="w-10">ល.រ</th>
                <th>ថ្ងៃស្នើ</th>
                <th>ឈ្មោះបុគ្គលិក</th>
                <th>ប្រភេទច្បាប់</th>
                <th>ចាប់ពី ➔ ចូលវិញ / ពេល</th>
                <th>ចំនួនថ្ងៃ</th>
                <th>ស្ថានភាព & មូលហេតុ / PDF</th>
                {(user.isApprover || user.isAdmin) && <th>សកម្មភាព</th>}
              </tr>
            </thead>
            <tbody>
              {visibleLeaves.length === 0 ? (
                <tr>
                  <td
                    colSpan={user.isApprover || user.isAdmin ? 8 : 7}
                    className="text-center py-6 text-slate-400"
                  >
                    មិនទាន់មានប្រវត្តិសុំច្បាប់ទេ
                  </td>
                </tr>
              ) : (
                visibleLeaves.map((l, idx) => (
                  <tr key={l.id}>
                    <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                    <td className="text-center whitespace-nowrap font-mono-num text-[11px]">
                      {l.createdAt}
                    </td>
                    <td className="font-bold whitespace-nowrap">{l.employee}</td>
                    <td className="whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-800 text-[11px] font-semibold">
                        {l.leaveType}
                      </span>
                    </td>
                    <td className="text-center whitespace-nowrap font-mono-num">
                      {l.startDate === l.returnDate ? (
                        <div>
                          <div>{l.startDate}</div>
                          {l.sessionPeriod && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 font-sans text-[11px] font-bold">
                              {l.sessionPeriod}
                            </span>
                          )}
                        </div>
                      ) : (
                        `${l.startDate} ➔ ${l.returnDate}`
                      )}
                    </td>
                    <td className="text-center font-bold tabular-nums whitespace-nowrap">
                      {toKhmerNum(l.days)} ថ្ងៃ
                    </td>
                    <td className="space-y-1">
                      <div className="text-slate-700">{l.reason}</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {l.status === 'APPROVED' ? (
                          <>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                              ✅ បានអនុម័ត ({l.approver})
                            </span>
                            <button
                              type="button"
                              onClick={() => openPdfForLeave(l)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                            >
                              🖨️ PDF (មានត្រា)
                            </button>
                          </>
                        ) : l.status === 'REJECTED' ? (
                          <div>
                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-bold text-[10px]">
                              ❌ បានបដិសេធ
                            </span>
                            {l.rejectReason && (
                              <div className="text-[11px] text-red-600 mt-0.5">
                                មូលហេតុ៖ {l.rejectReason}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                            ⏳ រង់ចាំការអនុម័ត
                          </span>
                        )}
                      </div>
                    </td>
                    {(user.isApprover || user.isAdmin) && (
                      <td className="text-center whitespace-nowrap space-x-1">
                        {user.isApprover && l.status === 'PENDING' && (
                          canUserApproveLeave(user, l.employee, staffList) ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleApprove(l)}
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                title="អនុម័ត"
                              >
                                <Check className="w-3.5 h-3.5 inline" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectTarget(l);
                                  setRejectReasonInput('');
                                }}
                                className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold"
                                title="បដិសេធ"
                              >
                                <XCircle className="w-3.5 h-3.5 inline" />
                              </button>
                            </>
                          ) : (
                            <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[10px] font-bold">
                              រង់ចាំ នាយក/Admin
                            </span>
                          )
                        )}
                        {user.isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(l.id)}
                            className="px-2 py-1 rounded bg-slate-100 text-red-600 hover:bg-red-50 text-[11px]"
                            title="លុប"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* v5 History Modal (📋 ប្រវត្តិសុំច្បាប់ & PDF) */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-3 md:p-5">
          <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full p-5 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-base md:text-lg font-bold text-blue-900 font-muol">
                📋 ប្រវត្តិស្នើសុំច្បាប់
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(user.isAdmin || user.isApprover) && (
              <div className="flex flex-wrap gap-2 items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
                <label className="text-xs font-bold text-slate-700">បុគ្គលិក៖</label>
                <select
                  value={historyStaffFilter}
                  onChange={(e) => setHistoryStaffFilter(e.target.value)}
                  className="flex-1 min-w-[200px] px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs md:text-sm font-semibold"
                >
                  <option value="ALL">-- បុគ្គលិកទាំងអស់ (សង្ខេបតាមបុគ្គល) --</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.nameKh}>
                      {s.nameKh}
                    </option>
                  ))}
                </select>
                {historyStaffFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setHistoryStaffFilter('ALL')}
                    className="px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-xs font-semibold text-slate-800"
                  >
                    ត្រឡប់បញ្ជីរួម
                  </button>
                )}
              </div>
            )}

            {effectiveHistoryStaff === 'ALL' && (user.isAdmin || user.isApprover) ? (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs md:text-sm">
                  <thead className="bg-slate-100 border-b">
                    <tr>
                      <th className="p-2.5 text-center w-14">ល.រ</th>
                      <th className="p-2.5">ឈ្មោះបុគ្គលិក</th>
                      <th className="p-2.5 text-center">ចំនួនដង</th>
                      <th className="p-2.5 text-right">ថ្ងៃសរុប</th>
                      <th className="p-2.5 text-center">មើលលម្អិត</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {historySummaryByEmployee.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-400">
                          ពុំទាន់មានទិន្នន័យទេ
                        </td>
                      </tr>
                    ) : (
                      historySummaryByEmployee.map((item, idx) => (
                        <tr key={item.nameKh}>
                          <td className="p-2.5 text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                          <td className="p-2.5 font-semibold">{item.nameKh}</td>
                          <td className="p-2.5 text-center tabular-nums">
                            {toKhmerNum(item.times)} ដង
                          </td>
                          <td className="p-2.5 text-right font-bold text-blue-700 tabular-nums">
                            {toKhmerNum(item.days)} ថ្ងៃ
                          </td>
                          <td className="p-2.5 text-center">
                            <button
                              type="button"
                              onClick={() => setHistoryStaffFilter(item.nameKh)}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 rounded-lg text-xs font-semibold"
                            >
                              មើល
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs md:text-sm">
                  <thead className="bg-slate-100 border-b">
                    <tr>
                      <th className="p-2.5">ថ្ងៃស្នើ</th>
                      <th className="p-2.5">ឈ្មោះ</th>
                      <th className="p-2.5">ប្រភេទ</th>
                      <th className="p-2.5">ចាប់ពី</th>
                      <th className="p-2.5">ចូលវិញ / ពេល</th>
                      <th className="p-2.5 text-center">ថ្ងៃ</th>
                      <th className="p-2.5">ស្ថានភាព & មូលហេតុ / PDF</th>
                      {user.isAdmin && <th className="p-2.5 text-center">លុប</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {historyDetailRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={user.isAdmin ? 8 : 7}
                          className="p-6 text-center text-slate-400"
                        >
                          ពុំទាន់មានទិន្នន័យទេ។
                        </td>
                      </tr>
                    ) : (
                      historyDetailRows.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2.5 whitespace-nowrap text-xs font-mono-num">
                            {it.createdAt}
                          </td>
                          <td className="p-2.5 font-semibold whitespace-nowrap">{it.employee}</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-semibold">
                              {it.leaveType || 'រយៈពេលខ្លី'}
                            </span>
                          </td>
                          <td className="p-2.5 whitespace-nowrap font-mono-num">{it.startDate}</td>
                          <td className="p-2.5 whitespace-nowrap font-mono-num">
                            {it.startDate === it.returnDate && it.sessionPeriod
                              ? `${it.returnDate} (${it.sessionPeriod})`
                              : it.returnDate}
                          </td>
                          <td className="p-2.5 text-center font-bold tabular-nums">
                            {toKhmerNum(it.days)}
                          </td>
                          <td className="p-2.5 space-y-1">
                            <div>{it.reason}</div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {it.status === 'PENDING' && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  ⏳ រង់ចាំការអនុម័ត
                                </span>
                              )}
                              {it.status === 'REJECTED' && (
                                <div>
                                  <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                                    ❌ បានបដិសេធ
                                  </span>
                                  {it.rejectReason && (
                                    <div className="text-[11px] text-red-600 mt-0.5">
                                      មូលហេតុ៖ {it.rejectReason}
                                    </div>
                                  )}
                                </div>
                              )}
                              {it.status === 'APPROVED' && (
                                <>
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                                    ✅ បានអនុម័ត
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openPdfForLeave(it)}
                                    className="bg-green-600 hover:bg-green-700 text-white px-2.5 py-0.5 rounded text-[11px] font-semibold"
                                  >
                                    🖨️ PDF (មានត្រា)
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                          {user.isAdmin && (
                            <td className="p-2.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleDelete(it.id)}
                                className="bg-red-500 hover:bg-red-600 text-white px-2.5 py-1 rounded text-xs font-semibold"
                              >
                                លុប
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs md:text-sm font-semibold">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                សរុប៖ <span className="text-blue-600">{toKhmerNum(historyTotals.times)}</span> ដង
              </div>
              <div className="bg-blue-50 p-3 rounded-xl border border-blue-200 text-right">
                សរុប៖ <span className="text-red-600">{toKhmerNum(historyTotals.days)}</span> ថ្ងៃ
              </div>
            </div>
          </div>
        </div>
      )}

      {/* v5 Monthly Leave Modal (📅 បញ្ជីសុំច្បាប់តាមខែ) */}
      {monthlyOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-3 md:p-5">
          <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full p-5 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <h3 className="text-base md:text-lg font-bold text-emerald-900 font-muol">
                📅 បញ្ជីសុំច្បាប់តាមខែ
              </h3>
              <button
                type="button"
                onClick={() => setMonthlyOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs font-semibold"
              >
                <option value="ALL">-- គ្រប់ខែ --</option>
                {KH_MONTHS.map((m, i) => (
                  <option key={m} value={String(i + 1)}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={filterYear}
                onChange={(e) => setFilterYear(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded-xl bg-white text-xs font-semibold"
              >
                <option value="2025">២០២៥</option>
                <option value="2026">២០២៦</option>
                <option value="2027">២០២៧</option>
              </select>
              <ExportActionBar
                onExportExcel={handleExportMonthlyExcel}
                printRef={monthlyModalPrintRef}
                fileName={`របាយការណ៍សុំច្បាប់_${filterMonth}_${filterYear}`}
                orientation="landscape"
                shareTitle={`របាយការណ៍សុំច្បាប់ប្រចាំខែ (${filterMonth}/${filterYear})`}
                shareText={`សរុប ${monthlyTotals.times} ដង (${monthlyTotals.days} ថ្ងៃ)`}
                clearModuleKey="leaves"
                clearModuleLabel="ប្រវត្តិសំណើសុំច្បាប់"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={onChanged}
                compact
              />
            </div>

            <div ref={monthlyModalPrintRef} className="overflow-x-auto border border-slate-200 rounded-xl bg-white p-1">
              <div className="hidden print:block text-center pb-2 mb-2 border-b border-slate-200">
                <div className="font-muol text-xs text-slate-900">
                  {settings.orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                </div>
                <div className="font-bold text-xs text-slate-800">
                  របាយការណ៍សុំច្បាប់ប្រចាំខែ ({filterMonth === 'ALL' ? 'គ្រប់ខែ' : `ខែ ${toKhmerNum(filterMonth)}`} / ឆ្នាំ {toKhmerNum(filterYear)})
                </div>
              </div>
              <table className="w-full text-left text-xs md:text-sm">
                <thead className="bg-slate-100 border-b">
                  <tr>
                    <th className="p-2.5">ថ្ងៃស្នើ</th>
                    <th className="p-2.5">ឈ្មោះ</th>
                    <th className="p-2.5 text-center">ភេទ</th>
                    <th className="p-2.5">ប្រភេទ</th>
                    <th className="p-2.5">ចាប់ពី</th>
                    <th className="p-2.5">ចូលវិញ</th>
                    <th className="p-2.5 text-center">ពេល</th>
                    <th className="p-2.5 text-center">ថ្ងៃ</th>
                    <th className="p-2.5">មូលហេតុ</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {monthlyFilteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-6 text-center text-slate-400">
                        មិនមានកំណត់ត្រាសុំច្បាប់ក្នុងខែនេះទេ
                      </td>
                    </tr>
                  ) : (
                    monthlyFilteredRows.map((it) => {
                      const emp = staffList.find((s) => s.nameKh === it.employee);
                      return (
                        <tr key={it.id}>
                          <td className="p-2.5 whitespace-nowrap text-xs font-mono-num">
                            {it.createdAt}
                          </td>
                          <td className="p-2.5 font-semibold whitespace-nowrap">{it.employee}</td>
                          <td className="p-2.5 text-center">{emp?.gender || '-'}</td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-[11px] font-semibold">
                              {it.leaveType}
                            </span>
                          </td>
                          <td className="p-2.5 whitespace-nowrap font-mono-num">{it.startDate}</td>
                          <td className="p-2.5 whitespace-nowrap font-mono-num">{it.returnDate}</td>
                          <td className="p-2.5 text-center text-xs">
                            {it.startDate === it.returnDate ? it.sessionPeriod || 'ពេញមួយថ្ងៃ' : '-'}
                          </td>
                          <td className="p-2.5 text-center font-bold tabular-nums">
                            {toKhmerNum(it.days)}
                          </td>
                          <td className="p-2.5">{it.reason}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
              {(() => {
                const dt = getKhmerFormattedDates(undefined, settings.orgInfo?.placeShort);
                const principalName = staffList.find((e) => /នាយក/.test(e.duty || ''))?.nameKh;
                return (
                  <div className="hidden print:flex justify-end pt-4 pr-4 pb-2 text-[11px] leading-relaxed text-slate-900">
                    <div className="text-center min-w-[240px] space-y-0.5">
                      <div>{dt.lunarLine}</div>
                      <div>{dt.solarLine}</div>
                      <div className="font-bold mt-1">នាយកសាលា</div>
                      <StaffSignatureBlock
                        signerName={principalName}
                        staffList={staffList}
                        compact
                        align="center"
                      />
                      {principalName && <div className="font-semibold">{principalName}</div>}
                    </div>
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs md:text-sm font-semibold">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                សរុប៖ <span className="text-blue-600">{toKhmerNum(monthlyTotals.times)}</span> ដង
              </div>
              <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-200 text-right">
                សរុប៖ <span className="text-red-600">{toKhmerNum(monthlyTotals.days)}</span> ថ្ងៃ
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Official Cambodian Leave Letter PDF View Modal (Exact v5 #pdfTemplate) */}
      {previewLeave && pdfContext && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-2 md:p-6 overflow-y-auto">
          <div className="max-w-3xl w-full space-y-3 my-auto">
            {/* Toolbar matching v5 */}
            <div className="no-print flex flex-wrap justify-between items-center bg-white p-3.5 md:p-4 rounded-2xl shadow-lg border gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    notify('កំពុងរៀបចំឯកសារ PDF...', 'info');
                    try {
                      await exportElementToPdf(
                        pdfCardRef.current,
                        `Leave_Request_${previewLeave.employee}.pdf`
                      );
                      notify('បានទាញយកឯកសារ PDF រួចរាល់!', 'success');
                    } catch (err) {
                      console.error('Leave PDF export failed:', err);
                      notify('មិនអាចទាញយកឯកសារ PDF បានទេ សូមព្យាយាមម្ដងទៀត!', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-semibold text-xs md:text-sm shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>📥 ទាញយក PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl font-semibold text-xs md:text-sm shadow-xs"
                >
                  <Printer className="w-4 h-4" />
                  <span>🖨️ បោះពុម្ព</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    notify('កំពុងរៀបចំរូបភាព JPG...', 'info');
                    try {
                      await exportElementAsJpg(
                        pdfCardRef.current,
                        `Leave_Request_${previewLeave.employee}.jpg`
                      );
                      notify('បានទាញយករូបភាព JPG រួចរាល់!', 'success');
                    } catch (err) {
                      console.error('Leave JPG export failed:', err);
                      notify('មិនអាចទាញយករូបភាព JPG បានទេ សូមព្យាយាមម្ដងទៀត!', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-xl font-semibold text-xs md:text-sm shadow-xs"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>🖼️ JPG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSharePdfOpen(true)}
                  className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl font-semibold text-xs md:text-sm shadow-xs"
                >
                  <Share2 className="w-4 h-4" />
                  <span>ចែករំលែក</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPreviewLeave(null)}
                className="bg-slate-600 hover:bg-slate-700 text-white px-4 py-2 rounded-xl text-xs md:text-sm font-semibold"
              >
                🔙 ត្រឡប់
              </button>
            </div>
            <ShareModal
              open={sharePdfOpen}
              onClose={() => setSharePdfOpen(false)}
              title={`ពាក្យសុំច្បាប់ — ${previewLeave.employee}`}
              text={`${previewLeave.leaveType} (${previewLeave.startDate} • ${previewLeave.days} ថ្ងៃ)`}
              fileName={`Leave_Request_${previewLeave.employee}`}
              printRef={pdfCardRef}
            />

            {/* Official Letter Sheet (#pdfTemplate) */}
            <div className="max-h-[82vh] overflow-y-auto rounded-2xl shadow-2xl">
              <div
                ref={pdfCardRef}
                className="bg-white px-8 py-10 md:px-14 md:py-12 text-slate-900 leading-[1.9] text-[14px] md:text-[15px] print-target"
              >
                <div className="text-center font-muol text-sm mb-3">
                  <p>ព្រះរាជាណាចក្រកម្ពុជា</p>
                  <p>ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
                </div>

                <div className="text-left font-muol text-xs md:text-[14px] mb-4 leading-relaxed">
                  <p>{formatDistrictAdmin(pdfContext.orgInfo.district)}</p>
                  <p>{pdfContext.orgInfo.parentOrg}</p>
                  <p>{pdfContext.orgInfo.orgName}</p>
                </div>

                <div className="text-center my-5">
                  <h2 className="font-muol text-lg md:text-xl">ពាក្យសុំច្បាប់</h2>
                </div>

                <div className="text-justify space-y-3">
                  <p className="indent-8">
                    <span>{pdfContext.pronoun}</span>ឈ្មោះ{' '}
                    <span className="font-bold">{previewLeave.employee}</span> (អក្សរឡាតាំង){' '}
                    <span className="font-semibold">{pdfContext.emp?.nameLatin || '-'}</span>{' '}
                    កើតនៅថ្ងៃទី <span>{pdfContext.emp?.dob || '-'}</span> ជា
                    <span>{pdfContext.emp?.level || 'គ្រូបង្រៀន'}</span> ឯកទេស{' '}
                    <span>{pdfContext.emp?.subject || '-'}</span> តួនាទី / ភារកិច្ច{' '}
                    <span>{pdfContext.duty}</span> នៅ
                    <span>{pdfContext.orgInfo.orgName}</span>{' '}
                    <span>{pdfContext.orgInfo.district}</span>{' '}
                    <span>{pdfContext.orgInfo.province}</span> ។
                  </p>

                  <div className="text-center my-4 font-muol text-sm">
                    <p>សូមគោរពជូន</p>
                    <p>{pdfContext.recipientTitle}</p>
                  </div>

                  <div className="pl-4 md:pl-8 space-y-1.5">
                    <p>
                      <span className="font-bold">- កម្មវត្ថុៈ</span>{' '}
                      <span className="font-bold">
                        សំណើសុំច្បាប់{pdfContext.leaveTypeClean}
                      </span>{' '}
                      ចំនួន <span className="font-bold">{toKhmerNum(previewLeave.days)}</span> ថ្ងៃ
                    </p>
                    <p className="pl-16">
                      ចំនួនឈប់សម្រាកសរុបបូកយោងក្នុងឆ្នាំ{' '}
                      <span className="font-bold">{toKhmerNum(pdfContext.accDays)}</span> ថ្ងៃ
                    </p>
                    <p>
                      <span className="font-bold">- មូលហេតុៈ</span>{' '}
                      <span>{previewLeave.reason}</span>
                    </p>
                  </div>

                  <p className="indent-8 pt-2">
                    អាស្រ័យដូចបានជម្រាបជូន និងមូលហេតុខាងលើ{' '}
                    <span>{pdfContext.pronoun}</span> សំណូមពរសូម{' '}
                    <span className="font-semibold">{pdfContext.recipientTitle}</span>{' '}
                    មេត្តាអនុញ្ញាតច្បាប់ឈប់សម្រាក ចំនួន{' '}
                    <span className="font-bold">{toKhmerNum(previewLeave.days)}</span> ថ្ងៃ
                    ដោយគិតចាប់ពី{' '}
                    <span className="font-semibold">{pdfContext.startDateKh}</span> ដល់{' '}
                    <span className="font-semibold">
                      {pdfContext.endDateKh}
                      {pdfContext.sessionLabel}
                    </span>{' '}
                    និងចូលបម្រើការវិញនៅថ្ងៃទី{' '}
                    <span className="font-semibold">{pdfContext.returnDateKh}</span> ឱ្យ
                    <span>{pdfContext.pronoun}</span>ដោយអនុគ្រោះ ។
                  </p>

                  <p className="indent-8">
                    សូម <span className="font-semibold">{pdfContext.recipientTitle}</span>{' '}
                    ទទួលយកការគោរពដ៏ខ្ពង់ខ្ពស់ អំពីខ្ញុំ ។
                  </p>
                </div>

                {/* Signature & Stamp Block (v5 lines 1047-1050) */}
                <div className="mt-6 grid grid-cols-2 gap-4 text-xs md:text-[14px]">
                  <div className="pt-12 mt-6 text-center flex flex-col items-center justify-end min-h-[190px]">
                    {pdfContext.isApproved && settings.stampUrl && (
                      <img
                        src={settings.stampUrl}
                        alt="ត្រា និងហត្ថលេខា"
                        className="mx-auto max-h-48 sm:max-h-56 w-auto object-contain pointer-events-none select-none mix-blend-multiply"
                      />
                    )}
                  </div>
                  <div className="text-center space-y-1">
                    <p className="italic text-xs">{pdfContext.dtFmt.lunarLine}</p>
                    <p className="italic text-xs mb-2">{pdfContext.dtFmt.solarLine}</p>
                    <p className="font-bold pt-2">ហត្ថលេខាអ្នកសាមីខ្លួន</p>
                    <div className="min-h-[64px] flex items-center justify-center my-1">
                      {pdfContext.emp?.signatureUrl ? (
                        <img
                          src={pdfContext.emp.signatureUrl}
                          alt="ហត្ថលេខា"
                          className="max-h-16 w-auto mx-auto mix-blend-multiply"
                        />
                      ) : (
                        <div className="h-12" />
                      )}
                    </div>
                    <p className="font-bold">{previewLeave.employee}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
