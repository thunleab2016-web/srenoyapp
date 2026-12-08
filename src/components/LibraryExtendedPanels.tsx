import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type { LibraryBook, LibraryCabinet, OrgInfo } from '../types';
import { apiPost } from '../utils/api';
import { getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { buildBookQrPayload } from '../utils/libraryBookQr';
import { useUi } from './UiFeedback';
import { confirmReplaceOnImport } from '../utils/exportClear';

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

async function makeQrDataUrl(payload: string, width = 200): Promise<string> {
  try {
    return await QRCode.toDataURL(payload, {
      width,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
  } catch {
    return '';
  }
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

const BOOK_CATEGORIES = [
  'សៀវភៅសិក្សាគោល',
  'អក្សរសាស្ត្រខ្មែរ',
  'គណិតវិទ្យា',
  'វិទ្យាសាស្ត្រ',
  'ប្រវត្តិសាស្ត្រ',
  'ព័ត៌មានវិទ្យា',
  'ភាសាបរទេស',
  'គ្រប់គ្រង',
  'ចំណេះដឹងទូទៅ',
];

export const DEFAULT_CABINETS: LibraryCabinet[] = [
  { id: 'CAB-A', code: 'ទូរ A', name: 'ទូរអក្សរសាស្ត្រខ្មែរ & ភាសាបរទេស', zone: 'តំបន់ខាងឆ្វេង', categories: ['អក្សរសាស្ត្រខ្មែរ', 'ភាសាបរទេស'], shelfCount: 5, color: '#1d4ed8' },
  { id: 'CAB-B', code: 'ទូរ B', name: 'ទូរគណិតវិទ្យា & វិទ្យាសាស្ត្រ', zone: 'តំបន់កណ្ដាល', categories: ['គណិតវិទ្យា', 'វិទ្យាសាស្ត្រ'], shelfCount: 5, color: '#047857' },
  { id: 'CAB-C', code: 'ទូរ C', name: 'ទូរប្រវត្តិសាស្ត្រ & ចំណេះដឹងទូទៅ', zone: 'តំបន់ខាងស្ដាំ', categories: ['ប្រវត្តិសាស្ត្រ', 'ចំណេះដឹងទូទៅ'], shelfCount: 5, color: '#b45309' },
  { id: 'CAB-D', code: 'ទូរ D', name: 'ទូរព័ត៌មានវិទ្យា & សៀវភៅសិក្សាគោល', zone: 'តំបន់ខាងក្រោយ', categories: ['ព័ត៌មានវិទ្យា', 'គ្រប់គ្រង', 'សៀវភៅសិក្សាគោល'], shelfCount: 6, color: '#6d28d9' },
];

export const DEFAULT_INTERNAL_RULES: string[] = [
  '១. សូមរក្សាភាពស្ងៀមស្ងាត់ និងមិនត្រូវជជែកគ្នាឮៗ ឬបង្កសំឡេងរំខានក្នុងបណ្ណាល័យឡើយ។',
  '២. ហាមយកអាហារ ភេសជ្ជៈ ឬសម្ភារៈដែលធ្វើឱ្យប្រឡាក់សៀវភៅចូលក្នុងបន្ទប់អាន។',
  '៣. សូមថែរក្សាសៀវភៅឱ្យបានស្អាតបាត ហាមសរសេរ គូសវាស បត់សន្លឹក ឬហែកទំព័រសៀវភៅ។',
  '៤. សិស្សានុសិស្សអាចខ្ចីសៀវភៅបានតាមកាលកំណត់ និងត្រូវយកមកសងឱ្យទាន់ពេលវេលា។',
  '៥. ករណីធ្វើឱ្យសៀវភៅខូចខាត ឬបាត់បង់ អ្នកខ្ចីត្រូវជូនដំណឹងដល់បណ្ណារក្ស និងទទួលខុសត្រូវជំនួស ឬសងសំណងតាមគោលការណ៍សាលា។',
  '៦. ក្រោយអានរួច សូមទុកដាក់សៀវភៅ និងកៅអីឱ្យមានសណ្ដាប់ធ្នាប់ល្អតាមទូរកំណត់។',
];

// ============================================================================
// 1. CORE TEXTBOOKS COUNTER, STRUCTURED QR GENERATOR & EXCEL BULK IMPORT
// ============================================================================
export function LibraryTextbooksBulkQrPanel({
  books,
  cabinets,
  orgInfo,
  onReloadLibrary,
  onNotify,
}: {
  books: LibraryBook[];
  cabinets: LibraryCabinet[];
  orgInfo: OrgInfo;
  onReloadLibrary: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const { confirmAction } = useUi();
  const effectiveCabinets = cabinets.length > 0 ? cabinets : DEFAULT_CABINETS;

  // Structured Book / Core Textbook QR Generator form
  const [bookKind, setBookKind] = useState<'textbook' | 'general'>('textbook');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('ក្រសួងអប់រំ យុវជន និងកីឡា');
  const [publishYear, setPublishYear] = useState(String(new Date().getFullYear()));
  const [category, setCategory] = useState('សៀវភៅសិក្សាគោល');
  const [source, setSource] = useState('ក្រសួងអប់រំ / ថវិការដ្ឋ');
  const [quantity, setQuantity] = useState(5);
  const [cabinetId, setCabinetId] = useState(effectiveCabinets[0]?.id || 'CAB-D');
  const [shelfCode, setShelfCode] = useState('ធ្នើរ ១');
  const [submitting, setSubmitting] = useState(false);

  // Excel Bulk Import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [excelPreview, setExcelPreview] = useState<
    Array<{
      title: string;
      author: string;
      category: string;
      publishYear: string;
      source: string;
      quantity: number;
      bookKind: 'textbook' | 'general';
      cabinetId: string;
      shelfCode: string;
    }>
  >([]);
  const [importingExcel, setImportingExcel] = useState(false);

  // Multi-select generated QRs to print together on one A4 paper
  const [qrFilter, setQrFilter] = useState('');
  const [qrKindFilter, setQrKindFilter] = useState<'ALL' | 'textbook' | 'general'>('ALL');
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const [printing, setPrinting] = useState(false);

  const handleGenerateStructuredBooks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onNotify('សូមបញ្ចូលឈ្មោះសៀវភៅ!', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiPost<{
        success: boolean;
        createdBooks?: LibraryBook[];
        message?: string;
      }>('/api/library/bulk-import', {
        mode: 'merge',
        items: [
          {
            title: title.trim(),
            author: author.trim() || 'ក្រសួងអប់រំ',
            category,
            publishYear: publishYear.trim(),
            source: source.trim(),
            quantity: Math.max(1, Math.min(200, Number(quantity) || 1)),
            bookKind,
            cabinetId,
            shelfCode,
          },
        ],
      });
      if (res.success) {
        await onReloadLibrary();
        if (Array.isArray(res.createdBooks)) {
          setSelectedBookIds((prev) => {
            const next = new Set(prev);
            res.createdBooks!.forEach((b) => next.add(b.id));
            return next;
          });
        }
        setTitle('');
        onNotify(res.message || 'បានបង្កើតសៀវភៅ និង QR Code តាមចំនួនជោគជ័យ!', 'success');
      } else {
        onNotify(res.message || 'មិនអាចបង្កើតសៀវភៅបានទេ!', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadExcelTemplate = () => {
    const sample = [
      {
        ឈ្មោះសៀវភៅ: 'គណិតវិទ្យា ថ្នាក់ទី១២',
        អ្នកនិពន្ធ: 'ក្រសួងអប់រំ យុវជន និងកីឡា',
        ប្រភេទសៀវភៅ: 'សៀវភៅសិក្សាគោល',
        ឆ្នាំបោះពុម្ព: '2024',
        ប្រភព: 'ក្រសួងអប់រំ',
        ចំនួន: 10,
        ប្រភេទធំ: 'textbook',
        ទូរ: 'CAB-D',
        ធ្នើរ: 'ធ្នើរ ១',
      },
      {
        ឈ្មោះសៀវភៅ: 'រឿងផ្កាស្រពោន',
        អ្នកនិពន្ធ: 'នូ ហាច',
        ប្រភេទសៀវភៅ: 'អក្សរសាស្ត្រខ្មែរ',
        ឆ្នាំបោះពុម្ព: '2022',
        ប្រភព: 'អំណោយសប្បុរសជន',
        ចំនួន: 5,
        ប្រភេទធំ: 'general',
        ទូរ: 'CAB-A',
        ធ្នើរ: 'ធ្នើរ ២',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'BooksImport');
    XLSX.writeFile(wb, 'library_books_import_template.xlsx');
  };

  const handleExcelFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      const parsed = rows
        .map((r) => {
          const titleVal = String(
            r['ឈ្មោះសៀវភៅ'] || r['ចំណងជើង'] || r['title'] || r['Title'] || ''
          ).trim();
          if (!titleVal) return null;
          const rawKind = String(r['ប្រភេទធំ'] || r['bookKind'] || '').toLowerCase();
          const catVal = String(
            r['ប្រភេទសៀវភៅ'] || r['ប្រភេទ'] || r['category'] || r['Category'] || 'ចំណេះដឹងទូទៅ'
          ).trim();
          const isTb = rawKind.includes('text') || catVal.includes('សិក្សាគោល');
          return {
            title: titleVal,
            author: String(r['អ្នកនិពន្ធ'] || r['author'] || r['Author'] || 'ក្រសួងអប់រំ').trim(),
            category: catVal,
            publishYear: String(r['ឆ្នាំបោះពុម្ព'] || r['ឆ្នាំ'] || r['year'] || new Date().getFullYear()).trim(),
            source: String(r['ប្រភព'] || r['source'] || 'សាលារៀន').trim(),
            quantity: Math.max(1, Math.min(200, Number(r['ចំនួន'] || r['quantity'] || r['Qty'] || 1) || 1)),
            bookKind: (isTb ? 'textbook' : 'general') as 'textbook' | 'general',
            cabinetId: String(r['ទូរ'] || r['cabinetId'] || effectiveCabinets[0]?.id || 'CAB-A').trim(),
            shelfCode: String(r['ធ្នើរ'] || r['shelfCode'] || 'ធ្នើរ ១').trim(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      if (parsed.length === 0) {
        onNotify('មិនរកឃើញជួរសៀវភៅត្រឹមត្រូវក្នុងឯកសារ Excel ទេ!', 'warning');
        return;
      }
      setExcelPreview(parsed);
      onNotify(`បានអានបញ្ជីសៀវភៅ ${toKhmerNum(parsed.length)} មុខ សម្រាប់ត្រៀមនាំចូល!`, 'info');
    } catch {
      onNotify('មិនអាចអានឯកសារ Excel នេះបានទេ!', 'error');
    }
  };

  const handleConfirmExcelImport = async () => {
    if (excelPreview.length === 0) return;
    const ok = await confirmReplaceOnImport(confirmAction, 'បញ្ជីសៀវភៅបណ្ណាល័យ');
    if (!ok) return;
    setImportingExcel(true);
    try {
      const res = await apiPost<{
        success: boolean;
        createdBooks?: LibraryBook[];
        message?: string;
      }>('/api/library/bulk-import', { items: excelPreview, mode: 'replace' });
      if (res.success) {
        await onReloadLibrary();
        if (Array.isArray(res.createdBooks)) {
          setSelectedBookIds(new Set(res.createdBooks.map((b) => b.id)));
        }
        setExcelPreview([]);
        onNotify(res.message || 'បាននាំចូល Excel និងបង្កើត QR ទាំងអស់ជោគជ័យ!', 'success');
      } else {
        onNotify(res.message || 'នាំចូលបរាជ័យ!', 'error');
      }
    } finally {
      setImportingExcel(false);
    }
  };

  const filteredBooks = useMemo(() => {
    const q = qrFilter.trim().toLowerCase();
    return books.filter((b) => {
      if (qrKindFilter === 'textbook' && b.bookKind !== 'textbook' && b.category !== 'សៀវភៅសិក្សាគោល') {
        return false;
      }
      if (qrKindFilter === 'general' && (b.bookKind === 'textbook' || b.category === 'សៀវភៅសិក្សាគោល')) {
        return false;
      }
      if (!q) return true;
      return [b.code, b.title, b.category || '', b.publishYear || '', b.source || '', b.cabinetId || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [books, qrFilter, qrKindFilter]);

  const textbookSummary = useMemo(() => {
    const tb = books.filter((b) => b.bookKind === 'textbook' || b.category === 'សៀវភៅសិក្សាគោល');
    const grouped = new Map<string, { title: string; year: string; source: string; count: number }>();
    tb.forEach((b) => {
      const key = `${b.title}|${b.publishYear || ''}|${b.source || ''}`;
      const cur = grouped.get(key) || {
        title: b.title,
        year: b.publishYear || '—',
        source: b.source || '—',
        count: 0,
      };
      cur.count += 1;
      grouped.set(key, cur);
    });
    return { totalCopies: tb.length, rows: Array.from(grouped.values()) };
  }, [books]);

  const handlePrintSelectedQrsOnSameA4 = async () => {
    const chosen = books.filter((b) => selectedBookIds.has(b.id));
    if (chosen.length === 0) {
      onNotify('សូមធីកជ្រើសរើស QR សៀវភៅយ៉ាងតិច ១ ក្បាលដើម្បីបោះពុម្ពរួមគ្នា!', 'warning');
      return;
    }
    setPrinting(true);
    try {
      const cardsHtml: string[] = [];
      for (const b of chosen) {
        const qr = await makeQrDataUrl(buildBookQrPayload(b.code, b.title), 180);
        const cab = effectiveCabinets.find((c) => c.id === b.cabinetId);
        cardsHtml.push(`
          <div class="qr-card">
            <div class="qr-school">${escapeHtml(orgInfo.orgName || 'បណ្ណាល័យសាលា')}</div>
            <img src="${qr}" alt="QR" class="qr-img" />
            <div class="qr-code">${escapeHtml(b.code)}</div>
            <div class="qr-title">${escapeHtml(b.title)}</div>
            <div class="qr-meta">${escapeHtml(b.category || '')}${b.publishYear ? ` · ${escapeHtml(b.publishYear)}` : ''}</div>
            ${cab ? `<div class="qr-loc">${escapeHtml(cab.code)}${b.shelfCode ? ` / ${escapeHtml(b.shelfCode)}` : ''}</div>` : ''}
          </div>
        `);
      }

      const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
        <title>បោះពុម្ព QR សៀវភៅរួមគ្នាលើក្រដាស A4</title>
        <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
        <style>
          @page { size: A4 portrait; margin: 7mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
          .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
          .qr-card {
            border: 1px dashed #64748b;
            border-radius: 2.5mm;
            padding: 2mm;
            text-align: center;
            break-inside: avoid;
            background: #fff;
          }
          .qr-school { font-size: 7px; font-weight: 700; color: #1e3a8a; margin-bottom: 1mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .qr-img { width: 25mm; height: 25mm; margin: 0 auto; display: block; }
          .qr-code { font-family: monospace; font-size: 8px; font-weight: 800; color: #0f172a; margin-top: 1mm; }
          .qr-title { font-size: 7.5px; font-weight: 700; color: #1e293b; line-height: 1.25; max-height: 2.5em; overflow: hidden; margin-top: 0.5mm; }
          .qr-meta { font-size: 6.5px; color: #64748b; margin-top: 0.5mm; }
          .qr-loc { font-size: 6.5px; font-weight: 700; color: #047857; margin-top: 0.5mm; }
        </style></head><body><div class="grid">${cardsHtml.join('')}</div></body></html>`;
      await printHtmlViaIframe(htmlDoc);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Form 1: Core Textbooks & Structured QR ID Generator */}
        <form
          onSubmit={handleGenerateStructuredBooks}
          className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <BookMarked className="w-4 h-4 text-blue-700" />
                <span>រាប់សៀវភៅសិក្សាគោល & បង្កើត QR តាមចំនួន</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                បំបែកលេខកូដ QR ដោយស្វ័យប្រវត្តិ (ឆ្នាំ + ប្រភេទ + លេខរៀង) តាមចំនួនក្បាល
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 text-[11px] font-bold">
              សិក្សាគោល៖ {toKhmerNum(textbookSummary.totalCopies)} ក្បាល
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setBookKind('textbook');
                setCategory('សៀវភៅសិក្សាគោល');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                bookKind === 'textbook'
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              សៀវភៅសិក្សាគោល
            </button>
            <button
              type="button"
              onClick={() => {
                setBookKind('general');
                if (category === 'សៀវភៅសិក្សាគោល') setCategory('អក្សរសាស្ត្រខ្មែរ');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold border ${
                bookKind === 'general'
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-slate-50 text-slate-700 border-slate-200'
              }`}
            >
              សៀវភៅបណ្ណាល័យទូទៅ
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ឈ្មោះសៀវភៅ *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="ឧ. គណិតវិទ្យា ថ្នាក់ទី១២ / អក្សរសាស្ត្រខ្មែរ ថ្នាក់ទី១០..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ឆ្នាំបោះពុម្ព *</label>
              <input
                type="text"
                value={publishYear}
                onChange={(e) => setPublishYear(e.target.value)}
                placeholder="2024"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ប្រភេទសៀវភៅ</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                {BOOK_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ប្រភព</label>
              <input
                type="text"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="ក្រសួងអប់រំ / អំណោយ..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ចំនួនសៀវភៅ (បង្កើត QR តាមចំនួន) *</label>
              <input
                type="number"
                min={1}
                max={200}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-blue-700"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ទូរសៀវភៅ</label>
              <select
                value={cabinetId}
                onChange={(e) => setCabinetId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                {effectiveCabinets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">ធ្នើរ / ជាន់</label>
              <input
                type="text"
                value={shelfCode}
                onChange={(e) => setShelfCode(e.target.value)}
                placeholder="ធ្នើរ ១"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
          </div>

          <div className="text-[11px] text-slate-500 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
            គំរូលេខកូដ QR៖{' '}
            <strong className="font-mono text-blue-700">
              LIB-{publishYear.replace(/\D/g, '').slice(0, 4) || '2026'}-{bookKind === 'textbook' ? 'TBK' : 'GEN'}-XXXX
            </strong>{' '}
            (បង្កើត {toKhmerNum(quantity)} កូដដាច់ដោយឡែក)
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
            <span>បង្កើតសៀវភៅ & QR Code ចំនួន {toKhmerNum(quantity)} ក្បាល</span>
          </button>
        </form>

        {/* Form 2: Excel Bulk Import + Auto QR */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 flex flex-col justify-between space-y-3">
          <div className="space-y-3">
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>នាំចូលបញ្ជីសៀវភៅម្ដងច្រើនក្បាលតាម Excel (Bulk Import)</span>
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                ទាញយកគំរូ Excel បំពេញបញ្ជីសៀវភៅ រួចផ្ទុកឡើង — ប្រព័ន្ធនឹងបង្កើត QR Code ទាំងអស់ដោយស្វ័យប្រវត្តិ!
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadExcelTemplate}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>ទាញយកគំរូ Excel (.xlsx)</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleExcelFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>ជ្រើសឯកសារ Excel ដើម្បីនាំចូល</span>
              </button>
            </div>

            {excelPreview.length > 0 && (
              <div className="space-y-2">
                <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 text-slate-600 font-bold">
                      <tr>
                        <th className="px-2 py-1.5 text-left">ឈ្មោះសៀវភៅ</th>
                        <th className="px-2 py-1.5 text-center">ឆ្នាំ</th>
                        <th className="px-2 py-1.5 text-center">ចំនួន</th>
                        <th className="px-2 py-1.5 text-left">ប្រភព</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {excelPreview.map((row, i) => (
                        <tr key={i}>
                          <td className="px-2 py-1.5 font-semibold">{row.title}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{row.publishYear}</td>
                          <td className="px-2 py-1.5 text-center font-bold text-blue-700">
                            {toKhmerNum(row.quantity)}
                          </td>
                          <td className="px-2 py-1.5">{row.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setExcelPreview([])}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600"
                  >
                    បោះបង់
                  </button>
                  <button
                    type="button"
                    disabled={importingExcel}
                    onClick={handleConfirmExcelImport}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {importingExcel && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      នាំចូល & បង្កើត QR ({toKhmerNum(excelPreview.reduce((s, r) => s + r.quantity, 0))} ក្បាល)
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Textbook Count Summary Table */}
          {textbookSummary.rows.length > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <div className="text-xs font-bold text-slate-700 mb-1.5">
                សង្ខេបចំនួនសៀវភៅសិក្សាគោលក្នុងស្តុក
              </div>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-[11px]">
                  <thead className="bg-blue-50 text-blue-900 font-bold">
                    <tr>
                      <th className="px-2 py-1.5 text-left">ចំណងជើងសៀវភៅ</th>
                      <th className="px-2 py-1.5 text-center">ឆ្នាំ</th>
                      <th className="px-2 py-1.5 text-left">ប្រភព</th>
                      <th className="px-2 py-1.5 text-center">ចំនួន</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {textbookSummary.rows.map((r, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1 font-semibold">{r.title}</td>
                        <td className="px-2 py-1 text-center font-mono">{r.year}</td>
                        <td className="px-2 py-1">{r.source}</td>
                        <td className="px-2 py-1 text-center font-extrabold text-blue-700">
                          {toKhmerNum(r.count)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Multi-select QR Picker & Print Together on Same A4 Paper */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <Printer className="w-4 h-4 text-blue-700" />
              <span>ជ្រើសរើស QR សៀវភៅច្រើនក្បាល ដើម្បីបោះពុម្ពរួមគ្នាលើក្រដាស A4 តែមួយ</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              ធីកជ្រើសរើស QR សៀវភៅណាខ្លះដែលអ្នកចង់បោះពុម្ពរួមគ្នាក្នុងពេលតែមួយ (២៤ ស្លាក / ទំព័រ A4)
            </p>
          </div>
          <button
            type="button"
            disabled={printing || selectedBookIds.size === 0}
            onClick={handlePrintSelectedQrsOnSameA4}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
          >
            {printing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
            <span>បោះពុម្ព QR រួមគ្នាលើ A4 ({toKhmerNum(selectedBookIds.size)} ក្បាល)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={qrFilter}
              onChange={(e) => setQrFilter(e.target.value)}
              placeholder="ស្វែងរកតាមលេខកូដ QR ចំណងជើង ឆ្នាំ ឬប្រភព..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs"
            />
          </div>
          <select
            value={qrKindFilter}
            onChange={(e) => setQrKindFilter(e.target.value as 'ALL' | 'textbook' | 'general')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
          >
            <option value="ALL">ទាំងអស់</option>
            <option value="textbook">សៀវភៅសិក្សាគោល</option>
            <option value="general">សៀវភៅទូទៅ</option>
          </select>
          <button
            type="button"
            onClick={() => setSelectedBookIds(new Set(filteredBooks.slice(0, 120).map((b) => b.id)))}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50"
          >
            ជ្រើសទាំងអស់
          </button>
          <button
            type="button"
            onClick={() => setSelectedBookIds(new Set())}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50"
          >
            ដកចេញ
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {filteredBooks.slice(0, 180).map((b) => {
            const checked = selectedBookIds.has(b.id);
            const cab = effectiveCabinets.find((c) => c.id === b.cabinetId);
            return (
              <label
                key={b.id}
                className={`cursor-pointer rounded-xl border p-2.5 flex items-start gap-2.5 text-xs transition-all ${
                  checked ? 'bg-blue-50/70 border-blue-400' : 'bg-white border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setSelectedBookIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(b.id)) next.delete(b.id);
                      else next.add(b.id);
                      return next;
                    })
                  }
                  className="mt-0.5 w-4 h-4 accent-blue-700 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-mono font-extrabold text-blue-700 text-[11px] truncate">{b.code}</div>
                  <div className="font-bold text-slate-900 truncate">{b.title}</div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {b.category || 'ទូទៅ'} {b.publishYear ? `· ${b.publishYear}` : ''} {cab ? `· ${cab.code}` : ''}
                  </div>
                </div>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. DAMAGED / LOST BOOKS & COMPENSATION + OVERDUE TELEGRAM REMINDER
// ============================================================================
export function LibraryDamagedLostPanel({
  books,
  saving,
  lastOverdueReminderDate,
  onSaveBooks,
  onReloadLibrary,
  onNotify,
}: {
  books: LibraryBook[];
  saving: boolean;
  lastOverdueReminderDate?: string;
  onSaveBooks: (nextBooks: LibraryBook[]) => Promise<void>;
  onReloadLibrary: () => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [selectedBookId, setSelectedBookId] = useState('');
  const [incidentType, setIncidentType] = useState<'damaged' | 'lost'>('damaged');
  const [responsiblePerson, setResponsiblePerson] = useState('');
  const [damageNote, setDamageNote] = useState('');
  const [compensationStatus, setCompensationStatus] = useState<
    'pending' | 'compensated' | 'replaced' | 'waived'
  >('pending');
  const [compensationAmount, setCompensationAmount] = useState<number>(0);
  const [sendingTg, setSendingTg] = useState(false);

  const today = getTodayYMDLocal();
  const overdueBooks = useMemo(
    () => books.filter((b) => b.status === 'borrowed' && b.dueDate && b.dueDate.slice(0, 10) < today),
    [books, today]
  );

  const incidentBooks = useMemo(
    () => books.filter((b) => b.status === 'damaged' || b.status === 'lost'),
    [books]
  );

  const activeBooks = useMemo(
    () => books.filter((b) => b.status === 'available' || b.status === 'borrowed'),
    [books]
  );

  const handleRecordIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = books.find((b) => b.id === selectedBookId);
    if (!target) {
      onNotify('សូមជ្រើសរើសសៀវភៅជាមុនសិន!', 'warning');
      return;
    }
    const next = books.map((b) =>
      b.id === target.id
        ? {
            ...b,
            status: incidentType,
            incidentDate: today,
            responsiblePerson: responsiblePerson.trim() || b.borrower || 'មិនបានបញ្ជាក់',
            damageNote: damageNote.trim(),
            compensationStatus,
            compensationAmount: Number(compensationAmount) || 0,
            borrower: '',
            dueDate: '',
          }
        : b
    );
    await onSaveBooks(next);
    setSelectedBookId('');
    setResponsiblePerson('');
    setDamageNote('');
    setCompensationAmount(0);
    onNotify('បានកត់ត្រាសៀវភៅខូចខាត/បាត់បង់ និងស្ថានភាពសំណងជោគជ័យ!', 'success');
  };

  const handleUpdateCompensation = async (
    bookId: string,
    status: 'pending' | 'compensated' | 'replaced' | 'waived'
  ) => {
    const next = books.map((b) =>
      b.id === bookId
        ? {
            ...b,
            compensationStatus: status,
            status: status === 'replaced' ? ('available' as const) : b.status,
          }
        : b
    );
    await onSaveBooks(next);
    onNotify(
      status === 'replaced'
        ? 'បានកត់ត្រាជំនួសសៀវភៅថ្មី និងដាក់ចូលស្តុកវិញជោគជ័យ!'
        : 'បានធ្វើបច្ចុប្បន្នភាពស្ថានភាពសំណងជោគជ័យ!',
      'success'
    );
  };

  const handleRestoreBook = async (bookId: string) => {
    const next = books.map((b) =>
      b.id === bookId
        ? {
            ...b,
            status: 'available' as const,
            compensationStatus: 'replaced' as const,
          }
        : b
    );
    await onSaveBooks(next);
    onNotify('បានស្ដារសៀវភៅឱ្យប្រើប្រាស់ឡើងវិញជោគជ័យ!', 'success');
  };

  const handleSendOverdueTelegram = async () => {
    setSendingTg(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>('/api/library/overdue-remind', {
        forceSend: true,
      });
      if (res.success) {
        await onReloadLibrary();
        onNotify(res.message || 'បានផ្ញើសាររំលឹក Telegram ជោគជ័យ!', 'success');
      } else {
        onNotify(res.message || 'មិនអាចផ្ញើសារ Telegram បានទេ (សូមពិនិត្យការកំណត់ Telegram ក្នុង Admin Settings)!', 'warning');
      }
    } finally {
      setSendingTg(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Overdue Telegram Alert Bar */}
      <div className="bg-gradient-to-r from-rose-50 to-amber-50 rounded-2xl border border-rose-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-extrabold text-rose-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span>
              សៀវភៅខ្ចីហួសកំណត់ថ្ងៃសងបច្ចុប្បន្ន៖ {toKhmerNum(overdueBooks.length)} ក្បាល
            </span>
          </h3>
          <p className="text-xs text-rose-700">
            ផ្ញើសាររំលឹកតាម Telegram ទៅអ្នកគ្រប់គ្រង និងគ្រូបន្ទុកថ្នាក់ ដើម្បីតាមដានសិស្សសងសៀវភៅ។
            {lastOverdueReminderDate && ` (ផ្ញើចុងក្រោយ៖ ${lastOverdueReminderDate})`}
          </p>
        </div>
        <button
          type="button"
          disabled={sendingTg || overdueBooks.length === 0}
          onClick={handleSendOverdueTelegram}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
        >
          {sendingTg ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>ផ្ញើសាររំលឹក Telegram ឥឡូវនេះ</span>
        </button>
      </div>

      {/* Record Damaged / Lost Book Form */}
      <form
        onSubmit={handleRecordIncident}
        className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-3"
      >
        <h3 className="font-extrabold text-sm text-slate-900">
          កត់ត្រាសៀវភៅ ខូចខាត ឬ បាត់បង់ (ជាមួយសំណង / ជំនួសថ្មី)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ជ្រើសរើសសៀវភៅ *</label>
            <select
              value={selectedBookId}
              onChange={(e) => {
                setSelectedBookId(e.target.value);
                const found = books.find((b) => b.id === e.target.value);
                if (found?.borrower) setResponsiblePerson(found.borrower);
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              required
            >
              <option value="">-- ជ្រើសរើសសៀវភៅ --</option>
              {activeBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  [{b.code}] {b.title} {b.borrower ? `(ខ្ចីដោយ៖ ${b.borrower})` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ស្ថានភាព</label>
            <select
              value={incidentType}
              onChange={(e) => setIncidentType(e.target.value as 'damaged' | 'lost')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            >
              <option value="damaged">ខូចខាត (Damaged)</option>
              <option value="lost">បាត់បង់ (Lost)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">អ្នកទទួលខុសត្រូវ (សិស្ស/បុគ្គលិក)</label>
            <input
              type="text"
              value={responsiblePerson}
              onChange={(e) => setResponsiblePerson(e.target.value)}
              placeholder="ឈ្មោះអ្នកខ្ចី ឬអ្នកធ្វើខូច..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ស្ថានភាពសំណង</label>
            <select
              value={compensationStatus}
              onChange={(e) =>
                setCompensationStatus(e.target.value as 'pending' | 'compensated' | 'replaced' | 'waived')
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
            >
              <option value="pending">រង់ចាំការដោះស្រាយ / សំណង</option>
              <option value="compensated">បានសងប្រាក់រួចរាល់</option>
              <option value="replaced">បានទិញសៀវភៅថ្មីជំនួស</option>
              <option value="waived">លើកលែង (ខូចតាមអាយុកាល)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">ទឹកប្រាក់សំណង (រៀល)</label>
            <input
              type="number"
              min={0}
              value={compensationAmount}
              onChange={(e) => setCompensationAmount(Number(e.target.value) || 0)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">កំណត់សម្គាល់ការខូចខាត/បាត់</label>
            <input
              type="text"
              value={damageNote}
              onChange={(e) => setDamageNote(e.target.value)}
              placeholder="ឧ. រហែកក្រប / ទទឹកភ្លៀង / បាត់នៅផ្ទះ..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>កត់ត្រាទុកក្នុងបញ្ជីខូច/បាត់</span>
          </button>
        </div>
      </form>

      {/* Damaged & Lost Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 font-extrabold text-xs text-slate-800">
          បញ្ជីសៀវភៅខូចខាត និងបាត់បង់ ({toKhmerNum(incidentBooks.length)} ក្បាល)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="px-3 py-2 text-left">កូដ QR</th>
                <th className="px-3 py-2 text-left">ចំណងជើងសៀវភៅ</th>
                <th className="px-3 py-2 text-center">ស្ថានភាព</th>
                <th className="px-3 py-2 text-left">អ្នកទទួលខុសត្រូវ</th>
                <th className="px-3 py-2 text-left">មូលហេតុ/សម្គាល់</th>
                <th className="px-3 py-2 text-center">សំណង</th>
                <th className="px-3 py-2 text-center">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {incidentBooks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    មិនមានកំណត់ត្រាសៀវភៅខូចខាត ឬបាត់បង់ទេ។
                  </td>
                </tr>
              ) : (
                incidentBooks.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2 font-mono font-bold text-blue-700">{b.code}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{b.title}</td>
                    <td className="px-3 py-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                          b.status === 'lost'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {b.status === 'lost' ? 'បាត់បង់' : 'ខូចខាត'}
                      </span>
                    </td>
                    <td className="px-3 py-2">{b.responsiblePerson || '—'}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {b.damageNote || '—'}
                      {b.incidentDate && (
                        <div className="text-[10px] text-slate-400">{b.incidentDate}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <select
                        value={b.compensationStatus || 'pending'}
                        onChange={(e) =>
                          handleUpdateCompensation(
                            b.id,
                            e.target.value as 'pending' | 'compensated' | 'replaced' | 'waived'
                          )
                        }
                        className="px-2 py-1 rounded border border-slate-200 text-[11px] bg-white"
                      >
                        <option value="pending">រង់ចាំសំណង</option>
                        <option value="compensated">បានសងប្រាក់</option>
                        <option value="replaced">បានជំនួសសៀវភៅថ្មី</option>
                        <option value="waived">លើកលែង</option>
                      </select>
                      {Number(b.compensationAmount) > 0 && (
                        <div className="text-[10px] font-mono text-emerald-700 mt-0.5">
                          {toKhmerNum(Number(b.compensationAmount).toLocaleString())} ៛
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRestoreBook(b.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>ដាក់ចូលស្តុកវិញ</span>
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

// ============================================================================
// 3. INTERACTIVE CABINET MAP & MASTER BOOK DIRECTORY WITH LOCATION QR
// ============================================================================
export function LibraryMapDirectoryPanel({
  books,
  cabinets,
  orgInfo,
  saving,
  onSaveCabinets,
  onNotify,
}: {
  books: LibraryBook[];
  cabinets: LibraryCabinet[];
  orgInfo: OrgInfo;
  saving: boolean;
  onSaveCabinets: (nextCabinets: LibraryCabinet[]) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const effectiveCabinets = cabinets.length > 0 ? cabinets : DEFAULT_CABINETS;
  const [activeCabinetId, setActiveCabinetId] = useState<string>(effectiveCabinets[0]?.id || '');
  const [dirSearch, setDirSearch] = useState('');
  const [newCabCode, setNewCabCode] = useState('');
  const [newCabName, setNewCabName] = useState('');
  const [newCabZone, setNewCabZone] = useState('តំបន់កណ្ដាល');
  const [newCabCats, setNewCabCats] = useState('');
  const [qrPreviewMap, setQrPreviewMap] = useState<Record<string, string>>({});
  const [printingDir, setPrintingDir] = useState(false);

  // Grouped Master Directory: ល.រ | ចំណងជើងសៀវភៅ | ចំនួនសៀវភៅ | ប្រភព | ទីតាំង | QR ស្វែងរកទីតាំង
  const masterDirectory = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        title: string;
        category: string;
        source: string;
        count: number;
        availableCount: number;
        cabinetId: string;
        shelfCode: string;
        sampleCode: string;
      }
    >();
    books.forEach((b) => {
      const key = `${b.title.trim()}|${(b.source || '').trim()}`;
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
        if (b.status === 'available') existing.availableCount += 1;
        if (!existing.cabinetId && b.cabinetId) existing.cabinetId = b.cabinetId;
        if (!existing.shelfCode && b.shelfCode) existing.shelfCode = b.shelfCode;
      } else {
        // Infer cabinet by category if not assigned explicitly
        const inferredCab =
          b.cabinetId ||
          effectiveCabinets.find((c) => c.categories.includes(b.category || ''))?.id ||
          effectiveCabinets[0]?.id ||
          '';
        map.set(key, {
          key,
          title: b.title.trim(),
          category: b.category || 'ចំណេះដឹងទូទៅ',
          source: b.source || 'សាលារៀន',
          count: 1,
          availableCount: b.status === 'available' ? 1 : 0,
          cabinetId: inferredCab,
          shelfCode: b.shelfCode || 'ធ្នើរ ១',
          sampleCode: b.code,
        });
      }
    });
    const q = dirSearch.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (r) =>
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.source.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }, [books, effectiveCabinets, dirSearch]);

  useEffect(() => {
    let active = true;
    const baseUrl = `${window.location.origin}${window.location.pathname}`;
    Promise.all(
      masterDirectory.slice(0, 60).map(async (row) => {
        const url = `${baseUrl}?library=checkin&locate=${encodeURIComponent(row.title)}`;
        const qr = await makeQrDataUrl(url, 120);
        return [row.key, qr] as const;
      })
    ).then((pairs) => {
      if (!active) return;
      const obj: Record<string, string> = {};
      pairs.forEach(([k, v]) => {
        obj[k] = v;
      });
      setQrPreviewMap(obj);
    });
    return () => {
      active = false;
    };
  }, [masterDirectory]);

  const handleAddCabinet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCabCode.trim() || !newCabName.trim()) {
      onNotify('សូមបញ្ចូលកូដទូរ និងឈ្មោះទូរ!', 'warning');
      return;
    }
    const nextCab: LibraryCabinet = {
      id: `CAB-${Date.now()}`,
      code: newCabCode.trim(),
      name: newCabName.trim(),
      zone: newCabZone.trim() || 'តំបន់កណ្ដាល',
      categories: newCabCats
        .split(/[,、]/)
        .map((s) => s.trim())
        .filter(Boolean),
      shelfCount: 5,
      color: '#0f766e',
    };
    await onSaveCabinets([...effectiveCabinets, nextCab]);
    setNewCabCode('');
    setNewCabName('');
    setNewCabCats('');
    onNotify(`បានបន្ថែម ${nextCab.code} ចូលក្នុងផែនទីបណ្ណាល័យជោគជ័យ!`, 'success');
  };

  const handleDeleteCabinet = async (id: string) => {
    if (effectiveCabinets.length <= 1) return;
    await onSaveCabinets(effectiveCabinets.filter((c) => c.id !== id));
    onNotify('បានលុបទូរចេញពីផែនទីជោគជ័យ!', 'success');
  };

  const handlePrintMasterDirectory = async () => {
    setPrintingDir(true);
    try {
      const baseUrl = `${window.location.origin}${window.location.pathname}`;
      const rowsHtml: string[] = [];
      for (let i = 0; i < masterDirectory.length; i++) {
        const row = masterDirectory[i];
        const cab = effectiveCabinets.find((c) => c.id === row.cabinetId);
        const url = `${baseUrl}?library=checkin&locate=${encodeURIComponent(row.title)}`;
        const qr = qrPreviewMap[row.key] || (await makeQrDataUrl(url, 120));
        rowsHtml.push(`
          <tr>
            <td style="text-align:center;">${toKhmerNum(i + 1)}</td>
            <td style="font-weight:700;">${escapeHtml(row.title)}<div style="font-size:9px;color:#64748b;font-weight:400;">${escapeHtml(row.category)}</div></td>
            <td style="text-align:center;font-weight:700;">${toKhmerNum(row.count)}</td>
            <td>${escapeHtml(row.source)}</td>
            <td style="text-align:center;font-weight:700;color:#1d4ed8;">${escapeHtml(cab ? `${cab.code} (${cab.zone})` : '—')}<div style="font-size:9px;color:#475569;">${escapeHtml(row.shelfCode)}</div></td>
            <td style="text-align:center;">${qr ? `<img src="${qr}" style="width:18mm;height:18mm;" />` : ''}</td>
          </tr>
        `);
      }

      const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
        <title>បញ្ជីឈ្មោះសៀវភៅទាំងអស់ & QR ស្វែងរកទីតាំង</title>
        <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
        <style>
          @page { size: A4 portrait; margin: 10mm; }
          body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; font-size: 10.5px; color: #0f172a; }
          h2 { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; text-align: center; margin: 0 0 8px; font-size: 14px; }
          p { text-align: center; margin: 0 0 12px; font-size: 10px; color: #475569; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #334155; padding: 5px; vertical-align: middle; }
          th { background: #f1f5f9; font-weight: 700; text-align: center; }
        </style></head><body>
          <h2>បញ្ជីឈ្មោះសៀវភៅទាំងអស់ក្នុងបណ្ណាល័យ — ${escapeHtml(orgInfo.orgName)}</h2>
          <p>ស្កែន QR Code នៅជួរខាងស្ដាំ ដើម្បីស្វែងរកទីតាំងទូរ និងធ្នើរសៀវភៅក្នុងបណ្ណាល័យ</p>
          <table>
            <thead>
              <tr>
                <th style="width:36px;">ល.រ</th>
                <th>ចំណងជើងសៀវភៅ</th>
                <th style="width:65px;">ចំនួនសៀវភៅ</th>
                <th>ប្រភព</th>
                <th>ទីតាំងទូរ / ធ្នើរ</th>
                <th style="width:80px;">QR ស្វែងរកទីតាំង</th>
              </tr>
            </thead>
            <tbody>${rowsHtml.join('')}</tbody>
          </table>
        </body></html>`;
      await printHtmlViaIframe(htmlDoc);
    } finally {
      setPrintingDir(false);
    }
  };

  const activeCab = effectiveCabinets.find((c) => c.id === activeCabinetId) || effectiveCabinets[0];
  const booksInActiveCabinet = useMemo(() => {
    if (!activeCab) return [];
    return books.filter(
      (b) =>
        b.cabinetId === activeCab.id ||
        (!b.cabinetId && activeCab.categories.includes(b.category || ''))
    );
  }, [books, activeCab]);

  return (
    <div className="space-y-5">
      {/* Interactive Floor / Cabinet Map */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-700" />
              <span>ផែនទីនៃការរៀបចំសៀវភៅតាមទូរកំណត់ក្នុងបណ្ណាល័យ</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              ចុចលើទូរនីមួយៗដើម្បីមើលបញ្ជីសៀវភៅ និងប្រភេទសៀវភៅដែលបានរៀបចំទុក
            </p>
          </div>
        </div>

        {/* Visual Map Grid */}
        <div className="p-4 rounded-2xl bg-slate-50 border-2 border-dashed border-slate-300 space-y-3">
          <div className="text-center text-[11px] font-bold text-slate-500 uppercase tracking-wide">
            🚪 ច្រកចូលបណ្ណាល័យ • តុបណ្ណារក្ស (Check-in Counter)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {effectiveCabinets.map((cab) => {
              const count = books.filter(
                (b) => b.cabinetId === cab.id || (!b.cabinetId && cab.categories.includes(b.category || ''))
              ).length;
              const isSelected = activeCab?.id === cab.id;
              return (
                <div
                  key={cab.id}
                  onClick={() => setActiveCabinetId(cab.id)}
                  className={`cursor-pointer rounded-xl border-2 p-3.5 transition-all bg-white ${
                    isSelected
                      ? 'border-blue-600 shadow-md ring-2 ring-blue-100'
                      : 'border-slate-200 hover:border-blue-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="px-2.5 py-1 rounded-lg text-white text-xs font-extrabold"
                      style={{ backgroundColor: cab.color || '#1d4ed8' }}
                    >
                      {cab.code}
                    </span>
                    <span className="text-[11px] font-extrabold text-slate-700">
                      {toKhmerNum(count)} ក្បាល
                    </span>
                  </div>
                  <div className="font-bold text-xs text-slate-900 mt-2">{cab.name}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {cab.zone} · {toKhmerNum(cab.shelfCount)} ធ្នើរ
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {cab.categories.map((c) => (
                      <span
                        key={c}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9.5px] font-semibold"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  {effectiveCabinets.length > 1 && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCabinet(cab.id);
                        }}
                        className="text-[10px] text-rose-500 hover:text-rose-700 font-semibold"
                      >
                        លុបទូរ
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Cabinet Contents + Add New Cabinet */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 p-3.5">
            <div className="font-bold text-xs text-slate-800 mb-2">
              សៀវភៅក្នុង {activeCab?.code} — {activeCab?.name} ({toKhmerNum(booksInActiveCabinet.length)} ក្បាល)
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
              {booksInActiveCabinet.length === 0 ? (
                <div className="py-6 text-center text-slate-400">មិនទាន់មានសៀវភៅក្នុងទូរនេះទេ</div>
              ) : (
                booksInActiveCabinet.slice(0, 60).map((b) => (
                  <div key={b.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-bold text-blue-700 mr-2">{b.code}</span>
                      <span className="font-semibold text-slate-800">{b.title}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 shrink-0">{b.shelfCode || 'ធ្នើរ ១'}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleAddCabinet} className="lg:col-span-5 rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/70">
            <div className="font-bold text-xs text-slate-800">បន្ថែមទូរសៀវភៅថ្មីក្នុងផែនទី</div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newCabCode}
                onChange={(e) => setNewCabCode(e.target.value)}
                placeholder="កូដទូរ (ឧ. ទូរ E)"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              />
              <input
                type="text"
                value={newCabZone}
                onChange={(e) => setNewCabZone(e.target.value)}
                placeholder="តំបន់ (ឧ. ខាងជើង)"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              />
            </div>
            <input
              type="text"
              value={newCabName}
              onChange={(e) => setNewCabName(e.target.value)}
              placeholder="ឈ្មោះទូរ (ឧ. ទូរសៀវភៅរឿងនិទាន)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            />
            <input
              type="text"
              value={newCabCats}
              onChange={(e) => setNewCabCats(e.target.value)}
              placeholder="ប្រភេទសៀវភៅ (បំបែកដោយ ,)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
            >
              + បន្ថែមទូរក្នុងផែនទី
            </button>
          </form>
        </div>
      </div>

      {/* Master Book Directory with Location QR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-700" />
              <span>បញ្ជីឈ្មោះសៀវភៅទាំងអស់ & QR ស្កែនស្វែងរកទីតាំងសៀវភៅ</span>
            </h3>
            <p className="text-[11px] text-slate-500">
              ល.រ · ចំណងជើងសៀវភៅ · ចំនួនសៀវភៅ · ប្រភព · ទីតាំងទូរ · QR សម្រាប់សិស្សស្កែនរកទីតាំងក្នុងបណ្ណាល័យ
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={dirSearch}
              onChange={(e) => setDirSearch(e.target.value)}
              placeholder="ស្វែងរកចំណងជើងសៀវភៅ..."
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48"
            />
            <button
              type="button"
              disabled={printingDir}
              onClick={handlePrintMasterDirectory}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
            >
              {printingDir ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>បោះពុម្ពបញ្ជី + QR ទីតាំង</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-slate-100 text-slate-800 font-bold">
              <tr>
                <th className="border border-slate-200 px-2.5 py-2 text-center w-12">ល.រ</th>
                <th className="border border-slate-200 px-3 py-2 text-left">ចំណងជើងសៀវភៅ</th>
                <th className="border border-slate-200 px-2.5 py-2 text-center">ចំនួនសៀវភៅ</th>
                <th className="border border-slate-200 px-3 py-2 text-left">ប្រភព</th>
                <th className="border border-slate-200 px-3 py-2 text-center">ទីតាំងទូរ / ធ្នើរ</th>
                <th className="border border-slate-200 px-2.5 py-2 text-center w-24">QR ស្វែងរកទីតាំង</th>
              </tr>
            </thead>
            <tbody>
              {masterDirectory.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    មិនមានទិន្នន័យសៀវភៅទេ
                  </td>
                </tr>
              ) : (
                masterDirectory.map((row, idx) => {
                  const cab = effectiveCabinets.find((c) => c.id === row.cabinetId);
                  return (
                    <tr key={row.key} className="hover:bg-slate-50">
                      <td className="border border-slate-200 px-2.5 py-2 text-center font-semibold">
                        {toKhmerNum(idx + 1)}
                      </td>
                      <td className="border border-slate-200 px-3 py-2">
                        <div className="font-bold text-slate-900">{row.title}</div>
                        <div className="text-[10px] text-slate-500">{row.category}</div>
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-center font-extrabold text-blue-700">
                        {toKhmerNum(row.count)} ក្បាល
                        <div className="text-[10px] font-normal text-emerald-700">
                          នៅសល់ {toKhmerNum(row.availableCount)}
                        </div>
                      </td>
                      <td className="border border-slate-200 px-3 py-2">{row.source}</td>
                      <td className="border border-slate-200 px-3 py-2 text-center">
                        <span className="inline-block px-2 py-0.5 rounded bg-blue-50 text-blue-800 font-bold text-[11px]">
                          {cab ? cab.code : 'ទូរ A'} · {row.shelfCode}
                        </span>
                        {cab && <div className="text-[10px] text-slate-500 mt-0.5">{cab.zone}</div>}
                      </td>
                      <td className="border border-slate-200 px-2 py-1.5 text-center">
                        {qrPreviewMap[row.key] ? (
                          <img
                            src={qrPreviewMap[row.key]}
                            alt="Location QR"
                            className="w-14 h-14 mx-auto border border-slate-200 rounded p-0.5"
                          />
                        ) : (
                          <span className="text-[10px] text-slate-400">QR</span>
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
    </div>
  );
}

// ============================================================================
// 4. EDITABLE LIBRARY INTERNAL RULES PANEL
// ============================================================================
export function LibraryInternalRulesPanel({
  rules,
  orgInfo,
  saving,
  onSaveRules,
  onNotify,
}: {
  rules: string[];
  orgInfo: OrgInfo;
  saving: boolean;
  onSaveRules: (nextRules: string[]) => Promise<void>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [draftRules, setDraftRules] = useState<string[]>(
    rules.length > 0 ? rules : DEFAULT_INTERNAL_RULES
  );
  const [newRule, setNewRule] = useState('');

  useEffect(() => {
    if (rules.length > 0) setDraftRules(rules);
  }, [rules]);

  const handleSave = async () => {
    const cleaned = draftRules.map((r) => r.trim()).filter(Boolean);
    await onSaveRules(cleaned.length > 0 ? cleaned : DEFAULT_INTERNAL_RULES);
    onNotify('បានរក្សាទុកបទបញ្ជាផ្ទៃក្នុងរបស់បណ្ណាល័យជោគជ័យ!', 'success');
  };

  const handlePrintPoster = async () => {
    const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
      <title>បទបញ្ជាផ្ទៃក្នុងរបស់បណ្ណាល័យ</title>
      <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4 portrait; margin: 15mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; }
        .frame { border: 4px double #1e3a8a; border-radius: 12px; padding: 24px 28px; min-height: 255mm; }
        .top { text-align: center; margin-bottom: 18px; }
        .kh-king { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 14px; }
        h1 { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; text-align: center; font-size: 18px; color: #1e3a8a; margin: 18px 0 22px; text-decoration: underline; }
        .rule { font-size: 14px; line-height: 1.9; margin-bottom: 12px; }
      </style></head><body>
        <div class="frame">
          <div class="top">
            <div class="kh-king">ព្រះរាជាណាចក្រកម្ពុជា</div>
            <div style="font-weight:700;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            <div style="margin-top:8px;font-weight:700;color:#1d4ed8;">${escapeHtml(orgInfo.orgName)}</div>
          </div>
          <h1>បទបញ្ជាផ្ទៃក្នុងរបស់បណ្ណាល័យ</h1>
          ${draftRules.map((r) => `<div class="rule">${escapeHtml(r)}</div>`).join('')}
        </div>
      </body></html>`;
    await printHtmlViaIframe(htmlDoc);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-blue-700" />
            <span>ផ្ទាំងបទបញ្ជាផ្ទៃក្នុងរបស់បណ្ណាល័យ (បង្ហាញពេលសិស្សស្កែន QR ចូលបណ្ណាល័យ)</span>
          </h3>
          <p className="text-[11px] text-slate-500">
            កែប្រែ ឬបន្ថែមបទបញ្ជាផ្ទៃក្នុង ដើម្បីឱ្យសិស្សានុសិស្សអាន និងអនុវត្តពេលស្កែនចូលបណ្ណាល័យ
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrintPoster}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>បោះពុម្ពបិទជញ្ជាំង A4</span>
          </button>
          <button
            type="button"
            onClick={() => setDraftRules(DEFAULT_INTERNAL_RULES)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>លំនាំដើម</span>
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {draftRules.map((rule, idx) => (
          <div key={idx} className="flex items-center gap-2">
            <input
              type="text"
              value={rule}
              onChange={(e) => {
                const next = [...draftRules];
                next[idx] = e.target.value;
                setDraftRules(next);
              }}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={() => setDraftRules(draftRules.filter((_, i) => i !== idx))}
              className="p-2 rounded-xl text-rose-600 hover:bg-rose-50"
              title="លុបចំណុចនេះ"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={newRule}
          onChange={(e) => setNewRule(e.target.value)}
          placeholder="បន្ថែមប្រការបទបញ្ជាផ្ទៃក្នុងថ្មី..."
          className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
        />
        <button
          type="button"
          onClick={() => {
            if (!newRule.trim()) return;
            setDraftRules([...draftRules, newRule.trim()]);
            setNewRule('');
          }}
          className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>បន្ថែម</span>
        </button>
      </div>

      <div className="flex justify-end pt-2 border-t border-slate-100">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>រក្សាទុកបទបញ្ជាផ្ទៃក្នុង</span>
        </button>
      </div>
    </div>
  );
}
