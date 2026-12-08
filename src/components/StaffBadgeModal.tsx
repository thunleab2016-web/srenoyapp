import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  Download,
  FileDown,
  IdCard,
  Loader2,
  Printer,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type { InforRecord, OrgInfo } from '../types';
import { toKhmerNum } from '../utils/khmer';

export type StaffBadgeOrientation = 'portrait' | 'landscape';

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

export function buildStaffQrPayload(staff: InforRecord): string {
  const id = String(staff.id || staff.values?.[0] || staff.rowNum || '').trim();
  const name = String(staff.nameKh || staff.values?.[1] || '').trim();
  return `STAFF:${id || name}|${name}`;
}

async function generateStaffQrDataUrl(payload: string): Promise<string> {
  try {
    return await QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return '';
  }
}

function getStaffRole(rec: InforRecord): string {
  return String(rec.values?.[7] || rec.values?.[6] || 'គ្រូបង្រៀន / បុគ្គលិក').trim();
}

function getStaffSubject(rec: InforRecord): string {
  return String(rec.values?.[8] || rec.values?.[9] || '').trim();
}

function getStaffPhone(rec: InforRecord): string {
  return String(rec.values?.[15] || '').trim();
}

function getStaffLatinName(rec: InforRecord): string {
  return String(rec.values?.[2] || '').trim();
}

function buildStaffCardHtml(
  staff: InforRecord,
  orgInfo: OrgInfo,
  qrDataUrl: string,
  orientation: StaffBadgeOrientation
): string {
  const nameKh = escapeHtml(staff.nameKh || staff.values?.[1] || '—');
  const nameLat = escapeHtml(getStaffLatinName(staff));
  const idCode = escapeHtml(staff.id || staff.values?.[0] || `STF-${staff.rowNum}`);
  const role = escapeHtml(getStaffRole(staff));
  const subject = escapeHtml(getStaffSubject(staff));
  const phone = escapeHtml(getStaffPhone(staff));
  const orgName = escapeHtml(orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ');
  const district = escapeHtml(orgInfo.district || '');
  const province = escapeHtml(orgInfo.province || '');
  const photoHtml = staff.photoUrl
    ? `<img src="${escapeHtml(staff.photoUrl)}" alt="${nameKh}" style="width:100%;height:100%;object-fit:cover;object-position:center top;" />`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#dbeafe;color:#1e3a8a;font-weight:700;font-size:18px;">${escapeHtml(
        (staff.nameKh || 'ប').slice(0, 2)
      )}</div>`;

  if (orientation === 'landscape') {
    return `
      <div class="staff-card landscape">
        <div class="card-header">
          <div class="org-title">${orgName}</div>
          <div class="org-sub">ប័ណ្ណសម្គាល់ខ្លួនបុគ្គលិក • STAFF ID CARD</div>
        </div>
        <div class="card-body-land">
          <div class="photo-box-land">${photoHtml}</div>
          <div class="info-col">
            <div class="staff-name">${nameKh}</div>
            ${nameLat ? `<div class="staff-lat">${nameLat}</div>` : ''}
            <div class="meta-line"><span>អត្តលេខ៖</span> <strong>${idCode}</strong></div>
            <div class="meta-line"><span>តួនាទី៖</span> <strong>${role}</strong></div>
            ${subject ? `<div class="meta-line"><span>ឯកទេស៖</span> <strong>${subject}</strong></div>` : ''}
            ${phone ? `<div class="meta-line"><span>ទូរសព្ទ៖</span> <strong>${phone}</strong></div>` : ''}
          </div>
          <div class="qr-col">
            ${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR" class="qr-img-land" />` : ''}
            <div class="qr-cap">វត្តមាន & បណ្ណាល័យ</div>
          </div>
        </div>
        <div class="card-footer">${district}${province ? ` · ${province}` : ''}</div>
      </div>
    `;
  }

  return `
    <div class="staff-card portrait">
      <div class="card-header">
        <div class="org-title">${orgName}</div>
        <div class="org-sub">ប័ណ្ណសម្គាល់ខ្លួនបុគ្គលិក</div>
      </div>
      <div class="card-body-port">
        <div class="photo-box-port">${photoHtml}</div>
        <div class="staff-name-port">${nameKh}</div>
        ${nameLat ? `<div class="staff-lat-port">${nameLat}</div>` : ''}
        <div class="role-badge">${role}</div>
        <div class="meta-grid-port">
          <div><span>អត្តលេខ៖</span> <strong>${idCode}</strong></div>
          ${subject ? `<div><span>ឯកទេស៖</span> <strong>${subject}</strong></div>` : ''}
          ${phone ? `<div><span>ទូរសព្ទ៖</span> <strong>${phone}</strong></div>` : ''}
        </div>
        <div class="qr-wrap-port">
          ${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR" class="qr-img-port" />` : ''}
          <div class="qr-cap">ស្កែនចុះវត្តមាន / បណ្ណាល័យ</div>
        </div>
      </div>
      <div class="card-footer">${district}${province ? ` · ${province}` : ''}</div>
    </div>
  `;
}

function buildStaffPrintDocument(cardsHtml: string[], orientation: StaffBadgeOrientation): string {
  const perPage = orientation === 'portrait' ? 9 : 8;
  const pages: string[] = [];
  for (let i = 0; i < cardsHtml.length; i += perPage) {
    const chunk = cardsHtml.slice(i, i + perPage).join('');
    pages.push(`<div class="sheet-page ${orientation}">${chunk}</div>`);
  }

  return `<!DOCTYPE html>
<html lang="km">
<head>
<meta charset="utf-8" />
<title>បោះពុម្ពកាតសម្គាល់ខ្លួនបុគ្គលិក</title>
<link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
<style>
  @page { size: A4 portrait; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; background: #fff; color: #0f172a; }
  .sheet-page {
    display: grid;
    gap: 5mm;
    justify-content: center;
    align-content: start;
    page-break-after: always;
    break-after: page;
    padding: 2mm 0;
  }
  .sheet-page:last-child { page-break-after: auto; break-after: auto; }
  .sheet-page.portrait { grid-template-columns: repeat(3, 54mm); }
  .sheet-page.landscape { grid-template-columns: repeat(2, 85.6mm); }

  .staff-card {
    border: 1px solid #cbd5e1;
    border-radius: 3mm;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(15,23,42,0.06);
  }
  .staff-card.portrait { width: 54mm; height: 85.6mm; }
  .staff-card.landscape { width: 85.6mm; height: 54mm; }

  .card-header {
    background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%);
    color: #fff;
    text-align: center;
    padding: 2.2mm 2mm;
    border-bottom: 1.5px solid #f59e0b;
  }
  .org-title { font-size: 9px; font-weight: 700; line-height: 1.25; }
  .org-sub { font-size: 7px; color: #fde68a; letter-spacing: 0.3px; margin-top: 1px; }

  .card-body-port {
    flex: 1;
    padding: 2.5mm 2.5mm 1.5mm;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .photo-box-port {
    width: 19mm;
    height: 23mm;
    border-radius: 2mm;
    overflow: hidden;
    border: 1.5px solid #1e3a8a;
    background: #2563eb;
    margin-bottom: 1.5mm;
  }
  .staff-name-port { font-size: 10px; font-weight: 800; color: #0f172a; line-height: 1.2; }
  .staff-lat-port { font-size: 7px; color: #64748b; text-transform: uppercase; margin-top: 0.5mm; }
  .role-badge {
    margin-top: 1.2mm;
    background: #eff6ff;
    color: #1d4ed8;
    border: 1px solid #bfdbfe;
    border-radius: 4px;
    padding: 0.6mm 2mm;
    font-size: 7.5px;
    font-weight: 700;
  }
  .meta-grid-port {
    margin-top: 1.5mm;
    font-size: 7.2px;
    line-height: 1.35;
    color: #334155;
    width: 100%;
    text-align: left;
    padding: 0 1mm;
  }
  .meta-grid-port span { color: #64748b; }
  .qr-wrap-port { margin-top: auto; display: flex; flex-direction: column; align-items: center; }
  .qr-img-port { width: 17mm; height: 17mm; border: 1px solid #e2e8f0; border-radius: 1.5mm; padding: 0.5mm; background: #fff; }
  .qr-cap { font-size: 6px; color: #475569; margin-top: 0.5mm; font-weight: 600; }

  .card-body-land {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 2.5mm;
    padding: 2.5mm 3mm;
  }
  .photo-box-land {
    width: 19mm;
    height: 24mm;
    border-radius: 2mm;
    overflow: hidden;
    border: 1.5px solid #1e3a8a;
    background: #2563eb;
    flex-shrink: 0;
  }
  .info-col { flex: 1; min-width: 0; text-align: left; }
  .staff-name { font-size: 10.5px; font-weight: 800; color: #0f172a; line-height: 1.25; }
  .staff-lat { font-size: 7px; color: #64748b; text-transform: uppercase; margin-bottom: 1mm; }
  .meta-line { font-size: 7.5px; color: #334155; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta-line span { color: #64748b; }
  .qr-col { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; }
  .qr-img-land { width: 19mm; height: 19mm; border: 1px solid #e2e8f0; border-radius: 1.5mm; padding: 0.5mm; background: #fff; }

  .card-footer {
    background: #f8fafc;
    border-top: 1px solid #e2e8f0;
    text-align: center;
    font-size: 6.5px;
    color: #475569;
    padding: 1mm 2mm;
    font-weight: 600;
  }
</style>
</head>
<body>${pages.join('')}</body>
</html>`;
}

async function printHtmlViaIframe(htmlDoc: string): Promise<void> {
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
    Promise.all([
      ...imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
      ),
      doc.fonts ? doc.fonts.ready.catch(() => {}) : Promise.resolve(),
    ]),
    new Promise<void>((resolve) => setTimeout(resolve, 2500)),
  ]);
  await new Promise((r) => setTimeout(r, 150));
  win.focus();
  win.print();
  setTimeout(() => {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  }, 4000);
}

export function StaffBadgeCard({
  staff,
  orgInfo,
  orientation = 'portrait',
}: {
  staff: InforRecord;
  orgInfo: OrgInfo;
  orientation?: StaffBadgeOrientation;
}) {
  const [qrUrl, setQrUrl] = useState('');
  const payload = useMemo(() => buildStaffQrPayload(staff), [staff]);

  useEffect(() => {
    let active = true;
    generateStaffQrDataUrl(payload).then((u) => {
      if (active) setQrUrl(u);
    });
    return () => {
      active = false;
    };
  }, [payload]);

  const role = getStaffRole(staff);
  const subject = getStaffSubject(staff);
  const phone = getStaffPhone(staff);
  const latin = getStaffLatinName(staff);
  const idCode = staff.id || staff.values?.[0] || `STF-${staff.rowNum}`;

  if (orientation === 'landscape') {
    return (
      <div className="w-[340px] h-[215px] rounded-xl border border-slate-300 bg-white overflow-hidden shadow-sm flex flex-col select-none">
        <div className="bg-gradient-to-r from-slate-900 to-blue-900 text-white text-center py-2 px-3 border-b-2 border-amber-400">
          <div className="text-[11px] font-bold leading-tight">{orgInfo.orgName}</div>
          <div className="text-[9px] text-amber-200 font-semibold">
            ប័ណ្ណសម្គាល់ខ្លួនបុគ្គលិក • STAFF ID CARD
          </div>
        </div>
        <div className="flex-1 flex items-center gap-3 px-3 py-2">
          <div className="w-[74px] h-[94px] rounded-lg overflow-hidden border-2 border-blue-900 bg-blue-600 shrink-0">
            {staff.photoUrl ? (
              <img
                src={staff.photoUrl}
                alt={staff.nameKh}
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-blue-100 text-blue-900 font-bold text-lg">
                {(staff.nameKh || 'ប').slice(0, 2)}
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0 space-y-0.5 text-left">
            <div className="text-sm font-extrabold text-slate-900 truncate">{staff.nameKh}</div>
            {latin && <div className="text-[10px] text-slate-500 uppercase truncate">{latin}</div>}
            <div className="text-[10.5px] text-slate-700 truncate">
              <span className="text-slate-400">អត្តលេខ៖ </span>
              <strong className="font-mono">{idCode}</strong>
            </div>
            <div className="text-[10.5px] text-blue-800 font-bold truncate">{role}</div>
            {subject && (
              <div className="text-[10px] text-slate-600 truncate">ឯកទេស៖ {subject}</div>
            )}
            {phone && (
              <div className="text-[10px] text-slate-600 truncate font-mono">☎ {phone}</div>
            )}
          </div>
          <div className="shrink-0 flex flex-col items-center">
            {qrUrl ? (
              <img
                src={qrUrl}
                alt="Staff QR"
                className="w-[72px] h-[72px] border border-slate-200 rounded-md p-0.5 bg-white"
              />
            ) : (
              <div className="w-[72px] h-[72px] bg-slate-100 rounded-md" />
            )}
            <span className="text-[8px] text-slate-500 font-semibold mt-0.5">
              វត្តមាន & បណ្ណាល័យ
            </span>
          </div>
        </div>
        <div className="bg-slate-50 border-t border-slate-200 text-center py-1 text-[9px] text-slate-500 font-medium">
          {orgInfo.district} · {orgInfo.province}
        </div>
      </div>
    );
  }

  return (
    <div className="w-[220px] h-[348px] rounded-xl border border-slate-300 bg-white overflow-hidden shadow-sm flex flex-col select-none">
      <div className="bg-gradient-to-br from-slate-900 to-blue-900 text-white text-center py-2 px-2 border-b-2 border-amber-400">
        <div className="text-[11px] font-bold leading-tight">{orgInfo.orgName}</div>
        <div className="text-[9px] text-amber-200 font-semibold">ប័ណ្ណសម្គាល់ខ្លួនបុគ្គលិក</div>
      </div>
      <div className="flex-1 flex flex-col items-center text-center px-3 py-2.5">
        <div className="w-[78px] h-[96px] rounded-lg overflow-hidden border-2 border-blue-900 bg-blue-600 mb-1.5 shrink-0">
          {staff.photoUrl ? (
            <img
              src={staff.photoUrl}
              alt={staff.nameKh}
              className="w-full h-full object-cover object-top"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-blue-100 text-blue-900 font-bold text-lg">
              {(staff.nameKh || 'ប').slice(0, 2)}
            </div>
          )}
        </div>
        <div className="text-[13px] font-extrabold text-slate-900 leading-tight">{staff.nameKh}</div>
        {latin && <div className="text-[9px] text-slate-500 uppercase mt-0.5">{latin}</div>}
        <div className="mt-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 text-[10px] font-bold max-w-full truncate">
          {role}
        </div>
        <div className="w-full text-left mt-1.5 space-y-0.5 text-[10px] text-slate-700">
          <div className="truncate">
            <span className="text-slate-400">អត្តលេខ៖ </span>
            <strong className="font-mono">{idCode}</strong>
          </div>
          {subject && (
            <div className="truncate">
              <span className="text-slate-400">ឯកទេស៖ </span>
              <strong>{subject}</strong>
            </div>
          )}
          {phone && (
            <div className="truncate">
              <span className="text-slate-400">ទូរសព្ទ៖ </span>
              <strong className="font-mono">{phone}</strong>
            </div>
          )}
        </div>
        <div className="mt-auto flex flex-col items-center pt-1">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt="Staff QR"
              className="w-[68px] h-[68px] border border-slate-200 rounded-md p-0.5 bg-white"
            />
          ) : (
            <div className="w-[68px] h-[68px] bg-slate-100 rounded-md" />
          )}
          <span className="text-[8px] text-slate-500 font-semibold mt-0.5">
            ស្កែនចុះវត្តមាន / បណ្ណាល័យ
          </span>
        </div>
      </div>
      <div className="bg-slate-50 border-t border-slate-200 text-center py-1 text-[8.5px] text-slate-500 font-medium">
        {orgInfo.district} · {orgInfo.province}
      </div>
    </div>
  );
}

export function SingleStaffBadgeModal({
  staff,
  orgInfo,
  onClose,
}: {
  staff: InforRecord | null;
  orgInfo: OrgInfo;
  onClose: () => void;
}) {
  const [orientation, setOrientation] = useState<StaffBadgeOrientation>('portrait');
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  if (!staff) return null;

  const handlePrint = async () => {
    setBusy(true);
    try {
      const qr = await generateStaffQrDataUrl(buildStaffQrPayload(staff));
      const html = buildStaffPrintDocument([buildStaffCardHtml(staff, orgInfo, qr, orientation)], orientation);
      await printHtmlViaIframe(html);
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!cardRef.current) return;
    setBusy(true);
    try {
      const canvas = await html2canvas(cardRef.current, { scale: 3, useCORS: true, backgroundColor: '#ffffff' });
      const link = document.createElement('a');
      link.download = `staff_card_${staff.id || staff.rowNum}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!cardRef.current) return;
    setBusy(true);
    try {
      const canvas = await html2canvas(cardRef.current, { scale: 3, useCORS: true, backgroundColor: '#ffffff' });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const w = orientation === 'portrait' ? 54 : 85.6;
      const h = orientation === 'portrait' ? 85.6 : 54;
      pdf.addImage(imgData, 'PNG', 15, 15, w, h);
      pdf.save(`staff_card_${staff.id || staff.rowNum}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2">
            <IdCard className="w-5 h-5 text-blue-700" />
            <h3 className="font-bold text-sm text-slate-900">
              កាតសម្គាល់ខ្លួនបុគ្គលិក — {staff.nameKh}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setOrientation('portrait')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                orientation === 'portrait'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              បញ្ឈរ (CR80 Portrait)
            </button>
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                orientation === 'landscape'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              ផ្ដេក (CR80 Landscape)
            </button>
          </div>

          <div className="flex justify-center py-2 bg-slate-50 rounded-xl border border-slate-200">
            <div ref={cardRef} className="inline-block">
              <StaffBadgeCard staff={staff} orgInfo={orgInfo} orientation={orientation} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>ទាញយក PNG</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>ទាញយក PDF</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>បោះពុម្ពកាត</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BatchStaffBadgesModal({
  open,
  records,
  orgInfo,
  onClose,
}: {
  open: boolean;
  records: InforRecord[];
  orgInfo: OrgInfo;
  onClose: () => void;
}) {
  const [orientation, setOrientation] = useState<StaffBadgeOrientation>('portrait');
  const [search, setSearch] = useState('');
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedRows(new Set(records.map((r) => r.rowNum)));
    }
  }, [open, records]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (r) =>
        r.nameKh.toLowerCase().includes(q) ||
        (r.id || '').toLowerCase().includes(q) ||
        getStaffRole(r).toLowerCase().includes(q)
    );
  }, [records, search]);

  const selectedRecords = useMemo(
    () => records.filter((r) => selectedRows.has(r.rowNum)),
    [records, selectedRows]
  );

  if (!open) return null;

  const toggleRow = (rowNum: number) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowNum)) next.delete(rowNum);
      else next.add(rowNum);
      return next;
    });
  };

  const handlePrintBatch = async () => {
    if (selectedRecords.length === 0) return;
    setBusy(true);
    try {
      const cardsHtml: string[] = [];
      for (const rec of selectedRecords) {
        const qr = await generateStaffQrDataUrl(buildStaffQrPayload(rec));
        cardsHtml.push(buildStaffCardHtml(rec, orgInfo, qr, orientation));
      }
      const doc = buildStaffPrintDocument(cardsHtml, orientation);
      await printHtmlViaIframe(doc);
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdfBatch = async () => {
    if (selectedRecords.length === 0) return;
    setBusy(true);
    try {
      const qrList = await Promise.all(
        selectedRecords.map((rec) => generateStaffQrDataUrl(buildStaffQrPayload(rec)))
      );
      const perPage = orientation === 'portrait' ? 9 : 8;
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const cardW = orientation === 'portrait' ? 54 : 85.6;
      const cardH = orientation === 'portrait' ? 85.6 : 54;
      const cols = orientation === 'portrait' ? 3 : 2;

      const host = document.createElement('div');
      host.style.position = 'fixed';
      host.style.left = '-9999px';
      host.style.top = '0';
      document.body.appendChild(host);

      try {
        for (let i = 0; i < selectedRecords.length; i++) {
          if (i > 0 && i % perPage === 0) pdf.addPage();
          const idxInPage = i % perPage;
          const r = Math.floor(idxInPage / cols);
          const c = idxInPage % cols;
          const x = (orientation === 'portrait' ? 16 : 14) + c * (cardW + 6);
          const y = 12 + r * (cardH + 6);

          const cardHtml = buildStaffCardHtml(selectedRecords[i], orgInfo, qrList[i], orientation);
          host.innerHTML = `<style>
            * { box-sizing: border-box; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
            .staff-card { border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; background: #fff; }
            .staff-card.portrait { width: 216px; height: 342px; }
            .staff-card.landscape { width: 342px; height: 216px; }
            .card-header { background: #1e3a8a; color: #fff; text-align: center; padding: 8px; border-bottom: 2px solid #f59e0b; }
            .org-title { font-size: 11px; font-weight: 700; }
            .org-sub { font-size: 8px; color: #fde68a; }
            .card-body-port { flex: 1; padding: 10px; display: flex; flex-direction: column; align-items: center; text-align: center; }
            .photo-box-port { width: 76px; height: 92px; border-radius: 8px; overflow: hidden; border: 2px solid #1e3a8a; margin-bottom: 6px; }
            .staff-name-port { font-size: 12px; font-weight: 800; color: #0f172a; }
            .staff-lat-port { font-size: 8px; color: #64748b; }
            .role-badge { margin-top: 4px; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 5px; padding: 2px 6px; font-size: 9px; font-weight: 700; }
            .meta-grid-port { margin-top: 6px; font-size: 9px; text-align: left; width: 100%; line-height: 1.4; }
            .qr-wrap-port { margin-top: auto; display: flex; flex-direction: column; align-items: center; }
            .qr-img-port { width: 68px; height: 68px; border: 1px solid #e2e8f0; border-radius: 6px; }
            .qr-cap { font-size: 7px; color: #475569; margin-top: 2px; }
            .card-body-land { flex: 1; display: flex; align-items: center; gap: 10px; padding: 10px; }
            .photo-box-land { width: 76px; height: 96px; border-radius: 8px; overflow: hidden; border: 2px solid #1e3a8a; flex-shrink: 0; }
            .info-col { flex: 1; min-width: 0; text-align: left; }
            .staff-name { font-size: 13px; font-weight: 800; color: #0f172a; }
            .staff-lat { font-size: 8px; color: #64748b; margin-bottom: 4px; }
            .meta-line { font-size: 9.5px; color: #334155; line-height: 1.45; }
            .qr-col { flex-shrink: 0; display: flex; flex-direction: column; align-items: center; }
            .qr-img-land { width: 74px; height: 74px; border: 1px solid #e2e8f0; border-radius: 6px; }
            .card-footer { background: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center; font-size: 8px; color: #475569; padding: 4px; }
          </style>${cardHtml}`;
          const el = host.querySelector('.staff-card') as HTMLElement;
          if (el) {
            const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
            pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, cardW, cardH);
          }
        }
      } finally {
        document.body.removeChild(host);
      }
      pdf.save(`staff_id_cards_A4_${orientation}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div>
            <h3 className="font-bold text-sm md:text-base text-slate-900 flex items-center gap-2">
              <IdCard className="w-5 h-5 text-blue-700" />
              <span>បោះពុម្ពកាតសម្គាល់ខ្លួនបុគ្គលិក (A4 / PDF + QR Code)</span>
            </h3>
            <p className="text-xs text-slate-500">
              ជ្រើសរើសបុគ្គលិកដើម្បីបោះពុម្ពជាសន្លឹក A4 (បញ្ឈរ ៩ កាត/ទំព័រ ឬ ផ្ដេក ៨ កាត/ទំព័រ) ភ្ជាប់ QR សម្រាប់ស្កែនវត្តមាន និងបណ្ណាល័យ
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-200 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ស្វែងរកឈ្មោះបុគ្គលិក..."
                className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setSelectedRows(new Set(filtered.map((r) => r.rowNum)))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50"
            >
              ជ្រើសទាំងអស់ ({toKhmerNum(filtered.length)})
            </button>
            <button
              type="button"
              onClick={() => setSelectedRows(new Set())}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50"
            >
              ដកចេញទាំងអស់
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOrientation('portrait')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                orientation === 'portrait'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              បញ្ឈរ (៩/ទំព័រ)
            </button>
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                orientation === 'landscape'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              ផ្ដេក (៨/ទំព័រ)
            </button>
            <button
              type="button"
              disabled={busy || selectedRecords.length === 0}
              onClick={handleExportPdfBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              <span>ទាញយក PDF ({toKhmerNum(selectedRecords.length)})</span>
            </button>
            <button
              type="button"
              disabled={busy || selectedRecords.length === 0}
              onClick={handlePrintBatch}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>បោះពុម្ព A4 ({toKhmerNum(selectedRecords.length)})</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 bg-slate-50">
          {filtered.map((rec) => {
            const checked = selectedRows.has(rec.rowNum);
            return (
              <div
                key={rec.rowNum}
                onClick={() => toggleRow(rec.rowNum)}
                className={`cursor-pointer rounded-xl border p-3 flex items-center gap-3 transition-all ${
                  checked
                    ? 'bg-blue-50/70 border-blue-400 ring-1 ring-blue-400'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {}}
                  className="w-4 h-4 accent-blue-700 shrink-0"
                />
                {rec.photoUrl ? (
                  <img
                    src={rec.photoUrl}
                    alt={rec.nameKh}
                    className="w-11 h-13 rounded-lg object-cover object-top border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-12 rounded-lg bg-indigo-100 text-indigo-800 font-bold text-xs flex items-center justify-center shrink-0">
                    <UserCheck className="w-5 h-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 truncate">{rec.nameKh}</div>
                  <div className="text-[11px] text-slate-500 truncate">{getStaffRole(rec)}</div>
                  <div className="text-[10px] font-mono text-slate-400">
                    ID: {rec.id || rec.values?.[0] || rec.rowNum}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
