import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  BarChart3,
  BookCheck,
  BookOpen,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  ScanBarcode,
  ScanLine,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  Employee,
  LibraryBook,
  LibraryClassLoan,
  LibraryReaderLog,
  LibraryRequest,
  OrgInfo,
} from '../types';
import { toKhmerNum } from '../utils/khmer';
import { playLibraryFeedback } from '../utils/libraryFeedback';
import { computeBorrowedDays, computeOverdueDays } from '../utils/libraryDigitalTracking';
import { extractBookCodeFromQr } from '../utils/libraryBookQr';

export interface StudentDirEntry {
  id: string;
  studentId: string;
  studentName: string;
  gender: string;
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

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatReaderMethod(log: LibraryReaderLog): string {
  switch (log.method) {
    case 'QR_SELF':
      return `សិស្សស្កែន QR${typeof log.distanceMeters === 'number' ? ` (${toKhmerNum(log.distanceMeters)}ម)` : ''}`;
    case 'LIBRARIAN_BADGE_QR':
      return 'ស្កែន QR ផ្លាកឈ្មោះសិស្ស';
    case 'STAFF_QR':
      return `បុគ្គលិកស្កែន QR${typeof log.distanceMeters === 'number' ? ` (${toKhmerNum(log.distanceMeters)}ម)` : ''}`;
    case 'STAFF_BUTTON':
      return 'បុគ្គលិកចុចចូលបណ្ណាល័យ';
    case 'GUEST_QR':
      return `ភ្ញៀវខាងក្រៅស្កែន QR${typeof log.distanceMeters === 'number' ? ` (${toKhmerNum(log.distanceMeters)}ម)` : ''}`;
    default:
      return 'បណ្ណារក្សកត់ផ្ទាល់';
  }
}

export function computeLoanDueState(dueDate?: string): {
  key: 'not_due' | 'due_today' | 'overdue';
  label: string;
  detail: string;
  colorClass: string;
} {
  if (!dueDate) {
    return {
      key: 'not_due',
      label: 'មិនទាន់ដល់ថ្ងៃសង',
      detail: '-',
      colorClass: 'text-emerald-700',
    };
  }
  const today = getTodayIso();
  const todayMs = new Date(`${today}T00:00:00`).getTime();
  const dueMs = new Date(`${dueDate}T00:00:00`).getTime();
  const diff = Math.round((dueMs - todayMs) / (1000 * 60 * 60 * 24));
  if (diff < 0) {
    return {
      key: 'overdue',
      label: 'ហួសថ្ងៃសង',
      detail: `យឺត ${toKhmerNum(Math.abs(diff))} ថ្ងៃ`,
      colorClass: 'text-rose-700',
    };
  }
  if (diff === 0) {
    return {
      key: 'due_today',
      label: 'ដល់ថ្ងៃសង',
      detail: 'ថ្ងៃនេះ',
      colorClass: 'text-amber-700',
    };
  }
  return {
    key: 'not_due',
    label: 'មិនទាន់ដល់ថ្ងៃសង',
    detail: `នៅសល់ ${toKhmerNum(diff)} ថ្ងៃ`,
    colorClass: 'text-emerald-700',
  };
}

function printHtmlViaIframe(htmlDoc: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1500);
    }
  }, 350);
}

// ======================== 1. QR CODE CHECK-IN & GEOFENCE PANEL ========================
export function LibraryQrCheckinPanel({
  orgInfo,
  schoolCoords,
  geofenceRadiusMeters,
  requireGeofence,
  qrToken,
  saving,
  isAdmin,
  staffList,
  librarians,
  onSaveSettings,
  onSaveLibrarians,
  onPreviewStudentLibrary,
  onNotify,
}: {
  orgInfo: OrgInfo;
  schoolCoords: { lat: number; lon: number };
  geofenceRadiusMeters: number;
  requireGeofence: boolean;
  qrToken: string;
  saving: boolean;
  isAdmin: boolean;
  staffList: Employee[];
  librarians: string[];
  onSaveSettings: (next: { geofenceRadiusMeters: number; requireGeofence: boolean }) => Promise<void>;
  onSaveLibrarians: (nextLibrarians: string[]) => Promise<void>;
  onPreviewStudentLibrary?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const schoolName = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';
  const [radiusInput, setRadiusInput] = useState(geofenceRadiusMeters);
  const [requireGeoInput, setRequireGeoInput] = useState(requireGeofence);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [selectedLibrarians, setSelectedLibrarians] = useState<string[]>(librarians);
  const [libSearch, setLibSearch] = useState('');

  useEffect(() => {
    setRadiusInput(geofenceRadiusMeters);
    setRequireGeoInput(requireGeofence);
  }, [geofenceRadiusMeters, requireGeofence]);

  useEffect(() => {
    setSelectedLibrarians(librarians);
  }, [librarians]);

  const filteredStaffForLib = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return staffList
      .filter((s) => s.nameKh && s.nameKh !== 'Admin')
      .filter(
        (s) =>
          !q ||
          s.nameKh.toLowerCase().includes(q) ||
          (s.duty || '').toLowerCase().includes(q) ||
          (s.id || '').toLowerCase().includes(q)
      );
  }, [staffList, libSearch]);

  const toggleLibrarianName = (name: string) => {
    if (!isAdmin) return;
    playLibraryFeedback('tap');
    setSelectedLibrarians((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const checkinUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/?library=checkin&token=${encodeURIComponent(qrToken || 'SRAENOY-LIB-QR-2026')}`;
  }, [qrToken]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(checkinUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [checkinUrl]);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(checkinUrl);
      onNotify('បានចម្លងតំណភ្ជាប់ QR បណ្ណាល័យរួចរាល់!', 'success');
    } catch {
      onNotify('មិនអាចចម្លងតំណភ្ជាប់ដោយស្វ័យប្រវត្តិបានទេ!', 'warning');
    }
  };

  const handlePrintPoster = () => {
    if (!qrDataUrl) return;
    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>QR Code ចូលបណ្ណាល័យ — ${escapeHtml(schoolName)}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { size: A4 portrait; margin: 14mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; margin: 0; color: #0f172a; }
        .poster { border: 2px solid #0f766e; border-radius: 16px; padding: 26px 24px; text-align: center; }
        .kingdom { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-size: 13pt; margin: 0; }
        .motto { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-size: 11pt; margin: 4px 0 18px; }
        .school { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-size: 17pt; color: #0f766e; margin: 0 0 8px; }
        .sub { font-size: 12pt; font-weight: 700; color: #334155; margin-bottom: 18px; }
        .qr-box { display: inline-block; padding: 14px; border: 2px dashed #0f766e; border-radius: 16px; background: #fff; }
        .qr-box img { width: 280px; height: 280px; display: block; }
        .steps { text-align: left; max-width: 480px; margin: 22px auto 0; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 14px 18px; font-size: 10.5pt; line-height: 1.8; }
        .steps h4 { margin: 0 0 6px; color: #0f766e; font-size: 11.5pt; }
        .note { margin-top: 14px; font-size: 9.5pt; color: ${requireGeoInput ? '#b91c1c' : '#0f766e'}; font-weight: 700; }
        .url { margin-top: 8px; font-family: monospace; font-size: 8.5pt; color: #64748b; word-break: break-all; }
      </style></head><body>
      <div class="poster">
        <p class="kingdom">ព្រះរាជាណាចក្រកម្ពុជា</p>
        <p class="motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
        <h1 class="school">បណ្ណាល័យ ${escapeHtml(schoolName)} ស្វាគមន៍</h1>
        <div class="sub">ស្កែន QR Code ដើម្បីចូលអាន ខ្ចីសៀវភៅ សងសៀវភៅ និងបណ្ណាល័យឌីជីថល</div>
        <div class="qr-box"><img src="${qrDataUrl}" alt="Library QR" /></div>
        <div class="steps">
          <h4>របៀបប្រើប្រាស់សម្រាប់សិស្ស និងអ្នកទស្សនា៖</h4>
          <div>១. បើកកាមេរ៉ាទូរស័ព្ទស្កែន QR Code នេះ ${requireGeoInput ? '(សូមបើកទីតាំង GPS)' : '(មិនចាំបាច់បើកទីតាំង GPS ទេ)'}</div>
          <div>២. អាចចុចចូលមើល <strong>បណ្ណាល័យឌីជីថល</strong> បានភ្លាមៗ ទោះមិនទាន់ចុះឈ្មោះក៏ដោយ</div>
          <div>៣. សម្រាប់សិស្សខ្ចី-សង៖ ជ្រើសរើស <strong>ថ្នាក់ទី</strong>, <strong>ឈ្មោះសិស្ស</strong> និង <strong>ថ្ងៃខែឆ្នាំកំណើត</strong> (៨ ខ្ទង់ ឧ. 23112008)</div>
          <div>៤. ស្កែន Barcode សៀវភៅដើម្បីខ្ចី (អតិបរមា ៥ ក្បាល · យ៉ាងយូរ ៥ ថ្ងៃ) ឬសង/ខ្ចីបន្ត</div>
        </div>
        <div class="note">${
          requireGeoInput
            ? `បញ្ជាក់៖ QR Code នេះអាចប្រើប្រាស់បានតែនៅក្នុងបរិវេណសាលារៀនប៉ុណ្ណោះ (ចម្ងាយ ${toKhmerNum(radiusInput)} ម៉ែត្រ)`
            : 'បញ្ជាក់៖ QR Code នេះអាចស្កែនចូលប្រើប្រាស់បានគ្រប់ទីកន្លែងដោយមិនចាំបាច់បើកទីតាំង GPS ឡើយ។'
        }</div>
        <div class="url">${escapeHtml(checkinUrl)}</div>
      </div></body></html>`);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
      {/* Left: QR Code Poster Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              QR Code សម្រាប់សិស្សស្កែនចូលបណ្ណាល័យ
            </h3>
          </div>
          {onPreviewStudentLibrary && (
            <button
              type="button"
              onClick={onPreviewStudentLibrary}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold transition whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              សាកល្បងបើកទំព័រសិស្ស
            </button>
          )}
        </div>

        <div className="flex flex-col items-center text-center space-y-3 py-2">
          <div className="p-4 rounded-2xl border-2 border-dashed border-teal-600/50 bg-slate-50">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR Code ចូលបណ្ណាល័យ"
                className="w-56 h-56 object-contain rounded-lg bg-white p-1"
              />
            ) : (
              <div className="w-56 h-56 flex items-center justify-center text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            )}
          </div>
          <div>
            <p className="font-moul text-sm text-teal-800">បណ្ណាល័យ {schoolName} ស្វាគមន៍</p>
            <p className="text-xs text-slate-500 mt-0.5">
              សិស្សស្កែនដើម្បីផ្ទៀងផ្ទាត់ថ្នាក់ ឈ្មោះ ថ្ងៃកំណើត រួចខ្ចី-សងសៀវភៅ និងអានឌីជីថល
            </p>
          </div>
        </div>

        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={checkinUrl}
            className="flex-1 bg-transparent text-[11px] font-mono text-slate-700 focus:outline-none truncate"
          />
          <button
            type="button"
            onClick={() => void handleCopyUrl()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            ចម្លង Link
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handlePrintPoster}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition"
          >
            <Printer className="w-4 h-4" />
            ព្រីនផ្ទាំង QR បិទមុខបណ្ណាល័យ (A4)
          </button>
        </div>
      </div>

      {/* Right: Campus Geofence Settings */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
          <MapPin className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            កំណត់ដែនទីតាំងបរិវេណសាលារៀន (Campus Geofence)
          </h3>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
          <p className="font-bold text-slate-800">កូអរដោនេសាលារៀនបច្ចុប្បន្ន (ទាញពីការកំណត់ប្រព័ន្ធ)</p>
          <p className="font-mono text-slate-600">
            Latitude: <strong className="text-slate-900">{schoolCoords.lat || '-'}</strong> · Longitude:{' '}
            <strong className="text-slate-900">{schoolCoords.lon || '-'}</strong>
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-700">ជម្រើសការផ្ទៀងផ្ទាត់ទីតាំង QR Code</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setRequireGeoInput(true);
              }}
              className={`text-left p-3 rounded-xl border transition ${
                requireGeoInput
                  ? 'bg-teal-50 border-teal-600 ring-1 ring-teal-600/30'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    requireGeoInput ? 'border-teal-700' : 'border-slate-300'
                  }`}
                >
                  {requireGeoInput && <span className="w-2 h-2 rounded-full bg-teal-700" />}
                </span>
                <span className="text-xs font-bold text-slate-900">ប្រើទីតាំង GPS ក្នុងសាលា</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1 pl-6 leading-relaxed">
                អនុញ្ញាតឱ្យស្កែនចូលតែក្នុងចម្ងាយកំណត់ជុំវិញបរិវេណសាលារៀន។
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setRequireGeoInput(false);
              }}
              className={`text-left p-3 rounded-xl border transition ${
                !requireGeoInput
                  ? 'bg-blue-50 border-blue-600 ring-1 ring-blue-600/30'
                  : 'bg-white border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2">
                <span
                  className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    !requireGeoInput ? 'border-blue-700' : 'border-slate-300'
                  }`}
                >
                  {!requireGeoInput && <span className="w-2 h-2 rounded-full bg-blue-700" />}
                </span>
                <span className="text-xs font-bold text-slate-900">មិនបាច់ប្រើទីតាំង GPS</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1 pl-6 leading-relaxed">
                ស្កែន QR ចូលបណ្ណាល័យបានគ្រប់ទីកន្លែង ដោយមិនតម្រូវឱ្យបើក GPS ឡើយ។
              </p>
            </button>
          </div>
        </div>

        <div className={requireGeoInput ? '' : 'opacity-55'}>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            ចម្ងាយអនុញ្ញាតក្នុងបរិវេណសាលា (ម៉ែត្រ)
          </label>
          <input
            type="number"
            min={30}
            max={2000}
            step={10}
            disabled={!requireGeoInput}
            value={radiusInput}
            onChange={(e) => setRadiusInput(Math.max(30, Number(e.target.value) || 200))}
            className="w-full sm:w-52 px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100 disabled:cursor-not-allowed"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            {requireGeoInput
              ? 'ណែនាំ៖ ១៥០ ទៅ ៣០០ ម៉ែត្រ ដើម្បីគ្របដណ្ដប់បរិវេណបណ្ណាល័យ និងអគារសិក្សា។'
              : 'បានបិទការផ្ទៀងផ្ទាត់ចម្ងាយទីតាំង — សិស្ស និងភ្ញៀវអាចស្កែនចូលបានដោយមិនចាំបាច់បើក GPS។'}
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() =>
            void onSaveSettings({
              geofenceRadiusMeters: radiusInput,
              requireGeofence: requireGeoInput,
            })
          }
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          រក្សាទុកការកំណត់ទីតាំង
        </button>

          <div className="pt-3 border-t border-slate-100 text-xs text-slate-600 space-y-1.5">
            <p className="font-bold text-slate-800">លក្ខខណ្ឌខ្ចី-សងតាម QR Code៖</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>សិស្សម្នាក់អាចខ្ចីសៀវភៅបានយ៉ាងច្រើន <strong>៥ ក្បាល</strong> · យ៉ាងយូរ <strong>៥ ថ្ងៃ</strong>។</li>
              <li>អ្នកក្រៅសាលា (ភ្ញៀវ) អាចចុច <strong>«ខ្ញុំមិនមែនជាសិស្សទេ»</strong> បញ្ចូលឈ្មោះ តួនាទី និងអង្គភាព ដើម្បីចូលទស្សនា និងខ្ចី-សងសៀវភៅ។</li>
              <li>រាល់សំណើខ្ចី សង ខ្ចីបន្ត ខ្ចីសម្រាប់បង្រៀន និងសៀវភៅសិក្សាគោល ត្រូវរង់ចាំបណ្ណារក្ស ឬ Admin ចុច <strong>យល់ព្រម / បដិសេធ</strong>។</li>
            </ul>
          </div>
        </div>

        {/* Admin-Only Librarian Designation Card */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-700" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  កំណត់បណ្ណារក្សប្រចាំសាលា (កំណត់ដោយ ADMIN)
                </h3>
                <p className="text-[11px] text-slate-500">
                  មានតែ Admin និងបណ្ណារក្សដែលបានកំណត់ខាងក្រោមប៉ុណ្ណោះ ទើបអាចមើលឃើញផ្ទាំងគ្រប់គ្រងបណ្ណាល័យនេះ។ គណនីបុគ្គលិកទូទៅនឹងឃើញតែមុខងារបណ្ណាល័យសម្រាប់បុគ្គលិកប៉ុណ្ណោះ។
                </p>
              </div>
            </div>
            <span className="text-xs font-bold text-teal-800">
              បានជ្រើសរើស៖ {toKhmerNum(selectedLibrarians.length)} នាក់
            </span>
          </div>

          {selectedLibrarians.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {selectedLibrarians.map((name) => (
                <span
                  key={name}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 text-xs font-bold"
                >
                  <UserCheck className="w-3.5 h-3.5 text-teal-700" />
                  {name}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => toggleLibrarianName(name)}
                      className="text-teal-700 hover:text-rose-700 ml-0.5"
                      title="ដកចេញ"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}

          {isAdmin ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={libSearch}
                    onChange={(e) => setLibSearch(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះបុគ្គលិក ដើម្បីតែងតាំងជាបណ្ណារក្ស..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    playLibraryFeedback('success');
                    void onSaveLibrarians(selectedLibrarians);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition disabled:opacity-50"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  រក្សាទុកបញ្ជីបណ្ណារក្ស
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto p-1">
                {filteredStaffForLib.map((emp) => {
                  const checked = selectedLibrarians.includes(emp.nameKh);
                  return (
                    <label
                      key={emp.id || emp.nameKh}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition text-xs ${
                        checked
                          ? 'bg-teal-50 border-teal-500 text-teal-950'
                          : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100 text-slate-800'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLibrarianName(emp.nameKh)}
                        className="w-4 h-4 accent-teal-700 rounded shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="font-bold truncate">{emp.nameKh}</p>
                        {emp.duty && <p className="text-[11px] text-slate-500 truncate">{emp.duty}</p>}
                      </div>
                    </label>
                  );
                })}
                {filteredStaffForLib.length === 0 && (
                  <p className="col-span-full text-center text-xs text-slate-500 py-4">
                    មិនមានឈ្មោះបុគ្គលិកត្រូវនឹងការស្វែងរកទេ។
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              មានតែគណនី Admin ប៉ុណ្ណោះដែលអាចបន្ថែម ឬដកសិទ្ធិបណ្ណារក្សបាន។
            </p>
          )}
        </div>
      </div>
  );
}

// ======================== 1B. DIRECT BORROW FOR STUDENTS WITHOUT SMARTPHONES ========================
export function LibraryDirectBorrowPanel({
  classes,
  studentsByClass,
  availableBooks,
  onDirectBorrow,
  onManualStudentCheckin,
  onNotify,
}: {
  classes: string[];
  studentsByClass: Record<string, StudentDirEntry[]>;
  availableBooks: LibraryBook[];
  onDirectBorrow: (payload: {
    studentId: string;
    className: string;
    bookCodes: string[];
    dueDate: string;
  }) => Promise<void>;
  onManualStudentCheckin?: (payload: {
    studentId: string;
    studentCode: string;
    studentName: string;
    className: string;
  }) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [checkingInReader, setCheckingInReader] = useState(false);
  const today = useMemo(() => getTodayIso(), []);
  const maxDue = useMemo(() => addDaysIso(today, 5), [today]);

  const [selectedClass, setSelectedClass] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [dueDate, setDueDate] = useState(() => addDaysIso(getTodayIso(), 5));
  const [codeInput, setCodeInput] = useState('');
  const [bookSearch, setBookSearch] = useState('');
  const [cart, setCart] = useState<LibraryBook[]>([]);
  const [camOpen, setCamOpen] = useState(false);
  const [camErr, setCamErr] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });
  const availableBooksRef = useRef(availableBooks);
  availableBooksRef.current = availableBooks;

  const classStudents = useMemo(
    () => (selectedClass ? studentsByClass[selectedClass] || [] : []),
    [selectedClass, studentsByClass]
  );

  const filteredAvailable = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return availableBooks
      .filter((b) => !cart.some((c) => c.code === b.code))
      .filter(
        (b) =>
          !q ||
          b.code.toLowerCase().includes(q) ||
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [availableBooks, cart, bookSearch]);

  const addCodeToCart = (rawCode: string) => {
    const clean = extractBookCodeFromQr(rawCode);
    if (!clean) return;
    if (cart.length >= 5) {
      playLibraryFeedback('error');
      onNotify('សិស្សម្នាក់អាចខ្ចីបានអតិបរមា ៥ ក្បាលប៉ុណ្ណោះ!', 'warning');
      return;
    }
    if (cart.some((c) => c.code.toUpperCase() === clean)) {
      playLibraryFeedback('error');
      onNotify(`លេខកូដ ${clean} មានក្នុងបញ្ជីរួចហើយ!`, 'warning');
      return;
    }
    const found = availableBooksRef.current.find((b) => b.code.toUpperCase() === clean);
    if (!found) {
      playLibraryFeedback('error');
      onNotify(`រកមិនឃើញសៀវភៅទំនេរលេខកូដ ${clean} ក្នុងប្រព័ន្ធទេ!`, 'error');
      return;
    }
    playLibraryFeedback('scan');
    setCart((prev) => [...prev, found]);
    setCodeInput('');
  };

  const addCodeRef = useRef(addCodeToCart);
  addCodeRef.current = addCodeToCart;

  useEffect(() => {
    if (!camOpen) return;
    let cancelled = false;
    setCamErr('');
    const timer = window.setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('librarian-direct-borrow-barcode');
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            const clean = extractBookCodeFromQr(decoded);
            if (!clean) return;
            const now = Date.now();
            if (lastScanRef.current.val === clean && now - lastScanRef.current.ts < 2000) return;
            lastScanRef.current = { val: clean, ts: now };
            addCodeRef.current(clean);
          },
          () => {}
        );
      } catch {
        if (!cancelled) {
          setCamErr('មិនអាចបើកកាមេរ៉ាស្កែន QR Code បានទេ សូមអនុញ្ញាតសិទ្ធិកាមេរ៉ា ឬប្រើម៉ាស៊ីនស្កែន USB។');
        }
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) {
        inst
          .stop()
          .then(() => {
            try {
              inst.clear();
            } catch {
              // ignore
            }
          })
          .catch(() => {
            try {
              inst.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [camOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass || !selectedStudentId) {
      playLibraryFeedback('error');
      onNotify('សូមជ្រើសរើសថ្នាក់ និងឈ្មោះសិស្សជាមុនសិន!', 'warning');
      return;
    }
    if (cart.length === 0) {
      playLibraryFeedback('error');
      onNotify('សូមស្កែន QR Code ឬជ្រើសរើសសៀវភៅយ៉ាងតិច ១ ក្បាល!', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      await onDirectBorrow({
        studentId: selectedStudentId,
        className: selectedClass,
        bookCodes: cart.map((b) => b.code),
        dueDate: dueDate || maxDue,
      });
      setCart([]);
      setSelectedStudentId('');
      setCamOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
      >
        <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-teal-700" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                ខ្ចីសៀវភៅផ្ទាល់ដោយបណ្ណារក្ស (សិស្សគ្មានទូរស័ព្ទ)
              </h3>
              <p className="text-[11px] text-slate-500">
                ជ្រើសថ្នាក់ ឈ្មោះសិស្ស ស្កែន QR Code ឬបញ្ចូលលេខកូដសៀវភៅ ជាការស្រេច
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-teal-800 tabular-nums">
            {toKhmerNum(cart.length)} / ៥ ក្បាល
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">ថ្នាក់ទី *</label>
            <select
              value={selectedClass}
              onChange={(e) => {
                playLibraryFeedback('tap');
                setSelectedClass(e.target.value);
                setSelectedStudentId('');
              }}
              required
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">-- ជ្រើសរើសថ្នាក់ទី --</option>
              {classes.map((cls) => (
                <option key={cls} value={cls}>
                  ថ្នាក់ទី {cls}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">ឈ្មោះសិស្ស *</label>
            <select
              value={selectedStudentId}
              onChange={(e) => {
                playLibraryFeedback('tap');
                setSelectedStudentId(e.target.value);
              }}
              disabled={!selectedClass}
              required
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="">-- ជ្រើសរើសឈ្មោះសិស្ស --</option>
              {classStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.studentName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Integrated Library Reading Check-in for Students without Smartphones */}
        {onManualStudentCheckin && (
          <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] text-emerald-900">
              <strong className="block">ចូលអានបណ្ណាល័យ (សម្រាប់សិស្សមិនមានទូរស័ព្ទដៃ)</strong>
              <span>ជ្រើសថ្នាក់ និងឈ្មោះសិស្សខាងលើ រួចចុចកត់ត្រាចូលអានភ្លាម ឬបន្តស្កែនសៀវភៅខ្ចីខាងក្រោម</span>
            </div>
            <button
              type="button"
              disabled={!selectedClass || !selectedStudentId || checkingInReader}
              onClick={async () => {
                const stu = classStudents.find((s) => s.id === selectedStudentId);
                if (!stu || !selectedClass) return;
                setCheckingInReader(true);
                try {
                  await onManualStudentCheckin({
                    studentId: stu.id,
                    studentCode: stu.studentId || stu.id,
                    studentName: stu.studentName,
                    className: selectedClass,
                  });
                } finally {
                  setCheckingInReader(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50 shrink-0"
            >
              {checkingInReader ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" />
              )}
              <span>កត់ត្រាចូលអានបណ្ណាល័យ</span>
            </button>
          </div>
        )}

        {/* QR Code Scanner & Input */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700">
              ស្កែន QR Code ឬវាយលេខកូដសៀវភៅ
            </label>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setCamOpen((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                camOpen
                  ? 'bg-slate-800 text-white'
                  : 'bg-teal-700 hover:bg-teal-800 text-white'
              }`}
            >
              {camOpen ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" />
                  បិទកាមេរ៉ា
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  បើកកាមេរ៉ាស្កែន QR Code
                </>
              )}
            </button>
          </div>

          {camOpen && (
            <div className="bg-slate-950 rounded-xl p-2.5 space-y-2">
              {camErr && (
                <div className="p-2.5 rounded-lg bg-rose-950 text-rose-200 text-xs">{camErr}</div>
              )}
              <div
                id="librarian-direct-borrow-barcode"
                className="w-full rounded-lg overflow-hidden bg-black min-h-[170px]"
              />
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCodeToCart(codeInput);
                }
              }}
              placeholder="ស្កែន QR Code ឬវាយលេខកូដ (ឧ. LIB-2026-001) រួចចុច Enter..."
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="button"
              onClick={() => addCodeToCart(codeInput)}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              បន្ថែម
            </button>
          </div>
        </div>

        {/* Selected Books Cart */}
        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-800">
            សៀវភៅដែលបានស្កែន ({toKhmerNum(cart.length)} ក្បាល)
          </p>
          {cart.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-500">
              មិនទាន់មានសៀវភៅក្នុងបញ្ជីខ្ចីទេ សូមស្កែន QR Code ឬចុចជ្រើសពីបញ្ជីខាងស្ដាំ។
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {cart.map((b, idx) => (
                <div
                  key={b.code}
                  className="px-3 py-2.5 bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      {toKhmerNum(idx + 1)}. {b.title}
                    </p>
                    <p className="text-[11px] font-mono text-teal-800">{b.code}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      playLibraryFeedback('tap');
                      setCart((prev) => prev.filter((item) => item.code !== b.code));
                    }}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="ដកចេញ"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3 pt-1">
          <div className="flex-1 min-w-[180px]">
            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-teal-700" />
              កាលបរិច្ឆេទសងត្រឡប់ (អតិបរមា ៥ ថ្ងៃ)
            </label>
            <input
              type="date"
              min={today}
              max={maxDue}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || !selectedStudentId || cart.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            បញ្ជាក់ខ្ចីសៀវភៅ ({toKhmerNum(cart.length)} ក្បាល)
          </button>
        </div>
      </form>

      {/* Right: Quick Pick Available Books */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3.5">
        <div className="pb-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-teal-700" />
            ជ្រើសសៀវភៅទំនេររហ័ស ({toKhmerNum(availableBooks.length)} ក្បាល)
          </h3>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={bookSearch}
            onChange={(e) => setBookSearch(e.target.value)}
            placeholder="ស្វែងរកតាមលេខកូដ ឬចំណងជើងសៀវភៅ..."
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
        <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto border border-slate-200 rounded-xl">
          {filteredAvailable.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              មិនមានសៀវភៅទំនេរត្រូវនឹងការស្វែងរកទេ។
            </p>
          ) : (
            filteredAvailable.map((b) => (
              <div
                key={b.id}
                className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{b.title}</p>
                  <p className="text-[11px] text-slate-500 truncate">
                    <span className="font-mono font-bold text-teal-800">{b.code}</span> · {b.author}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => addCodeToCart(b.code)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  ជ្រើស
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ======================== 2. APPROVALS QUEUE PANEL ========================
export function LibraryApprovalsPanel({
  requests,
  onReview,
}: {
  requests: LibraryRequest[];
  onReview: (id: string, decision: 'APPROVED' | 'REJECTED', reason?: string) => Promise<void>;
}) {
  const [filterStatus, setFilterStatus] = useState<'PENDING' | 'ALL'>('PENDING');
  const [filterType, setFilterType] = useState<
    'ALL' | 'BORROW' | 'RETURN' | 'RENEW' | 'TEACHING_BORROW' | 'HOMEROOM_TEXTBOOK'
  >('ALL');
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'PENDING').length,
    [requests]
  );

  const visibleRequests = useMemo(() => {
    return requests.filter((r) => {
      const okStatus = filterStatus === 'ALL' || r.status === 'PENDING';
      const okType = filterType === 'ALL' || r.type === filterType;
      return okStatus && okType;
    });
  }, [requests, filterStatus, filterType]);

  const handleApprove = async (id: string) => {
    setBusyId(id);
    try {
      await onReview(id, 'APPROVED');
      playLibraryFeedback('success');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmReject = async (id: string) => {
    const clean = rejectReason.trim();
    if (!clean) return;
    setBusyId(id);
    try {
      await onReview(id, 'REJECTED', clean);
      playLibraryFeedback('tap');
      setRejectingId(null);
      setRejectReason('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-bold text-slate-900">
            សំណើខ្ចី សង ខ្ចីបន្ត បង្រៀន និងសៀវភៅសិក្សាគោល ({toKhmerNum(pendingCount)} រង់ចាំអនុម័ត)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setFilterStatus('PENDING');
              }}
              className={`px-3 py-1 rounded-md transition ${
                filterStatus === 'PENDING' ? 'bg-teal-700 text-white' : 'text-slate-600'
              }`}
            >
              រង់ចាំអនុម័ត ({toKhmerNum(pendingCount)})
            </button>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setFilterStatus('ALL');
              }}
              className={`px-3 py-1 rounded-md transition ${
                filterStatus === 'ALL' ? 'bg-teal-700 text-white' : 'text-slate-600'
              }`}
            >
              ទាំងអស់ ({toKhmerNum(requests.length)})
            </button>
          </div>

          <select
            value={filterType}
            onChange={(e) =>
              setFilterType(
                e.target.value as
                  | 'ALL'
                  | 'BORROW'
                  | 'RETURN'
                  | 'RENEW'
                  | 'TEACHING_BORROW'
                  | 'HOMEROOM_TEXTBOOK'
              )
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
          >
            <option value="ALL">គ្រប់ប្រភេទសំណើ</option>
            <option value="BORROW">ស្នើខ្ចីសៀវភៅ</option>
            <option value="RETURN">ស្នើសងសៀវភៅ</option>
            <option value="RENEW">ស្នើខ្ចីបន្ត</option>
            <option value="TEACHING_BORROW">ខ្ចីសម្រាប់បង្រៀន (បុគ្គលិក)</option>
            <option value="HOMEROOM_TEXTBOOK">ខ្ចីសៀវភៅសិក្សាគោល (បន្ទុកថ្នាក់)</option>
          </select>
        </div>
      </div>

      {visibleRequests.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 py-12 text-center text-xs text-slate-500">
          {filterStatus === 'PENDING'
            ? 'មិនមានសំណើខ្ចី-សងកំពុងរង់ចាំអនុម័តទេ។'
            : 'មិនទាន់មានប្រវត្តិសំណើពីសិស្សទេ។'}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRequests.map((req) => {
            const isPending = req.status === 'PENDING';
            const isBusy = busyId === req.id;
            const isRejectOpen = rejectingId === req.id;
            const isBulkClass =
              req.type === 'TEACHING_BORROW' || req.type === 'HOMEROOM_TEXTBOOK';
            const typeLabel =
              req.type === 'BORROW'
                ? 'ស្នើសុំខ្ចីសៀវភៅ'
                : req.type === 'RETURN'
                  ? 'ស្នើសុំសងសៀវភៅ'
                  : req.type === 'RENEW'
                    ? 'ស្នើសុំខ្ចីបន្ត'
                    : req.type === 'TEACHING_BORROW'
                      ? 'ខ្ចីសម្រាប់បង្រៀន'
                      : 'ខ្ចីសៀវភៅសិក្សាគោល (បន្ទុកថ្នាក់)';
            const typeColor =
              req.type === 'BORROW'
                ? 'text-amber-700'
                : req.type === 'RETURN'
                  ? 'text-emerald-700'
                  : req.type === 'RENEW'
                    ? 'text-blue-700'
                    : req.type === 'TEACHING_BORROW'
                      ? 'text-indigo-700'
                      : 'text-purple-700';

            const roleMeta =
              req.requesterRole === 'GUEST'
                ? `ភ្ញៀវ (${req.visitorRole || '-'}${req.visitorOrganization ? ` · ${req.visitorOrganization}` : ''})`
                : req.requesterRole === 'STAFF'
                  ? `បុគ្គលិក${req.className ? ` · ថ្នាក់ ${req.className}` : ''}`
                  : `ថ្នាក់ទី ${req.className || '-'}`;

            return (
              <div
                key={req.id}
                className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-bold ${typeColor}`}>{typeLabel}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-bold text-slate-900">{req.studentName}</span>
                      <span className="text-slate-600 font-semibold">({roleMeta})</span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono">
                      ម៉ោងផ្ញើ៖ {req.createdAt}
                      {req.requestedDueDate ? ` · ថ្ងៃសងកំណត់៖ ${req.requestedDueDate}` : ''}
                      {req.returnMonth ? ` · ខែសងត្រឡប់៖ ${req.returnMonth}` : ''}
                      {isBulkClass
                        ? ` · សរុប ${toKhmerNum(req.totalTypes || req.books.length)} ប្រភេទ / ${toKhmerNum(req.totalCopies || req.books.reduce((s, b) => s + (b.quantity || 1), 0))} ក្បាល`
                        : ''}
                    </p>
                  </div>

                  <span
                    className={`text-xs font-bold ${
                      req.status === 'APPROVED'
                        ? 'text-emerald-700'
                        : req.status === 'REJECTED'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {req.status === 'APPROVED'
                      ? `បានយល់ព្រម (${req.reviewedBy || '-'})`
                      : req.status === 'REJECTED'
                        ? `បានបដិសេធ (${req.reviewedBy || '-'})`
                        : 'រង់ចាំពិនិត្យ'}
                  </span>
                </div>

                <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200/70">
                  {req.books.map((b, i) => (
                    <div
                      key={`${req.id}-${b.code}-${i}`}
                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">
                          {toKhmerNum(i + 1)}. {b.title}
                        </span>
                        {b.author && <span className="text-slate-500 ml-1.5">({b.author})</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        {typeof b.quantity === 'number' && b.quantity > 0 && (
                          <span className="font-bold text-indigo-700">
                            × {toKhmerNum(b.quantity)} ក្បាល
                          </span>
                        )}
                        {b.code && !b.code.startsWith('CUSTOM-') && !b.code.startsWith('TB-') && (
                          <span className="font-mono font-bold text-teal-800">{b.code}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {req.status === 'REJECTED' && req.rejectionReason && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                    មូលហេតុបដិសេធ៖ {req.rejectionReason}
                  </div>
                )}

                {isPending && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApprove(req.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {req.type === 'RETURN'
                          ? 'ទទួលសៀវភៅ / យល់ព្រម'
                          : 'យល់ព្រមសំណើ'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(isRejectOpen ? null : req.id);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-bold transition disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        បដិសេធ
                      </button>
                    </div>

                    {isRejectOpen && (
                      <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200 flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="សូមបញ្ជាក់មូលហេតុនៃការបដិសេធ (ឧ. សៀវភៅខូចខាត, មិនទាន់យកមកពិនិត្យ)..."
                          className="flex-1 px-3 py-2 rounded-lg border border-rose-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                        <button
                          type="button"
                          disabled={!rejectReason.trim() || isBusy}
                          onClick={() => void handleConfirmReject(req.id)}
                          className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold whitespace-nowrap disabled:opacity-50"
                        >
                          បញ្ជាក់បដិសេធ
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ======================== 3. READER ATTENDANCE LOG PANEL (LIST + BY CLASS + PER STUDENT) ========================
export function LibraryReadersPanel({
  schoolName,
  readerLogs,
  classes,
  studentsByClass,
  onCheckinBadgeQr,
  onCheckinManual,
  onNotify,
}: {
  schoolName: string;
  readerLogs: LibraryReaderLog[];
  classes: string[];
  studentsByClass: Record<string, StudentDirEntry[]>;
  onCheckinBadgeQr: (rawQr: string) => Promise<void>;
  onCheckinManual: (studentId: string, className: string) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [badgeCamOpen, setBadgeCamOpen] = useState(false);
  const [badgeCamErr, setBadgeCamErr] = useState('');
  const [badgeInput, setBadgeInput] = useState('');
  const [manualClass, setManualClass] = useState('');
  const [manualStudentId, setManualStudentId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [readerView, setReaderView] = useState<'students_list' | 'by_class' | 'by_student'>(
    'students_list'
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [visitorFilter, setVisitorFilter] = useState<'ALL' | 'STUDENT' | 'STAFF' | 'GUEST'>('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onCheckinRef = useRef(onCheckinBadgeQr);
  onCheckinRef.current = onCheckinBadgeQr;
  const lastScanRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });

  useEffect(() => {
    if (!badgeCamOpen) return;
    let cancelled = false;
    setBadgeCamErr('');
    const timer = window.setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('librarian-student-badge-qr');
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decoded) => {
            const clean = String(decoded || '').trim();
            if (!clean) return;
            const now = Date.now();
            if (lastScanRef.current.val === clean && now - lastScanRef.current.ts < 2200) return;
            lastScanRef.current = { val: clean, ts: now };
            void onCheckinRef.current(clean);
          },
          () => {}
        );
      } catch {
        if (!cancelled) {
          setBadgeCamErr('មិនអាចបើកកាមេរ៉ាស្កែនផ្លាកឈ្មោះបានទេ សូមអនុញ្ញាតសិទ្ធិកាមេរ៉ា ឬប្រើម៉ាស៊ីនស្កែន USB។');
        }
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const inst = scannerRef.current;
      scannerRef.current = null;
      if (inst) {
        inst
          .stop()
          .then(() => {
            try {
              inst.clear();
            } catch {
              // ignore
            }
          })
          .catch(() => {
            try {
              inst.clear();
            } catch {
              // ignore
            }
          });
      }
    };
  }, [badgeCamOpen]);

  const manualStudents = useMemo(
    () => (manualClass ? studentsByClass[manualClass] || [] : []),
    [manualClass, studentsByClass]
  );

  // Gender lookup map from studentsByClass
  const studentMetaLookup = useMemo(() => {
    const byId = new Map<string, { gender: string; className: string }>();
    const byName = new Map<string, { gender: string; className: string }>();
    for (const [cls, list] of Object.entries(studentsByClass || {})) {
      for (const s of list || []) {
        const meta = { gender: s.gender || '', className: cls };
        if (s.studentId) byId.set(s.studentId.trim().toLowerCase(), meta);
        if (s.id) byId.set(s.id.trim().toLowerCase(), meta);
        if (s.studentName) {
          byName.set(`${cls.toLowerCase()}::${s.studentName.trim().toLowerCase()}`, meta);
          byName.set(`*::${s.studentName.trim().toLowerCase()}`, meta);
        }
      }
    }
    return { byId, byName };
  }, [studentsByClass]);

  const resolveGender = (log: LibraryReaderLog): string => {
    if ((log.visitorType || 'STUDENT') !== 'STUDENT') return '-';
    const codeKey = (log.studentCode || '').trim().toLowerCase();
    if (codeKey && studentMetaLookup.byId.has(codeKey)) {
      return studentMetaLookup.byId.get(codeKey)?.gender || '-';
    }
    const cls = (log.className || '').trim().toLowerCase();
    const nm = (log.studentName || '').trim().toLowerCase();
    return (
      studentMetaLookup.byName.get(`${cls}::${nm}`)?.gender ||
      studentMetaLookup.byName.get(`*::${nm}`)?.gender ||
      '-'
    );
  };

  const applyDatePreset = (preset: 'today' | 'month' | 'all') => {
    playLibraryFeedback('tap');
    const today = getTodayIso();
    if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === 'month') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return readerLogs.filter((log) => {
      const okFrom = !dateFrom || (log.date || '') >= dateFrom;
      const okTo = !dateTo || (log.date || '') <= dateTo;
      const vType = log.visitorType || 'STUDENT';
      const okVisitor = visitorFilter === 'ALL' || vType === visitorFilter;
      const okClass = classFilter === 'ALL' || log.className === classFilter;
      const okQ =
        !q ||
        log.studentName.toLowerCase().includes(q) ||
        (log.className || '').toLowerCase().includes(q) ||
        (log.studentCode || '').toLowerCase().includes(q);
      return okFrom && okTo && okVisitor && okClass && okQ;
    });
  }, [readerLogs, dateFrom, dateTo, visitorFilter, classFilter, searchText]);

  // Student-only subset respecting date & search/class filters for Class Summary & Per-Student Ranking
  const filteredStudentLogs = useMemo(
    () => filteredLogs.filter((l) => (l.visitorType || 'STUDENT') === 'STUDENT'),
    [filteredLogs]
  );

  // Aggregate by Class
  const classSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        className: string;
        totalInClass: number;
        totalVisits: number;
        uniqueKeys: Set<string>;
        femaleVisits: number;
        maleVisits: number;
      }
    >();

    // Seed classes if viewing all classes
    if (classFilter === 'ALL' && !searchText.trim()) {
      for (const cls of classes) {
        map.set(cls, {
          className: cls,
          totalInClass: (studentsByClass[cls] || []).length,
          totalVisits: 0,
          uniqueKeys: new Set<string>(),
          femaleVisits: 0,
          maleVisits: 0,
        });
      }
    }

    for (const log of filteredStudentLogs) {
      const cls = (log.className || 'មិនមានថ្នាក់').trim() || 'មិនមានថ្នាក់';
      const entry = map.get(cls) || {
        className: cls,
        totalInClass: (studentsByClass[cls] || []).length,
        totalVisits: 0,
        uniqueKeys: new Set<string>(),
        femaleVisits: 0,
        maleVisits: 0,
      };
      entry.totalVisits += 1;
      const uniqKey = log.studentCode
        ? `ID:${log.studentCode.trim().toLowerCase()}`
        : `NM:${cls.toLowerCase()}::${log.studentName.trim().toLowerCase()}`;
      entry.uniqueKeys.add(uniqKey);
      const gender = resolveGender(log);
      if (gender.includes('ស្រី') || gender.toLowerCase() === 'f' || gender.toLowerCase() === 'female') {
        entry.femaleVisits += 1;
      } else if (gender && gender !== '-') {
        entry.maleVisits += 1;
      }
      map.set(cls, entry);
    }

    const grandVisits = filteredStudentLogs.length;
    return Array.from(map.values())
      .map((row) => ({
        className: row.className,
        totalInClass: row.totalInClass,
        totalVisits: row.totalVisits,
        uniqueStudents: row.uniqueKeys.size,
        femaleVisits: row.femaleVisits,
        maleVisits: row.maleVisits,
        sharePct: grandVisits > 0 ? (row.totalVisits / grandVisits) * 100 : 0,
      }))
      .sort((a, b) =>
        b.totalVisits !== a.totalVisits
          ? b.totalVisits - a.totalVisits
          : a.className.localeCompare(b.className, 'km')
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredStudentLogs, classes, studentsByClass, classFilter, searchText]);

  const classTotals = useMemo(() => {
    const activeClasses = classSummaryRows.filter((c) => c.totalVisits > 0).length;
    return {
      activeClasses,
      totalInClass: classSummaryRows.reduce((s, r) => s + r.totalInClass, 0),
      totalVisits: classSummaryRows.reduce((s, r) => s + r.totalVisits, 0),
      uniqueStudents: classSummaryRows.reduce((s, r) => s + r.uniqueStudents, 0),
      femaleVisits: classSummaryRows.reduce((s, r) => s + r.femaleVisits, 0),
      maleVisits: classSummaryRows.reduce((s, r) => s + r.maleVisits, 0),
    };
  }, [classSummaryRows]);

  // Per-Student Ranking
  const perStudentRows = useMemo(() => {
    const map = new Map<
      string,
      {
        studentName: string;
        studentCode: string;
        className: string;
        gender: string;
        visitCount: number;
        lastDate: string;
        lastTime: string;
      }
    >();
    for (const log of filteredStudentLogs) {
      const cls = log.className || '-';
      const key = log.studentCode
        ? `ID:${log.studentCode.trim().toLowerCase()}`
        : `NM:${cls.toLowerCase()}::${log.studentName.trim().toLowerCase()}`;
      const existing = map.get(key);
      const ts = `${log.date || ''} ${log.time || ''}`;
      if (!existing) {
        map.set(key, {
          studentName: log.studentName,
          studentCode: log.studentCode || '-',
          className: cls,
          gender: resolveGender(log),
          visitCount: 1,
          lastDate: log.date || '',
          lastTime: log.time || '',
        });
      } else {
        existing.visitCount += 1;
        if (ts > `${existing.lastDate} ${existing.lastTime}`) {
          existing.lastDate = log.date || '';
          existing.lastTime = log.time || '';
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      b.visitCount !== a.visitCount
        ? b.visitCount - a.visitCount
        : a.studentName.localeCompare(b.studentName, 'km')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredStudentLogs]);

  const dateRangeLabel =
    dateFrom && dateTo
      ? dateFrom === dateTo
        ? dateFrom
        : `${dateFrom} ដល់ ${dateTo}`
      : dateFrom
        ? `ចាប់ពី ${dateFrom}`
        : dateTo
          ? `រហូតដល់ ${dateTo}`
          : 'គ្រប់កាលបរិច្ឆេទ';

  const handleExportExcel = () => {
    if (filteredLogs.length === 0 && classTotals.totalVisits === 0) {
      onNotify('មិនមានទិន្នន័យអ្នកចូលអានសម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }
    const wb = XLSX.utils.book_new();

    const listRows = filteredLogs.map((l, idx) => ({
      'ល.រ': idx + 1,
      'ថ្ងៃខែឆ្នាំ': l.date,
      'ម៉ោងចូលអាន': l.time,
      'ឈ្មោះសិស្ស / អ្នកអាន': l.studentName,
      'ភេទ': resolveGender(l),
      'ថ្នាក់ / អង្គភាព':
        l.visitorType === 'GUEST'
          ? `${l.visitorRole || 'ភ្ញៀវ'}${l.visitorOrganization ? ` · ${l.visitorOrganization}` : ''}`
          : l.className || '-',
      'ប្រភេទ':
        l.visitorType === 'STAFF'
          ? 'បុគ្គលិក/គ្រូ'
          : l.visitorType === 'GUEST'
            ? 'ភ្ញៀវ'
            : 'សិស្ស',
      'វិធីចូលអាន': formatReaderMethod(l),
      'អ្នកកត់ត្រា': l.recordedBy || '-',
    }));
    const ws1 = XLSX.utils.json_to_sheet(
      listRows.length > 0 ? listRows : [{ 'ល.រ': '-', 'ឈ្មោះសិស្ស / អ្នកអាន': 'គ្មានទិន្នន័យ' }]
    );
    XLSX.utils.book_append_sheet(wb, ws1, 'បញ្ជីឈ្មោះចូលអាន');

    const classRows = [
      ...classSummaryRows.map((c, idx) => ({
        'ល.រ': idx + 1,
        'ថ្នាក់ទី': c.className,
        'សិស្សសរុបក្នុងថ្នាក់': c.totalInClass,
        'ចំនួនដងចូលអានសរុប': c.totalVisits,
        'សិស្សចូលអានផ្ទាល់ខ្លួន': c.uniqueStudents,
        'ស្រី (ដង)': c.femaleVisits,
        'ប្រុស (ដង)': c.maleVisits,
        'ភាគរយ (%)': Number(c.sharePct.toFixed(1)),
      })),
      {
        'ល.រ': '',
        'ថ្នាក់ទី': 'សរុបរួម',
        'សិស្សសរុបក្នុងថ្នាក់': classTotals.totalInClass,
        'ចំនួនដងចូលអានសរុប': classTotals.totalVisits,
        'សិស្សចូលអានផ្ទាល់ខ្លួន': classTotals.uniqueStudents,
        'ស្រី (ដង)': classTotals.femaleVisits,
        'ប្រុស (ដង)': classTotals.maleVisits,
        'ភាគរយ (%)': classTotals.totalVisits > 0 ? 100 : 0,
      },
    ];
    const ws2 = XLSX.utils.json_to_sheet(classRows);
    XLSX.utils.book_append_sheet(wb, ws2, 'ចំនួនសិស្សតាមថ្នាក់');

    const perStuRows = perStudentRows.map((s, idx) => ({
      'ល.រ': idx + 1,
      'ឈ្មោះសិស្ស': s.studentName,
      'ភេទ': s.gender,
      'ថ្នាក់ទី': s.className,
      'ចំនួនដងចូលអាន': s.visitCount,
      'ចូលអានចុងក្រោយ': `${s.lastDate} ${s.lastTime}`.trim(),
    }));
    const ws3 = XLSX.utils.json_to_sheet(
      perStuRows.length > 0 ? perStuRows : [{ 'ល.រ': '-', 'ឈ្មោះសិស្ស': 'គ្មានទិន្នន័យ' }]
    );
    XLSX.utils.book_append_sheet(wb, ws3, 'សង្ខេបតាមសិស្ស');

    XLSX.writeFile(wb, `បញ្ជីសិស្សចូលអានបណ្ណាល័យ_${getTodayIso()}.xlsx`);
    playLibraryFeedback('success');
    onNotify('បានទាញយកបញ្ជីសិស្សចូលអាន និងស្ថិតិតាមថ្នាក់ជា Excel (៣ សន្លឹក) រួចរាល់!', 'success');
  };

  const handlePrintPdf = () => {
    playLibraryFeedback('tap');
    let title = 'បញ្ជីឈ្មោះសិស្សដែលបានចូលអានសៀវភៅក្នុងបណ្ណាល័យ';
    let tableHtml = '';

    if (readerView === 'by_class') {
      title = 'បញ្ជីចំនួនសិស្សដែលបានចូលអានក្នុងបណ្ណាល័យតាមថ្នាក់';
      const rowsHtml = classSummaryRows
        .map(
          (c, idx) => `<tr>
            <td class="tc">${toKhmerNum(idx + 1)}</td>
            <td class="tc bold">ថ្នាក់ទី ${escapeHtml(c.className)}</td>
            <td class="tc">${toKhmerNum(c.totalInClass)}</td>
            <td class="tc bold">${toKhmerNum(c.totalVisits)}</td>
            <td class="tc">${toKhmerNum(c.uniqueStudents)}</td>
            <td class="tc">${toKhmerNum(c.femaleVisits)}</td>
            <td class="tc">${toKhmerNum(c.maleVisits)}</td>
            <td class="tc">${c.sharePct.toFixed(1)}%</td>
          </tr>`
        )
        .join('');
      tableHtml = `<table>
        <thead><tr>
          <th>ល.រ</th><th>ថ្នាក់ទី</th><th>សិស្សសរុប</th><th>ចំនួនដងចូលអាន</th><th>សិស្សផ្ទាល់ខ្លួន</th><th>ស្រី (ដង)</th><th>ប្រុស (ដង)</th><th>ភាគរយ</th>
        </tr></thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="8" class="tc">មិនមានទិន្នន័យទេ</td></tr>'}
          <tr class="tot">
            <td colspan="2" class="tc">សរុបរួម (${toKhmerNum(classTotals.activeClasses)} ថ្នាក់មានចូលអាន)</td>
            <td class="tc">${toKhmerNum(classTotals.totalInClass)}</td>
            <td class="tc">${toKhmerNum(classTotals.totalVisits)}</td>
            <td class="tc">${toKhmerNum(classTotals.uniqueStudents)}</td>
            <td class="tc">${toKhmerNum(classTotals.femaleVisits)}</td>
            <td class="tc">${toKhmerNum(classTotals.maleVisits)}</td>
            <td class="tc">${classTotals.totalVisits > 0 ? '100%' : '0%'}</td>
          </tr>
        </tbody>
      </table>`;
    } else if (readerView === 'by_student') {
      title = 'បញ្ជីសង្ខេបចំនួនដងចូលអានតាមសិស្សម្នាក់ៗ';
      const rowsHtml = perStudentRows
        .map(
          (s, idx) => `<tr>
            <td class="tc">${toKhmerNum(idx + 1)}</td>
            <td class="bold">${escapeHtml(s.studentName)}</td>
            <td class="tc">${escapeHtml(s.gender)}</td>
            <td class="tc">${escapeHtml(s.className)}</td>
            <td class="tc bold">${toKhmerNum(s.visitCount)} ដង</td>
            <td class="tc">${escapeHtml(`${s.lastDate} ${s.lastTime}`.trim())}</td>
          </tr>`
        )
        .join('');
      tableHtml = `<table>
        <thead><tr>
          <th>ល.រ</th><th>ឈ្មោះសិស្ស</th><th>ភេទ</th><th>ថ្នាក់ទី</th><th>ចំនួនដងចូលអាន</th><th>ចូលអានចុងក្រោយ</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="6" class="tc">មិនមានទិន្នន័យទេ</td></tr>'}</tbody>
      </table>`;
    } else {
      const rowsHtml = filteredLogs
        .map(
          (l, idx) => `<tr>
            <td class="tc">${toKhmerNum(idx + 1)}</td>
            <td class="tc">${escapeHtml(l.date)}</td>
            <td class="tc">${escapeHtml(l.time)}</td>
            <td class="bold">${escapeHtml(l.studentName)}</td>
            <td class="tc">${escapeHtml(resolveGender(l))}</td>
            <td class="tc">${escapeHtml(
              l.visitorType === 'GUEST'
                ? `${l.visitorRole || 'ភ្ញៀវ'}${l.visitorOrganization ? ` · ${l.visitorOrganization}` : ''}`
                : l.className || '-'
            )}</td>
            <td>${escapeHtml(formatReaderMethod(l))}</td>
            <td>${escapeHtml(l.recordedBy || '-')}</td>
          </tr>`
        )
        .join('');
      tableHtml = `<table>
        <thead><tr>
          <th>ល.រ</th><th>ថ្ងៃខែឆ្នាំ</th><th>ម៉ោងចូល</th><th>ឈ្មោះសិស្ស / អ្នកអាន</th><th>ភេទ</th><th>ថ្នាក់ទី</th><th>វិធីកត់ត្រា</th><th>អ្នកកត់ត្រា</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="8" class="tc">មិនមានទិន្នន័យអ្នកចូលអានទេ</td></tr>'}</tbody>
      </table>`;
    }

    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>${escapeHtml(title)}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #000; font-size: 9.5pt; }
        h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 12.5pt; font-weight: normal; margin: 0 0 4px; }
        .sub { text-align: center; margin-bottom: 10px; font-weight: 600; font-size: 9pt; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #334155; padding: 5px 7px; }
        th { background: #e2e8f0; text-align: center; font-weight: 700; }
        .tc { text-align: center; }
        .bold { font-weight: 700; }
        .tot td { background: #f1f5f9; font-weight: 700; }
      </style></head><body>
      <h2>${escapeHtml(title)} — ${escapeHtml(schoolName)}</h2>
      <div class="sub">កាលបរិច្ឆេទ៖ ${escapeHtml(dateRangeLabel)} · ចូលអានសរុប៖ ${toKhmerNum(filteredLogs.length)} ដង · សិស្សចូលអានផ្ទាល់ខ្លួន៖ ${toKhmerNum(perStudentRows.length)} នាក់</div>
      ${tableHtml}
      </body></html>`);
  };

  return (
    <div className="space-y-5">
      {/* Direct Librarian Check-In Studio (For Students Without Phones) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Option A: Scan Student Name-Badge QR Code */}
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <ScanLine className="w-4 h-4 text-teal-700" />
              ស្កែន QR លើផ្លាកឈ្មោះសិស្ស (សិស្សអត់ទូរស័ព្ទ)
            </h3>
            <button
              type="button"
              onClick={() => setBadgeCamOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 ${
                badgeCamOpen
                  ? 'bg-slate-800 text-white'
                  : 'bg-teal-700 hover:bg-teal-800 text-white'
              }`}
            >
              {badgeCamOpen ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" />
                  បិទកាមេរ៉ា
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  បើកកាមេរ៉ាស្កែន
                </>
              )}
            </button>
          </div>

          {badgeCamOpen && (
            <div className="bg-slate-950 rounded-xl p-2.5 space-y-2">
              {badgeCamErr && (
                <div className="p-2.5 rounded-lg bg-rose-950 text-rose-200 text-xs">{badgeCamErr}</div>
              )}
              <div
                id="librarian-student-badge-qr"
                className="w-full rounded-lg overflow-hidden bg-black min-h-[180px]"
              />
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!badgeInput.trim()) return;
              setSubmitting(true);
              try {
                await onCheckinBadgeQr(badgeInput.trim());
                setBadgeInput('');
              } finally {
                setSubmitting(false);
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={badgeInput}
              onChange={(e) => setBadgeInput(e.target.value)}
              placeholder="ស្កែនដោយម៉ាស៊ីនស្កែន USB ឬបញ្ចូល Link/ID ផ្លាកឈ្មោះសិស្ស..."
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              disabled={submitting || !badgeInput.trim()}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              កត់ចូលអាន
            </button>
          </form>
        </div>

        {/* Option B: Manual Class + Student Selector */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!manualStudentId) return;
            setSubmitting(true);
            try {
              await onCheckinManual(manualStudentId, manualClass);
              setManualStudentId('');
            } finally {
              setSubmitting(false);
            }
          }}
          className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
        >
          <div className="pb-2 border-b border-slate-100 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-teal-700" />
            <h3 className="text-sm font-bold text-slate-900">
              កត់ត្រាអ្នកចូលអានដោយចុចផ្ទាល់ (ជ្រើសថ្នាក់ និងឈ្មោះសិស្ស)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={manualClass}
              onChange={(e) => {
                setManualClass(e.target.value);
                setManualStudentId('');
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
              required
            >
              <option value="">-- ជ្រើសរើសថ្នាក់ទី --</option>
              {classes.map((cls) => (
                <option key={cls} value={cls}>
                  ថ្នាក់ទី {cls}
                </option>
              ))}
            </select>
            <select
              value={manualStudentId}
              onChange={(e) => setManualStudentId(e.target.value)}
              disabled={!manualClass}
              className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 disabled:bg-slate-100"
              required
            >
              <option value="">-- ជ្រើសរើសឈ្មោះសិស្ស --</option>
              {manualStudents.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.studentName}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={submitting || !manualStudentId}
            className="w-full py-2 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition disabled:opacity-50"
          >
            កត់ត្រាសិស្សចូលអានបណ្ណាល័យ
          </button>
        </form>
      </div>

      {/* Summary KPI Strip for Readers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">ចំនួនដងចូលអានសរុប</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{toKhmerNum(filteredLogs.length)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">សិស្សចូលអានផ្ទាល់ខ្លួន</p>
          <p className="mt-1 text-2xl font-bold text-teal-700">{toKhmerNum(perStudentRows.length)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">ចំនួនថ្នាក់មានសិស្សចូលអាន</p>
          <p className="mt-1 text-2xl font-bold text-indigo-700">{toKhmerNum(classTotals.activeClasses)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <p className="text-[11px] font-semibold text-slate-500">សិស្សស្រី / ប្រុស (ដង)</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            <span className="text-rose-600">{toKhmerNum(classTotals.femaleVisits)}</span>
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-blue-700">{toKhmerNum(classTotals.maleVisits)}</span>
          </p>
        </div>
      </div>

      {/* Reader Logs + Readers by Class + Per-Student Card */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Sub-View Tabs + Export Actions */}
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setReaderView('students_list');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                readerView === 'students_list'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              បញ្ជីឈ្មោះសិស្សចូលអាន ({toKhmerNum(filteredLogs.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setReaderView('by_class');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                readerView === 'by_class'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              ចំនួនសិស្សចូលអានតាមថ្នាក់ ({toKhmerNum(classSummaryRows.length)})
            </button>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setReaderView('by_student');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition whitespace-nowrap ${
                readerView === 'by_student'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              សង្ខេបតាមសិស្ស ({toKhmerNum(perStudentRows.length)})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              ទាញ Excel
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              ទាញ PDF / បោះពុម្ព
            </button>
          </div>
        </div>

        {/* Filters Row */}
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => applyDatePreset('today')}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 whitespace-nowrap"
            >
              ថ្ងៃនេះ
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('month')}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 whitespace-nowrap"
            >
              ខែនេះ
            </button>
            <button
              type="button"
              onClick={() => applyDatePreset('all')}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 whitespace-nowrap"
            >
              ទាំងអស់
            </button>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-semibold">ពី៖</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            />
            <span className="text-slate-500 font-semibold">ដល់៖</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            />
          </div>
          {readerView === 'students_list' && (
            <select
              value={visitorFilter}
              onChange={(e) =>
                setVisitorFilter(e.target.value as 'ALL' | 'STUDENT' | 'STAFF' | 'GUEST')
              }
              className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="ALL">គ្រប់ប្រភេទអ្នកអាន</option>
              <option value="STUDENT">សិស្សតែប៉ុណ្ណោះ</option>
              <option value="STAFF">បុគ្គលិក/គ្រូ</option>
              <option value="GUEST">ភ្ញៀវ/សាធារណៈ</option>
            </select>
          )}
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
          >
            <option value="ALL">គ្រប់ថ្នាក់</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                ថ្នាក់ទី {cls}
              </option>
            ))}
          </select>
          <div className="relative ml-auto">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="ស្វែងរកឈ្មោះសិស្ស ឬថ្នាក់..."
              className="pl-8 pr-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs w-44 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {/* Sub-View 1: Student / Reader Visit List */}
        {readerView === 'students_list' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ល.រ</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ថ្ងៃខែឆ្នាំ / ម៉ោង</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ឈ្មោះសិស្ស / អ្នកអាន</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ភេទ</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ថ្នាក់ទី / អង្គភាព</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">វិធីចូលអាន</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">កំណត់ត្រាដោយ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      មិនទាន់មានបញ្ជីអ្នកចូលអានសម្រាប់លក្ខខណ្ឌនេះទេ។
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log, idx) => (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 text-center text-slate-500">{toKhmerNum(idx + 1)}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                        {log.date} · {log.time}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {log.studentName}
                      </td>
                      <td className="px-4 py-2.5 text-center text-slate-600 whitespace-nowrap">
                        {resolveGender(log)}
                      </td>
                      <td className="px-4 py-2.5 text-center font-semibold text-slate-700 whitespace-nowrap">
                        {log.visitorType === 'GUEST'
                          ? `${log.visitorRole || 'ភ្ញៀវ'}${log.visitorOrganization ? ` · ${log.visitorOrganization}` : ''}`
                          : log.className || '-'}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            log.method === 'QR_SELF'
                              ? 'text-teal-700'
                              : log.method === 'LIBRARIAN_BADGE_QR'
                                ? 'text-blue-700'
                                : log.method === 'STAFF_QR' || log.method === 'STAFF_BUTTON'
                                  ? 'text-indigo-700'
                                  : log.method === 'GUEST_QR'
                                    ? 'text-amber-700'
                                    : 'text-slate-700'
                          }`}
                        >
                          {formatReaderMethod(log)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                        {log.recordedBy || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Sub-View 2: Readers Aggregated by Class */}
        {readerView === 'by_class' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ល.រ</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ថ្នាក់ទី</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">សិស្សសរុបក្នុងថ្នាក់</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចំនួនដងចូលអាន</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">សិស្សចូលអានផ្ទាល់ខ្លួន</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ស្រី (ដង)</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ប្រុស (ដង)</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ភាគរយ (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classSummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      មិនទាន់មានទិន្នន័យសិស្សចូលអានតាមថ្នាក់ទេ។
                    </td>
                  </tr>
                ) : (
                  <>
                    {classSummaryRows.map((row, idx) => (
                      <tr key={row.className} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5 text-center text-slate-500">{toKhmerNum(idx + 1)}</td>
                        <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                          ថ្នាក់ទី {row.className}
                        </td>
                        <td className="px-4 py-2.5 text-center text-slate-600">
                          {toKhmerNum(row.totalInClass)}
                        </td>
                        <td className="px-4 py-2.5 text-center font-bold text-teal-700">
                          {toKhmerNum(row.totalVisits)}
                        </td>
                        <td className="px-4 py-2.5 text-center font-semibold text-slate-800">
                          {toKhmerNum(row.uniqueStudents)}
                        </td>
                        <td className="px-4 py-2.5 text-center text-rose-700 font-semibold">
                          {toKhmerNum(row.femaleVisits)}
                        </td>
                        <td className="px-4 py-2.5 text-center text-blue-700 font-semibold">
                          {toKhmerNum(row.maleVisits)}
                        </td>
                        <td className="px-4 py-2.5 min-w-[140px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-600 rounded-full"
                                style={{ width: `${Math.min(100, row.sharePct)}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-bold text-slate-700 w-11 text-right">
                              {row.sharePct.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/80 font-bold text-slate-900 border-t-2 border-slate-300">
                      <td colSpan={2} className="px-4 py-2.5">
                        សរុបរួម ({toKhmerNum(classTotals.activeClasses)} ថ្នាក់មានចូលអាន)
                      </td>
                      <td className="px-4 py-2.5 text-center">{toKhmerNum(classTotals.totalInClass)}</td>
                      <td className="px-4 py-2.5 text-center text-teal-800">{toKhmerNum(classTotals.totalVisits)}</td>
                      <td className="px-4 py-2.5 text-center">{toKhmerNum(classTotals.uniqueStudents)}</td>
                      <td className="px-4 py-2.5 text-center text-rose-700">{toKhmerNum(classTotals.femaleVisits)}</td>
                      <td className="px-4 py-2.5 text-center text-blue-700">{toKhmerNum(classTotals.maleVisits)}</td>
                      <td className="px-4 py-2.5 text-right">{classTotals.totalVisits > 0 ? '100%' : '0%'}</td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Sub-View 3: Per-Student Visit Ranking */}
        {readerView === 'by_student' && (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ល.រ</th>
                  <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ឈ្មោះសិស្ស</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ភេទ</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ថ្នាក់ទី</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចំនួនដងចូលអាន</th>
                  <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចូលអានចុងក្រោយ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {perStudentRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      មិនទាន់មានទិន្នន័យសិស្សចូលអានទេ។
                    </td>
                  </tr>
                ) : (
                  perStudentRows.map((s, idx) => (
                    <tr key={`${s.className}-${s.studentName}-${idx}`} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 text-center text-slate-500">{toKhmerNum(idx + 1)}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {s.studentName}
                      </td>
                      <td className="px-4 py-2.5 text-center text-slate-600">{s.gender}</td>
                      <td className="px-4 py-2.5 text-center font-semibold text-slate-700">
                        ថ្នាក់ទី {s.className}
                      </td>
                      <td className="px-4 py-2.5 text-center font-bold text-teal-700">
                        {toKhmerNum(s.visitCount)} ដង
                      </td>
                      <td className="px-4 py-2.5 text-center font-mono text-slate-600 whitespace-nowrap">
                        {s.lastDate} · {s.lastTime}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ======================== 4. ACTIVE LOANS TRACKER (OVERDUE + LONG-BORROWED TRACKING) ========================
export function LibraryActiveLoansPanel({
  schoolName,
  books,
  classLoans = [],
  classes,
  onQuickReturnBook,
  onReturnClassLoan,
  onNotify,
}: {
  schoolName: string;
  books: LibraryBook[];
  classLoans?: LibraryClassLoan[];
  classes: string[];
  onQuickReturnBook: (book: LibraryBook) => Promise<void>;
  onReturnClassLoan?: (loan: LibraryClassLoan) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'not_due' | 'due_today' | 'overdue' | 'long_borrowed'
  >('all');
  const [classFilter, setClassFilter] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [classLoanFilter, setClassLoanFilter] = useState<'active' | 'all'>('active');

  const visibleClassLoans = useMemo(
    () =>
      classLoans.filter((l) => (classLoanFilter === 'active' ? l.status === 'active' : true)),
    [classLoans, classLoanFilter]
  );
  const activeClassLoanCount = useMemo(
    () => classLoans.filter((l) => l.status === 'active').length,
    [classLoans]
  );

  const borrowedBooks = useMemo(
    () => books.filter((b) => b.status === 'borrowed'),
    [books]
  );

  const enrichedLoans = useMemo(() => {
    return borrowedBooks
      .map((b) => ({
        book: b,
        due: computeLoanDueState(b.dueDate),
        daysBorrowed: computeBorrowedDays(b.borrowedAt),
        overdueDays: computeOverdueDays(b.dueDate),
      }))
      .sort((a, b) => {
        if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
        return b.daysBorrowed - a.daysBorrowed;
      });
  }, [borrowedBooks]);

  const counts = useMemo(() => {
    let notDue = 0;
    let dueToday = 0;
    let overdue = 0;
    let longBorrowed = 0;
    for (const item of enrichedLoans) {
      if (item.due.key === 'overdue') overdue++;
      else if (item.due.key === 'due_today') dueToday++;
      else notDue++;
      if (item.daysBorrowed >= 5) longBorrowed++;
    }
    return { total: enrichedLoans.length, notDue, dueToday, overdue, longBorrowed };
  }, [enrichedLoans]);

  const filteredLoans = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return enrichedLoans.filter(({ book, due, daysBorrowed }) => {
      const okStatus =
        statusFilter === 'all' ||
        (statusFilter === 'long_borrowed' ? daysBorrowed >= 5 : due.key === statusFilter);
      const okClass = classFilter === 'ALL' || (book.borrowerClass || '') === classFilter;
      const okQ =
        !q ||
        book.code.toLowerCase().includes(q) ||
        book.title.toLowerCase().includes(q) ||
        book.borrower.toLowerCase().includes(q) ||
        (book.borrowerClass || '').toLowerCase().includes(q);
      return okStatus && okClass && okQ;
    });
  }, [enrichedLoans, statusFilter, classFilter, searchText]);

  const handleExportExcel = () => {
    if (filteredLoans.length === 0) {
      onNotify('មិនមានទិន្នន័យសៀវភៅកំពុងខ្ចីសម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }
    const rows = filteredLoans.map(({ book, due, daysBorrowed, overdueDays }, idx) => ({
      'ល.រ': idx + 1,
      'លេខកូដសៀវភៅ': book.code,
      'ចំណងជើងសៀវភៅ': book.title,
      'ឈ្មោះអ្នកខ្ចី': book.borrower,
      'ថ្នាក់ទី': book.borrowerClass || '-',
      'ខ្ចីចាប់ពីថ្ងៃ': book.borrowedAt || '-',
      'ចំនួនថ្ងៃខ្ចី': daysBorrowed,
      'ដល់ថ្ងៃសង': book.dueDate || '-',
      'ហួសកំណត់ (ថ្ងៃ)': overdueDays,
      'ស្ថានភាពសង': `${due.label} (${due.detail})`,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'សៀវភៅកំពុងខ្ចី');
    XLSX.writeFile(wb, `បញ្ជីសៀវភៅដែលបានខ្ចី_${getTodayIso()}.xlsx`);
    onNotify('បានទាញយកបញ្ជីសៀវភៅដែលបានខ្ចីជា Excel រួចរាល់!', 'success');
  };

  const handlePrint = () => {
    const rowsHtml = filteredLoans
      .map(
        ({ book, due, daysBorrowed, overdueDays }, idx) => `<tr>
          <td class="tc">${toKhmerNum(idx + 1)}</td>
          <td class="tc">${escapeHtml(book.code)}</td>
          <td>${escapeHtml(book.title)}</td>
          <td>${escapeHtml(book.borrower)}</td>
          <td class="tc">${escapeHtml(book.borrowerClass || '-')}</td>
          <td class="tc">${escapeHtml(book.borrowedAt || '-')}</td>
          <td class="tc">${toKhmerNum(daysBorrowed)} ថ្ងៃ</td>
          <td class="tc">${escapeHtml(book.dueDate || '-')}</td>
          <td class="tc">${overdueDays > 0 ? `ហួស ${toKhmerNum(overdueDays)} ថ្ងៃ` : `${escapeHtml(due.label)} (${escapeHtml(due.detail)})`}</td>
        </tr>`
      )
      .join('');

    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>បញ្ជីសៀវភៅដែលបានខ្ចី</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { size: A4 landscape; margin: 10mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #000; font-size: 9.5pt; }
        h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 13pt; font-weight: normal; margin: 0 0 4px; }
        .sub { text-align: center; margin-bottom: 10px; font-weight: 600; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #334155; padding: 5px 7px; }
        th { background: #e2e8f0; text-align: center; font-weight: 700; }
        .tc { text-align: center; }
      </style></head><body>
      <h2>បញ្ជីសៀវភៅដែលបានខ្ចី និងខ្ចីយូរថ្ងៃ — ${escapeHtml(schoolName)}</h2>
      <div class="sub">សរុបកំពុងខ្ចី៖ ${toKhmerNum(counts.total)} ក្បាល · ហួសថ្ងៃសង៖ ${toKhmerNum(counts.overdue)} · ខ្ចីយូរថ្ងៃ (≥ ៥ ថ្ងៃ)៖ ${toKhmerNum(counts.longBorrowed)} · ដល់ថ្ងៃសង៖ ${toKhmerNum(counts.dueToday)}</div>
      <table>
        <thead><tr>
          <th>ល.រ</th><th>លេខកូដ</th><th>ចំណងជើងសៀវភៅ</th><th>អ្នកខ្ចី</th><th>ថ្នាក់ទី</th><th>ខ្ចីចាប់ពីថ្ងៃ</th><th>ចំនួនថ្ងៃខ្ចី</th><th>ដល់ថ្ងៃសង</th><th>ស្ថានភាព</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="9" class="tc">មិនមានសៀវភៅកំពុងខ្ចីទេ</td></tr>'}</tbody>
      </table></body></html>`);
  };

  return (
    <div className="space-y-4">
      {/* 5-State Due & Long-Borrowed Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 tabular-nums">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`text-left bg-white rounded-xl border p-3.5 transition ${
            statusFilter === 'all' ? 'border-teal-600 ring-1 ring-teal-600' : 'border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">កំពុងខ្ចីសរុប</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{toKhmerNum(counts.total)}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('overdue')}
          className={`text-left bg-white rounded-xl border p-3.5 transition ${
            statusFilter === 'overdue' ? 'border-rose-600 ring-1 ring-rose-600' : 'border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            ហួសថ្ងៃសង (ផុតកំណត់)
          </p>
          <p className="mt-1 text-2xl font-bold text-rose-700">{toKhmerNum(counts.overdue)}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('long_borrowed')}
          className={`text-left bg-white rounded-xl border p-3.5 transition ${
            statusFilter === 'long_borrowed'
              ? 'border-orange-600 ring-1 ring-orange-600'
              : 'border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-orange-600" />
            ខ្ចីយូរថ្ងៃ (≥ ៥ ថ្ងៃ)
          </p>
          <p className="mt-1 text-2xl font-bold text-orange-700">{toKhmerNum(counts.longBorrowed)}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('due_today')}
          className={`text-left bg-white rounded-xl border p-3.5 transition ${
            statusFilter === 'due_today' ? 'border-amber-600 ring-1 ring-amber-600' : 'border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">ដល់ថ្ងៃសង (ថ្ងៃនេះ)</p>
          <p className="mt-1 text-2xl font-bold text-amber-700">{toKhmerNum(counts.dueToday)}</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter('not_due')}
          className={`text-left bg-white rounded-xl border p-3.5 transition ${
            statusFilter === 'not_due' ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-200'
          }`}
        >
          <p className="text-xs font-semibold text-slate-500">មិនទាន់ដល់ថ្ងៃសង</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{toKhmerNum(counts.notDue)}</p>
        </button>
      </div>

      {/* Loans Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <BookCheck className="w-4 h-4 text-teal-700" />
              បញ្ជីសៀវភៅដែលបានខ្ចី ({toKhmerNum(filteredLoans.length)} ក្បាល)
            </h3>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="ALL">គ្រប់ថ្នាក់</option>
              {classes.map((cls) => (
                <option key={cls} value={cls}>
                  ថ្នាក់ទី {cls}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="ស្វែងរកសៀវភៅ ឬអ្នកខ្ចី..."
                className="pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-48 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              PDF / បោះពុម្ព
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">លេខកូដ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ចំណងជើងសៀវភៅ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ឈ្មោះអ្នកខ្ចី</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ថ្នាក់ទី</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ខ្ចីចាប់ពីថ្ងៃ</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចំនួនថ្ងៃខ្ចី</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ដល់ថ្ងៃសង</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ស្ថានភាព</th>
                <th className="px-4 py-2.5 text-right font-bold whitespace-nowrap">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredLoans.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    មិនមានសៀវភៅកំពុងខ្ចីត្រូវនឹងលក្ខខណ្ឌនេះទេ។
                  </td>
                </tr>
              ) : (
                filteredLoans.map(({ book, due, daysBorrowed, overdueDays }) => (
                  <tr
                    key={book.id}
                    className={
                      overdueDays > 0
                        ? 'bg-rose-50/40 hover:bg-rose-50/80'
                        : daysBorrowed >= 5
                          ? 'bg-amber-50/30 hover:bg-amber-50/70'
                          : 'hover:bg-slate-50/80'
                    }
                  >
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {book.code}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{book.title}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                      {book.borrower}
                    </td>
                    <td className="px-4 py-2.5 text-center text-slate-700 whitespace-nowrap">
                      {book.borrowerClass || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono text-slate-600 whitespace-nowrap">
                      {book.borrowedAt || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-center whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          overdueDays > 0
                            ? 'text-rose-700'
                            : daysBorrowed >= 5
                              ? 'text-orange-700'
                              : 'text-slate-700'
                        }`}
                      >
                        {toKhmerNum(daysBorrowed)} ថ្ងៃ
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                      {book.dueDate || '-'}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span className={`font-bold ${due.colorClass}`}>{due.label}</span>
                      <span className="text-[11px] text-slate-500 ml-1">({due.detail})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void onQuickReturnBook(book)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        ទទួលសង
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Staff Bulk Class Loans (Teaching + Homeroom Textbooks) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-indigo-700" />
            <h3 className="text-sm font-bold text-slate-900">
              បញ្ជីខ្ចីសម្រាប់បង្រៀន និងសៀវភៅសិក្សាគោល (បុគ្គលិក) ({toKhmerNum(activeClassLoanCount)} កំពុងខ្ចី)
            </h3>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs font-bold">
            <button
              type="button"
              onClick={() => setClassLoanFilter('active')}
              className={`px-3 py-1 rounded-md transition ${
                classLoanFilter === 'active' ? 'bg-indigo-700 text-white' : 'text-slate-600'
              }`}
            >
              កំពុងខ្ចី ({toKhmerNum(activeClassLoanCount)})
            </button>
            <button
              type="button"
              onClick={() => setClassLoanFilter('all')}
              className={`px-3 py-1 rounded-md transition ${
                classLoanFilter === 'all' ? 'bg-indigo-700 text-white' : 'text-slate-600'
              }`}
            >
              ទាំងអស់ ({toKhmerNum(classLoans.length)})
            </button>
          </div>
        </div>

        {visibleClassLoans.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            មិនមានបញ្ជីខ្ចីសម្រាប់បង្រៀន ឬសៀវភៅសិក្សាគោលទេ។
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleClassLoans.map((loan) => (
              <div
                key={loan.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`inline-flex items-center gap-1 font-bold ${
                        loan.loanKind === 'TEACHING' ? 'text-indigo-700' : 'text-purple-700'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      {loan.loanKind === 'TEACHING'
                        ? 'ខ្ចីសម្រាប់បង្រៀន'
                        : 'សៀវភៅសិក្សាគោល (បន្ទុកថ្នាក់)'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-bold text-slate-900">{loan.staffName}</span>
                    {loan.className && loan.className !== '-' && (
                      <span className="text-slate-600 font-semibold">(ថ្នាក់ {loan.className})</span>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-600">
                    សរុប <strong>{toKhmerNum(loan.totalTypes)} ប្រភេទ</strong> ·{' '}
                    <strong>{toKhmerNum(loan.totalCopies)} ក្បាល</strong> · ខ្ចីថ្ងៃ៖{' '}
                    <span className="font-mono">{loan.borrowedAt}</span>
                    {loan.dueDate ? (
                      <>
                        {' '}
                        · ថ្ងៃសង៖ <span className="font-mono font-bold">{loan.dueDate}</span>
                      </>
                    ) : null}
                    {loan.returnMonth ? (
                      <>
                        {' '}
                        · ខែសងត្រឡប់៖{' '}
                        <span className="font-mono font-bold">{loan.returnMonth}</span>
                      </>
                    ) : null}
                  </p>

                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {loan.items.map((it, idx) => (
                      <span
                        key={`${loan.id}-${idx}`}
                        className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-800"
                      >
                        {it.title} × <strong>{toKhmerNum(it.quantity)}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2">
                  {loan.status === 'active' && onReturnClassLoan ? (
                    <button
                      type="button"
                      onClick={() => void onReturnClassLoan(loan)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      ទទួលសងវិញ
                    </button>
                  ) : (
                    <span className="text-xs font-bold text-emerald-700">
                      បានសងរួច ({loan.returnedAt || '-'})
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
