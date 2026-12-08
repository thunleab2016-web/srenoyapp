import React, { useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  CalendarRange,
  CheckCircle2,
  Loader2,
  Users,
  X,
} from 'lucide-react';
import {
  ACADEMIC_YEARS,
  toKhmerAcademicYear,
  type AcademicYear,
} from '../utils/academicYear';
import { apiGet, apiPost } from '../utils/api';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';

interface AcademicYearSummary {
  year: AcademicYear;
  initialized: boolean;
  isDefault: boolean;
  employeesCount: number;
  studentsCount: number;
  scholarshipCount: number;
  attendanceCount: number;
  timetableCount: number;
}

interface AcademicYearSettingsPanelProps {
  activeYear: AcademicYear;
  isAdmin: boolean;
  onSelectYear: (year: AcademicYear) => void;
  onDataCopied?: () => void;
  active?: boolean;
  onAfterSelect?: () => void;
}

export function AcademicYearSettingsPanel({
  activeYear,
  isAdmin,
  onSelectYear,
  onDataCopied,
  active = true,
  onAfterSelect,
}: AcademicYearSettingsPanelProps) {
  const { notify, confirmAction } = useUi();
  const [summaries, setSummaries] = useState<AcademicYearSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const [sourceYear, setSourceYear] = useState<AcademicYear>('2026-2027');
  const [targetYear, setTargetYear] = useState<AcademicYear>('2027-2028');
  const [includeStaff, setIncludeStaff] = useState(true);
  const [includeStudents, setIncludeStudents] = useState(true);
  const [promoteGrades, setPromoteGrades] = useState(true);
  const [includeTimetable, setIncludeTimetable] = useState(false);
  const [includeScholarship, setIncludeScholarship] = useState(true);
  const [copying, setCopying] = useState(false);

  const loadSummaries = async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ success: boolean; years?: AcademicYearSummary[] }>(
        '/api/academic-years'
      );
      if (res.success && Array.isArray(res.years)) {
        setSummaries(res.years);
      }
    } catch {
      notify('មិនអាចទាញព័ត៌មានឆ្នាំសិក្សាបានទេ!', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!active) return;
    loadSummaries();
    setSourceYear(activeYear);
    const idx = ACADEMIC_YEARS.indexOf(activeYear);
    if (idx >= 0 && idx < ACADEMIC_YEARS.length - 1) {
      setTargetYear(ACADEMIC_YEARS[idx + 1]);
    } else if (idx > 0) {
      setTargetYear(ACADEMIC_YEARS[idx - 1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, activeYear]);

  const handleCopy = async () => {
    if (!isAdmin) return;
    if (sourceYear === targetYear) {
      notify('សូមជ្រើសឆ្នាំសិក្សាប្រភព និងឆ្នាំសិក្សាគោលដៅផ្សេងគ្នា!', 'warning');
      return;
    }
    if (!includeStaff && !includeStudents && !includeTimetable && !includeScholarship) {
      notify('សូមជ្រើសរើសយ៉ាងហោចណាស់ទិន្នន័យ ១ មុខសម្រាប់ចម្លង!', 'warning');
      return;
    }

    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់ចម្លងទិន្នន័យពីឆ្នាំសិក្សា ${toKhmerAcademicYear(sourceYear)} ទៅឆ្នាំសិក្សា ${toKhmerAcademicYear(targetYear)} មែនទេ?${
        includeStudents && promoteGrades
          ? ' (សិស្សថ្នាក់ទី ៧ ដល់ ១១ នឹងឡើងថ្នាក់ដោយស្វ័យប្រវត្តិ និងសិស្សថ្នាក់ទី ១២ ត្រូវចាត់ទុកថាបញ្ចប់ការសិក្សា)'
          : ''
      }`,
      'បញ្ជាក់ការផ្ទេរទិន្នន័យទៅឆ្នាំសិក្សាថ្មី',
      false
    );
    if (!ok) return;

    setCopying(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        years?: AcademicYearSummary[];
      }>('/api/academic-year/copy-from', {
        sourceYear,
        targetYear,
        includeStaff,
        includeStudents,
        promoteGrades,
        includeTimetable,
        includeScholarship,
      });
      if (res.success) {
        if (res.years) setSummaries(res.years);
        notify(res.message || 'បានផ្ទេរទិន្នន័យទៅឆ្នាំសិក្សាថ្មីជោគជ័យ!', 'success');
        onSelectYear(targetYear);
        onDataCopied?.();
      } else {
        notify(res.message || 'មិនអាចផ្ទេរទិន្នន័យបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការផ្ទេរទិន្នន័យឆ្លងឆ្នាំសិក្សា!', 'error');
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 flex items-start gap-2.5">
        <CalendarRange className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <div className="text-xs text-blue-950">
          <div className="font-bold">
            កំណត់ឆ្នាំសិក្សាប្រតិបត្តិការ (២០២៥-២០២៦ ដល់ ២០២៩-២០៣០)
          </div>
          <p className="text-[11px] text-blue-800/90 mt-0.5">
            ទិន្នន័យសិស្ស អាហារូបករណ៍ វត្តមាន កាលវិភាគ របាយការណ៍ ត្រូវបានបំបែកដោយឡែកតាមឆ្នាំសិក្សានីមួយៗ។
          </p>
        </div>
      </div>

      {/* Year cards */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-700">
            ជ្រើសរើសឆ្នាំសិក្សាសម្រាប់អនុវត្តការងារ៖
          </span>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-blue-600" />}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ACADEMIC_YEARS.map((yr) => {
            const info = summaries.find((s) => s.year === yr);
            const isActive = yr === activeYear;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  if (yr !== activeYear) {
                    onSelectYear(yr);
                  }
                  onAfterSelect?.();
                }}
                className={`text-left p-3 rounded-xl border transition ${
                  isActive
                    ? 'bg-blue-50 border-blue-600 ring-2 ring-blue-200'
                    : 'bg-slate-50/70 border-slate-200 hover:border-blue-400 hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 tabular-nums">
                    ឆ្នាំសិក្សា {toKhmerAcademicYear(yr)}
                  </span>
                  {isActive ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-700 text-white text-[10px] font-bold">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>កំពុងប្រើ</span>
                    </span>
                  ) : info?.initialized ? (
                    <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                      មានទិន្នន័យ
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                      ឆ្នាំថ្មី
                    </span>
                  )}
                </div>
                <div className="mt-1.5 text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3 h-3 text-slate-400" />
                    សិស្ស៖ <strong>{toKhmerNum(info?.studentsCount ?? 0)}</strong>
                  </span>
                  <span>
                    អាហារូបករណ៍៖ <strong>{toKhmerNum(info?.scholarshipCount ?? 0)}</strong>
                  </span>
                  <span>
                    បុគ្គលិក៖ <strong>{toKhmerNum(info?.employeesCount ?? 0)}</strong>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Admin rollover/copy tool */}
      {isAdmin && (
        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
            <ArrowRightLeft className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>ផ្ទេរ / ចម្លងទិន្នន័យទៅឆ្នាំសិក្សាបន្ទាប់ (សម្រាប់ Admin)</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                ពីឆ្នាំសិក្សាប្រភព
              </label>
              <select
                value={sourceYear}
                onChange={(e) => setSourceYear(e.target.value as AcademicYear)}
                className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-semibold"
              >
                {ACADEMIC_YEARS.map((y) => (
                  <option key={y} value={y}>
                    {toKhmerAcademicYear(y)} ({y})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                ទៅឆ្នាំសិក្សាគោលដៅ
              </label>
              <select
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value as AcademicYear)}
                className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-semibold"
              >
                {ACADEMIC_YEARS.map((y) => (
                  <option key={y} value={y}>
                    {toKhmerAcademicYear(y)} ({y})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-800">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStaff}
                onChange={(e) => setIncludeStaff(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              <span>ចម្លងបញ្ជីបុគ្គលិក និងការកំណត់សាលា</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeStudents}
                onChange={(e) => setIncludeStudents(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              <span>ចម្លងបញ្ជីព័ត៌មានសិស្ស</span>
            </label>
            {includeStudents && (
              <label className="inline-flex items-center gap-2 cursor-pointer sm:col-span-2 pl-5 text-emerald-900 font-semibold">
                <input
                  type="checkbox"
                  checked={promoteGrades}
                  onChange={(e) => setPromoteGrades(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>ឡើងថ្នាក់សិស្សដោយស្វ័យប្រវត្តិ (ថ្នាក់ទី ៧→៨ ... ១១→១២, បញ្ចប់ថ្នាក់ទី ១២)</span>
              </label>
            )}
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeScholarship}
                onChange={(e) => setIncludeScholarship(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              <span>ចម្លងបញ្ជីសិស្សអាហារូបករណ៍ (សម្អាតស្ថានភាពថវិកា)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTimetable}
                onChange={(e) => setIncludeTimetable(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              <span>ចម្លងកាលវិភាគបង្រៀន</span>
            </label>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={handleCopy}
              disabled={copying || sourceYear === targetYear}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
            >
              {copying ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowRightLeft className="w-4 h-4" />
              )}
              <span>ផ្ទេរទិន្នន័យទៅឆ្នាំ {toKhmerAcademicYear(targetYear)}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface AcademicYearModalProps {
  open: boolean;
  onClose: () => void;
  activeYear: AcademicYear;
  isAdmin: boolean;
  onSelectYear: (year: AcademicYear) => void;
  onDataCopied: () => void;
}

export function AcademicYearModal({
  open,
  onClose,
  activeYear,
  isAdmin,
  onSelectYear,
  onDataCopied,
}: AcademicYearModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
              <CalendarRange className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm md:text-base">
                គ្រប់គ្រងឆ្នាំសិក្សា (២០២៥-២០២៦ ដល់ ២០២៩-២០៣០)
              </h3>
              <p className="text-[11px] text-slate-500">
                ទិន្នន័យសិស្ស អាហារូបករណ៍ វត្តមាន កាលវិភាគ របាយការណ៍ ត្រូវបានបំបែកដោយឡែកតាមឆ្នាំសិក្សានីមួយៗ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <AcademicYearSettingsPanel
            activeYear={activeYear}
            isAdmin={isAdmin}
            onSelectYear={onSelectYear}
            onDataCopied={onDataCopied}
            active={open}
            onAfterSelect={onClose}
          />
        </div>
      </div>
    </div>
  );
}
