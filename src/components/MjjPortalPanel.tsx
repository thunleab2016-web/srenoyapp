import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Loader2,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  MjjCondRow,
  MjjPortalData,
  MjjPortalMeta,
  MjjRegRow,
  OrgInfo,
  ScholarshipStudentRecord,
} from '../types';
import {
  DEFAULT_MJJ_META,
  DEFAULT_MJJ_SHEET1_DATA,
  DEFAULT_MJJ_SHEET2_DATA,
} from '../data/mjjPortalDefaults';
import { apiGet, apiPost } from '../utils/api';
import { toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';

interface MjjPortalPanelProps {
  activeSheet: 'REG' | 'COND';
  orgInfo: OrgInfo;
  academicYearKh: string;
  onCountsChange?: (counts: { reg: number; cond: number }) => void;
  onOpenCertificate: (draft: Partial<ScholarshipStudentRecord>) => void;
}

interface MjjPortalApiResponse {
  success: boolean;
  data: MjjPortalData | null;
  message?: string;
}

const KH_MONTHS: Record<string, string> = {
  '01': 'មករា',
  '02': 'កុម្ភៈ',
  '03': 'មីនា',
  '04': 'មេសា',
  '05': 'ឧសភា',
  '06': 'មិថុនា',
  '07': 'កក្កដា',
  '08': 'សីហា',
  '09': 'កញ្ញា',
  '10': 'តុលា',
  '11': 'វិច្ឆិកា',
  '12': 'ធ្នូ',
};

function cloneSheet1(rows: MjjRegRow[]): MjjRegRow[] {
  return rows.map((r) => [...r] as MjjRegRow);
}

function cloneSheet2(rows: MjjCondRow[]): MjjCondRow[] {
  return rows.map((r) => [...r] as MjjCondRow);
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
  }, 400);
}

export function MjjPortalPanel({
  activeSheet,
  orgInfo,
  academicYearKh,
  onCountsChange,
  onOpenCertificate,
}: MjjPortalPanelProps) {
  const { notify, confirmAction } = useUi();
  const schoolName = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

  const [sheet1, setSheet1] = useState<MjjRegRow[]>(() => cloneSheet1(DEFAULT_MJJ_SHEET1_DATA));
  const [sheet2, setSheet2] = useState<MjjCondRow[]>(() => cloneSheet2(DEFAULT_MJJ_SHEET2_DATA));
  const [meta, setMeta] = useState<MjjPortalMeta>({ ...DEFAULT_MJJ_META });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Sheet 1 filters
  const [search1, setSearch1] = useState('');
  const [gradeFilter1, setGradeFilter1] = useState('');
  const [statusFilter1, setStatusFilter1] = useState('');

  // Sheet 2 filters
  const [search2, setSearch2] = useState('');
  const [gradeFilter2, setGradeFilter2] = useState('');

  const saveTimerRef = useRef<number | null>(null);

  // Sync counts to parent tab badges
  useEffect(() => {
    onCountsChange?.({ reg: sheet1.length, cond: sheet2.length });
  }, [sheet1.length, sheet2.length, onCountsChange]);

  // Load persisted data from Express backend (academic-year scoped)
  useEffect(() => {
    let active = true;
    const loadPortal = async () => {
      setLoading(true);
      try {
        const res = await apiGet<MjjPortalApiResponse>('/api/scholarship/mjj-portal');
        if (!active) return;
        if (res.success && res.data) {
          if (Array.isArray(res.data.sheet1) && res.data.sheet1.length > 0) {
            setSheet1(cloneSheet1(res.data.sheet1));
          } else {
            setSheet1(cloneSheet1(DEFAULT_MJJ_SHEET1_DATA));
          }
          if (Array.isArray(res.data.sheet2) && res.data.sheet2.length > 0) {
            setSheet2(cloneSheet2(res.data.sheet2));
          } else {
            setSheet2(cloneSheet2(DEFAULT_MJJ_SHEET2_DATA));
          }
          if (res.data.meta) {
            setMeta({ ...DEFAULT_MJJ_META, ...res.data.meta });
          }
        }
      } catch {
        // Keep default dataset if backend returns error
      } finally {
        if (active) setLoading(false);
      }
    };
    loadPortal();
    return () => {
      active = false;
    };
  }, [academicYearKh]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const persistPortal = useCallback(
    async (
      nextS1: MjjRegRow[],
      nextS2: MjjCondRow[],
      nextMeta: MjjPortalMeta,
      immediate = false
    ) => {
      const doSave = async () => {
        setSaving(true);
        try {
          await apiPost('/api/scholarship/mjj-portal/save', {
            sheet1: nextS1,
            sheet2: nextS2,
            meta: nextMeta,
          });
        } catch {
          notify('មិនអាចរក្សាទុកទិន្នន័យ មជជ ទៅកាន់ម៉ាស៊ីនមេបានទេ!', 'error');
        } finally {
          setSaving(false);
        }
      };

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (immediate) {
        await doSave();
      } else {
        saveTimerRef.current = window.setTimeout(() => {
          void doSave();
        }, 550);
      }
    },
    [notify]
  );

  // Filtered Sheet 1 rows (preserving original index)
  const filteredSheet1 = useMemo(() => {
    const q = search1.trim().toLowerCase();
    return sheet1
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => {
        const matchQ = !q || row.join(' ').toLowerCase().includes(q);
        const matchG = !gradeFilter1 || String(row[8]) === gradeFilter1;
        const matchS = !statusFilter1 || row[9] === statusFilter1;
        return matchQ && matchG && matchS;
      });
  }, [sheet1, search1, gradeFilter1, statusFilter1]);

  const stats1 = useMemo(() => {
    const total = filteredSheet1.length;
    const female = filteredSheet1.filter(({ row }) => row[3] === 'ស្រី').length;
    const updated = filteredSheet1.filter(({ row }) => row[9] === 'បានបច្ចុប្បន្នភាព').length;
    return {
      total,
      female,
      male: total - female,
      updated,
      pending: total - updated,
    };
  }, [filteredSheet1]);

  // Filtered Sheet 2 rows (preserving original index)
  const filteredSheet2 = useMemo(() => {
    const q = search2.trim().toLowerCase();
    return sheet2
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => {
        const matchQ = !q || row.join(' ').toLowerCase().includes(q);
        const matchG = !gradeFilter2 || String(row[5]) === gradeFilter2;
        return matchQ && matchG;
      });
  }, [sheet2, search2, gradeFilter2]);

  const stats2 = useMemo(() => {
    const total = filteredSheet2.length;
    const female = filteredSheet2.filter(({ row }) => row[3] === 'ស្រី').length;
    const totalMoney = filteredSheet2.reduce(
      (sum, { row }) => sum + (parseInt(String(row[7]).replace(/,/g, ''), 10) || 0),
      0
    );
    return {
      total,
      female,
      male: total - female,
      totalMoney,
    };
  }, [filteredSheet2]);

  const handleMetaChange = (key: keyof MjjPortalMeta, value: string) => {
    const nextMeta = { ...meta, [key]: value };
    setMeta(nextMeta);
    void persistPortal(sheet1, sheet2, nextMeta, false);
  };

  const handleUpdateNote2 = (origIdx: number, val: string) => {
    setSheet2((prev) => {
      const next = prev.map((r, i) => (i === origIdx ? ([...r.slice(0, 8), val] as MjjCondRow) : r));
      void persistPortal(sheet1, next, meta, false);
      return next;
    });
  };

  const handleResetDefault = async (sheetNum: 1 | 2) => {
    const ok = await confirmAction(
      `តើអ្នកចង់ស្ដារទិន្នន័យតារាងទី ${toKhmerNum(sheetNum)} ត្រឡប់ទៅទិន្នន័យដើមវិញមែនទេ?`,
      'បញ្ជាក់ការស្ដារទិន្នន័យដើម',
      true
    );
    if (!ok) return;

    if (sheetNum === 1) {
      const nextS1 = cloneSheet1(DEFAULT_MJJ_SHEET1_DATA);
      const nextMeta: MjjPortalMeta = {
        ...meta,
        meta1Date: DEFAULT_MJJ_META.meta1Date,
        meta1From: DEFAULT_MJJ_META.meta1From,
        meta1To: DEFAULT_MJJ_META.meta1To,
      };
      setSheet1(nextS1);
      setMeta(nextMeta);
      await persistPortal(nextS1, sheet2, nextMeta, true);
    } else {
      const nextS2 = cloneSheet2(DEFAULT_MJJ_SHEET2_DATA);
      const nextMeta: MjjPortalMeta = {
        ...meta,
        meta2Month: DEFAULT_MJJ_META.meta2Month,
      };
      setSheet2(nextS2);
      setMeta(nextMeta);
      await persistPortal(sheet1, nextS2, nextMeta, true);
    }
    notify('បានស្ដារទិន្នន័យដើមរួចរាល់!', 'success');
  };

  const handlePrintActiveSheet = () => {
    if (activeSheet === 'REG') {
      const rowsHtml = filteredSheet1
        .map(
          ({ row }) => `<tr>
            <td class="tc">${escapeHtml(String(row[0]))}</td>
            <td class="tc">${escapeHtml(row[1])}</td>
            <td><strong>${escapeHtml(row[2])}</strong></td>
            <td class="tc">${escapeHtml(row[3])}</td>
            <td class="tc">${escapeHtml(row[4])}</td>
            <td>${escapeHtml(row[5])}</td>
            <td class="tc">${escapeHtml(row[6])}</td>
            <td>${escapeHtml(row[7])}</td>
            <td class="tc">${escapeHtml(row[8])}</td>
            <td class="tc">${escapeHtml(row[9])}</td>
            <td class="tc">${escapeHtml(row[10] || '-')}</td>
            <td>${escapeHtml(row[11])}</td>
            <td>${escapeHtml(row[12])}</td>
            <td>${escapeHtml(row[13])}</td>
            <td>${escapeHtml(row[14])}</td>
          </tr>`
        )
        .join('');

      printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
        <title>បញ្ជីឈ្មោះសិស្សចុះឈ្មោះចូលរៀន</title>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
          @page { size: A4 landscape; margin: 8mm; }
          body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #000; margin: 0; font-size: 9pt; }
          h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 12pt; font-weight: normal; margin: 0 0 4px; }
          .meta { text-align: center; font-size: 9pt; font-weight: 600; margin-bottom: 8px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #334155; padding: 3px 5px; }
          th { background: #C5E0B4; font-weight: 700; text-align: center; }
          .tc { text-align: center; }
        </style></head><body>
        <h2>បញ្ជីឈ្មោះសិស្សចុះឈ្មោះចូលរៀននៅ${escapeHtml(schoolName)}</h2>
        <div class="meta">ថ្ងៃបច្ចុប្បន្នភាព៖ ${escapeHtml(meta.meta1Date)} &nbsp;|&nbsp; គិតចាប់ពីថ្ងៃទី៖ ${escapeHtml(meta.meta1From)} &nbsp;|&nbsp; ដល់ថ្ងៃទី៖ ${escapeHtml(meta.meta1To)} &nbsp;|&nbsp; សរុប៖ ${toKhmerNum(stats1.total)} នាក់ (ស្រី ${toKhmerNum(stats1.female)} នាក់)</div>
        <table>
          <thead><tr>
            <th>ល.រ</th><th>លេខបណ្ណសមធម៌</th><th>កោត្តនាម-នាម</th><th>ភេទ</th><th>ថ្ងៃ-កំណើត</th>
            <th>ឈ្មោះសាលា (ចាស់)</th><th>ថ្នាក់ទី (ចាស់)</th><th>ឈ្មោះសាលា (ថ្មី)</th><th>ថ្នាក់ទី (ថ្មី)</th>
            <th>បច្ចុប្បន្នភាព</th><th>ថ្ងៃខែ-បច្ចុប្បន្នភាព</th><th>រាជធានី/ខេត្ត</th><th>ក្រុង/ស្រុក/ខណ្ឌ</th><th>ឃុំ/សង្កាត់</th><th>ភូមិ</th>
          </tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table></body></html>`);
    } else {
      const rowsHtml = filteredSheet2
        .map(
          ({ row }) => `<tr>
            <td class="tc">${escapeHtml(String(row[0]))}</td>
            <td class="tc">${escapeHtml(row[1])}</td>
            <td><strong>${escapeHtml(row[2])}</strong></td>
            <td class="tc">${escapeHtml(row[3])}</td>
            <td class="tc">${escapeHtml(row[4])}</td>
            <td class="tc">${escapeHtml(row[5])}</td>
            <td class="tc">${escapeHtml(row[6])}</td>
            <td class="tr">${escapeHtml(row[7])}</td>
            <td>${escapeHtml(row[8])}</td>
          </tr>`
        )
        .join('');

      printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
        <title>ទិន្នន័យអនុវត្តលក្ខខណ្ឌ</title>
        <style>
          @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
          @page { size: A4 portrait; margin: 10mm; }
          body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; color: #000; margin: 0; font-size: 9.5pt; }
          h2 { font-family: 'Khmer OS Muol Light', 'Moul', serif; text-align: center; font-size: 12pt; font-weight: normal; margin: 0 0 4px; }
          .meta { text-align: center; font-size: 9.5pt; font-weight: 600; margin-bottom: 8px; }
          table { width: 100%; border-collapse: collapse; }
          th, td { border: 1px solid #334155; padding: 4px 6px; }
          th { background: #A9D18E; font-weight: 700; text-align: center; }
          .tc { text-align: center; }
          .tr { text-align: right; }
        </style></head><body>
        <h2>ទិន្នន័យអនុវត្តលក្ខខណ្ឌនៅ${escapeHtml(schoolName)}</h2>
        <div class="meta">${escapeHtml(meta.meta2Month)} &nbsp;|&nbsp; សរុប៖ ${toKhmerNum(stats2.total)} នាក់ (ស្រី ${toKhmerNum(stats2.female)} នាក់) &nbsp;|&nbsp; ទឹកលុយសរុប៖ ${stats2.totalMoney.toLocaleString('en-US')} ៛</div>
        <table>
          <thead><tr>
            <th>ល.រ</th><th>លេខបណ្ណសមធម៌</th><th>កោត្តនាម-នាម</th><th>ភេទ</th><th>ថ្ងៃ-កំណើត</th>
            <th>ថ្នាក់ទី</th><th>ស្ថានភាព</th><th>ទឹកលុយ</th><th>កំណត់សម្គាល់</th>
          </tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table></body></html>`);
    }
  };

  const buildCertDraft = (params: {
    card: string;
    name: string;
    gender: string;
    dob: string;
    grade: string;
    school: string;
    province: string;
    district: string;
    commune: string;
    village: string;
    mjjFundReceived?: boolean;
    mjjFundAmount?: string;
    mjjNote?: string;
  }): Partial<ScholarshipStudentRecord> => {
    const parts = (params.dob || '').split(/[-/]/);
    const dobDay = parts[0] ? toKhmerNum(parts[0]) : '';
    const dobMonth = KH_MONTHS[parts[1]] || parts[1] || '';
    const dobYear = parts[2] ? toKhmerNum(parts[2]) : '';

    return {
      studentName: params.name || '',
      gender: params.gender || '',
      dobDay,
      dobMonth,
      dobYear,
      pobVillage: params.village || '',
      pobCommune: params.commune || '',
      pobDistrict: params.district || '',
      pobProvince: params.province || '',
      curVillage: params.village || '',
      curCommune: params.commune || '',
      curDistrict: params.district || '',
      curProvince: params.province || '',
      grade: params.grade ? toKhmerNum(params.grade) : '',
      gradeSection: '',
      className: params.grade || '',
      schoolName: params.school || schoolName,
      hasPoorCard: true,
      poorCardCode: params.card || '',
      poorCardType: 'មជជ',
      scholarshipPrograms: ['មជជ', 'សិស្សក្រីក្រ'],
      scholarshipType: 'មជជ',
      mjjFundReceived: params.mjjFundReceived,
      mjjFundAmount: params.mjjFundAmount,
      mjjNote: params.mjjNote,
      academicYear: academicYearKh,
    };
  };

  const handleOpenCertFromSheet1 = (r: MjjRegRow) => {
    onOpenCertificate(
      buildCertDraft({
        card: r[1],
        name: r[2],
        gender: r[3],
        dob: r[4],
        grade: r[8],
        school: r[7] || schoolName,
        province: r[11],
        district: r[12],
        commune: r[13],
        village: r[14],
      })
    );
  };

  const handleOpenCertFromSheet2 = (r: MjjCondRow) => {
    const match =
      sheet1.find((x) => x[1] === r[1] && x[2] === r[2]) ||
      sheet1.find((x) => x[1] === r[1]);
    onOpenCertificate(
      buildCertDraft({
        card: r[1],
        name: r[2],
        gender: r[3],
        dob: r[4],
        grade: r[5],
        school: match ? match[7] || schoolName : schoolName,
        province: match ? match[11] : '',
        district: match ? match[12] : '',
        commune: match ? match[13] : '',
        village: match ? match[14] : '',
        mjjFundReceived: true,
        mjjFundAmount: r[7],
        mjjNote: r[8],
      })
    );
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      {/* Header & Editable Metadata */}
      <div className="px-4 py-4 md:px-5 border-b border-slate-200 bg-emerald-50/40 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 className="text-base md:text-lg font-bold text-slate-900">
              {activeSheet === 'REG'
                ? `បញ្ជីឈ្មោះសិស្សចុះឈ្មោះចូលរៀននៅ${schoolName}`
                : `ទិន្នន័យអនុវត្តលក្ខខណ្ឌនៅ${schoolName}`}
            </h3>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-700">
              {activeSheet === 'REG' ? (
                <>
                  <label className="inline-flex items-center gap-1.5">
                    <span>ថ្ងៃបច្ចុប្បន្នភាព៖</span>
                    <input
                      type="text"
                      value={meta.meta1Date}
                      onChange={(e) => handleMetaChange('meta1Date', e.target.value)}
                      className="w-28 px-2 py-0.5 rounded-md bg-white border border-slate-300 text-xs font-bold text-slate-900 text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>គិតចាប់ពីថ្ងៃទី៖</span>
                    <input
                      type="text"
                      value={meta.meta1From}
                      onChange={(e) => handleMetaChange('meta1From', e.target.value)}
                      className="w-28 px-2 py-0.5 rounded-md bg-white border border-slate-300 text-xs font-bold text-slate-900 text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>ដល់ថ្ងៃទី៖</span>
                    <input
                      type="text"
                      value={meta.meta1To}
                      onChange={(e) => handleMetaChange('meta1To', e.target.value)}
                      className="w-28 px-2 py-0.5 rounded-md bg-white border border-slate-300 text-xs font-bold text-slate-900 text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </label>
                </>
              ) : (
                <label className="inline-flex items-center gap-1.5">
                  <span>កាលបរិច្ឆេទ៖</span>
                  <input
                    type="text"
                    value={meta.meta2Month}
                    onChange={(e) => handleMetaChange('meta2Month', e.target.value)}
                    className="w-44 px-2.5 py-0.5 rounded-md bg-white border border-slate-300 text-xs font-bold text-slate-900 text-center focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </label>
              )}
              {saving && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  កំពុងរក្សាទុក...
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintActiveSheet}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs transition whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>បោះពុម្ព</span>
            </button>
            <button
              type="button"
              onClick={() => handleResetDefault(activeSheet === 'REG' ? 1 : 2)}
              title="ត្រឡប់មកទិន្នន័យដើមវិញ"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ដើម</span>
            </button>
          </div>
        </div>

        {/* Summary Stats Line */}
        {activeSheet === 'REG' ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
            <span>
              សរុបបង្ហាញ៖ <strong className="text-slate-950">{toKhmerNum(stats1.total)}</strong> នាក់
            </span>
            <span aria-hidden="true">·</span>
            <span>
              ស្រី៖ <strong className="text-rose-700">{toKhmerNum(stats1.female)}</strong> នាក់ / ប្រុស៖{' '}
              <strong className="text-blue-700">{toKhmerNum(stats1.male)}</strong> នាក់
            </span>
            <span aria-hidden="true">·</span>
            <span>
              បានបច្ចុប្បន្នភាព៖{' '}
              <strong className="text-emerald-700">{toKhmerNum(stats1.updated)}</strong> នាក់ / មិនទាន់៖{' '}
              <strong className="text-rose-700">{toKhmerNum(stats1.pending)}</strong> នាក់
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
            <span>
              សរុបបង្ហាញ៖ <strong className="text-slate-950">{toKhmerNum(stats2.total)}</strong> នាក់
            </span>
            <span aria-hidden="true">·</span>
            <span>
              ស្រី៖ <strong className="text-rose-700">{toKhmerNum(stats2.female)}</strong> នាក់ / ប្រុស៖{' '}
              <strong className="text-blue-700">{toKhmerNum(stats2.male)}</strong> នាក់
            </span>
            <span aria-hidden="true">·</span>
            <span>
              ទឹកលុយសរុប៖{' '}
              <strong className="text-emerald-800">{stats2.totalMoney.toLocaleString('en-US')} ៛</strong>
            </span>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="relative min-w-[220px] flex-1 sm:flex-none">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={activeSheet === 'REG' ? search1 : search2}
              onChange={(e) =>
                activeSheet === 'REG' ? setSearch1(e.target.value) : setSearch2(e.target.value)
              }
              placeholder={
                activeSheet === 'REG'
                  ? 'ស្វែងរកឈ្មោះ, លេខបណ្ណ, ភូមិ...'
                  : 'ស្វែងរកឈ្មោះ ឬលេខបណ្ណ...'
              }
              className="w-full sm:w-64 pl-8 pr-7 py-2 rounded-xl bg-white border border-slate-300 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {(activeSheet === 'REG' ? search1 : search2) && (
              <button
                type="button"
                onClick={() => (activeSheet === 'REG' ? setSearch1('') : setSearch2(''))}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="សម្អាតការស្វែងរក"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={activeSheet === 'REG' ? gradeFilter1 : gradeFilter2}
            onChange={(e) =>
              activeSheet === 'REG'
                ? setGradeFilter1(e.target.value)
                : setGradeFilter2(e.target.value)
            }
            aria-label="ច្រោះតាមថ្នាក់"
            className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="">
              {activeSheet === 'REG' ? '-- គ្រប់ថ្នាក់ (ថ្មី) --' : '-- គ្រប់ថ្នាក់ --'}
            </option>
            {['7', '8', '9', '10', '11', '12'].map((g) => (
              <option key={g} value={g}>
                ថ្នាក់ទី {toKhmerNum(g)}
              </option>
            ))}
          </select>

          {activeSheet === 'REG' && (
            <select
              value={statusFilter1}
              onChange={(e) => setStatusFilter1(e.target.value)}
              aria-label="ច្រោះតាមបច្ចុប្បន្នភាព"
              className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="">-- គ្រប់បច្ចុប្បន្នភាព --</option>
              <option value="បានបច្ចុប្បន្នភាព">បានបច្ចុប្បន្នភាព</option>
              <option value="មិនទាន់">មិនទាន់</option>
            </select>
          )}
        </div>
      </div>

      {/* Table Body */}
      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-slate-500 text-sm">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-700" />
          <span>កំពុងផ្ទុកទិន្នន័យ មជជ...</span>
        </div>
      ) : activeSheet === 'REG' ? (
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#C5E0B4] text-slate-900 border-b border-slate-300">
                <th className="px-2 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ល.រ
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  លេខបណ្ណសមធម៌
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  កោត្តនាម-នាម
                </th>
                <th className="px-2 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ភេទ
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្ងៃ-កំណើត
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  ឈ្មោះសាលា (ចាស់)
                </th>
                <th className="px-2 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្នាក់ទី (ចាស់)
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  ឈ្មោះសាលា (ថ្មី)
                </th>
                <th className="px-2 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្នាក់ទី (ថ្មី)
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  បច្ចុប្បន្នភាព
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្ងៃខែ-បច្ចុប្បន្នភាព
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  រាជធានី/ខេត្ត
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  ក្រុង/ស្រុក/ខណ្ឌ
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  ឃុំ/សង្កាត់
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  ភូមិ
                </th>
                <th className="px-2.5 py-2.5 text-center whitespace-nowrap font-bold">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSheet1.length === 0 ? (
                <tr>
                  <td colSpan={16} className="py-10 text-center text-slate-500">
                    មិនមានទិន្នន័យសិស្សត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។
                  </td>
                </tr>
              ) : (
                filteredSheet1.map(({ row, idx }) => {
                  const isUpdated = row[9] === 'បានបច្ចុប្បន្នភាព';
                  return (
                    <tr
                      key={`${row[1]}-${row[2]}-${idx}`}
                      className="hover:bg-blue-50/50 even:bg-slate-50/40 transition-colors"
                    >
                      <td className="px-2 py-2 border-r border-slate-200 text-center text-slate-600">
                        {row[0]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 text-center font-mono text-[11px] text-slate-800 whitespace-nowrap">
                        {row[1]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 font-bold text-slate-900 whitespace-nowrap">
                        {row[2]}
                      </td>
                      <td className="px-2 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                        {row[3]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                        {row[4]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[5]}
                      </td>
                      <td className="px-2 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                        {row[6]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[7]}
                      </td>
                      <td className="px-2 py-2 border-r border-slate-200 text-center font-bold text-blue-800 whitespace-nowrap">
                        {row[8]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                        <span
                          className={`text-[11px] font-bold ${
                            isUpdated ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row[9]}
                        </span>
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap text-slate-700">
                        {row[10] || '-'}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[11]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[12]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[13]}
                      </td>
                      <td className="px-2.5 py-2 border-r border-slate-200 whitespace-nowrap">
                        {row[14]}
                      </td>
                      <td className="px-2.5 py-2 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenCertFromSheet1(row)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold transition"
                        >
                          <FileText className="w-3 h-3" />
                          <span>ចេញលិខិត</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full border-collapse text-xs tabular-nums">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#A9D18E] text-slate-900 border-b border-slate-300">
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ល.រ
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  លេខបណ្ណសមធម៌
                </th>
                <th className="px-3 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  កោត្តនាម-នាម
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ភេទ
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្ងៃ-កំណើត
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ថ្នាក់ទី
                </th>
                <th className="px-2.5 py-2.5 border-r border-slate-300/80 text-center whitespace-nowrap font-bold">
                  ស្ថានភាព
                </th>
                <th className="px-3 py-2.5 border-r border-slate-300/80 text-right whitespace-nowrap font-bold">
                  ទឹកលុយ
                </th>
                <th className="px-3 py-2.5 border-r border-slate-300/80 text-left whitespace-nowrap font-bold">
                  កំណត់សម្គាល់
                </th>
                <th className="px-2.5 py-2.5 text-center whitespace-nowrap font-bold">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSheet2.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    មិនមានទិន្នន័យសិស្សត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។
                  </td>
                </tr>
              ) : (
                filteredSheet2.map(({ row, idx }) => (
                  <tr
                    key={`${row[1]}-${row[2]}-${idx}`}
                    className="hover:bg-emerald-50/50 even:bg-slate-50/40 transition-colors"
                  >
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center text-slate-600">
                      {row[0]}
                    </td>
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center font-mono text-[11px] text-slate-800 whitespace-nowrap">
                      {row[1]}
                    </td>
                    <td className="px-3 py-2 border-r border-slate-200 font-bold text-slate-900 whitespace-nowrap">
                      {row[2]}
                    </td>
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                      {row[3]}
                    </td>
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                      {row[4]}
                    </td>
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center font-bold text-blue-800 whitespace-nowrap">
                      {row[5]}
                    </td>
                    <td className="px-2.5 py-2 border-r border-slate-200 text-center whitespace-nowrap">
                      <span className="text-[11px] font-bold text-emerald-700">{row[6]}</span>
                    </td>
                    <td className="px-3 py-2 border-r border-slate-200 text-right font-bold text-emerald-900 whitespace-nowrap">
                      {row[7]}
                    </td>
                    <td className="px-2 py-1.5 border-r border-slate-200 min-w-[150px]">
                      <input
                        type="text"
                        value={row[8] || ''}
                        onChange={(e) => handleUpdateNote2(idx, e.target.value)}
                        placeholder="..."
                        className="w-full px-2 py-1 rounded-md border border-transparent hover:border-slate-300 focus:border-emerald-500 focus:bg-white bg-transparent text-xs text-slate-800 focus:outline-none"
                      />
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenCertFromSheet2(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-bold transition"
                      >
                        <FileText className="w-3 h-3" />
                        <span>ចេញលិខិត</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
