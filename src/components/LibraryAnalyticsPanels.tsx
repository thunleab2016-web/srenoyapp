import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  MousePointerClick,
  Printer,
  RotateCcw,
  Search,
} from 'lucide-react';
import type { LibraryBook, LibraryDigitalVisit } from '../types';
import { DIGITAL_LIBRARY_PORTALS } from '../utils/digitalLibraryPortals';
import { toKhmerNum } from '../utils/khmer';
import { playLibraryFeedback } from '../utils/libraryFeedback';
import {
  computeBorrowedDays,
  computeOverdueDays,
  getTodayIsoLocal,
} from '../utils/libraryDigitalTracking';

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

// ============================================================================
// 1. OVERDUE & LONG-BORROWED BOOKS TRACKER CARD (FOR LIBRARYVIEW DASHBOARD)
// ============================================================================
export function LibraryOverdueBannerCard({
  schoolName,
  books,
  onQuickReturnBook,
  onOpenLoansTab,
  onNotify,
}: {
  schoolName: string;
  books: LibraryBook[];
  onQuickReturnBook: (book: LibraryBook) => Promise<void>;
  onOpenLoansTab: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [filterMode, setFilterMode] = useState<'overdue_or_long' | 'overdue_only' | 'all_borrowed'>(
    'overdue_or_long'
  );

  const enrichedBorrowed = useMemo(() => {
    const today = getTodayIsoLocal();
    return books
      .filter((b) => b.status === 'borrowed')
      .map((book) => {
        const borrowedDays = computeBorrowedDays(book.borrowedAt);
        const overdueDays = computeOverdueDays(book.dueDate);
        const isDueToday = Boolean(book.dueDate && book.dueDate.slice(0, 10) === today);
        const isOverdue = overdueDays > 0;
        const isLongBorrowed = borrowedDays >= 5;
        return {
          book,
          borrowedDays,
          overdueDays,
          isDueToday,
          isOverdue,
          isLongBorrowed,
        };
      })
      .sort((a, b) => {
        if (b.overdueDays !== a.overdueDays) return b.overdueDays - a.overdueDays;
        if (Number(b.isDueToday) !== Number(a.isDueToday)) return Number(b.isDueToday) - Number(a.isDueToday);
        return b.borrowedDays - a.borrowedDays;
      });
  }, [books]);

  const overdueCount = useMemo(
    () => enrichedBorrowed.filter((x) => x.isOverdue).length,
    [enrichedBorrowed]
  );
  const longCount = useMemo(
    () => enrichedBorrowed.filter((x) => x.isLongBorrowed || x.isOverdue || x.isDueToday).length,
    [enrichedBorrowed]
  );

  const visibleItems = useMemo(() => {
    if (filterMode === 'overdue_only') return enrichedBorrowed.filter((x) => x.isOverdue);
    if (filterMode === 'overdue_or_long') {
      return enrichedBorrowed.filter((x) => x.isOverdue || x.isDueToday || x.isLongBorrowed);
    }
    return enrichedBorrowed;
  }, [enrichedBorrowed, filterMode]);

  const handleExportExcel = () => {
    if (visibleItems.length === 0) {
      onNotify('មិនមានទិន្នន័យសៀវភៅខ្ចីយូរថ្ងៃ ឬផុតកំណត់សម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }
    const rows = visibleItems.map((item, idx) => ({
      'ល.រ': idx + 1,
      'លេខកូដ Barcode': item.book.code,
      'ចំណងជើងសៀវភៅ': item.book.title,
      'ឈ្មោះអ្នកខ្ចី': item.book.borrower || '-',
      'ថ្នាក់ទី': item.book.borrowerClass || '-',
      'ថ្ងៃខ្ចី': item.book.borrowedAt || '-',
      'ថ្ងៃកំណត់សង': item.book.dueDate || '-',
      'ចំនួនថ្ងៃខ្ចី': item.borrowedDays,
      'ស្ថានភាពផុតកំណត់': item.isOverdue
        ? `ផុតកំណត់ ${item.overdueDays} ថ្ងៃ`
        : item.isDueToday
          ? 'ដល់ថ្ងៃសងថ្ងៃនេះ'
          : `ខ្ចីបាន ${item.borrowedDays} ថ្ងៃ`,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'សៀវភៅខ្ចីយូរថ្ងៃ_ផុតកំណត់');
    XLSX.writeFile(wb, `សៀវភៅខ្ចីយូរថ្ងៃ_ផុតកំណត់_${getTodayIsoLocal()}.xlsx`);
    playLibraryFeedback('success');
    onNotify('បានទាញយកបញ្ជីសៀវភៅខ្ចីយូរថ្ងៃ/ផុតកំណត់ជា Excel រួចរាល់!', 'success');
  };

  const handleExportPdf = () => {
    playLibraryFeedback('tap');
    const rowsHtml = visibleItems
      .map(
        (item, idx) => `<tr>
          <td class="tc">${toKhmerNum(idx + 1)}</td>
          <td class="tc mono">${escapeHtml(item.book.code)}</td>
          <td>${escapeHtml(item.book.title)}</td>
          <td>${escapeHtml(item.book.borrower || '-')}</td>
          <td class="tc">${escapeHtml(item.book.borrowerClass || '-')}</td>
          <td class="tc mono">${escapeHtml(item.book.borrowedAt || '-')}</td>
          <td class="tc mono">${escapeHtml(item.book.dueDate || '-')}</td>
          <td class="tc">${toKhmerNum(item.borrowedDays)} ថ្ងៃ</td>
          <td class="tc" style="color:${item.isOverdue ? '#b91c1c' : item.isDueToday ? '#b45309' : '#334155'};font-weight:700;">
            ${
              item.isOverdue
                ? `ផុតកំណត់ ${toKhmerNum(item.overdueDays)} ថ្ងៃ`
                : item.isDueToday
                  ? 'ដល់ថ្ងៃសងថ្ងៃនេះ'
                  : `ខ្ចីយូរ ${toKhmerNum(item.borrowedDays)} ថ្ងៃ`
            }
          </td>
        </tr>`
      )
      .join('');

    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>បញ្ជីសៀវភៅខ្ចីយូរថ្ងៃ និងផុតកំណត់សង</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { size: A4 landscape; margin: 10mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #0f172a; font-size: 9.5pt; }
        .kingdom { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 11pt; margin: 0; }
        .motto { text-align: center; font-size: 10pt; margin: 2px 0 8px; }
        h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 12.5pt; font-weight: normal; margin: 0 0 4px; color: #991b1b; }
        .sub { text-align: center; margin-bottom: 10px; font-weight: 600; font-size: 9.5pt; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #334155; padding: 5px 7px; }
        th { background: #fee2e2; color: #7f1d1d; text-align: center; font-weight: 700; }
        .tc { text-align: center; }
        .mono { font-family: monospace; }
      </style></head><body>
      <p class="kingdom">ព្រះរាជាណាចក្រកម្ពុជា</p>
      <p class="motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
      <h2>បញ្ជីតាមដានសៀវភៅខ្ចីយូរថ្ងៃ និងផុតកំណត់សង — ${escapeHtml(schoolName)}</h2>
      <div class="sub">កាលបរិច្ឆេទ៖ ${escapeHtml(getTodayIsoLocal())} · ផុតកំណត់៖ ${toKhmerNum(overdueCount)} ក្បាល · ខ្ចីយូរ/ជិតផុតកំណត់៖ ${toKhmerNum(longCount)} ក្បាល</div>
      <table>
        <thead><tr>
          <th>ល.រ</th><th>លេខកូដ</th><th>ចំណងជើងសៀវភៅ</th><th>អ្នកខ្ចី</th><th>ថ្នាក់ទី</th><th>ថ្ងៃខ្ចី</th><th>ថ្ងៃកំណត់សង</th><th>ចំនួនថ្ងៃខ្ចី</th><th>ស្ថានភាព</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="9" class="tc">មិនមានសៀវភៅផុតកំណត់ ឬខ្ចីយូរថ្ងៃទេ</td></tr>'}</tbody>
      </table></body></html>`);
  };

  return (
    <div className="bg-white rounded-xl border border-rose-200/90 overflow-hidden">
      <div className="px-4 sm:px-5 py-3.5 border-b border-rose-100 bg-rose-50/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>តាមដានសៀវភៅខ្ចីយូរថ្ងៃ និងផុតកំណត់សង</span>
              <span className="text-xs font-bold text-rose-700 tabular-nums">
                · ផុតកំណត់ {toKhmerNum(overdueCount)} ក្បាល · ខ្ចីយូរថ្ងៃ {toKhmerNum(longCount)} ក្បាល
              </span>
            </h3>
            <p className="text-[11px] text-slate-600">
              តម្រៀបសៀវភៅដែលផុតកំណត់ និងខ្ចីយូរថ្ងៃជាងគេនៅខាងលើ ដើម្បីបណ្ណារក្សតាមដានទារសងបានងាយស្រួល
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setFilterMode('overdue_or_long')}
              className={`px-2.5 py-1 rounded-md transition whitespace-nowrap ${
                filterMode === 'overdue_or_long'
                  ? 'bg-rose-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ផុតកំណត់ & ខ្ចីយូរ ({toKhmerNum(longCount)})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('overdue_only')}
              className={`px-2.5 py-1 rounded-md transition whitespace-nowrap ${
                filterMode === 'overdue_only'
                  ? 'bg-rose-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ផុតកំណត់ ({toKhmerNum(overdueCount)})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all_borrowed')}
              className={`px-2.5 py-1 rounded-md transition whitespace-nowrap ${
                filterMode === 'all_borrowed'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              កំពុងខ្ចីទាំងអស់ ({toKhmerNum(enrichedBorrowed.length)})
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            PDF
          </button>
          <button
            type="button"
            onClick={onOpenLoansTab}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold whitespace-nowrap"
          >
            មើលបញ្ជីខ្ចីទាំងអស់ →
          </button>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <div className="px-5 py-6 text-center text-xs text-emerald-700 font-semibold">
          ល្អណាស់! បច្ចុប្បន្នមិនមានសៀវភៅផុតកំណត់ ឬខ្ចីយូរថ្ងៃលើសកំណត់ទេ។
        </div>
      ) : (
        <div className="overflow-x-auto max-h-80">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2 text-left font-bold whitespace-nowrap">លេខកូដ</th>
                <th className="px-4 py-2 text-left font-bold whitespace-nowrap">ចំណងជើងសៀវភៅ</th>
                <th className="px-4 py-2 text-left font-bold whitespace-nowrap">អ្នកខ្ចី / ថ្នាក់</th>
                <th className="px-4 py-2 text-center font-bold whitespace-nowrap">ថ្ងៃខ្ចី → ថ្ងៃសង</th>
                <th className="px-4 py-2 text-center font-bold whitespace-nowrap">ចំនួនថ្ងៃខ្ចី</th>
                <th className="px-4 py-2 text-left font-bold whitespace-nowrap">ស្ថានភាពតាមដាន</th>
                <th className="px-4 py-2 text-right font-bold whitespace-nowrap">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleItems.map((item) => (
                <tr
                  key={item.book.id}
                  className={
                    item.isOverdue
                      ? 'bg-rose-50/60 hover:bg-rose-50'
                      : item.isDueToday
                        ? 'bg-amber-50/50 hover:bg-amber-50'
                        : 'hover:bg-slate-50/80'
                  }
                >
                  <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {item.book.code}
                  </td>
                  <td className="px-4 py-2.5 font-semibold text-slate-900 max-w-xs truncate">
                    {item.book.title}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="font-bold text-slate-800">{item.book.borrower || '-'}</span>
                    {item.book.borrowerClass && (
                      <span className="text-slate-500 ml-1">· ថ្នាក់ {item.book.borrowerClass}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono text-slate-600 whitespace-nowrap">
                    {item.book.borrowedAt || '-'} →{' '}
                    <strong className={item.isOverdue ? 'text-rose-700' : 'text-slate-900'}>
                      {item.book.dueDate || '-'}
                    </strong>
                  </td>
                  <td className="px-4 py-2.5 text-center whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {toKhmerNum(item.borrowedDays)} ថ្ងៃ
                    </span>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap font-bold">
                    {item.isOverdue ? (
                      <span className="text-rose-700">
                        ផុតកំណត់ {toKhmerNum(item.overdueDays)} ថ្ងៃ
                      </span>
                    ) : item.isDueToday ? (
                      <span className="text-amber-700">ដល់ថ្ងៃសងថ្ងៃនេះ</span>
                    ) : (
                      <span className="text-amber-700">
                        ខ្ចីយូរ {toKhmerNum(item.borrowedDays)} ថ្ងៃ
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void onQuickReturnBook(item.book)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      ទទួលសង
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. DIGITAL LIBRARY VISITS & EXTERNAL LINK CLICKS ANALYTICS PANEL
// ============================================================================
function formatVisitKind(kind: LibraryDigitalVisit['kind']): string {
  switch (kind) {
    case 'portal_open':
      return 'ចូលមុខងារបណ្ណាល័យឌីជីថល';
    case 'portal_link':
      return 'ចុចចូលតាមលីងបណ្ណាល័យដៃគូ';
    case 'digital_item':
      return 'ចុចអានឯកសារ PDF / Link';
    default:
      return 'ចូលប្រើប្រាស់ឌីជីថល';
  }
}

function formatVisitSource(source?: LibraryDigitalVisit['source']): string {
  switch (source) {
    case 'QR_STEP1':
      return 'ស្កែន QR (មិនទាន់ចុះឈ្មោះ)';
    case 'STUDENT_WORKSPACE':
      return 'ទំព័រសិស្ស/ភ្ញៀវ QR';
    case 'STAFF_VIEW':
      return 'ទំព័របុគ្គលិក';
    case 'LIBRARIAN_VIEW':
      return 'ទំព័របណ្ណារក្ស';
    default:
      return 'ប្រព័ន្ធបណ្ណាល័យ';
  }
}

export function LibraryDigitalVisitsPanel({
  schoolName,
  digitalVisits,
  onNotify,
}: {
  schoolName: string;
  digitalVisits: LibraryDigitalVisit[];
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'portal_open' | 'portal_link' | 'digital_item'>('all');
  const [searchText, setSearchText] = useState('');

  const filteredVisits = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return digitalVisits.filter((v) => {
      const okFrom = !dateFrom || v.date >= dateFrom;
      const okTo = !dateTo || v.date <= dateTo;
      const okKind = kindFilter === 'all' || v.kind === kindFilter;
      const okQ =
        !q ||
        (v.targetName || '').toLowerCase().includes(q) ||
        (v.targetUrl || '').toLowerCase().includes(q) ||
        (v.visitorName || '').toLowerCase().includes(q) ||
        (v.className || '').toLowerCase().includes(q);
      return okFrom && okTo && okKind && okQ;
    });
  }, [digitalVisits, dateFrom, dateTo, kindFilter, searchText]);

  const counts = useMemo(() => {
    let portalOpens = 0;
    let portalLinks = 0;
    let digitalItems = 0;
    for (const v of filteredVisits) {
      if (v.kind === 'portal_open') portalOpens++;
      else if (v.kind === 'portal_link') portalLinks++;
      else if (v.kind === 'digital_item') digitalItems++;
    }
    return {
      total: filteredVisits.length,
      portalOpens,
      portalLinks,
      digitalItems,
    };
  }, [filteredVisits]);

  // Summary breakdown by each Digital Library Link / Source (always includes all 7 official portals)
  const linkSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        targetId: string;
        targetName: string;
        targetUrl: string;
        kind: LibraryDigitalVisit['kind'];
        count: number;
        lastVisited: string;
      }
    >();

    // Seed feature entry row
    map.set('DIGITAL_LIBRARY_PORTAL', {
      targetId: 'DIGITAL_LIBRARY_PORTAL',
      targetName: 'ចូលមុខងារបណ្ណាល័យឌីជីថល (ចុចចូលម្ដងរាប់ ១)',
      targetUrl: '',
      kind: 'portal_open',
      count: 0,
      lastVisited: '-',
    });

    // Seed all 7 official partner portals so every link is always visible
    for (const p of DIGITAL_LIBRARY_PORTALS) {
      map.set(p.id, {
        targetId: p.id,
        targetName: p.name,
        targetUrl: p.url,
        kind: 'portal_link',
        count: 0,
        lastVisited: '-',
      });
    }

    for (const v of filteredVisits) {
      const key = v.targetId || v.targetName;
      const existing = map.get(key);
      const ts = `${v.date} ${v.time}`.trim();
      if (existing) {
        existing.count += 1;
        if (existing.lastVisited === '-' || ts > existing.lastVisited) {
          existing.lastVisited = ts;
        }
      } else {
        map.set(key, {
          targetId: key,
          targetName: v.targetName || key,
          targetUrl: v.targetUrl || '',
          kind: v.kind,
          count: 1,
          lastVisited: ts,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.targetId === 'DIGITAL_LIBRARY_PORTAL') return -1;
      if (b.targetId === 'DIGITAL_LIBRARY_PORTAL') return 1;
      return b.count - a.count;
    });
  }, [filteredVisits]);

  const setQuickRange = (preset: 'today' | 'month' | 'all') => {
    playLibraryFeedback('tap');
    const today = getTodayIsoLocal();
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

  const handleExportExcel = () => {
    const summarySheetRows = linkSummaryRows.map((row, idx) => ({
      'ល.រ': idx + 1,
      'ឈ្មោះបណ្ណាល័យឌីជីថល / លីង': row.targetName,
      'ប្រភេទ': formatVisitKind(row.kind),
      'តំណភ្ជាប់ (URL)': row.targetUrl || '-',
      'ចំនួនអ្នកចុចចូល (ដង)': row.count,
      'ភាគរយ (%)': counts.total > 0 ? `${((row.count / counts.total) * 100).toFixed(1)}%` : '0%',
      'ចូលចុងក្រោយ': row.lastVisited,
    }));

    const detailSheetRows = filteredVisits.map((v, idx) => ({
      'ល.រ': idx + 1,
      'ថ្ងៃខែឆ្នាំ': v.date,
      'ម៉ោង': v.time,
      'ប្រភេទសកម្មភាព': formatVisitKind(v.kind),
      'ឈ្មោះបណ្ណាល័យ / ឯកសារ': v.targetName,
      'តំណភ្ជាប់ (URL)': v.targetUrl || '-',
      'ឈ្មោះអ្នកចូលប្រើ': v.visitorName || 'អ្នកទស្សនា QR ទូទៅ',
      'ថ្នាក់ / តួនាទី': v.className || (v.visitorType === 'STAFF' ? 'បុគ្គលិក' : v.visitorType === 'GUEST' ? 'ភ្ញៀវ' : '-'),
      'ប្រភពចូល': formatVisitSource(v.source),
    }));

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summarySheetRows);
    const wsDetail = XLSX.utils.json_to_sheet(
      detailSheetRows.length > 0
        ? detailSheetRows
        : [{ 'ព័ត៌មាន': 'មិនទាន់មានកំណត់ត្រាអ្នកចូលបណ្ណាល័យឌីជីថលក្នុងអំឡុងពេលនេះទេ' }]
    );
    XLSX.utils.book_append_sheet(wb, wsSummary, 'សង្ខេបតាមលីងបណ្ណាល័យ');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'កំណត់ត្រាចូលឌីជីថលលម្អិត');
    XLSX.writeFile(wb, `ស្ថិតិអ្នកចូលបណ្ណាល័យឌីជីថល_${dateFrom || 'ទាំងអស់'}_${dateTo || getTodayIsoLocal()}.xlsx`);
    playLibraryFeedback('success');
    onNotify('បានទាញយកបញ្ជីអ្នកចូលបណ្ណាល័យឌីជីថល និងលីងជា Excel រួចរាល់!', 'success');
  };

  const handleExportPdf = () => {
    playLibraryFeedback('tap');
    const rangeText =
      dateFrom || dateTo ? `${dateFrom || '...'} ដល់ ${dateTo || '...'}` : 'ទាំងអស់';

    const summaryHtml = linkSummaryRows
      .map(
        (r, idx) => `<tr>
          <td class="tc">${toKhmerNum(idx + 1)}</td>
          <td><strong>${escapeHtml(r.targetName)}</strong>${
            r.targetUrl ? `<div class="url">${escapeHtml(r.targetUrl)}</div>` : ''
          }</td>
          <td class="tc">${escapeHtml(formatVisitKind(r.kind))}</td>
          <td class="tc"><strong>${toKhmerNum(r.count)}</strong></td>
          <td class="tc">${counts.total > 0 ? `${((r.count / counts.total) * 100).toFixed(1)}%` : '0%'}</td>
          <td class="tc mono">${escapeHtml(r.lastVisited)}</td>
        </tr>`
      )
      .join('');

    const detailHtml = filteredVisits
      .slice(0, 300)
      .map(
        (v, idx) => `<tr>
          <td class="tc">${toKhmerNum(idx + 1)}</td>
          <td class="tc mono">${escapeHtml(v.date)} ${escapeHtml(v.time)}</td>
          <td>${escapeHtml(formatVisitKind(v.kind))}</td>
          <td>${escapeHtml(v.targetName)}</td>
          <td>${escapeHtml(v.visitorName || 'អ្នកទស្សនា QR ទូទៅ')}${
            v.className ? ` (${escapeHtml(v.className)})` : ''
          }</td>
          <td>${escapeHtml(formatVisitSource(v.source))}</td>
        </tr>`
      )
      .join('');

    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>របាយការណ៍អ្នកចូលបណ្ណាល័យឌីជីថល និងលីងបណ្ណាល័យ</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { size: A4 portrait; margin: 10mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #0f172a; font-size: 9pt; }
        .kingdom { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 11pt; margin: 0; }
        .motto { text-align: center; font-size: 9.5pt; margin: 2px 0 8px; }
        h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 12pt; font-weight: normal; margin: 0 0 4px; color: #0f766e; }
        h3 { font-size: 10pt; margin: 14px 0 6px; color: #0f172a; }
        .sub { text-align: center; margin-bottom: 10px; font-weight: 600; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
        th, td { border: 1px solid #334155; padding: 4.5px 6px; vertical-align: top; }
        th { background: #e2e8f0; text-align: center; font-weight: 700; }
        .tc { text-align: center; }
        .mono { font-family: monospace; font-size: 8.5pt; }
        .url { font-family: monospace; font-size: 7.5pt; color: #475569; word-break: break-all; }
      </style></head><body>
      <p class="kingdom">ព្រះរាជាណាចក្រកម្ពុជា</p>
      <p class="motto">ជាតិ សាសនា ព្រះមហាក្សត្រ</p>
      <h2>របាយការណ៍ស្ថិតិអ្នកចូលបណ្ណាល័យឌីជីថល និងលីងបណ្ណាល័យ — ${escapeHtml(schoolName)}</h2>
      <div class="sub">រយៈពេល៖ ${escapeHtml(rangeText)} · ចូលមុខងារឌីជីថល៖ ${toKhmerNum(counts.portalOpens)} ដង · ចុចតាមលីងបណ្ណាល័យ៖ ${toKhmerNum(counts.portalLinks)} ដង · បើក PDF/ឯកសារ៖ ${toKhmerNum(counts.digitalItems)} ដង</div>

      <h3>១. បញ្ជីសង្ខេបចំនួនអ្នកចូលតាមលីងបណ្ណាល័យឌីជីថលនីមួយៗ</h3>
      <table>
        <thead><tr>
          <th>ល.រ</th><th>ឈ្មោះបណ្ណាល័យ / លីង</th><th>ប្រភេទ</th><th>ចំនួនដង</th><th>ភាគរយ</th><th>ចូលចុងក្រោយ</th>
        </tr></thead>
        <tbody>${summaryHtml}</tbody>
      </table>

      <h3>២. កំណត់ត្រាលម្អិតអ្នកចូលបណ្ណាល័យឌីជីថល (${toKhmerNum(filteredVisits.length)} ដង)</h3>
      <table>
        <thead><tr>
          <th>ល.រ</th><th>កាលបរិច្ឆេទ / ម៉ោង</th><th>សកម្មភាព</th><th>បណ្ណាល័យ / ឯកសារ</th><th>អ្នកចូលប្រើ</th><th>ប្រភព</th>
        </tr></thead>
        <tbody>${detailHtml || '<tr><td colspan="6" class="tc">មិនទាន់មានកំណត់ត្រាក្នុងអំឡុងពេលនេះទេ</td></tr>'}</tbody>
      </table></body></html>`);
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-teal-700" />
            ចូលមុខងារបណ្ណាល័យឌីជីថល
          </p>
          <p className="mt-1 text-2xl font-bold text-teal-700">{toKhmerNum(counts.portalOpens)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">ចុចចូលម្ដងរាប់ ១</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5 text-blue-700" />
            ចុចចូលតាមលីងបណ្ណាល័យ
          </p>
          <p className="mt-1 text-2xl font-bold text-blue-700">{toKhmerNum(counts.portalLinks)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">លីងបណ្ណាល័យដៃគូទាំង ៧</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
            <MousePointerClick className="w-3.5 h-3.5 text-indigo-700" />
            ចុចអានឯកសារ PDF / Link
          </p>
          <p className="mt-1 text-2xl font-bold text-indigo-700">{toKhmerNum(counts.digitalItems)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">សៀវភៅឌីជីថលក្នុងសាលា</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-semibold text-slate-500">សរុបការចូលប្រើឌីជីថល</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{toKhmerNum(counts.total)}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">រាប់រាល់ការចុចចូលទាំងអស់</p>
        </div>
      </div>

      {/* Filter & Export Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 font-bold">
            <button
              type="button"
              onClick={() => setQuickRange('today')}
              className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700"
            >
              ថ្ងៃនេះ
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('month')}
              className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700"
            >
              ខែនេះ
            </button>
            <button
              type="button"
              onClick={() => setQuickRange('all')}
              className="px-2.5 py-1 rounded-md hover:bg-white text-slate-700"
            >
              ទាំងអស់
            </button>
          </div>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="ចាប់ពីថ្ងៃ"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800"
          />
          <span className="text-slate-400">→</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="ដល់ថ្ងៃ"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800"
          />

          <select
            value={kindFilter}
            onChange={(e) =>
              setKindFilter(e.target.value as 'all' | 'portal_open' | 'portal_link' | 'digital_item')
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
          >
            <option value="all">គ្រប់ប្រភេទ</option>
            <option value="portal_open">ចូលមុខងារបណ្ណាល័យឌីជីថល</option>
            <option value="portal_link">ចុចចូលតាមលីងបណ្ណាល័យដៃគូ</option>
            <option value="digital_item">ចុចអានឯកសារ PDF/Link</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="ស្វែងរកលីង ឬអ្នកចូល..."
              className="pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 text-xs w-44 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            ទាញយក Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            ទាញយក PDF
          </button>
        </div>
      </div>

      {/* Table 1: Per-Link Click Summary */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            ១. បញ្ជីចំនួនអ្នកចូលតាមលីងបណ្ណាល័យឌីជីថលនីមួយៗ ({toKhmerNum(linkSummaryRows.length)} គោលដៅ)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ល.រ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ឈ្មោះបណ្ណាល័យ / លីង</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ប្រភេទ</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចំនួនចុចចូល</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap min-w-[140px]">សមាមាត្រ</th>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ចូលចុងក្រោយ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {linkSummaryRows.map((row, idx) => {
                const pct = counts.total > 0 ? Math.round((row.count / counts.total) * 100) : 0;
                return (
                  <tr key={row.targetId} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 text-center text-slate-500">{toKhmerNum(idx + 1)}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-bold text-slate-900">{row.targetName}</p>
                      {row.targetUrl && (
                        <a
                          href={row.targetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-mono text-teal-700 hover:underline break-all"
                        >
                          {row.targetUrl}
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          row.kind === 'portal_open'
                            ? 'text-teal-700'
                            : row.kind === 'portal_link'
                              ? 'text-blue-700'
                              : 'text-indigo-700'
                        }`}
                      >
                        {formatVisitKind(row.kind)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center font-extrabold text-slate-900 whitespace-nowrap">
                      {toKhmerNum(row.count)} ដង
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.kind === 'portal_open'
                                ? 'bg-teal-600'
                                : row.kind === 'portal_link'
                                  ? 'bg-blue-600'
                                  : 'bg-indigo-600'
                            }`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-semibold text-slate-600 w-9 text-right">
                          {toKhmerNum(pct)}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-center font-mono text-slate-600 whitespace-nowrap">
                      {row.lastVisited}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Table 2: Detailed Visit Log */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-bold text-slate-900 tabular-nums">
            ២. កំណត់ត្រាលម្អិតអ្នកចូលបណ្ណាល័យឌីជីថល និងចុចលីង ({toKhmerNum(filteredVisits.length)} ដង)
          </h3>
        </div>
        <div className="overflow-x-auto max-h-[420px]">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">ល.រ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ថ្ងៃខែឆ្នាំ / ម៉ោង</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ប្រភេទសកម្មភាព</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ឈ្មោះបណ្ណាល័យ / ឯកសារ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">អ្នកចូលប្រើ</th>
                <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">ប្រភពចូល</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredVisits.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    មិនទាន់មានកំណត់ត្រាអ្នកចូលបណ្ណាល័យឌីជីថលក្នុងអំឡុងពេលនេះទេ។ នៅពេលមានអ្នកចុចចូលបណ្ណាល័យឌីជីថល ឬចុចលីង ប្រព័ន្ធនឹងរាប់ដោយស្វ័យប្រវត្តិ (ចុចម្ដងរាប់ ១)។
                  </td>
                </tr>
              ) : (
                filteredVisits.slice(0, 300).map((v, idx) => (
                  <tr key={v.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 text-center text-slate-500">{toKhmerNum(idx + 1)}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {v.date} · {v.time}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          v.kind === 'portal_open'
                            ? 'text-teal-700'
                            : v.kind === 'portal_link'
                              ? 'text-blue-700'
                              : 'text-indigo-700'
                        }`}
                      >
                        {formatVisitKind(v.kind)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      {v.targetName}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                      {v.visitorName || 'អ្នកទស្សនា QR ទូទៅ'}
                      {v.className ? <span className="text-slate-500"> · ថ្នាក់ {v.className}</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                      {formatVisitSource(v.source)}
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
