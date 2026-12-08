import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type { OrgInfo } from '../types.ts';
import { getTodayYMDLocal, toKhmerNum } from './khmer.ts';
import { rewriteExternalImagesToProxy, waitForImagesAndPrewarmProxies } from './export.ts';

export interface PdfDailyRow {
  no: string;
  name: string;
  gender: string;
  duty: string;
  subject: string;
  isDenied: boolean;
  morningOff: boolean;
  afternoonOff: boolean;
  morningStatus?: string;
  afternoonStatus?: string;
  mIn: string;
  mOut: string;
  aIn: string;
  aOut: string;
  lateText: string;
  earlyText: string;
  certText: string;
  otherText: string;
}

export interface PdfPeriodRow {
  no: string;
  name: string;
  gender: string;
  duty: string;
  isDenied: boolean;
  workingDays?: number;
  presentDays: number;
  totalAbsent: number;
  leaveDays: number;
  absentDays: number;
  lateCount: number;
  earlyCount: number;
  missionDays: number;
  leaveType: string;
  leaveReason?: string;
  missionName?: string;
}

export interface PdfDetailedRow {
  date: string;
  empName: string;
  department: string;
  timeDetails: string;
  statusTags: Array<{ code: string; label: string }>;
  isAbsent: boolean;
  isLate: boolean;
  isEarly: boolean;
  note: string;
}

export interface OfficialAttendancePdfOptions {
  periodType: 'daily' | 'weekly' | 'monthly';
  orgInfo: OrgInfo;
  stampUrl?: string;
  dateTitleKh?: string;
  periodSubtitle?: string;
  lunarLine: string;
  solarLine: string;
  signTitle: string;
  fileName: string;
  dailyRows?: PdfDailyRow[];
  dailySummary?: {
    totalAbsent: { total: number; female: number };
    withLeave: { total: number; female: number };
    withoutLeave: { total: number; female: number };
    unpaidLeave: { total: number; female: number };
    otherAbsent: { total: number; female: number };
  };
  periodRows?: PdfPeriodRow[];
  periodTotals?: {
    workingDays?: number;
    presentDays: number;
    totalAbsent: number;
    leaveDays: number;
    absentDays: number;
    lateCount: number;
    earlyCount: number;
    missionDays: number;
  };
}

export interface DetailedAttendancePdfOptions {
  orgInfo: OrgInfo;
  stampUrl?: string;
  subtitle: string;
  lunarLine: string;
  solarLine: string;
  signTitle: string;
  fileName: string;
  rows: PdfDetailedRow[];
  counts: { total: number; absent: number; late: number; early: number };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeStampUrl(url?: string): string {
  const s = String(url || '').trim();
  if (!s) return '';
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(s) || /^https?:\/\//i.test(s) || s.startsWith('/')) {
    return s;
  }
  return '';
}

function sanitizeFileName(raw: string): string {
  const cleaned = String(raw || 'attendance-report')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFileName(fileName);
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      document.body.removeChild(a);
    } catch {
      // ignore
    }
    URL.revokeObjectURL(url);
  }, 5000);
}

async function waitImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          setTimeout(done, 2500);
        })
    )
  );
}

// Render array of standalone A4 landscape HTML page strings into a crisp multi-page jsPDF document
async function renderPagesToLandscapePdf(pageHtmlList: string[], fileName: string): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }

  // A4 Landscape aspect ratio: 297mm x 210mm => 1122px x 793px at 96dpi
  const PAGE_W_PX = 1122;
  const PAGE_H_PX = 793;

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-99999px';
  host.style.top = '0';
  host.style.width = `${PAGE_W_PX}px`;
  host.style.backgroundColor = '#ffffff';
  host.style.zIndex = '-1';
  host.style.pointerEvents = 'none';
  document.body.appendChild(host);

  try {
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let i = 0; i < pageHtmlList.length; i++) {
      host.innerHTML = pageHtmlList[i];
      await waitImages(host);
      await waitForImagesAndPrewarmProxies(host);

      const pageNode = host.firstElementChild as HTMLElement | null;
      if (!pageNode) continue;

      const canvas = await html2canvas(pageNode, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        width: PAGE_W_PX,
        height: Math.max(PAGE_H_PX, pageNode.scrollHeight),
        windowWidth: PAGE_W_PX + 40,
        scrollX: 0,
        scrollY: 0,
        onclone: (_doc, clonedEl) => {
          rewriteExternalImagesToProxy(clonedEl);
        },
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      if (i > 0) pdf.addPage();

      // Fit cleanly inside A4 page while preserving aspect ratio
      const ratio = canvas.height / canvas.width;
      const targetW = pdfW;
      const targetH = Math.min(pdfH, targetW * ratio);
      pdf.addImage(imgData, 'JPEG', 0, 0, targetW, targetH, undefined, 'FAST');
    }

    const blob = pdf.output('blob');
    triggerDownload(blob, fileName);
  } finally {
    try {
      document.body.removeChild(host);
    } catch {
      // ignore
    }
  }
}

function buildOfficialHeaderHtml(orgInfo: OrgInfo, title: string, subtitle: string): string {
  const topLeftLine1 = `${orgInfo.parentOrg || ''}${orgInfo.district ? ` ${orgInfo.district}` : ''}`.trim();
  return `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
      <div style="text-align:left;line-height:1.55;font-size:11.5px;color:#0f172a;">
        <div style="font-weight:700;">${escapeHtml(topLeftLine1)}</div>
        <div style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)}</div>
      </div>
      <div style="text-align:center;line-height:1.5;color:#0f172a;font-family:'Khmer OS Muol Light','Moul',serif;">
        <div style="font-size:12.5px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div style="font-size:11.5px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        <div style="font-size:10px;color:#1e40af;letter-spacing:3px;margin-top:-1px;">— ❖ —</div>
      </div>
    </div>
    <div style="text-align:center;margin-bottom:10px;padding-bottom:7px;border-bottom:1.5px solid #1e3a8a;">
      <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:13.5px;color:#0f172a;letter-spacing:0.2px;">
        ${escapeHtml(title)}
      </div>
      <div style="font-size:11.5px;font-weight:700;color:#334155;margin-top:2px;">
        ${escapeHtml(subtitle)}
      </div>
    </div>
  `;
}

function buildPageFooterHtml(orgName: string, pageNum: number, totalPages: number): string {
  return `
    <div style="margin-top:auto;padding-top:8px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;font-size:9.5px;color:#64748b;">
      <div>${escapeHtml(orgName)} • នាំចេញថ្ងៃទី ${escapeHtml(getTodayYMDLocal())}</div>
      <div style="font-weight:700;color:#334155;">ទំព័រ ${toKhmerNum(pageNum)} / ${toKhmerNum(totalPages)}</div>
    </div>
  `;
}

function buildSignatureBlockHtml(
  lunarLine: string,
  solarLine: string,
  signTitle: string,
  stampUrl?: string
): string {
  const safeStamp = sanitizeStampUrl(stampUrl);
  return `
    <div style="text-align:center;min-width:265px;line-height:1.6;font-size:11px;color:#0f172a;position:relative;">
      <div>${escapeHtml(lunarLine)}</div>
      <div>${escapeHtml(solarLine)}</div>
      <div style="font-family:'Khmer OS Muol Light','Moul',serif;font-size:11.5px;margin-top:3px;color:#0f172a;">
        ${escapeHtml(signTitle)}
      </div>
      ${
        safeStamp
          ? `<img src="${escapeHtml(safeStamp)}" alt="ត្រាសាលា" style="width:74px;height:74px;object-fit:contain;margin:4px auto 0;display:block;opacity:0.9;" />`
          : '<div style="height:46px;"></div>'
      }
    </div>
  `;
}

function wrapA4LandscapePage(innerHtml: string): string {
  return `
    <div style="width:1122px;min-height:793px;box-sizing:border-box;padding:28px 34px 22px 34px;background:#ffffff;color:#0f172a;font-family:'Khmer OS Siemreap','Siemreap',system-ui,sans-serif;display:flex;flex-direction:column;">
      ${innerHtml}
    </div>
  `;
}

function formatDailySessionCell(timeVal: string, status: string | undefined, fallbackOff: boolean): { text: string; bg: string; color: string } {
  if (timeVal) return { text: timeVal, bg: '#ffffff', color: '#0f172a' };
  if (status === 'LEAVE') return { text: 'ច្បាប់', bg: '#f3e8ff', color: '#581c87' };
  if (status === 'MISSION') return { text: 'បេសកកម្ម', bg: '#e0f2fe', color: '#0c4a6e' };
  if (status === 'OFF') return { text: 'OFF', bg: '#f1f5f9', color: '#64748b' };
  if (status === 'ABSENT') return { text: 'អវត្តមាន', bg: '#fef2f2', color: '#b91c1c' };
  if (fallbackOff) return { text: '', bg: '#eff6ff', color: '#1e40af' };
  return { text: '', bg: '#ffffff', color: '#0f172a' };
}

function chunkRows<T>(rows: T[], firstPageCount: number, nextPageCount: number): T[][] {
  if (rows.length === 0) return [[]];
  const chunks: T[][] = [];
  chunks.push(rows.slice(0, firstPageCount));
  let idx = firstPageCount;
  while (idx < rows.length) {
    chunks.push(rows.slice(idx, idx + nextPageCount));
    idx += nextPageCount;
  }
  return chunks;
}

export async function exportOfficialAttendancePdf(opts: OfficialAttendancePdfOptions): Promise<void> {
  const { orgInfo, periodType, lunarLine, solarLine, signTitle, stampUrl, fileName } = opts;

  const title =
    periodType === 'daily'
      ? 'សម្រង់វត្តមាន ប្រចាំថ្ងៃ របស់មន្ត្រីរាជការស៊ីវិល'
      : periodType === 'weekly'
      ? 'សម្រង់វត្តមាន ប្រចាំសប្តាហ៍ របស់មន្ត្រីរាជការស៊ីវិល'
      : 'សម្រង់វត្តមាន ប្រចាំខែ របស់មន្ត្រីរាជការស៊ីវិល';

  const subtitle =
    periodType === 'daily' ? opts.dateTitleKh || getTodayYMDLocal() : opts.periodSubtitle || '';

  const pages: string[] = [];

  if (periodType === 'daily') {
    const rows = opts.dailyRows || [];
    const s = opts.dailySummary;
    // Leave generous vertical room for header on page 1 and summary/signature on last page
    const chunks = chunkRows(rows, 15, 20);
    // If last chunk is very full, push signature onto a clean final block only if needed
    const lastChunk = chunks[chunks.length - 1] || [];
    const needsExtraSignPage =
      (chunks.length === 1 && lastChunk.length > 12) || (chunks.length > 1 && lastChunk.length > 15);
    const totalPages = chunks.length + (needsExtraSignPage ? 1 : 0);

    const tableHead = `
      <thead>
        <tr style="background:#eff6ff;color:#1e3a8a;">
          <th rowspan="3" style="border:1px solid #475569;padding:4px 3px;text-align:center;width:30px;">ល.រ</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 6px;text-align:left;min-width:138px;">គោត្តនាម និងនាម</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 3px;text-align:center;width:34px;">ភេទ</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 5px;text-align:center;width:82px;">តួនាទីភារកិច្ច</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 5px;text-align:center;width:82px;">មុខវិជ្ជា</th>
          <th colspan="4" style="border:1px solid #475569;padding:3px;text-align:center;">ម៉ោងចូល / ចេញ</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:72px;">មកយឺត</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:72px;">ចេញមុន</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:78px;">លិខិតបញ្ជាក់</th>
          <th rowspan="3" style="border:1px solid #475569;padding:4px 6px;text-align:center;">ផ្សេងៗ</th>
        </tr>
        <tr style="background:#f8fafc;color:#1e293b;">
          <th colspan="2" style="border:1px solid #475569;padding:2px 3px;text-align:center;">ព្រឹក</th>
          <th colspan="2" style="border:1px solid #475569;padding:2px 3px;text-align:center;">រសៀល</th>
        </tr>
        <tr style="background:#f8fafc;color:#334155;">
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:54px;">ចូល</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:54px;">ចេញ</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:54px;">ចូល</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:54px;">ចេញ</th>
        </tr>
      </thead>
    `;

    const summarySignBlock = `
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-top:14px;gap:20px;">
        ${
          s
            ? `
          <div style="min-width:290px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 12px;background:#f8fafc;font-size:10.5px;line-height:1.7;">
            <div style="font-weight:700;color:#1e3a8a;border-bottom:1px solid #e2e8f0;padding-bottom:3px;margin-bottom:4px;">សង្ខេបអវត្តមានប្រចាំថ្ងៃ</div>
            <div style="display:flex;justify-content:space-between;"><span>សរុបអវត្តមាន</span><span><b>${toKhmerNum(s.totalAbsent.total)}</b> នាក់ (ស្រី <b>${toKhmerNum(s.totalAbsent.female)}</b>)</span></div>
            <div style="display:flex;justify-content:space-between;"><span>មានច្បាប់</span><span><b>${toKhmerNum(s.withLeave.total)}</b> នាក់ (ស្រី <b>${toKhmerNum(s.withLeave.female)}</b>)</span></div>
            <div style="display:flex;justify-content:space-between;"><span>គ្មានច្បាប់</span><span><b>${toKhmerNum(s.withoutLeave.total)}</b> នាក់ (ស្រី <b>${toKhmerNum(s.withoutLeave.female)}</b>)</span></div>
            <div style="display:flex;justify-content:space-between;"><span>ទំនេរគ្មានបៀវត្ស</span><span><b>${toKhmerNum(s.unpaidLeave.total)}</b> នាក់ (ស្រី <b>${toKhmerNum(s.unpaidLeave.female)}</b>)</span></div>
            <div style="display:flex;justify-content:space-between;"><span>ផ្សេងៗ</span><span><b>${toKhmerNum(s.otherAbsent.total)}</b> នាក់ (ស្រី <b>${toKhmerNum(s.otherAbsent.female)}</b>)</span></div>
          </div>
        `
            : '<div></div>'
        }
        ${buildSignatureBlockHtml(lunarLine, solarLine, signTitle, stampUrl)}
      </div>
    `;

    chunks.forEach((chunk, pageIdx) => {
      const isFirst = pageIdx === 0;
      const isLastTablePage = pageIdx === chunks.length - 1;
      const bodyHtml = chunk
        .map((r, rIdx) => {
          const rowBg = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
          const isShadeSub =
            !r.subject && ['នាយក', 'នាយករង', 'លេខាធិការ', 'គណនេយ្យ', 'លេខា'].includes(r.duty);
          if (r.isDenied) {
            return `
              <tr style="background:${rowBg};">
                <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.no)}</td>
                <td style="border:1px solid #64748b;padding:4px 6px;font-weight:700;white-space:nowrap;">${escapeHtml(r.name)}</td>
                <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.gender)}</td>
                <td style="border:1px solid #64748b;padding:4px 5px;text-align:center;">${escapeHtml(r.duty)}</td>
                <td style="border:1px solid #64748b;padding:4px;background:#0369a1;"></td>
                <td colspan="8" style="border:1px solid #64748b;padding:4px 6px;text-align:center;color:#64748b;">${escapeHtml(r.otherText)}</td>
              </tr>
            `;
          }
          const mIn = formatDailySessionCell(r.mIn, r.morningStatus, r.morningOff);
          const mOut = formatDailySessionCell(r.mOut, r.morningStatus, r.morningOff);
          const aIn = formatDailySessionCell(r.aIn, r.afternoonStatus, r.afternoonOff);
          const aOut = formatDailySessionCell(r.aOut, r.afternoonStatus, r.afternoonOff);
          return `
            <tr style="background:${rowBg};">
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.no)}</td>
              <td style="border:1px solid #64748b;padding:4px 6px;font-weight:700;white-space:nowrap;">${escapeHtml(r.name)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.gender)}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;text-align:center;">${escapeHtml(r.duty)}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;text-align:center;${isShadeSub ? 'background:#0369a1;' : ''}">${isShadeSub ? '' : escapeHtml(r.subject)}</td>
              <td style="border:1px solid #64748b;padding:4px 2px;text-align:center;font-weight:700;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;font-size:9.5px;background:${mIn.bg};color:${mIn.color};">${escapeHtml(mIn.text)}</td>
              <td style="border:1px solid #64748b;padding:4px 2px;text-align:center;font-weight:700;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;font-size:9.5px;background:${mOut.bg};color:${mOut.color};">${escapeHtml(mOut.text)}</td>
              <td style="border:1px solid #64748b;padding:4px 2px;text-align:center;font-weight:700;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;font-size:9.5px;background:${aIn.bg};color:${aIn.color};">${escapeHtml(aIn.text)}</td>
              <td style="border:1px solid #64748b;padding:4px 2px;text-align:center;font-weight:700;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;font-size:9.5px;background:${aOut.bg};color:${aOut.color};">${escapeHtml(aOut.text)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#b45309;font-weight:600;">${escapeHtml(r.lateText)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#1d4ed8;font-weight:600;">${escapeHtml(r.earlyText)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;font-weight:600;">${escapeHtml(r.certText)}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;font-size:9.5px;">${escapeHtml(r.otherText)}</td>
            </tr>
          `;
        })
        .join('');

      const headerBlock = isFirst
        ? buildOfficialHeaderHtml(orgInfo, title, subtitle)
        : `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;padding-bottom:5px;border-bottom:1px solid #cbd5e1;font-size:11px;">
            <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — ${escapeHtml(title)} (ត)</span>
            <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
          </div>`;

      pages.push(
        wrapA4LandscapePage(`
          ${headerBlock}
          <table style="width:100%;border-collapse:collapse;font-size:10px;line-height:1.35;">
            ${tableHead}
            <tbody>${bodyHtml}</tbody>
          </table>
          ${isLastTablePage && !needsExtraSignPage ? summarySignBlock : ''}
          ${buildPageFooterHtml(orgInfo.orgName, pageIdx + 1, totalPages)}
        `)
      );
    });

    if (needsExtraSignPage) {
      pages.push(
        wrapA4LandscapePage(`
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px;padding-bottom:6px;border-bottom:1.5px solid #1e3a8a;font-size:11.5px;">
            <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — សង្ខេប និងការបញ្ជាក់</span>
            <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
          </div>
          ${summarySignBlock}
          ${buildPageFooterHtml(orgInfo.orgName, totalPages, totalPages)}
        `)
      );
    }
  } else {
    // Weekly or Monthly Report
    const rows = opts.periodRows || [];
    const t = opts.periodTotals;
    const chunks = chunkRows(rows, 14, 20);
    const lastChunk = chunks[chunks.length - 1] || [];
    const needsExtraSignPage =
      (chunks.length === 1 && lastChunk.length > 11) || (chunks.length > 1 && lastChunk.length > 15);
    const totalPages = chunks.length + (needsExtraSignPage ? 1 : 0);

    const kpiStripHtml = t
      ? `
      <div style="display:grid;grid-template-columns:repeat(6,1fr);border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;margin-bottom:10px;background:#f8fafc;">
        <div style="padding:6px 10px;border-right:1px solid #cbd5e1;">
          <div style="font-size:9.5px;color:#64748b;">បុគ្គលិកសរុប</div>
          <div style="font-size:13px;font-weight:700;color:#0f172a;">${toKhmerNum(rows.length)} នាក់</div>
        </div>
        <div style="padding:6px 10px;border-right:1px solid #cbd5e1;">
          <div style="font-size:9.5px;color:#64748b;">វត្តមានសរុប</div>
          <div style="font-size:13px;font-weight:700;color:#047857;">${toKhmerNum(t.presentDays)} ថ្ងៃ</div>
        </div>
        <div style="padding:6px 10px;border-right:1px solid #cbd5e1;">
          <div style="font-size:9.5px;color:#64748b;">បេសកកម្ម</div>
          <div style="font-size:13px;font-weight:700;color:#0369a1;">${toKhmerNum(t.missionDays)} ថ្ងៃ</div>
        </div>
        <div style="padding:6px 10px;border-right:1px solid #cbd5e1;">
          <div style="font-size:9.5px;color:#64748b;">សុំច្បាប់</div>
          <div style="font-size:13px;font-weight:700;color:#6b21a8;">${toKhmerNum(t.leaveDays)} ថ្ងៃ</div>
        </div>
        <div style="padding:6px 10px;border-right:1px solid #cbd5e1;">
          <div style="font-size:9.5px;color:#64748b;">អវត្តមានគ្មានច្បាប់</div>
          <div style="font-size:13px;font-weight:700;color:#b91c1c;">${toKhmerNum(t.absentDays)} ថ្ងៃ</div>
        </div>
        <div style="padding:6px 10px;">
          <div style="font-size:9.5px;color:#64748b;">មកយឺត / ចេញមុន</div>
          <div style="font-size:13px;font-weight:700;color:#b45309;">${toKhmerNum(t.lateCount)} / ${toKhmerNum(t.earlyCount)}</div>
        </div>
      </div>
    `
      : '';

    const tableHead = `
      <thead>
        <tr style="background:#eff6ff;color:#1e3a8a;">
          <th rowspan="2" style="border:1px solid #475569;padding:4px 3px;text-align:center;width:30px;">ល.រ</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 6px;text-align:left;min-width:140px;">គោត្តនាម និងនាម</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 3px;text-align:center;width:34px;">ភេទ</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 5px;text-align:center;width:82px;">តួនាទី</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:56px;">ថ្ងៃធ្វើការ</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:54px;">វត្តមាន</th>
          <th colspan="3" style="border:1px solid #475569;padding:3px;text-align:center;">អវត្តមាន</th>
          <th colspan="2" style="border:1px solid #475569;padding:3px;text-align:center;">ម៉ោងវត្តមាន</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 4px;text-align:center;width:54px;">បេសកកម្ម</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 5px;text-align:left;">មូលហេតុសុំច្បាប់</th>
          <th rowspan="2" style="border:1px solid #475569;padding:4px 5px;text-align:left;">ឈ្មោះបេសកកម្ម</th>
        </tr>
        <tr style="background:#f8fafc;color:#334155;">
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:44px;">សរុប</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:50px;">សុំច្បាប់</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:54px;">គ្មានច្បាប់</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:48px;">មកយឺត</th>
          <th style="border:1px solid #475569;padding:2px 3px;text-align:center;width:48px;">ចេញមុន</th>
        </tr>
      </thead>
    `;

    const totalsRowHtml = t
      ? `
      <tr style="background:#dbeafe;font-weight:700;color:#0f172a;">
        <td colspan="4" style="border:1px solid #475569;padding:5px 8px;text-align:right;">សរុបរួមបុគ្គលិកទាំងអស់៖</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;">${toKhmerNum(t.workingDays ?? 0)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#047857;">${toKhmerNum(t.presentDays)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;">${toKhmerNum(t.totalAbsent)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#6b21a8;">${toKhmerNum(t.leaveDays)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#b91c1c;">${toKhmerNum(t.absentDays)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#b45309;">${toKhmerNum(t.lateCount)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#1d4ed8;">${toKhmerNum(t.earlyCount)}</td>
        <td style="border:1px solid #475569;padding:5px 3px;text-align:center;color:#0369a1;">${toKhmerNum(t.missionDays)}</td>
        <td colspan="2" style="border:1px solid #475569;padding:5px 3px;"></td>
      </tr>
    `
      : '';

    const signSection = `
      <div style="display:flex;justify-content:flex-end;margin-top:14px;">
        ${buildSignatureBlockHtml(lunarLine, solarLine, signTitle, stampUrl)}
      </div>
    `;

    chunks.forEach((chunk, pageIdx) => {
      const isFirst = pageIdx === 0;
      const isLastTablePage = pageIdx === chunks.length - 1;
      const bodyHtml = chunk
        .map((r, rIdx) => {
          const rowBg = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
          if (r.isDenied) {
            return `
              <tr style="background:${rowBg};">
                <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.no)}</td>
                <td style="border:1px solid #64748b;padding:4px 6px;font-weight:700;white-space:nowrap;">${escapeHtml(r.name)}</td>
                <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.gender)}</td>
                <td style="border:1px solid #64748b;padding:4px 5px;text-align:center;">${escapeHtml(r.duty)}</td>
                <td colspan="10" style="border:1px solid #64748b;padding:4px 6px;text-align:center;color:#64748b;">${escapeHtml(r.leaveType)}</td>
              </tr>
            `;
          }
          return `
            <tr style="background:${rowBg};">
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.no)}</td>
              <td style="border:1px solid #64748b;padding:4px 6px;font-weight:700;white-space:nowrap;">${escapeHtml(r.name)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;">${escapeHtml(r.gender)}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;text-align:center;">${escapeHtml(r.duty)}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;font-weight:700;">${(r.workingDays ?? 0) > 0 ? toKhmerNum(r.workingDays!) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;font-weight:700;color:#047857;">${r.presentDays > 0 ? toKhmerNum(r.presentDays) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;font-weight:700;">${r.totalAbsent > 0 ? toKhmerNum(r.totalAbsent) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#6b21a8;">${r.leaveDays > 0 ? toKhmerNum(r.leaveDays) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#b91c1c;font-weight:600;">${r.absentDays > 0 ? toKhmerNum(r.absentDays) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#b45309;">${r.lateCount > 0 ? toKhmerNum(r.lateCount) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;color:#1d4ed8;">${r.earlyCount > 0 ? toKhmerNum(r.earlyCount) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 3px;text-align:center;font-weight:700;color:#0369a1;">${r.missionDays > 0 ? toKhmerNum(r.missionDays) : ''}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;font-size:9.5px;color:#581c87;">${escapeHtml(r.leaveReason || r.leaveType)}</td>
              <td style="border:1px solid #64748b;padding:4px 5px;font-size:9.5px;color:#0c4a6e;">${escapeHtml(r.missionName || '')}</td>
            </tr>
          `;
        })
        .join('');

      const headerBlock = isFirst
        ? `${buildOfficialHeaderHtml(orgInfo, title, subtitle)}${kpiStripHtml}`
        : `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;padding-bottom:5px;border-bottom:1px solid #cbd5e1;font-size:11px;">
            <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — ${escapeHtml(title)} (ត)</span>
            <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
          </div>`;

      pages.push(
        wrapA4LandscapePage(`
          ${headerBlock}
          <table style="width:100%;border-collapse:collapse;font-size:10px;line-height:1.35;">
            ${tableHead}
            <tbody>
              ${bodyHtml}
              ${isLastTablePage ? totalsRowHtml : ''}
            </tbody>
          </table>
          ${isLastTablePage && !needsExtraSignPage ? signSection : ''}
          ${buildPageFooterHtml(orgInfo.orgName, pageIdx + 1, totalPages)}
        `)
      );
    });

    if (needsExtraSignPage) {
      pages.push(
        wrapA4LandscapePage(`
          <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px;padding-bottom:6px;border-bottom:1.5px solid #1e3a8a;font-size:11.5px;">
            <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — ការបញ្ជាក់ និងហត្ថលេខា</span>
            <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
          </div>
          ${signSection}
          ${buildPageFooterHtml(orgInfo.orgName, totalPages, totalPages)}
        `)
      );
    }
  }

  await renderPagesToLandscapePdf(pages, fileName);
}

export async function exportDetailedAttendancePdf(opts: DetailedAttendancePdfOptions): Promise<void> {
  const { orgInfo, subtitle, lunarLine, solarLine, signTitle, stampUrl, fileName, rows, counts } = opts;
  const chunks = chunkRows(rows, 14, 19);
  const lastChunk = chunks[chunks.length - 1] || [];
  const needsExtraSignPage =
    (chunks.length === 1 && lastChunk.length > 11) || (chunks.length > 1 && lastChunk.length > 15);
  const totalPages = chunks.length + (needsExtraSignPage ? 1 : 0);

  const kpiStrip = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;margin-bottom:10px;background:#f8fafc;">
      <div style="padding:6px 12px;border-right:1px solid #cbd5e1;">
        <div style="font-size:9.5px;color:#64748b;">កំណត់ត្រាសរុប</div>
        <div style="font-size:13px;font-weight:700;color:#0f172a;">${toKhmerNum(counts.total)}</div>
      </div>
      <div style="padding:6px 12px;border-right:1px solid #cbd5e1;">
        <div style="font-size:9.5px;color:#64748b;">អវត្តមាន</div>
        <div style="font-size:13px;font-weight:700;color:#b91c1c;">${toKhmerNum(counts.absent)}</div>
      </div>
      <div style="padding:6px 12px;border-right:1px solid #cbd5e1;">
        <div style="font-size:9.5px;color:#64748b;">មកយឺត</div>
        <div style="font-size:13px;font-weight:700;color:#b45309;">${toKhmerNum(counts.late)}</div>
      </div>
      <div style="padding:6px 12px;">
        <div style="font-size:9.5px;color:#64748b;">ចេញមុន</div>
        <div style="font-size:13px;font-weight:700;color:#1d4ed8;">${toKhmerNum(counts.early)}</div>
      </div>
    </div>
  `;

  const tableHead = `
    <thead>
      <tr style="background:#eff6ff;color:#1e3a8a;">
        <th style="border:1px solid #475569;padding:5px 4px;text-align:center;width:36px;">ល.រ</th>
        <th style="border:1px solid #475569;padding:5px 6px;text-align:center;width:96px;">កាលបរិច្ឆេទ</th>
        <th style="border:1px solid #475569;padding:5px 8px;text-align:left;min-width:155px;">គោត្តនាម និងនាម</th>
        <th style="border:1px solid #475569;padding:5px 8px;text-align:left;width:130px;">ផ្នែក / តួនាទី</th>
        <th style="border:1px solid #475569;padding:5px 8px;text-align:left;width:185px;">ម៉ោងចូល / ចេញ</th>
        <th style="border:1px solid #475569;padding:5px 8px;text-align:left;width:155px;">ស្ថានភាព</th>
        <th style="border:1px solid #475569;padding:5px 8px;text-align:left;">សម្គាល់</th>
      </tr>
    </thead>
  `;

  const signSection = `
    <div style="display:flex;justify-content:flex-end;margin-top:14px;">
      ${buildSignatureBlockHtml(lunarLine, solarLine, signTitle, stampUrl)}
    </div>
  `;

  const pages: string[] = [];
  let runningIdx = 0;

  chunks.forEach((chunk, pageIdx) => {
    const isFirst = pageIdx === 0;
    const isLastTablePage = pageIdx === chunks.length - 1;
    const bodyHtml = chunk
      .map((r, rIdx) => {
        runningIdx += 1;
        const rowBg = rIdx % 2 === 1 ? '#f8fafc' : '#ffffff';
        const statusHtml = r.statusTags
          .map((t) => {
            const color =
              t.code === 'ABSENT'
                ? '#b91c1c'
                : t.code === 'LATE'
                ? '#b45309'
                : t.code === 'EARLY'
                ? '#1d4ed8'
                : t.code === 'PRESENT'
                ? '#047857'
                : t.code === 'LEAVE'
                ? '#6b21a8'
                : '#0369a1';
            return `<span style="color:${color};font-weight:700;">${escapeHtml(t.label)}</span>`;
          })
          .join(' • ');
        return `
          <tr style="background:${rowBg};">
            <td style="border:1px solid #64748b;padding:4px 4px;text-align:center;">${toKhmerNum(runningIdx)}</td>
            <td style="border:1px solid #64748b;padding:4px 6px;text-align:center;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;">${escapeHtml(r.date)}</td>
            <td style="border:1px solid #64748b;padding:4px 8px;font-weight:700;white-space:nowrap;">${escapeHtml(r.empName)}</td>
            <td style="border:1px solid #64748b;padding:4px 8px;">${escapeHtml(r.department)}</td>
            <td style="border:1px solid #64748b;padding:4px 8px;font-family:'JetBrains Mono','Khmer OS Siemreap',monospace;font-size:9.5px;">${escapeHtml(r.timeDetails)}</td>
            <td style="border:1px solid #64748b;padding:4px 8px;">${statusHtml}</td>
            <td style="border:1px solid #64748b;padding:4px 8px;font-size:9.5px;">${escapeHtml(r.note || '-')}</td>
          </tr>
        `;
      })
      .join('');

    const headerBlock = isFirst
      ? `${buildOfficialHeaderHtml(orgInfo, 'របាយការណ៍លម្អិតវត្តមានបុគ្គលិក', subtitle)}${kpiStrip}`
      : `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px;padding-bottom:5px;border-bottom:1px solid #cbd5e1;font-size:11px;">
          <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — របាយការណ៍លម្អិតវត្តមានបុគ្គលិក (ត)</span>
          <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
        </div>`;

    pages.push(
      wrapA4LandscapePage(`
        ${headerBlock}
        <table style="width:100%;border-collapse:collapse;font-size:10px;line-height:1.4;">
          ${tableHead}
          <tbody>${bodyHtml}</tbody>
        </table>
        ${isLastTablePage && !needsExtraSignPage ? signSection : ''}
        ${buildPageFooterHtml(orgInfo.orgName, pageIdx + 1, totalPages)}
      `)
    );
  });

  if (needsExtraSignPage) {
    pages.push(
      wrapA4LandscapePage(`
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px;padding-bottom:6px;border-bottom:1.5px solid #1e3a8a;font-size:11.5px;">
          <span style="font-weight:700;color:#1e3a8a;">${escapeHtml(orgInfo.orgName)} — ការបញ្ជាក់ និងហត្ថលេខា</span>
          <span style="color:#475569;font-weight:600;">${escapeHtml(subtitle)}</span>
        </div>
        ${signSection}
        ${buildPageFooterHtml(orgInfo.orgName, totalPages, totalPages)}
      `)
    );
  }

  await renderPagesToLandscapePdf(pages, fileName);
}
