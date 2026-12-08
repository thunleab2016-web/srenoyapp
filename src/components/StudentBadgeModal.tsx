import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  GraduationCap,
  Printer,
  QrCode,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { OrgInfo, StudentRecord } from '../types';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';

export function buildStudentQrUrl(student: StudentRecord): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${origin}/?student=${encodeURIComponent(student.id)}`;
}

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

async function generateQrMapForStudents(
  students: StudentRecord[],
  existingMap: Record<string, string> = {}
): Promise<Record<string, string>> {
  const next: Record<string, string> = { ...existingMap };
  const missing = students.filter((s) => !next[s.id]);
  if (missing.length === 0) return next;
  const pairs = await Promise.all(
    missing.map(async (stu) => {
      try {
        const url = await QRCode.toDataURL(buildStudentQrUrl(stu), {
          width: 240,
          margin: 1,
          errorCorrectionLevel: 'M',
        });
        return [stu.id, url] as const;
      } catch {
        return [stu.id, ''] as const;
      }
    })
  );
  pairs.forEach(([id, url]) => {
    if (url) next[id] = url;
  });
  return next;
}

function renderSingleBadgePrintHtml(
  student: StudentRecord,
  orgInfo: OrgInfo,
  academicYear: string,
  layout: 'portrait' | 'landscape',
  qrDataUrl?: string
): string {
  const initial = escapeHtml((student.studentName || 'ស').trim().slice(0, 1));
  const photoHtml = student.profile?.photo
    ? `<img src="${escapeHtml(student.profile.photo)}" alt="${escapeHtml(student.studentName)}" class="photo-img" />`
    : `<div class="photo-fallback">${initial}</div>`;
  const qrHtml = qrDataUrl
    ? `<img src="${qrDataUrl}" alt="QR" class="qr-img" />`
    : `<div class="qr-fallback">QR</div>`;

  if (layout === 'landscape') {
    return `<div class="card card-landscape">
      <div class="l-header">
        <div class="l-brand">
          <div class="l-emblem">🎓</div>
          <div class="l-org">
            <div class="l-org-name font-muol">${escapeHtml(orgInfo.orgName)}</div>
            <div class="l-org-sub">ប័ណ្ណសម្គាល់ខ្លួនសិស្ស · ឆ្នាំសិក្សា ${escapeHtml(academicYear)}</div>
          </div>
        </div>
        <div class="l-class">
          <div class="l-class-lbl">ថ្នាក់ទី</div>
          <div class="l-class-val">${escapeHtml(student.className)}</div>
        </div>
      </div>
      <div class="l-body">
        <div class="l-left">
          <div class="l-id-row">
            ${photoHtml}
            <div class="l-identity">
              <div class="l-name font-muol">${escapeHtml(student.studentName)}</div>
              <div class="l-code">ID: ${escapeHtml(student.studentId || student.id)}</div>
            </div>
          </div>
          <div class="l-meta">
            <div class="l-meta-row"><span>ភេទ៖</span><strong>${escapeHtml(student.gender || '—')}</strong></div>
            <div class="l-meta-row"><span>ថ្ងៃកំណើត៖</span><strong>${escapeHtml(student.dob || '—')}</strong></div>
          </div>
        </div>
        <div class="l-qr-col">
          <div class="qr-box">${qrHtml}</div>
          <div class="qr-caption">ស្កែនមើលព័ត៌មាន & ពិន្ទុ</div>
        </div>
      </div>
      <div class="l-footer">
        <span>${escapeHtml(orgInfo.district)}</span>
        <span>${escapeHtml(orgInfo.province)}</span>
      </div>
    </div>`;
  }

  return `<div class="card card-portrait">
    <div class="p-header">
      <div class="p-slot"></div>
      <div class="p-parent">${escapeHtml(orgInfo.parentOrg)}</div>
      <div class="p-org font-muol">${escapeHtml(orgInfo.orgName)}</div>
      <div class="p-sub">ផ្លាកឈ្មោះសិស្ស · ឆ្នាំសិក្សា ${escapeHtml(academicYear)}</div>
    </div>
    <div class="p-body">
      <div class="p-info">
        ${photoHtml}
        <div class="p-name font-muol">${escapeHtml(student.studentName)}</div>
        <div class="p-class">ថ្នាក់ទី ${escapeHtml(student.className)} · ភេទ ${escapeHtml(student.gender || '—')}</div>
        <div class="p-code">អត្តលេខ៖ ${escapeHtml(student.studentId || student.id)}</div>
        ${student.dob ? `<div class="p-dob">កំណើត៖ ${escapeHtml(student.dob)}</div>` : ''}
      </div>
      <div class="p-qr-wrap">
        <div class="qr-box">${qrHtml}</div>
        <div class="qr-caption">ស្កែន QR មើលព័ត៌មាន & លទ្ធផលសិក្សា</div>
      </div>
    </div>
    <div class="p-footer">${escapeHtml(orgInfo.district)} · ${escapeHtml(orgInfo.province)}</div>
  </div>`;
}

function buildStudentBadgePrintHtml(
  title: string,
  students: StudentRecord[],
  qrMap: Record<string, string>,
  orgInfo: OrgInfo,
  academicYear: string,
  layout: 'portrait' | 'landscape'
): string {
  const perPage = layout === 'portrait' ? 9 : 8;
  const pages: StudentRecord[][] = [];
  for (let i = 0; i < students.length; i += perPage) {
    pages.push(students.slice(i, i + perPage));
  }

  const pagesHtml = pages
    .map(
      (group, idx) => `<div class="print-page ${idx < pages.length - 1 ? 'page-break' : ''}">
        <div class="badge-grid ${layout === 'portrait' ? 'grid-portrait' : 'grid-landscape'}">
          ${group
            .map((stu) =>
              renderSingleBadgePrintHtml(stu, orgInfo, academicYear, layout, qrMap[stu.id])
            )
            .join('')}
        </div>
      </div>`
    )
    .join('');

  return `<!doctype html>
<html lang="km">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'Khmer OS Siemreap', 'Siemreap', system-ui, -apple-system, sans-serif;
    }
    .font-muol { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; }
    .print-page { width: 100%; }
    .page-break { page-break-after: always; break-after: page; }
    .badge-grid {
      display: grid;
      justify-content: center;
      align-content: start;
      gap: 4.5mm;
    }
    .grid-portrait { grid-template-columns: repeat(3, 54mm); }
    .grid-landscape { grid-template-columns: repeat(2, 86mm); }

    .card {
      background: #ffffff;
      border: 0.4mm solid #94a3b8;
      border-radius: 3mm;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .card-portrait { width: 54mm; height: 86mm; }
    .card-landscape { width: 86mm; height: 54mm; }

    /* Portrait CR80 (54mm x 86mm) */
    .p-header {
      background: #17356e;
      color: #ffffff;
      text-align: center;
      padding: 2.2mm 2mm 2mm;
      border-bottom: 0.7mm solid #d49b27;
    }
    .p-slot {
      width: 9mm;
      height: 1.4mm;
      border-radius: 999px;
      background: rgba(255,255,255,0.35);
      margin: 0 auto 1.4mm;
    }
    .p-parent { font-size: 5.5pt; color: #dbeafe; line-height: 1.25; }
    .p-org { font-size: 7.8pt; color: #ffffff; margin-top: 0.4mm; line-height: 1.35; }
    .p-sub { font-size: 6pt; color: #f5d076; font-weight: 700; margin-top: 0.4mm; }

    .p-body {
      flex: 1;
      padding: 2.2mm 2.5mm 1.6mm;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      text-align: center;
    }
    .p-info { width: 100%; }
    .card-portrait .photo-img,
    .card-portrait .photo-fallback {
      width: 14mm;
      height: 18.5mm;
      border-radius: 1.8mm;
      border: 0.35mm solid #cbd5e1;
      margin: 0 auto 1.2mm;
      display: block;
      object-fit: cover;
      background: #1b69c9;
    }
    .card-portrait .photo-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f1f5f9;
      color: #17356e;
      font-size: 13pt;
      font-weight: 700;
    }
    .p-name { font-size: 8.8pt; color: #17356e; line-height: 1.35; word-break: break-word; }
    .p-class { font-size: 7.4pt; font-weight: 700; color: #1e293b; margin-top: 0.6mm; }
    .p-code { font-size: 6.8pt; color: #475569; font-family: ui-monospace, monospace; margin-top: 0.4mm; }
    .p-dob { font-size: 6.4pt; color: #64748b; font-family: ui-monospace, monospace; margin-top: 0.3mm; }
    .p-qr-wrap { display: flex; flex-direction: column; align-items: center; margin-top: 1mm; }
    .card-portrait .qr-box { padding: 1mm; background: #fff; border: 0.3mm solid #cbd5e1; border-radius: 1.6mm; }
    .card-portrait .qr-img,
    .card-portrait .qr-fallback { width: 22mm; height: 22mm; display: block; }
    .p-footer {
      background: #f8fafc;
      border-top: 0.3mm solid #e2e8f0;
      padding: 1.1mm 2mm;
      text-align: center;
      font-size: 5.5pt;
      color: #64748b;
    }

    /* Landscape CR80 (86mm x 54mm) */
    .l-header {
      background: #17356e;
      color: #ffffff;
      padding: 2mm 3mm;
      border-bottom: 0.7mm solid #d49b27;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 2mm;
    }
    .l-brand { display: flex; align-items: center; gap: 2mm; min-width: 0; }
    .l-emblem {
      width: 6.5mm;
      height: 6.5mm;
      border-radius: 1.5mm;
      background: rgba(255,255,255,0.16);
      border: 0.3mm solid rgba(255,255,255,0.3);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 8.5pt;
      flex-shrink: 0;
    }
    .l-org { min-width: 0; line-height: 1.25; }
    .l-org-name { font-size: 7.5pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .l-org-sub { font-size: 5.8pt; color: #dbeafe; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .l-class { text-align: right; flex-shrink: 0; }
    .l-class-lbl { font-size: 5.8pt; color: #bfdbfe; line-height: 1; }
    .l-class-val { font-size: 9.5pt; font-weight: 700; color: #f5d076; line-height: 1.15; }

    .l-body {
      flex: 1;
      padding: 2.4mm 3mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 2.5mm;
    }
    .l-left { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1.6mm; }
    .l-id-row { display: flex; align-items: center; gap: 2.2mm; }
    .card-landscape .photo-img,
    .card-landscape .photo-fallback {
      width: 11.5mm;
      height: 15.2mm;
      border-radius: 1.6mm;
      border: 0.3mm solid #cbd5e1;
      object-fit: cover;
      background: #1b69c9;
      flex-shrink: 0;
    }
    .card-landscape .photo-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f1f5f9;
      color: #17356e;
      font-size: 11pt;
      font-weight: 700;
    }
    .l-identity { min-width: 0; }
    .l-name { font-size: 8.2pt; color: #17356e; line-height: 1.3; word-break: break-word; }
    .l-code { font-size: 6.8pt; color: #475569; font-family: ui-monospace, monospace; margin-top: 0.4mm; }
    .l-meta { border-top: 0.25mm solid #e2e8f0; padding-top: 1.2mm; font-size: 6.8pt; color: #334155; }
    .l-meta-row { display: flex; justify-content: space-between; gap: 2mm; line-height: 1.4; }
    .l-qr-col { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; }
    .card-landscape .qr-box { padding: 0.9mm; background: #fff; border: 0.3mm solid #cbd5e1; border-radius: 1.5mm; }
    .card-landscape .qr-img,
    .card-landscape .qr-fallback { width: 21mm; height: 21mm; display: block; }
    .l-footer {
      background: #f8fafc;
      border-top: 0.3mm solid #e2e8f0;
      padding: 1mm 3mm;
      display: flex;
      justify-content: space-between;
      font-size: 5.5pt;
      color: #64748b;
    }

    .qr-fallback {
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f1f5f9;
      color: #94a3b8;
      font-size: 7pt;
    }
    .qr-caption {
      font-size: 5.4pt;
      color: #475569;
      font-weight: 600;
      margin-top: 0.8mm;
      text-align: center;
      line-height: 1.2;
    }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;
}

async function printHtmlDocument(html: string): Promise<boolean> {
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
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  // Wait for all embedded images (student photos + QR codes) & fonts to finish loading
  const images = Array.from(doc.images);
  await Promise.race([
    Promise.all([
      ...images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
      ),
      doc.fonts ? doc.fonts.ready.catch(() => {}) : Promise.resolve(),
    ]),
    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
  ]);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  win.addEventListener('afterprint', cleanup, { once: true });
  window.setTimeout(cleanup, 60000);

  await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
  try {
    win.focus();
    win.print();
    return true;
  } catch {
    cleanup();
    return false;
  }
}

async function exportBadgesToA4Pdf(
  students: StudentRecord[],
  qrMap: Record<string, string>,
  orgInfo: OrgInfo,
  academicYear: string,
  layout: 'portrait' | 'landscape',
  filename: string
): Promise<void> {
  const perPage = layout === 'portrait' ? 9 : 8;
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = '794px'; // A4 width at 96dpi
  container.style.background = '#ffffff';
  container.style.padding = '28px';
  container.style.zIndex = '-1';
  document.body.appendChild(container);

  try {
    for (let start = 0; start < students.length; start += perPage) {
      const slice = students.slice(start, start + perPage);
      const html = buildStudentBadgePrintHtml(
        filename,
        slice,
        qrMap,
        orgInfo,
        academicYear,
        layout
      );
      const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/i);
      const bodyMatch = html.match(/<body>([\s\S]*?)<\/body>/i);

      container.innerHTML = `<style>${styleMatch ? styleMatch[1] : ''}</style>${bodyMatch ? bodyMatch[1] : ''}`;

      const imgs = Array.from(container.querySelectorAll('img'));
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
        new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
      ]);

      const canvas = await html2canvas(container, {
        scale: 2.2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const imgData = canvas.toDataURL('image/png');
      const pdfW = 210;
      const pdfH = (canvas.height * pdfW) / canvas.width;

      if (start > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, 0, pdfW, Math.min(297, pdfH));
    }

    pdf.save(filename);
  } finally {
    if (container.parentNode) container.parentNode.removeChild(container);
  }
}

interface StudentBadgeCardProps {
  student: StudentRecord;
  orgInfo: OrgInfo;
  academicYear: string;
  layout: 'portrait' | 'landscape';
  qrDataUrl?: string;
}

export function StudentBadgeCard({
  student,
  orgInfo,
  academicYear,
  layout,
  qrDataUrl,
}: StudentBadgeCardProps) {
  const initial = (student.studentName || 'ស').trim().slice(0, 1);

  if (layout === 'landscape') {
    return (
      <div
        className="student-badge-card bg-white text-slate-900 border border-slate-300 rounded-xl overflow-hidden shadow-xs flex flex-col justify-between break-inside-avoid select-none"
        style={{
          width: '326px',
          height: '206px',
          WebkitPrintColorAdjust: 'exact',
          printColorAdjust: 'exact',
        }}
      >
        {/* Top Institutional Banner */}
        <div className="bg-[#17356e] text-white px-3.5 py-2 border-b-2 border-[#d49b27] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-white/15 border border-white/30 flex items-center justify-center shrink-0">
              <GraduationCap className="w-4 h-4 text-[#f5d076]" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-muol text-[10.5px] truncate">{orgInfo.orgName}</div>
              <div className="text-[8.5px] text-blue-100 truncate">
                ប័ណ្ណសម្គាល់ខ្លួនសិស្ស · ឆ្នាំសិក្សា {academicYear}
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[9px] text-blue-200 leading-none">ថ្នាក់ទី</div>
            <div className="font-bold text-sm text-[#f5d076] leading-tight tabular-nums">
              {student.className}
            </div>
          </div>
        </div>

        {/* Body: Left Identity + Right QR */}
        <div className="flex-1 px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-center gap-2.5">
              {student.profile?.photo ? (
                <img
                  src={student.profile.photo}
                  alt={student.studentName}
                  referrerPolicy="no-referrer"
                  className="w-11 h-[58px] rounded-lg object-cover border border-slate-300 bg-[#1b69c9] shrink-0"
                />
              ) : (
                <div className="w-11 h-[58px] rounded-lg bg-slate-100 border border-slate-300 flex items-center justify-center font-bold text-sm text-[#17356e] shrink-0">
                  {initial}
                </div>
              )}
              <div className="min-w-0">
                <div className="font-muol text-[12px] text-[#17356e] leading-snug truncate">
                  {student.studentName}
                </div>
                <div className="text-[10px] font-mono-num text-slate-600">
                  ID: {student.studentId || student.id}
                </div>
              </div>
            </div>

            <div className="space-y-0.5 text-[10px] text-slate-700 pt-1 border-t border-slate-200">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">ភេទ៖</span>
                <span className="font-bold text-slate-900">{student.gender || '—'}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">ថ្ងៃកំណើត៖</span>
                <span className="font-semibold font-mono-num text-slate-900">
                  {student.dob || '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="shrink-0 flex flex-col items-center">
            <div className="p-1 bg-white border border-slate-300 rounded-lg">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR ${student.studentName}`}
                  className="w-[82px] h-[82px] block"
                />
              ) : (
                <div className="w-[82px] h-[82px] bg-slate-100 flex items-center justify-center text-[9px] text-slate-400">
                  QR
                </div>
              )}
            </div>
            <div className="text-[7.5px] text-slate-500 mt-0.5 text-center leading-tight">
              ស្កែនមើលព័ត៌មាន & ពិន្ទុ
            </div>
          </div>
        </div>

        {/* Bottom Footnote */}
        <div className="bg-slate-50 border-t border-slate-200 px-3 py-1 flex items-center justify-between text-[8px] text-slate-500">
          <span>{orgInfo.district}</span>
          <span>{orgInfo.province}</span>
        </div>
      </div>
    );
  }

  // Standard Portrait CR80 Student Lanyard Badge (54mm x 86mm ratio)
  return (
    <div
      className="student-badge-card bg-white text-slate-900 border border-slate-300 rounded-xl overflow-hidden shadow-xs flex flex-col justify-between break-inside-avoid select-none"
      style={{
        width: '224px',
        height: '352px',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
      }}
    >
      {/* Top Institutional Header */}
      <div className="bg-[#17356e] text-white px-3 pt-3 pb-2.5 text-center border-b-2 border-[#d49b27] relative">
        <div className="w-10 h-1.5 rounded-full bg-white/30 mx-auto mb-2" />
        <div className="text-[8px] text-blue-100 leading-tight">{orgInfo.parentOrg}</div>
        <div className="font-muol text-[11px] text-white mt-0.5 leading-snug">
          {orgInfo.orgName}
        </div>
        <div className="text-[8.5px] text-[#f5d076] font-semibold mt-0.5">
          ផ្លាកឈ្មោះសិស្ស · ឆ្នាំសិក្សា {academicYear}
        </div>
      </div>

      {/* Student Identity Section */}
      <div className="px-3.5 pt-3 pb-2 text-center flex-1 flex flex-col items-center justify-between">
        <div className="w-full space-y-1.5">
          {student.profile?.photo ? (
            <img
              src={student.profile.photo}
              alt={student.studentName}
              referrerPolicy="no-referrer"
              className="w-[54px] h-[72px] rounded-lg object-cover border border-slate-300 bg-[#1b69c9] mx-auto shadow-2xs"
            />
          ) : (
            <div className="w-[54px] h-[72px] rounded-lg bg-slate-100 border border-slate-300 mx-auto flex items-center justify-center font-bold text-lg text-[#17356e]">
              {initial}
            </div>
          )}
          <div className="font-muol text-[13px] text-[#17356e] leading-snug break-words">
            {student.studentName}
          </div>
          <div className="text-[11px] font-bold text-slate-800 tabular-nums">
            ថ្នាក់ទី {student.className} · ភេទ {student.gender || '—'}
          </div>
          <div className="text-[10px] text-slate-600 font-mono-num">
            អត្តលេខ៖ {student.studentId || student.id}
          </div>
          {student.dob && (
            <div className="text-[9.5px] text-slate-500 font-mono-num">
              កំណើត៖ {student.dob}
            </div>
          )}
        </div>

        {/* Scannable QR Code */}
        <div className="pt-2 flex flex-col items-center">
          <div className="p-1.5 bg-white border border-slate-300 rounded-lg">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR ${student.studentName}`}
                className="w-[96px] h-[96px] block"
              />
            ) : (
              <div className="w-[96px] h-[96px] bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
                QR
              </div>
            )}
          </div>
          <div className="text-[8.5px] font-semibold text-slate-600 mt-1 text-center leading-tight">
            ស្កែន QR មើលព័ត៌មាន & លទ្ធផលសិក្សា
          </div>
        </div>
      </div>

      {/* Footer Strip */}
      <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 text-center text-[8px] text-slate-500">
        {orgInfo.district} · {orgInfo.province}
      </div>
    </div>
  );
}

interface SingleStudentBadgeModalProps {
  student: StudentRecord | null;
  orgInfo: OrgInfo;
  academicYear: string;
  onClose: () => void;
  onOpenPreviewPortal: (student: StudentRecord) => void;
}

export function SingleStudentBadgeModal({
  student,
  orgInfo,
  academicYear,
  onClose,
  onOpenPreviewPortal,
}: SingleStudentBadgeModalProps) {
  const { notify } = useUi();
  const [layout, setLayout] = useState<'portrait' | 'landscape'>('portrait');
  const [qrUrl, setQrUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const cardWrapRef = useRef<HTMLDivElement>(null);

  const portalUrl = useMemo(() => (student ? buildStudentQrUrl(student) : ''), [student]);

  useEffect(() => {
    if (!student || !portalUrl) {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(portalUrl, { width: 240, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [student, portalUrl]);

  if (!student) return null;

  const handleDownloadPng = async () => {
    if (!cardWrapRef.current) return;
    setDownloading(true);
    try {
      const canvas = await html2canvas(cardWrapRef.current, {
        scale: 3,
        backgroundColor: '#ffffff',
        useCORS: true,
      });
      const link = document.createElement('a');
      link.download = `កាតសិស្ស_${student.className}_${student.studentName}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      notify('បានទាញយករូបភាពកាតសិស្សជោគជ័យ!', 'success');
    } catch {
      notify('មិនអាចទាញយករូបភាពកាតសិស្សបានទេ!', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      const ensuredMap = await generateQrMapForStudents([student], qrUrl ? { [student.id]: qrUrl } : {});
      await exportBadgesToA4Pdf(
        [student],
        ensuredMap,
        orgInfo,
        academicYear,
        layout,
        `កាតសិស្ស_${student.className}_${student.studentName}.pdf`
      );
      notify('បានទាញយកឯកសារ PDF កាតសិស្សជោគជ័យ!', 'success');
    } catch {
      notify('មិនអាចបង្កើត PDF កាតសិស្សបានទេ!', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrintSingle = async () => {
    setPrinting(true);
    try {
      const ensuredMap = await generateQrMapForStudents([student], qrUrl ? { [student.id]: qrUrl } : {});
      const html = buildStudentBadgePrintHtml(
        `កាតសិស្ស - ${student.studentName}`,
        [student],
        ensuredMap,
        orgInfo,
        academicYear,
        layout
      );
      const ok = await printHtmlDocument(html);
      if (!ok) {
        notify('មិនអាចបើកផ្ទាំងបោះពុម្ពបានទេ! សូមប្រើប៊ូតុង «ទាញយក PDF» ជំនួស។', 'warning');
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      notify('បានចម្លងតំណ QR សិស្សទៅ Clipboard!', 'success');
    } catch {
      notify('មិនអាចចម្លងតំណបានទេ!', 'warning');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden">
        <div className="bg-[#17356e] text-white px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <QrCode className="w-4 h-4" />
            <span>ផ្លាកឈ្មោះ / កាតសិស្ស (QR) — {student.studentName}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 hover:bg-white/15 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setLayout('portrait')}
                className={`px-3 py-1 rounded-md font-bold transition-colors ${
                  layout === 'portrait'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                បញ្ឈរ (Portrait)
              </button>
              <button
                type="button"
                onClick={() => setLayout('landscape')}
                className={`px-3 py-1 rounded-md font-bold transition-colors ${
                  layout === 'landscape'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                ផ្ដេក (Landscape)
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenPreviewPortal(student)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 font-bold hover:bg-blue-100 dark:hover:bg-blue-900/50"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>មើលទំព័រស្កែន QR</span>
            </button>
          </div>

          {/* Live Badge Preview */}
          <div className="bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex justify-center">
            <div ref={cardWrapRef} className="inline-block">
              <StudentBadgeCard
                student={student}
                orgInfo={orgInfo}
                academicYear={academicYear}
                layout={layout}
                qrDataUrl={qrUrl}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <button
              type="button"
              onClick={handleCopyUrl}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 font-semibold text-slate-700 dark:text-slate-200"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>ចម្លងតំណ QR</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadPng()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 font-bold text-slate-800 dark:text-slate-100 disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PNG</span>
              </button>
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 font-bold text-rose-800 dark:text-rose-200 disabled:opacity-60"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>{downloading ? 'កំពុងបង្កើត...' : 'ទាញយក PDF'}</span>
              </button>
              <button
                type="button"
                disabled={printing}
                onClick={() => void handlePrintSingle()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#17356e] hover:bg-blue-900 text-white font-bold disabled:opacity-60"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{printing ? 'កំពុងរៀបចំ...' : 'បោះពុម្ពកាតសិស្ស'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface BatchStudentBadgesPanelProps {
  students: StudentRecord[];
  orgInfo: OrgInfo;
  academicYear: string;
  onAcademicYearChange: (yr: string) => void;
  onOpenPreviewPortal: (student: StudentRecord) => void;
}

export function BatchStudentBadgesPanel({
  students,
  orgInfo,
  academicYear,
  onAcademicYearChange,
  onOpenPreviewPortal,
}: BatchStudentBadgesPanelProps) {
  const { notify } = useUi();
  const [layout, setLayout] = useState<'portrait' | 'landscape'>('portrait');
  const [searchQ, setSearchQ] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) =>
      `${s.studentId} ${s.studentName} ${s.className} ${s.address}`.toLowerCase().includes(q)
    );
  }, [students, searchQ]);

  // Default to first 12 students in current filtered scope if user hasn't manually chosen
  const displayedStudents = useMemo(() => {
    if (selectedIds.length > 0) {
      const set = new Set(selectedIds);
      return filtered.filter((s) => set.has(s.id));
    }
    return filtered.slice(0, 12);
  }, [filtered, selectedIds]);

  // Generate QR data URLs incrementally for currently displayed badges
  useEffect(() => {
    let cancelled = false;
    const missing = displayedStudents.filter((s) => !qrMap[s.id]);
    if (missing.length === 0) return;

    setGenerating(true);
    generateQrMapForStudents(missing, qrMap).then((next) => {
      if (cancelled) return;
      setQrMap(next);
      setGenerating(false);
    });

    return () => {
      cancelled = true;
    };
  }, [displayedStudents, qrMap]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSelectAllFiltered = () => {
    if (filtered.length > 80) {
      notify(
        'សូមជ្រើសរើសតាមថ្នាក់ជាក់លាក់ (ឧ. ថ្នាក់ទី 7A) ដើម្បីបោះពុម្ពកាតសិស្សបានលឿន និងច្បាស់ល្អ!',
        'warning'
      );
      setSelectedIds(filtered.slice(0, 80).map((s) => s.id));
      return;
    }
    setSelectedIds(filtered.map((s) => s.id));
  };

  const handlePrintGrid = async () => {
    if (displayedStudents.length === 0) return;
    setPrinting(true);
    try {
      const ensuredMap = await generateQrMapForStudents(displayedStudents, qrMap);
      setQrMap(ensuredMap);
      const html = buildStudentBadgePrintHtml(
        `កាតសិស្ស (QR) - ${orgInfo.orgName}`,
        displayedStudents,
        ensuredMap,
        orgInfo,
        academicYear,
        layout
      );
      const ok = await printHtmlDocument(html);
      if (!ok) {
        notify('មិនអាចបើកផ្ទាំងបោះពុម្ពបានទេ! សូមប្រើប៊ូតុង «ទាញយក PDF (A4)» ជំនួស។', 'warning');
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleExportPdf = async () => {
    if (displayedStudents.length === 0) return;
    setExportingPdf(true);
    try {
      const ensuredMap = await generateQrMapForStudents(displayedStudents, qrMap);
      setQrMap(ensuredMap);
      await exportBadgesToA4Pdf(
        displayedStudents,
        ensuredMap,
        orgInfo,
        academicYear,
        layout,
        `កាតសិស្ស_A4_${displayedStudents.length}សន្លឹក.pdf`
      );
      notify(
        `បានទាញយកឯកសារ PDF កាតសិស្ស ${toKhmerNum(displayedStudents.length)} សន្លឹកជោគជ័យ!`,
        'success'
      );
    } catch {
      notify('មិនអាចបង្កើត PDF កាតសិស្សបានទេ!', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="ស្វែងរកឈ្មោះសិស្ស ឬអត្តលេខ..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs w-52"
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <span className="font-bold text-slate-700 dark:text-slate-300">ឆ្នាំសិក្សា៖</span>
              <input
                type="text"
                value={academicYear}
                onChange={(e) => onAcademicYearChange(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono-num w-28"
              />
            </div>

            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setLayout('portrait')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  layout === 'portrait'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                បញ្ឈរ (៩/ទំព័រ)
              </button>
              <button
                type="button"
                onClick={() => setLayout('landscape')}
                className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                  layout === 'landscape'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ផ្ដេក (៨/ទំព័រ)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-100 font-bold text-slate-700 dark:text-slate-200"
            >
              ជ្រើសទាំងអស់ក្នុងថ្នាក់ ({toKhmerNum(Math.min(filtered.length, 80))})
            </button>
            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold text-slate-600 dark:text-slate-300"
              >
                លុបការជ្រើស
              </button>
            )}
            <button
              type="button"
              disabled={displayedStudents.length === 0 || generating || exportingPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-800 dark:text-rose-200 font-bold disabled:opacity-60"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{exportingPdf ? 'កំពុងបង្កើត PDF...' : 'ទាញយក PDF (A4)'}</span>
            </button>
            <button
              type="button"
              disabled={displayedStudents.length === 0 || generating || printing}
              onClick={() => void handlePrintGrid()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#17356e] hover:bg-blue-900 text-white font-bold disabled:opacity-60"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>
                {printing
                  ? 'កំពុងរៀបចំបោះពុម្ព...'
                  : `បោះពុម្ពកាតសិស្ស (${toKhmerNum(displayedStudents.length)} សន្លឹក)`}
              </span>
            </button>
          </div>
        </div>

        {/* Compact Student Picker Strip */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              {selectedIds.length > 0
                ? `បានជ្រើសរើសសិស្ស ${toKhmerNum(displayedStudents.length)} នាក់សម្រាប់បោះពុម្ពកាតសិស្ស`
                : `កំពុងបង្ហាញគំរូ ${toKhmerNum(displayedStudents.length)} នាក់ដំបូង (សរុប ${toKhmerNum(filtered.length)} នាក់) — ចុចជ្រើសសិស្សខាងក្រោម ឬជ្រើសតាមថ្នាក់`}
            </span>
            {generating && <span className="font-semibold text-blue-700">កំពុងបង្កើត QR Code...</span>}
          </div>
          <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
            {filtered.slice(0, 120).map((s) => {
              const checked = selectedIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleSelect(s.id)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    checked
                      ? 'bg-blue-800 text-white border-blue-800'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-3 h-3 shrink-0" />
                  ) : (
                    <Square className="w-3 h-3 shrink-0 opacity-50" />
                  )}
                  <span className="truncate max-w-[140px]">{s.studentName}</span>
                  <span className="opacity-70 tabular-nums">({s.className})</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Print-Ready Badge Grid */}
      {displayedStudents.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-slate-300 rounded-xl">
          មិនមានសិស្សសម្រាប់បង្កើតកាតសិស្សទេ
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-4 p-4 bg-slate-100/70 dark:bg-slate-950/40 border border-slate-200 dark:border-slate-800 rounded-xl">
          {displayedStudents.map((stu) => (
            <div key={stu.id} className="flex flex-col items-center gap-1.5">
              <StudentBadgeCard
                student={stu}
                orgInfo={orgInfo}
                academicYear={academicYear}
                layout={layout}
                qrDataUrl={qrMap[stu.id]}
              />
              <button
                type="button"
                onClick={() => onOpenPreviewPortal(stu)}
                className="no-print inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                <span>បើកមើលទំព័រស្កែន QR</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
