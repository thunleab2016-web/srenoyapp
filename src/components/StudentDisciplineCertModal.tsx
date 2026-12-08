import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  FileText,
  Loader2,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  HomeroomExamSheet,
  OrgInfo,
  StudentDailyAttendanceRecord,
  StudentDisciplineRecord,
  StudentMonthlyEntry,
  StudentRecord,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import {
  KH_MONTHS,
  getKhmerFormattedDates,
  getTodayYMDLocal,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';

function escapeHtml(str: string): string {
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

async function makeQrUrl(payload: string): Promise<string> {
  try {
    return await QRCode.toDataURL(payload, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return '';
  }
}

async function printHtmlDoc(htmlDoc: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '297mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win?.document;
  if (!doc || !win) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();
  const imgs = Array.from(doc.images);
  await Promise.race([
    Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
      )
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
  await new Promise((r) => setTimeout(r, 150));
  win.focus();
  win.print();
  setTimeout(() => {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  }, 4000);
}

// Exportable Report Card PDF/Print builder (usable in Homeroom AND StudentQrPortalView)
export async function printStudentReportCardPdf({
  student,
  orgInfo,
  academicYear,
  periodLabel,
  monthlyEntries,
  disciplineRecords,
  attendanceSummary,
  homeroomTeacherName,
}: {
  student: StudentRecord;
  orgInfo: OrgInfo;
  academicYear: string;
  periodLabel?: string;
  monthlyEntries: StudentMonthlyEntry[];
  disciplineRecords: StudentDisciplineRecord[];
  attendanceSummary?: { excused: number; unexcused: number; late: number };
  homeroomTeacherName?: string;
}) {
  const code = encodeURIComponent(student.studentId || student.id);
  const verifyUrl = `${window.location.origin}${window.location.pathname}?student=${code}`;
  const qrImg = await makeQrUrl(verifyUrl);
  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);

  const conductBase = 100;
  const conductDelta = disciplineRecords.reduce((s, r) => s + (Number(r.points) || 0), 0);
  const conductScore = Math.max(0, Math.min(100, conductBase + conductDelta));

  const totalAbsFromMonthly = monthlyEntries.reduce((s, e) => s + (Number(e.absent) || 0), 0);
  const excused = attendanceSummary?.excused ?? 0;
  const unexcused = attendanceSummary?.unexcused ?? totalAbsFromMonthly;
  const late = attendanceSummary?.late ?? 0;

  const monthlyRowsHtml =
    monthlyEntries.length > 0
      ? monthlyEntries
          .map((e) => {
            const mName = KH_MONTHS[Number(e.month) - 1] || e.month;
            const gradeUpper = String(e.grade || '').toUpperCase();
            const remark =
              gradeUpper === 'A'
                ? 'ល្អប្រសើរ'
                : gradeUpper === 'B'
                ? 'ល្អណាស់'
                : gradeUpper === 'C'
                ? 'ល្អ'
                : gradeUpper === 'D' || gradeUpper === 'E'
                ? 'មធ្យម'
                : gradeUpper === 'F'
                ? 'ត្រូវខិតខំបន្ថែម'
                : '—';
            return `<tr>
              <td style="font-weight:700;">ខែ${escapeHtml(mName)}</td>
              <td style="text-align:center;font-weight:800;color:#1d4ed8;">${escapeHtml(e.grade || '—')}</td>
              <td style="text-align:center;">${toKhmerNum(Number(e.absent) || 0)} ដង</td>
              <td>${escapeHtml(remark)}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="4" style="text-align:center;color:#64748b;padding:12px;">មិនទាន់មានទិន្នន័យពិន្ទុប្រចាំខែទេ</td></tr>`;

  const discRowsHtml =
    disciplineRecords.length > 0
      ? disciplineRecords
          .slice(0, 8)
          .map(
            (d) => `<tr>
            <td style="text-align:center;">${escapeHtml(d.date)}</td>
            <td style="text-align:center;font-weight:700;color:${d.type === 'MERIT' ? '#047857' : '#be123c'};">${
              d.type === 'MERIT' ? 'លើកទឹកចិត្ត' : 'ណែនាំវិន័យ'
            }</td>
            <td>${escapeHtml(d.category)}</td>
            <td style="text-align:center;font-weight:700;">${d.points >= 0 ? `+${d.points}` : d.points}</td>
            <td>${escapeHtml(d.description || '—')}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="5" style="text-align:center;color:#64748b;padding:10px;">គ្មានកំណត់ត្រាវិន័យអវិជ្ជមាន — សីលធម៌ល្អ</td></tr>`;

  const photoHtml = student.profile?.photo
    ? `<img src="${escapeHtml(student.profile.photo)}" style="width:28mm;height:34mm;object-fit:cover;object-position:top;border:1.5px solid #1e3a8a;border-radius:4px;" />`
    : `<div style="width:28mm;height:34mm;border:1.5px solid #cbd5e1;border-radius:4px;display:flex;align-items:center;justify-content:center;font-size:10px;color:#64748b;">រូបថតសិស្ស</div>`;

  const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
    <title>សៀវភៅតាមដានការសិក្សា — ${escapeHtml(student.studentName)}</title>
    <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
    <style>
      @page { size: A4 portrait; margin: 12mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; margin: 0; font-size: 11px; }
      .header-row { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
      .center-title { text-align: center; margin: 8px 0 14px; }
      .center-title h1 { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 16px; color: #1e3a8a; margin: 0; }
      .center-title div { font-size: 11px; color: #475569; margin-top: 2px; }
      .profile-box { display: flex; gap: 14px; align-items: center; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; margin-bottom: 12px; }
      .info-grid { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 5px 12px; }
      .qr-box { text-align: center; flex-shrink: 0; }
      .qr-box img { width: 25mm; height: 25mm; border: 1px solid #cbd5e1; padding: 2px; background: #fff; border-radius: 4px; }
      .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
      .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px; text-align: center; background: #fff; }
      .kpi-lbl { font-size: 9.5px; color: #64748b; }
      .kpi-val { font-size: 14px; font-weight: 800; margin-top: 2px; }
      h3 { font-size: 12px; color: #1e3a8a; margin: 10px 0 5px; border-left: 3px solid #1e3a8a; padding-left: 6px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
      th, td { border: 1px solid #94a3b8; padding: 5px 6px; }
      th { background: #eff6ff; font-weight: 700; text-align: center; }
      .sig-row { display: flex; justify-content: space-between; margin-top: 20px; text-align: center; }
      .sig-col { width: 32%; }
    </style></head><body>
      <div class="header-row">
        <div>
          <div>${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
          <div style="font-weight:800;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)}</div>
        </div>
        <div style="text-align:center;font-weight:700;">
          <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        </div>
      </div>

      <div class="center-title">
        <h1>សៀវភៅតាមដានការសិក្សាសិស្ស (STUDENT REPORT CARD)</h1>
        <div>ឆ្នាំសិក្សា ${escapeHtml(academicYear)} ${periodLabel ? `• ${escapeHtml(periodLabel)}` : ''}</div>
      </div>

      <div class="profile-box">
        ${photoHtml}
        <div class="info-grid">
          <div>ឈ្មោះសិស្ស៖ <strong>${escapeHtml(student.studentName)}</strong></div>
          <div>អត្តលេខ៖ <strong style="font-family:monospace;">${escapeHtml(student.studentId || student.id)}</strong></div>
          <div>ភេទ៖ <strong>${escapeHtml(student.gender || '—')}</strong></div>
          <div>ថ្នាក់ទី៖ <strong>${escapeHtml(student.className)}</strong></div>
          <div>ថ្ងៃខែឆ្នាំកំណើត៖ <strong>${escapeHtml(student.dob || '—')}</strong></div>
          <div>ទូរសព្ទអាណាព្យាបាល៖ <strong>${escapeHtml(student.parentPhone || '—')}</strong></div>
        </div>
        <div class="qr-box">
          ${qrImg ? `<img src="${qrImg}" alt="Verify QR" />` : ''}
          <div style="font-size:8px;color:#475569;margin-top:2px;">ស្កែនផ្ទៀងផ្ទាត់ពិន្ទុ</div>
        </div>
      </div>

      <div class="kpi-row">
        <div class="kpi"><div class="kpi-lbl">ពិន្ទុសីលធម៌</div><div class="kpi-val" style="color:#047857;">${toKhmerNum(conductScore)} / ១០០</div></div>
        <div class="kpi"><div class="kpi-lbl">អវត្តមានមានច្បាប់</div><div class="kpi-val" style="color:#1d4ed8;">${toKhmerNum(excused)} ដង</div></div>
        <div class="kpi"><div class="kpi-lbl">អវត្តមានគ្មានច្បាប់</div><div class="kpi-val" style="color:#be123c;">${toKhmerNum(unexcused)} ដង</div></div>
        <div class="kpi"><div class="kpi-lbl">មកយឺត</div><div class="kpi-val" style="color:#b45309;">${toKhmerNum(late)} ដង</div></div>
      </div>

      <h3>១. លទ្ធផលសិក្សាប្រចាំខែ / ឆមាស</h3>
      <table>
        <thead>
          <tr><th>ខែ / វគ្គ</th><th style="width:90px;">និទ្ទេស</th><th style="width:100px;">អវត្តមាន</th><th>មតិយោបល់គ្រូ</th></tr>
        </thead>
        <tbody>${monthlyRowsHtml}</tbody>
      </table>

      <h3>២. កំណត់ត្រាសីលធម៌ ការលើកទឹកចិត្ត និងវិន័យ</h3>
      <table>
        <thead>
          <tr><th style="width:85px;">កាលបរិច្ឆេទ</th><th style="width:90px;">ប្រភេទ</th><th>ចំណុចសម្គាល់</th><th style="width:65px;">ពិន្ទុ</th><th>បរិយាយ</th></tr>
        </thead>
        <tbody>${discRowsHtml}</tbody>
      </table>

      <div class="sig-row">
        <div class="sig-col">
          <div>បានឃើញ និងឯកភាព</div>
          <div style="font-weight:700;margin-top:4px;">នាយកសាលា</div>
        </div>
        <div class="sig-col">
          <div>មតិ និងហត្ថលេខា</div>
          <div style="font-weight:700;margin-top:4px;">អាណាព្យាបាលសិស្ស</div>
        </div>
        <div class="sig-col">
          <div style="font-size:10px;">${escapeHtml(dt.solarLine || '')}</div>
          <div style="font-weight:700;margin-top:4px;">គ្រូបន្ទុកថ្នាក់</div>
          ${homeroomTeacherName ? `<div style="margin-top:34px;font-weight:700;">${escapeHtml(homeroomTeacherName)}</div>` : ''}
        </div>
      </div>
    </body></html>`;
  await printHtmlDoc(htmlDoc);
}

// ============================================================================
// MAIN HOMEROOM DISCIPLINE, MERIT, HONOR CERTIFICATES & REPORT CARD PANEL
// ============================================================================
const MERIT_PRESETS = ['សិស្សពូកែប្រចាំខែ', 'វត្តមានល្អឥតខ្ចោះ', 'ជួយការងារសាលា/ថ្នាក់រៀន', 'សីលធម៌ និងឥរិយាបថល្អ', 'ស្នាដៃកីឡា/សិល្បៈ'];
const DISCIPLINE_PRESETS = ['អវត្តមានគ្មានច្បាប់', 'មករៀនយឺតញឹកញាប់', 'មិនគោរពឯកសណ្ឋានសាលា', 'រំខានម៉ោងសិក្សា', 'មិនធ្វើកិច្ចការផ្ទះ'];

export function HomeroomDisciplineAndCertsPanel({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  selectedClass,
  onChangeClass,
  monthlyEntries,
  examSheets,
  dailyAttendance,
}: {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
  monthlyEntries: StudentMonthlyEntry[];
  examSheets: HomeroomExamSheet[];
  dailyAttendance: StudentDailyAttendanceRecord[];
}) {
  const { notify, confirmAction } = useUi();
  const activeClass = selectedClass && selectedClass !== 'ALL' ? selectedClass : classes[0] || '';

  const [records, setRecords] = useState<StudentDisciplineRecord[]>([]);
  const [classChats, setClassChats] = useState<Record<string, string>>({});
  const [chatIdDraft, setChatIdDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Add Discipline/Merit Form
  const [studentId, setStudentId] = useState('');
  const [entryType, setEntryType] = useState<'MERIT' | 'DISCIPLINE'>('MERIT');
  const [category, setCategory] = useState(MERIT_PRESETS[0]);
  const [points, setPoints] = useState(5);
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(getTodayYMDLocal());
  const [sendTelegram, setSendTelegram] = useState(false);

  // Honor Certificate Period Selector
  const [selectedExamKey, setSelectedExamKey] = useState('');
  const [certPeriodTitle, setCertPeriodTitle] = useState(`ប្រចាំខែ${KH_MONTHS[new Date().getMonth()]}`);

  const classStudents = useMemo(() => {
    if (!activeClass) return [];
    const norm = normalizeClassCode(activeClass);
    return students
      .filter((s) => normalizeClassCode(s.className) === norm)
      .sort((a, b) => a.studentName.localeCompare(b.studentName, 'km'));
  }, [students, activeClass]);

  const loadDiscipline = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        success: boolean;
        records?: StudentDisciplineRecord[];
        classTelegramChats?: Record<string, string>;
      }>(`/api/discipline?className=${encodeURIComponent(activeClass || 'ALL')}`);
      if (res.success) {
        setRecords(res.records || []);
        setClassChats(res.classTelegramChats || {});
      }
    } finally {
      setLoading(false);
    }
  }, [activeClass]);

  useEffect(() => {
    loadDiscipline();
  }, [loadDiscipline]);

  useEffect(() => {
    setChatIdDraft(classChats[activeClass.toUpperCase()] || '');
  }, [activeClass, classChats]);

  const handleSaveClassChatId = async () => {
    if (!activeClass) return;
    const res = await apiPost<{ success: boolean; classTelegramChats?: Record<string, string>; message?: string }>(
      '/api/homeroom/class-telegram',
      { className: activeClass, chatId: chatIdDraft.trim() }
    );
    if (res.success) {
      if (res.classTelegramChats) setClassChats(res.classTelegramChats);
      notify(res.message || 'បានរក្សាទុក Telegram Chat ID ថ្នាក់ជោគជ័យ!', 'success');
    } else {
      notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
    }
  };

  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = classStudents.find((s) => s.id === studentId || s.studentId === studentId);
    if (!stu) {
      notify('សូមជ្រើសរើសឈ្មោះសិស្សជាមុនសិន!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; record?: StudentDisciplineRecord; message?: string }>(
        '/api/discipline',
        {
          studentId: stu.studentId || stu.id,
          studentCode: stu.studentId || stu.id,
          studentName: stu.studentName,
          className: activeClass,
          academicYear,
          date,
          type: entryType,
          category,
          points: entryType === 'DISCIPLINE' ? -Math.abs(points) : Math.abs(points),
          description,
          recordedBy: user.nameKh,
          sendTelegram,
          chatId: chatIdDraft.trim(),
        }
      );
      if (res.success) {
        setDescription('');
        await loadDiscipline();
        notify(res.message || 'បានកត់ត្រាជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRecord = async (rec: StudentDisciplineRecord) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបកំណត់ត្រារបស់ ${rec.studentName} មែនទេ?`,
      'លុបកំណត់ត្រាសីលធម៌/វិន័យ',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; message?: string }>(
      `/api/discipline/${encodeURIComponent(rec.id)}`
    );
    if (res.success) {
      await loadDiscipline();
      notify(res.message || 'បានលុបជោគជ័យ!', 'success');
    }
  };

  const formatExamPeriodLabel = (periodKey: string): string => {
    if (periodKey === 'SEM1_EXAM') return 'ប្រឡងឆមាសទី១';
    if (periodKey === 'SEM2_EXAM') return 'ប្រឡងឆមាសទី២';
    const mMatch = periodKey.match(/^M(\d+)$/i);
    if (mMatch) {
      const mIdx = Number(mMatch[1]) - 1;
      return `ប្រចាំខែ${KH_MONTHS[mIdx] || mMatch[1]}`;
    }
    return periodKey || certPeriodTitle;
  };

  // Compute Top 1–5 Ranked Students from examSheets for selected class
  const classExamSheets = useMemo(() => {
    const norm = normalizeClassCode(activeClass);
    return examSheets.filter((sh) => normalizeClassCode(sh.className) === norm);
  }, [examSheets, activeClass]);

  const activeExamSheet = useMemo(() => {
    if (selectedExamKey) {
      return classExamSheets.find((s) => `${s.periodKey}|${s.id}` === selectedExamKey) || classExamSheets[0];
    }
    return classExamSheets[0];
  }, [classExamSheets, selectedExamKey]);

  const top5Students = useMemo(() => {
    if (activeExamSheet && activeExamSheet.rows) {
      const rowValues = Object.values(activeExamSheet.rows);
      const ranked = classStudents
        .map((stu) => {
          const matchedRow =
            activeExamSheet.rows[stu.studentId || ''] ||
            activeExamSheet.rows[stu.id] ||
            activeExamSheet.rows[stu.studentName] ||
            rowValues.find(
              (r) =>
                (stu.studentId && r.studentId === stu.studentId) ||
                r.studentName.trim() === stu.studentName.trim()
            );
          const scoreMap = matchedRow?.scores || {};
          const vals = Object.values(scoreMap).filter(
            (v): v is number => typeof v === 'number' && !Number.isNaN(v)
          );
          const total = vals.reduce((a, b) => a + b, 0);
          const divisor = Number(activeExamSheet.divisor) > 0 ? Number(activeExamSheet.divisor) : vals.length || 1;
          const avg = vals.length > 0 ? total / divisor : 0;
          return { student: stu, total, avg, count: vals.length };
        })
        .filter((x) => x.count > 0)
        .sort((a, b) => b.total - a.total);
      if (ranked.length > 0) {
        return ranked.slice(0, 5).map((r, idx) => ({
          rank: idx + 1,
          student: r.student,
          avg: r.avg,
          total: r.total,
        }));
      }
    }
    // Fallback: rank by conduct score + A/B monthly grade
    const gradeVal: Record<string, number> = { A: 6, B: 5, C: 4, D: 3, E: 2, F: 1 };
    return classStudents
      .map((stu) => {
        const mList = monthlyEntries.filter(
          (m) =>
            normalizeClassCode(m.className) === normalizeClassCode(activeClass) &&
            m.studentName.trim() === stu.studentName.trim()
        );
        const bestGradeScore = mList.reduce((mx, m) => Math.max(mx, gradeVal[String(m.grade || '').toUpperCase()] || 0), 0);
        const condPts = records
          .filter((r) => r.studentName.trim() === stu.studentName.trim())
          .reduce((s, r) => s + r.points, 100);
        return { student: stu, score: bestGradeScore * 100 + condPts, avg: 0, total: 0 };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((r, idx) => ({
        rank: idx + 1,
        student: r.student,
        avg: r.avg,
        total: r.total,
      }));
  }, [activeExamSheet, classStudents, monthlyEntries, activeClass, records]);

  const handlePrintCertificates = async (
    list: Array<{ rank: number; student: StudentRecord; avg: number }>
  ) => {
    if (list.length === 0) {
      notify('មិនទាន់មានទិន្នន័យសិស្សសម្រាប់បង្កើតប័ណ្ណសរសើរទេ!', 'warning');
      return;
    }
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const periodText = activeExamSheet ? formatExamPeriodLabel(activeExamSheet.periodKey) : certPeriodTitle;
    const pages = list
      .map(
        ({ rank, student }) => `
      <div class="cert-page">
        <div class="cert-outer">
          <div class="cert-inner">
            <div class="top-kh">
              <div class="king">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div class="motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            </div>
            <div class="school-left">
              <div>${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
              <div style="font-weight:800;">${escapeHtml(orgInfo.orgName)}</div>
            </div>
            <div class="cert-title">ប័ណ្ណសរសើរ</div>
            <div class="cert-sub">នាយក ${escapeHtml(orgInfo.orgName)} សូមសរសើរ និងកោតសរសើរដល់</div>
            <div class="student-name">${escapeHtml(student.studentName)}</div>
            <div class="cert-body">
              ភេទ <strong>${escapeHtml(student.gender || '—')}</strong> • សិស្សថ្នាក់ទី <strong>${escapeHtml(
          student.className
        )}</strong><br/>
              ដែលបានខិតខំប្រឹងប្រែងរៀនសូត្រ រហូតទទួលបាន<br/>
              <span class="rank-pill">ចំណាត់ថ្នាក់លេខ ${toKhmerNum(rank)}</span><br/>
              ${escapeHtml(periodText)} • ឆ្នាំសិក្សា ${escapeHtml(academicYear)}
            </div>
            <div class="sig-row">
              <div class="sig-box">
                <div>គ្រូបន្ទុកថ្នាក់</div>
                <div style="margin-top:42px;font-weight:700;">${escapeHtml(user.nameKh)}</div>
              </div>
              <div class="sig-box">
                <div style="font-size:11px;">${escapeHtml(dt.lunarLine || '')}</div>
                <div style="font-size:11px;">${escapeHtml(dt.solarLine || '')}</div>
                <div style="font-weight:800;margin-top:6px;">នាយកសាលា</div>
              </div>
            </div>
          </div>
        </div>
      </div>`
      )
      .join('');

    const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
      <title>ប័ណ្ណសរសើរសិស្សពូកែ លេខ ១–៥</title>
      <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4 landscape; margin: 10mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; }
        .cert-page { width: 277mm; height: 190mm; page-break-after: always; break-after: page; display: flex; }
        .cert-page:last-child { page-break-after: auto; break-after: auto; }
        .cert-outer { flex: 1; border: 6px solid #b45309; padding: 5px; background: #fffbeb; display: flex; }
        .cert-inner { flex: 1; border: 2px solid #1e3a8a; background: #ffffff; padding: 14mm 18mm; position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; }
        .top-kh { margin-bottom: 4px; font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
        .king { font-size: 16px; color: #1e3a8a; }
        .motto { font-size: 13px; color: #b45309; }
        .school-left { position: absolute; left: 16mm; top: 14mm; text-align: left; font-size: 11px; color: #1e3a8a; }
        .cert-title { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 30px; color: #b45309; margin: 14px 0 6px; letter-spacing: 2px; }
        .cert-sub { font-size: 14px; color: #334155; }
        .student-name { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 24px; color: #1e3a8a; margin: 10px 0 8px; border-bottom: 2px dotted #f59e0b; padding: 0 24px 4px; }
        .cert-body { font-size: 15px; line-height: 2; color: #1e293b; }
        .rank-pill { display: inline-block; background: linear-gradient(135deg, #f59e0b, #d97706); color: #fff; font-weight: 900; font-size: 18px; padding: 4px 24px; border-radius: 999px; margin: 6px 0; }
        .sig-row { margin-top: auto; width: 100%; display: flex; justify-content: space-between; padding: 0 12mm; font-size: 13px; }
        .sig-box { text-align: center; min-width: 200px; }
      </style></head><body>${pages}</body></html>`;
    await printHtmlDoc(htmlDoc);
  };

  const handlePrintReportCardForStudent = async (stu: StudentRecord) => {
    const stuMonthly = monthlyEntries.filter(
      (m) =>
        normalizeClassCode(m.className) === normalizeClassCode(stu.className) &&
        m.studentName.trim() === stu.studentName.trim()
    );
    const stuDisc = records.filter((r) => r.studentName.trim() === stu.studentName.trim());
    const stuDaily = dailyAttendance.filter(
      (a) =>
        normalizeClassCode(a.className) === normalizeClassCode(stu.className) &&
        a.studentName.trim() === stu.studentName.trim()
    );
    const attSum = {
      excused: stuDaily.filter((a) => a.status === 'EXCUSED').length,
      unexcused: stuDaily.filter((a) => a.status === 'UNEXCUSED').length,
      late: stuDaily.filter((a) => a.status === 'LATE').length,
    };
    await printStudentReportCardPdf({
      student: stu,
      orgInfo,
      academicYear,
      periodLabel: activeExamSheet ? formatExamPeriodLabel(activeExamSheet.periodKey) : certPeriodTitle,
      monthlyEntries: stuMonthly,
      disciplineRecords: stuDisc,
      attendanceSummary: attSum,
      homeroomTeacherName: user.nameKh,
    });
  };

  return (
    <div className="space-y-5">
      {/* Top Class Picker & Class Telegram Group Config */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-bold text-slate-700">ជ្រើសរើសថ្នាក់៖</label>
          <select
            value={activeClass}
            onChange={(e) => onChangeClass(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
          >
            {classes.map((c) => (
              <option key={c} value={c}>
                ថ្នាក់ទី {c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={chatIdDraft}
            onChange={(e) => setChatIdDraft(e.target.value)}
            placeholder="Telegram Chat ID ក្រុមអាណាព្យាបាលថ្នាក់ (ស្រេចចិត្ត)"
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-mono w-64"
          />
          <button
            type="button"
            onClick={handleSaveClassChatId}
            className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
          >
            រក្សាទុក Chat ID
          </button>
        </div>
      </div>

      {/* Section 1: Auto Top 1-5 Honor Certificates & Student Report Card PDF */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-amber-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-sm text-amber-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-600" />
                <span>ប័ណ្ណសរសើរសិស្សចំណាត់ថ្នាក់លេខ ១–៥ (PDF ស្វ័យប្រវត្តិ)</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                បង្កើតលិខិតសរសើរប្រចាំខែ ឬឆមាសដោយស្វ័យប្រវត្តិសម្រាប់សិស្សជាប់លេខ ១ ដល់ ៥
              </p>
            </div>
            <button
              type="button"
              onClick={() => handlePrintCertificates(top5Students)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>បោះពុម្ពទាំង ៥ សន្លឹក</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {classExamSheets.length > 0 ? (
              <select
                value={selectedExamKey}
                onChange={(e) => setSelectedExamKey(e.target.value)}
                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
              >
                {classExamSheets.map((sh) => (
                  <option key={sh.id} value={`${sh.periodKey}|${sh.id}`}>
                    {formatExamPeriodLabel(sh.periodKey)} ({sh.className})
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={certPeriodTitle}
                onChange={(e) => setCertPeriodTitle(e.target.value)}
                placeholder="ឧ. ប្រចាំខែមករា / ឆមាសទី១"
                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
              />
            )}
          </div>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {top5Students.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">មិនទាន់មានទិន្នន័យសិស្សក្នុងថ្នាក់នេះទេ</div>
            ) : (
              top5Students.map((item) => (
                <div key={item.student.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-800 font-extrabold flex items-center justify-center shrink-0">
                      {toKhmerNum(item.rank)}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{item.student.studentName}</div>
                      {item.avg > 0 && (
                        <div className="text-[10px] text-slate-500">មធ្យមភាគ៖ {item.avg.toFixed(2)}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePrintCertificates([item])}
                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold shrink-0"
                  >
                    ប័ណ្ណសរសើរ
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Section 2: Student Report Card PDF Generator */}
        <div className="bg-white rounded-2xl border border-blue-200 p-4 space-y-3">
          <div>
            <h3 className="font-extrabold text-sm text-blue-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-700" />
              <span>សៀវភៅតាមដានការសិក្សាសិស្ស (PDF Report Card + QR)</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              បោះពុម្ព/ទាញយកសៀវភៅតាមដានការសិក្សាប្រចាំខែ/ឆមាស ភ្ជាប់ QR Code ឱ្យអាណាព្យាបាលស្កែនផ្ទៀងផ្ទាត់
            </p>
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {classStudents.map((stu, idx) => (
              <div key={stu.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50">
                <div className="min-w-0">
                  <span className="text-slate-400 mr-2">{toKhmerNum(idx + 1)}.</span>
                  <span className="font-bold text-slate-900">{stu.studentName}</span>
                  <span className="text-[10px] text-slate-400 ml-2 font-mono">{stu.studentId}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrintReportCardForStudent(stu)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-[11px] font-bold shrink-0"
                >
                  <Printer className="w-3 h-3" />
                  <span>Report Card PDF</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Section 3: Discipline & Merit Recording Form */}
      <form
        onSubmit={handleAddRecord}
        className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-3"
      >
        <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-600" />
          <span>កត់ត្រាសីលធម៌ ការលើកទឹកចិត្ត និងវិន័យសិស្ស</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ឈ្មោះសិស្ស *</label>
            <select
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              required
            >
              <option value="">-- ជ្រើសរើសសិស្ស --</option>
              {classStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.studentName} ({s.studentId || s.gender})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ប្រភេទកំណត់ត្រា</label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEntryType('MERIT');
                  setCategory(MERIT_PRESETS[0]);
                  setPoints(5);
                }}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  entryType === 'MERIT'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                + លើកទឹកចិត្ត
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryType('DISCIPLINE');
                  setCategory(DISCIPLINE_PRESETS[0]);
                  setPoints(5);
                }}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  entryType === 'DISCIPLINE'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                - ណែនាំវិន័យ
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ចំណុចសម្គាល់ *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            >
              {(entryType === 'MERIT' ? MERIT_PRESETS : DISCIPLINE_PRESETS).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ពិន្ទុ</label>
              <input
                type="number"
                min={1}
                max={30}
                value={points}
                onChange={(e) => setPoints(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">កាលបរិច្ឆេទ</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-2 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="បរិយាយលម្អិត (ស្រេចចិត្ត)..."
            className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-300 text-xs"
          />
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-sky-700 cursor-pointer">
            <input
              type="checkbox"
              checked={sendTelegram}
              onChange={(e) => setSendTelegram(e.target.checked)}
              className="w-4 h-4 accent-sky-600"
            />
            <Send className="w-3.5 h-3.5" />
            <span>ផ្ញើជូនដំណឹង Telegram ដល់អាណាព្យាបាល</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>រក្សាទុកកំណត់ត្រា</span>
          </button>
        </div>
      </form>

      {/* Section 4: Discipline & Merit History Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-extrabold text-xs text-slate-800 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-blue-700" />
            <span>ប្រវត្តិកំណត់ត្រាសីលធម៌ & វិន័យ ({toKhmerNum(records.length)})</span>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="px-3 py-2 text-left">កាលបរិច្ឆេទ</th>
                <th className="px-3 py-2 text-left">សិស្ស</th>
                <th className="px-3 py-2 text-center">ប្រភេទ</th>
                <th className="px-3 py-2 text-left">ចំណុចសម្គាល់</th>
                <th className="px-3 py-2 text-center">ពិន្ទុ</th>
                <th className="px-3 py-2 text-left">បរិយាយ</th>
                <th className="px-3 py-2 text-center">លុប</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    មិនទាន់មានកំណត់ត្រាសីលធម៌/វិន័យសម្រាប់ថ្នាក់នេះទេ។
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2 font-mono">{r.date}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{r.studentName}</td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          r.type === 'MERIT'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {r.type === 'MERIT' ? 'លើកទឹកចិត្ត' : 'ណែនាំវិន័យ'}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-semibold">{r.category}</td>
                    <td
                      className={`px-3 py-2 text-center font-extrabold ${
                        r.points >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {r.points >= 0 ? `+${toKhmerNum(r.points)}` : toKhmerNum(r.points)}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{r.description || '—'}</td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteRecord(r)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
