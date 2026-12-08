import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Trash2,
  FileSpreadsheet,
  FileText,
  CalendarDays,
  Plus,
  Clock,
  Save,
  Search,
  Edit2,
  ClipboardList,
  BookOpenCheck,
  MapPin,
  ChevronDown,
  ChevronUp,
  X,
  RotateCcw,
  Users,
  Table2,
} from 'lucide-react';
import type {
  AppSettings,
  AttendanceRecord,
  Employee,
  LeaveRecord,
  MeetingAgendaMinutes,
  MeetingMinutesRecord,
  MeetingRecord,
  MissionRecord,
  OrgInfo,
  StandaloneAttendanceDoc,
  StandaloneMinutesDoc,
  UsageLogRecord,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import {
  exportAoAToExcel,
  exportElementToPdf,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { clearAutoLogoutSuspension, suspendAutoLogout } from '../utils/sessionGuard';
import { useUi } from './UiFeedback';
import { SchoolLocationMap } from './SchoolLocationMap';
import { ExportActionBar } from './ExportActionBar';
import { KhmerDateInput } from './KhmerDateInput';
import {
  StaffSignatureBlock,
  findEmployeeSignatureUrl,
  resolveSafeSignatureSrc,
} from './StaffSignatureBlock';
import { confirmReplaceOnImport } from '../utils/exportClear';

/* ===================== USAGE TRACKING (v6 Admin Only) ===================== */
export function UsageTrackingView({ staffList }: { staffList: Employee[] }) {
  const { notify, confirmAction } = useUi();
  const [logs, setLogs] = useState<UsageLogRecord[]>([]);
  const [userFilter, setUserFilter] = useState('ALL');
  const [searchQ, setSearchQ] = useState('');
  const pdfRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await apiGet<{ success: boolean; logs: UsageLogRecord[] }>('/api/usage-logs');
    if (res.success) setLogs(res.logs || []);
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return logs.filter((l) => {
      if (userFilter !== 'ALL' && l.userName !== userFilter) return false;
      if (q) {
        const hay = `${l.userName} ${l.feature} ${l.action} ${l.locationText} ${l.deviceInfo}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, userFilter, searchQ]);

  const handleClear = async () => {
    const ok = await confirmAction('តើ Admin ពិតជាចង់សម្អាតកំណត់ត្រាតាមដានការប្រើប្រាស់ទាំងអស់មែនទេ?');
    if (!ok) return;
    await apiDelete('/api/usage-logs');
    notify('បានសម្អាតកំណត់ត្រា!', 'success');
    load();
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="font-muol text-sm md:text-base text-slate-900 flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-700" />
            <span>តាមដានការប្រើប្រាស់ប្រព័ន្ធ (Admin)</span>
          </h2>
          <p className="text-xs text-slate-500">
            កត់ត្រាការចូលប្រើប្រាស់របស់គណនីនីមួយៗ ម៉ោងប្រើប្រាស់ មុខងារ ទីតាំង និងឧបករណ៍
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="ស្វែងរកមុខងារ ឧបករណ៍..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 w-44"
            />
          </div>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            <option value="ALL">គ្រប់គណនី ({toKhmerNum(logs.length)})</option>
            <option value="Admin">Admin</option>
            {staffList.map((s) => (
              <option key={s.id} value={s.nameKh}>
                {s.nameKh}
              </option>
            ))}
          </select>
          <ExportActionBar
            onExportExcel={() => {
              const rows = filtered.map((l, i) => ({
                'ល.រ': i + 1,
                ម៉ោងប្រើប្រាស់: l.timestamp,
                គណនី: l.userName,
                តួនាទី: l.userRole,
                មុខងារដែលប្រើប្រាស់: l.feature,
                សកម្មភាព: l.action,
                ទីតាំង: l.locationText,
                ឧបករណ៍ប្រើប្រាស់: `${l.deviceInfo} ${l.screenSize ? `(${l.screenSize})` : ''}`,
              }));
              exportObjectsToExcel(rows, 'UsageLogs', `តាមដានការប្រើប្រាស់_${getTodayYMDLocal()}.xlsx`);
            }}
            printRef={pdfRef}
            fileName={`តាមដានការប្រើប្រាស់_${getTodayYMDLocal()}`}
            orientation="landscape"
            shareTitle="តាមដានការប្រើប្រាស់ប្រព័ន្ធ — វិទ្យាល័យ ស្រែណូយ"
            shareText={`កំណត់ត្រាសរុប ${filtered.length} ដង`}
            clearModuleKey="usage_logs"
            clearModuleLabel="កំណត់ត្រាតាមដានការប្រើប្រាស់ប្រព័ន្ធ"
            clearAuth={{ isAdmin: true, canManage: true }}
            canClearOnExport
            onAfterClear={load}
            compact
          />
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-50 text-red-700 border border-red-200 font-bold"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>សម្អាត</span>
          </button>
        </div>
      </div>

      <div ref={pdfRef} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="official-table">
          <thead>
            <tr>
              <th className="w-10">ល.រ</th>
              <th>ម៉ោងនៃការប្រើប្រាស់</th>
              <th>គណនី / តួនាទី</th>
              <th>មុខងារដែលប្រើប្រាស់</th>
              <th>សកម្មភាព</th>
              <th>ទីតាំង (GPS)</th>
              <th>ឧបករណ៍ប្រើប្រាស់</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center py-6 text-slate-400">
                  មិនទាន់មានកំណត់ត្រាប្រើប្រាស់ទេ
                </td>
              </tr>
            ) : (
              filtered.map((l, idx) => (
                <tr key={l.id}>
                  <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                  <td className="font-mono-num whitespace-nowrap text-center">{l.timestamp}</td>
                  <td className="whitespace-nowrap">
                    <div className="font-bold text-slate-900">{l.userName}</div>
                    <div className="text-[11px] text-slate-500">{l.userRole}</div>
                  </td>
                  <td className="font-bold text-blue-800 whitespace-nowrap">{l.feature}</td>
                  <td className="text-slate-700">{l.action}</td>
                  <td className="font-mono-num text-[11px] text-slate-600 whitespace-nowrap">
                    {l.locationText}
                  </td>
                  <td className="text-[11px] text-slate-700 whitespace-nowrap">
                    {l.deviceInfo} {l.screenSize ? `(${l.screenSize})` : ''}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface MeetingAttSheetRow {
  no: number;
  nameKh: string;
  gender: string;
  duty: string;
  phone: string;
  inTime: string;
  outTime: string;
  present: boolean;
}

function escapeMeetingHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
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

async function printHtmlViaHiddenIframe(htmlDoc: string): Promise<void> {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '297mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win?.document;
  if (!doc || !win) {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(htmlDoc);
  doc.close();

  try {
    if ('fonts' in doc) {
      await Promise.race([
        doc.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 800)),
      ]);
    }
  } catch {
    // ignore font readiness error
  }
  await new Promise((resolve) => setTimeout(resolve, 200));

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearAutoLogoutSuspension(450);
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  };

  suspendAutoLogout(90_000);
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, 12000);
  win.focus();
  win.print();
}

async function printMeetingAttendanceA4({
  title,
  date,
  shift,
  locName,
  chairPerson,
  recorder,
  orgInfo,
  rows,
  showName = true,
  showGender = true,
  showDuty = true,
  showPhone = true,
  showAttTime = true,
  showSignCol = true,
  tableOnly = false,
  recorderFallback,
}: {
  title: string;
  date: string;
  shift: string;
  locName?: string;
  chairPerson?: string;
  recorder?: string;
  orgInfo: OrgInfo;
  rows: MeetingAttSheetRow[];
  showName?: boolean;
  showGender?: boolean;
  showDuty?: boolean;
  showPhone?: boolean;
  showAttTime?: boolean;
  showSignCol?: boolean;
  tableOnly?: boolean;
  recorderFallback: string;
}): Promise<void> {
  const attDates = getKhmerFormattedDates(date || undefined, orgInfo.placeShort);
  const staffCount = rows.filter((r) => Boolean(r.nameKh)).length;
  const presentCount = rows.filter((r) => r.present).length;
  const orgParentLine = [orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ');

  const tableRowsHtml = rows
    .map(
      (r) => `
        <tr>
          <td class="c-num">${escapeMeetingHtml(toKhmerNum(r.no))}</td>
          ${showName ? `<td class="c-name">${escapeMeetingHtml(r.nameKh)}</td>` : ''}
          ${showGender ? `<td class="c-center">${escapeMeetingHtml(r.gender)}</td>` : ''}
          ${showDuty ? `<td class="c-left">${escapeMeetingHtml(r.duty)}</td>` : ''}
          ${showPhone ? `<td class="c-phone">${escapeMeetingHtml(r.phone)}</td>` : ''}
          ${
            showAttTime
              ? `<td class="c-time-in">${escapeMeetingHtml(r.inTime)}</td>
                 <td class="c-time-out">${escapeMeetingHtml(r.outTime)}</td>`
              : ''
          }
          ${showSignCol ? `<td class="c-center">${r.present ? '✓ វត្តមាន' : ''}</td>` : ''}
        </tr>`
    )
    .join('');

  const headerAndTitleHtml = tableOnly
    ? ''
    : `
  <div class="kingdom font-muol">
    <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
    <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    <div class="divider">──────❖──────</div>
  </div>
  <div class="meta-row">
    <div class="org-col">
      ${orgParentLine ? `<div>${escapeMeetingHtml(orgParentLine)}</div>` : ''}
      <div>${escapeMeetingHtml(orgInfo.orgName)}</div>
    </div>
    <div class="meeting-col">
      <div>ថ្ងៃទី <span class="font-mono-num" style="font-weight:700">${escapeMeetingHtml(date)}</span> (${escapeMeetingHtml(shift)})</div>
      <div>ទីកន្លែង៖ ${escapeMeetingHtml(locName || '-')}</div>
      ${chairPerson ? `<div>អធិបតី៖ ${escapeMeetingHtml(chairPerson)}</div>` : ''}
    </div>
  </div>
  <div class="title-block">
    <div class="title-main font-muol">បញ្ជីវត្តមាន</div>
    ${title ? `<div class="title-sub">${escapeMeetingHtml(title)}</div>` : ''}
  </div>`;

  const footerHtml = tableOnly
    ? ''
    : `
  <div class="summary-line">
    សរុបបុគ្គលិកក្នុងបញ្ជី៖ ${escapeMeetingHtml(toKhmerNum(staffCount))} នាក់ · មានវត្តមាន៖ ${escapeMeetingHtml(toKhmerNum(presentCount))} នាក់
  </div>
  <div class="sign-grid">
    <div>
      <div style="font-weight:700">បានឃើញ និងឯកភាព</div>
      <div style="font-weight:700;margin-top:3px">នាយកសាលា</div>
      <div class="sign-gap-left"></div>
      <div style="font-weight:700">${escapeMeetingHtml(chairPerson || '')}</div>
    </div>
    <div>
      <div>${escapeMeetingHtml(attDates.lunarLine)}</div>
      <div>${escapeMeetingHtml(attDates.solarLine)}</div>
      <div style="font-weight:700;margin-top:3px">អ្នកធ្វើតារាង</div>
      <div class="sign-gap-right"></div>
      <div style="font-weight:700">${escapeMeetingHtml(recorder || recorderFallback)}</div>
    </div>
  </div>`;

  const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>${escapeMeetingHtml(title || `តារាងវត្តមាន_${date}`)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Khmer OS Siemreap', 'Siemreap', system-ui, sans-serif;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .font-muol { font-family: 'Khmer OS Muol Light', 'Moul', serif; }
    .font-mono-num {
      font-family: 'JetBrains Mono', 'Khmer OS Siemreap', 'Siemreap', monospace;
      font-variant-numeric: tabular-nums;
    }
    .kingdom { text-align: center; font-size: 13px; line-height: 1.6; }
    .divider {
      font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif;
      font-size: 11px;
      letter-spacing: 0.14em;
      color: #334155;
      margin-top: 2px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-top: 8px;
      font-size: 11px;
    }
    .org-col { font-weight: 700; }
    .meeting-col { text-align: right; }
    .title-block { text-align: center; margin: 10px 0 8px; }
    .title-main { font-size: 14px; }
    .title-sub { font-size: 12px; font-weight: 700; margin-top: 3px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td { border: 1px solid #334155; padding: 5px 6px; vertical-align: middle; }
    th { background: #f1f5f9; color: #0f172a; font-weight: 700; text-align: center; }
    .c-num { width: 34px; text-align: center; font-variant-numeric: tabular-nums; }
    .c-name { text-align: left; font-weight: 700; white-space: nowrap; }
    .c-center { text-align: center; }
    .c-left { text-align: left; }
    .c-phone {
      width: 100px;
      text-align: center;
      white-space: nowrap;
      font-family: 'JetBrains Mono', 'Khmer OS Siemreap', 'Siemreap', monospace;
      font-variant-numeric: tabular-nums;
    }
    .c-time-in {
      width: 68px;
      text-align: center;
      font-weight: 700;
      color: #047857;
      font-family: 'JetBrains Mono', 'Khmer OS Siemreap', 'Siemreap', monospace;
      font-variant-numeric: tabular-nums;
    }
    .c-time-out {
      width: 68px;
      text-align: center;
      font-weight: 700;
      color: #c2410c;
      font-family: 'JetBrains Mono', 'Khmer OS Siemreap', 'Siemreap', monospace;
      font-variant-numeric: tabular-nums;
    }
    .summary-line { margin-top: 8px; font-size: 11px; color: #334155; font-weight: 600; }
    .sign-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 18px;
      text-align: center;
      font-size: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sign-gap-left { height: 52px; }
    .sign-gap-right { height: 38px; }
  </style>
</head>
<body>
  ${headerAndTitleHtml}
  <table>
    <thead>
      <tr>
        <th style="width:36px">ល.រ</th>
        ${showName ? '<th>គោត្តនាម និងនាម</th>' : ''}
        ${showGender ? '<th style="width:44px">ភេទ</th>' : ''}
        ${showDuty ? '<th>តួនាទី</th>' : ''}
        ${showPhone ? '<th style="width:100px">លេខទូរសព្ទ</th>' : ''}
        ${showAttTime ? '<th style="width:68px">ម៉ោងចូល</th><th style="width:68px">ម៉ោងចេញ</th>' : ''}
        ${showSignCol ? '<th style="width:96px">ហត្ថលេខា</th>' : ''}
      </tr>
    </thead>
    <tbody>
      ${tableRowsHtml}
    </tbody>
  </table>
  ${footerHtml}
</body>
</html>`;

  await printHtmlViaHiddenIframe(htmlDoc);
}

async function printMeetingMinutesA4({
  title,
  date,
  locName,
  chairPerson,
  recorder,
  openingTime,
  closingTime,
  attendeeSummary,
  agendaNotes,
  conclusion,
  chairTitle,
  recorderTitle,
  lunarDate,
  signDate,
  orgInfo,
  chairSignatureUrl,
  recorderSignatureUrl,
}: {
  title: string;
  date: string;
  locName: string;
  chairPerson: string;
  recorder: string;
  openingTime: string;
  closingTime: string;
  attendeeSummary: string;
  agendaNotes: MeetingAgendaMinutes[];
  conclusion: string;
  chairTitle: string;
  recorderTitle: string;
  lunarDate: string;
  signDate: string;
  orgInfo: OrgInfo;
  chairSignatureUrl?: string;
  recorderSignatureUrl?: string;
}): Promise<void> {
  const orgParentLine = [orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ');
  const agendaHtml = agendaNotes
    .map(
      (ag, idx) => `
      <div class="ag-item">
        <div class="ag-title">- របៀបវារៈទី ${escapeMeetingHtml(toKhmerNum(idx + 1))}៖ ${escapeMeetingHtml(ag.item)}</div>
        ${ag.discussion ? `<div class="ag-sub"><b>ការពិភាក្សា៖</b> ${escapeMeetingHtml(ag.discussion).replace(/\n/g, '<br/>')}</div>` : ''}
        ${ag.resolution ? `<div class="ag-sub"><b>សេចក្ដីសម្រេច៖</b> ${escapeMeetingHtml(ag.resolution).replace(/\n/g, '<br/>')}</div>` : ''}
      </div>`
    )
    .join('');

  const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>${escapeMeetingHtml(`កំណត់ហេតុ_${date}`)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Khmer OS Siemreap', 'Siemreap', system-ui, sans-serif;
      font-size: 12px;
      line-height: 1.65;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .font-muol { font-family: 'Khmer OS Muol Light', 'Moul', serif; }
    .kingdom { text-align: center; font-size: 13px; line-height: 1.65; }
    .divider {
      font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif;
      font-size: 11px;
      letter-spacing: 0.14em;
      color: #334155;
      margin-top: 2px;
    }
    .org-block { font-weight: 700; margin-top: 8px; }
    .title-block { text-align: center; margin: 12px 0; }
    .title-main { font-size: 14px; }
    .title-sub { font-size: 12.5px; font-weight: 700; margin-top: 4px; }
    .section-head { font-weight: 700; margin-top: 10px; }
    .indent { padding-left: 14px; white-space: pre-line; }
    .ag-item { margin-top: 6px; padding-left: 14px; }
    .ag-title { font-weight: 700; }
    .ag-sub { padding-left: 14px; margin-top: 2px; }
    .sign-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 24px;
      text-align: center;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  </style>
</head>
<body>
  <div class="kingdom font-muol">
    <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
    <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    <div class="divider">──────❖──────</div>
  </div>
  <div class="org-block">
    ${orgParentLine ? `<div>${escapeMeetingHtml(orgParentLine)}</div>` : ''}
    <div>${escapeMeetingHtml(orgInfo.orgName)}</div>
  </div>
  <div class="title-block">
    <div class="title-main font-muol">កំណត់ហេតុ</div>
    <div class="title-sub">ស្ដីពី៖ ${escapeMeetingHtml(title)}</div>
  </div>
  <p>
    នៅថ្ងៃទី <b>${escapeMeetingHtml(date)}</b> វេលាម៉ោង <b>${escapeMeetingHtml(openingTime)}</b> នៅ
    <b>${escapeMeetingHtml(locName || orgInfo.orgName)}</b> មានរៀបចំកិច្ចប្រជុំស្ដីពី
    <b>${escapeMeetingHtml(title)}</b> ក្រោមអធិបតីភាពរបស់
    <b>${escapeMeetingHtml(chairPerson || 'គណៈគ្រប់គ្រងសាលា')}</b>។
  </p>
  <div class="section-head">១. សមាសភាពចូលរួម៖</div>
  <div class="indent">${escapeMeetingHtml(attendeeSummary)}</div>
  <div class="section-head">២. របៀបវារៈ និងលទ្ធផលពិភាក្សា៖</div>
  <div>${agendaHtml}</div>
  <div class="section-head">៣. សេចក្ដីបញ្ចប់៖</div>
  <div class="indent">${escapeMeetingHtml(conclusion)} អង្គប្រជុំបានបិទបញ្ចប់នៅម៉ោង <b>${escapeMeetingHtml(closingTime)}</b> នាថ្ងៃខែឆ្នាំដដែល។</div>
  <div class="sign-grid">
    <div>
      <div style="font-weight:700">បានឃើញ និងឯកភាព</div>
      <div style="font-weight:700;margin-top:4px">${escapeMeetingHtml(chairTitle)}</div>
      ${
        chairSignatureUrl
          ? `<div style="height:56px;display:flex;align-items:center;justify-content:center;margin:2px 0"><img src="${escapeMeetingHtml(chairSignatureUrl)}" alt="ហត្ថលេខា" style="max-height:54px;max-width:150px;object-fit:contain" /></div>`
          : '<div style="height:56px"></div>'
      }
      <div style="font-weight:700">${escapeMeetingHtml(chairPerson || '')}</div>
    </div>
    <div>
      <div>${escapeMeetingHtml(lunarDate)}</div>
      <div>${escapeMeetingHtml(signDate)}</div>
      <div style="font-weight:700;margin-top:4px">${escapeMeetingHtml(recorderTitle)}</div>
      ${
        recorderSignatureUrl
          ? `<div style="height:44px;display:flex;align-items:center;justify-content:center;margin:2px 0"><img src="${escapeMeetingHtml(recorderSignatureUrl)}" alt="ហត្ថលេខា" style="max-height:42px;max-width:130px;object-fit:contain" /></div>`
          : '<div style="height:40px"></div>'
      }
      <div style="font-weight:700">${escapeMeetingHtml(recorder)}</div>
    </div>
  </div>
</body>
</html>`;

  await printHtmlViaHiddenIframe(htmlDoc);
}

/* ===================== MEETINGS ADMIN (Full v5 + v6 Parity) ===================== */
export function MeetingsAdminView({
  user,
  orgInfo,
  staffList,
  attendance,
  gps,
  settings,
  onChanged,
}: {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  attendance: AttendanceRecord[];
  gps: { lat: number | null; lon: number | null };
  settings: AppSettings;
  onChanged: () => void;
}) {
  const { notify, confirmAction } = useUi();
  const [meetings, setMeetings] = useState<MeetingRecord[]>([]);
  const [minutesMap, setMinutesMap] = useState<Record<string, MeetingMinutesRecord>>({});
  const [standaloneAttDocs, setStandaloneAttDocs] = useState<StandaloneAttendanceDoc[]>([]);
  const [standaloneMinDocs, setStandaloneMinDocs] = useState<StandaloneMinutesDoc[]>([]);

  // Section Sub-Tabs inside 📋 បញ្ជីកិច្ចប្រជុំ និងកម្មវិធីសាលា
  const [listSectionTab, setListSectionTab] = useState<
    'MEETINGS' | 'ROSTER_TABLE' | 'STANDALONE_ATT' | 'STANDALONE_MIN'
  >('MEETINGS');

  // Inline Staff Roster Table (Name / Role / Phone / Table-Only)
  const [rosterShowName, setRosterShowName] = useState(true);
  const [rosterShowGender, setRosterShowGender] = useState(false);
  const [rosterShowDuty, setRosterShowDuty] = useState(true);
  const [rosterShowPhone, setRosterShowPhone] = useState(true);
  const [rosterShowSignCol, setRosterShowSignCol] = useState(false);
  const [rosterTableOnly, setRosterTableOnly] = useState(true);
  const [rosterPadTo50, setRosterPadTo50] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');
  const rosterTablePdfRef = useRef<HTMLDivElement>(null);

  // Meeting Form States
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(getTodayYMDLocal);
  const [shift, setShift] = useState<'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ'>('វេនព្រឹក');
  const [purpose, setPurpose] = useState('');
  const [participantSummary, setParticipantSummary] = useState('គណៈគ្រប់គ្រង និងលោកគ្រូ អ្នកគ្រូទាំងអស់');
  const [chairPerson, setChairPerson] = useState('');
  const [facilitator, setFacilitator] = useState('');
  const [recorder, setRecorder] = useState('');
  const [agendaItems, setAgendaItems] = useState<string[]>([
    'ពិនិត្យវត្តមាន និងបើកកម្មវិធី',
    'របៀបវារៈសំខាន់ និងការពិភាក្សា',
  ]);
  const [useTime, setUseTime] = useState(true);
  const [timeIn, setTimeIn] = useState('08:00');
  const [timeOut, setTimeOut] = useState('11:00');
  const [locRequired, setLocRequired] = useState(false);
  const [locName, setLocName] = useState('សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
  const [lat, setLat] = useState<number>(settings.latIn);
  const [lon, setLon] = useState<number>(settings.lonIn);
  const [maxDist, setMaxDist] = useState<number>(settings.maxDistIn || 150);
  const [participantsMode, setParticipantsMode] = useState<'ALL' | 'CUSTOM'>('ALL');
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);
  const [partSearch, setPartSearch] = useState('');
  const [showMeetingMap, setShowMeetingMap] = useState(false);
  const meetingsPrintRef = useRef<HTMLDivElement>(null);

  // Attendance Sheet Modal State (supports Scheduled Meeting OR Standalone Sheet)
  const [attModalMeeting, setAttModalMeeting] = useState<MeetingRecord | null>(null);
  const [attModalStandaloneOpen, setAttModalStandaloneOpen] = useState(false);
  const [stAttId, setStAttId] = useState<string | null>(null);
  const [stAttTitle, setStAttTitle] = useState('បញ្ជីវត្តមានចូលរួម');
  const [stAttDate, setStAttDate] = useState(getTodayYMDLocal);
  const [stAttShift, setStAttShift] = useState<'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ'>('វេនព្រឹក');
  const [stAttLoc, setStAttLoc] = useState('សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
  const [stAttChair, setStAttChair] = useState('');
  const [stAttRecorder, setStAttRecorder] = useState('');
  const [stAttPartMode, setStAttPartMode] = useState<'ALL' | 'CUSTOM' | 'BLANK'>('ALL');
  const [stAttSelectedParts, setStAttSelectedParts] = useState<string[]>([]);
  const [stAttPartSearch, setStAttPartSearch] = useState('');
  const [showAttName, setShowAttName] = useState(true);
  const [showAttGender, setShowAttGender] = useState(true);
  const [showAttDuty, setShowAttDuty] = useState(true);
  const [showAttPhone, setShowAttPhone] = useState(true);
  const [showAttTime, setShowAttTime] = useState(true);
  const [showAttSignCol, setShowAttSignCol] = useState(true);
  const [attTableOnly, setAttTableOnly] = useState(false);
  const [attBlankRows, setAttBlankRows] = useState(false);
  const [padTo50, setPadTo50] = useState(true);
  const [savingStandaloneAtt, setSavingStandaloneAtt] = useState(false);
  const attPdfRef = useRef<HTMLDivElement>(null);

  // Minutes Modal State (supports Scheduled Meeting OR Standalone Minutes)
  const [minModalMeeting, setMinModalMeeting] = useState<MeetingRecord | null>(null);
  const [minModalStandaloneOpen, setMinModalStandaloneOpen] = useState(false);
  const [stMinId, setStMinId] = useState<string | null>(null);
  const [stMinTitle, setStMinTitle] = useState('');
  const [stMinDate, setStMinDate] = useState(getTodayYMDLocal);
  const [stMinLoc, setStMinLoc] = useState('សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
  const [stMinChair, setStMinChair] = useState('');
  const [stMinRecorder, setStMinRecorder] = useState('');
  const [minOpeningTime, setMinOpeningTime] = useState('08:00');
  const [minClosingTime, setMinClosingTime] = useState('11:00');
  const [minAttendeeSummary, setMinAttendeeSummary] = useState('');
  const [minAgendaNotes, setMinAgendaNotes] = useState<MeetingAgendaMinutes[]>([]);
  const [minConclusion, setMinConclusion] = useState('');
  const [minChairTitle, setMinChairTitle] = useState('នាយកវិទ្យាល័យ');
  const [minRecorderTitle, setMinRecorderTitle] = useState('អ្នកកត់ត្រា');
  const defaultDtFmt = useMemo(
    () => getKhmerFormattedDates(undefined, orgInfo.placeShort),
    [orgInfo.placeShort]
  );
  const [minRefDate, setMinRefDate] = useState(getTodayYMDLocal);
  const [minLunarDate, setMinLunarDate] = useState(() => defaultDtFmt.lunarLine);
  const [minSignDate, setMinSignDate] = useState(() => defaultDtFmt.solarLine);
  const minPdfRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const res = await apiGet<{
      success: boolean;
      meetings: MeetingRecord[];
      minutesMap: Record<string, MeetingMinutesRecord>;
      standaloneAttendanceDocs?: StandaloneAttendanceDoc[];
      standaloneMinutesDocs?: StandaloneMinutesDoc[];
    }>('/api/meetings');
    if (res.success) {
      setMeetings(res.meetings || []);
      setMinutesMap(res.minutesMap || {});
      setStandaloneAttDocs(Array.isArray(res.standaloneAttendanceDocs) ? res.standaloneAttendanceDocs : []);
      setStandaloneMinDocs(Array.isArray(res.standaloneMinutesDocs) ? res.standaloneMinutesDocs : []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDate(getTodayYMDLocal());
    setShift('វេនព្រឹក');
    setPurpose('');
    setParticipantSummary('គណៈគ្រប់គ្រង និងលោកគ្រូ អ្នកគ្រូទាំងអស់');
    setChairPerson('');
    setFacilitator('');
    setRecorder('');
    setAgendaItems(['ពិនិត្យវត្តមាន និងបើកកម្មវិធី', 'របៀបវារៈសំខាន់ និងការពិភាក្សា']);
    setUseTime(true);
    setTimeIn('08:00');
    setTimeOut('11:00');
    setLocRequired(false);
    setLocName('សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
    setLat(settings.latIn);
    setLon(settings.lonIn);
    setMaxDist(settings.maxDistIn || 150);
    setParticipantsMode('ALL');
    setSelectedParticipants([]);
    setPartSearch('');
  };

  const startEditMeeting = (m: MeetingRecord) => {
    setEditingId(m.meetingId);
    setTitle(m.title);
    setDate(m.date);
    setShift(m.shift);
    setPurpose(m.purpose || '');
    setParticipantSummary(m.participantSummary || '');
    setChairPerson(m.chairPerson || '');
    setFacilitator(m.facilitator || '');
    setRecorder(m.recorder || '');
    setAgendaItems(m.agendaItems?.length ? m.agendaItems : ['']);
    const hasT = Boolean(m.timeIn || m.timeOut);
    setUseTime(hasT);
    setTimeIn(m.timeIn || '08:00');
    setTimeOut(m.timeOut || '11:00');
    setLocRequired(Boolean(m.locRequired));
    setLocName(m.locName || 'សាលប្រជុំ');
    setLat(m.lat ?? settings.latIn);
    setLon(m.lon ?? settings.lonIn);
    setMaxDist(m.maxDist || 150);
    setParticipantsMode(m.participantsMode || 'ALL');
    setSelectedParticipants(m.participants || []);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('សូមបញ្ចូលឈ្មោះកិច្ចប្រជុំ!', 'warning');
      return;
    }
    const cleanAgenda = agendaItems.map((a) => a.trim()).filter(Boolean);
    const res = await apiPost<{ success: boolean; message: string }>('/api/meetings', {
      meetingId: editingId || undefined,
      title: title.trim(),
      date,
      shift,
      purpose: purpose.trim(),
      participantSummary: participantSummary.trim(),
      chairPerson: chairPerson.trim(),
      facilitator: facilitator.trim(),
      recorder: recorder.trim(),
      agendaItems: cleanAgenda.length ? cleanAgenda : [purpose.trim() || title.trim()],
      timeIn: useTime ? timeIn : '',
      timeOut: useTime ? timeOut : '',
      locRequired,
      locName: locName.trim(),
      lat: locRequired ? lat : null,
      lon: locRequired ? lon : null,
      maxDist: Number(maxDist) || 150,
      participantsMode,
      participants: participantsMode === 'CUSTOM' ? selectedParticipants : [],
      createdBy: user.nameKh,
    });
    if (res.success) {
      resetForm();
      notify(res.message, 'success');
      load();
      onChanged();
    }
  };

  const openAttendanceModal = (m: MeetingRecord) => {
    setAttModalStandaloneOpen(false);
    setAttModalMeeting(m);
    setShowAttName(true);
    setShowAttGender(true);
    setShowAttDuty(true);
    setShowAttPhone(true);
    setShowAttTime(true);
    setShowAttSignCol(true);
    setAttTableOnly(false);
    setAttBlankRows(false);
    setPadTo50(true);
  };

  const openStandaloneAttendanceModal = (doc?: StandaloneAttendanceDoc) => {
    setAttModalMeeting(null);
    setAttModalStandaloneOpen(true);
    setStAttId(doc?.id || null);
    setStAttTitle(doc?.title || 'បញ្ជីវត្តមានចូលរួម');
    setStAttDate(doc?.date || getTodayYMDLocal());
    setStAttShift(doc?.shift || 'វេនព្រឹក');
    setStAttLoc(doc?.locName ?? 'សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
    setStAttChair(doc?.chairPerson || '');
    setStAttRecorder(doc?.recorder || user.nameKh);
    setStAttPartMode(doc?.participantsMode || 'ALL');
    setStAttSelectedParts(doc?.participants || []);
    setStAttPartSearch('');
    setShowAttName(doc ? doc.showName !== false : true);
    setShowAttGender(doc ? doc.showGender !== false : false);
    setShowAttDuty(doc ? doc.showDuty !== false : true);
    setShowAttPhone(doc ? doc.showPhone !== false : true);
    setShowAttTime(doc ? Boolean(doc.showTime) : false);
    setShowAttSignCol(doc ? doc.showSignCol !== false : true);
    setAttTableOnly(doc ? Boolean(doc.tableOnly) : false);
    setAttBlankRows(doc?.participantsMode === 'BLANK');
    setPadTo50(doc ? doc.padTo50 !== false : true);
  };

  const closeAttendanceModal = () => {
    setAttModalMeeting(null);
    setAttModalStandaloneOpen(false);
  };

  const handleSaveStandaloneAtt = async () => {
    if (savingStandaloneAtt) return;
    setSavingStandaloneAtt(true);
    try {
      const res = await apiPost<{ success: boolean; message: string; doc?: StandaloneAttendanceDoc }>(
        '/api/meetings/standalone-attendance',
        {
          id: stAttId || undefined,
          title: stAttTitle.trim() || 'បញ្ជីវត្តមាន',
          date: stAttDate,
          shift: stAttShift,
          locName: stAttLoc.trim(),
          chairPerson: stAttChair.trim(),
          recorder: stAttRecorder.trim() || user.nameKh,
          participantsMode: attBlankRows ? 'BLANK' : stAttPartMode,
          participants: stAttPartMode === 'CUSTOM' ? stAttSelectedParts : [],
          showName: showAttName,
          showGender: showAttGender,
          showDuty: showAttDuty,
          showPhone: showAttPhone,
          showTime: showAttTime,
          showSignCol: showAttSignCol,
          tableOnly: attTableOnly,
          padTo50,
          createdBy: user.nameKh,
        }
      );
      if (res.success) {
        if (res.doc?.id) setStAttId(res.doc.id);
        notify(res.message, 'success');
        load();
      }
    } finally {
      setSavingStandaloneAtt(false);
    }
  };

  const openMinutesModal = (m: MeetingRecord) => {
    const existing = minutesMap[m.meetingId];
    setMinModalStandaloneOpen(false);
    setMinModalMeeting(m);
    setMinOpeningTime(existing?.openingTime || m.timeIn || '08:00');
    setMinClosingTime(existing?.closingTime || m.timeOut || '11:00');
    setMinAttendeeSummary(
      existing?.attendeeSummary ||
        m.participantSummary ||
        `សមាសភាពចូលរួម៖ លោកគ្រូ អ្នកគ្រូ (${m.participantsMode === 'CUSTOM' ? toKhmerNum(m.participants.length) : toKhmerNum(staffList.length)} នាក់)`
    );
    const baseAgenda =
      existing?.agendaNotes?.length
        ? existing.agendaNotes
        : (m.agendaItems?.length ? m.agendaItems : [m.purpose || m.title]).map((item) => ({
            item,
            discussion: '',
            resolution: '',
          }));
    setMinAgendaNotes(baseAgenda);
    setMinConclusion(existing?.conclusion || 'កិច្ចប្រជុំបានបញ្ចប់ដោយជោគជ័យ និងទទួលបានលទ្ធផលជាទីគាប់ចិត្ត។');
    setMinChairTitle(existing?.chairTitle || 'ប្រធានអង្គប្រជុំ');
    setMinRecorderTitle(existing?.recorderTitle || 'អ្នកធ្វើកំណត់ហេតុ');
    const mtgDates = getKhmerFormattedDates(m.date || undefined, orgInfo.placeShort);
    const savedLunar = existing?.lunarDate || '';
    const savedSolar = existing?.signDate || '';
    setMinLunarDate(!savedLunar || savedLunar.includes('....') ? mtgDates.lunarLine : savedLunar);
    setMinSignDate(!savedSolar || savedSolar.includes('....') ? mtgDates.solarLine : savedSolar);
  };

  const openStandaloneMinutesModal = (doc?: StandaloneMinutesDoc) => {
    setMinModalMeeting(null);
    setMinModalStandaloneOpen(true);
    setStMinId(doc?.id || null);
    setStMinTitle(doc?.title || '');
    const targetDate = doc?.date || getTodayYMDLocal();
    setStMinDate(targetDate);
    setStMinLoc(doc?.locName ?? 'សាលប្រជុំ វិទ្យាល័យ ស្រែណូយ');
    setStMinChair(doc?.chairPerson || '');
    setStMinRecorder(doc?.recorder || user.nameKh);
    setMinOpeningTime(doc?.openingTime || '08:00');
    setMinClosingTime(doc?.closingTime || '11:00');
    setMinAttendeeSummary(
      doc?.attendeeSummary || `សមាសភាពចូលរួម៖ លោកគ្រូ អ្នកគ្រូ (${toKhmerNum(staffList.length)} នាក់)`
    );
    setMinAgendaNotes(
      doc?.agendaNotes?.length
        ? doc.agendaNotes
        : [{ item: 'ពិនិត្យវត្តមាន និងបើកកម្មវិធី', discussion: '', resolution: '' }]
    );
    setMinConclusion(
      doc?.conclusion || 'កិច្ចប្រជុំបានបញ្ចប់ដោយជោគជ័យ និងទទួលបានលទ្ធផលជាទីគាប់ចិត្ត។'
    );
    setMinChairTitle(doc?.chairTitle || 'ប្រធានអង្គប្រជុំ');
    setMinRecorderTitle(doc?.recorderTitle || 'អ្នកធ្វើកំណត់ហេតុ');
    const mtgDates = getKhmerFormattedDates(targetDate || undefined, orgInfo.placeShort);
    setMinLunarDate(doc?.lunarDate || mtgDates.lunarLine);
    setMinSignDate(doc?.signDate || mtgDates.solarLine);
  };

  const closeMinutesModal = () => {
    setMinModalMeeting(null);
    setMinModalStandaloneOpen(false);
  };

  const handleSaveMinutes = async () => {
    if (minModalStandaloneOpen) {
      const res = await apiPost<{ success: boolean; message: string; doc?: StandaloneMinutesDoc }>(
        '/api/meetings/standalone-minutes',
        {
          id: stMinId || undefined,
          title: stMinTitle.trim() || 'កំណត់ហេតុប្រជុំ',
          date: stMinDate,
          locName: stMinLoc.trim(),
          chairPerson: stMinChair.trim(),
          recorder: stMinRecorder.trim() || user.nameKh,
          openingTime: minOpeningTime,
          closingTime: minClosingTime,
          attendeeSummary: minAttendeeSummary,
          agendaNotes: minAgendaNotes,
          conclusion: minConclusion,
          chairTitle: minChairTitle,
          recorderTitle: minRecorderTitle,
          lunarDate: minLunarDate,
          signDate: minSignDate,
          createdBy: user.nameKh,
        }
      );
      if (res.success) {
        if (res.doc?.id) setStMinId(res.doc.id);
        notify(res.message, 'success');
        load();
      }
      return;
    }
    if (!minModalMeeting) return;
    const res = await apiPost<{ success: boolean; message: string }>(
      `/api/meetings/${minModalMeeting.meetingId}/minutes`,
      {
        openingTime: minOpeningTime,
        closingTime: minClosingTime,
        attendeeSummary: minAttendeeSummary,
        agendaNotes: minAgendaNotes,
        conclusion: minConclusion,
        chairTitle: minChairTitle,
        recorderTitle: minRecorderTitle,
        lunarDate: minLunarDate,
        signDate: minSignDate,
        updatedBy: user.nameKh,
      }
    );
    if (res.success) {
      notify(res.message, 'success');
      load();
    }
  };

  const activeAttMeta = useMemo(() => {
    if (attModalMeeting) {
      return {
        isStandalone: false,
        title: attModalMeeting.title,
        date: attModalMeeting.date,
        shift: attModalMeeting.shift,
        locName: attModalMeeting.locName || '',
        chairPerson: attModalMeeting.chairPerson || '',
        recorder: attModalMeeting.recorder || user.nameKh,
      };
    }
    if (attModalStandaloneOpen) {
      return {
        isStandalone: true,
        title: stAttTitle,
        date: stAttDate,
        shift: stAttShift,
        locName: stAttLoc,
        chairPerson: stAttChair,
        recorder: stAttRecorder || user.nameKh,
      };
    }
    return null;
  }, [
    attModalMeeting,
    attModalStandaloneOpen,
    stAttTitle,
    stAttDate,
    stAttShift,
    stAttLoc,
    stAttChair,
    stAttRecorder,
    user.nameKh,
  ]);

  // Build Attendance Sheet Rows for either Scheduled Meeting or Standalone Sheet
  const attSheetRows = useMemo<MeetingAttSheetRow[]>(() => {
    if (!attModalMeeting && !attModalStandaloneOpen) return [];
    let list: MeetingAttSheetRow[] = [];

    if (attModalMeeting) {
      if (!attBlankRows) {
        const targetEmps =
          attModalMeeting.participantsMode === 'CUSTOM' && attModalMeeting.participants.length > 0
            ? staffList.filter((e) => attModalMeeting.participants.includes(e.nameKh))
            : staffList;

        list = targetEmps.map((emp, idx) => {
          const matched = attendance.filter(
            (a) =>
              a.date === attModalMeeting.date &&
              a.employee === emp.nameKh &&
              (a.session.includes(attModalMeeting.title) ||
                a.session.includes('ប្រជុំ') ||
                a.session.includes('កម្មវិធី'))
          );
          const inRec = matched.find((a) => a.type === 'ចូល');
          const outRec = matched.find((a) => a.type === 'ចេញ');
          return {
            no: idx + 1,
            nameKh: emp.nameKh,
            gender: emp.gender || '-',
            duty: emp.duty || 'បុគ្គលិក',
            phone: emp.phone || '',
            inTime: inRec ? inRec.time.slice(0, 5) : '',
            outTime: outRec ? outRec.time.slice(0, 5) : '',
            present: Boolean(inRec || outRec),
          };
        });
      }
    } else if (attModalStandaloneOpen) {
      if (!attBlankRows && stAttPartMode !== 'BLANK') {
        const targetEmps =
          stAttPartMode === 'CUSTOM' && stAttSelectedParts.length > 0
            ? staffList.filter((e) => stAttSelectedParts.includes(e.nameKh))
            : stAttPartMode === 'CUSTOM'
            ? []
            : staffList;
        list = targetEmps.map((emp, idx) => ({
          no: idx + 1,
          nameKh: emp.nameKh,
          gender: emp.gender || '-',
          duty: emp.duty || 'បុគ្គលិក',
          phone: emp.phone || '',
          inTime: '',
          outTime: '',
          present: false,
        }));
      }
    }

    const minRows = padTo50 ? 50 : attBlankRows || stAttPartMode === 'BLANK' ? 25 : 0;
    if (list.length < minRows) {
      for (let i = list.length + 1; i <= minRows; i++) {
        list.push({
          no: i,
          nameKh: '',
          gender: '',
          duty: '',
          phone: '',
          inTime: '',
          outTime: '',
          present: false,
        });
      }
    }
    return list;
  }, [
    attModalMeeting,
    attModalStandaloneOpen,
    staffList,
    attendance,
    padTo50,
    attBlankRows,
    stAttPartMode,
    stAttSelectedParts,
  ]);

  const rosterTableRows = useMemo<MeetingAttSheetRow[]>(() => {
    const q = rosterSearch.trim().toLowerCase();
    const filtered = q
      ? staffList.filter((s) => `${s.nameKh} ${s.duty} ${s.phone || ''}`.toLowerCase().includes(q))
      : staffList;
    const list: MeetingAttSheetRow[] = filtered.map((emp, idx) => ({
      no: idx + 1,
      nameKh: emp.nameKh,
      gender: emp.gender || '-',
      duty: emp.duty || 'បុគ្គលិក',
      phone: emp.phone || '',
      inTime: '',
      outTime: '',
      present: false,
    }));
    if (rosterPadTo50 && list.length < 50) {
      for (let i = list.length + 1; i <= 50; i++) {
        list.push({
          no: i,
          nameKh: '',
          gender: '',
          duty: '',
          phone: '',
          inTime: '',
          outTime: '',
          present: false,
        });
      }
    }
    return list;
  }, [staffList, rosterSearch, rosterPadTo50]);

  const filteredPartStaff = useMemo(() => {
    const q = partSearch.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter((s) => `${s.nameKh} ${s.duty}`.toLowerCase().includes(q));
  }, [staffList, partSearch]);

  const filteredStAttStaff = useMemo(() => {
    const q = stAttPartSearch.trim().toLowerCase();
    if (!q) return staffList;
    return staffList.filter((s) => `${s.nameKh} ${s.duty}`.toLowerCase().includes(q));
  }, [staffList, stAttPartSearch]);

  return (
    <div className="space-y-4">
      {/* Form Section */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="font-muol text-sm md:text-base text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-purple-700" />
              <span>{editingId ? 'កែប្រែព័ត៌មានកិច្ចប្រជុំ' : 'កំណត់កិច្ចប្រជុំ និងកម្មវិធីសាលា'}</span>
            </h2>
            <p className="text-xs text-slate-500">
              បង្កើតកិច្ចប្រជុំ/កម្មវិធី ឬបង្កើតតារាងបញ្ជីវត្តមាន និងកំណត់ហេតុដោយឡែកដោយមិនបាច់កំណត់ការប្រជុំ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openStandaloneAttendanceModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>បង្កើតតារាងបញ្ជីវត្តមានដោយឡែក</span>
            </button>
            <button
              type="button"
              onClick={() => openStandaloneMinutesModal()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
            >
              <BookOpenCheck className="w-3.5 h-3.5" />
              <span>បង្កើតកំណត់ហេតុដោយឡែក</span>
            </button>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>បង្កើតថ្មីវិញ</span>
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">ឈ្មោះកិច្ចប្រជុំ / កម្មវិធី *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="ឧ. កិច្ចប្រជុំបច្ចេកទេសប្រចាំខែ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">កាលបរិច្ឆេទ *</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono-num"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">វេនប្រជុំ</label>
              <select
                value={shift}
                onChange={(e) => setShift(e.target.value as any)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
              >
                <option value="វេនព្រឹក">វេនព្រឹក</option>
                <option value="វេនរសៀល">វេនរសៀល</option>
                <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">គោលបំណង / ខ្លឹមសារ</label>
              <input
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="គោលបំណងសំខាន់នៃកិច្ចប្រជុំ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">សមាសភាពចូលរួម (សង្ខេប)</label>
              <input
                type="text"
                value={participantSummary}
                onChange={(e) => setParticipantSummary(e.target.value)}
                placeholder="គណៈគ្រប់គ្រង និងលោកគ្រូ អ្នកគ្រូ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">គណៈអធិបតី / ប្រធាន</label>
              <input
                type="text"
                value={chairPerson}
                onChange={(e) => setChairPerson(e.target.value)}
                placeholder="ឈ្មោះគណៈអធិបតី..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">អ្នកសម្របសម្រួល</label>
              <input
                type="text"
                value={facilitator}
                onChange={(e) => setFacilitator(e.target.value)}
                placeholder="ឈ្មោះអ្នកសម្របសម្រួល..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">អ្នកកត់ត្រា (លេខា)</label>
              <input
                type="text"
                value={recorder}
                onChange={(e) => setRecorder(e.target.value)}
                placeholder="ឈ្មោះអ្នកកត់ត្រា..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">ទីកន្លែងប្រជុំ</label>
              <input
                type="text"
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                placeholder="ទីកន្លែងប្រជុំ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
              />
            </div>
          </div>

          {/* Dynamic Agenda Items */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">📑 របៀបវារៈនៃកិច្ចប្រជុំ</span>
              <button
                type="button"
                onClick={() => setAgendaItems((prev) => [...prev, ''])}
                className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-800 font-bold hover:bg-purple-200"
              >
                ➕ បន្ថែមរបៀបវារៈ
              </button>
            </div>
            <div className="space-y-1.5">
              {agendaItems.map((ag, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-6 text-center font-bold text-slate-500 tabular-nums">
                    {toKhmerNum(idx + 1)}.
                  </span>
                  <input
                    type="text"
                    value={ag}
                    onChange={(e) => {
                      const next = [...agendaItems];
                      next[idx] = e.target.value;
                      setAgendaItems(next);
                    }}
                    placeholder={`របៀបវារៈទី ${toKhmerNum(idx + 1)}...`}
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                  {agendaItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAgendaItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Time, GPS & Participant Options */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* Time */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
              <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useTime}
                  onChange={(e) => setUseTime(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>⏰ កំណត់ម៉ោងចូល-ចេញប្រជុំ</span>
              </label>
              {useTime && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-600">ម៉ោងចូល</label>
                    <input
                      type="time"
                      value={timeIn}
                      onChange={(e) => setTimeIn(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-600">ម៉ោងចេញ</label>
                    <input
                      type="time"
                      value={timeOut}
                      onChange={(e) => setTimeOut(e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Location GPS Lock */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={locRequired}
                    onChange={(e) => setLocRequired(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>📍 រឹតបន្តឹងទីតាំង GPS</span>
                </label>
                {locRequired && (
                  <button
                    type="button"
                    onClick={() => {
                      if (gps.lat != null && gps.lon != null) {
                        setLat(Number(gps.lat.toFixed(6)));
                        setLon(Number(gps.lon.toFixed(6)));
                        notify('បានយកទីតាំង GPS បច្ចុប្បន្ន!', 'success');
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-700 text-white text-[11px] font-bold"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>GPS ផ្ទាល់</span>
                  </button>
                )}
              </div>
              {locRequired && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="number"
                      step="0.000001"
                      value={lat}
                      onChange={(e) => setLat(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num text-[11px]"
                      placeholder="Lat"
                    />
                    <input
                      type="number"
                      step="0.000001"
                      value={lon}
                      onChange={(e) => setLon(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num text-[11px]"
                      placeholder="Lon"
                    />
                    <input
                      type="number"
                      value={maxDist}
                      onChange={(e) => setMaxDist(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num text-[11px]"
                      placeholder="m"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMeetingMap((v) => !v)}
                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg bg-white hover:bg-purple-50 border border-purple-200 text-purple-900 font-bold text-[11px]"
                  >
                    <span>🗺️ ផែនទីទីតាំងប្រជុំ (Google Maps)</span>
                    <span className="inline-flex items-center gap-1">
                      {showMeetingMap ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5" /> បង្រួម
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5" /> បង្ហាញផែនទី
                        </>
                      )}
                    </span>
                  </button>
                  {showMeetingMap && (
                    <SchoolLocationMap
                      mode="picker"
                      schoolName={locName || orgInfo.orgName || 'ទីតាំងប្រជុំ'}
                      schoolLat={Number(lat) || settings.latIn}
                      schoolLon={Number(lon) || settings.lonIn}
                      maxDistMeters={Number(maxDist) || 150}
                      heightClass="h-[180px]"
                      onPickLocation={(newLat, newLon) => {
                        setLat(newLat);
                        setLon(newLon);
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Participants */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">👥 អ្នកចូលរួម</span>
                <select
                  value={participantsMode}
                  onChange={(e) => setParticipantsMode(e.target.value as 'ALL' | 'CUSTOM')}
                  className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">បុគ្គលិកទាំងអស់ ({toKhmerNum(staffList.length)})</option>
                  <option value="CUSTOM">ជ្រើសរើសបុគ្គលិកជាក់លាក់ ({toKhmerNum(selectedParticipants.length)})</option>
                </select>
              </div>
              {participantsMode === 'CUSTOM' && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={partSearch}
                    onChange={(e) => setPartSearch(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះ..."
                    className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white"
                  />
                  <div className="max-h-28 overflow-y-auto grid grid-cols-2 gap-1 bg-white border border-slate-200 rounded-lg p-1.5">
                    {filteredPartStaff.map((s) => {
                      const checked = selectedParticipants.includes(s.nameKh);
                      return (
                        <label key={s.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedParticipants((prev) =>
                                e.target.checked
                                  ? [...prev, s.nameKh]
                                  : prev.filter((n) => n !== s.nameKh)
                              );
                            }}
                          />
                          <span className="truncate">{s.nameKh}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-bold shadow-xs"
            >
              {editingId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingId ? 'រក្សាទុកការកែប្រែ' : 'បង្កើតកិច្ចប្រជុំ'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Meetings List / Inline Name-Role-Phone Table / Standalone Docs */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="space-y-2">
            <h3 className="font-bold text-sm text-slate-900">
              📋 បញ្ជីកិច្ចប្រជុំ និងកម្មវិធីសាលា ({toKhmerNum(meetings.length)})
            </h3>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setListSectionTab('MEETINGS')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  listSectionTab === 'MEETINGS'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                បញ្ជីកិច្ចប្រជុំ ({toKhmerNum(meetings.length)})
              </button>
              <button
                type="button"
                onClick={() => setListSectionTab('ROSTER_TABLE')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  listSectionTab === 'ROSTER_TABLE'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>តារាងឈ្មោះ · តួនាទី · លេខទូរសព្ទ</span>
              </button>
              <button
                type="button"
                onClick={() => setListSectionTab('STANDALONE_ATT')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  listSectionTab === 'STANDALONE_ATT'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>បញ្ជីវត្តមានដោយឡែក ({toKhmerNum(standaloneAttDocs.length)})</span>
              </button>
              <button
                type="button"
                onClick={() => setListSectionTab('STANDALONE_MIN')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  listSectionTab === 'STANDALONE_MIN'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpenCheck className="w-3.5 h-3.5" />
                <span>កំណត់ហេតុដោយឡែក ({toKhmerNum(standaloneMinDocs.length)})</span>
              </button>
            </div>
          </div>

          {listSectionTab === 'MEETINGS' && (
            <ExportActionBar
              onExportExcel={() => {
                const rows = meetings.map((m, idx) => ({
                  'ល.រ': idx + 1,
                  លេខកូដ: m.meetingId,
                  កាលបរិច្ឆេទ: m.date,
                  ប្រធានបទ: m.title,
                  វេន: m.shift,
                  ម៉ោងចូល: m.timeIn || '',
                  ម៉ោងចេញ: m.timeOut || '',
                  អធិបតី: m.chairPerson || '',
                  អ្នកសម្របសម្រួល: m.facilitator || '',
                  អ្នកកត់ត្រា: m.recorder || '',
                  ទីកន្លែង: m.locName || '',
                  គោលបំណង: m.purpose || '',
                  របៀបវារៈ: (m.agendaItems || []).join('; '),
                }));
                exportObjectsToExcel(rows, 'Meetings', `កិច្ចប្រជុំ_${getTodayYMDLocal()}.xlsx`);
              }}
              onImportExcelFile={async (file) => {
                const rows = await readExcelFileToObjects(file);
                if (!rows.length) {
                  notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                  return;
                }
                const confirmed = await confirmReplaceOnImport(confirmAction, 'កិច្ចប្រជុំ និងកម្មវិធីសាលា');
                if (!confirmed) return;
                const res = await apiPost<{ success: boolean; message: string }>('/api/meetings/import', {
                  isAdmin: user.isAdmin,
                  rows,
                  mode: 'replace',
                });
                notify(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                  load();
                  onChanged();
                }
              }}
              showImport={user.isAdmin}
              printRef={meetingsPrintRef}
              fileName={`បញ្ជីកិច្ចប្រជុំ_${getTodayYMDLocal()}`}
              orientation="landscape"
              shareTitle="បញ្ជីកិច្ចប្រជុំ និងកម្មវិធីសាលា"
              shareText={`កិច្ចប្រជុំសរុប ${meetings.length} កម្មវិធី`}
              clearModuleKey="meetings"
              clearModuleLabel="បញ្ជីកិច្ចប្រជុំ និងកម្មវិធីសាលា"
              userForClear={user}
              canClearOnExport={user.isAdmin}
              onAfterClear={() => {
                load();
                onChanged();
              }}
              compact
            />
          )}

          {listSectionTab === 'ROSTER_TABLE' && (
            <ExportActionBar
              onExportExcel={() => {
                const headerRow: string[] = ['ល.រ'];
                if (rosterShowName) headerRow.push('គោត្តនាម និងនាម');
                if (rosterShowGender) headerRow.push('ភេទ');
                if (rosterShowDuty) headerRow.push('តួនាទី');
                if (rosterShowPhone) headerRow.push('លេខទូរសព្ទ');
                if (rosterShowSignCol) headerRow.push('ហត្ថលេខា');

                const bodyRows = rosterTableRows.map((r) => {
                  const cols: (string | number)[] = [r.no];
                  if (rosterShowName) cols.push(r.nameKh);
                  if (rosterShowGender) cols.push(r.gender);
                  if (rosterShowDuty) cols.push(r.duty);
                  if (rosterShowPhone) cols.push(r.phone);
                  if (rosterShowSignCol) cols.push('');
                  return cols;
                });

                const aoa: (string | number)[][] = rosterTableOnly
                  ? [headerRow, ...bodyRows]
                  : [
                      ['ព្រះរាជាណាចក្រកម្ពុជា'],
                      ['ជាតិ សាសនា ព្រះមហាក្សត្រ'],
                      [orgInfo.orgName],
                      ['តារាងបញ្ជីឈ្មោះ តួនាទី និងលេខទូរសព្ទ'],
                      headerRow,
                      ...bodyRows,
                    ];
                exportAoAToExcel(aoa, 'StaffDirectory', `តារាងឈ្មោះ_តួនាទី_ទូរសព្ទ_${getTodayYMDLocal()}.xlsx`);
              }}
              showPrint
              onPrint={() => {
                void printMeetingAttendanceA4({
                  title: 'តារាងបញ្ជីឈ្មោះ តួនាទី និងលេខទូរសព្ទ',
                  date: getTodayYMDLocal(),
                  shift: 'ពេញមួយថ្ងៃ',
                  locName: orgInfo.orgName,
                  chairPerson: '',
                  recorder: user.nameKh,
                  orgInfo,
                  rows: rosterTableRows,
                  showName: rosterShowName,
                  showGender: rosterShowGender,
                  showDuty: rosterShowDuty,
                  showPhone: rosterShowPhone,
                  showAttTime: false,
                  showSignCol: rosterShowSignCol,
                  tableOnly: rosterTableOnly,
                  recorderFallback: user.nameKh,
                });
              }}
              printRef={rosterTablePdfRef}
              fileName={`តារាងឈ្មោះ_តួនាទី_ទូរសព្ទ_${getTodayYMDLocal()}`}
              orientation="portrait"
              shareTitle="តារាងបញ្ជីឈ្មោះ តួនាទី និងលេខទូរសព្ទ"
              shareText={`បុគ្គលិកសរុប ${rosterTableRows.filter((r) => r.nameKh).length} នាក់`}
              compact
            />
          )}

          {listSectionTab === 'STANDALONE_ATT' && (
            <button
              type="button"
              onClick={() => openStandaloneAttendanceModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>បង្កើតតារាងបញ្ជីវត្តមានដោយឡែក</span>
            </button>
          )}

          {listSectionTab === 'STANDALONE_MIN' && (
            <button
              type="button"
              onClick={() => openStandaloneMinutesModal()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>បង្កើតកំណត់ហេតុដោយឡែក</span>
            </button>
          )}
        </div>

        {/* Tab 1: Scheduled Meetings List */}
        {listSectionTab === 'MEETINGS' && (
          <div ref={meetingsPrintRef} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table">
              <thead>
                <tr>
                  <th>កាលបរិច្ឆេទ</th>
                  <th>ឈ្មោះកិច្ចប្រជុំ / គណៈអធិបតី</th>
                  <th>វេន / ម៉ោង</th>
                  <th>ទីកន្លែង / សមាសភាព</th>
                  <th>ឯកសារប្រជុំ</th>
                  <th className="w-24">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody>
                {meetings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-6 text-slate-400">
                      មិនទាន់មានកិច្ចប្រជុំទេ
                    </td>
                  </tr>
                ) : (
                  meetings.map((m) => (
                    <tr key={m.meetingId}>
                      <td className="text-center font-mono-num whitespace-nowrap">{m.date}</td>
                      <td>
                        <div className="font-bold text-slate-900">{m.title}</div>
                        {m.chairPerson && (
                          <div className="text-[11px] text-slate-500">អធិបតី៖ {m.chairPerson}</div>
                        )}
                      </td>
                      <td className="text-center whitespace-nowrap">
                        <div className="font-semibold">{m.shift}</div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {m.timeIn || m.timeOut ? `${m.timeIn} - ${m.timeOut}` : 'មិនកំណត់ម៉ោង'}
                        </div>
                      </td>
                      <td>
                        <div>{m.locName || '-'}</div>
                        <div className="text-[11px] text-slate-500">
                          {m.participantsMode === 'CUSTOM'
                            ? `ជាក់លាក់ (${toKhmerNum(m.participants.length)} នាក់)`
                            : 'បុគ្គលិកទាំងអស់'}
                        </div>
                      </td>
                      <td className="text-center whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => openAttendanceModal(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px] hover:bg-emerald-100"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          <span>បញ្ជីវត្តមាន</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openMinutesModal(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[11px] hover:bg-blue-100"
                        >
                          <BookOpenCheck className="w-3.5 h-3.5" />
                          <span>កំណត់ហេតុ</span>
                        </button>
                      </td>
                      <td className="text-center whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => startEditMeeting(m)}
                          className="p-1.5 text-blue-700 hover:bg-blue-50 rounded"
                          title="កែប្រែ"
                        >
                          <Edit2 className="w-3.5 h-3.5 inline" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmAction('លុបកិច្ចប្រជុំនេះ?')) {
                              await apiDelete(`/api/meetings/${m.meetingId}`);
                              load();
                              onChanged();
                            }
                          }}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="លុប"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Configurable Name / Role / Phone Table-Only View */}
        {listSectionTab === 'ROSTER_TABLE' && (
          <div className="space-y-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3.5">
                <span className="font-bold text-slate-700 inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-blue-700" />
                  កំណត់ការបង្ហាញ៖
                </span>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterShowName}
                    onChange={(e) => setRosterShowName(e.target.checked)}
                  />
                  <span>ឈ្មោះ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterShowDuty}
                    onChange={(e) => setRosterShowDuty(e.target.checked)}
                  />
                  <span>តួនាទី</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterShowPhone}
                    onChange={(e) => setRosterShowPhone(e.target.checked)}
                  />
                  <span>លេខទូរសព្ទ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterShowGender}
                    onChange={(e) => setRosterShowGender(e.target.checked)}
                  />
                  <span>ភេទ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterShowSignCol}
                    onChange={(e) => setRosterShowSignCol(e.target.checked)}
                  />
                  <span>ហត្ថលេខា</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterPadTo50}
                    onChange={(e) => setRosterPadTo50(e.target.checked)}
                  />
                  <span>ដល់ ៥០ ជួរ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-bold text-purple-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rosterTableOnly}
                    onChange={(e) => setRosterTableOnly(e.target.checked)}
                  />
                  <span>បង្ហាញតែតារាង</span>
                </label>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="ស្វែងរកឈ្មោះ តួនាទី ទូរសព្ទ..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white w-52 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto bg-slate-100 rounded-xl p-3">
              <div
                ref={rosterTablePdfRef}
                className="a4-sheet-surface bg-white max-w-[794px] w-full min-w-[600px] mx-auto p-5 md:p-7 rounded-lg border border-slate-300 shadow-xs space-y-3 text-slate-900"
              >
                {!rosterTableOnly && (
                  <>
                    <div className="text-center font-muol text-[13px] leading-relaxed text-slate-900 space-y-0.5">
                      <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                      <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                      <div className="font-siemreap text-[11px] tracking-[0.14em] text-slate-700 pt-0.5">
                        ──────❖──────
                      </div>
                    </div>
                    <div className="flex items-start justify-between gap-4 text-[11px] leading-relaxed">
                      <div className="font-bold text-slate-900">
                        {(orgInfo.parentOrg || orgInfo.district) && (
                          <div>{[orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ')}</div>
                        )}
                        <div>{orgInfo.orgName}</div>
                      </div>
                      <div className="text-right text-slate-800">
                        <div>
                          ថ្ងៃទី <span className="font-mono-num font-bold">{getTodayYMDLocal()}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-center font-muol text-[14px] text-slate-900 py-1">
                      តារាងបញ្ជីឈ្មោះ តួនាទី និងលេខទូរសព្ទ
                    </div>
                  </>
                )}

                <table className="official-table text-[11px]">
                  <thead>
                    <tr>
                      <th className="w-10">ល.រ</th>
                      {rosterShowName && <th>គោត្តនាម និងនាម</th>}
                      {rosterShowGender && <th className="w-12">ភេទ</th>}
                      {rosterShowDuty && <th>តួនាទី</th>}
                      {rosterShowPhone && <th className="w-28">លេខទូរសព្ទ</th>}
                      {rosterShowSignCol && <th className="w-24">ហត្ថលេខា</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rosterTableRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={
                            1 +
                            (rosterShowName ? 1 : 0) +
                            (rosterShowGender ? 1 : 0) +
                            (rosterShowDuty ? 1 : 0) +
                            (rosterShowPhone ? 1 : 0) +
                            (rosterShowSignCol ? 1 : 0)
                          }
                          className="text-center py-6 text-slate-400"
                        >
                          មិនមានទិន្នន័យបុគ្គលិកទេ
                        </td>
                      </tr>
                    ) : (
                      rosterTableRows.map((r) => (
                        <tr key={r.no}>
                          <td className="text-center tabular-nums">{toKhmerNum(r.no)}</td>
                          {rosterShowName && <td className="font-bold whitespace-nowrap">{r.nameKh}</td>}
                          {rosterShowGender && <td className="text-center">{r.gender}</td>}
                          {rosterShowDuty && <td>{r.duty}</td>}
                          {rosterShowPhone && (
                            <td className="text-center font-mono-num whitespace-nowrap">{r.phone}</td>
                          )}
                          {rosterShowSignCol && <td />}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                {!rosterTableOnly && (
                  <div className="text-[11px] font-semibold text-slate-700 pt-1">
                    សរុបបុគ្គលិកក្នុងតារាង៖ {toKhmerNum(rosterTableRows.filter((r) => Boolean(r.nameKh)).length)} នាក់
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Saved Standalone Attendance Sheets */}
        {listSectionTab === 'STANDALONE_ATT' && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th>កាលបរិច្ឆេទ / វេន</th>
                  <th>ចំណងជើងបញ្ជីវត្តមាន</th>
                  <th>ទីកន្លែង / ការកំណត់តារាង</th>
                  <th className="w-36">បើក / សកម្មភាព</th>
                </tr>
              </thead>
              <tbody>
                {standaloneAttDocs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-slate-500">
                      <div>មិនទាន់មានតារាងបញ្ជីវត្តមានដោយឡែកទេ</div>
                      <button
                        type="button"
                        onClick={() => openStandaloneAttendanceModal()}
                        className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>បង្កើតតារាងវត្តមានដោយឡែកឥឡូវនេះ</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  standaloneAttDocs.map((doc, idx) => (
                    <tr key={doc.id}>
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="text-center whitespace-nowrap">
                        <div className="font-mono-num font-semibold">{doc.date}</div>
                        <div className="text-[11px] text-slate-500">{doc.shift}</div>
                      </td>
                      <td>
                        <div className="font-bold text-slate-900">{doc.title}</div>
                        {doc.chairPerson && (
                          <div className="text-[11px] text-slate-500">អធិបតី៖ {doc.chairPerson}</div>
                        )}
                      </td>
                      <td className="text-xs text-slate-600">
                        <div>{doc.locName || '-'}</div>
                        <div className="text-[11px] text-slate-500">
                          {[
                            doc.showName !== false ? 'ឈ្មោះ' : '',
                            doc.showDuty !== false ? 'តួនាទី' : '',
                            doc.showPhone !== false ? 'លេខទូរសព្ទ' : '',
                            doc.tableOnly ? 'បង្ហាញតែតារាង' : 'ទម្រង់ A4 ពេញ',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td className="text-center whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => openStandaloneAttendanceModal(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold text-[11px] hover:bg-emerald-100"
                        >
                          <ClipboardList className="w-3.5 h-3.5" />
                          <span>បើក / បោះពុម្ព</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmAction('លុបតារាងបញ្ជីវត្តមានដោយឡែកនេះ?')) {
                              await apiDelete(`/api/meetings/standalone-attendance/${doc.id}`);
                              load();
                            }
                          }}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="លុប"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 4: Saved Standalone Minutes */}
        {listSectionTab === 'STANDALONE_MIN' && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="official-table">
              <thead>
                <tr>
                  <th className="w-10">ល.រ</th>
                  <th>កាលបរិច្ឆេទ / ម៉ោង</th>
                  <th>ប្រធានបទកំណត់ហេតុ</th>
                  <th>ទីកន្លែង / អធិបតី</th>
                  <th className="w-36">បើក / សកម្មភាព</th>
                </tr>
              </thead>
              <tbody>
                {standaloneMinDocs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-8 text-slate-500">
                      <div>មិនទាន់មានកំណត់ហេតុដោយឡែកទេ</div>
                      <button
                        type="button"
                        onClick={() => openStandaloneMinutesModal()}
                        className="mt-2 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>បង្កើតកំណត់ហេតុដោយឡែកឥឡូវនេះ</span>
                      </button>
                    </td>
                  </tr>
                ) : (
                  standaloneMinDocs.map((doc, idx) => (
                    <tr key={doc.id}>
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="text-center whitespace-nowrap">
                        <div className="font-mono-num font-semibold">{doc.date}</div>
                        <div className="font-mono-num text-[11px] text-slate-500">
                          {doc.openingTime || '08:00'} - {doc.closingTime || '11:00'}
                        </div>
                      </td>
                      <td>
                        <div className="font-bold text-slate-900">{doc.title}</div>
                        <div className="text-[11px] text-slate-500">
                          របៀបវារៈ {toKhmerNum(doc.agendaNotes?.length || 0)} ចំណុច
                        </div>
                      </td>
                      <td className="text-xs text-slate-600">
                        <div>{doc.locName || '-'}</div>
                        {doc.chairPerson && (
                          <div className="text-[11px] text-slate-500">អធិបតី៖ {doc.chairPerson}</div>
                        )}
                      </td>
                      <td className="text-center whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => openStandaloneMinutesModal(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 font-bold text-[11px] hover:bg-blue-100"
                        >
                          <BookOpenCheck className="w-3.5 h-3.5" />
                          <span>បើក / បោះពុម្ព</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmAction('លុបកំណត់ហេតុដោយឡែកនេះ?')) {
                              await apiDelete(`/api/meetings/standalone-minutes/${doc.id}`);
                              load();
                            }
                          }}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                          title="លុប"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal 1: Meeting Attendance Sheet (Scheduled Meeting OR Standalone, Excel, Print & PDF) */}
      {(attModalMeeting || attModalStandaloneOpen) && activeAttMeta && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 md:p-5">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden">
            <div className="bg-emerald-800 text-white px-4 md:px-5 py-3 flex items-center justify-between gap-3 shrink-0">
              <div className="font-bold text-sm truncate">
                {activeAttMeta.isStandalone
                  ? `📋 បង្កើតតារាងបញ្ជីវត្តមានដោយឡែក៖ ${activeAttMeta.title || 'តារាងវត្តមាន'}`
                  : `📋 បញ្ជីវត្តមានកិច្ចប្រជុំ៖ ${activeAttMeta.title}`}
              </div>
              <button
                type="button"
                onClick={closeAttendanceModal}
                className="p-1.5 rounded-lg hover:bg-white/15 shrink-0"
                aria-label="បិទផ្ទាំងបញ្ជីវត្តមាន"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Standalone Metadata Form (only when opened in standalone mode) */}
            {activeAttMeta.isStandalone && (
              <div className="px-4 md:px-5 py-2.5 bg-emerald-50/70 border-b border-emerald-200 space-y-2 text-xs shrink-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                  <div className="lg:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-0.5">ចំណងជើង / កម្មវិធី</label>
                    <input
                      type="text"
                      value={stAttTitle}
                      onChange={(e) => setStAttTitle(e.target.value)}
                      placeholder="ឧ. បញ្ជីវត្តមានប្រជុំបច្ចេកទេស..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-0.5">កាលបរិច្ឆេទ</label>
                    <input
                      type="date"
                      value={stAttDate}
                      onChange={(e) => setStAttDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-0.5">វេន</label>
                    <select
                      value={stAttShift}
                      onChange={(e) => setStAttShift(e.target.value as 'វេនព្រឹក' | 'វេនរសៀល' | 'ពេញមួយថ្ងៃ')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="វេនព្រឹក">វេនព្រឹក</option>
                      <option value="វេនរសៀល">វេនរសៀល</option>
                      <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-0.5">ទីកន្លែង</label>
                    <input
                      type="text"
                      value={stAttLoc}
                      onChange={(e) => setStAttLoc(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-0.5">គណៈអធិបតី</label>
                    <input
                      type="text"
                      value={stAttChair}
                      onChange={(e) => setStAttChair(e.target.value)}
                      placeholder="ឈ្មោះ..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">អ្នកចូលរួម៖</span>
                    <select
                      value={stAttPartMode}
                      onChange={(e) => {
                        const mode = e.target.value as 'ALL' | 'CUSTOM' | 'BLANK';
                        setStAttPartMode(mode);
                        setAttBlankRows(mode === 'BLANK');
                      }}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="ALL">បុគ្គលិកទាំងអស់ ({toKhmerNum(staffList.length)})</option>
                      <option value="CUSTOM">ជ្រើសរើសជាក់លាក់ ({toKhmerNum(stAttSelectedParts.length)})</option>
                      <option value="BLANK">តារាងទទេ (មិនបំពេញឈ្មោះ)</option>
                    </select>
                    <input
                      type="text"
                      value={stAttRecorder}
                      onChange={(e) => setStAttRecorder(e.target.value)}
                      placeholder="អ្នកធ្វើតារាង..."
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white w-44"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={savingStandaloneAtt}
                    onClick={handleSaveStandaloneAtt}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold shadow-xs disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingStandaloneAtt ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកតារាងវត្តមាន'}</span>
                  </button>
                </div>
                {stAttPartMode === 'CUSTOM' && (
                  <div className="bg-white border border-slate-200 rounded-lg p-2 space-y-1.5">
                    <input
                      type="text"
                      value={stAttPartSearch}
                      onChange={(e) => setStAttPartSearch(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះបុគ្គលិក..."
                      className="w-full px-2.5 py-1 rounded border border-slate-300 bg-white text-xs"
                    />
                    <div className="max-h-24 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1">
                      {filteredStAttStaff.map((s) => (
                        <label key={s.id} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={stAttSelectedParts.includes(s.nameKh)}
                            onChange={(e) => {
                              setStAttSelectedParts((prev) =>
                                e.target.checked
                                  ? [...prev, s.nameKh]
                                  : prev.filter((n) => n !== s.nameKh)
                              );
                            }}
                          />
                          <span className="truncate">{s.nameKh}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Column & Table-Only Toolbar */}
            <div className="px-4 md:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttName}
                    onChange={(e) => setShowAttName(e.target.checked)}
                  />
                  <span>ឈ្មោះ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttGender}
                    onChange={(e) => setShowAttGender(e.target.checked)}
                  />
                  <span>ភេទ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttDuty}
                    onChange={(e) => setShowAttDuty(e.target.checked)}
                  />
                  <span>តួនាទី</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttPhone}
                    onChange={(e) => setShowAttPhone(e.target.checked)}
                  />
                  <span>លេខទូរសព្ទ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttTime}
                    onChange={(e) => setShowAttTime(e.target.checked)}
                  />
                  <span>ម៉ោងចូល-ចេញ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAttSignCol}
                    onChange={(e) => setShowAttSignCol(e.target.checked)}
                  />
                  <span>ហត្ថលេខា</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attBlankRows}
                    onChange={(e) => {
                      setAttBlankRows(e.target.checked);
                      if (activeAttMeta.isStandalone) {
                        setStAttPartMode(e.target.checked ? 'BLANK' : 'ALL');
                      }
                    }}
                  />
                  <span>តារាងទទេ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={padTo50}
                    onChange={(e) => setPadTo50(e.target.checked)}
                  />
                  <span>ដល់ ៥០ ជួរ</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-bold text-purple-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attTableOnly}
                    onChange={(e) => setAttTableOnly(e.target.checked)}
                  />
                  <span>បង្ហាញតែតារាង</span>
                </label>
              </div>
              <ExportActionBar
                onExportExcel={() => {
                  const orgParentLine = [orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ');
                  const headerRow: string[] = ['ល.រ'];
                  if (showAttName) headerRow.push('គោត្តនាម និងនាម');
                  if (showAttGender) headerRow.push('ភេទ');
                  if (showAttDuty) headerRow.push('តួនាទី');
                  if (showAttPhone) headerRow.push('លេខទូរសព្ទ');
                  if (showAttTime) headerRow.push('ម៉ោងចូល', 'ម៉ោងចេញ');
                  if (showAttSignCol) headerRow.push('ហត្ថលេខា');

                  const bodyRows = attSheetRows.map((r) => {
                    const rowCols: (string | number)[] = [r.no];
                    if (showAttName) rowCols.push(r.nameKh);
                    if (showAttGender) rowCols.push(r.gender);
                    if (showAttDuty) rowCols.push(r.duty);
                    if (showAttPhone) rowCols.push(r.phone);
                    if (showAttTime) rowCols.push(r.inTime, r.outTime);
                    if (showAttSignCol) rowCols.push(r.present ? '✓ វត្តមាន' : '');
                    return rowCols;
                  });

                  const aoa: (string | number)[][] = attTableOnly
                    ? [headerRow, ...bodyRows]
                    : [
                        ['ព្រះរាជាណាចក្រកម្ពុជា'],
                        ['ជាតិ សាសនា ព្រះមហាក្សត្រ'],
                        [orgParentLine || orgInfo.orgName],
                        [orgInfo.orgName],
                        [`បញ្ជីវត្តមាន៖ ${activeAttMeta.title}`],
                        [
                          `ថ្ងៃទី ${activeAttMeta.date} (${activeAttMeta.shift}) · ទីកន្លែង៖ ${activeAttMeta.locName || '-'}${activeAttMeta.chairPerson ? ` · អធិបតី៖ ${activeAttMeta.chairPerson}` : ''}`,
                        ],
                        headerRow,
                        ...bodyRows,
                      ];

                  const cols: { wch: number }[] = [{ wch: 6 }];
                  if (showAttName) cols.push({ wch: 24 });
                  if (showAttGender) cols.push({ wch: 8 });
                  if (showAttDuty) cols.push({ wch: 22 });
                  if (showAttPhone) cols.push({ wch: 15 });
                  if (showAttTime) cols.push({ wch: 11 }, { wch: 11 });
                  if (showAttSignCol) cols.push({ wch: 16 });

                  exportAoAToExcel(aoa, 'MeetingAttendance', `វត្តមាន_${activeAttMeta.date}.xlsx`, { cols });
                }}
                showPrint
                onPrint={() => {
                  void printMeetingAttendanceA4({
                    title: activeAttMeta.title,
                    date: activeAttMeta.date,
                    shift: activeAttMeta.shift,
                    locName: activeAttMeta.locName,
                    chairPerson: activeAttMeta.chairPerson,
                    recorder: activeAttMeta.recorder,
                    orgInfo,
                    rows: attSheetRows,
                    showName: showAttName,
                    showGender: showAttGender,
                    showDuty: showAttDuty,
                    showPhone: showAttPhone,
                    showAttTime,
                    showSignCol: showAttSignCol,
                    tableOnly: attTableOnly,
                    recorderFallback: user.nameKh,
                  });
                }}
                printRef={attPdfRef}
                fileName={`បញ្ជីវត្តមាន_${activeAttMeta.date}`}
                orientation="portrait"
                shareTitle={`បញ្ជីវត្តមាន៖ ${activeAttMeta.title}`}
                shareText={`កាលបរិច្ឆេទ ${activeAttMeta.date} (${activeAttMeta.shift})`}
                compact
              />
            </div>

            <div className="p-3 md:p-5 overflow-auto bg-slate-100 flex-1">
              <div
                ref={attPdfRef}
                className="a4-sheet-surface bg-white max-w-[794px] w-full min-w-[660px] mx-auto p-6 md:p-8 rounded-lg border border-slate-300 shadow-sm space-y-3 text-slate-900"
              >
                {!attTableOnly && (
                  <>
                    <div className="text-center font-muol text-[13px] leading-relaxed text-slate-900 space-y-0.5">
                      <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                      <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                      <div className="font-siemreap text-[11px] tracking-[0.14em] text-slate-700 pt-0.5">
                        ──────❖──────
                      </div>
                    </div>
                    <div className="flex items-start justify-between gap-4 text-[11px] leading-relaxed">
                      <div className="font-bold text-slate-900">
                        {(orgInfo.parentOrg || orgInfo.district) && (
                          <div>{[orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ')}</div>
                        )}
                        <div>{orgInfo.orgName}</div>
                      </div>
                      <div className="text-right text-slate-800">
                        <div>
                          ថ្ងៃទី <span className="font-mono-num font-bold">{activeAttMeta.date}</span> ({activeAttMeta.shift})
                        </div>
                        <div>ទីកន្លែង៖ {activeAttMeta.locName || '-'}</div>
                        {activeAttMeta.chairPerson && (
                          <div>អធិបតី៖ {activeAttMeta.chairPerson}</div>
                        )}
                      </div>
                    </div>
                    <div className="text-center py-1 space-y-0.5">
                      <div className="font-muol text-[14px] text-slate-900">
                        បញ្ជីវត្តមាន
                      </div>
                      {activeAttMeta.title && (
                        <div className="text-[12px] font-bold text-slate-900">
                          {activeAttMeta.title}
                        </div>
                      )}
                    </div>
                  </>
                )}
                <table className="official-table text-[11px]">
                  <thead>
                    <tr>
                      <th className="w-9">ល.រ</th>
                      {showAttName && <th>គោត្តនាម និងនាម</th>}
                      {showAttGender && <th className="w-11">ភេទ</th>}
                      {showAttDuty && <th>តួនាទី</th>}
                      {showAttPhone && <th className="w-24">លេខទូរសព្ទ</th>}
                      {showAttTime && <th className="w-[68px]">ម៉ោងចូល</th>}
                      {showAttTime && <th className="w-[68px]">ម៉ោងចេញ</th>}
                      {showAttSignCol && <th className="w-24">ហត្ថលេខា</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {attSheetRows.map((r) => (
                      <tr key={r.no}>
                        <td className="text-center tabular-nums">{toKhmerNum(r.no)}</td>
                        {showAttName && <td className="font-bold whitespace-nowrap">{r.nameKh}</td>}
                        {showAttGender && <td className="text-center">{r.gender}</td>}
                        {showAttDuty && <td>{r.duty}</td>}
                        {showAttPhone && <td className="text-center font-mono-num whitespace-nowrap">{r.phone}</td>}
                        {showAttTime && (
                          <td className="text-center font-mono-num text-emerald-700 font-bold">
                            {r.inTime}
                          </td>
                        )}
                        {showAttTime && (
                          <td className="text-center font-mono-num text-orange-700 font-bold">
                            {r.outTime}
                          </td>
                        )}
                        {showAttSignCol && <td className="text-center">{r.present ? '✓ វត្តមាន' : ''}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!attTableOnly && (
                  <>
                    <div className="text-[11px] font-semibold text-slate-700 pt-1">
                      សរុបបុគ្គលិកក្នុងបញ្ជី៖ {toKhmerNum(attSheetRows.filter((r) => Boolean(r.nameKh)).length)} នាក់ · មានវត្តមាន៖{' '}
                      {toKhmerNum(attSheetRows.filter((r) => r.present).length)} នាក់
                    </div>
                    {(() => {
                      const attDates = getKhmerFormattedDates(activeAttMeta.date || undefined, orgInfo.placeShort);
                      return (
                        <div className="grid grid-cols-2 gap-6 pt-4 text-center text-[11px] text-slate-900">
                          <div>
                            <div className="font-bold">បានឃើញ និងឯកភាព</div>
                            <div className="font-bold mt-1">នាយកសាលា</div>
                            <div className="h-14" />
                            <div className="font-bold">{activeAttMeta.chairPerson || ''}</div>
                          </div>
                          <div>
                            <div>{attDates.lunarLine}</div>
                            <div>{attDates.solarLine}</div>
                            <div className="font-bold mt-1">អ្នកធ្វើតារាង</div>
                            <div className="h-10" />
                            <div className="font-bold">{activeAttMeta.recorder || user.nameKh}</div>
                          </div>
                        </div>
                      );
                    })()}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Meeting Minutes Editor & Live A4 PDF/Print Preview (Scheduled OR Standalone) */}
      {(minModalMeeting || minModalStandaloneOpen) && (() => {
        const activeMinTitle = minModalStandaloneOpen
          ? stMinTitle || 'កំណត់ហេតុប្រជុំ'
          : minModalMeeting?.title || '';
        const activeMinDate = minModalStandaloneOpen ? stMinDate : minModalMeeting?.date || '';
        const activeMinLoc = minModalStandaloneOpen
          ? stMinLoc || orgInfo.orgName
          : minModalMeeting?.locName || orgInfo.orgName;
        const activeMinChair = minModalStandaloneOpen
          ? stMinChair
          : minModalMeeting?.chairPerson || '';
        const activeMinRecorder = minModalStandaloneOpen
          ? stMinRecorder || user.nameKh
          : minModalMeeting?.recorder || user.nameKh;

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 md:p-5">
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden">
              <div className="bg-blue-800 text-white px-5 py-3 flex items-center justify-between gap-3 shrink-0">
                <div className="font-bold text-sm truncate">
                  {minModalStandaloneOpen
                    ? `📝 បង្កើតកំណត់ហេតុដោយឡែក៖ ${activeMinTitle}`
                    : `📝 កំណត់ហេតុប្រជុំ៖ ${activeMinTitle}`}
                </div>
                <button type="button" onClick={closeMinutesModal} className="p-1 rounded hover:bg-white/15 shrink-0">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1 bg-slate-100">
                {/* Editor Column */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                  <div className="font-bold text-sm text-slate-900">កែសម្រួលខ្លឹមសារកំណត់ហេតុ</div>
                  {minModalStandaloneOpen && (
                    <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-2.5 space-y-2">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ប្រធានបទ / ចំណងជើងកំណត់ហេតុ *</label>
                        <input
                          type="text"
                          value={stMinTitle}
                          onChange={(e) => setStMinTitle(e.target.value)}
                          placeholder="ឧ. កិច្ចប្រជុំបូកសរុបលទ្ធផលការងារ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-0.5">កាលបរិច្ឆេទ</label>
                          <input
                            type="date"
                            value={stMinDate}
                            onChange={(e) => setStMinDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-0.5">ទីកន្លែងប្រជុំ</label>
                          <input
                            type="text"
                            value={stMinLoc}
                            onChange={(e) => setStMinLoc(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-0.5">គណៈអធិបតី / ប្រធាន</label>
                          <input
                            type="text"
                            value={stMinChair}
                            onChange={(e) => setStMinChair(e.target.value)}
                            placeholder="ឈ្មោះ..."
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-0.5">អ្នកកត់ត្រា</label>
                          <input
                            type="text"
                            value={stMinRecorder}
                            onChange={(e) => setStMinRecorder(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ម៉ោងបើកអង្គប្រជុំ</label>
                      <input
                        type="time"
                        value={minOpeningTime}
                        onChange={(e) => setMinOpeningTime(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ម៉ោងបិទអង្គប្រជុំ</label>
                      <input
                        type="time"
                        value={minClosingTime}
                        onChange={(e) => setMinClosingTime(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono-num"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">១. សមាសភាពចូលរួម</label>
                    <textarea
                      rows={2}
                      value={minAttendeeSummary}
                      onChange={(e) => setMinAttendeeSummary(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-700">២. របៀបវារៈ និងលទ្ធផលពិភាក្សា</span>
                      <button
                        type="button"
                        onClick={() =>
                          setMinAgendaNotes((prev) => [...prev, { item: '', discussion: '', resolution: '' }])
                        }
                        className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold"
                      >
                        + បន្ថែម
                      </button>
                    </div>
                    {minAgendaNotes.map((ag, idx) => (
                      <div key={idx} className="border border-slate-200 rounded-lg p-2.5 space-y-1.5 bg-slate-50">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={ag.item}
                            onChange={(e) => {
                              const next = [...minAgendaNotes];
                              next[idx] = { ...next[idx], item: e.target.value };
                              setMinAgendaNotes(next);
                            }}
                            placeholder={`របៀបវារៈទី ${idx + 1}`}
                            className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white font-bold"
                          />
                          {minAgendaNotes.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setMinAgendaNotes((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1 text-red-600 hover:bg-red-50 rounded"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <textarea
                          rows={2}
                          value={ag.discussion}
                          onChange={(e) => {
                            const next = [...minAgendaNotes];
                            next[idx] = { ...next[idx], discussion: e.target.value };
                            setMinAgendaNotes(next);
                          }}
                          placeholder="ខ្លឹមសារពិភាក្សា..."
                          className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                        />
                        <textarea
                          rows={2}
                          value={ag.resolution}
                          onChange={(e) => {
                            const next = [...minAgendaNotes];
                            next[idx] = { ...next[idx], resolution: e.target.value };
                            setMinAgendaNotes(next);
                          }}
                          placeholder="សេចក្ដីសម្រេច..."
                          className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                        />
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-0.5">៣. សេចក្ដីបញ្ចប់</label>
                    <textarea
                      rows={2}
                      value={minConclusion}
                      onChange={(e) => setMinConclusion(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300"
                    />
                  </div>
                  <div className="space-y-2">
                    <KhmerDateInput
                      dateValue={minRefDate}
                      lunarValue={minLunarDate}
                      solarValue={minSignDate}
                      placeShort={orgInfo.placeShort}
                      dateLabel="ថ្ងៃកំណត់ហេតុ (បំប្លែងចន្ទគតិស្វ័យប្រវត្តិ)"
                      lunarLabel="ថ្ងៃចន្ទគតិ..."
                      solarLabel="ថ្ងៃសុរិយគតិ..."
                      compact
                      onChange={(next) => {
                        setMinRefDate(next.date);
                        setMinLunarDate(next.lunarDate);
                        setMinSignDate(next.solarDate);
                      }}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={minRecorderTitle}
                        onChange={(e) => setMinRecorderTitle(e.target.value)}
                        placeholder="តួនាទីអ្នកធ្វើកំណត់ហេតុ"
                        className="px-2 py-1.5 rounded-lg border border-slate-300"
                      />
                      <input
                        type="text"
                        value={minChairTitle}
                        onChange={(e) => setMinChairTitle(e.target.value)}
                        placeholder="តួនាទីប្រធានអង្គប្រជុំ"
                        className="px-2 py-1.5 rounded-lg border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={handleSaveMinutes}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-blue-700 text-white font-bold text-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>រក្សាទុកកំណត់ហេតុ</span>
                    </button>
                    <ExportActionBar
                      showPrint
                      onPrint={() => {
                        const chairSigRaw = findEmployeeSignatureUrl(activeMinChair, staffList);
                        const recSigRaw = findEmployeeSignatureUrl(activeMinRecorder, staffList);
                        void printMeetingMinutesA4({
                          title: activeMinTitle,
                          date: activeMinDate,
                          locName: activeMinLoc,
                          chairPerson: activeMinChair,
                          recorder: activeMinRecorder,
                          openingTime: minOpeningTime,
                          closingTime: minClosingTime,
                          attendeeSummary: minAttendeeSummary,
                          agendaNotes: minAgendaNotes,
                          conclusion: minConclusion,
                          chairTitle: minChairTitle,
                          recorderTitle: minRecorderTitle,
                          lunarDate: minLunarDate,
                          signDate: minSignDate,
                          orgInfo,
                          chairSignatureUrl: chairSigRaw ? resolveSafeSignatureSrc(chairSigRaw) : '',
                          recorderSignatureUrl: recSigRaw ? resolveSafeSignatureSrc(recSigRaw) : '',
                        });
                      }}
                      printRef={minPdfRef}
                      fileName={`កំណត់ហេតុប្រជុំ_${activeMinDate}`}
                      shareTitle={`កំណត់ហេតុប្រជុំ៖ ${activeMinTitle}`}
                      shareText={`ថ្ងៃទី ${activeMinDate} (${minOpeningTime} - ${minClosingTime})`}
                      compact
                    />
                  </div>
                </div>

                {/* Live A4 Preview */}
                <div
                  ref={minPdfRef}
                  className="a4-sheet-surface bg-white rounded-xl border border-slate-300 p-6 text-xs text-slate-900 space-y-3 leading-relaxed"
                >
                  <div className="text-center font-muol text-xs space-y-0.5">
                    <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                    <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                    <div className="font-siemreap text-[11px] tracking-[0.14em] text-slate-700 pt-0.5">
                      ──────❖──────
                    </div>
                  </div>
                  <div className="font-bold">
                    <div>{[orgInfo.parentOrg, orgInfo.district].filter(Boolean).join(' ')}</div>
                    <div>{orgInfo.orgName}</div>
                  </div>
                  <div className="text-center font-muol text-sm py-1">
                    កំណត់ហេតុ
                    <div className="text-xs font-siemreap font-bold mt-0.5">
                      ស្ដីពី៖ {activeMinTitle}
                    </div>
                  </div>
                  <p>
                    នៅថ្ងៃទី <b>{activeMinDate}</b> វេលាម៉ោង <b>{minOpeningTime}</b> នៅ{' '}
                    <b>{activeMinLoc}</b> មានរៀបចំកិច្ចប្រជុំស្ដីពី{' '}
                    <b>{activeMinTitle}</b> ក្រោមអធិបតីភាពរបស់{' '}
                    <b>{activeMinChair || 'គណៈគ្រប់គ្រងសាលា'}</b>។
                  </p>
                  <div>
                    <div className="font-bold">១. សមាសភាពចូលរួម៖</div>
                    <div className="pl-3 whitespace-pre-line">{minAttendeeSummary}</div>
                  </div>
                  <div>
                    <div className="font-bold">២. របៀបវារៈ និងលទ្ធផលពិភាក្សា៖</div>
                    <div className="pl-3 space-y-2 mt-1">
                      {minAgendaNotes.map((ag, idx) => (
                        <div key={idx} className="space-y-0.5">
                          <div className="font-bold">
                            - របៀបវារៈទី {toKhmerNum(idx + 1)}៖ {ag.item}
                          </div>
                          {ag.discussion && (
                            <div className="pl-3 whitespace-pre-line">
                              <b>ការពិភាក្សា៖</b> {ag.discussion}
                            </div>
                          )}
                          {ag.resolution && (
                            <div className="pl-3 whitespace-pre-line">
                              <b>សេចក្ដីសម្រេច៖</b> {ag.resolution}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="font-bold">៣. សេចក្ដីបញ្ចប់៖</div>
                    <div className="pl-3 whitespace-pre-line">
                      {minConclusion} អង្គប្រជុំបានបិទបញ្ចប់នៅម៉ោង <b>{minClosingTime}</b> នាថ្ងៃខែឆ្នាំដដែល។
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-6 text-center">
                    <div>
                      <div className="font-bold">បានឃើញ និងឯកភាព</div>
                      <div className="font-bold mt-1">{minChairTitle}</div>
                      <StaffSignatureBlock
                        signerName={activeMinChair}
                        staffList={staffList}
                        align="center"
                      />
                      <div className="font-bold">{activeMinChair}</div>
                    </div>
                    <div>
                      <div>{minLunarDate}</div>
                      <div>{minSignDate}</div>
                      <div className="font-bold mt-1">{minRecorderTitle}</div>
                      <StaffSignatureBlock
                        signerName={activeMinRecorder}
                        staffList={staffList}
                        compact
                        align="center"
                      />
                      <div className="font-bold">{activeMinRecorder}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

/* ===================== ATTENDANCE REPORT ===================== */
export function AttendanceReportView({
  orgInfo,
  staffList,
  attendance,
  leaves,
  missions,
}: {
  orgInfo: OrgInfo;
  staffList: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRecord[];
  missions: MissionRecord[];
}) {
  const [monthFilter, setMonthFilter] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const pdfRef = useRef<HTMLDivElement>(null);

  const summaryRows = useMemo(() => {
    return staffList.map((emp, idx) => {
      const myAtt = attendance.filter(
        (a) => a.employee === emp.nameKh && (!monthFilter || a.date.startsWith(monthFilter)) && a.type === 'ចូល'
      );
      const onTime = myAtt.filter((a) => a.status.includes('ទាន់ពេល')).length;
      const late = myAtt.filter((a) => a.status.includes('យឺត')).length;
      const leaveDays = leaves
        .filter(
          (l) =>
            l.employee === emp.nameKh &&
            l.status === 'APPROVED' &&
            (!monthFilter || l.startDate.startsWith(monthFilter))
        )
        .reduce((s, l) => s + (Number(l.days) || 1), 0);
      const missionDays = missions
        .filter((m) => m.employee === emp.nameKh && (!monthFilter || m.fromDate.startsWith(monthFilter)))
        .reduce((s, m) => s + (Number(m.days) || 1), 0);

      return {
        no: idx + 1,
        nameKh: emp.nameKh,
        duty: emp.duty || 'បុគ្គលិក',
        totalIn: myAtt.length,
        onTime,
        late,
        leaveDays,
        missionDays,
      };
    });
  }, [staffList, attendance, leaves, missions, monthFilter]);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-muol text-sm md:text-base text-slate-900">📊 របាយការណ៍វត្តមានសរុប</h2>
          <p className="text-xs text-slate-500">សង្ខេបវត្តមាន យឺត ច្បាប់ និងបេសកកម្មតាមបុគ្គលិកនីមួយៗ</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 font-mono-num"
          />
          <ExportActionBar
            onExportExcel={() => {
              const rows = summaryRows.map((r) => ({
                'ល.រ': r.no,
                'គោត្តនាម-នាម': r.nameKh,
                តួនាទី: r.duty,
                ចុះវត្តមានសរុប: r.totalIn,
                ទាន់ពេល: r.onTime,
                យឺត: r.late,
                'សុំច្បាប់ (ថ្ងៃ)': r.leaveDays,
                'បេសកកម្ម (ថ្ងៃ)': r.missionDays,
              }));
              exportObjectsToExcel(rows, 'AttendanceSummary', `របាយការណ៍វត្តមាន_${monthFilter}.xlsx`);
            }}
            printRef={pdfRef}
            fileName={`របាយការណ៍វត្តមាន_${monthFilter}`}
            shareTitle={`របាយការណ៍វត្តមានសរុប ខែ ${monthFilter}`}
            shareText={`${orgInfo.orgName} — បុគ្គលិក ${summaryRows.length} នាក់`}
            compact
          />
        </div>
      </div>

      <div ref={pdfRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200 p-2">
        <div className="text-center font-bold text-xs mb-2">
          {orgInfo.orgName} — របាយការណ៍វត្តមានប្រចាំខែ {monthFilter}
        </div>
        <table className="official-table">
          <thead>
            <tr>
              <th>ល.រ</th>
              <th>គោត្តនាម-នាម</th>
              <th>តួនាទី</th>
              <th>ចុះចូលសរុប</th>
              <th>ទាន់ពេល</th>
              <th>យឺត</th>
              <th>សុំច្បាប់ (ថ្ងៃ)</th>
              <th>បេសកកម្ម (ថ្ងៃ)</th>
            </tr>
          </thead>
          <tbody>
            {summaryRows.map((r) => (
              <tr key={r.nameKh}>
                <td className="text-center">{toKhmerNum(r.no)}</td>
                <td className="font-bold">{r.nameKh}</td>
                <td>{r.duty}</td>
                <td className="text-center font-bold">{toKhmerNum(r.totalIn)}</td>
                <td className="text-center text-emerald-700 font-bold">{toKhmerNum(r.onTime)}</td>
                <td className="text-center text-red-600 font-bold">{toKhmerNum(r.late)}</td>
                <td className="text-center text-purple-700 font-bold">{toKhmerNum(r.leaveDays)}</td>
                <td className="text-center text-sky-700 font-bold">{toKhmerNum(r.missionDays)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ===================== SCHEDULE CONFIG VIEW ===================== */
export function ScheduleConfigView({
  staffList,
  onChanged,
}: {
  staffList: Employee[];
  onChanged: () => void;
}) {
  const { notify } = useUi();
  const [selectedName, setSelectedName] = useState(staffList[0]?.nameKh || '');
  const emp = staffList.find((e) => e.nameKh === selectedName) || staffList[0];

  const [mIn, setMIn] = useState(emp?.morningIn || '07:00');
  const [mOut, setMOut] = useState(emp?.morningOut || '11:30');
  const [aIn, setAIn] = useState(emp?.afternoonIn || '13:30');
  const [aOut, setAOut] = useState(emp?.afternoonOut || '17:00');
  const [isDenied, setIsDenied] = useState(Boolean(emp?.isDenied));

  useEffect(() => {
    if (emp) {
      setMIn(emp.morningIn || '07:00');
      setMOut(emp.morningOut || '11:30');
      setAIn(emp.afternoonIn || '13:30');
      setAOut(emp.afternoonOut || '17:00');
      setIsDenied(Boolean(emp.isDenied));
    }
  }, [emp]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiPost<{ success: boolean; message: string }>('/api/schedules/save', {
      employeeName: selectedName,
      morningIn: mIn,
      morningOut: mOut,
      afternoonIn: aIn,
      afternoonOut: aOut,
      isDenied,
    });
    if (res.success) {
      notify(res.message, 'success');
      onChanged();
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
      <h2 className="font-muol text-sm md:text-base text-slate-900 flex items-center gap-2">
        <Clock className="w-5 h-5 text-blue-700" />
        <span>កំណត់ម៉ោងការងារបុគ្គលិក (Admin)</span>
      </h2>
      <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs items-end">
        <div className="lg:col-span-2">
          <label className="block font-bold text-slate-700 mb-1">ជ្រើសរើសបុគ្គលិក</label>
          <select
            value={selectedName}
            onChange={(e) => setSelectedName(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
          >
            {staffList.map((e) => (
              <option key={e.id} value={e.nameKh}>
                {e.nameKh}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">ចូលព្រឹក</label>
          <input type="time" value={mIn} onChange={(e) => setMIn(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono-num" />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">ចេញព្រឹក</label>
          <input type="time" value={mOut} onChange={(e) => setMOut(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono-num" />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">ចូលរសៀល</label>
          <input type="time" value={aIn} onChange={(e) => setAIn(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono-num" />
        </div>
        <div>
          <label className="block font-bold text-slate-700 mb-1">ចេញរសៀល</label>
          <input type="time" value={aOut} onChange={(e) => setAOut(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-mono-num" />
        </div>
        <div className="lg:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 font-semibold text-red-700 cursor-pointer">
            <input type="checkbox" checked={isDenied} onChange={(e) => setIsDenied(e.target.checked)} className="w-4 h-4" />
            <span>ផ្អាក/បិទសិទ្ធិចុះវត្តមានគណនីនេះ</span>
          </label>
          <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white font-bold">
            <Save className="w-3.5 h-3.5" />
            <span>រក្សាទុកម៉ោងការងារ</span>
          </button>
        </div>
      </form>
    </section>
  );
}
