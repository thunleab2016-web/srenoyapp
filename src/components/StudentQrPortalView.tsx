import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  GraduationCap,
  KeyRound,
  MapPin,
  Phone,
  Printer,
  QrCode,
  RefreshCw,
  User,
  Users,
} from 'lucide-react';
import type {
  OrgInfo,
  SchoolCalendarEvent,
  StudentDailyAttendanceRecord,
  StudentDisciplineRecord,
  StudentMonthlyEntry,
  StudentRecord,
  StructuredAddress,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { formatCambodiaAddress, hasAnyAddressPart } from '../utils/cambodiaAddress';
import { KH_MONTHS, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { CameraProfileModal } from './CameraProfileModal';
import { printStudentReportCardPdf } from './StudentDisciplineCertModal';

interface StudentQrPortalViewProps {
  studentCode: string;
  defaultOrgInfo: OrgInfo;
  canReturnToApp?: boolean;
  onExit: () => void;
}

interface PublicStudentResponse {
  success: boolean;
  message?: string;
  orgInfo?: OrgInfo;
  student?: StudentRecord;
  homeroomTeacher?: {
    nameKh: string;
    phone: string;
    duty: string;
    subject: string;
  } | null;
  academicYears?: string[];
  resultsByYear?: Record<string, StudentMonthlyEntry[]>;
  disciplineRecords?: StudentDisciplineRecord[];
  schoolEvents?: SchoolCalendarEvent[];
  qrAttendance?: {
    enabled: boolean;
    allowSelfCheckin: boolean;
    requireClassPin: boolean;
    morningStart: string;
    morningLateAfter: string;
    morningEnd: string;
    afternoonStart: string;
    afternoonLateAfter: string;
    afternoonEnd: string;
    defaultSession: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល';
  };
  todayAttendance?: StudentDailyAttendanceRecord | null;
  todayDate?: string;
  serverTime?: string;
}

const ACADEMIC_MONTH_ORDER = ['11', '12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

const GRADE_RANK: Record<string, number> = {
  A: 6,
  B: 5,
  C: 4,
  D: 3,
  E: 2,
  F: 1,
  X: 0,
};

const GRADE_MEANING: Record<string, { label: string; textClass: string }> = {
  A: { label: 'ល្អប្រសើរ', textClass: 'text-emerald-700 dark:text-emerald-400' },
  B: { label: 'ល្អណាស់', textClass: 'text-blue-700 dark:text-blue-400' },
  C: { label: 'ល្អ', textClass: 'text-sky-700 dark:text-sky-400' },
  D: { label: 'ល្អបង្គួរ', textClass: 'text-amber-700 dark:text-amber-400' },
  E: { label: 'មធ្យម', textClass: 'text-orange-700 dark:text-orange-400' },
  F: { label: 'ខ្សោយ', textClass: 'text-rose-700 dark:text-rose-400' },
  X: { label: 'បោះបង់ការសិក្សា', textClass: 'text-slate-500 dark:text-slate-400' },
};

function computeAge(dob: string): number | null {
  if (!dob) return null;
  const match = String(dob).match(/(19|20)\d{2}/);
  if (!match) return null;
  const yr = parseInt(match[0], 10);
  if (Number.isNaN(yr)) return null;
  return new Date().getFullYear() - yr;
}

function AddressDetailBlock({
  title,
  addr,
  fallbackRaw,
}: {
  title: string;
  addr?: StructuredAddress;
  fallbackRaw?: string;
}) {
  const hasParts = hasAnyAddressPart(addr);
  const fullFormatted = hasParts ? formatCambodiaAddress(addr) : fallbackRaw || '';

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</div>
      {fullFormatted ? (
        <>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
            {fullFormatted}
          </div>
          {hasParts && addr && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 pt-1 text-xs text-slate-600 dark:text-slate-300">
              <div>
                <span className="text-slate-400 dark:text-slate-500">ភូមិ៖ </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{addr.village || '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-500">ឃុំ/សង្កាត់៖ </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{addr.commune || '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-500">ស្រុក/ក្រុង៖ </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{addr.district || '—'}</span>
              </div>
              <div>
                <span className="text-slate-400 dark:text-slate-500">ខេត្ត/រាជធានី៖ </span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{addr.province || '—'}</span>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="text-sm text-slate-400 dark:text-slate-500">មិនទាន់បានបញ្ចូល</div>
      )}
    </div>
  );
}

export function StudentQrPortalView({
  studentCode,
  defaultOrgInfo,
  canReturnToApp = false,
  onExit,
}: StudentQrPortalViewProps) {
  const { notify } = useUi();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState<PublicStudentResponse | null>(null);
  const [selectedYear, setSelectedYear] = useState<string>('');
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [checkinPin, setCheckinPin] = useState('');
  const [checkinSession, setCheckinSession] = useState<'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល'>('ពេញមួយថ្ងៃ');
  const [checkingIn, setCheckingIn] = useState(false);

  const handleSelfCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckingIn(true);
    try {
      const res = await apiPost<{
        success: boolean;
        alreadyCheckedIn?: boolean;
        record?: StudentDailyAttendanceRecord;
        message?: string;
      }>(`/api/public/student/${encodeURIComponent(studentCode)}/checkin`, {
        pin: checkinPin.trim(),
        session: checkinSession,
      });
      if (res.success && res.record) {
        setData((prev) => (prev ? { ...prev, todayAttendance: res.record } : prev));
        setCheckinPin('');
        notify(res.message || 'បានចុះវត្តមានចូលរៀនជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចចុះវត្តមានបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការចុះវត្តមានតាម QR!', 'error');
    } finally {
      setCheckingIn(false);
    }
  };

  const handleSaveStudentPhoto = async (photoDataUrl: string) => {
    setSavingPhoto(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string; photo?: string }>(
        `/api/public/student/${encodeURIComponent(studentCode)}/photo`,
        { photoUrl: photoDataUrl }
      );
      if (res.success) {
        const savedUrl = res.photo || photoDataUrl;
        setData((prev) =>
          prev?.student
            ? {
                ...prev,
                student: {
                  ...prev.student,
                  profile: {
                    ...(prev.student.profile || {}),
                    photo: savedUrl,
                  },
                },
              }
            : prev
        );
        setPhotoModalOpen(false);
        notify(res.message || 'បានរក្សាទុករូបថតកាតសិស្សជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុករូបថតបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុករូបថតកាតសិស្ស!', 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const loadStudent = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiGet<PublicStudentResponse>(
        `/api/public/student/${encodeURIComponent(studentCode)}`
      );
      if (!res.success || !res.student) {
        setError(res.message || 'រកមិនឃើញព័ត៌មានសិស្សសម្រាប់ QR Code នេះទេ!');
        setData(null);
      } else {
        setData(res);
        if (res.qrAttendance?.defaultSession) {
          setCheckinSession(res.qrAttendance.defaultSession);
        }
        const yrs = res.academicYears || [];
        const nowYear = new Date().getFullYear();
        setSelectedYear(yrs[0] || `${nowYear - 1}-${nowYear}`);
      }
    } catch (err: any) {
      setError(err?.message || 'មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេដើម្បីទាញព័ត៌មានសិស្សបានទេ!');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentCode]);

  const orgInfo = data?.orgInfo || defaultOrgInfo;
  const student = data?.student;
  const teacher = data?.homeroomTeacher;
  const academicYears = data?.academicYears || [];

  const activeEntries = useMemo(() => {
    if (!data?.resultsByYear || !selectedYear) return [];
    return data.resultsByYear[selectedYear] || [];
  }, [data, selectedYear]);

  const entryByMonth = useMemo(() => {
    const map = new Map<string, StudentMonthlyEntry>();
    activeEntries.forEach((e) => {
      map.set(String(e.month || '').trim(), e);
    });
    return map;
  }, [activeEntries]);

  const academicStats = useMemo(() => {
    let gradedMonths = 0;
    let totalAbsents = 0;
    let latestGrade = '';
    let latestMonthLabel = '';
    let bestGrade = '';
    let bestRank = -1;

    ACADEMIC_MONTH_ORDER.forEach((mCode) => {
      const entry = entryByMonth.get(mCode);
      if (!entry) return;
      totalAbsents += Number(entry.absent) || 0;
      const g = String(entry.grade || '').trim().toUpperCase();
      if (g) {
        gradedMonths++;
        latestGrade = g;
        latestMonthLabel = KH_MONTHS[Number(mCode) - 1] || mCode;
        const r = GRADE_RANK[g] ?? -1;
        if (r > bestRank) {
          bestRank = r;
          bestGrade = g;
        }
      }
    });

    return { gradedMonths, totalAbsents, latestGrade, latestMonthLabel, bestGrade };
  }, [entryByMonth]);

  const age = student ? computeAge(student.dob) : null;
  const fatherName = student?.values?.[7] || '';
  const fatherJob = student?.values?.[8] || '';
  const motherName = student?.values?.[9] || '';
  const motherJob = student?.values?.[10] || '';
  const orphanVal = student?.values?.[11] || student?.profile?.orphan || '';
  const povertyVal = student?.values?.[12] || student?.profile?.poverty || '';
  const disabilityVal = student?.values?.[13] || student?.profile?.disability || '';
  const healthVal = student?.values?.[14] || student?.profile?.health || '';
  const familyDiffVal = student?.values?.[15] || student?.profile?.familyDiff || '';
  const noteVal = student?.profile?.note || '';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean Institutional Top Bar */}
      <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 print:hidden sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-900 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                {orgInfo.orgName}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {orgInfo.district} · {orgInfo.province}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {student && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    printStudentReportCardPdf({
                      student,
                      orgInfo,
                      academicYear: selectedYear || 'បច្ចុប្បន្ន',
                      monthlyEntries: activeEntries,
                      disciplineRecords: data?.disciplineRecords || [],
                      homeroomTeacherName: teacher?.nameKh,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">សៀវភៅតាមដាន PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">បោះពុម្ព</span>
                </button>
              </>
            )}
            {canReturnToApp && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>ត្រឡប់ក្រោយ</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-6 space-y-6">
        {loading && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 animate-pulse">
            <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/3" />
            <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4">
              <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-xl" />
              <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-xl" />
              <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-xl" />
              <div className="h-16 bg-slate-100 dark:bg-slate-800 rounded-xl" />
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
            <div className="text-base font-bold text-slate-900 dark:text-slate-100">
              មិនអាចបង្ហាញព័ត៌មានសិស្សបានទេ
            </div>
            <p className="text-sm text-slate-500 dark:text-slate-400">{error}</p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={loadStudent}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>ព្យាយាមម្ដងទៀត</span>
              </button>
              {canReturnToApp && (
                <button
                  type="button"
                  onClick={onExit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold"
                >
                  <span>ត្រឡប់ក្រោយ</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!loading && student && (
          <>
            {/* Print-only Official School Header */}
            <div className="hidden print:block text-center pb-3 border-b border-slate-300 space-y-0.5">
              <div className="font-muol text-xs text-slate-900">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="text-xs font-semibold text-slate-800">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              <div className="font-bold text-sm text-slate-900 pt-1">
                {orgInfo.orgName} — ប្រវត្តិរូប និងលទ្ធផលសិក្សាសិស្ស
              </div>
            </div>

            {/* Primary Student Identity Panel */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="bg-blue-950 text-white px-5 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  {student.profile?.photo ? (
                    <img
                      src={student.profile.photo}
                      alt={student.studentName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-[84px] rounded-xl object-cover border-2 border-white/30 bg-[#1b69c9] shrink-0 shadow-sm"
                    />
                  ) : (
                    <div className="w-16 h-[84px] rounded-xl bg-white/15 border border-white/25 flex items-center justify-center text-xl font-bold shrink-0">
                      {student.studentName.trim().slice(0, 1) || 'ស'}
                    </div>
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <h1 className="font-muol text-lg sm:text-xl leading-snug text-white">
                      {student.studentName}
                    </h1>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-blue-100 tabular-nums">
                      <span>ថ្នាក់ទី {student.className}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">អត្តលេខ៖ {student.studentId || student.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>ភេទ៖ {student.gender}</span>
                      {student.profile?.studentStatus && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{student.profile.studentStatus}</span>
                        </>
                      )}
                    </div>
                    <div className="pt-0.5 print:hidden">
                      <button
                        type="button"
                        onClick={() => setPhotoModalOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold whitespace-nowrap transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                        <span>{student.profile?.photo ? 'ប្ដូររូបថតកាតសិស្ស' : 'បន្ថែមរូបថតកាតសិស្ស'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {teacher && (
                  <div className="text-xs text-blue-100 sm:text-right shrink-0 border-t sm:border-t-0 border-white/15 pt-3 sm:pt-0">
                    <div className="text-blue-200">គ្រូបន្ទុកថ្នាក់</div>
                    <div className="font-bold text-white text-sm">{teacher.nameKh}</div>
                    {teacher.phone && (
                      <a
                        href={`tel:${teacher.phone.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1 text-blue-200 hover:text-white font-mono-num mt-0.5"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{teacher.phone}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Quick Key Info Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 text-xs">
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">ថ្ងៃខែឆ្នាំកំណើត</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 font-mono-num">
                    {student.dob || '—'}
                    {age !== null ? ` (${toKhmerNum(age)} ឆ្នាំ)` : ''}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">ថ្នាក់រៀនបច្ចុប្បន្ន</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    ថ្នាក់ទី {student.className}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">ទូរសព្ទអាណាព្យាបាល</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 font-mono-num">
                    {student.parentPhone ? (
                      <a
                        href={`tel:${student.parentPhone.replace(/\s+/g, '')}`}
                        className="text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {student.parentPhone}
                      </a>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">ស្ថានភាពសិក្សា</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    {student.profile?.studentStatus || 'ឡើងថ្នាក់'}
                  </div>
                </div>
              </div>

              {/* Structured Place of Birth & Current Address */}
              <div className="p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-blue-700 dark:text-blue-400 mt-0.5 shrink-0" />
                    <AddressDetailBlock
                      title="ទីកន្លែងកំណើត"
                      addr={student.profile?.birthPlace}
                    />
                  </div>
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
                    <AddressDetailBlock
                      title="អាសយដ្ឋានបច្ចុប្បន្ន"
                      addr={student.profile?.currentAddress}
                      fallbackRaw={student.address || student.values?.[6]}
                    />
                  </div>
                </div>

                {/* Parent / Guardian Info */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="flex items-start gap-2.5">
                    <User className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">ឈ្មោះឪពុក · មុខរបរ</div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {fatherName || '—'}
                        {fatherJob ? ` · ${fatherJob}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Users className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">ឈ្មោះម្ដាយ · មុខរបរ</div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {motherName || '—'}
                        {motherJob ? ` · ${motherJob}` : ''}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Additional Welfare / Note Information (only rendered when present) */}
                {(orphanVal || povertyVal || disabilityVal || healthVal || familyDiffVal || noteVal) && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    {orphanVal && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">ស្ថានភាពកំព្រា៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{orphanVal}</span>
                      </div>
                    )}
                    {povertyVal && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">បណ្ណក្រីក្រ៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{povertyVal}</span>
                      </div>
                    )}
                    {disabilityVal && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">ពិការភាព៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{disabilityVal}</span>
                      </div>
                    )}
                    {healthVal && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">សុខភាព៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{healthVal}</span>
                      </div>
                    )}
                    {familyDiffVal && (
                      <div className="col-span-2 sm:col-span-3">
                        <span className="text-slate-500 dark:text-slate-400">ស្ថានភាពគ្រួសារ៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{familyDiffVal}</span>
                      </div>
                    )}
                    {noteVal && (
                      <div className="col-span-2 sm:col-span-3">
                        <span className="text-slate-500 dark:text-slate-400">កំណត់សម្គាល់៖ </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{noteVal}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Student QR Self Check-In Attendance Card (Shown when homeroom teacher enables it) */}
            {data?.qrAttendance?.enabled && data?.qrAttendance?.allowSelfCheckin && (
              <section className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900 rounded-2xl overflow-hidden print:hidden">
                <div className="px-5 py-3.5 bg-indigo-50/70 dark:bg-indigo-950/40 border-b border-indigo-200 dark:border-indigo-900 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
                    <h2 className="font-bold text-sm text-indigo-950 dark:text-indigo-100">
                      ចុះវត្តមានចូលរៀនតាម QR Code
                    </h2>
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      ថ្ងៃទី {data.todayDate || 'ថ្ងៃនេះ'} · យឺតក្រោយ {data.qrAttendance.morningLateAfter} /{' '}
                      {data.qrAttendance.afternoonLateAfter}
                    </span>
                  </div>
                </div>

                <div className="p-4 sm:p-5">
                  {data.todayAttendance &&
                  (data.todayAttendance.status === 'PRESENT' ||
                    data.todayAttendance.status === 'LATE') ? (
                    <div
                      className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                        data.todayAttendance.status === 'PRESENT'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-sky-50 border-sky-200 text-sky-900'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 ${
                            data.todayAttendance.status === 'PRESENT'
                              ? 'text-emerald-600'
                              : 'text-sky-600'
                          }`}
                        />
                        <div>
                          <div className="font-extrabold text-sm">
                            {data.todayAttendance.status === 'PRESENT'
                              ? 'បានចុះវត្តមាន «មករៀន» រួចរាល់សម្រាប់ថ្ងៃនេះ!'
                              : 'បានចុះវត្តមាន «មកយឺត» រួចរាល់សម្រាប់ថ្ងៃនេះ!'}
                          </div>
                          <div className="text-[11px] opacity-80 mt-0.5">
                            វេន៖ {data.todayAttendance.session || 'ពេញមួយថ្ងៃ'} ·{' '}
                            {data.todayAttendance.note || data.todayAttendance.updatedAt}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSelfCheckin} className="space-y-3 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                            ជ្រើសរើសវេនសិក្សា
                          </label>
                          <select
                            value={checkinSession}
                            onChange={(e) =>
                              setCheckinSession(
                                e.target.value as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល'
                              )
                            }
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold"
                          >
                            <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                            <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                            <option value="ពេលរសៀល">ពេលរសៀល</option>
                          </select>
                        </div>

                        {data.qrAttendance.requireClassPin && (
                          <div>
                            <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                              លេខកូដ PIN ថ្នាក់រៀន (សួរគ្រូបន្ទុកថ្នាក់) *
                            </label>
                            <div className="relative">
                              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="password"
                                inputMode="numeric"
                                required
                                value={checkinPin}
                                onChange={(e) => setCheckinPin(e.target.value)}
                                placeholder="បញ្ចូលលេខកូដ PIN ថ្នាក់..."
                                className="w-full pl-9 pr-3 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-800 font-mono font-bold tracking-widest"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={checkingIn}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs shadow-xs disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {checkingIn ? 'កំពុងកត់ត្រាវត្តមាន...' : 'ចុះវត្តមានចូលរៀនឥឡូវនេះ'}
                        </span>
                      </button>
                    </form>
                  )}
                </div>
              </section>
            )}

            {/* Academic Results Section */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <h2 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                    លទ្ធផលសិក្សាប្រចាំខែ
                  </h2>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">ឆ្នាំសិក្សា៖</span>
                  {academicYears.length > 1 ? (
                    <select
                      value={selectedYear}
                      onChange={(e) => setSelectedYear(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-num font-bold text-xs"
                    >
                      {academicYears.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                      {selectedYear}
                    </span>
                  )}
                </div>
              </div>

              {/* 4-Column Academic Summary Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs">
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">ខែមានលទ្ធផល</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                    {toKhmerNum(academicStats.gradedMonths)} / ១២ ខែ
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">
                    និទ្ទេសចុងក្រោយ{academicStats.latestMonthLabel ? ` (${academicStats.latestMonthLabel})` : ''}
                  </div>
                  <div
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      academicStats.latestGrade
                        ? GRADE_MEANING[academicStats.latestGrade]?.textClass || 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-400'
                    }`}
                  >
                    {academicStats.latestGrade
                      ? `${academicStats.latestGrade} · ${GRADE_MEANING[academicStats.latestGrade]?.label || ''}`
                      : '—'}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">និទ្ទេសខ្ពស់បំផុត</div>
                  <div
                    className={`text-lg font-bold tabular-nums mt-0.5 ${
                      academicStats.bestGrade
                        ? GRADE_MEANING[academicStats.bestGrade]?.textClass || 'text-slate-900 dark:text-slate-100'
                        : 'text-slate-400'
                    }`}
                  >
                    {academicStats.bestGrade
                      ? `${academicStats.bestGrade} · ${GRADE_MEANING[academicStats.bestGrade]?.label || ''}`
                      : '—'}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-slate-500 dark:text-slate-400">អវត្តមានសរុបប្រចាំឆ្នាំ</div>
                  <div className="text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                    {toKhmerNum(academicStats.totalAbsents)} ដង
                  </div>
                </div>
              </div>

              {/* 12-Month Results Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                      <th className="py-2.5 px-4 text-left font-bold">ល.រ</th>
                      <th className="py-2.5 px-4 text-left font-bold">ខែសិក្សា</th>
                      <th className="py-2.5 px-4 text-center font-bold">និទ្ទេស</th>
                      <th className="py-2.5 px-4 text-left font-bold">កម្រិតលទ្ធផល</th>
                      <th className="py-2.5 px-4 text-right font-bold">ចំនួនអវត្តមាន</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ACADEMIC_MONTH_ORDER.map((mCode, idx) => {
                      const entry = entryByMonth.get(mCode);
                      const grade = String(entry?.grade || '').trim().toUpperCase();
                      const absents = entry ? Number(entry.absent) || 0 : null;
                      const meta = grade ? GRADE_MEANING[grade] : null;
                      return (
                        <tr
                          key={mCode}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-4 tabular-nums text-slate-500 dark:text-slate-400">
                            {toKhmerNum(idx + 1)}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                            ខែ{KH_MONTHS[Number(mCode) - 1] || mCode}
                          </td>
                          <td className="py-2.5 px-4 text-center font-mono-num font-bold">
                            {grade ? (
                              <span className={`text-sm ${meta?.textClass || ''}`}>{grade}</span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            {meta ? (
                              <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">មិនទាន់មានទិន្នន័យ</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-semibold">
                            {absents !== null ? (
                              <span className={absents > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-700 dark:text-slate-300'}>
                                {toKhmerNum(absents)} ដង
                              </span>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {activeEntries.length === 0 && (
                <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  គ្រូបន្ទុកថ្នាក់មិនទាន់បានបញ្ចូលនិទ្ទេសប្រចាំខែសម្រាប់ឆ្នាំសិក្សា {selectedYear} នៅឡើយទេ។ នៅពេលគ្រូបញ្ចូលនិទ្ទេស លទ្ធផលនឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។
                </div>
              )}
            </section>

            {/* Student Conduct, Merit & Discipline Section */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  កំណត់ត្រាសីលធម៌ ការលើកទឹកចិត្ត និងវិន័យសិស្ស
                </h2>
                <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  ពិន្ទុសីលធម៌៖{' '}
                  {toKhmerNum(
                    Math.max(
                      0,
                      Math.min(
                        100,
                        100 +
                          (data?.disciplineRecords || []).reduce(
                            (s, r) => s + (Number(r.points) || 0),
                            0
                          )
                      )
                    )
                  )}{' '}
                  / ១០០
                </span>
              </div>
              {(data?.disciplineRecords || []).length === 0 ? (
                <div className="px-5 py-5 text-xs text-slate-500 dark:text-slate-400">
                  គ្មានកំណត់ត្រាវិន័យអវិជ្ជមានទេ — សិស្សមានសីលធម៌ និងឥរិយាបថល្អ។
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(data?.disciplineRecords || []).map((rec) => (
                    <div key={rec.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                              rec.type === 'MERIT'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {rec.type === 'MERIT' ? 'លើកទឹកចិត្ត' : 'ណែនាំវិន័យ'}
                          </span>
                          <span className="font-bold text-slate-900 dark:text-slate-100">{rec.category}</span>
                          <span className="font-mono text-[11px] text-slate-400">{rec.date}</span>
                        </div>
                        {rec.description && (
                          <p className="text-slate-600 dark:text-slate-300">{rec.description}</p>
                        )}
                      </div>
                      <span
                        className={`font-extrabold shrink-0 ${
                          rec.points >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {rec.points >= 0 ? `+${toKhmerNum(rec.points)}` : toKhmerNum(rec.points)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Public School Announcements for Parents & Students */}
            {(data?.schoolEvents || []).length > 0 && (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    សេចក្ដីប្រកាសព័ត៌មានសាលា & ប្រតិទិនសិក្សា
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(data?.schoolEvents || []).slice(0, 5).map((ev) => (
                    <div key={ev.id} className="px-5 py-3 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{ev.title}</span>
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">{ev.startDate}</span>
                      </div>
                      {ev.description && (
                        <p className="text-slate-600 dark:text-slate-300 line-clamp-2">{ev.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {student && (
        <CameraProfileModal
          open={photoModalOpen}
          staffName={student.studentName}
          currentPhotoUrl={student.profile?.photo}
          subjectType="student"
          subjectGender={student.gender}
          saving={savingPhoto}
          onClose={() => {
            if (!savingPhoto) setPhotoModalOpen(false);
          }}
          onSavePhoto={handleSaveStudentPhoto}
        />
      )}
    </div>
  );
}
