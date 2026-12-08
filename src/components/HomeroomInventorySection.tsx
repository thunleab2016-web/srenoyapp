import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  FileSpreadsheet,
  FolderSync,
  Loader2,
  Package,
  Plus,
  Printer,
  QrCode,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HomeroomInventoryCategory,
  HomeroomInventoryCondition,
  HomeroomInventoryRow,
  HomeroomInventorySheet,
  OrgInfo,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportAoAToExcel } from '../utils/export';
import { isLeadershipOrAdmin, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport } from '../utils/exportClear';

interface HomeroomInventorySectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
}

interface InventoryClassSummary {
  className: string;
  itemCount: number;
  totalQty: number;
  totalValue: number;
  updatedAt?: string;
  updatedBy?: string;
}

const CATEGORY_OPTIONS: Array<{ value: HomeroomInventoryCategory; label: string }> = [
  { value: '', label: '' },
  { value: 'សការិ', label: 'សការិ' },
  { value: 'សភការិ', label: 'សភការិ' },
  { value: 'សភពវ', label: 'សភពវ' },
  { value: 'សភបទ', label: 'សភបទ' },
];

const CONDITION_OPTIONS: Array<{ value: HomeroomInventoryCondition; label: string }> = [
  { value: '', label: '' },
  { value: 'ល្អ', label: 'ល្អ' },
  { value: 'មធ្យម', label: 'មធ្យម' },
  { value: 'អន់', label: 'អន់' },
  { value: 'ខូច', label: 'ខូច' },
];

function createEmptyRow(idx: number): HomeroomInventoryRow {
  return {
    id: `HINV-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    category: '',
    description: '',
    useDate: '',
    manufacturer: '',
    modelName: '',
    serialNumber: '',
    quantity: '',
    valueRiels: '',
    condition: '',
    source: '',
    assignedUser: '',
    assetTag: '',
  };
}

function createInitialSheet(
  className: string,
  principalName: string,
  preparerName: string
): HomeroomInventorySheet {
  return {
    className,
    sheetNo1: '',
    sheetNo2: '',
    orgType: 'រប',
    principalName,
    signDay: '',
    signMonth: '',
    signYear: String(new Date().getFullYear()),
    preparerName,
    rows: Array.from({ length: 8 }, (_, idx) => createEmptyRow(idx + 1)),
  };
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

function stripTagRange(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/-\d{2,3}\s*~\s*\d{2,3}$/, '')
    .trim();
}

function buildRowQrPayload(
  row: HomeroomInventoryRow,
  className: string,
  orgName: string,
  tag: string,
  unitIdx?: number,
  unitTotal?: number
): string {
  const lines = [
    `PROP:${tag}`,
    `សាលា:${orgName || 'វិទ្យាល័យ ស្រែណូយ'}`,
    `ថ្នាក់:${className}`,
    `ប្រភេទ:${row.category || '-'}`,
    `បរិយាយ:${row.description || '-'}`,
  ];
  if (unitTotal && unitTotal > 1 && unitIdx) {
    lines.push(`លេខរៀង:${unitIdx}/${unitTotal}`);
  }
  lines.push(
    `ផលិត:${row.manufacturer || '-'}`,
    `សំគាល់:${row.modelName || '-'}`,
    `លេខធុន:${row.serialNumber || '-'}`,
    `ថ្ងៃប្រើ:${row.useDate || '-'}`,
    `តម្លៃ:${row.valueRiels || '0'}៛`,
    `ស្ថានភាព:${row.condition || 'ល្អ'}`,
    `ប្រភព:${row.source || '-'}`,
    `អ្នកប្រើ:${row.assignedUser || `ថ្នាក់ទី ${className}`}`
  );
  return lines.join('\n');
}

async function makeQrDataUrl(text: string): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      width: 240,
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
  iframe.style.width = '297mm';
  iframe.style.height = '210mm';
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

export function HomeroomInventorySection({
  user,
  orgInfo,
  academicYear,
  classes,
  selectedClass,
  onChangeClass,
}: HomeroomInventorySectionProps) {
  const { notify, confirmAction } = useUi();
  const isLeader = isLeadershipOrAdmin(user);

  const activeClass = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL' && classes.includes(selectedClass)) {
      return selectedClass;
    }
    return classes[0] || '';
  }, [selectedClass, classes]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingProp, setSyncingProp] = useState(false);
  const [printingQr, setPrintingQr] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [summaries, setSummaries] = useState<InventoryClassSummary[]>([]);

  const [sheet, setSheet] = useState<HomeroomInventorySheet>(() =>
    createInitialSheet(activeClass, '', user.nameKh)
  );

  // Per-row QR preview modal state
  const [qrRowTarget, setQrRowTarget] = useState<{
    row: HomeroomInventoryRow;
    index: number;
    tag: string;
    qrDataUrl: string;
    unitPreviews: Array<{ unitTag: string; qrDataUrl: string }>;
  } | null>(null);

  const loadClassInventory = useCallback(
    async (cls: string) => {
      if (!cls) {
        setSheet(createInitialSheet('', '', user.nameKh));
        setDirty(false);
        return;
      }
      setLoading(true);
      try {
        const res = await apiGet<{
          success: boolean;
          sheet: HomeroomInventorySheet | null;
          summaries?: InventoryClassSummary[];
          defaultPrincipalName?: string;
          defaultTeacherName?: string;
        }>(`/api/homeroom/inventory?className=${encodeURIComponent(cls)}`);
        if (res.success) {
          setSummaries(Array.isArray(res.summaries) ? res.summaries : []);
          const fallbackPrincipal = res.defaultPrincipalName || '';
          const fallbackTeacher = res.defaultTeacherName || user.nameKh || '';
          if (res.sheet) {
            const existingRows =
              Array.isArray(res.sheet.rows) && res.sheet.rows.length > 0
                ? res.sheet.rows
                : Array.from({ length: 8 }, (_, idx) => createEmptyRow(idx + 1));
            setSheet({
              ...res.sheet,
              className: cls,
              orgType: res.sheet.orgType || 'រប',
              principalName: res.sheet.principalName || fallbackPrincipal,
              preparerName: res.sheet.preparerName || fallbackTeacher,
              signYear: res.sheet.signYear || String(new Date().getFullYear()),
              rows: existingRows,
            });
          } else {
            setSheet(createInitialSheet(cls, fallbackPrincipal, fallbackTeacher));
          }
          setDirty(false);
        }
      } catch (err: any) {
        notify(err?.message || 'មិនអាចទាញទិន្នន័យបញ្ជីសារពើភណ្ឌបានទេ!', 'error');
      } finally {
        setLoading(false);
      }
    },
    [notify, user.nameKh]
  );

  useEffect(() => {
    loadClassInventory(activeClass);
  }, [activeClass, academicYear, loadClassInventory]);

  const updateMeta = <K extends keyof HomeroomInventorySheet>(
    field: K,
    value: HomeroomInventorySheet[K]
  ) => {
    setSheet((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
  };

  const updateRow = (
    rowId: string,
    field: keyof HomeroomInventoryRow,
    value: string
  ) => {
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)),
    }));
    setDirty(true);
  };

  const handleAddRow = () => {
    setSheet((prev) => ({
      ...prev,
      rows: [...prev.rows, createEmptyRow(prev.rows.length + 1)],
    }));
    setDirty(true);
  };

  const handleDeleteRow = async (row: HomeroomInventoryRow, idx: number) => {
    const hasContent = Boolean(
      row.description.trim() ||
        row.manufacturer.trim() ||
        row.serialNumber.trim() ||
        row.quantity.trim() ||
        row.valueRiels.trim() ||
        row.assetTag.trim()
    );
    if (hasContent) {
      const ok = await confirmAction(
        `តើអ្នកពិតជាចង់លុបជួរទី ${toKhmerNum(idx + 1)} (${row.description || 'ទទេ'}) មែនទេ?`,
        'លុបជួរសម្ភារៈ',
        true
      );
      if (!ok) return;
    }
    const filtered = sheet.rows.filter((r) => r.id !== row.id);
    const nextSheet: HomeroomInventorySheet = {
      ...sheet,
      rows: filtered.length > 0 ? filtered : [createEmptyRow(1)],
    };
    setSheet(nextSheet);
    setDirty(true);
    if (hasContent && activeClass) {
      const saved = await saveSheetToServer(true, nextSheet);
      if (saved) {
        notify(`បានលុបជួរទី ${toKhmerNum(idx + 1)} និងរក្សាទុករួចរាល់!`, 'success');
      }
    }
  };

  const handleAutoFillTags = () => {
    if (!activeClass) return;
    const yr = new Date().getFullYear();
    const clsCode = activeClass.replace(/\s+/g, '').toUpperCase();
    let changed = 0;
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r, idx) => {
        if (!r.description.trim() || r.assetTag.trim()) return r;
        changed++;
        return {
          ...r,
          assetTag: `SRN-${clsCode}-${yr}-${String(idx + 1).padStart(3, '0')}`,
          assignedUser: r.assignedUser.trim() || `ថ្នាក់ទី ${activeClass}`,
        };
      }),
    }));
    if (changed > 0) {
      setDirty(true);
      notify(`បានបំពេញស្លាកសំគាល់ QR ចំនួន ${toKhmerNum(changed)} ជួរដោយស្វ័យប្រវត្តិ!`, 'success');
    } else {
      notify('មិនមានជួរសម្ភារៈថ្មីដែលខ្វះស្លាកសំគាល់ទេ!', 'info');
    }
  };

  const totals = useMemo(() => {
    let totalQty = 0;
    let totalPrice = 0;
    let filledCount = 0;
    sheet.rows.forEach((r) => {
      if (r.description.trim()) filledCount++;
      const q = parseFloat(r.quantity);
      if (!Number.isNaN(q) && q > 0) totalQty += q;
      const p = parseFloat(r.valueRiels);
      if (!Number.isNaN(p) && p > 0) totalPrice += p;
    });
    return { totalQty, totalPrice, filledCount };
  }, [sheet.rows]);

  const visibleRows = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return sheet.rows.map((row, idx) => ({ row, idx }));
    return sheet.rows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) =>
        [
          row.category,
          row.description,
          row.useDate,
          row.manufacturer,
          row.modelName,
          row.serialNumber,
          row.condition,
          row.source,
          row.assignedUser,
          row.assetTag,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
  }, [sheet.rows, searchQ]);

  const saveSheetToServer = async (
    silent = false,
    overrideSheet?: HomeroomInventorySheet
  ): Promise<boolean> => {
    if (!activeClass) {
      notify('សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!', 'warning');
      return false;
    }
    const payloadSheet = overrideSheet || sheet;
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        sheet?: HomeroomInventorySheet;
        message?: string;
      }>('/api/homeroom/inventory/save', {
        className: activeClass,
        isAdmin: user.isAdmin,
        isLeader,
        userName: user.nameKh,
        sheet: payloadSheet,
      });
      if (res.success) {
        if (res.sheet) {
          setSheet(res.sheet);
        }
        setDirty(false);
        const targetRows = (res.sheet || payloadSheet).rows;
        setSummaries((prev) => {
          const filledRows = targetRows.filter((r) => r.description.trim());
          let sumQty = 0;
          let sumPrice = 0;
          targetRows.forEach((r) => {
            const q = parseFloat(r.quantity);
            if (!Number.isNaN(q) && q > 0) sumQty += q;
            const p = parseFloat(r.valueRiels);
            if (!Number.isNaN(p) && p > 0) sumPrice += p;
          });
          const nextSummary: InventoryClassSummary = {
            className: activeClass,
            itemCount: filledRows.length,
            totalQty: sumQty,
            totalValue: sumPrice,
            updatedAt: res.sheet?.updatedAt || '',
            updatedBy: user.nameKh,
          };
          const idx = prev.findIndex((s) => s.className.toUpperCase() === activeClass.toUpperCase());
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = nextSummary;
            return copy;
          }
          return [...prev, nextSummary];
        });
        if (!silent) {
          notify(res.message || 'បានរក្សាទុកបញ្ជីសារពើភណ្ឌជោគជ័យ!', 'success');
        }
        return true;
      }
      notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      return false;
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const resolveRowTag = (row: HomeroomInventoryRow, idx: number) => {
    const existing = stripTagRange(row.assetTag);
    if (existing) return existing;
    const yr = new Date().getFullYear();
    const clsCode = (activeClass || 'CLASS').replace(/\s+/g, '').toUpperCase();
    return `SRN-${clsCode}-${yr}-${String(idx + 1).padStart(3, '0')}`;
  };

  const handleOpenRowQr = async (row: HomeroomInventoryRow, idx: number) => {
    if (!row.description.trim()) {
      notify('សូមបញ្ចូលបរិយាយ (៥) ជាមុនសិន ដើម្បីបង្កើត QR!', 'warning');
      return;
    }
    const baseTag = resolveRowTag(row, idx);
    if (!row.assetTag.trim() || stripTagRange(row.assetTag) !== row.assetTag.trim()) {
      updateRow(row.id, 'assetTag', baseTag);
    }
    const qty = Math.max(1, Math.min(200, Math.floor(Number(row.quantity) || 1)));
    const padLen = qty >= 100 ? 3 : 2;
    const firstTag = qty > 1 ? `${baseTag}-${String(1).padStart(padLen, '0')}` : baseTag;
    const firstPayload = buildRowQrPayload(row, activeClass, orgInfo.orgName, firstTag, 1, qty);
    const qrDataUrl = await makeQrDataUrl(firstPayload);
    const previewLimit = Math.min(qty, 12);
    const unitPreviews: Array<{ unitTag: string; qrDataUrl: string }> = [];
    for (let u = 1; u <= previewLimit; u++) {
      const unitTag = qty > 1 ? `${baseTag}-${String(u).padStart(padLen, '0')}` : baseTag;
      const qr =
        u === 1
          ? qrDataUrl
          : await makeQrDataUrl(buildRowQrPayload(row, activeClass, orgInfo.orgName, unitTag, u, qty));
      unitPreviews.push({ unitTag, qrDataUrl: qr });
    }
    setQrRowTarget({
      row: { ...row, assetTag: baseTag },
      index: idx,
      tag: baseTag,
      qrDataUrl,
      unitPreviews,
    });
  };

  const handlePrintQrStickersForRows = async (
    targetList: Array<{ row: HomeroomInventoryRow; idx: number }>
  ) => {
    const filled = targetList.filter(({ row }) => row.description.trim());
    if (filled.length === 0) {
      notify('សូមបញ្ចូលសម្ភារៈយ៉ាងតិច ១ មុខ ដើម្បីបោះពុម្ពស្លាក QR!', 'warning');
      return;
    }
    setPrintingQr(true);
    try {
      const cards: string[] = [];
      for (const { row, idx } of filled) {
        const baseTag = resolveRowTag(row, idx);
        const qty = Math.max(1, Math.min(200, Math.floor(Number(row.quantity) || 1)));
        const padLen = qty >= 100 ? 3 : 2;
        for (let u = 1; u <= qty; u++) {
          const unitTag = qty > 1 ? `${baseTag}-${String(u).padStart(padLen, '0')}` : baseTag;
          const payload = buildRowQrPayload(row, activeClass, orgInfo.orgName, unitTag, u, qty);
          const qr = await makeQrDataUrl(payload);
          const counter = qty > 1 ? `${toKhmerNum(u)}/${toKhmerNum(qty)}` : '១/១';
          cards.push(`
            <div class="qr-sticker">
              <div class="st-top">
                <span>${escapeHtml(orgInfo.orgName)} • ថ្នាក់ទី ${escapeHtml(activeClass)}</span>
                <span class="st-count">${escapeHtml(counter)}</span>
              </div>
              <div class="st-body">
                <img src="${qr}" alt="QR" class="st-qr" />
                <div class="st-meta">
                  <div class="st-tag">${escapeHtml(unitTag)}</div>
                  <div class="st-name">${escapeHtml(row.description)}</div>
                  <div class="st-sub">ប្រភេទ៖ ${escapeHtml(row.category || '-')} · ស្ថានភាព៖ ${escapeHtml(row.condition || 'ល្អ')}</div>
                  <div class="st-sub">ផលិត/សំគាល់៖ ${escapeHtml(row.manufacturer || '-')} · ${escapeHtml(row.modelName || '-')}</div>
                  <div class="st-sub">លេខតាមធុន៖ ${escapeHtml(row.serialNumber || '-')}</div>
                  <div class="st-sub">ថ្ងៃប្រើ៖ ${escapeHtml(row.useDate || '-')} · អ្នកប្រើ៖ ${escapeHtml(row.assignedUser || `ថ្នាក់ទី ${activeClass}`)}</div>
                </div>
              </div>
            </div>
          `);
        }
      }

      const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
        <title>បោះពុម្ពស្លាក QR សម្ភារៈថ្នាក់ទី ${escapeHtml(activeClass)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
        <style>
          @page { size: A4 portrait; margin: 8mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
          .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3.5mm; }
          .qr-sticker { border: 1.5px solid #0f766e; border-radius: 3mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid; background: #fff; }
          .st-top { background: #0f766e; color: #fff; font-size: 8px; font-weight: 700; padding: 1.5mm 2.5mm; display: flex; justify-content: space-between; align-items: center; gap: 4px; }
          .st-count { background: #fff; color: #0f766e; padding: 0.5px 4px; border-radius: 3px; font-size: 7.5px; font-weight: 800; white-space: nowrap; }
          .st-body { display: flex; align-items: center; gap: 2.5mm; padding: 2mm; }
          .st-qr { width: 24mm; height: 24mm; flex-shrink: 0; border: 1px solid #e2e8f0; padding: 0.5mm; }
          .st-meta { min-width: 0; flex: 1; }
          .st-tag { font-family: monospace; font-size: 9.5px; font-weight: 800; color: #0f766e; word-break: break-all; }
          .st-name { font-size: 9px; font-weight: 800; color: #0f172a; margin: 1px 0; }
          .st-sub { font-size: 7.2px; color: #334155; line-height: 1.35; }
        </style></head><body><div class="grid">${cards.join('')}</div></body></html>`;
      await printHtmlViaIframe(htmlDoc);
      notify(`បានរៀបចំស្លាក QR ចំនួន ${toKhmerNum(cards.length)} សន្លឹករួចរាល់!`, 'success');
    } finally {
      setPrintingQr(false);
    }
  };

  const handleSyncToStateProperty = async () => {
    if (!activeClass) return;
    if (totals.filledCount === 0) {
      notify('សូមបញ្ចូលទិន្នន័យសម្ភារៈយ៉ាងតិច ១ មុខជាមុនសិន!', 'warning');
      return;
    }
    const ok = await confirmAction(
      `បញ្ជូនសម្ភារៈទាំង ${toKhmerNum(totals.filledCount)} មុខ របស់ថ្នាក់ទី ${activeClass} ទៅសៀវភៅទ្រព្យសម្បត្តិរដ្ឋ (តារាងទី ៩) ដោយរក្សាទុកទិន្នន័យចាស់ទាំងអស់?`,
      'បញ្ជូនចូលសៀវភៅទ្រព្យសម្បត្តិរដ្ឋ',
      false
    );
    if (!ok) return;

    setSyncingProp(true);
    try {
      if (dirty) {
        const savedOk = await saveSheetToServer(true);
        if (!savedOk) return;
      }
      const res = await apiPost<{
        success: boolean;
        message?: string;
      }>('/api/homeroom/inventory/sync-state-property', {
        className: activeClass,
        isAdmin: user.isAdmin,
        isLeader,
        userName: user.nameKh,
        rows: sheet.rows,
      });
      if (res.success) {
        await loadClassInventory(activeClass);
        notify(res.message || 'បានបញ្ជូនចូលសៀវភៅទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចបញ្ជូនបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការបញ្ជូនទិន្នន័យ!', 'error');
    } finally {
      setSyncingProp(false);
    }
  };

  const handleExportExcel = () => {
    const provClean = (orgInfo.province || 'សៀមរាប').replace(/^ខេត្ត\s*/, '').trim();
    const distClean = (orgInfo.district || 'វ៉ារិន').trim();
    const aoa: (string | number)[][] = [
      ['ព្រះរាជាណាចក្រកម្ពុជា'],
      ['ជាតិ សាសនា ព្រះមហាក្សត្រ'],
      [`តារាងសម្ភារៈ និងសង្ហារិម — ថ្នាក់ទី ${activeClass}`],
      [`អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ ៖ ${orgInfo.parentOrg || 'ក្រសួងអប់រំ យុវជន និងកីឡា'}`, '', '', '', '', '', '', '', '', `សន្លឹកលេខ(១)៖ ${sheet.sheetNo1} / (២)៖ ${sheet.sheetNo2}`],
      [`អង្គភាពប្រើប្រាស់ ៖ មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត ${provClean}`, '', '', '', '', '', '', '', '', `ប្រភេទ ៖ ${sheet.orgType || 'រប'}`],
      [`ការិយាល័យប្រើប្រាស់ ៖ ${distClean}`],
      [`សាលា ៖ ${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — ថ្នាក់ទី ${activeClass}`],
      [],
      [
        'ល.រ (៣)',
        'តាមប្រភេទ (៤)(ក)',
        'បរិយាយ (៥)',
        'ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)',
        'អត្តសញ្ញាណកម្ម (៧) - ឈ្មោះអ្នកផលិត',
        'ឈ្មោះសំគាល់',
        'លេខតាមធុន',
        'បរិមាណ (៨)',
        'តម្លៃ (រៀល) (៩)',
        'ស្ថានភាព (១០)(ខ)',
        'ប្រភព',
        'អ្នកប្រើប្រាស់',
        'ស្លាកសំគាល់លើសម្ភារៈ',
      ],
      ...sheet.rows.map((r, i) => [
        toKhmerNum(i + 1),
        r.category,
        r.description,
        r.useDate,
        r.manufacturer,
        r.modelName,
        r.serialNumber,
        r.quantity ? Number(r.quantity) || r.quantity : '',
        r.valueRiels ? Number(r.valueRiels) || r.valueRiels : '',
        r.condition,
        r.source,
        r.assignedUser,
        r.assetTag,
      ]),
      ['សរុប', '', '', '', '', '', '', totals.totalQty, totals.totalPrice, '', '', '', ''],
    ];

    exportAoAToExcel(
      aoa,
      `សារពើភណ្ឌ_${activeClass || 'ថ្នាក់'}`,
      `តារាងសម្ភារៈ_និងសង្ហារិម_ថ្នាក់_${activeClass || 'class'}.xlsx`,
      {
        merges: [
          { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } },
          { s: { r: 1, c: 0 }, e: { r: 1, c: 12 } },
          { s: { r: 2, c: 0 }, e: { r: 2, c: 12 } },
          { s: { r: sheet.rows.length + 9, c: 0 }, e: { r: sheet.rows.length + 9, c: 6 } },
        ],
        cols: [
          { wch: 8 },
          { wch: 12 },
          { wch: 28 },
          { wch: 14 },
          { wch: 16 },
          { wch: 16 },
          { wch: 14 },
          { wch: 10 },
          { wch: 14 },
          { wch: 12 },
          { wch: 14 },
          { wch: 16 },
          { wch: 18 },
        ],
      }
    );
    void confirmClearModuleAfterExport({
      moduleKey: 'homeroom_inventory',
      moduleLabel: 'បញ្ជីសារពើភណ្ឌថ្នាក់',
      user,
      auth: { isAdmin: user.isAdmin, canManage: isLeader || user.isAdmin },
      confirmAction,
      notify,
      onCleared: () => {
        setDirty(false);
        void loadClassInventory(activeClass);
      },
    });
  };

  const handlePrintOfficialPdf = async () => {
    const provClean = (orgInfo.province || 'សៀមរាប').replace(/^ខេត្ត\s*/, '').trim();
    const distRaw = orgInfo.district || 'ការិយាល័យអប់រំ យុវជន និងកីឡា វ៉ារិន';
    const schoolName = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

    const rowsHtml = sheet.rows
      .map(
        (r, i) => `
      <tr>
        <td class="text-center">${toKhmerNum(i + 1)}</td>
        <td class="text-center">${escapeHtml(r.category)}</td>
        <td>${escapeHtml(r.description)}</td>
        <td class="text-center">${escapeHtml(r.useDate)}</td>
        <td>${escapeHtml(r.manufacturer)}</td>
        <td>${escapeHtml(r.modelName)}</td>
        <td class="text-center">${escapeHtml(r.serialNumber)}</td>
        <td class="text-center">${escapeHtml(r.quantity)}</td>
        <td class="text-right">${r.valueRiels ? escapeHtml(Number(r.valueRiels).toLocaleString('en-US')) : ''}</td>
        <td class="text-center">${escapeHtml(r.condition)}</td>
        <td>${escapeHtml(r.source)}</td>
        <td>${escapeHtml(r.assignedUser)}</td>
        <td class="text-center">${escapeHtml(r.assetTag)}</td>
      </tr>`
      )
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>តារាងសម្ភារៈ និងសង្ហារិម - ${escapeHtml(schoolName)} (ថ្នាក់ទី ${escapeHtml(activeClass)})</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body {
      font-family: 'Khmer OS Siemreap', 'Siemreap', serif;
      font-size: 12px;
      color: #0f172a;
      background: #fff;
      margin: 0;
      padding: 0;
    }
    .kingdom-header {
      text-align: center;
      font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
      font-weight: normal;
      line-height: 1.75;
      margin-bottom: 4px;
    }
    .kingdom-header .line1 { font-size: 14px; }
    .kingdom-header .line2 { font-size: 13px; }
    .doc-title {
      text-align: center;
      font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
      font-weight: normal;
      font-size: 15px;
      margin: 8px 0 12px 0;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1.8fr 1fr;
      gap: 4px 20px;
      margin-bottom: 10px;
      font-size: 12px;
    }
    .meta-row-left { display: flex; align-items: baseline; gap: 6px; }
    .meta-row-right { display: flex; justify-content: flex-end; align-items: baseline; gap: 6px; }
    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      font-size: 11px;
    }
    th, td {
      border: 1px solid #1e293b;
      padding: 5px 4px;
      word-wrap: break-word;
      vertical-align: middle;
    }
    thead th {
      background-color: #e2e8f0;
      font-weight: 700;
      text-align: center;
      line-height: 1.35;
    }
    tbody td { height: 26px; }
    tfoot td { background-color: #f1f5f9; font-weight: 700; }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .footnote {
      margin-top: 6px;
      font-size: 11px;
      font-style: italic;
      display: flex;
      gap: 32px;
      flex-wrap: wrap;
    }
    .signature-section {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin-top: 18px;
      text-align: center;
      line-height: 1.7;
      font-size: 12px;
    }
    .role-bold { font-weight: 700; }
    .moul-role { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 12px; }
    .sig-space { height: 55px; }
  </style>
</head>
<body>
  <div class="kingdom-header">
    <div class="line1">ព្រះរាជាណាចក្រកម្ពុជា</div>
    <div class="line2">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
  </div>
  <div class="doc-title">តារាងសម្ភារៈ និងសង្ហារិម</div>
  <div class="meta-grid">
    <div class="meta-row-left">
      <span>អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ ៖</span>
      <strong>${escapeHtml(orgInfo.parentOrg || 'ក្រសួងអប់រំ យុវជន និងកីឡា')}</strong>
    </div>
    <div class="meta-row-right">
      <span>សន្លឹកលេខ(១)៖</span>
      <strong>${escapeHtml(sheet.sheetNo1 || '........')}</strong>
      <span>/ (២)៖</span>
      <strong>${escapeHtml(sheet.sheetNo2 || '........')}</strong>
    </div>

    <div class="meta-row-left">
      <span>អង្គភាពប្រើប្រាស់ ៖</span>
      <span>មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត</span>
      <strong>${escapeHtml(provClean)}</strong>
    </div>
    <div class="meta-row-right">
      <span>ប្រភេទ ៖</span>
      <strong>${escapeHtml(sheet.orgType || 'រប')}</strong>
    </div>

    <div class="meta-row-left">
      <span>ការិយាល័យប្រើប្រាស់ ៖</span>
      <strong>${escapeHtml(distRaw)}</strong>
    </div>
    <div class="meta-row-right">
      <span>ថ្នាក់ទទួលបន្ទុក ៖</span>
      <strong>ថ្នាក់ទី ${escapeHtml(activeClass)}</strong>
    </div>

    <div class="meta-row-left">
      <span>សាលា ៖</span>
      <strong>${escapeHtml(schoolName)}</strong>
    </div>
    <div class="meta-row-right">
      <span>ឆ្នាំសិក្សា ៖</span>
      <strong>${escapeHtml(academicYear)}</strong>
    </div>
  </div>

  <table>
    <colgroup>
      <col style="width: 3.5%;">
      <col style="width: 7%;">
      <col style="width: 16.5%;">
      <col style="width: 8%;">
      <col style="width: 8.5%;">
      <col style="width: 8.5%;">
      <col style="width: 7.5%;">
      <col style="width: 6%;">
      <col style="width: 8.5%;">
      <col style="width: 6.5%;">
      <col style="width: 6.5%;">
      <col style="width: 7.5%;">
      <col style="width: 5.5%;">
    </colgroup>
    <thead>
      <tr>
        <th rowspan="2">ល.រ<br>(៣)</th>
        <th rowspan="2">តាមប្រភេទ<br>(៤)(ក)</th>
        <th rowspan="2">បរិយាយ<br>(៥)</th>
        <th rowspan="2">ថ្ងៃខែឆ្នាំ<br>ប្រើប្រាស់<br>(៦)</th>
        <th colspan="3">អត្តសញ្ញាណកម្ម (៧)</th>
        <th rowspan="2">បរិមាណ<br>(៨)</th>
        <th rowspan="2">តម្លៃ (រៀល)<br>(៩)</th>
        <th rowspan="2">ស្ថានភាព<br>(១០)(ខ)</th>
        <th rowspan="2">ប្រភព</th>
        <th rowspan="2">អ្នកប្រើប្រាស់</th>
        <th rowspan="2">ស្លាកសំគាល់<br>លើសម្ភារៈ</th>
      </tr>
      <tr>
        <th>ឈ្មោះអ្នកផលិត</th>
        <th>ឈ្មោះសំគាល់</th>
        <th>លេខតាមធុន</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="7" class="text-center">សរុប</td>
        <td class="text-center">${totals.totalQty.toLocaleString('en-US')}</td>
        <td class="text-right">${totals.totalPrice.toLocaleString('en-US')}</td>
        <td colspan="4"></td>
      </tr>
    </tfoot>
  </table>

  <div class="footnote">
    <span><strong>(ក):</strong> សការិ / សភការិ / សភពវ / សភបទ</span>
    <span><strong>(ខ):</strong> ល្អ / មធ្យម / អន់ / ខូច</span>
  </div>

  <div class="signature-section">
    <div>
      <div class="role-bold">បានឃើញ និងឯកភាព</div>
      <div class="moul-role">នាយក${escapeHtml(schoolName)}</div>
      <div class="sig-space"></div>
      <div>ឈ្មោះ៖ ${escapeHtml(sheet.principalName || '........................................')}</div>
    </div>
    <div>
      <div>ថ្ងៃទី ${escapeHtml(sheet.signDay || '......')} ខែ ${escapeHtml(sheet.signMonth || '............')} ឆ្នាំ${escapeHtml(sheet.signYear || '២០២៦')}</div>
      <div class="role-bold">អ្នកធ្វើបញ្ជី / គ្រូបន្ទុកថ្នាក់</div>
      <div class="sig-space"></div>
      <div>ឈ្មោះ៖ ${escapeHtml(sheet.preparerName || '........................................')}</div>
    </div>
  </div>
</body>
</html>`;
    await printHtmlViaIframe(htmlDoc);
  };

  const provClean = (orgInfo.province || 'សៀមរាប').replace(/^ខេត្ត\s*/, '').trim();
  const distClean = orgInfo.district || 'ការិយាល័យអប់រំ យុវជន និងកីឡា វ៉ារិន';
  const schoolName = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

  if (classes.length === 0) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8 text-center space-y-2">
        <Package className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="font-bold text-slate-800 text-sm">មិនទាន់មានថ្នាក់បន្ទុកសម្រាប់បញ្ចូលបញ្ជីសារពើភណ្ឌទេ</h3>
        <p className="text-xs text-slate-500">
          សូមទាក់ទង Admin ដើម្បីកំណត់ថ្នាក់បន្ទុក (ជួរឈរ P ក្នុង INFOR) ជាមុនសិន។
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar & Class Selection */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-700 whitespace-nowrap">ជ្រើសរើសថ្នាក់ទី៖</label>
              <select
                value={activeClass}
                onChange={(e) => onChangeClass(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900"
              >
                {classes.map((c) => {
                  const sum = summaries.find((s) => s.className.toUpperCase() === c.toUpperCase());
                  return (
                    <option key={c} value={c}>
                      ថ្នាក់ទី {c} {sum && sum.itemCount > 0 ? `(${toKhmerNum(sum.itemCount)} មុខ)` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="ស្វែងរកសម្ភារៈ ស្លាក QR..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs w-52 max-w-full"
              />
            </div>

            <div className="text-xs text-slate-600 flex items-center gap-2 tabular-nums">
              <span>មុខសម្ភារៈ៖ <strong className="text-slate-900">{toKhmerNum(totals.filledCount)}</strong></span>
              <span aria-hidden="true">·</span>
              <span>បរិមាណសរុប៖ <strong className="text-slate-900">{toKhmerNum(totals.totalQty)}</strong></span>
              <span aria-hidden="true">·</span>
              <span>តម្លៃសរុប៖ <strong className="text-cyan-800">{totals.totalPrice.toLocaleString('en-US')} ៛</strong></span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dirty ? (
              <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                មានការកែប្រែមិនទាន់រក្សាទុក
              </span>
            ) : sheet.updatedAt ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>រក្សាទុកចុងក្រោយ៖ {sheet.updatedAt}</span>
              </span>
            ) : null}

            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>បន្ថែមជួរដេក</span>
            </button>

            <button
              type="button"
              onClick={handleAutoFillTags}
              title="បង្កើតលេខកូដស្លាកសំគាល់ QR ស្វ័យប្រវត្តិសម្រាប់ជួរដែលមិនទាន់មានកូដ"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>បង្កើតស្លាក QR</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => saveSheetToServer(false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក'}</span>
            </button>

            <button
              type="button"
              disabled={printingQr}
              onClick={() => handlePrintQrStickersForRows(sheet.rows.map((row, idx) => ({ row, idx })))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {printingQr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
              <span>បោះពុម្ព QR ទាំងអស់</span>
            </button>

            <button
              type="button"
              disabled={syncingProp}
              onClick={handleSyncToStateProperty}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {syncingProp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderSync className="w-3.5 h-3.5" />}
              <span>បញ្ជូនចូលទ្រព្យសម្បត្តិរដ្ឋ</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={handlePrintOfficialPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>បោះពុម្ព / រក្សាទុកជា PDF</span>
            </button>
          </div>
        </div>

        {/* Admin multi-class quick summary strip */}
        {summaries.filter((s) => s.itemCount > 0).length > 0 && classes.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 text-xs">
            <span className="font-semibold text-slate-600">ថ្នាក់ដែលបានបញ្ចូលរួច៖</span>
            {summaries
              .filter((s) => s.itemCount > 0)
              .sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true }))
              .map((s) => {
                const isActive = s.className.toUpperCase() === activeClass.toUpperCase();
                return (
                  <button
                    key={s.className}
                    type="button"
                    onClick={() => onChangeClass(s.className)}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-cyan-700 text-white border-cyan-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {s.className} ({toKhmerNum(s.itemCount)} មុខ · {toKhmerNum(s.totalQty)})
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Official Document Sheet (Faithful to attached template) */}
      <div className="bg-white border border-slate-300 rounded-xl p-5 md:p-7 shadow-xs overflow-x-auto">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-700" />
            <span>កំពុងទាញយកបញ្ជីសារពើភណ្ឌថ្នាក់ទី {activeClass}...</span>
          </div>
        ) : (
          <div className="min-w-[1060px] text-slate-900">
            {/* Kingdom Header */}
            <div className="text-center font-muol leading-[1.85] mb-1.5">
              <div className="text-[15px]">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="text-[14px]">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            </div>

            <div className="text-center font-muol text-[16px] mt-2 mb-4">
              តារាងសម្ភារៈ និងសង្ហារិម
            </div>

            {/* Metadata Grid */}
            <div className="grid grid-cols-[1.8fr_1fr] gap-x-5 gap-y-1.5 mb-3.5 text-[13px]">
              <div className="flex items-baseline gap-1.5">
                <span>អាជ្ញាធរកាន់កាប់ទ្រព្យសម្បត្តិរដ្ឋ ៖</span>
                <strong>{orgInfo.parentOrg || 'ក្រសួងអប់រំ យុវជន និងកីឡា'}</strong>
              </div>
              <div className="flex items-baseline justify-end gap-1.5">
                <span>សន្លឹកលេខ(១)៖</span>
                <input
                  type="text"
                  value={sheet.sheetNo1}
                  onChange={(e) => updateMeta('sheetNo1', e.target.value)}
                  aria-label="សន្លឹកលេខ ១"
                  className="w-16 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                />
                <span>/ (២)៖</span>
                <input
                  type="text"
                  value={sheet.sheetNo2}
                  onChange={(e) => updateMeta('sheetNo2', e.target.value)}
                  aria-label="សន្លឹកលេខ ២"
                  className="w-16 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                />
              </div>

              <div className="flex items-baseline gap-1.5">
                <span>អង្គភាពប្រើប្រាស់ ៖</span>
                <span>មន្ទីរអប់រំ យុវជន និងកីឡា ខេត្ត</span>
                <strong>{provClean}</strong>
              </div>
              <div className="flex items-baseline justify-end gap-1.5">
                <span>ប្រភេទ ៖</span>
                <input
                  type="text"
                  value={sheet.orgType}
                  onChange={(e) => updateMeta('orgType', e.target.value)}
                  aria-label="ប្រភេទ"
                  className="w-14 text-center font-bold border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                />
              </div>

              <div className="flex items-baseline gap-1.5">
                <span>ការិយាល័យប្រើប្រាស់ ៖</span>
                <strong>{distClean}</strong>
              </div>
              <div className="flex items-baseline justify-end gap-1.5">
                <span>ថ្នាក់ទទួលបន្ទុក ៖</span>
                <strong className="text-cyan-800">ថ្នាក់ទី {activeClass}</strong>
              </div>

              <div className="flex items-baseline gap-1.5">
                <span>សាលា ៖</span>
                <strong>{schoolName}</strong>
              </div>
              <div className="flex items-baseline justify-end gap-1.5 text-slate-600 text-xs">
                <span>ឆ្នាំសិក្សា ៖</span>
                <strong className="text-slate-900">{academicYear}</strong>
              </div>
            </div>

            {/* 14-Column Official Table */}
            <table className="w-full border-collapse table-fixed text-[12px]">
              <colgroup>
                <col style={{ width: '3.5%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '15.5%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '7%' }} />
                <col style={{ width: '6%' }} />
                <col style={{ width: '8.5%' }} />
                <col style={{ width: '6.5%' }} />
                <col style={{ width: '6.5%' }} />
                <col style={{ width: '7.5%' }} />
                <col style={{ width: '8%' }} />
                <col style={{ width: '5%' }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-200 font-bold text-center leading-[1.4]">
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    ល.រ<br />(៣)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    តាមប្រភេទ<br />(៤)(ក)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    បរិយាយ<br />(៥)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    ថ្ងៃខែឆ្នាំ<br />ប្រើប្រាស់<br />(៦)
                  </th>
                  <th colSpan={3} className="border border-slate-800 px-1 py-1.5">
                    អត្តសញ្ញាណកម្ម (៧)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    បរិមាណ<br />(៨)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    តម្លៃ (រៀល)<br />(៩)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    ស្ថានភាព<br />(១០)(ខ)
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    ប្រភព
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    អ្នកប្រើប្រាស់
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    ស្លាកសំគាល់<br />លើសម្ភារៈ
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1 py-1.5">
                    QR/<br />លុប
                  </th>
                </tr>
                <tr className="bg-slate-200 font-bold text-center leading-[1.4]">
                  <th className="border border-slate-800 px-1 py-1">ឈ្មោះអ្នកផលិត</th>
                  <th className="border border-slate-800 px-1 py-1">ឈ្មោះសំគាល់</th>
                  <th className="border border-slate-800 px-1 py-1">លេខតាមធុន</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={14} className="border border-slate-800 text-center py-6 text-slate-500">
                      មិនមានជួរសម្ភារៈត្រូវនឹងពាក្យស្វែងរក «{searchQ}» ទេ។
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(({ row, idx }) => (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="border border-slate-800 text-center px-1 py-1 tabular-nums">
                        {toKhmerNum(idx + 1)}
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <select
                          value={row.category}
                          onChange={(e) => updateRow(row.id, 'category', e.target.value)}
                          aria-label={`តាមប្រភេទ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] py-1 px-0.5 outline-none focus:bg-blue-50 cursor-pointer"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.description}
                          onChange={(e) => updateRow(row.id, 'description', e.target.value)}
                          aria-label={`បរិយាយ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.useDate}
                          onChange={(e) => updateRow(row.id, 'useDate', e.target.value)}
                          placeholder="ថ្ងៃ/ខែ/ឆ្នាំ"
                          aria-label={`ថ្ងៃខែឆ្នាំប្រើប្រាស់ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] text-center px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.manufacturer}
                          onChange={(e) => updateRow(row.id, 'manufacturer', e.target.value)}
                          aria-label={`ឈ្មោះអ្នកផលិត ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.modelName}
                          onChange={(e) => updateRow(row.id, 'modelName', e.target.value)}
                          aria-label={`ឈ្មោះសំគាល់ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.serialNumber}
                          onChange={(e) => updateRow(row.id, 'serialNumber', e.target.value)}
                          aria-label={`លេខតាមធុន ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] text-center px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="number"
                          min="0"
                          value={row.quantity}
                          onChange={(e) => updateRow(row.id, 'quantity', e.target.value)}
                          aria-label={`បរិមាណ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] text-center tabular-nums px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="number"
                          min="0"
                          value={row.valueRiels}
                          onChange={(e) => updateRow(row.id, 'valueRiels', e.target.value)}
                          aria-label={`តម្លៃ (រៀល) ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] text-right tabular-nums px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <select
                          value={row.condition}
                          onChange={(e) => updateRow(row.id, 'condition', e.target.value)}
                          aria-label={`ស្ថានភាព ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] text-center py-1 px-0.5 outline-none focus:bg-blue-50 cursor-pointer"
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.source}
                          onChange={(e) => updateRow(row.id, 'source', e.target.value)}
                          aria-label={`ប្រភព ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.assignedUser}
                          onChange={(e) => updateRow(row.id, 'assignedUser', e.target.value)}
                          aria-label={`អ្នកប្រើប្រាស់ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[12px] px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 p-0.5">
                        <input
                          type="text"
                          value={row.assetTag}
                          onChange={(e) => updateRow(row.id, 'assetTag', e.target.value)}
                          aria-label={`ស្លាកសំគាល់លើសម្ភារៈ ជួរ ${idx + 1}`}
                          className="w-full bg-transparent text-[11px] font-mono text-center px-1 py-1 outline-none focus:bg-blue-50"
                        />
                      </td>
                      <td className="border border-slate-800 px-0.5 py-0.5 text-center">
                        <div className="inline-flex items-center justify-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => handleOpenRowQr(row, idx)}
                            title="បង្កើត និងបោះពុម្ព QR សម្រាប់ជួរនេះ"
                            className="p-1 rounded text-cyan-700 hover:bg-cyan-50"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row, idx)}
                            title="លុបជួរនេះ"
                            className="p-1 rounded text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold">
                  <td colSpan={7} className="border border-slate-800 text-center py-1.5">
                    សរុប
                  </td>
                  <td className="border border-slate-800 text-center py-1.5 tabular-nums">
                    {totals.totalQty.toLocaleString('en-US')}
                  </td>
                  <td className="border border-slate-800 text-right px-1.5 py-1.5 tabular-nums">
                    {totals.totalPrice.toLocaleString('en-US')}
                  </td>
                  <td colSpan={5} className="border border-slate-800" />
                </tr>
              </tfoot>
            </table>

            {/* Footnotes */}
            <div className="mt-2.5 text-[12px] italic flex flex-wrap gap-8">
              <span>
                <strong>(ក):</strong> សការិ / សភការិ / សភពវ / សភបទ
              </span>
              <span>
                <strong>(ខ):</strong> ល្អ / មធ្យម / អន់ / ខូច
              </span>
            </div>

            {/* Dual Signature Section */}
            <div className="grid grid-cols-2 mt-6 text-center leading-[1.7] text-[13px]">
              <div>
                <div className="font-bold">បានឃើញ និងឯកភាព</div>
                <div className="font-muol text-[13px]">នាយក{schoolName}</div>
                <div className="h-14" />
                <div>
                  ឈ្មោះ៖{' '}
                  <input
                    type="text"
                    value={sheet.principalName}
                    onChange={(e) => updateMeta('principalName', e.target.value)}
                    placeholder="ឈ្មោះនាយកសាលា"
                    className="w-40 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                  />
                </div>
              </div>
              <div>
                <div>
                  ថ្ងៃទី{' '}
                  <input
                    type="text"
                    value={sheet.signDay}
                    onChange={(e) => updateMeta('signDay', e.target.value)}
                    aria-label="ថ្ងៃទី"
                    className="w-9 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                  />{' '}
                  ខែ{' '}
                  <input
                    type="text"
                    value={sheet.signMonth}
                    onChange={(e) => updateMeta('signMonth', e.target.value)}
                    aria-label="ខែ"
                    className="w-20 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                  />{' '}
                  ឆ្នាំ
                  <input
                    type="text"
                    value={sheet.signYear}
                    onChange={(e) => updateMeta('signYear', e.target.value)}
                    aria-label="ឆ្នាំ"
                    className="w-14 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                  />
                </div>
                <div className="font-bold">អ្នកធ្វើបញ្ជី / គ្រូបន្ទុកថ្នាក់</div>
                <div className="h-14" />
                <div>
                  ឈ្មោះ៖{' '}
                  <input
                    type="text"
                    value={sheet.preparerName}
                    onChange={(e) => updateMeta('preparerName', e.target.value)}
                    placeholder="ឈ្មោះគ្រូបន្ទុកថ្នាក់"
                    className="w-40 text-center border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Single Row QR Preview & Print Modal */}
      {qrRowTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <QrCode className="w-4 h-4 text-cyan-700" />
                <span>
                  ស្លាក QR សម្ភារៈថ្នាក់ទី {activeClass} · {qrRowTarget.row.description}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQrRowTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="border-2 border-teal-700 rounded-xl overflow-hidden bg-white">
                <div className="bg-teal-700 text-white px-3 py-1.5 flex items-center justify-between text-xs font-bold">
                  <span>{schoolName} · ថ្នាក់ទី {activeClass}</span>
                  <span className="tabular-nums">
                    បរិមាណ៖ {toKhmerNum(Math.max(1, Math.floor(Number(qrRowTarget.row.quantity) || 1)))}
                  </span>
                </div>
                <div className="p-3 flex items-center gap-3">
                  {qrRowTarget.qrDataUrl && (
                    <img
                      src={qrRowTarget.qrDataUrl}
                      alt="QR Code"
                      className="w-24 h-24 border border-slate-200 rounded-lg shrink-0"
                    />
                  )}
                  <div className="min-w-0 space-y-1 text-xs">
                    <div className="font-mono font-bold text-teal-800 break-all">{qrRowTarget.tag}</div>
                    <div className="font-bold text-slate-900 text-sm">{qrRowTarget.row.description}</div>
                    <div className="text-slate-600">
                      ប្រភេទ៖ {qrRowTarget.row.category || '-'} · ស្ថានភាព៖ {qrRowTarget.row.condition || 'ល្អ'}
                    </div>
                    <div className="text-slate-600 tabular-nums">
                      តម្លៃ៖ {qrRowTarget.row.valueRiels ? Number(qrRowTarget.row.valueRiels).toLocaleString('en-US') : '0'} ៛
                    </div>
                    <div className="text-slate-600">
                      អ្នកប្រើ៖ {qrRowTarget.row.assignedUser || `ថ្នាក់ទី ${activeClass}`}
                    </div>
                  </div>
                </div>
              </div>

              {qrRowTarget.unitPreviews.length > 1 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>បង្ហាញលេខកូដ QR តាមឯកតានីមួយៗ ({toKhmerNum(qrRowTarget.unitPreviews.length)} ដំបូង)</span>
                    {Math.max(1, Math.floor(Number(qrRowTarget.row.quantity) || 1)) > 12 && (
                      <span className="text-amber-700 font-semibold">
                        ពេលបោះពុម្ពនឹងចេញគ្រប់ {toKhmerNum(Math.max(1, Math.floor(Number(qrRowTarget.row.quantity) || 1)))} សន្លឹក
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                    {qrRowTarget.unitPreviews.map((u, idx) => (
                      <div
                        key={u.unitTag}
                        className="border border-slate-200 rounded-xl p-2 flex items-center gap-2 bg-slate-50"
                      >
                        {u.qrDataUrl && (
                          <img
                            src={u.qrDataUrl}
                            alt={u.unitTag}
                            className="w-14 h-14 border border-slate-200 rounded bg-white shrink-0"
                          />
                        )}
                        <div className="min-w-0 text-[11px]">
                          <div className="font-bold text-teal-800">
                            {toKhmerNum(idx + 1)}/{toKhmerNum(Math.max(1, Math.floor(Number(qrRowTarget.row.quantity) || 1)))}
                          </div>
                          <div className="font-mono text-[10px] text-slate-700 break-all">{u.unitTag}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQrRowTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 whitespace-nowrap"
                >
                  បិទ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = qrRowTarget;
                    setQrRowTarget(null);
                    handlePrintQrStickersForRows([{ row: target.row, idx: target.index }]);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>
                    បោះពុម្ពស្លាក QR ({toKhmerNum(Math.max(1, Math.floor(Number(qrRowTarget.row.quantity) || 1)))} សន្លឹក)
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
