import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  CalendarCheck,
  Camera,
  CheckCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  Phone,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Settings,
  X,
} from 'lucide-react';
import type {
  OrgInfo,
  StudentAttendanceStatus,
  StudentDailyAttendanceRecord,
  StudentQrAttendanceConfig,
  StudentRecord,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import { MONTHLY_EXAM_PERIODS } from '../utils/homeroomGrading';
import { getTodayYMDLocal, normalizeClassCode, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';

function escapeHtmlSafe(str: string): string {
  return String(str ?? '').replace(/[&<>"']/g, (m) => {
    switch (m) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

type AttendanceSubView = 'daily' | 'summary' | 'highAbsence';
type SummaryPeriodMode = 'daily' | 'weekly' | 'monthly' | 'semester' | 'annual';

interface HomeroomAttendanceSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  homeroomClasses?: string[];
  teachingClasses?: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
  records: StudentDailyAttendanceRecord[];
  onSavedRecords: (records: StudentDailyAttendanceRecord[]) => void;
}

function getWeekRange(anchorYmd: string): { from: string; to: string } {
  const parts = anchorYmd.split('-').map(Number);
  const d = new Date(parts[0] || 2025, (parts[1] || 1) - 1, parts[2] || 1);
  const day = d.getDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { from: fmt(mon), to: fmt(sun) };
}

function getAcademicYearStartYear(academicYear: string): number {
  const m = String(academicYear || '').match(/(\d{4})/);
  return m ? parseInt(m[1], 10) : new Date().getFullYear();
}

export const HomeroomAttendanceSection: React.FC<HomeroomAttendanceSectionProps> = ({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  homeroomClasses,
  teachingClasses,
  selectedClass,
  onChangeClass,
  records,
  onSavedRecords,
}) => {
  const { notify } = useUi();

  const [subView, setSubView] = useState<AttendanceSubView>('daily');
  const [rollDate, setRollDate] = useState<string>(() => getTodayYMDLocal());
  const [rollSession, setRollSession] = useState<'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល'>('ពេញមួយថ្ងៃ');
  const [saving, setSaving] = useState(false);
  const [notifyingTg, setNotifyingTg] = useState(false);

  // Summary / High-absence filters
  const [periodMode, setPeriodMode] = useState<SummaryPeriodMode>('monthly');
  const [summaryDate, setSummaryDate] = useState<string>(() => getTodayYMDLocal());
  const [summaryMonthCode, setSummaryMonthCode] = useState<string>(() => {
    const today = getTodayYMDLocal();
    return today.slice(5, 7);
  });
  const [summarySemester, setSummarySemester] = useState<'1' | '2'>('1');
  const [absenceThreshold, setAbsenceThreshold] = useState<number>(3);

  const summaryWrapRef = useRef<HTMLDivElement | null>(null);
  const highAbsenceWrapRef = useRef<HTMLDivElement | null>(null);

  const homeroomClassSet = useMemo(
    () => new Set((homeroomClasses || []).map((c) => normalizeClassCode(c)).filter(Boolean)),
    [homeroomClasses]
  );
  const teachingClassSet = useMemo(
    () => new Set((teachingClasses || []).map((c) => normalizeClassCode(c)).filter(Boolean)),
    [teachingClasses]
  );
  const allowedClassSet = useMemo(
    () => new Set(classes.map((c) => normalizeClassCode(c)).filter(Boolean)),
    [classes]
  );

  const activeRollClass = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL') {
      const matched = classes.find(
        (c) => normalizeClassCode(c) === normalizeClassCode(selectedClass)
      );
      if (matched) return matched;
    }
    return classes[0] || '';
  }, [selectedClass, classes]);

  const isActiveClassHomeroom = useMemo(() => {
    if (user.isAdmin) return true;
    if (!homeroomClasses && !teachingClasses) return true;
    return homeroomClassSet.has(normalizeClassCode(activeRollClass));
  }, [user.isAdmin, homeroomClasses, teachingClasses, homeroomClassSet, activeRollClass]);

  // Student QR Attendance Config & Live Scanner State
  const [qrConfig, setQrConfig] = useState<StudentQrAttendanceConfig | null>(null);
  const [qrConfigOpen, setQrConfigOpen] = useState(false);
  const [savingQrConfig, setSavingQrConfig] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrManualInput, setQrManualInput] = useState('');
  const [qrForceStatus, setQrForceStatus] = useState<'AUTO' | 'PRESENT' | 'LATE'>('AUTO');
  const [qrScanningBusy, setQrScanningBusy] = useState(false);
  const [qrCameraError, setQrCameraError] = useState('');
  const [qrScanLog, setQrScanLog] = useState<
    Array<{ id: string; studentName: string; className: string; status: string; time: string; message: string; ok: boolean }>
  >([]);
  const html5QrRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });

  const loadQrConfig = useCallback(async (cls: string) => {
    if (!cls) return;
    try {
      const res = await apiGet<{ success: boolean; config?: StudentQrAttendanceConfig }>(
        `/api/homeroom/qr-attendance/config?className=${encodeURIComponent(cls)}`
      );
      if (res.success && res.config) {
        setQrConfig(res.config);
      }
    } catch {
      // ignore load failure
    }
  }, []);

  useEffect(() => {
    if (activeRollClass) {
      void loadQrConfig(activeRollClass);
    }
  }, [activeRollClass, loadQrConfig]);

  const handleSaveQrConfig = async (regeneratePin = false) => {
    if (!activeRollClass || !qrConfig) return;
    setSavingQrConfig(true);
    try {
      const res = await apiPost<{
        success: boolean;
        config?: StudentQrAttendanceConfig;
        message?: string;
      }>('/api/homeroom/qr-attendance/config', {
        ...qrConfig,
        className: activeRollClass,
        regeneratePin,
        updatedBy: user.nameKh,
      });
      if (res.success && res.config) {
        setQrConfig(res.config);
        notify(
          regeneratePin
            ? `បានបង្កើតលេខកូដ PIN ថ្មី (${res.config.classPin}) សម្រាប់ថ្នាក់ទី ${activeRollClass}!`
            : res.message || 'បានរក្សាទុកការកំណត់ចុះវត្តមាន QR ជោគជ័យ!',
          'success'
        );
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកការកំណត់បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកការកំណត់ QR!', 'error');
    } finally {
      setSavingQrConfig(false);
    }
  };

  const handlePrintQrAttendancePoster = () => {
    if (!qrConfig || !activeRollClass) return;
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>ផ្ទាំងណែនាំចុះវត្តមានសិស្សតាម QR — ថ្នាក់ទី ${escapeHtmlSafe(activeRollClass)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; margin: 0; padding: 0; }
    .box { border: 3px double #1e3a8a; border-radius: 14px; padding: 22px 26px; text-align: center; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
    .pin { display: inline-block; font-size: 52px; font-weight: 800; letter-spacing: 12px; padding: 12px 28px; border: 3px dashed #0284c7; border-radius: 14px; background: #f0f9ff; color: #0c4a6e; margin: 14px 0; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th, td { border: 1px solid #334155; padding: 8px 10px; text-align: center; }
    th { background: #e2e8f0; }
    .steps { text-align: left; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 18px; margin-top: 18px; font-size: 13px; line-height: 1.9; }
  </style>
</head>
<body>
  <div class="box">
    <div class="moul" style="font-size:15px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
    <div style="font-size:13px;font-weight:700;margin-top:2px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    <div style="font-size:13px;font-weight:700;margin-top:10px;color:#1e3a8a;">${escapeHtmlSafe(orgInfo.orgName)}</div>
    <h1 class="moul" style="font-size:18px;color:#0f172a;margin:14px 0 4px 0;">ការចុះវត្តមានសិស្សតាមប្រព័ន្ធ QR Code</h1>
    <div style="font-size:16px;font-weight:700;color:#0369a1;">ថ្នាក់ទី ${escapeHtmlSafe(activeRollClass)} · ឆ្នាំសិក្សា ${escapeHtmlSafe(academicYear)}</div>

    ${
      qrConfig.allowSelfCheckin && qrConfig.requireClassPin
        ? `<div style="margin-top:18px;">
            <div style="font-size:13px;font-weight:700;color:#334155;">លេខកូដ PIN ថ្នាក់រៀនសម្រាប់សិស្សចុះវត្តមាន</div>
            <div class="pin">${escapeHtmlSafe(qrConfig.classPin)}</div>
          </div>`
        : `<div style="margin-top:18px;padding:12px;border-radius:10px;background:#ecfdf5;border:1px solid #6ee7b7;font-size:13px;font-weight:700;color:#065f46;">
            ${
              qrConfig.allowSelfCheckin
                ? 'សិស្សអាចស្កែនកាត QR ផ្ទាល់ខ្លួនដើម្បីចុះវត្តមានដោយមិនបាច់ប្រើលេខកូដ PIN'
                : 'គ្រូបន្ទុកថ្នាក់ជាអ្នកស្កែនកាត QR សិស្សផ្ទាល់នៅពេលចូលរៀន'
            }
          </div>`
    }

    <table>
      <thead>
        <tr>
          <th>វេនសិក្សា</th>
          <th>ម៉ោងចាប់ផ្ដើម</th>
          <th>កំណត់មកយឺតក្រោយម៉ោង</th>
          <th>ម៉ោងបញ្ចប់</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>ពេលព្រឹក</strong></td>
          <td>${escapeHtmlSafe(qrConfig.morningStart)}</td>
          <td style="color:#b45309;font-weight:700;">${escapeHtmlSafe(qrConfig.morningLateAfter)}</td>
          <td>${escapeHtmlSafe(qrConfig.morningEnd)}</td>
        </tr>
        <tr>
          <td><strong>ពេលរសៀល</strong></td>
          <td>${escapeHtmlSafe(qrConfig.afternoonStart)}</td>
          <td style="color:#b45309;font-weight:700;">${escapeHtmlSafe(qrConfig.afternoonLateAfter)}</td>
          <td>${escapeHtmlSafe(qrConfig.afternoonEnd)}</td>
        </tr>
      </tbody>
    </table>

    <div class="steps">
      <strong>សេចក្ដីណែនាំសម្រាប់សិស្សានុសិស្ស៖</strong><br/>
      ១. សូមយកកាតសម្គាល់ខ្លួនសិស្សដែលមាន QR Code មកសាលារៀនជារៀងរាល់ថ្ងៃ។<br/>
      ២. បង្ហាញកាត QR ឱ្យគ្រូបន្ទុកថ្នាក់ស្កែន ឬស្កែនកាត QR ផ្ទាល់ខ្លួនតាមទូរសព្ទដៃ (ប្រសិនបើគ្រូបើកការអនុញ្ញាត)។<br/>
      ៣. សិស្សដែលស្កែនក្រោយម៉ោងកំណត់នឹងត្រូវប្រព័ន្ធកត់ត្រាជា <strong>«មកយឺត»</strong> ដោយស្វ័យប្រវត្តិ។
    </div>

    <div style="margin-top:26px;text-align:right;font-size:12px;">
      <div>${isActiveClassHomeroom ? 'គ្រូបន្ទុកថ្នាក់' : 'គ្រូបង្រៀន'}</div>
      <div style="margin-top:34px;font-weight:700;">${escapeHtmlSafe(user.nameKh)}</div>
    </div>
  </div>
</body>
</html>`);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }, 350);
  };

  const handleScanStudentCode = useCallback(
    async (rawText: string) => {
      const trimmed = String(rawText || '').trim();
      if (!trimmed || !activeRollClass) return;
      const nowMs = Date.now();
      if (
        lastScannedRef.current.code === trimmed &&
        nowMs - lastScannedRef.current.ts < 3000
      ) {
        return;
      }
      lastScannedRef.current = { code: trimmed, ts: nowMs };
      setQrScanningBusy(true);
      try {
        const res = await apiPost<{
          success: boolean;
          student?: { studentName: string; className: string };
          record?: StudentDailyAttendanceRecord;
          records?: StudentDailyAttendanceRecord[];
          message?: string;
        }>('/api/homeroom/qr-attendance/scan', {
          academicYear,
          date: rollDate,
          className: activeRollClass,
          qrText: trimmed,
          session: rollSession,
          forceStatus: qrForceStatus === 'AUTO' ? undefined : qrForceStatus,
          updatedBy: user.nameKh,
        });
        const nowTime = new Date().toTimeString().slice(0, 5);
        if (res.success && Array.isArray(res.records)) {
          onSavedRecords(res.records);
          setQrScanLog((prev) => [
            {
              id: `${Date.now()}-${Math.random()}`,
              studentName: res.student?.studentName || trimmed,
              className: res.student?.className || activeRollClass,
              status: res.record?.status || 'PRESENT',
              time: nowTime,
              message: res.message || 'បានចុះវត្តមានជោគជ័យ!',
              ok: true,
            },
            ...prev.slice(0, 29),
          ]);
          notify(res.message || 'បានចុះវត្តមានតាម QR ជោគជ័យ!', 'success');
        } else {
          setQrScanLog((prev) => [
            {
              id: `${Date.now()}-${Math.random()}`,
              studentName: trimmed,
              className: activeRollClass,
              status: 'ERROR',
              time: nowTime,
              message: res.message || 'មិនអាចចុះវត្តមានបានទេ!',
              ok: false,
            },
            ...prev.slice(0, 29),
          ]);
          notify(res.message || 'មិនអាចចុះវត្តមានបានទេ!', 'warning');
        }
      } catch (err: any) {
        notify(err?.message || 'មានបញ្ហាក្នុងការស្កែន QR សិស្ស!', 'error');
      } finally {
        setQrScanningBusy(false);
      }
    },
    [academicYear, activeRollClass, notify, onSavedRecords, qrForceStatus, rollDate, rollSession, user.nameKh]
  );

  useEffect(() => {
    if (!qrScannerOpen) return;
    let cancelled = false;
    setQrCameraError('');
    const readerId = 'homeroom-student-qr-reader';
    const startCamera = async () => {
      try {
        await new Promise((r) => setTimeout(r, 150));
        if (cancelled) return;
        const el = document.getElementById(readerId);
        if (!el) return;
        const scanner = new Html5Qrcode(readerId);
        html5QrRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 230, height: 230 } },
          (decodedText) => {
            void handleScanStudentCode(decodedText);
          },
          () => {
            // ignore frame decode miss
          }
        );
      } catch {
        if (!cancelled) {
          setQrCameraError('មិនអាចបើកកាមេរ៉ាស្កែន QR បានទេ។ អ្នកអាចវាយអត្តលេខ ឬឈ្មោះសិស្សខាងក្រោមបាន!');
        }
      }
    };
    void startCamera();
    return () => {
      cancelled = true;
      const scanner = html5QrRef.current;
      html5QrRef.current = null;
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => {});
      }
    };
  }, [qrScannerOpen, handleScanStudentCode]);

  const rollStudents = useMemo(() => {
    if (!activeRollClass) return [];
    const norm = normalizeClassCode(activeRollClass);
    return students
      .filter((s) => normalizeClassCode(s.className) === norm)
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'km'));
  }, [students, activeRollClass]);

  // Daily draft status & note map keyed by studentIdKey
  const [draftStatus, setDraftStatus] = useState<Record<string, StudentAttendanceStatus>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!activeRollClass) return;
    const norm = normalizeClassCode(activeRollClass);
    const dayRecs = records.filter(
      (r) => r.date === rollDate && normalizeClassCode(r.className) === norm
    );
    const nextSt: Record<string, StudentAttendanceStatus> = {};
    const nextNotes: Record<string, string> = {};
    for (const stu of rollStudents) {
      const key = stu.id || stu.studentId || stu.studentName;
      const match = dayRecs.find(
        (r) =>
          (stu.studentId && r.studentId === stu.studentId) ||
          r.studentName.trim().toLowerCase() === stu.studentName.trim().toLowerCase()
      );
      nextSt[key] = match?.status || 'PRESENT';
      nextNotes[key] = match?.note || '';
    }
    setDraftStatus(nextSt);
    setDraftNotes(nextNotes);
  }, [activeRollClass, rollDate, rollStudents, records]);

  const dailyKpi = useMemo(() => {
    let present = 0;
    let excused = 0;
    let unexcused = 0;
    let late = 0;
    for (const stu of rollStudents) {
      const key = stu.id || stu.studentId || stu.studentName;
      const st = draftStatus[key] || 'PRESENT';
      if (st === 'PRESENT') present++;
      else if (st === 'EXCUSED') excused++;
      else if (st === 'UNEXCUSED') unexcused++;
      else if (st === 'LATE') late++;
    }
    return { total: rollStudents.length, present, excused, unexcused, late };
  }, [rollStudents, draftStatus]);

  const handleMarkAllPresent = () => {
    const next: Record<string, StudentAttendanceStatus> = {};
    for (const stu of rollStudents) {
      const key = stu.id || stu.studentId || stu.studentName;
      next[key] = 'PRESENT';
    }
    setDraftStatus(next);
  };

  const handleNotifyUnexcusedTelegram = async () => {
    const unexcusedList = rollStudents
      .filter((stu) => {
        const key = stu.id || stu.studentId || stu.studentName;
        return draftStatus[key] === 'UNEXCUSED';
      })
      .map((stu) => {
        const key = stu.id || stu.studentId || stu.studentName;
        return {
          studentName: stu.studentName,
          parentPhone: stu.parentPhone || stu.values?.[5] || '',
          reason: draftNotes[key] ? `អវត្តមានគ្មានច្បាប់ (${draftNotes[key]})` : 'អវត្តមានគ្មានច្បាប់',
        };
      });

    if (unexcusedList.length === 0) {
      notify('មិនមានសិស្សអវត្តមានគ្មានច្បាប់ (A) សម្រាប់ថ្ងៃនេះទេ!', 'info');
      return;
    }

    setNotifyingTg(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>('/api/homeroom/notify-parent', {
        className: activeRollClass,
        date: rollDate,
        teacherName: user.nameKh,
        students: unexcusedList,
      });
      notify(
        res.message || (res.success ? 'បានផ្ញើសារជូនដំណឹងតាម Telegram រួចរាល់!' : 'មិនអាចផ្ញើ Telegram បានទេ!'),
        res.success ? 'success' : 'warning'
      );
    } finally {
      setNotifyingTg(false);
    }
  };

  const handleSaveDaily = async () => {
    if (!activeRollClass || rollStudents.length === 0) return;
    setSaving(true);
    try {
      const items = rollStudents.map((stu) => {
        const key = stu.id || stu.studentId || stu.studentName;
        return {
          studentId: stu.studentId || stu.id,
          studentName: stu.studentName,
          status: draftStatus[key] || 'PRESENT',
          session: rollSession,
          note: draftNotes[key] || '',
        };
      });
      const res = await apiPost<{
        success: boolean;
        records: StudentDailyAttendanceRecord[];
        message: string;
      }>('/api/homeroom/attendance/save', {
        academicYear,
        date: rollDate,
        className: activeRollClass,
        items,
        updatedBy: user.nameKh,
      });
      if (res.success && Array.isArray(res.records)) {
        onSavedRecords(res.records);
        notify(res.message || 'បានរក្សាទុកវត្តមានសិស្សជោគជ័យ!', 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុកវត្តមានសិស្សបានទេ!', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Compute active date filter for Summary & High-Absence views
  const activePeriodFilter = useMemo(() => {
    const startYear = getAcademicYearStartYear(academicYear);
    if (periodMode === 'daily') {
      return {
        label: `ប្រចាំថ្ងៃ ${summaryDate}`,
        match: (r: StudentDailyAttendanceRecord) => r.date === summaryDate,
      };
    }
    if (periodMode === 'weekly') {
      const range = getWeekRange(summaryDate);
      return {
        label: `ប្រចាំសប្ដាហ៍ (${range.from} ដល់ ${range.to})`,
        match: (r: StudentDailyAttendanceRecord) => r.date >= range.from && r.date <= range.to,
      };
    }
    if (periodMode === 'monthly') {
      const mDef = MONTHLY_EXAM_PERIODS.find((m) => m.monthCode === summaryMonthCode);
      return {
        label: `ប្រចាំខែ${mDef?.shortLabel || summaryMonthCode} ឆ្នាំសិក្សា ${academicYear}`,
        match: (r: StudentDailyAttendanceRecord) => r.date.slice(5, 7) === summaryMonthCode,
      };
    }
    if (periodMode === 'semester') {
      // Sem 1: Nov, Dec, Jan, Feb, Mar; Sem 2: Apr, May, Jun, Jul, Aug, Sep, Oct
      const sem1Set = new Set(['11', '12', '01', '02', '03']);
      const sem2Set = new Set(['04', '05', '06', '07', '08', '09', '10']);
      const activeSet = summarySemester === '1' ? sem1Set : sem2Set;
      return {
        label:
          summarySemester === '1'
            ? `ប្រចាំឆមាសទី១ (វិច្ឆិកា-មីនា) • ${academicYear}`
            : `ប្រចាំឆមាសទី២ (មេសា-តុលា) • ${academicYear}`,
        match: (r: StudentDailyAttendanceRecord) => activeSet.has(r.date.slice(5, 7)),
      };
    }
    return {
      label: `ប្រចាំឆ្នាំសិក្សា ${academicYear} (${startYear}-${startYear + 1})`,
      match: () => true,
    };
  }, [periodMode, summaryDate, summaryMonthCode, summarySemester, academicYear]);

  const scopedStudents = useMemo(() => {
    const classScoped = students.filter((s) =>
      allowedClassSet.size === 0 ? true : allowedClassSet.has(normalizeClassCode(s.className))
    );
    if (selectedClass && selectedClass !== 'ALL') {
      const norm = normalizeClassCode(selectedClass);
      return classScoped
        .filter((s) => normalizeClassCode(s.className) === norm)
        .sort((a, b) => a.studentName.localeCompare(b.studentName, 'km'));
    }
    return [...classScoped].sort(
      (a, b) =>
        a.className.localeCompare(b.className, 'km', { numeric: true }) ||
        a.studentName.localeCompare(b.studentName, 'km')
    );
  }, [students, selectedClass, allowedClassSet]);

  const summaryRows = useMemo(() => {
    const filteredRecs = records.filter((r) => {
      if (selectedClass && selectedClass !== 'ALL') {
        if (normalizeClassCode(r.className) !== normalizeClassCode(selectedClass)) return false;
      }
      return activePeriodFilter.match(r);
    });

    const map = new Map<
      string,
      { present: number; excused: number; unexcused: number; late: number; daysRecorded: number }
    >();

    for (const r of filteredRecs) {
      const k = `${normalizeClassCode(r.className)}__${r.studentName.trim().toLowerCase()}`;
      const cur = map.get(k) || { present: 0, excused: 0, unexcused: 0, late: 0, daysRecorded: 0 };
      cur.daysRecorded++;
      if (r.status === 'PRESENT') cur.present++;
      else if (r.status === 'EXCUSED') cur.excused++;
      else if (r.status === 'UNEXCUSED') cur.unexcused++;
      else if (r.status === 'LATE') cur.late++;
      map.set(k, cur);
    }

    return scopedStudents.map((stu) => {
      const k = `${normalizeClassCode(stu.className)}__${stu.studentName.trim().toLowerCase()}`;
      const stat = map.get(k) || { present: 0, excused: 0, unexcused: 0, late: 0, daysRecorded: 0 };
      const totalAbsent = stat.excused + stat.unexcused;
      const rate =
        stat.daysRecorded > 0 ? ((stat.present + stat.late) / stat.daysRecorded) * 100 : null;
      return {
        student: stu,
        ...stat,
        totalAbsent,
        rate,
      };
    });
  }, [records, selectedClass, activePeriodFilter, scopedStudents]);

  const highAbsenceRows = useMemo(() => {
    return summaryRows
      .filter((r) => r.totalAbsent >= absenceThreshold)
      .sort((a, b) => b.totalAbsent - a.totalAbsent || b.unexcused - a.unexcused);
  }, [summaryRows, absenceThreshold]);

  const summaryTotals = useMemo(() => {
    return summaryRows.reduce(
      (acc, r) => ({
        present: acc.present + r.present,
        excused: acc.excused + r.excused,
        unexcused: acc.unexcused + r.unexcused,
        late: acc.late + r.late,
        totalAbsent: acc.totalAbsent + r.totalAbsent,
      }),
      { present: 0, excused: 0, unexcused: 0, late: 0, totalAbsent: 0 }
    );
  }, [summaryRows]);

  if (classes.length === 0) {
    return (
      <div className="p-8 text-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-sm">
        មិនទាន់មានថ្នាក់ ឬទិន្នន័យសិស្សសម្រាប់ស្រង់វត្តមានទេ។
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSubView('daily')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              subView === 'daily'
                ? 'bg-sky-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <CalendarCheck className="w-3.5 h-3.5" />
            <span>ស្រង់វត្តមានប្រចាំថ្ងៃ</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('summary')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              subView === 'summary'
                ? 'bg-sky-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>សរុបវត្តមាន (ថ្ងៃ/សប្ដាហ៍/ខែ/ឆមាស/ឆ្នាំ)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('highAbsence')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              subView === 'highAbsence'
                ? 'bg-rose-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>សិស្សអវត្តមានច្រើន ({toKhmerNum(highAbsenceRows.length)})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-slate-700">ថ្នាក់៖</label>
          <select
            value={subView === 'daily' ? activeRollClass : selectedClass}
            onChange={(e) => onChangeClass(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
          >
            {subView !== 'daily' && (
              <option value="ALL">
                {user.isAdmin
                  ? `គ្រប់ថ្នាក់ (${toKhmerNum(classes.length)} ថ្នាក់)`
                  : homeroomClassSet.size > 0 && teachingClassSet.size > 0
                  ? `គ្រប់ថ្នាក់ក្នុងបន្ទុក & បង្រៀន (${toKhmerNum(classes.length)} ថ្នាក់)`
                  : homeroomClassSet.size === 0 && teachingClassSet.size > 0
                  ? `គ្រប់ថ្នាក់ដែលបង្រៀន (${toKhmerNum(classes.length)} ថ្នាក់)`
                  : `គ្រប់ថ្នាក់ក្នុងបន្ទុក (${toKhmerNum(classes.length)} ថ្នាក់)`}
              </option>
            )}
            {classes.map((c) => {
              const normC = normalizeClassCode(c);
              const showRoleTag = !user.isAdmin && teachingClassSet.size > 0;
              const roleTag = showRoleTag
                ? homeroomClassSet.has(normC)
                  ? ' (បន្ទុក)'
                  : ' (បង្រៀន)'
                : '';
              return (
                <option key={c} value={c}>
                  ថ្នាក់ទី {c}
                  {roleTag}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SUB-VIEW 1: DAILY ATTENDANCE ROLL CALL                            */}
      {/* ================================================================= */}
      {subView === 'daily' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <div className="inline-flex items-center gap-1.5">
                <span className="font-bold text-slate-700">កាលបរិច្ឆេទ៖</span>
                <input
                  type="date"
                  value={rollDate}
                  onChange={(e) => setRollDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-sky-300 bg-white font-bold text-slate-900"
                />
              </div>
              <div className="inline-flex items-center gap-1.5">
                <span className="font-bold text-slate-700">វេនសិក្សា៖</span>
                <select
                  value={rollSession}
                  onChange={(e) => setRollSession(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                  <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                  <option value="ពេលរសៀល">ពេលរសៀល</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleMarkAllPresent}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>មករៀនទាំងអស់</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setQrScanLog([]);
                  setQrManualInput('');
                  setQrScannerOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-xs whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>ស្កែន QR កាតសិស្ស</span>
              </button>
              <button
                type="button"
                onClick={() => setQrConfigOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-800 font-bold whitespace-nowrap"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>កំណត់ចុះវត្តមាន QR</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {dailyKpi.unexcused > 0 && (
                <button
                  type="button"
                  disabled={notifyingTg}
                  onClick={handleNotifyUnexcusedTelegram}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs disabled:opacity-60 whitespace-nowrap"
                  title="ផ្ញើសារជូនដំណឹងតាម Telegram ដល់អាណាព្យាបាល ឬក្រុមថ្នាក់អំពីសិស្សអវត្តមានគ្មានច្បាប់"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {notifyingTg
                      ? 'កំពុងផ្ញើ Telegram...'
                      : `ផ្ញើ Telegram អវត្តមាន (${toKhmerNum(dailyKpi.unexcused)})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDaily}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកវត្តមានថ្ងៃនេះ'}</span>
              </button>
            </div>
          </div>

          {qrConfig && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3 text-slate-700">
                <span className="font-bold text-indigo-900 inline-flex items-center gap-1">
                  <QrCode className="w-3.5 h-3.5 text-indigo-600" />
                  ចុះវត្តមានតាម QR ថ្នាក់ទី {activeRollClass}៖
                </span>
                <span className={`font-bold ${qrConfig.enabled ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {qrConfig.enabled ? '● បានបើក' : '○ បានបិទ'}
                </span>
                <span>
                  សិស្សស្កែនខ្លួនឯង៖{' '}
                  <strong className={qrConfig.allowSelfCheckin ? 'text-emerald-700' : 'text-slate-600'}>
                    {qrConfig.allowSelfCheckin
                      ? qrConfig.requireClassPin
                        ? `បើក (PIN: ${qrConfig.classPin})`
                        : 'បើក (គ្មាន PIN)'
                      : 'បិទ (គ្រូស្កែន)'}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Clock className="w-3 h-3" />
                  ព្រឹកយឺតក្រោយ {qrConfig.morningLateAfter} · រសៀលយឺតក្រោយ {qrConfig.afternoonLateAfter}
                </span>
              </div>
              <button
                type="button"
                onClick={handlePrintQrAttendancePoster}
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-bold"
              >
                <Printer className="w-3 h-3" />
                <span>បោះពុម្ពផ្ទាំង PIN/QR ថ្នាក់</span>
              </button>
            </div>
          )}

          {/* Daily KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-2.5">
              <div className="text-[11px] text-slate-500">សិស្សសរុប</div>
              <div className="text-base font-bold text-slate-900 tabular-nums">
                {toKhmerNum(dailyKpi.total)} នាក់
              </div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
              <div className="text-[11px] text-emerald-700">មករៀន</div>
              <div className="text-base font-bold text-emerald-800 tabular-nums">
                {toKhmerNum(dailyKpi.present)} នាក់
              </div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2.5">
              <div className="text-[11px] text-amber-800">អវត្តមានមានច្បាប់ (P)</div>
              <div className="text-base font-bold text-amber-900 tabular-nums">
                {toKhmerNum(dailyKpi.excused)} នាក់
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-2.5">
              <div className="text-[11px] text-rose-700">អវត្តមានគ្មានច្បាប់ (A)</div>
              <div className="text-base font-bold text-rose-800 tabular-nums">
                {toKhmerNum(dailyKpi.unexcused)} នាក់
              </div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-2.5">
              <div className="text-[11px] text-sky-700">មកយឺត</div>
              <div className="text-base font-bold text-sky-900 tabular-nums">
                {toKhmerNum(dailyKpi.late)} នាក់
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table text-[11px] w-full">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th className="min-w-[160px]">គោត្តនាម-នាម</th>
                  <th className="w-12">ភេទ</th>
                  <th className="min-w-[300px]">ស្ថានភាពវត្តមាន</th>
                  <th className="min-w-[180px]">មូលហេតុ / កំណត់សម្គាល់</th>
                </tr>
              </thead>
              <tbody>
                {rollStudents.map((stu, idx) => {
                  const key = stu.id || stu.studentId || stu.studentName;
                  const st = draftStatus[key] || 'PRESENT';
                  return (
                    <tr
                      key={key}
                      className={
                        st === 'UNEXCUSED'
                          ? 'bg-rose-50/50'
                          : st === 'EXCUSED'
                          ? 'bg-amber-50/40'
                          : st === 'LATE'
                          ? 'bg-sky-50/40'
                          : ''
                      }
                    >
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="font-bold text-slate-900 whitespace-nowrap">{stu.studentName}</td>
                      <td className="text-center">{stu.gender}</td>
                      <td className="p-1.5">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {(
                            [
                              { id: 'PRESENT', label: 'មករៀន', cls: 'bg-emerald-600 text-white border-emerald-600' },
                              { id: 'EXCUSED', label: 'មានច្បាប់ (P)', cls: 'bg-amber-500 text-white border-amber-500' },
                              { id: 'UNEXCUSED', label: 'គ្មានច្បាប់ (A)', cls: 'bg-rose-600 text-white border-rose-600' },
                              { id: 'LATE', label: 'មកយឺត', cls: 'bg-sky-600 text-white border-sky-600' },
                            ] as const
                          ).map((opt) => {
                            const active = st === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setDraftStatus((prev) => ({ ...prev, [key]: opt.id }))}
                                className={`px-2 py-1 rounded-md border text-[11px] font-bold transition-colors whitespace-nowrap ${
                                  active
                                    ? opt.cls
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="p-1">
                        <input
                          type="text"
                          value={draftNotes[key] || ''}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          placeholder="កំណត់សម្គាល់..."
                          className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-[11px]"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SHARED PERIOD FILTER FOR SUMMARY & HIGH-ABSENCE VIEWS             */}
      {/* ================================================================= */}
      {(subView === 'summary' || subView === 'highAbsence') && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-white p-0.5 rounded-lg border border-slate-300 overflow-x-auto">
              {(
                [
                  { id: 'daily', label: 'ប្រចាំថ្ងៃ' },
                  { id: 'weekly', label: 'ប្រចាំសប្ដាហ៍' },
                  { id: 'monthly', label: 'ប្រចាំខែ' },
                  { id: 'semester', label: 'ប្រចាំឆមាស' },
                  { id: 'annual', label: 'ប្រចាំឆ្នាំ' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPeriodMode(m.id)}
                  className={`px-2.5 py-1 rounded-md font-bold transition-colors whitespace-nowrap ${
                    periodMode === m.id
                      ? 'bg-sky-700 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {(periodMode === 'daily' || periodMode === 'weekly') && (
              <input
                type="date"
                value={summaryDate}
                onChange={(e) => setSummaryDate(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold"
              />
            )}
            {periodMode === 'monthly' && (
              <select
                value={summaryMonthCode}
                onChange={(e) => setSummaryMonthCode(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold"
              >
                {MONTHLY_EXAM_PERIODS.map((m) => (
                  <option key={m.key} value={m.monthCode}>
                    ខែ{m.shortLabel}
                  </option>
                ))}
              </select>
            )}
            {periodMode === 'semester' && (
              <select
                value={summarySemester}
                onChange={(e) => setSummarySemester(e.target.value as '1' | '2')}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold"
              >
                <option value="1">ឆមាសទី១ (វិច្ឆិកា - មីនា)</option>
                <option value="2">ឆមាសទី២ (មេសា - តុលា)</option>
              </select>
            )}

            {subView === 'highAbsence' && (
              <div className="inline-flex items-center gap-1.5 ml-1">
                <span className="font-bold text-rose-800">អវត្តមានចាប់ពី (≥)៖</span>
                <input
                  type="number"
                  min={1}
                  value={absenceThreshold}
                  onChange={(e) => setAbsenceThreshold(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 px-2 py-1 rounded-lg border border-rose-300 bg-white text-center font-bold text-rose-800 tabular-nums"
                />
                <span className="text-slate-600">ដង</span>
              </div>
            )}
          </div>

          {subView === 'summary' ? (
            <ExportActionBar
              onExportExcel={() => {
                const rows = summaryRows.map((r, i) => ({
                  'ល.រ': i + 1,
                  'គោត្តនាម-នាម': r.student.studentName,
                  ភេទ: r.student.gender,
                  ថ្នាក់ទី: r.student.className,
                  មករៀន: r.present,
                  'មានច្បាប់ (P)': r.excused,
                  'គ្មានច្បាប់ (A)': r.unexcused,
                  មកយឺត: r.late,
                  អវត្តមានសរុប: r.totalAbsent,
                  'អត្រាវត្តមាន (%)': r.rate !== null ? Number(r.rate.toFixed(1)) : '',
                }));
                exportObjectsToExcel(rows, 'AttendanceSummary', `សរុបវត្តមានសិស្ស_${academicYear}.xlsx`);
              }}
              printRef={summaryWrapRef}
              fileName={`សរុបវត្តមានសិស្ស_${academicYear}`}
              orientation="portrait"
              shareTitle={`របាយការណ៍សរុបវត្តមានសិស្ស (${activePeriodFilter.label})`}
              shareText={`${orgInfo.orgName} • អវត្តមានសរុប ${summaryTotals.totalAbsent} ដង`}
              clearModuleKey="student_attendance"
              clearModuleLabel="វត្តមានសិស្សប្រចាំថ្ងៃ"
              userForClear={user}
              canClearOnExport={user.isAdmin}
              onAfterClear={() => onSavedRecords([])}
              compact
            />
          ) : (
            <ExportActionBar
              onExportExcel={() => {
                const rows = highAbsenceRows.map((r, i) => ({
                  'ល.រ': i + 1,
                  'គោត្តនាម-នាម': r.student.studentName,
                  ភេទ: r.student.gender,
                  ថ្នាក់ទី: r.student.className,
                  'មានច្បាប់ (P)': r.excused,
                  'គ្មានច្បាប់ (A)': r.unexcused,
                  អវត្តមានសរុប: r.totalAbsent,
                  មកយឺត: r.late,
                  ទូរសព្ទអាណាព្យាបាល: r.student.parentPhone || '',
                }));
                exportObjectsToExcel(rows, 'HighAbsence', `បញ្ជីសិស្សអវត្តមានច្រើន_${academicYear}.xlsx`);
              }}
              printRef={highAbsenceWrapRef}
              fileName={`បញ្ជីសិស្សអវត្តមានច្រើន_${academicYear}`}
              orientation="portrait"
              shareTitle={`បញ្ជីឈ្មោះសិស្សអវត្តមានច្រើន (${activePeriodFilter.label})`}
              shareText={`សិស្សអវត្តមានចាប់ពី ${absenceThreshold} ដងឡើងទៅ៖ ${highAbsenceRows.length} នាក់`}
              clearModuleKey="student_attendance"
              clearModuleLabel="វត្តមានសិស្សប្រចាំថ្ងៃ"
              userForClear={user}
              canClearOnExport={user.isAdmin}
              onAfterClear={() => onSavedRecords([])}
              compact
            />
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 2: ATTENDANCE SUMMARY TABLE                              */}
      {/* ================================================================= */}
      {subView === 'summary' && (
        <div ref={summaryWrapRef} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-sm text-slate-900">
                តារាងសរុបវត្តមានសិស្ស — {activePeriodFilter.label}
              </h4>
              <p className="text-[11px] text-slate-500">
                {orgInfo.orgName} • សិស្សក្នុងតារាង {toKhmerNum(summaryRows.length)} នាក់
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span className="text-emerald-700 font-bold">
                មករៀន៖ {toKhmerNum(summaryTotals.present)}
              </span>
              <span className="text-amber-700 font-bold">
                មានច្បាប់៖ {toKhmerNum(summaryTotals.excused)}
              </span>
              <span className="text-rose-700 font-bold">
                គ្មានច្បាប់៖ {toKhmerNum(summaryTotals.unexcused)}
              </span>
              <span className="text-sky-700 font-bold">មកយឺត៖ {toKhmerNum(summaryTotals.late)}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="official-table text-[11px] w-full">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th className="min-w-[160px]">គោត្តនាម-នាម</th>
                  <th className="w-12">ភេទ</th>
                  <th className="w-16">ថ្នាក់ទី</th>
                  <th className="bg-emerald-50 text-emerald-950">មករៀន</th>
                  <th className="bg-amber-50 text-amber-950">មានច្បាប់ (P)</th>
                  <th className="bg-rose-50 text-rose-950">គ្មានច្បាប់ (A)</th>
                  <th className="bg-sky-50 text-sky-950">មកយឺត</th>
                  <th className="bg-rose-50 text-rose-950">អវត្តមានសរុប</th>
                  <th>អត្រាវត្តមាន</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center py-6 text-slate-400">
                      មិនមានទិន្នន័យសិស្សទេ
                    </td>
                  </tr>
                ) : (
                  summaryRows.map((row, idx) => (
                    <tr key={`${row.student.id}-${idx}`}>
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="font-bold text-slate-900 whitespace-nowrap">
                        {row.student.studentName}
                      </td>
                      <td className="text-center">{row.student.gender}</td>
                      <td className="text-center font-bold">{row.student.className}</td>
                      <td className="text-center tabular-nums text-emerald-800 font-semibold">
                        {toKhmerNum(row.present)}
                      </td>
                      <td className="text-center tabular-nums text-amber-800">
                        {toKhmerNum(row.excused)}
                      </td>
                      <td className="text-center tabular-nums text-rose-700 font-bold">
                        {toKhmerNum(row.unexcused)}
                      </td>
                      <td className="text-center tabular-nums text-sky-800">{toKhmerNum(row.late)}</td>
                      <td className="text-center tabular-nums font-bold text-rose-800 bg-rose-50/40">
                        {toKhmerNum(row.totalAbsent)}
                      </td>
                      <td className="text-center tabular-nums font-semibold">
                        {row.rate !== null ? `${toKhmerNum(row.rate.toFixed(1))}%` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 3: HIGH-ABSENCE ALERT LIST                               */}
      {/* ================================================================= */}
      {subView === 'highAbsence' && (
        <div ref={highAbsenceWrapRef} className="bg-white rounded-xl border border-rose-200 p-4 space-y-3">
          <div>
            <h4 className="font-bold text-sm text-rose-900">
              បញ្ជីឈ្មោះសិស្សដែលមានអវត្តមានច្រើន (≥ {toKhmerNum(absenceThreshold)} ដង) —{' '}
              {activePeriodFilter.label}
            </h4>
            <p className="text-[11px] text-slate-600 mt-0.5">
              តម្រៀបពីចំនួនអវត្តមានច្រើនជាងគេ ដើម្បីងាយស្រួលទាក់ទងអាណាព្យាបាលតាមដានការសិក្សា
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="official-table text-[11px] w-full">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th className="min-w-[160px]">គោត្តនាម-នាម</th>
                  <th className="w-12">ភេទ</th>
                  <th className="w-16">ថ្នាក់ទី</th>
                  <th className="bg-amber-50 text-amber-950">មានច្បាប់ (P)</th>
                  <th className="bg-rose-50 text-rose-950">គ្មានច្បាប់ (A)</th>
                  <th className="bg-rose-100 text-rose-950">អវត្តមានសរុប</th>
                  <th>មកយឺត</th>
                  <th>កម្រិតតាមដាន</th>
                  <th className="min-w-[130px]">ទូរសព្ទអាណាព្យាបាល</th>
                </tr>
              </thead>
              <tbody>
                {highAbsenceRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="text-center py-8 text-slate-400">
                      មិនមានសិស្សដែលមានអវត្តមានចាប់ពី {toKhmerNum(absenceThreshold)} ដងឡើងទៅក្នុងរយៈពេលនេះទេ
                    </td>
                  </tr>
                ) : (
                  highAbsenceRows.map((row, idx) => {
                    const severity =
                      row.totalAbsent >= absenceThreshold * 2
                        ? { label: 'គួរព្រួយបារម្ភខ្លាំង', cls: 'text-rose-800 font-bold' }
                        : { label: 'ត្រូវតាមដាន', cls: 'text-amber-800 font-bold' };
                    return (
                      <tr key={`${row.student.id}-${idx}`} className="bg-rose-50/20">
                        <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="font-bold text-slate-900 whitespace-nowrap">
                          {row.student.studentName}
                        </td>
                        <td className="text-center">{row.student.gender}</td>
                        <td className="text-center font-bold">{row.student.className}</td>
                        <td className="text-center tabular-nums">{toKhmerNum(row.excused)}</td>
                        <td className="text-center tabular-nums font-bold text-rose-700">
                          {toKhmerNum(row.unexcused)}
                        </td>
                        <td className="text-center tabular-nums font-bold text-rose-900 bg-rose-50">
                          {toKhmerNum(row.totalAbsent)} ដង
                        </td>
                        <td className="text-center tabular-nums">{toKhmerNum(row.late)}</td>
                        <td className={`text-center whitespace-nowrap ${severity.cls}`}>
                          {severity.label}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {row.student.parentPhone ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                              <Phone className="w-3 h-3 text-sky-600" />
                              {row.student.parentPhone}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 1: QR ATTENDANCE SETTINGS PER CLASS                         */}
      {/* ================================================================= */}
      {qrConfigOpen && qrConfig && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-sky-300" />
                <h3 className="font-bold text-sm">
                  កំណត់ការចុះវត្តមានសិស្សតាម QR — ថ្នាក់ទី {activeRollClass}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQrConfigOpen(false)}
                className="p-1 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qrConfig.enabled}
                  onChange={(e) => setQrConfig({ ...qrConfig, enabled: e.target.checked })}
                  className="mt-0.5 accent-indigo-700"
                />
                <div>
                  <div className="font-bold text-slate-900">បើកដំណើរការចុះវត្តមានសិស្សតាម QR Code</div>
                  <div className="text-[11px] text-slate-500">
                    អនុញ្ញាតឱ្យប្រើកាមេរ៉ាស្កែនកាត QR សិស្សដើម្បីកត់ត្រាវត្តមាន (មករៀន / មកយឺត) ដោយស្វ័យប្រវត្តិ
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qrConfig.allowSelfCheckin}
                  onChange={(e) =>
                    setQrConfig({ ...qrConfig, allowSelfCheckin: e.target.checked })
                  }
                  className="mt-0.5 accent-indigo-700"
                />
                <div>
                  <div className="font-bold text-slate-900">
                    អនុញ្ញាតឱ្យសិស្សស្កែន QR កាតខ្លួនឯងចុះវត្តមាន (Self Check-in)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    ពេលសិស្សស្កែនកាត QR របស់ខ្លួន នឹងឃើញប៊ូតុងចុះវត្តមានចូលរៀននៅលើទំព័រកាតសិស្ស
                  </div>
                </div>
              </label>

              {qrConfig.allowSelfCheckin && (
                <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2.5">
                  <label className="flex items-center gap-2 font-bold text-indigo-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={qrConfig.requireClassPin}
                      onChange={(e) =>
                        setQrConfig({ ...qrConfig, requireClassPin: e.target.checked })
                      }
                      className="accent-indigo-700"
                    />
                    <span>តម្រូវឱ្យសិស្សបញ្ចូលលេខកូដ PIN ថ្នាក់រៀនមុនចុះវត្តមាន (ការពារចុះជំនួសពីផ្ទះ)</span>
                  </label>

                  {qrConfig.requireClassPin && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-700">លេខកូដ PIN ថ្នាក់៖</span>
                      <input
                        type="text"
                        maxLength={8}
                        value={qrConfig.classPin}
                        onChange={(e) => setQrConfig({ ...qrConfig, classPin: e.target.value })}
                        className="w-32 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono text-sm font-extrabold text-center tracking-widest text-indigo-900"
                      />
                      <button
                        type="button"
                        disabled={savingQrConfig}
                        onClick={() => void handleSaveQrConfig(true)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-100 text-indigo-800 font-bold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>ប្ដូរ PIN ថ្មី</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-900">វេនពេលព្រឹក</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">ចាប់ផ្ដើម</label>
                      <input
                        type="time"
                        value={qrConfig.morningStart}
                        onChange={(e) => setQrConfig({ ...qrConfig, morningStart: e.target.value })}
                        className="w-full px-1.5 py-1 rounded border border-slate-300 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-amber-700 font-bold mb-0.5">យឺតក្រោយ</label>
                      <input
                        type="time"
                        value={qrConfig.morningLateAfter}
                        onChange={(e) =>
                          setQrConfig({ ...qrConfig, morningLateAfter: e.target.value })
                        }
                        className="w-full px-1.5 py-1 rounded border border-amber-300 bg-amber-50/40 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">បញ្ចប់</label>
                      <input
                        type="time"
                        value={qrConfig.morningEnd}
                        onChange={(e) => setQrConfig({ ...qrConfig, morningEnd: e.target.value })}
                        className="w-full px-1.5 py-1 rounded border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-xl border border-slate-200 space-y-2">
                  <div className="font-bold text-slate-900">វេនពេលរសៀល</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">ចាប់ផ្ដើម</label>
                      <input
                        type="time"
                        value={qrConfig.afternoonStart}
                        onChange={(e) =>
                          setQrConfig({ ...qrConfig, afternoonStart: e.target.value })
                        }
                        className="w-full px-1.5 py-1 rounded border border-slate-300 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-amber-700 font-bold mb-0.5">យឺតក្រោយ</label>
                      <input
                        type="time"
                        value={qrConfig.afternoonLateAfter}
                        onChange={(e) =>
                          setQrConfig({ ...qrConfig, afternoonLateAfter: e.target.value })
                        }
                        className="w-full px-1.5 py-1 rounded border border-amber-300 bg-amber-50/40 text-xs font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">បញ្ចប់</label>
                      <input
                        type="time"
                        value={qrConfig.afternoonEnd}
                        onChange={(e) => setQrConfig({ ...qrConfig, afternoonEnd: e.target.value })}
                        className="w-full px-1.5 py-1 rounded border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">វេនសិក្សាលំនាំដើមពេលស្កែន៖</span>
                <select
                  value={qrConfig.defaultSession}
                  onChange={(e) =>
                    setQrConfig({
                      ...qrConfig,
                      defaultSession: e.target.value as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល',
                    })
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                  <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                  <option value="ពេលរសៀល">ពេលរសៀល</option>
                </select>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handlePrintQrAttendancePoster}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>បោះពុម្ពផ្ទាំង PIN ថ្នាក់ (A4)</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQrConfigOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
                >
                  បិទ
                </button>
                <button
                  type="button"
                  disabled={savingQrConfig}
                  onClick={() => void handleSaveQrConfig(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold disabled:opacity-60"
                >
                  {savingQrConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>រក្សាទុកការកំណត់</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL 2: LIVE TEACHER QR SCANNER FOR STUDENT ATTENDANCE           */}
      {/* ================================================================= */}
      {qrScannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-3.5 bg-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-emerald-300" />
                <div>
                  <h3 className="font-bold text-sm">
                    ស្កែន QR កាតសិស្សចុះវត្តមាន — ថ្នាក់ទី {activeRollClass}
                  </h3>
                  <p className="text-[11px] text-indigo-200">
                    កាលបរិច្ឆេទ៖ {rollDate} · វេន៖ {rollSession}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrScannerOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                <span className="font-bold text-slate-700">របៀបកត់ត្រាស្ថានភាព៖</span>
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'AUTO', label: 'ស្វ័យប្រវត្តិតាមម៉ោង' },
                      { id: 'PRESENT', label: 'មករៀនជានិច្ច' },
                      { id: 'LATE', label: 'មកយឺត' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setQrForceStatus(opt.id)}
                      className={`px-2.5 py-1 rounded-lg font-bold transition ${
                        qrForceStatus === opt.id
                          ? 'bg-indigo-700 text-white'
                          : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <div
                    id="homeroom-student-qr-reader"
                    className="w-full min-h-[220px] rounded-xl overflow-hidden bg-slate-900 border border-slate-300"
                  />
                  {qrCameraError && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold">
                      {qrCameraError}
                    </div>
                  )}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (qrManualInput.trim()) {
                        void handleScanStudentCode(qrManualInput.trim());
                        setQrManualInput('');
                      }
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={qrManualInput}
                      onChange={(e) => setQrManualInput(e.target.value)}
                      placeholder="ឬបញ្ចូលអត្តលេខ / ឈ្មោះសិស្ស..."
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      disabled={qrScanningBusy || !qrManualInput.trim()}
                      className="px-3.5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold disabled:opacity-50"
                    >
                      {qrScanningBusy ? '...' : 'ចុះវត្តមាន'}
                    </button>
                  </form>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex flex-col">
                  <div className="font-bold text-slate-900 mb-2 flex items-center justify-between">
                    <span>ប្រវត្តិស្កែនវត្តមាន ({toKhmerNum(qrScanLog.length)})</span>
                    <span className="text-[10px] text-emerald-700 font-semibold">
                      រក្សាទុកស្វ័យប្រវត្តិ
                    </span>
                  </div>
                  <div className="space-y-1.5 overflow-y-auto max-h-[260px] flex-1">
                    {qrScanLog.length === 0 ? (
                      <div className="text-center py-10 text-slate-400">
                        សូមដាក់ QR កាតសិស្សពីមុខកាមេរ៉ា ដើម្បីចុះវត្តមានបន្តបន្ទាប់...
                      </div>
                    ) : (
                      qrScanLog.map((item) => (
                        <div
                          key={item.id}
                          className={`p-2 rounded-lg border text-[11px] flex items-start justify-between gap-2 ${
                            item.ok
                              ? 'bg-white border-emerald-200 text-slate-800'
                              : 'bg-rose-50 border-rose-200 text-rose-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-bold flex items-center gap-1">
                              {item.ok && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                              <span className="truncate">{item.studentName}</span>
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">{item.message}</div>
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {item.time}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setQrScannerOpen(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
              >
                បិទម៉ាស៊ីនស្កែន
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
