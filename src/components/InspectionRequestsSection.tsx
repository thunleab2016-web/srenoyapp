import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Clock,
  Edit3,
  Send,
  Search,
  Trash2,
  X,
  XCircle,
  ArrowRightCircle,
  AlertTriangle,
} from 'lucide-react';
import type {
  Employee,
  InspectionPlan,
  InspectionRequest,
  InspectionRequestStatus,
  StaffMonthlySelfInspection,
  UserSession,
} from '../types';
import { apiDelete, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import { KH_MONTHS, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import {
  findMatching89SelfEvalForMonths,
  parseYmdYearMonth,
} from '../utils/staffMonthlySelfInspection';
import { ExportActionBar } from './ExportActionBar';
import { KhmerDateInput } from './KhmerDateInput';
import { useUi } from './UiFeedback';

interface InspectionRequestsSectionProps {
  user: UserSession;
  staffList?: Employee[];
  requests: InspectionRequest[];
  staffSelfInspections?: StaffMonthlySelfInspection[];
  isReviewer: boolean;
  onReload: () => void | Promise<void>;
  onOpenSelfEval?: () => void;
  onPulledToPlan?: (plan: InspectionPlan) => void;
}

const INSPECT_TYPE_OPTIONS = [
  'អធិការកិច្ចថ្នាក់រៀន',
  'ត្រួតពិនិត្យបច្ចេកទេស និងឯកសារបង្រៀន',
  'ស្នើសុំបង្ហាត់បង្ហាញ / ប្រឹក្សាបច្ចេកទេស',
  'ត្រួតពិនិត្យការងាររដ្ឋបាល / ជំនាញ',
];

function computeWeekFromDate(ymd: string): number {
  const m = String(ymd || '').match(/^\d{4}-\d{2}-(\d{2})/);
  if (!m) return 1;
  const day = parseInt(m[1], 10) || 1;
  return Math.min(4, Math.max(1, Math.ceil(day / 7)));
}

function getStatusBadge(status: InspectionRequestStatus) {
  if (status === 'APPROVED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold">
        <CheckCircle2 className="w-3 h-3" />
        បានយល់ព្រម
      </span>
    );
  }
  if (status === 'REJECTED') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-[11px] font-bold">
        <XCircle className="w-3 h-3" />
        បានបដិសេធ
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold">
      <Clock className="w-3 h-3" />
      រង់ចាំការយល់ព្រម
    </span>
  );
}

export const InspectionRequestsSection: React.FC<InspectionRequestsSectionProps> = ({
  user,
  staffList = [],
  requests,
  staffSelfInspections = [],
  isReviewer,
  onReload,
  onOpenSelfEval,
  onPulledToPlan,
}) => {
  const { notify, confirmAction } = useUi();

  const [editId, setEditId] = useState('');
  const [requesterName, setRequesterName] = useState(user.nameKh || '');
  const [inspectType, setInspectType] = useState(INSPECT_TYPE_OPTIONS[0]);
  const [subject, setSubject] = useState('');
  const [gradeClass, setGradeClass] = useState('');
  const [lessonTopic, setLessonTopic] = useState('');
  const [preferredDate, setPreferredDate] = useState(getTodayYMDLocal);
  const [timeSlot, setTimeSlot] = useState('08:00 - 09:00');
  const [inspectGroup, setInspectGroup] = useState('ក្រុមទី ១');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Review Modal
  const [reviewTarget, setReviewTarget] = useState<{
    req: InspectionRequest;
    action: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);

  // Pull-to-Plan Modal
  const [pullTarget, setPullTarget] = useState<InspectionRequest | null>(null);
  const [pullDate, setPullDate] = useState('');
  const [pullWeek, setPullWeek] = useState('1');
  const [pullTime, setPullTime] = useState('');
  const [pullGroup, setPullGroup] = useState('');
  const [pullNote, setPullNote] = useState('');
  const [pullSaving, setPullSaving] = useState(false);

  const [localRequests, setLocalRequests] = useState<InspectionRequest[]>(requests);
  React.useEffect(() => {
    setLocalRequests(requests);
  }, [requests]);

  const stats = useMemo(() => {
    const total = localRequests.length;
    const pending = localRequests.filter((r) => r.status === 'PENDING').length;
    const approved = localRequests.filter((r) => r.status === 'APPROVED').length;
    const rejected = localRequests.filter((r) => r.status === 'REJECTED').length;
    const unlinkedApproved = localRequests.filter(
      (r) => r.status === 'APPROVED' && !r.linkedPlanId
    ).length;
    return { total, pending, approved, rejected, unlinkedApproved };
  }, [localRequests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return localRequests.filter((r) => {
      if (statusFilter === 'UNLINKED_APPROVED') {
        if (r.status !== 'APPROVED' || r.linkedPlanId) return false;
      } else if (statusFilter !== 'ALL' && r.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay = [
          r.requesterName,
          r.subject,
          r.gradeClass,
          r.lessonTopic,
          r.inspectType,
          r.reason,
          r.inspectGroup,
          r.reviewNote,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [localRequests, statusFilter, searchQuery]);

  const resetForm = () => {
    setEditId('');
    setRequesterName(user.nameKh || '');
    setInspectType(INSPECT_TYPE_OPTIONS[0]);
    setSubject('');
    setGradeClass('');
    setLessonTopic('');
    setPreferredDate(getTodayYMDLocal());
    setTimeSlot('08:00 - 09:00');
    setInspectGroup('ក្រុមទី ១');
    setReason('');
  };

  const handleEdit = (req: InspectionRequest) => {
    setEditId(req.id);
    setRequesterName(req.requesterName || user.nameKh || '');
    setInspectType(req.inspectType || INSPECT_TYPE_OPTIONS[0]);
    setSubject(req.subject || '');
    setGradeClass(req.gradeClass || '');
    setLessonTopic(req.lessonTopic || '');
    setPreferredDate(req.preferredDate || getTodayYMDLocal());
    setTimeSlot(req.timeSlot || '08:00 - 09:00');
    setInspectGroup(req.inspectGroup || 'ក្រុមទី ១');
    setReason(req.reason || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const todayYmd = getTodayYMDLocal();
  const currentMonthParts = useMemo(
    () => parseYmdYearMonth(todayYmd) || { year: new Date().getFullYear(), month: new Date().getMonth() + 1 },
    [todayYmd]
  );
  const preferredMonthParts = useMemo(
    () => parseYmdYearMonth(preferredDate),
    [preferredDate]
  );
  const effectiveRequesterName = isReviewer ? requesterName || user.nameKh : user.nameKh;
  const matchedSelfEval89 = useMemo(() => {
    const allowed: Array<{ year: number; month: number }> = [currentMonthParts];
    if (
      preferredMonthParts &&
      (preferredMonthParts.year !== currentMonthParts.year ||
        preferredMonthParts.month !== currentMonthParts.month)
    ) {
      allowed.push(preferredMonthParts);
    }
    return findMatching89SelfEvalForMonths(
      staffSelfInspections,
      effectiveRequesterName,
      allowed
    );
  }, [staffSelfInspections, effectiveRequesterName, currentMonthParts, preferredMonthParts]);

  const missingSelfEvalPrereq = !editId && !matchedSelfEval89;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missingSelfEvalPrereq) {
      notify(
        'សូមបំពេញ «ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩» សម្រាប់ខែបច្ចុប្បន្ន ឬខែនៃថ្ងៃស្នើសុំជាមុនសិន!',
        'warning'
      );
      return;
    }
    if (!subject.trim() && !lessonTopic.trim() && !reason.trim()) {
      notify('សូមបំពេញមុខវិជ្ជា ឬប្រធានបទ និងមូលហេតុស្នើសុំអធិការកិច្ច!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        request?: InspectionRequest;
      }>('/api/tech-inspect/requests', {
        id: editId || undefined,
        requesterName: isReviewer ? requesterName : user.nameKh,
        inspectType,
        subject: subject.trim(),
        gradeClass: gradeClass.trim(),
        lessonTopic: lessonTopic.trim(),
        preferredDate,
        timeSlot: timeSlot.trim(),
        inspectGroup: inspectGroup.trim(),
        reason: reason.trim(),
      });
      if (res?.success) {
        if (res.request) {
          setLocalRequests((prev) => {
            const exists = prev.some((x) => x.id === res.request!.id);
            return exists
              ? prev.map((x) => (x.id === res.request!.id ? res.request! : x))
              : [res.request!, ...prev];
          });
        }
        notify(res.message || 'បានបញ្ជូនសំណើសុំអធិការកិច្ចជោគជ័យ!', 'success');
        resetForm();
        void onReload();
      } else {
        notify(res?.message || 'មិនអាចបញ្ជូនសំណើសុំបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការបញ្ជូនសំណើសុំ!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (req: InspectionRequest) => {
    if (!(await confirmAction(`តើអ្នកពិតជាចង់លុបសំណើសុំអធិការកិច្ច (${req.subject || req.inspectType}) នេះមែនទេ?`))) {
      return;
    }
    const prevSnapshot = localRequests;
    setLocalRequests((prev) => prev.filter((x) => x.id !== req.id));
    try {
      const res = await apiDelete<{ success: boolean; message?: string }>(
        `/api/tech-inspect/requests/${req.id}`
      );
      if (res?.success) {
        if (editId === req.id) resetForm();
        notify(res.message || 'បានលុបសំណើជោគជ័យ!', 'info');
        void onReload();
      } else {
        setLocalRequests(prevSnapshot);
        notify(res?.message || 'មិនអាចលុបសំណើបានទេ!', 'error');
      }
    } catch (err) {
      setLocalRequests(prevSnapshot);
      notify(err instanceof Error ? err.message : 'មិនអាចលុបសំណើបានទេ!', 'error');
    }
  };

  const openReviewModal = (req: InspectionRequest, action: 'APPROVED' | 'REJECTED') => {
    setReviewTarget({ req, action });
    setReviewNote(
      action === 'APPROVED'
        ? req.reviewNote || 'យល់ព្រមតាមការស្នើសុំ ត្រៀមបញ្ចូលក្នុងផែនការអធិការកិច្ច។'
        : req.reviewNote || ''
    );
  };

  const handleConfirmReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    if (reviewTarget.action === 'REJECTED' && !reviewNote.trim()) {
      notify('សូមបញ្ជាក់មូលហេតុបដិសេធជាមុនសិន!', 'warning');
      return;
    }
    setReviewSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        request?: InspectionRequest;
      }>(`/api/tech-inspect/requests/${reviewTarget.req.id}/review`, {
        action: reviewTarget.action,
        reviewNote: reviewNote.trim(),
      });
      if (res?.success) {
        if (res.request) {
          setLocalRequests((prev) => prev.map((x) => (x.id === res.request!.id ? res.request! : x)));
        }
        notify(res.message || 'បានធ្វើបច្ចុប្បន្នភាពសំណើជោគជ័យ!', 'success');
        setReviewTarget(null);
        void onReload();
      } else {
        notify(res?.message || 'មិនអាចពិនិត្យសំណើបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការពិនិត្យសំណើ!', 'error');
    } finally {
      setReviewSaving(false);
    }
  };

  const openPullModal = (req: InspectionRequest) => {
    const d = req.preferredDate || getTodayYMDLocal();
    setPullTarget(req);
    setPullDate(d);
    setPullWeek(String(computeWeekFromDate(d)));
    setPullTime(req.timeSlot || '08:00 - 09:00');
    setPullGroup(req.inspectGroup || 'ក្រុមទី ១');
    setPullNote(
      [
        'តាមការស្នើសុំ',
        req.lessonTopic ? `មេរៀន៖ ${req.lessonTopic}` : '',
        req.reason,
      ]
        .filter(Boolean)
        .join(' — ')
    );
  };

  const handleConfirmPullToPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pullTarget) return;
    setPullSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        plan?: InspectionPlan;
        request?: InspectionRequest;
      }>(`/api/tech-inspect/requests/${pullTarget.id}/pull-to-plan`, {
        date: pullDate,
        weekNum: parseInt(pullWeek, 10) || computeWeekFromDate(pullDate),
        timeSlot: pullTime.trim(),
        inspectGroup: pullGroup.trim(),
        note: pullNote.trim(),
      });
      if (res?.success) {
        if (res.request) {
          setLocalRequests((prev) => prev.map((x) => (x.id === res.request!.id ? res.request! : x)));
        }
        notify(res.message || 'បានទាញសំណើដាក់ក្នុងផែនការអធិការកិច្ចជោគជ័យ!', 'success');
        setPullTarget(null);
        void onReload();
        if (res.plan) {
          onPulledToPlan?.(res.plan);
        }
      } else {
        notify(res?.message || 'មិនអាចទាញដាក់ក្នុងផែនការបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មិនអាចទាញដាក់ក្នុងផែនការបានទេ!', 'error');
    } finally {
      setPullSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (!filteredRequests.length) {
      notify('គ្មានទិន្នន័យសំណើសុំអធិការកិច្ចសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    exportObjectsToExcel(
      filteredRequests.map((r, i) => ({
        'ល.រ': i + 1,
        អ្នកស្នើសុំ: r.requesterName,
        តួនាទី: r.requesterRole || '',
        ប្រភេទអធិការកិច្ច: r.inspectType || '',
        មុខវិជ្ជា: r.subject,
        ថ្នាក់ទី: r.gradeClass,
        'មេរៀន/ប្រធានបទ': r.lessonTopic || '',
        ថ្ងៃស្នើសុំ: r.preferredDate,
        ម៉ោង: r.timeSlot,
        ក្រុមស្នើសុំ: r.inspectGroup || '',
        មូលហេតុ: r.reason || '',
        ស្ថានភាព:
          r.status === 'APPROVED'
            ? 'បានយល់ព្រម'
            : r.status === 'REJECTED'
            ? 'បានបដិសេធ'
            : 'រង់ចាំការយល់ព្រម',
        អ្នកពិនិត្យ: r.reviewedBy || '',
        មតិពិនិត្យ: r.reviewNote || '',
        ដាក់ក្នុងផែនការ: r.linkedPlanId ? `បាទ/ចាស (${r.linkedPlanId})` : 'នៅទេ',
      })),
      'InspectionRequests',
      `សំណើសុំអធិការកិច្ច_${getTodayYMDLocal()}.xlsx`
    );
  };

  return (
    <div className="space-y-4">
      {/* Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[11px] font-semibold text-slate-500">សំណើសរុប</div>
          <div className="mt-0.5 text-xl font-extrabold text-slate-900 tabular-nums">
            {toKhmerNum(stats.total)}
          </div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <div className="text-[11px] font-semibold text-amber-700">រង់ចាំការយល់ព្រម</div>
          <div className="mt-0.5 text-xl font-extrabold text-amber-800 tabular-nums">
            {toKhmerNum(stats.pending)}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <div className="text-[11px] font-semibold text-emerald-700">បានយល់ព្រម</div>
          <div className="mt-0.5 text-xl font-extrabold text-emerald-800 tabular-nums">
            {toKhmerNum(stats.approved)}
          </div>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3">
          <div className="text-[11px] font-semibold text-sky-700">ត្រៀមទាញដាក់ផែនការ</div>
          <div className="mt-0.5 text-xl font-extrabold text-sky-800 tabular-nums">
            {toKhmerNum(stats.unlinkedApproved)}
          </div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 col-span-2 md:col-span-1">
          <div className="text-[11px] font-semibold text-rose-700">បានបដិសេធ</div>
          <div className="mt-0.5 text-xl font-extrabold text-rose-800 tabular-nums">
            {toKhmerNum(stats.rejected)}
          </div>
        </div>
      </div>

      {/* Submission Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              {editId ? 'កែប្រែសំណើសុំអធិការកិច្ច' : 'ស្នើសុំចុះអធិការកិច្ច (សម្រាប់បុគ្គលិក)'}
            </h3>
            <p className="text-[11px] text-slate-500">
              បុគ្គលិកអាចស្នើសុំអធិការកិច្ចថ្នាក់រៀន ឬការត្រួតពិនិត្យបច្ចេកទេស ហើយរង់ចាំការយល់ព្រមពីគណៈអធិការកិច្ច មុននឹងទាញបញ្ចូលក្នុងផែនការ។
            </p>
          </div>
          {editId && (
            <button
              type="button"
              onClick={resetForm}
              className="px-3 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold"
            >
              បោះបង់ការកែ
            </button>
          )}
        </div>

        {/* 89-Indicator Self-Evaluation Prerequisite Banner */}
        {!editId && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
              matchedSelfEval89
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {matchedSelfEval89 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              )}
              <div className="text-[11.5px] leading-relaxed">
                {matchedSelfEval89 ? (
                  <span>
                    ✓ <b>{effectiveRequesterName}</b> បានបំពេញ «ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩» សម្រាប់ខែ{' '}
                    <b>
                      {KH_MONTHS[(matchedSelfEval89.month || 1) - 1]}{' '}
                      {toKhmerNum(matchedSelfEval89.year)}
                    </b>{' '}
                    រួចរាល់ ({toKhmerNum(matchedSelfEval89.totalScore)}/{toKhmerNum(matchedSelfEval89.maxScore || 89)} ពិន្ទុ) — អាចបញ្ជូនសំណើសុំអធិការកិច្ចថ្មីបាន។
                  </span>
                ) : (
                  <span>
                    ⚠️ មុននឹងបញ្ជូនសំណើសុំអធិការកិច្ចថ្មី គ្រូបង្រៀន និងបុគ្គលិក (<b>{effectiveRequesterName}</b>) ត្រូវបំពេញ{' '}
                    <b>«ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩»</b> សម្រាប់ខែបច្ចុប្បន្ន (
                    {KH_MONTHS[currentMonthParts.month - 1]} {toKhmerNum(currentMonthParts.year)})
                    {preferredMonthParts &&
                    (preferredMonthParts.year !== currentMonthParts.year ||
                      preferredMonthParts.month !== currentMonthParts.month)
                      ? ` ឬខែនៃថ្ងៃស្នើសុំ (${KH_MONTHS[preferredMonthParts.month - 1]} ${toKhmerNum(preferredMonthParts.year)})`
                      : ''}{' '}
                    ជាមុនសិន។
                  </span>
                )}
              </div>
            </div>
            {!matchedSelfEval89 && onOpenSelfEval && (
              <button
                type="button"
                onClick={onOpenSelfEval}
                className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
              >
                បំពេញស្វ័យវាយតម្លៃ ៨៩ សូចនាករ →
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">អ្នកស្នើសុំ</label>
            {isReviewer && staffList.length > 0 && !editId ? (
              <select
                value={requesterName}
                onChange={(e) => setRequesterName(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
              >
                {!staffList.some((s) => s.nameKh === user.nameKh) && (
                  <option value={user.nameKh}>{user.nameKh}</option>
                )}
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
                value={requesterName}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-100 font-semibold text-slate-700"
              />
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">ប្រភេទអធិការកិច្ច</label>
            <select
              value={inspectType}
              onChange={(e) => setInspectType(e.target.value)}
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
            >
              {INSPECT_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">មុខវិជ្ជា / ផ្នែកការងារ *</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="ឧ. គណិតវិទ្យា ឬ រដ្ឋបាល..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">ថ្នាក់ទី / ផ្នែក</label>
            <input
              type="text"
              value={gradeClass}
              onChange={(e) => setGradeClass(e.target.value)}
              placeholder="ឧ. 8A ឬ ការិយាល័យ..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>

          <div>
            <KhmerDateInput
              dateValue={preferredDate}
              dateLabel="ថ្ងៃខែឆ្នាំស្នើសុំ *"
              showLunarAndSolarInputs={false}
              compact
              onChange={(next) => setPreferredDate(next.date)}
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">ម៉ោងសិក្សា / ការងារ</label>
            <input
              type="text"
              value={timeSlot}
              onChange={(e) => setTimeSlot(e.target.value)}
              placeholder="08:00 - 09:00"
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">ក្រុមអធិការកិច្ចស្នើសុំ</label>
            <input
              type="text"
              value={inspectGroup}
              onChange={(e) => setInspectGroup(e.target.value)}
              placeholder="ក្រុមទី ១"
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">មេរៀន / ខ្លឹមសារត្រៀម</label>
            <input
              type="text"
              value={lessonTopic}
              onChange={(e) => setLessonTopic(e.target.value)}
              placeholder="ជំពូក ឬចំណងជើងមេរៀន..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>

          <div className="sm:col-span-2 md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">
              មូលហេតុ / គោលបំណងនៃការស្នើសុំ *
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="បញ្ជាក់គោលបំណង ឬចំណុចដែលចង់ឱ្យក្រុមអធិការកិច្ចជួយពិនិត្យ/វាយតម្លៃ..."
              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={saving || missingSelfEvalPrereq}
              className="w-full inline-flex items-center justify-center gap-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed text-white py-2 px-4 rounded-xl font-bold"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? 'កំពុងបញ្ជូន...'
                  : editId
                  ? 'រក្សាទុកការកែប្រែ'
                  : 'បញ្ជូនសំណើសុំអធិការកិច្ច'}
              </span>
            </button>
          </div>
        </div>
      </form>

      {/* Filter & Export Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
          >
            <option value="ALL">គ្រប់ស្ថានភាពទាំងអស់ ({toKhmerNum(stats.total)})</option>
            <option value="PENDING">⏳ រង់ចាំការយល់ព្រម ({toKhmerNum(stats.pending)})</option>
            <option value="APPROVED">✅ បានយល់ព្រម ({toKhmerNum(stats.approved)})</option>
            <option value="UNLINKED_APPROVED">
              📅 យល់ព្រមរួច (មិនទាន់ដាក់ផែនការ {toKhmerNum(stats.unlinkedApproved)})
            </option>
            <option value="REJECTED">❌ បានបដិសេធ ({toKhmerNum(stats.rejected)})</option>
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ស្វែងរកឈ្មោះគ្រូ មុខវិជ្ជា ថ្នាក់..."
              className="pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl bg-white w-52 sm:w-64"
            />
          </div>
        </div>

        <ExportActionBar
          compact
          onExportExcel={handleExportExcel}
          fileName={`សំណើសុំអធិការកិច្ច_${getTodayYMDLocal()}`}
          clearModuleKey="tech_inspect_requests"
          clearModuleLabel="សំណើសុំអធិការកិច្ច"
          userForClear={user}
          clearAuth={{
            isAdmin: user.isAdmin,
            canTechInspect: user.canTechInspect,
            canInspect: user.canInspect,
            canManage: isReviewer,
          }}
          canClearOnExport={isReviewer}
          onAfterClear={onReload}
        />
      </div>

      {/* Requests List */}
      <div className="space-y-2.5">
        {filteredRequests.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-400">
            មិនមានសំណើសុំអធិការកិច្ចនៅក្នុងតារាងនេះទេ
          </div>
        ) : (
          filteredRequests.map((req) => {
            const isOwner =
              req.requesterName.trim().toLowerCase() === (user.nameKh || '').trim().toLowerCase();
            const canEditOrDelete = isReviewer || (isOwner && req.status === 'PENDING');
            const mParts = String(req.preferredDate || '').split('-');
            const khMonthLabel =
              mParts.length === 3
                ? `${toKhmerNum(parseInt(mParts[2], 10) || 1)} ${
                    KH_MONTHS[(parseInt(mParts[1], 10) || 1) - 1] || ''
                  } ${toKhmerNum(mParts[0])}`
                : req.preferredDate;

            return (
              <div
                key={req.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5 text-xs hover:border-slate-300 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900">
                        {req.requesterName}
                      </span>
                      {req.requesterRole && (
                        <span className="text-[11px] font-semibold text-slate-500">
                          ({req.requesterRole})
                        </span>
                      )}
                      {getStatusBadge(req.status)}
                      {req.linkedPlanId && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-bold">
                          <CalendarPlus className="w-3 h-3" />
                          បានបញ្ចូលក្នុងផែនការហើយ
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700">
                      <span className="font-bold text-teal-800">{req.inspectType}</span>
                      <span>·</span>
                      <span>
                        មុខវិជ្ជា៖ <b>{req.subject || '—'}</b>
                      </span>
                      <span>·</span>
                      <span>
                        ថ្នាក់/ផ្នែក៖ <b>{req.gradeClass || '—'}</b>
                      </span>
                      {req.lessonTopic && (
                        <>
                          <span>·</span>
                          <span>មេរៀន៖ {req.lessonTopic}</span>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                      <span>ថ្ងៃស្នើសុំ៖ {khMonthLabel}</span>
                      <span>·</span>
                      <span>ម៉ោង៖ {req.timeSlot || '—'}</span>
                      {req.inspectGroup && (
                        <>
                          <span>·</span>
                          <span>ក្រុមស្នើ៖ {req.inspectGroup}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>បញ្ជូននៅ៖ {req.createdAt}</span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {isReviewer && req.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          onClick={() => openReviewModal(req, 'APPROVED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>យល់ព្រម</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openReviewModal(req, 'REJECTED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>បដិសេធ</span>
                        </button>
                      </>
                    )}

                    {isReviewer && req.status === 'APPROVED' && !req.linkedPlanId && (
                      <button
                        type="button"
                        onClick={() => openPullModal(req)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-xs"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>ទាញដាក់ក្នុងផែនការអធិការកិច្ច</span>
                      </button>
                    )}

                    {canEditOrDelete && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleEdit(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>កែ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(req)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>លុប</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {req.reason && (
                  <div className="bg-slate-50 border border-slate-100 rounded-xl px-3 py-2 text-slate-700">
                    <span className="font-bold text-slate-900">មូលហេតុ/សំណូមពរ៖ </span>
                    {req.reason}
                  </div>
                )}

                {(req.reviewedBy || req.reviewNote || req.pulledIntoPlanAt) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                    <div>
                      {req.reviewedBy && (
                        <span>
                          អ្នកពិនិត្យ៖ <b>{req.reviewedBy}</b> ({req.reviewedAt || ''})
                        </span>
                      )}
                      {req.reviewNote && (
                        <span className="ml-2 text-slate-700">
                          — មតិពិនិត្យ៖ <i>{req.reviewNote}</i>
                        </span>
                      )}
                    </div>
                    {req.pulledIntoPlanAt && (
                      <div className="inline-flex items-center gap-1 text-sky-700 font-semibold">
                        <ArrowRightCircle className="w-3.5 h-3.5" />
                        <span>
                          បានទាញដាក់ផែនការដោយ {req.pulledIntoPlanBy || 'គណៈអធិការកិច្ច'} ({req.pulledIntoPlanAt})
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Review Approve/Reject Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReview}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-sm font-extrabold text-slate-900">
                {reviewTarget.action === 'APPROVED'
                  ? '✅ បញ្ជាក់ការយល់ព្រមសំណើសុំអធិការកិច្ច'
                  : '❌ បដិសេធសំណើសុំអធិការកិច្ច'}
              </h4>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 space-y-1 text-slate-700">
              <div>
                អ្នកស្នើសុំ៖ <b>{reviewTarget.req.requesterName}</b>
              </div>
              <div>
                មុខវិជ្ជា / ថ្នាក់៖ <b>{reviewTarget.req.subject}</b> ({reviewTarget.req.gradeClass})
              </div>
              <div>
                កាលបរិច្ឆេទស្នើ៖ {reviewTarget.req.preferredDate} · {reviewTarget.req.timeSlot}
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {reviewTarget.action === 'REJECTED'
                  ? 'មូលហេតុបដិសេធ *'
                  : 'កំណត់សម្គាល់ការយល់ព្រម (បើមាន)'}
              </label>
              <textarea
                rows={3}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder={
                  reviewTarget.action === 'REJECTED'
                    ? 'សូមបញ្ជាក់មូលហេតុបដិសេធ ឬសំណើកែសម្រួលពេលវេលា...'
                    : 'មតិណែនាំបន្ថែម...'
                }
                className="w-full px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                disabled={reviewSaving}
                className={`px-4 py-2 rounded-xl text-white font-bold disabled:opacity-60 ${
                  reviewTarget.action === 'APPROVED'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {reviewSaving
                  ? 'កំពុងរក្សាទុក...'
                  : reviewTarget.action === 'APPROVED'
                  ? 'បញ្ជាក់យល់ព្រម'
                  : 'បញ្ជាក់បដិសេធ'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pull Approved Request into Inspection Plan Modal */}
      {pullTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmPullToPlan}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-sm font-extrabold text-amber-950">
                📅 ទាញដាក់ក្នុងផែនការអធិការកិច្ច
              </h4>
              <button
                type="button"
                onClick={() => setPullTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-1 text-slate-800">
              <div>
                គ្រូបង្រៀន/បុគ្គលិក៖ <b>{pullTarget.requesterName}</b>
              </div>
              <div>
                មុខវិជ្ជា៖ <b>{pullTarget.subject}</b> · ថ្នាក់ទី៖ <b>{pullTarget.gradeClass}</b>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <KhmerDateInput
                  dateValue={pullDate}
                  dateLabel="កាលបរិច្ឆេទកំណត់"
                  showLunarAndSolarInputs={false}
                  compact
                  onChange={(next) => {
                    const nextD = next.date;
                    setPullDate(nextD);
                    if (nextD) setPullWeek(String(computeWeekFromDate(nextD)));
                  }}
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">សប្តាហ៍ទី</label>
                <select
                  value={pullWeek}
                  onChange={(e) => setPullWeek(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="1">សប្តាហ៍ទី ១</option>
                  <option value="2">សប្តាហ៍ទី ២</option>
                  <option value="3">សប្តាហ៍ទី ៣</option>
                  <option value="4">សប្តាហ៍ទី ៤</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ម៉ោងអធិការកិច្ច</label>
                <input
                  type="text"
                  value={pullTime}
                  onChange={(e) => setPullTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ក្រុមអធិការកិច្ច</label>
                <input
                  type="text"
                  value={pullGroup}
                  onChange={(e) => setPullGroup(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-700 mb-1">ផ្សេងៗ / កំណត់សម្គាល់</label>
                <input
                  type="text"
                  value={pullNote}
                  onChange={(e) => setPullNote(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPullTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                disabled={pullSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold"
              >
                <CalendarPlus className="w-4 h-4" />
                <span>{pullSaving ? 'កំពុងទាញដាក់...' : 'បញ្ចូលក្នុងផែនការអធិការកិច្ច'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
