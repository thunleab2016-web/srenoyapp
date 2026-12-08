import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import * as XLSX from 'xlsx';
import {
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  Coins,
  Edit2,
  FileSpreadsheet,
  Loader2,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Employee,
  OrgInfo,
  SchoolFinanceData,
  StatePropertyBookData,
  StatePropertyItem,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { getKhmerFormattedDates, getTodayYMDLocal, isLeadershipOrAdmin, toKhmerNum } from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport } from '../utils/exportClear';
import { ModuleBackBar, ModuleLauncherGrid } from './ModuleLauncher';
import { StatePropertyOfficialBook } from './StatePropertyOfficialBook';
import type { PropQrFormId } from './StatePropertyQrFormPortal';

interface Props {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList: Employee[];
  stampUrl?: string;
  onPreviewPropQrForm?: (formId: PropQrFormId, token: string) => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type PropSheetId = '5' | '6' | '7' | '8' | '9';

interface SheetOptionDef {
  id: PropSheetId;
  shortLabel: string;
  badge: string;
  title: string;
  headers: string[];
  badgeClass: string;
}

const SHEET_OPTIONS: SheetOptionDef[] = [
  {
    id: '5',
    shortLabel: 'សន្លឹក ៥ (ដី)',
    badge: 'តារាង ៥',
    title: '5-សលាកប័ត្រលម្អិតអំពីដី',
    headers: ['លេខដី (២)', 'ទីតាំង (៤)', 'ទំហំ ម² (៥)', 'អំណោយផលពី (៦)', 'តម្លៃ/ថ្ងៃទទួល (៧)', 'ប្លង់ដី (៨)', 'ព្រំប្រទល់ (៩)'],
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: '6',
    shortLabel: 'សន្លឹក ៦ (អគារ)',
    badge: 'តារាង ៦',
    title: '6-សលាកប័ត្រលម្អិតអំពីអគារ',
    headers: ['ដីលេខ (១)', 'អគារលេខ (២)', 'ទីតាំង/ឈ្មោះ (៤)', 'ឆ្នាំសាងសង់ (៥)', 'តម្លៃ (៦)', 'ទទឹង×បណ្តោយ=ម² (៨)', 'ជាន់/បន្ទប់ (៩-១០)', 'ស្ថានភាព (១៨)'],
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    id: '7',
    shortLabel: 'សន្លឹក ៧ (បច្ចេកទេស)',
    badge: 'តារាង ៧',
    title: '7-តារាងបរិក្ខារបច្ចេកទេស និងឧស្សាហកម្ម',
    headers: ['ល.រ (៣)', 'បរិយាយ (៤)', 'ឈ្មោះអ្នកផលិត (៥)', 'ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)', 'តម្លៃ រៀល (៧)', 'ស្ថានភាព (៨)(ក)', 'ទីតាំង (៩)', 'លេខដី (១០)', 'លេខអគារ (១១)'],
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    id: '8',
    shortLabel: 'សន្លឹក ៨ (យានយន្ត)',
    badge: 'តារាង ៨',
    title: '8-តារាងយានយន្ត និងគ្រឿងចក្រ',
    headers: ['ល.រ (៣)', 'តាមប្រភេទ (៤)(ក)', 'បរិយាយ (៥)', 'ថ្ងៃប្រើប្រាស់ (៦)', 'អត្តសញ្ញាណកម្ម (៧)', 'ចរិកលក្ខណៈ (៨)', 'តំលៃ រៀល (៩)', 'ស្ថានភាព (១០)', 'ប្រភព', 'អ្នកប្រើប្រាស់'],
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  {
    id: '9',
    shortLabel: 'សន្លឹក ៩ (សម្ភារៈ)',
    badge: 'តារាង ៩',
    title: '9-តារាងសម្ភារៈ និងសង្ហារិម',
    headers: ['ល.រ (៣)', 'តាមប្រភេទ (៤)(ក)', 'បរិយាយ (៥)', 'ថ្ងៃប្រើប្រាស់ (៦)', 'អត្តសញ្ញាណកម្ម (៧)', 'បរិមាណ (៨)', 'តម្លៃ រៀល (៩)', 'ស្ថានភាព (១០)(ខ)', 'ប្រភព', 'អ្នកប្រើប្រាស់', 'ស្លាកសំគាល់'],
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
];

function getSheetOption(id?: string): SheetOptionDef {
  return SHEET_OPTIONS.find((s) => s.id === id) || SHEET_OPTIONS[4];
}

const PROPERTY_CATEGORIES = [
  'សការិ (សម្ភារៈការិយាល័យ)',
  'សភការិ (សង្ហារិមការិយាល័យ)',
  'សភពវ (សម្ភារៈព័ត៌មានវិទ្យា)',
  'សភបទ (សម្ភារៈបច្ចេកទេស)',
  'គ្រឿងសង្ហារិម (តុ កៅអី ទូ)',
  'ឧបករណ៍ព័ត៌មានវិទ្យា (កុំព្យូទ័រ ម៉ាស៊ីនព្រីន)',
  'ឧបករណ៍អេឡិចត្រូនិក & អគ្គិសនី',
  'ឧបករណ៍ពិសោធន៍វិទ្យាសាស្ត្រ',
  'សម្ភារៈកីឡា & សិល្បៈ',
  'សម្ភារៈផ្សេងៗ',
];

interface PropertyQrUnit {
  item: StatePropertyItem;
  unitIndex: number;
  unitTotal: number;
  unitTag: string;
  sheetMeta: SheetOptionDef;
  payload: string;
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

function buildPropertyQrPayload(item: StatePropertyItem, unitTag?: string, unitIndex?: number, unitTotal?: number): string {
  const sheetMeta = getSheetOption(item.sheetType);
  const tag = unitTag || stripTagRange(item.assetTag);
  const lines = [
    `PROP:${tag}`,
    `សន្លឹក:${sheetMeta.title}`,
    `បរិយាយ:${item.description}`,
    `ប្រភេទ:${item.category}`,
  ];
  if (unitTotal && unitTotal > 1 && unitIndex) {
    lines.push(`លេខរៀង:${unitIndex}/${unitTotal}`);
  }
  lines.push(
    `ផលិត:${item.manufacturer || '-'}`,
    `សំគាល់:${item.modelName || '-'}`,
    `លេខធុន:${item.serialNumber || '-'}`,
    `ថ្ងៃប្រើ:${item.useDate || '-'}`,
    `តម្លៃ:${item.valueRiels}៛`,
    `ស្ថានភាព:${item.condition}`,
    `ប្រភព:${item.source || '-'}`,
    `អ្នកប្រើ:${item.assignedUser || '-'}`
  );
  if (item.roomLocation) {
    lines.push(`ទីតាំង:${item.roomLocation}`);
  }
  return lines.join('\n');
}

function expandItemToQrUnits(item: StatePropertyItem): PropertyQrUnit[] {
  const total = Math.max(1, Math.min(500, Math.floor(Number(item.quantity) || 1)));
  const sheetMeta = getSheetOption(item.sheetType);
  const padLen = total >= 100 ? 3 : 2;
  const baseTag = stripTagRange(item.assetTag);
  const units: PropertyQrUnit[] = [];
  for (let i = 1; i <= total; i++) {
    const unitTag = total > 1 ? `${baseTag}-${String(i).padStart(padLen, '0')}` : baseTag;
    units.push({
      item,
      unitIndex: i,
      unitTotal: total,
      unitTag,
      sheetMeta,
      payload: buildPropertyQrPayload(item, unitTag, i, total),
    });
  }
  return units;
}

function getStickerTotalCount(list: StatePropertyItem[]): number {
  return list.reduce((sum, it) => sum + Math.max(1, Math.min(500, Math.floor(Number(it.quantity) || 1))), 0);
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
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  };
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(cleanup, 15000);
  win.focus();
  win.print();
}

export function StatePropertyView({
  user,
  orgInfo,
  staffList,
  stampUrl,
  onPreviewPropQrForm,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: Props) {
  const { notify, confirmAction } = useUi();
  const canEdit = isLeadershipOrAdmin(user) || hasGrantedTab(user, 'stateproperty');
  const [items, setItems] = useState<StatePropertyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters
  const [searchQ, setSearchQ] = useState('');
  const [filterSheet, setFilterSheet] = useState<'ALL' | PropSheetId>('ALL');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [viewMode, setViewMode] = useState<'book' | 'qr'>(() =>
    externalSubTab === 'qr' ? 'qr' : 'book'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur > 0 && (externalSubTab === 'book' || externalSubTab === 'qr')) {
      setViewMode(externalSubTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(viewMode);
  }, [viewMode, onSubTabChange]);
  const [bookTargetSheetId, setBookTargetSheetId] = useState<number>(1);
  const [bookVersion, setBookVersion] = useState<number>(0);

  const openOfficialBookSheet = useCallback((sheetType?: PropSheetId) => {
    const map: Record<PropSheetId, number> = {
      '5': 4,
      '6': 5,
      '7': 6,
      '8': 7,
      '9': 8,
    };
    setBookTargetSheetId(sheetType ? map[sheetType] || 8 : 1);
    setBookVersion((v) => v + 1);
    setQrModalItem(null);
    setViewMode('book');
    setShowLauncher(false);
  }, []);
  const [filterCondition, setFilterCondition] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Add/Edit modal (Sheet-aware 5, 6, 7, 8, 9)
  const [formOpen, setFormOpen] = useState(false);
  const [selectedSheetId, setSelectedSheetId] = useState<PropSheetId>('9');
  const [editingItemId, setEditingItemId] = useState<string>('');
  const [sheetForm, setSheetForm] = useState<Record<string, string | boolean>>({});
  const [formAssetTag, setFormAssetTag] = useState('');
  const [formQty, setFormQty] = useState(1);
  const [formRoomLocation, setFormRoomLocation] = useState('');
  const [formSyncToBook, setFormSyncToBook] = useState(true);
  const [printingQr, setPrintingQr] = useState(false);

  // Multi-Unit QR preview modal
  const [qrModalItem, setQrModalItem] = useState<StatePropertyItem | null>(null);
  const [qrModalUnits, setQrModalUnits] = useState<Array<PropertyQrUnit & { qrUrl: string }>>([]);
  const [qrModalLoading, setQrModalLoading] = useState(false);

  // QR Scanner modal
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedItem, setScannedItem] = useState<StatePropertyItem | null>(null);
  const [scannedUnitLabel, setScannedUnitLabel] = useState('');
  const [manualScanInput, setManualScanInput] = useState('');
  const scannerRef = useRef<Html5Qrcode | null>(null);

  // Finance Purchased Equipment Import modal
  interface FinanceImportCandidate {
    sourceKey: string;
    sourceType: 'PROCUREMENT' | 'LEDGER';
    description: string;
    specification: string;
    quantity: number;
    valueRiels: number;
    useDate: string;
    supplier: string;
    requester: string;
    accountCode: string;
    quarter: string;
    alreadyImported: boolean;
  }
  const [finImportOpen, setFinImportOpen] = useState(false);
  const [finImportLoading, setFinImportLoading] = useState(false);
  const [finImportSaving, setFinImportSaving] = useState(false);
  const [finShowLedger, setFinShowLedger] = useState(false);
  const [finTargetSheet, setFinTargetSheet] = useState<'9' | '7'>('9');
  const [finCandidates, setFinCandidates] = useState<FinanceImportCandidate[]>([]);
  const [finSelectedKeys, setFinSelectedKeys] = useState<Set<string>>(new Set());

  const openFinanceImportModal = useCallback(async () => {
    setFinImportOpen(true);
    setFinImportLoading(true);
    try {
      const res = await apiGet<{ success: boolean; data?: SchoolFinanceData | null }>('/api/finance');
      const fin = res.data;
      const existingNotesAndKeys = new Set(
        items.map((it) => `${it.description.trim().toLowerCase()}__${Number(it.valueRiels) || 0}`)
      );
      const isKeyAlreadyImported = (sourceKey: string, desc: string, val: number) =>
        items.some((it) => (it.note && it.note.includes(sourceKey)) || existingNotesAndKeys.has(`${desc.trim().toLowerCase()}__${val}`));

      const built: FinanceImportCandidate[] = [];
      if (fin && Array.isArray(fin.procurementItems)) {
        fin.procurementItems
          .filter((p) => p.status === 'PURCHASED' && String(p.itemName || '').trim())
          .forEach((p) => {
            const sourceKey = `FIN-PROC:${p.id}`;
            const qty = Math.max(1, Math.floor(Number(p.quantity) || 1));
            const val = Math.max(0, Number(p.totalRiels) || (Number(p.unitPriceRiels) || 0) * qty);
            const desc = String(p.itemName || '').trim();
            built.push({
              sourceKey,
              sourceType: 'PROCUREMENT',
              description: desc,
              specification: String(p.specification || '').trim(),
              quantity: qty,
              valueRiels: val,
              useDate: getTodayYMDLocal(),
              supplier: String(p.supplierName || '').trim(),
              requester: String(p.requesterName || '').trim(),
              accountCode: String(p.accountCode || '').trim(),
              quarter: p.quarter || '',
              alreadyImported: isKeyAlreadyImported(sourceKey, desc, val),
            });
          });
      }

      if (fin && Array.isArray(fin.ledgerEntries)) {
        fin.ledgerEntries
          .filter((l) => Number(l.expenseRiels) > 0 && String(l.description || '').trim())
          .forEach((l) => {
            const sourceKey = `FIN-LED:${l.id}`;
            const val = Math.max(0, Number(l.expenseRiels) || 0);
            const desc = String(l.description || '').trim();
            built.push({
              sourceKey,
              sourceType: 'LEDGER',
              description: desc,
              specification: String(l.invoiceRef ? `វិក្កយបត្រ ${l.invoiceRef}` : l.note || '').trim(),
              quantity: 1,
              valueRiels: val,
              useDate: String(l.entryDate || getTodayYMDLocal()).slice(0, 10),
              supplier: String(l.counterparty || '').trim(),
              requester: String(l.createdBy || '').trim(),
              accountCode: String(l.accountCode || '').trim(),
              quarter: l.quarter || '',
              alreadyImported: isKeyAlreadyImported(sourceKey, desc, val),
            });
          });
      }

      setFinCandidates(built);
      const autoSelected = new Set(
        built
          .filter((c) => c.sourceType === 'PROCUREMENT' && !c.alreadyImported)
          .map((c) => c.sourceKey)
      );
      setFinSelectedKeys(autoSelected);
    } catch {
      notify('មិនអាចទាញទិន្នន័យពីផ្នែកគណនេយ្យ និងហិរញ្ញវត្ថុបានទេ!', 'error');
      setFinCandidates([]);
      setFinSelectedKeys(new Set());
    } finally {
      setFinImportLoading(false);
    }
  }, [items, notify]);

  const handleImportSelectedFromFinance = async () => {
    if (!canEdit) {
      notify('មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចទាញចូលបញ្ជីទ្រព្យសម្បត្តិរដ្ឋបាន!', 'warning');
      return;
    }
    const chosen = finCandidates.filter((c) => finSelectedKeys.has(c.sourceKey));
    if (chosen.length === 0) {
      notify('សូមធីកជ្រើសរើសសម្ភារៈយ៉ាងតិច ១ មុខជាមុនសិន!', 'warning');
      return;
    }

    setFinImportSaving(true);
    try {
      const year = new Date().getFullYear();
      const baseCount = items.length;
      const targetSheet = finTargetSheet;

      const newPropItems: StatePropertyItem[] = chosen.map((c, idx) => {
        const tag = `SRN-S${targetSheet}-${year}-${String(baseCount + idx + 1).padStart(4, '0')}`;
        const category = targetSheet === '7' ? 'សភបទ (សម្ភារៈបច្ចេកទេស)' : 'សភការិ (សង្ហារិមការិយាល័យ)';
        const sheetExtra: Record<string, string | boolean> =
          targetSheet === '7'
            ? {
                c2: c.description,
                c3: c.supplier,
                c4: c.useDate || getTodayYMDLocal(),
                c5: String(c.valueRiels),
                c6: 'ល្អ',
                c7: orgInfo.orgName || '',
                c8: '១',
                c9: '១',
              }
            : {
                c2: category,
                c3: c.description,
                c4: c.useDate || getTodayYMDLocal(),
                c5: c.supplier,
                c6: c.specification,
                c7: c.accountCode || '',
                c8: String(c.quantity),
                c9: String(c.valueRiels),
                c10: 'ល្អ',
                c11: 'ថវិការដ្ឋ (ទិញពីហិរញ្ញវត្ថុ)',
                c12: c.requester,
                c13: tag,
              };
        return {
          id: `PROP-FIN-${Date.now()}-${idx}`,
          assetTag: tag,
          sheetType: targetSheet,
          category,
          description: c.description,
          useDate: c.useDate || getTodayYMDLocal(),
          manufacturer: c.supplier,
          modelName: c.specification,
          serialNumber: c.accountCode || '',
          quantity: c.quantity,
          valueRiels: c.valueRiels,
          condition: 'ល្អ',
          source: 'ថវិការដ្ឋ (ទិញពីហិរញ្ញវត្ថុ)',
          assignedUser: c.requester,
          roomLocation: orgInfo.orgName || '',
          note: `${c.sourceKey}${c.quarter ? ` (${c.quarter})` : ''}`,
          sheetExtra,
        };
      });

      const mergedItems = [...newPropItems, ...items];
      const saveRes = await apiPost<{ success: boolean; items?: StatePropertyItem[]; message?: string }>(
        '/api/state-properties/save',
        {
          isAdmin: user.isAdmin,
          isLeader: canEdit,
          items: mergedItems,
        }
      );
      if (!saveRes.success) {
        notify(saveRes.message || 'មិនអាចរក្សាទុកទិន្នន័យទ្រព្យសម្បត្តិរដ្ឋបានទេ!', 'error');
        return;
      }
      if (Array.isArray(saveRes.items)) {
        setItems(saveRes.items);
      } else {
        setItems(mergedItems);
      }

      // Also sync imported rows into Official MoEYS Book (tables.s8 or tables.s6)
      try {
        const bookRes = await apiGet<{ success: boolean; book?: StatePropertyBookData | null }>(
          '/api/state-properties/book'
        );
        const curBook: StatePropertyBookData | null = bookRes.success && bookRes.book ? bookRes.book : null;
        if (curBook) {
          const tblKey = targetSheet === '7' ? 's6' : 's8';
          const existingRows = (curBook.tables?.[tblKey] || []).filter((r) =>
            targetSheet === '7' ? String(r.c2 || '').trim() : String(r.c3 || '').trim()
          );
          const appendedRows = newPropItems.map((it, idx) => {
            const rowNum = toKhmerNum(existingRows.length + idx + 1);
            if (targetSheet === '7') {
              return {
                c1: rowNum,
                c2: it.description,
                c3: it.manufacturer,
                c4: it.useDate,
                c5: String(it.valueRiels),
                c6: it.condition,
                c7: it.roomLocation || '',
                c8: '១',
                c9: '១',
              };
            }
            return {
              _propId: it.id,
              c1: rowNum,
              c2: it.category,
              c3: it.description,
              c4: it.useDate,
              c5: it.manufacturer,
              c6: it.modelName,
              c7: it.serialNumber,
              c8: String(it.quantity),
              c9: String(it.valueRiels),
              c10: it.condition,
              c11: it.source,
              c12: it.assignedUser,
              c13: it.assetTag,
            };
          });
          const nextBook: StatePropertyBookData = {
            ...curBook,
            tables: {
              ...curBook.tables,
              [tblKey]: [...existingRows, ...appendedRows],
            },
          };
          try {
            localStorage.setItem('moeys_school_inventory_v1', JSON.stringify(nextBook));
          } catch {
            // ignore storage error
          }
          await apiPost('/api/state-properties/book/save', {
            isAdmin: user.isAdmin,
            isLeader: canEdit,
            updatedBy: user.nameKh,
            book: nextBook,
          });
        }
      } catch {
        // Book sync is best-effort alongside main registry save
      }

      setBookTargetSheetId(targetSheet === '7' ? 6 : 8);
      setBookVersion((v) => v + 1);
      setFinImportOpen(false);
      notify(
        `បានទាញសម្ភារៈទិញរួចពីហិរញ្ញវត្ថុ ចំនួន ${toKhmerNum(chosen.length)} មុខ ចូលបញ្ជីទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!`,
        'success'
      );
    } finally {
      setFinImportSaving(false);
    }
  };

  const loadProperties = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{ success: boolean; items?: StatePropertyItem[] }>('/api/state-properties');
      if (res.success && Array.isArray(res.items)) {
        setItems(res.items);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProperties();
  }, [loadProperties]);

  useEffect(() => {
    if (!qrModalItem) {
      setQrModalUnits([]);
      setQrModalLoading(false);
      return;
    }
    let cancelled = false;
    setQrModalLoading(true);
    const allUnits = expandItemToQrUnits(qrModalItem);
    const previewUnits = allUnits.slice(0, 60);
    Promise.all(
      previewUnits.map(async (u) => ({
        ...u,
        qrUrl: await makeQrDataUrl(u.payload),
      }))
    ).then((built) => {
      if (!cancelled) {
        setQrModalUnits(built);
        setQrModalLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [qrModalItem]);

  const stopScanner = useCallback(async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        await inst.stop();
      } catch {
        // ignore
      }
      try {
        inst.clear();
      } catch {
        // ignore
      }
    }
  }, []);

  const lookupScannedAsset = useCallback(
    (raw: string) => {
      const text = String(raw || '').trim();
      const firstLine = text.split('\n')[0] || text;
      const rawTag = firstLine.replace(/^PROP:/i, '').trim();
      const tagLower = rawTag.toLowerCase();
      const baseTagLower = tagLower.replace(/-\d{2,3}$/, '');
      const found = items.find((it) => {
        const itTag = it.assetTag.toLowerCase();
        return (
          itTag === tagLower ||
          itTag === baseTagLower ||
          it.serialNumber.toLowerCase() === tagLower ||
          it.id.toLowerCase() === tagLower ||
          text.toLowerCase().includes(itTag)
        );
      });
      if (found) {
        setScannedItem(found);
        const unitMatch = rawTag.match(/-(\d{2,3})$/);
        const unitInfo =
          unitMatch && found.quantity > 1
            ? `${rawTag} (គ្រឿងទី ${toKhmerNum(Number(unitMatch[1]))} / ${toKhmerNum(found.quantity)})`
            : found.assetTag;
        setScannedUnitLabel(unitInfo);
        notify(`រកឃើញសម្ភារៈ៖ ${found.description} (${unitInfo})`, 'success');
      } else {
        setScannedUnitLabel('');
        notify(`រកមិនឃើញសម្ភារៈសម្រាប់កូដ «${rawTag}» ទេ!`, 'warning');
      }
    },
    [items, notify]
  );

  useEffect(() => {
    if (!scannerOpen) {
      void stopScanner();
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const el = document.getElementById('state-prop-qr-reader');
        if (!el || cancelled) return;
        const qr = new Html5Qrcode('state-prop-qr-reader');
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            lookupScannedAsset(decodedText);
          },
          () => {}
        );
      } catch {
        // user can still use manual lookup
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void stopScanner();
    };
  }, [scannerOpen, stopScanner, lookupScannedAsset]);

  const makeDefaultSheetForm = useCallback(
    (sheetId: PropSheetId): Record<string, string | boolean> => {
      const today = getTodayYMDLocal();
      const prov = (orgInfo.province || '').replace(/^ខេត្ត\s*/, '').trim();
      const dist = (orgInfo.district || '').replace(/^ស្រុក\s*/, '').trim();
      const school = (orgInfo.orgName || '').trim();
      if (sheetId === '5') {
        return {
          s4_province: prov,
          s4_type: 'រប',
          s4_district: dist,
          s4_school: school,
          s4_bldg_count: '១',
          s4_loc_prov: prov,
          s4_loc_dist: dist,
          s4_loc_addr: '',
          s4_length: '',
          s4_width: '',
          s4_area: '',
          s4_origin: 'ទ្រព្យសម្បត្តិរដ្ឋ',
          s4_start_date: today,
          s4_value: '0',
          s4_cadastral_no: '',
          s4_vacant: '',
          s4_border_north: '',
          s4_border_south: '',
          s4_border_east: '',
          s4_border_west: '',
          s4_use_urban_built: true,
          s4_use_urban_unbuilt: false,
          s4_use_rural_agri: false,
          s4_fence_yes: true,
          s4_fence_no: false,
          s4_flood_yes: false,
          s4_flood_no: true,
          s4_road_yes: true,
          s4_road_no: false,
          s4_water_yes: true,
          s4_water_no: false,
          s4_elec_yes: true,
          s4_elec_no: false,
          s4_lease_purpose: '',
          s4_lease_name: '',
          s4_lease_duration: '',
          s4_lease_date: '',
          s4_lease_price: '',
          s4_other_info: '',
        };
      }
      if (sheetId === '6') {
        return {
          s5_province: prov,
          s5_type: 'រប',
          s5_district: dist,
          s5_school: school,
          s5_land_no: '១',
          s5_bldg_no1: '១',
          s5_bldg_no2: '១',
          s5_loc_prov: prov,
          s5_loc_dist: dist,
          s5_loc_addr: '',
          s5_width: '',
          s5_length: '',
          s5_area: '',
          s5_total_value: '0',
          s5_cadastral: '',
          s5_build_start: '',
          s5_build_end: '',
          s5_use_date: String(new Date().getFullYear()),
          s5_floors: '១',
          s5_floor_desc: '',
          s5_budget_source: 'ថវិការដ្ឋ',
          s5_rooms: '',
          s5_use_office: false,
          s5_use_tech: true,
          s5_use_res: false,
          s5_mat_stone: true,
          s5_mat_wood: false,
          s5_mat_mix: false,
          s5_water_yes: true,
          s5_water_no: false,
          s5_phone_yes: false,
          s5_phone_no: true,
          s5_elec_yes: true,
          s5_elec_no: false,
          s5_cond_wall_good: true,
          s5_cond_wall_med: false,
          s5_cond_wall_poor: false,
          s5_cond_roof_good: true,
          s5_cond_roof_med: false,
          s5_cond_roof_poor: false,
          s5_cond_int_good: true,
          s5_cond_int_med: false,
          s5_cond_int_poor: false,
        };
      }
      if (sheetId === '7') {
        return {
          c2: '',
          c3: '',
          c4: today,
          c5: '0',
          c6: 'ល្អ',
          c7: school,
          c8: '១',
          c9: '១',
        };
      }
      if (sheetId === '8') {
        return {
          c2: 'រដជ',
          c3: '',
          c4: today,
          id_maker: '',
          id_model: '',
          ch_year: String(new Date().getFullYear()),
          ch_hp: '',
          ch_chassis: '',
          ch_engine: '',
          ch_plate: '',
          ch_other: '',
          c7: '0',
          c8: 'ល្អ',
          c9: 'ថវិការដ្ឋ',
          c10: '',
        };
      }
      return {
        c2: 'សភការិ',
        c3: '',
        c4: today,
        c5: '',
        c6: '',
        c7: '',
        c8: '1',
        c9: '0',
        c10: 'ល្អ',
        c11: 'ថវិការដ្ឋ',
        c12: '',
      };
    },
    [orgInfo]
  );

  const makeDefaultTagForSheet = useCallback(
    (sheetId: PropSheetId) => {
      const nextNum = String(items.length + 1).padStart(4, '0');
      return `SRN-S${sheetId}-${new Date().getFullYear()}-${nextNum}`;
    },
    [items.length]
  );

  const openAddForm = () => {
    const initSheet: PropSheetId = filterSheet !== 'ALL' ? filterSheet : '9';
    setEditingItemId('');
    setSelectedSheetId(initSheet);
    setSheetForm(makeDefaultSheetForm(initSheet));
    setFormAssetTag(makeDefaultTagForSheet(initSheet));
    setFormQty(1);
    setFormRoomLocation('');
    setFormSyncToBook(true);
    setFormOpen(true);
  };

  const handleSwitchSheetInModal = (nextSheet: PropSheetId) => {
    setSelectedSheetId(nextSheet);
    if (!editingItemId) {
      setSheetForm(makeDefaultSheetForm(nextSheet));
      setFormAssetTag(makeDefaultTagForSheet(nextSheet));
      setFormQty(1);
    }
  };

  const openEditForm = (item: StatePropertyItem) => {
    const st: PropSheetId = item.sheetType || '9';
    setEditingItemId(item.id);
    setSelectedSheetId(st);
    setFormAssetTag(stripTagRange(item.assetTag));
    setFormQty(Math.max(1, Number(item.quantity) || 1));
    setFormRoomLocation(item.roomLocation || '');
    setFormSyncToBook(true);
    const base = makeDefaultSheetForm(st);
    if (item.sheetExtra && Object.keys(item.sheetExtra).length > 0) {
      const ex = item.sheetExtra;
      if (st === '5') {
        setSheetForm({
          ...base,
          ...ex,
          s4_cadastral_no: String(ex.s4_cadastral_no || ex.s4_title_no || item.serialNumber || ''),
          s4_start_date: String(ex.s4_start_date || ex.s4_acq_date || item.useDate || ''),
          s4_loc_addr: String(ex.s4_loc_addr || [ex.s4_loc_village, ex.s4_loc_commune].filter(Boolean).join(', ') || item.roomLocation || ''),
          s4_border_east: String(ex.s4_border_east || ex.s4_border_e || ''),
          s4_border_west: String(ex.s4_border_west || ex.s4_border_w || ''),
          s4_border_north: String(ex.s4_border_north || ex.s4_border_n || ''),
          s4_border_south: String(ex.s4_border_south || ex.s4_border_s || ''),
          s4_other_info: String(ex.s4_other_info || ex.s4_issue || ''),
          s4_value: String(ex.s4_value ?? item.valueRiels ?? 0),
        });
      } else if (st === '6') {
        setSheetForm({
          ...base,
          ...ex,
          s5_loc_addr: String(ex.s5_loc_addr || ex.s5_address || item.description || item.roomLocation || ''),
          s5_total_value: String(ex.s5_total_value || ex.s5_cost || item.valueRiels || 0),
          s5_use_date: String(ex.s5_use_date || ex.s5_year_built || item.useDate || ''),
          s5_cadastral: String(ex.s5_cadastral || item.serialNumber || ''),
          s5_mat_stone: Boolean(ex.s5_mat_stone ?? ex.s5_struct_concrete),
          s5_mat_wood: Boolean(ex.s5_mat_wood ?? ex.s5_struct_wood),
          s5_mat_mix: Boolean(ex.s5_mat_mix ?? ex.s5_struct_steel),
        });
      } else {
        setSheetForm({ ...base, ...ex });
      }
    } else if (st === '5') {
      setSheetForm({
        ...base,
        s4_loc_addr: item.roomLocation || item.description || '',
        s4_start_date: item.useDate || '',
        s4_cadastral_no: item.serialNumber || '',
        s4_value: String(item.valueRiels || 0),
        s4_origin: item.source || 'ទ្រព្យសម្បត្តិរដ្ឋ',
      });
    } else if (st === '6') {
      setSheetForm({
        ...base,
        s5_loc_addr: item.roomLocation || item.description || '',
        s5_use_date: item.useDate || '',
        s5_cadastral: item.serialNumber || '',
        s5_total_value: String(item.valueRiels || 0),
      });
    } else if (st === '7') {
      setSheetForm({
        ...base,
        c2: item.description,
        c3: item.manufacturer,
        c4: item.useDate,
        c5: String(item.valueRiels || 0),
        c6: item.condition,
        c7: item.roomLocation || '',
      });
    } else if (st === '8') {
      setSheetForm({
        ...base,
        c3: item.description,
        c4: item.useDate,
        id_maker: item.manufacturer,
        id_model: item.modelName,
        c7: String(item.valueRiels || 0),
        c8: item.condition,
        c9: item.source,
        c10: item.assignedUser,
      });
    } else {
      setSheetForm({
        ...base,
        c2: item.category,
        c3: item.description,
        c4: item.useDate,
        c5: item.manufacturer,
        c6: item.modelName,
        c7: item.serialNumber,
        c8: String(item.quantity || 1),
        c9: String(item.valueRiels || 0),
        c10: item.condition,
        c11: item.source,
        c12: item.assignedUser,
      });
    }
    setFormOpen(true);
  };

  const setSf = (key: string, val: string | boolean) => {
    setSheetForm((prev) => {
      const next = { ...prev, [key]: val };
      // Auto-calculate area for Sheet 5 & Sheet 6
      if (selectedSheetId === '5' && (key === 's4_length' || key === 's4_width')) {
        const l = parseKhNumber(String(next.s4_length || ''));
        const w = parseKhNumber(String(next.s4_width || ''));
        if (l > 0 && w > 0) next.s4_area = String(Math.round(l * w * 100) / 100);
      }
      if (selectedSheetId === '6' && (key === 's5_length' || key === 's5_width')) {
        const l = parseKhNumber(String(next.s5_length || ''));
        const w = parseKhNumber(String(next.s5_width || ''));
        if (l > 0 && w > 0) next.s5_area = String(Math.round(l * w * 100) / 100);
      }
      return next;
    });
  };

  const saveSheetEntry = async (openQrAfterSave: boolean) => {
    if (selectedSheetId === '7' && !String(sheetForm.c2 || '').trim()) {
      notify('សូមបញ្ចូលបរិយាយ (៤) ជាមុនសិន!', 'warning');
      return;
    }
    if ((selectedSheetId === '8' || selectedSheetId === '9') && !String(sheetForm.c3 || '').trim()) {
      notify('សូមបញ្ចូលបរិយាយ (៥) ជាមុនសិន!', 'warning');
      return;
    }
    if (!formAssetTag.trim()) {
      notify('សូមបញ្ចូលស្លាកសំគាល់ QR!', 'warning');
      return;
    }

    const safeQty = Math.max(1, Math.min(500, Math.floor(Number(formQty) || 1)));
    const cleanAssetTag = stripTagRange(formAssetTag) || makeDefaultTagForSheet(selectedSheetId);
    setSaving(true);
    try {
      const payloadData = { ...sheetForm };
      if (selectedSheetId === '9') {
        payloadData.c8 = String(safeQty);
        payloadData.c13 = cleanAssetTag;
      }
      const res = await apiPost<{
        success: boolean;
        item?: StatePropertyItem;
        items?: StatePropertyItem[];
        message?: string;
      }>('/api/state-properties/create-for-sheet', {
        isAdmin: user.isAdmin,
        isLeader: canEdit,
        actorName: user.nameKh,
        sheetId: selectedSheetId,
        editId: editingItemId || undefined,
        quantity: safeQty,
        assetTag: cleanAssetTag,
        roomLocation: formRoomLocation.trim(),
        syncToBook: formSyncToBook,
        data: payloadData,
      });
      if (res.success) {
        if (Array.isArray(res.items)) setItems(res.items);
        if (formSyncToBook) {
          const map: Record<PropSheetId, number> = { '5': 4, '6': 5, '7': 6, '8': 7, '9': 8 };
          setBookTargetSheetId(map[selectedSheetId] || 8);
          setBookVersion((v) => v + 1);
        }
        setFormOpen(false);
        notify(
          res.message ||
            `បានបំពេញចូលតារាងទី ${toKhmerNum(selectedSheetId)} និងបង្កើត QR ចំនួន ${toKhmerNum(safeQty)} សន្លឹកជោគជ័យ!`,
          'success'
        );
        if (openQrAfterSave && res.item) {
          setQrModalItem(res.item);
        }
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSheetEntry(false);
  };

  const handleDeleteItem = async (item: StatePropertyItem) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុប «${item.description}» (${item.assetTag}) មែនទេ?`,
      'លុបសម្ភារៈទ្រព្យសម្បត្តិរដ្ឋ',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; items?: StatePropertyItem[]; message?: string }>(
      `/api/state-properties/${encodeURIComponent(item.id)}?isAdmin=${user.isAdmin}&isLeader=${canEdit}`
    );
    if (res.success) {
      if (Array.isArray(res.items)) setItems(res.items);
      notify(res.message || 'បានលុបជោគជ័យ!', 'success');
    } else {
      notify(res.message || 'មិនអាចលុបបានទេ!', 'error');
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return items.filter((it) => {
      const itemSheet: PropSheetId = it.sheetType || '9';
      if (filterSheet !== 'ALL' && itemSheet !== filterSheet) return false;
      if (filterCategory !== 'ALL' && it.category !== filterCategory) return false;
      if (filterCondition !== 'ALL' && it.condition !== filterCondition) return false;
      if (!q) return true;
      return [
        it.assetTag,
        it.category,
        it.description,
        it.manufacturer,
        it.modelName,
        it.serialNumber,
        it.source,
        it.assignedUser,
        it.roomLocation || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [items, searchQ, filterSheet, filterCategory, filterCondition]);

  const kpi = useMemo(() => {
    let totalQty = 0;
    let totalValue = 0;
    let goodCount = 0;
    let brokenCount = 0;
    items.forEach((it) => {
      totalQty += Number(it.quantity) || 0;
      totalValue += (Number(it.valueRiels) || 0) * (Number(it.quantity) || 1);
      if (it.condition === 'ល្អ') goodCount++;
      if (it.condition === 'ខូច') brokenCount++;
    });
    return { totalItems: items.length, totalQty, totalValue, goodCount, brokenCount };
  }, [items]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const targetPrintItems = useMemo(
    () => (selectedIds.size > 0 ? items.filter((i) => selectedIds.has(i.id)) : filteredItems),
    [selectedIds, items, filteredItems]
  );

  const totalStickersToPrint = useMemo(() => getStickerTotalCount(targetPrintItems), [targetPrintItems]);

  const handlePrintQrStickers = async (targetList: StatePropertyItem[]) => {
    if (targetList.length === 0) {
      notify('សូមជ្រើសរើសសម្ភារៈយ៉ាងតិច ១ ដើម្បីបោះពុម្ពស្លាក QR!', 'warning');
      return;
    }
    const allUnits = targetList.flatMap((it) => expandItemToQrUnits(it));
    setPrintingQr(true);
    try {
      const cards: string[] = [];
      for (const u of allUnits) {
        const it = u.item;
        const qr = await makeQrDataUrl(u.payload);
        const unitCounter = u.unitTotal > 1 ? `គ្រឿងទី ${toKhmerNum(u.unitIndex)}/${toKhmerNum(u.unitTotal)}` : '១/១';
        cards.push(`
          <div class="qr-sticker">
            <div class="st-top">
              <span>${escapeHtml(orgInfo.orgName)} • ${escapeHtml(u.sheetMeta.badge)}</span>
              <span class="st-count">${escapeHtml(unitCounter)}</span>
            </div>
            <div class="st-body">
              <img src="${qr}" alt="QR" class="st-qr" />
              <div class="st-meta">
                <div class="st-tag">${escapeHtml(u.unitTag)}</div>
                <div class="st-name">${escapeHtml(it.description)}</div>
                <div class="st-sub">ផលិត/សម្គាល់៖ ${escapeHtml(it.manufacturer || '-')} · ${escapeHtml(it.modelName || '-')}</div>
                <div class="st-sub">លេខធុន/លេខកូដ៖ ${escapeHtml(it.serialNumber || '-')}</div>
                <div class="st-sub">ថ្ងៃប្រើ៖ ${escapeHtml(it.useDate || '-')} · ${escapeHtml(it.condition)}</div>
                <div class="st-sub">អ្នកប្រើ/ទីតាំង៖ ${escapeHtml(it.assignedUser || it.roomLocation || '-')}</div>
              </div>
            </div>
          </div>
        `);
      }

      const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
        <title>បោះពុម្ពស្លាក QR ទ្រព្យសម្បត្តិរដ្ឋ (${allUnits.length} សន្លឹក)</title>
        <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
        <style>
          @page { size: A4 portrait; margin: 8mm; }
          * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          body { margin: 0; font-family: 'Khmer OS Siemreap', 'Siemreap', serif; }
          .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3.5mm; }
          .qr-sticker { border: 1.5px solid #1e3a8a; border-radius: 3mm; overflow: hidden; break-inside: avoid; page-break-inside: avoid; background: #fff; }
          .st-top { background: #1e3a8a; color: #fff; font-size: 8px; font-weight: 700; padding: 1.5mm 2.5mm; display: flex; justify-content: space-between; align-items: center; gap: 4px; }
          .st-count { background: #fff; color: #1e3a8a; padding: 0.5px 4px; border-radius: 3px; font-size: 7.5px; font-weight: 800; white-space: nowrap; }
          .st-body { display: flex; align-items: center; gap: 2.5mm; padding: 2mm; }
          .st-qr { width: 24mm; height: 24mm; flex-shrink: 0; border: 1px solid #e2e8f0; padding: 0.5mm; }
          .st-meta { min-width: 0; flex: 1; }
          .st-tag { font-family: monospace; font-size: 9.5px; font-weight: 800; color: #1d4ed8; word-break: break-all; }
          .st-name { font-size: 9px; font-weight: 800; color: #0f172a; margin: 1px 0; }
          .st-sub { font-size: 7.2px; color: #334155; line-height: 1.35; }
        </style></head><body><div class="grid">${cards.join('')}</div></body></html>`;
      await printHtmlViaIframe(htmlDoc);
      notify(`បានរៀបចំបោះពុម្ពស្លាក QR ចំនួន ${toKhmerNum(allUnits.length)} សន្លឹកតាមបរិមាណសម្ភារៈ!`, 'success');
    } finally {
      setPrintingQr(false);
    }
  };

  const handlePrintOfficialTable = async () => {
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const rowsHtml = filteredItems
      .map(
        (it, idx) => `
      <tr>
        <td style="text-align:center;">${toKhmerNum(idx + 1)}</td>
        <td>${escapeHtml(it.category)}</td>
        <td>${escapeHtml(it.description)}</td>
        <td style="text-align:center;">${escapeHtml(it.useDate)}</td>
        <td>${escapeHtml(it.manufacturer)}</td>
        <td>${escapeHtml(it.modelName)}</td>
        <td>${escapeHtml(it.serialNumber)}</td>
        <td style="text-align:center;">${toKhmerNum(it.quantity)}</td>
        <td style="text-align:right;">${toKhmerNum(it.valueRiels.toLocaleString())}</td>
        <td style="text-align:center;">${escapeHtml(it.condition)}</td>
        <td>${escapeHtml(it.source)}</td>
        <td>${escapeHtml(it.assignedUser)}</td>
        <td style="text-align:center;font-family:monospace;">${escapeHtml(it.assetTag)}</td>
      </tr>`
      )
      .join('');

    const htmlDoc = `<!DOCTYPE html><html lang="km"><head><meta charset="utf-8" />
      <title>បញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</title>
      <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4 landscape; margin: 10mm; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; color: #0f172a; margin: 0; font-size: 10px; }
        .top-grid { display: flex; justify-content: space-between; margin-bottom: 10px; }
        .center-head { text-align: center; font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
        h2 { text-align: center; font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; font-size: 13px; margin: 6px 0 10px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #0f172a; padding: 4px 5px; vertical-align: middle; }
        th { background: #f1f5f9; font-weight: 700; text-align: center; }
        .sig-row { display: flex; justify-content: space-between; margin-top: 18px; text-align: center; }
        .sig-box { width: 30%; }
      </style></head><body>
        <div class="top-grid">
          <div>
            <div>${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
            <div><strong>${escapeHtml(orgInfo.orgName)}</strong></div>
          </div>
          <div class="center-head">
            <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
            <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
          </div>
        </div>
        <h2>តារាងបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋ</h2>
        <table>
          <thead>
            <tr>
              <th rowspan="2">ល.រ<br/>(៣)</th>
              <th rowspan="2">តាមប្រភេទ<br/>(៤)(ក)</th>
              <th rowspan="2">បរិយាយ<br/>(៥)</th>
              <th rowspan="2">ថ្ងៃខែឆ្នាំ<br/>ប្រើប្រាស់ (៦)</th>
              <th colspan="3">អត្តសញ្ញាណកម្ម (៧)</th>
              <th rowspan="2">បរិមាណ<br/>(៨)</th>
              <th rowspan="2">តម្លៃ<br/>(រៀល) (៩)</th>
              <th rowspan="2">ស្ថានភាព<br/>(១០)(ខ)</th>
              <th rowspan="2">ប្រភព</th>
              <th rowspan="2">អ្នកប្រើប្រាស់</th>
              <th rowspan="2">ស្លាកសំគាល់<br/>លើសម្ភារៈ</th>
            </tr>
            <tr>
              <th>ឈ្មោះអ្នកផលិត</th>
              <th>ឈ្មោះសំគាល់</th>
              <th>លេខតាមធុន</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div class="sig-row">
          <div class="sig-box">
            <div>បានឃើញ និងឯកភាព</div>
            <div style="font-weight:700;margin-top:4px;">នាយកសាលា</div>
          </div>
          <div class="sig-box">
            <div>${escapeHtml(dt.lunarLine || '')}</div>
            <div>${escapeHtml(dt.solarLine || '')}</div>
            <div style="font-weight:700;margin-top:4px;">អ្នកគ្រប់គ្រងទ្រព្យសម្បត្តិរដ្ឋ</div>
          </div>
        </div>
      </body></html>`;
    await printHtmlViaIframe(htmlDoc);
  };

  const handleExportExcel = () => {
    const rows = filteredItems.map((it, idx) => ({
      'ល.រ (៣)': idx + 1,
      'តាមប្រភេទ (៤)(ក)': it.category,
      'បរិយាយ (៥)': it.description,
      'ថ្ងៃខែឆ្នាំ ប្រើប្រាស់ (៦)': it.useDate,
      'ឈ្មោះអ្នកផលិត (៧)': it.manufacturer,
      'ឈ្មោះសំគាល់ (៧)': it.modelName,
      'លេខតាមធុន (៧)': it.serialNumber,
      'បរិមាណ (៨)': it.quantity,
      'តម្លៃ (រៀល) (៩)': it.valueRiels,
      'ស្ថានភាព (១០)(ខ)': it.condition,
      'ប្រភព': it.source,
      'អ្នកប្រើប្រាស់': it.assignedUser,
      'ស្លាកសំគាល់លើសម្ភារៈ': it.assetTag,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'StateProperty');
    XLSX.writeFile(wb, `state_property_inventory_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយកឯកសារ Excel បញ្ជីទ្រព្យសម្បត្តិរដ្ឋជោគជ័យ!', 'success');
    if (canEdit) {
      void confirmClearModuleAfterExport({
        moduleKey: 'state_property',
        moduleLabel: 'ទ្រព្យសម្បត្តិរដ្ឋ',
        user,
        auth: { isAdmin: user.isAdmin, canManage: canEdit },
        confirmAction,
        notify,
        onCleared: () => {
          setSelectedIds(new Set());
          void loadProperties();
        },
      });
    }
  };

  const parseKhNumber = (val: string): number => {
    const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
    let s = String(val || '').trim();
    kh.forEach((d, i) => {
      s = s.split(d).join(String(i));
    });
    const n = Number(s.replace(/,/g, '').replace(/[^\d.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  const normalizeCondition = (raw: string): StatePropertyItem['condition'] => {
    const t = String(raw || '').trim();
    if (t.includes('ខូច')) return 'ខូច';
    if (t.includes('មធ្យម') || t.includes('អន់')) return 'មធ្យម';
    if (t.includes('ជម្រះ')) return 'ជម្រះបញ្ជី';
    return 'ល្អ';
  };

  const rowToPropertyItem = (row: Record<string, string>, idx: number): StatePropertyItem => {
    const year = new Date().getFullYear();
    const cleanedTag = stripTagRange(row.c13 || '');
    const tag = cleanedTag || `SRN-PROP-${year}-${String(idx + 1).padStart(4, '0')}`;
    const existing = items.find(
      (it) =>
        (row._propId && it.id === row._propId) ||
        stripTagRange(it.assetTag) === tag ||
        (row.c3 && it.description === row.c3 && it.serialNumber === (row.c7 || ''))
    );
    const category = String(row.c2 || 'សម្ភារៈការិយាល័យ').trim();
    const description = String(row.c3 || '').trim();
    const useDate = String(row.c4 || getTodayYMDLocal()).trim();
    const manufacturer = String(row.c5 || '').trim();
    const modelName = String(row.c6 || '').trim();
    const serialNumber = String(row.c7 || '').trim();
    const quantity = Math.max(1, parseKhNumber(row.c8 || '1') || 1);
    const valueRiels = Math.max(0, parseKhNumber(row.c9 || '0'));
    const condition = normalizeCondition(row.c10 || 'ល្អ');
    const source = String(row.c11 || 'ថវិការដ្ឋ').trim();
    const assignedUser = String(row.c12 || '').trim();
    return {
      id: existing?.id || row._propId || `PROP-${Date.now()}-${idx}`,
      assetTag: tag,
      sheetType: '9',
      category,
      description,
      useDate,
      manufacturer,
      modelName,
      serialNumber,
      quantity,
      valueRiels,
      condition,
      source,
      assignedUser,
      roomLocation: existing?.roomLocation || '',
      sheetExtra: {
        c2: category,
        c3: description,
        c4: useDate,
        c5: manufacturer,
        c6: modelName,
        c7: serialNumber,
        c8: String(quantity),
        c9: String(valueRiels),
        c10: condition,
        c11: source,
        c12: assignedUser,
        c13: tag,
      },
      createdAt: existing?.createdAt,
    };
  };

  const handlePushSheet8ToQr = async (rows: Array<Record<string, string>>) => {
    if (!canEdit) {
      notify('មានតែគណៈគ្រប់គ្រង ឬ Admin ប៉ុណ្ណោះដែលអាចផ្ទេរទិន្នន័យទៅបញ្ជី QR បាន!', 'warning');
      return;
    }
    const validRows = rows.filter((r) => String(r.c3 || '').trim().length > 0);
    if (validRows.length === 0) {
      notify('សូមបំពេញបរិយាយសម្ភារៈយ៉ាងតិច ១ ជួរជាមុនសិន!', 'warning');
      return;
    }
    const mapped = validRows.map((r, i) => rowToPropertyItem(r, i));
    const res = await apiPost<{ success: boolean; items?: StatePropertyItem[]; message?: string }>(
      '/api/state-properties/save',
      {
        isAdmin: user.isAdmin,
        isLeader: canEdit,
        mergeScope: '9',
        items: mapped,
      }
    );
    if (res.success && Array.isArray(res.items)) {
      setItems(res.items);
      notify(`បានផ្ទេរសម្ភារៈតារាងទី ៩ ចំនួន ${toKhmerNum(mapped.length)} មុខទៅបញ្ជី QR Code ដោយរក្សាទុកតារាងផ្សេងៗជោគជ័យ!`, 'success');
      setViewMode('qr');
      setShowLauncher(false);
    } else {
      notify(res.message || 'មិនអាចផ្ទេរទិន្នន័យទៅបញ្ជី QR បានទេ!', 'error');
    }
  };

  const handlePrintSingleRowQr = async (row: Record<string, string>, rowIndex: number) => {
    const tempItem = rowToPropertyItem(row, rowIndex);
    setQrModalItem(tempItem);
  };

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ទ្រព្យសម្បត្តិរដ្ឋ & សារពើភណ្ឌ (MoEYS ឧបសម្ព័ន្ធ ០៥)"
          subtitle={`${orgInfo.orgName} — ចុចជ្រើសរើសមុខងារដើម្បីបើកទម្រង់ការងារ`}
          headerIcon={<Package className="w-6 h-6" />}
          headerColorKey="blue"
          columns={2}
          topRightExtra={
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => void openFinanceImportModal()}
                  className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
                >
                  <Coins className="w-4 h-4 text-amber-600 nav-icon-animated" />
                  <span>ទាញពីហិរញ្ញវត្ថុ</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setScannedItem(null);
                  setScannerOpen(true);
                }}
                className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold"
              >
                <Camera className="w-4 h-4 nav-icon-animated" />
                <span>ស្កែន QR សម្ភារៈ</span>
              </button>
            </div>
          }
          items={[
            {
              id: 'book',
              label: 'សៀវភៅបញ្ជីសារពើភណ្ឌផ្លូវការ MoEYS (ឧបសម្ព័ន្ធ ០៥)',
              desc: 'បើកទម្រង់ទាំង ១៥ សន្លឹក តារាង ១–១០ បោះពុម្ព A4 PDF និងទាញចេញ JPG',
              icon: BookOpen,
              colorKey: 'blue',
              badge: '១៥ សន្លឹក',
            },
            {
              id: 'qr',
              label: 'គ្រប់គ្រងសម្ភារៈ & បង្កើត/ស្កែន QR Code',
              desc: 'បញ្ចូលសម្ភារៈ តារាង ៥–៩ បោះពុម្ពស្លាក QR និងស្កែនផ្ទៀងផ្ទាត់',
              icon: QrCode,
              colorKey: 'emerald',
              badge: `${toKhmerNum(items.length)} មុខ`,
            },
          ]}
          onSelect={(id) => {
            setViewMode(id === 'qr' ? 'qr' : 'book');
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="ទ្រព្យសម្បត្តិរដ្ឋ"
            activeLabel={
              viewMode === 'book'
                ? 'សៀវភៅបញ្ជីសារពើភណ្ឌផ្លូវការ MoEYS (ឧបសម្ព័ន្ធ ០៥)'
                : `គ្រប់គ្រងសម្ភារៈ & បង្កើត/ស្កែន QR (${toKhmerNum(items.length)})`
            }
            rightExtra={
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode(viewMode === 'book' ? 'qr' : 'book')}
                  className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold"
                >
                  {viewMode === 'book' ? (
                    <QrCode className="w-3.5 h-3.5 nav-icon-animated" />
                  ) : (
                    <BookOpen className="w-3.5 h-3.5 nav-icon-animated" />
                  )}
                  <span>{viewMode === 'book' ? 'ទៅកាន់បញ្ជី QR' : 'ទៅសៀវភៅ MoEYS'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScannedItem(null);
                    setScannerOpen(true);
                  }}
                  className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold"
                >
                  <Camera className="w-3.5 h-3.5 nav-icon-animated" />
                  <span>ស្កែន QR សម្ភារៈ</span>
                </button>
              </div>
            }
          />

          {/* Mode 1: 100% Exact 15-Sheet Official MoEYS Annex 05 Book */}
          {viewMode === 'book' && (
            <StatePropertyOfficialBook
              user={user}
              orgInfo={orgInfo}
              canEdit={canEdit}
              qrItems={items}
              staffList={staffList}
              stampUrl={stampUrl}
              initialSheetId={bookTargetSheetId}
              bookVersion={bookVersion}
              onPushSheet8ToQr={handlePushSheet8ToQr}
              onPrintSingleRowQr={handlePrintSingleRowQr}
              onPreviewQrForm={onPreviewPropQrForm}
              onOpenFinanceImport={canEdit ? () => void openFinanceImportModal() : undefined}
            />
          )}

          {/* Mode 2: QR Asset Registry, Sticker Printing & Live Scanner */}
          {viewMode === 'qr' && (
            <>
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 md:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Package className="w-5 h-5 text-blue-700" />
            <span>ការគ្រប់គ្រងទ្រព្យសម្បត្តិរដ្ឋ (បញ្ជីសារពើភណ្ឌ + QR Code)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {orgInfo.orgName} — តារាងបញ្ជីសារពើភណ្ឌទ្រព្យសម្បត្តិរដ្ឋផ្លូវការ និងបង្កើត/ស្កែន QR សម្គាល់សម្ភារៈនីមួយៗ
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => void openFinanceImportModal()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
            >
              <Coins className="w-4 h-4 text-amber-600" />
              <span>ទាញសម្ភារៈទិញរួចពី គណនេយ្យ & ហិរញ្ញវត្ថុ</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setScannedItem(null);
              setScannerOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold"
          >
            <Camera className="w-4 h-4" />
            <span>ស្កែន QR សម្ភារៈ</span>
          </button>
          <button
            type="button"
            disabled={printingQr}
            onClick={() => handlePrintQrStickers(targetPrintItems)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold disabled:opacity-50"
          >
            {printingQr ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4 text-blue-700" />}
            <span>
              បោះពុម្ពស្លាក QR ទាំងអស់ ({toKhmerNum(totalStickersToPrint)} សន្លឹក)
            </span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handlePrintOfficialTable}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold"
          >
            <Printer className="w-4 h-4" />
            <span>បោះពុម្ពតារាង A4</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>បន្ថែមសម្ភារៈថ្មី (តារាង ៥-៩)</span>
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">មុខសម្ភារៈសរុប</div>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5">{toKhmerNum(kpi.totalItems)} មុខ</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">បរិមាណ / ស្លាក QR សរុប</div>
          <div className="text-xl font-extrabold text-blue-700 mt-0.5">{toKhmerNum(kpi.totalQty)} សន្លឹក</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">តម្លៃសរុបប៉ាន់ស្មាន</div>
          <div className="text-lg font-extrabold text-emerald-700 mt-0.5">
            {toKhmerNum(kpi.totalValue.toLocaleString())} ៛
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3.5">
          <div className="text-[11px] font-semibold text-slate-500">ស្ថានភាព ល្អ / ខូច</div>
          <div className="text-lg font-extrabold mt-0.5">
            <span className="text-emerald-700">{toKhmerNum(kpi.goodCount)}</span>
            <span className="text-slate-300 mx-1.5">/</span>
            <span className="text-rose-600">{toKhmerNum(kpi.brokenCount)}</span>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="ស្វែងរកតាមបរិយាយ លេខស្លាកសំគាល់ អ្នកផលិត ឬអ្នកប្រើប្រាស់..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:ring-2 focus:ring-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={filterSheet}
          onChange={(e) => setFilterSheet(e.target.value as 'ALL' | PropSheetId)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white"
        >
          <option value="ALL">គ្រប់សន្លឹកកិច្ចការ (៥–៩)</option>
          {SHEET_OPTIONS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
        >
          <option value="ALL">គ្រប់ប្រភេទ</option>
          {PROPERTY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={filterCondition}
          onChange={(e) => setFilterCondition(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
        >
          <option value="ALL">គ្រប់ស្ថានភាព</option>
          <option value="ល្អ">ល្អ</option>
          <option value="មធ្យម">មធ្យម</option>
          <option value="ខូច">ខូច</option>
          <option value="ជម្រះបញ្ជី">ជម្រះបញ្ជី</option>
        </select>
      </div>

      {/* Official Cambodian 11-column State Property Table (matching attached header image) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[1180px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900 font-bold text-center">
                <th rowSpan={2} className="border border-slate-300 px-2 py-2 w-8">
                  <input
                    type="checkbox"
                    checked={filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id))}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? new Set(filteredItems.map((i) => i.id)) : new Set())
                    }
                    className="accent-blue-700"
                  />
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  ល.រ<div className="text-[10px] font-semibold">(៣)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  តាមប្រភេទ<div className="text-[10px] font-semibold">(៤)(ក)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  បរិយាយ<div className="text-[10px] font-semibold">(៥)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  ថ្ងៃខែឆ្នាំ<div className="text-[10px] font-semibold">ប្រើប្រាស់ (៦)</div>
                </th>
                <th colSpan={3} className="border border-slate-300 px-2 py-1.5 bg-blue-50/70">
                  អត្តសញ្ញាណកម្ម (៧)
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  បរិមាណ<div className="text-[10px] font-semibold">(៨)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  តម្លៃ<div className="text-[10px] font-semibold">(រៀល) (៩)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  ស្ថានភាព<div className="text-[10px] font-semibold">(១០)(ខ)</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">ប្រភព</th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">អ្នកប្រើប្រាស់</th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">
                  ស្លាកសំគាល់<div className="text-[10px] font-semibold">លើសម្ភារៈ</div>
                </th>
                <th rowSpan={2} className="border border-slate-300 px-2 py-2">សកម្មភាព</th>
              </tr>
              <tr className="bg-blue-50/50 text-slate-800 font-bold text-center text-[11px]">
                <th className="border border-slate-300 px-2 py-1.5">ឈ្មោះអ្នកផលិត</th>
                <th className="border border-slate-300 px-2 py-1.5">ឈ្មោះសំគាល់</th>
                <th className="border border-slate-300 px-2 py-1.5">លេខតាមធុន</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={15} className="py-10 text-center text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1" />
                    កំពុងផ្ទុកបញ្ជីទ្រព្យសម្បត្តិរដ្ឋ...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={15} className="py-10 text-center text-slate-400">
                    មិនទាន់មានទិន្នន័យសម្ភារៈទ្រព្យសម្បត្តិរដ្ឋទេ។ សូមចុច «បន្ថែមសម្ភារៈថ្មី»។
                  </td>
                </tr>
              ) : (
                filteredItems.map((it, idx) => (
                  <tr key={it.id} className="hover:bg-slate-50/80">
                    <td className="border border-slate-200 px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(it.id)}
                        onChange={() => toggleSelect(it.id)}
                        className="accent-blue-700"
                      />
                    </td>
                    <td className="border border-slate-200 px-2 py-2 text-center font-semibold">
                      {toKhmerNum(idx + 1)}
                    </td>
                    <td className="border border-slate-200 px-2 py-2">{it.category}</td>
                    <td className="border border-slate-200 px-2 py-2 font-bold text-slate-900">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${getSheetOption(it.sheetType).badgeClass}`}
                        >
                          {getSheetOption(it.sheetType).badge}
                        </span>
                        <span>{it.description}</span>
                      </div>
                      {it.roomLocation && (
                        <div className="text-[10px] font-normal text-slate-500 mt-0.5">ទីតាំង៖ {it.roomLocation}</div>
                      )}
                    </td>
                    <td className="border border-slate-200 px-2 py-2 text-center font-mono whitespace-nowrap">
                      {it.useDate}
                    </td>
                    <td className="border border-slate-200 px-2 py-2">{it.manufacturer || '—'}</td>
                    <td className="border border-slate-200 px-2 py-2">{it.modelName || '—'}</td>
                    <td className="border border-slate-200 px-2 py-2 font-mono">{it.serialNumber || '—'}</td>
                    <td className="border border-slate-200 px-2 py-2 text-center font-bold">
                      {toKhmerNum(it.quantity)}
                    </td>
                    <td className="border border-slate-200 px-2 py-2 text-right font-mono">
                      {toKhmerNum(it.valueRiels.toLocaleString())}
                    </td>
                    <td className="border border-slate-200 px-2 py-2 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-bold text-[10px] ${
                          it.condition === 'ល្អ'
                            ? 'bg-emerald-50 text-emerald-700'
                            : it.condition === 'មធ្យម'
                            ? 'bg-amber-50 text-amber-700'
                            : it.condition === 'ខូច'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {it.condition}
                      </span>
                    </td>
                    <td className="border border-slate-200 px-2 py-2">{it.source}</td>
                    <td className="border border-slate-200 px-2 py-2">{it.assignedUser || '—'}</td>
                    <td className="border border-slate-200 px-2 py-2 text-center font-mono font-bold text-blue-700">
                      <div>{it.assetTag}</div>
                      {it.quantity > 1 && (
                        <div className="text-[10px] font-sans text-slate-500">
                          QR ×{toKhmerNum(it.quantity)} សន្លឹក
                        </div>
                      )}
                    </td>
                    <td className="border border-slate-200 px-2 py-2">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => openOfficialBookSheet(it.sheetType || '9')}
                          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-emerald-700 bg-emerald-50 hover:bg-emerald-100 text-[10px] font-bold"
                          title={`បើកមើលទិន្នន័យក្នុងសៀវភៅ MoEYS (${getSheetOption(it.sheetType).badge})`}
                        >
                          <span>📑</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQrModalItem(it)}
                          className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-blue-700 bg-blue-50 hover:bg-blue-100 text-[10px] font-bold"
                          title={`មើល & បោះពុម្ព QR (${it.quantity} សន្លឹក)`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>×{toKhmerNum(Math.max(1, it.quantity))}</span>
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(it)}
                              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                              title="កែប្រែ"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(it)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                              title="លុប"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}
        </>
      )}

      {/* Add / Edit Modal — Sheet 5, 6, 7, 8, 9 Selector + Exact Header Form + Quantity QR Generator */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSaveItem}
            className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  {editingItemId
                    ? 'កែប្រែព័ត៌មានទ្រព្យសម្បត្តិរដ្ឋ & ស្លាក QR'
                    : 'បន្ថែមសម្ភារៈទ្រព្យសម្បត្តិរដ្ឋថ្មី (ជ្រើសសន្លឹកកិច្ចការ ៥–៩)'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  ជ្រើសរើសសន្លឹកកិច្ចការដែលត្រូវបំពេញ → បំពេញតាមក្បាលតារាងផ្លូវការ → បង្កើត QR Code តាមចំនួនសម្ភារៈ
                </p>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} className="p-1.5 rounded-lg hover:bg-slate-200">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {/* Step 1: Sheet Selector 5, 6, 7, 8, 9 */}
              <div>
                <label className="block text-xs font-extrabold text-slate-800 mb-2">
                  ១. ជ្រើសរើសសន្លឹកកិច្ចការដែលត្រូវបំពេញ (តារាងទី ៥, ៦, ៧, ៨, ៩) *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {SHEET_OPTIONS.map((opt) => {
                    const active = selectedSheetId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSwitchSheetInModal(opt.id)}
                        className={`px-2.5 py-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                        }`}
                      >
                        <div className={`text-[10px] font-bold ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                          {opt.badge}
                        </div>
                        <div className="text-xs font-extrabold leading-snug mt-0.5">{opt.shortLabel}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Official Sheet Header Strip */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                <div className="text-xs font-extrabold text-blue-950 mb-1.5">
                  ក្បាលតារាងទម្រង់ផ្លូវការ៖ {getSheetOption(selectedSheetId).title}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {getSheetOption(selectedSheetId).headers.map((h) => (
                    <span
                      key={h}
                      className="inline-block px-2 py-0.5 rounded bg-white border border-blue-200 text-[10px] font-bold text-slate-700"
                    >
                      {h}
                    </span>
                  ))}
                </div>
              </div>

              {/* Staff datalist shared across sheets */}
              <datalist id="state-prop-staff-list">
                {staffList.map((s) => (
                  <option key={s.id} value={s.nameKh} />
                ))}
              </datalist>

              {/* Step 2: Sheet-Specific Form Fields Matching Exact Table Headers */}
              {selectedSheetId === '5' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ចំនួនអគារនៅលើដី (៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_bldg_count || '')}
                        onChange={(e) => setSf('s4_bldg_count', e.target.value)}
                        placeholder="១"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ទំនេរ (១៣)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_vacant || '')}
                        onChange={(e) => setSf('s4_vacant', e.target.value)}
                        placeholder="០"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">លេខប័ណ្ណសុរិយោដី (៩)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_cadastral_no || '')}
                        onChange={(e) => setSf('s4_cadastral_no', e.target.value)}
                        placeholder="លេខប្លង់ដី..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ប្រើប្រាស់ចាប់ពីថ្ងៃ (៨)</label>
                      <input
                        type="date"
                        value={String(sheetForm.s4_start_date || '')}
                        onChange={(e) => setSf('s4_start_date', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-bold text-slate-800">ទីតាំងដីស្ថិតនៅ (៥)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">ខេត្ត ឬក្រុង</label>
                        <input
                          type="text"
                          value={String(sheetForm.s4_loc_prov || '')}
                          onChange={(e) => setSf('s4_loc_prov', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">ស្រុក ឬខណ្ឌ</label>
                        <input
                          type="text"
                          value={String(sheetForm.s4_loc_dist || '')}
                          onChange={(e) => setSf('s4_loc_dist', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">អាសយដ្ឋានពិតប្រាកដ (ភូមិ/ឃុំ)</label>
                        <input
                          type="text"
                          value={String(sheetForm.s4_loc_addr || '')}
                          onChange={(e) => setSf('s4_loc_addr', e.target.value)}
                          placeholder="ភូមិ... ឃុំ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-4 pt-1 text-xs">
                      <span className="font-bold text-slate-700">ការប្រើប្រាស់ (៣)៖</span>
                      <label className="inline-flex items-center gap-1">
                        <input type="checkbox" checked={Boolean(sheetForm.s4_use_urban_built)} onChange={(e) => setSf('s4_use_urban_built', e.target.checked)} />
                        ដីក្រុងសង់រួច
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input type="checkbox" checked={Boolean(sheetForm.s4_use_urban_unbuilt)} onChange={(e) => setSf('s4_use_urban_unbuilt', e.target.checked)} />
                        ដីក្រុងមិនទាន់សង់
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <input type="checkbox" checked={Boolean(sheetForm.s4_use_rural_agri)} onChange={(e) => setSf('s4_use_rural_agri', e.target.checked)} />
                        ដីជនបទកសិកម្ម
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បណ្តោយ (ម)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_length || '')}
                        onChange={(e) => setSf('s4_length', e.target.value)}
                        placeholder="ឧ. 100"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ទទឹង (ម)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_width || '')}
                        onChange={(e) => setSf('s4_width', e.target.value)}
                        placeholder="ឧ. 80"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ផ្ទៃក្រឡា ម² (៥)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_area || '')}
                        onChange={(e) => setSf('s4_area', e.target.value)}
                        placeholder="ស្វ័យប្រវត្តិ"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-emerald-50/40 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ប្រភព/អំណោយ (៦)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_origin || '')}
                        onChange={(e) => setSf('s4_origin', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តម្លៃដី (រៀល) (៧)</label>
                      <input
                        type="number"
                        min={0}
                        value={String(sheetForm.s4_value || '0')}
                        onChange={(e) => setSf('s4_value', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងកើត (១៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_border_east || '')}
                        onChange={(e) => setSf('s4_border_east', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងលិច (១៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_border_west || '')}
                        onChange={(e) => setSf('s4_border_west', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងជើង (១៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_border_north || '')}
                        onChange={(e) => setSf('s4_border_north', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">ព្រំប្រទល់ខាងត្បូង (១៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s4_border_south || '')}
                        onChange={(e) => setSf('s4_border_south', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap gap-x-5 gap-y-2 text-xs">
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(sheetForm.s4_fence_yes)} onChange={(e) => { setSf('s4_fence_yes', e.target.checked); setSf('s4_fence_no', !e.target.checked); }} />
                      ព័ទ្ធរបង
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(sheetForm.s4_road_yes)} onChange={(e) => { setSf('s4_road_yes', e.target.checked); setSf('s4_road_no', !e.target.checked); }} />
                      ផ្លូវថ្នល់ចូល
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(sheetForm.s4_water_yes)} onChange={(e) => { setSf('s4_water_yes', e.target.checked); setSf('s4_water_no', !e.target.checked); }} />
                      មានទឹកគ្រប់គ្រាន់
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(sheetForm.s4_elec_yes)} onChange={(e) => { setSf('s4_elec_yes', e.target.checked); setSf('s4_elec_no', !e.target.checked); }} />
                      មានអគ្គិសនីគ្រប់គ្រាន់
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input type="checkbox" checked={Boolean(sheetForm.s4_flood_yes)} onChange={(e) => { setSf('s4_flood_yes', e.target.checked); setSf('s4_flood_no', !e.target.checked); }} />
                      លិចទឹក
                    </label>
                  </div>
                </div>
              )}

              {selectedSheetId === '6' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">លើដីលេខ (១)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_land_no || '')}
                        onChange={(e) => setSf('s5_land_no', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">អគារលេខ (២)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_bldg_no1 || '')}
                        onChange={(e) => setSf('s5_bldg_no1', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-bold text-slate-700 mb-1">ឈ្មោះ / អាសយដ្ឋានពិតប្រាកដ (៥) *</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_loc_addr || '')}
                        onChange={(e) => setSf('s5_loc_addr', e.target.value)}
                        placeholder="ឧ. អគារសិក្សា ក (៥ បន្ទប់)"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ប្រើប្រាស់/ឆ្នាំ (១៣)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_use_date || '')}
                        onChange={(e) => setSf('s5_use_date', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តម្លៃសរុប រៀល (៨)</label>
                      <input
                        type="number"
                        min={0}
                        value={String(sheetForm.s5_total_value || '0')}
                        onChange={(e) => setSf('s5_total_value', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">លេខសុរិយោដី (១០)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_cadastral || '')}
                        onChange={(e) => setSf('s5_cadastral', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ចំនួនជាន់ (១៤)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_floors || '')}
                        onChange={(e) => setSf('s5_floors', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បរិយាយជាន់/បន្ទប់ (១៥)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_floor_desc || '')}
                        onChange={(e) => setSf('s5_floor_desc', e.target.value)}
                        placeholder="ឧ. ៥ បន្ទប់"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ទទឹង (ម) (៦)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_width || '')}
                        onChange={(e) => setSf('s5_width', e.target.value)}
                        placeholder="ឧ. 9"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បណ្តោយ (ម)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_length || '')}
                        onChange={(e) => setSf('s5_length', e.target.value)}
                        placeholder="ឧ. 45"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ទំហំផ្ទៃក្រឡា (ម²) (៧)</label>
                      <input
                        type="text"
                        value={String(sheetForm.s5_area || '')}
                        onChange={(e) => setSf('s5_area', e.target.value)}
                        placeholder="ស្វ័យប្រវត្តិ"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-indigo-50/40 font-bold"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-700 mb-1.5">ប្រភេទសំណង់ (៩)៖</div>
                      <div className="flex flex-wrap gap-3">
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_mat_stone)} onChange={(e) => setSf('s5_mat_stone', e.target.checked)} />
                          ថ្ម
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_mat_wood)} onChange={(e) => setSf('s5_mat_wood', e.target.checked)} />
                          ឈើ
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_mat_mix)} onChange={(e) => setSf('s5_mat_mix', e.target.checked)} />
                          ចំរុះ
                        </label>
                      </div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-700 mb-1.5">ការប្រើប្រាស់ (៤)៖</div>
                      <div className="flex flex-wrap gap-2.5">
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_use_office)} onChange={(e) => setSf('s5_use_office', e.target.checked)} />
                          ការិយាល័យ
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_use_tech)} onChange={(e) => setSf('s5_use_tech', e.target.checked)} />
                          បច្ចេកទេស/សិក្សា
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input type="checkbox" checked={Boolean(sheetForm.s5_use_res)} onChange={(e) => setSf('s5_use_res', e.target.checked)} />
                          លំនៅដ្ឋាន
                        </label>
                      </div>
                    </div>
                    <div>
                      <div className="font-bold text-slate-700 mb-1.5">ស្ថានភាពទូទៅ (១៨)៖</div>
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={Boolean(sheetForm.s5_cond_wall_good)}
                            onChange={(e) => {
                              setSf('s5_cond_wall_good', e.target.checked);
                              setSf('s5_cond_roof_good', e.target.checked);
                              setSf('s5_cond_int_good', e.target.checked);
                            }}
                          />
                          ល្អ
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={Boolean(sheetForm.s5_cond_wall_med)}
                            onChange={(e) => {
                              setSf('s5_cond_wall_med', e.target.checked);
                              setSf('s5_cond_roof_med', e.target.checked);
                              setSf('s5_cond_int_med', e.target.checked);
                            }}
                          />
                          មធ្យម
                        </label>
                        <label className="inline-flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={Boolean(sheetForm.s5_cond_wall_poor)}
                            onChange={(e) => {
                              setSf('s5_cond_wall_poor', e.target.checked);
                              setSf('s5_cond_roof_poor', e.target.checked);
                              setSf('s5_cond_int_poor', e.target.checked);
                            }}
                          />
                          អន់/ខូច
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {selectedSheetId === '7' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បរិយាយ (៤) *</label>
                      <input
                        type="text"
                        value={String(sheetForm.c2 || '')}
                        onChange={(e) => setSf('c2', e.target.value)}
                        placeholder="ឧ. ម៉ាស៊ីនភ្លើង, ម៉ូទ័របូមទឹក, ឧបករណ៍ពិសោធន៍..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ឈ្មោះអ្នកផលិត (៥)</label>
                      <input
                        type="text"
                        value={String(sheetForm.c3 || '')}
                        onChange={(e) => setSf('c3', e.target.value)}
                        placeholder="ឧ. Honda, Kubota, Panasonic..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                      <input
                        type="date"
                        value={String(sheetForm.c4 || '')}
                        onChange={(e) => setSf('c4', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តម្លៃ (រៀល) (៧)</label>
                      <input
                        type="number"
                        min={0}
                        value={String(sheetForm.c5 || '0')}
                        onChange={(e) => setSf('c5', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ស្ថានភាព (៨)(ក)</label>
                      <select
                        value={String(sheetForm.c6 || 'ល្អ')}
                        onChange={(e) => setSf('c6', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="ល្អ">ល្អ</option>
                        <option value="មធ្យម">មធ្យម</option>
                        <option value="អន់">អន់</option>
                        <option value="ខូច">ខូច</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                    <div className="text-xs font-bold text-amber-900">អាសយដ្ឋានប្រើប្រាស់ (៩–១១)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">ទីតាំងស្ថិតនៅ (៩)</label>
                        <input
                          type="text"
                          value={String(sheetForm.c7 || '')}
                          onChange={(e) => setSf('c7', e.target.value)}
                          placeholder="បន្ទប់ពិសោធន៍ / រោងជាង..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">លេខដី (១០)</label>
                        <input
                          type="text"
                          value={String(sheetForm.c8 || '')}
                          onChange={(e) => setSf('c8', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">លេខអគារ (១១)</label>
                        <input
                          type="text"
                          value={String(sheetForm.c9 || '')}
                          onChange={(e) => setSf('c9', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {selectedSheetId === '8' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តាមប្រភេទ (៤)(ក)</label>
                      <select
                        value={String(sheetForm.c2 || 'រដជ')}
                        onChange={(e) => setSf('c2', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="រដជ">រដជ (រថយន្តដឹកជញ្ជូន/ទោចក្រយានយន្ត)</option>
                        <option value="គច">គច (គ្រឿងចក្រ)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បរិយាយ (៥) *</label>
                      <input
                        type="text"
                        value={String(sheetForm.c3 || '')}
                        onChange={(e) => setSf('c3', e.target.value)}
                        placeholder="ឧ. ម៉ូតូ Honda Dream, ម៉ាស៊ីនកាត់ស្មៅ..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                      <input
                        type="date"
                        value={String(sheetForm.c4 || '')}
                        onChange={(e) => setSf('c4', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-purple-50/50 border border-purple-200 space-y-2">
                    <div className="text-xs font-bold text-purple-900">អត្តសញ្ញាណកម្ម (៧)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">.ឈ្មោះអ្នកផលិត</label>
                        <input
                          type="text"
                          value={String(sheetForm.id_maker || '')}
                          onChange={(e) => setSf('id_maker', e.target.value)}
                          placeholder="ឧ. Honda, Toyota, Kubota..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">.ឈ្មោះសម្គាល់</label>
                        <input
                          type="text"
                          value={String(sheetForm.id_model || '')}
                          onChange={(e) => setSf('id_model', e.target.value)}
                          placeholder="ឧ. Dream 125, Hilux..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-bold text-slate-800">សញ្ញាជាចរិកលក្ខណៈ (៨)</div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.ថ្ងៃខែឆ្នាំធ្វើ</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_year || '')}
                          onChange={(e) => setSf('ch_year', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.កម្លាំង (សេះ)</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_hp || '')}
                          onChange={(e) => setSf('ch_hp', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.ផ្លាកលេខ</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_plate || '')}
                          onChange={(e) => setSf('ch_plate', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.លេខតួ</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_chassis || '')}
                          onChange={(e) => setSf('ch_chassis', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.លេខម៉ាស៊ីន</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_engine || '')}
                          onChange={(e) => setSf('ch_engine', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">.ផ្សេងៗ</label>
                        <input
                          type="text"
                          value={String(sheetForm.ch_other || '')}
                          onChange={(e) => setSf('ch_other', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តំលៃ (រៀល) (៩)</label>
                      <input
                        type="number"
                        min={0}
                        value={String(sheetForm.c7 || '0')}
                        onChange={(e) => setSf('c7', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ស្ថានភាព (១០)</label>
                      <select
                        value={String(sheetForm.c8 || 'ល្អ')}
                        onChange={(e) => setSf('c8', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="ល្អ">ល្អ</option>
                        <option value="មធ្យម">មធ្យម</option>
                        <option value="ខូច">ខូច</option>
                        <option value="ជម្រះបញ្ជី">ជម្រះបញ្ជី</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ប្រភព</label>
                      <input
                        type="text"
                        value={String(sheetForm.c9 || '')}
                        onChange={(e) => setSf('c9', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">អ្នកប្រើប្រាស់</label>
                      <input
                        list="state-prop-staff-list"
                        value={String(sheetForm.c10 || '')}
                        onChange={(e) => setSf('c10', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {selectedSheetId === '9' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តាមប្រភេទ (៤)(ក) *</label>
                      <select
                        value={String(sheetForm.c2 || 'សភការិ')}
                        onChange={(e) => setSf('c2', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="សការិ">សការិ (សម្ភារៈការិយាល័យ)</option>
                        <option value="សភការិ">សភការិ (សង្ហារិមការិយាល័យ)</option>
                        <option value="សភពវ">សភពវ (សម្ភារៈព័ត៌មានវិទ្យា)</option>
                        <option value="សភបទ">សភបទ (សម្ភារៈបច្ចេកទេស)</option>
                        {PROPERTY_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បរិយាយ (៥) — ឈ្មោះសម្ភារៈ *</label>
                      <input
                        type="text"
                        value={String(sheetForm.c3 || '')}
                        onChange={(e) => setSf('c3', e.target.value)}
                        placeholder="ឧ. កុំព្យូទ័រយួរដៃ, តុគ្រូបង្រៀន, កៅអីសិស្ស..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                        required
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-blue-50/50 border border-blue-100 space-y-2">
                    <div className="text-xs font-bold text-blue-900">អត្តសញ្ញាណកម្ម (៧)</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">ឈ្មោះអ្នកផលិត</label>
                        <input
                          type="text"
                          value={String(sheetForm.c5 || '')}
                          onChange={(e) => setSf('c5', e.target.value)}
                          placeholder="ឧ. Dell, HP, Epson..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">ឈ្មោះសំគាល់ (Model)</label>
                        <input
                          type="text"
                          value={String(sheetForm.c6 || '')}
                          onChange={(e) => setSf('c6', e.target.value)}
                          placeholder="ឧ. Latitude 5420"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">លេខតាមធុន (Serial)</label>
                        <input
                          type="text"
                          value={String(sheetForm.c7 || '')}
                          onChange={(e) => setSf('c7', e.target.value)}
                          placeholder="SN-XXXXXX"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ថ្ងៃខែឆ្នាំប្រើប្រាស់ (៦)</label>
                      <input
                        type="date"
                        value={String(sheetForm.c4 || '')}
                        onChange={(e) => setSf('c4', e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">តម្លៃ (រៀល) (៩)</label>
                      <input
                        type="number"
                        min={0}
                        value={String(sheetForm.c9 || '0')}
                        onChange={(e) => setSf('c9', e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ស្ថានភាព (១០)(ខ)</label>
                      <select
                        value={String(sheetForm.c10 || 'ល្អ')}
                        onChange={(e) => setSf('c10', e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      >
                        <option value="ល្អ">ល្អ</option>
                        <option value="មធ្យម">មធ្យម</option>
                        <option value="ខូច">ខូច</option>
                        <option value="ជម្រះបញ្ជី">ជម្រះបញ្ជី</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ប្រភព</label>
                      <input
                        type="text"
                        value={String(sheetForm.c11 || '')}
                        onChange={(e) => setSf('c11', e.target.value)}
                        placeholder="ថវិការដ្ឋ / អំណោយ / អង្គការ..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">អ្នកប្រើប្រាស់</label>
                      <input
                        list="state-prop-staff-list"
                        value={String(sheetForm.c12 || '')}
                        onChange={(e) => setSf('c12', e.target.value)}
                        placeholder="ឈ្មោះបុគ្គលិក ឬបន្ទប់..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">បន្ទប់ / ទីតាំង</label>
                      <input
                        type="text"
                        value={formRoomLocation}
                        onChange={(e) => setFormRoomLocation(e.target.value)}
                        placeholder="ឧ. ការិយាល័យ, បន្ទប់កុំព្យូទ័រ..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Step 3: Quantity-Based QR Code Generation Panel (All Sheets 5-9) */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-indigo-700" />
                    <span>ការកំណត់បង្កើត QR Code តាមចំនួនសម្ភារៈ</span>
                  </div>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-indigo-700 text-white text-[11px] font-extrabold">
                    នឹងបង្កើត QR ចំនួន {toKhmerNum(Math.max(1, formQty))} សន្លឹក
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      ស្លាកសំគាល់លើសម្ភារៈ (QR Tag Base) *
                    </label>
                    <input
                      type="text"
                      value={formAssetTag}
                      onChange={(e) => setFormAssetTag(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-indigo-300 text-xs font-mono bg-white"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      បរិមាណ / ចំនួន QR ដែលត្រូវបង្កើត និងបោះពុម្ព (១–៥០០) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={formQty}
                      onChange={(e) => {
                        const n = Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || 1)));
                        setFormQty(n);
                        if (selectedSheetId === '9') setSf('c8', String(n));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-indigo-300 text-xs font-bold bg-white"
                      required
                    />
                  </div>
                </div>

                <div className="text-[11px] text-indigo-900 bg-white/80 rounded-xl px-3 py-2 border border-indigo-100">
                  {formQty > 1 ? (
                    <>
                      កូដ QR នីមួយៗនឹងរៀងលេខស្វ័យប្រវត្តិ៖{' '}
                      <span className="font-mono font-bold text-blue-700">
                        {formAssetTag}-{String(1).padStart(formQty >= 100 ? 3 : 2, '0')}
                      </span>{' '}
                      ដល់{' '}
                      <span className="font-mono font-bold text-blue-700">
                        {formAssetTag}-{String(formQty).padStart(formQty >= 100 ? 3 : 2, '0')}
                      </span>{' '}
                      (បោះពុម្ពចេញទាំង <strong>{toKhmerNum(formQty)} សន្លឹក</strong> ដើម្បីបិទលើសម្ភារៈនីមួយៗ)
                    </>
                  ) : (
                    <>
                      កូដ QR សម្គាល់៖ <span className="font-mono font-bold text-blue-700">{formAssetTag}</span> (១ សន្លឹក)
                    </>
                  )}
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formSyncToBook}
                    onChange={(e) => setFormSyncToBook(e.target.checked)}
                    className="accent-blue-700 w-4 h-4"
                  />
                  <span>បញ្ចូលដោយស្វ័យប្រវត្តិទៅក្នុងសៀវភៅ MoEYS ផ្លូវការ ({getSheetOption(selectedSheetId).title})</span>
                </label>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold disabled:opacity-50"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>រក្សាទុក</span>
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveSheetEntry(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50 shadow-xs"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <QrCode className="w-3.5 h-3.5" />}
                <span>រក្សាទុក & បង្ហាញ/បោះពុម្ព QR ({toKhmerNum(Math.max(1, formQty))} សន្លឹក)</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Multi-Unit QR Sticker Preview Modal (All Quantity Units 1..N) */}
      {qrModalItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">
                  ស្លាក QR Code សម្គាល់សម្ភារៈ — {qrModalItem.description}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {getSheetOption(qrModalItem.sheetType).title} • បង្កើតតាមចំនួនសម្ភារៈ៖{' '}
                  <strong className="text-blue-700">{toKhmerNum(Math.max(1, qrModalItem.quantity))} សន្លឹក</strong>
                </p>
              </div>
              <button type="button" onClick={() => setQrModalItem(null)} className="p-1.5 rounded-lg hover:bg-slate-200">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
              {qrModalLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-blue-700" />
                  កំពុងបង្កើត QR Code ចំនួន {toKhmerNum(Math.max(1, qrModalItem.quantity))} សន្លឹក...
                </div>
              ) : (
                <>
                  <div className={`grid gap-3 ${qrModalUnits.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 max-w-md mx-auto'}`}>
                    {qrModalUnits.map((u) => (
                      <div key={u.unitTag} className="rounded-xl border-2 border-blue-900 overflow-hidden bg-white">
                        <div className="bg-blue-900 text-white px-3 py-1.5 text-[11px] font-bold flex items-center justify-between gap-2">
                          <span className="truncate">
                            {orgInfo.orgName} • {u.sheetMeta.badge}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white text-blue-900 text-[10px] font-extrabold shrink-0">
                            {u.unitTotal > 1
                              ? `${toKhmerNum(u.unitIndex)}/${toKhmerNum(u.unitTotal)}`
                              : '១/១'}
                          </span>
                        </div>
                        <div className="p-3 flex items-center gap-3">
                          <img
                            src={u.qrUrl}
                            alt={u.unitTag}
                            className="w-24 h-24 border border-slate-200 rounded-lg p-1 shrink-0"
                          />
                          <div className="min-w-0 text-xs space-y-0.5">
                            <div className="font-mono font-extrabold text-blue-700 break-all">{u.unitTag}</div>
                            <div className="font-extrabold text-slate-900 truncate">{qrModalItem.description}</div>
                            <div className="text-[11px] text-slate-600 truncate">
                              ផលិត៖ {qrModalItem.manufacturer || '—'} · {qrModalItem.modelName || '—'}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              ថ្ងៃប្រើ៖ {qrModalItem.useDate} · {qrModalItem.condition}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate">
                              អ្នកប្រើ៖ {qrModalItem.assignedUser || qrModalItem.roomLocation || '—'}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {qrModalItem.quantity > 60 && (
                    <div className="text-center text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 font-semibold">
                      កំពុងបង្ហាញ ៦០ សន្លឹកដំបូង — ពេលចុច «បោះពុម្ពស្លាក QR» ប្រព័ន្ធនឹងបោះពុម្ពចេញទាំង{' '}
                      {toKhmerNum(qrModalItem.quantity)} សន្លឹកពេញលេញ!
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-600 font-semibold">
                សរុបត្រូវបោះពុម្ព៖ <strong>{toKhmerNum(Math.max(1, qrModalItem.quantity))} សន្លឹក</strong>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openOfficialBookSheet(qrModalItem.sheetType || '9')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold"
                >
                  <span>📑 មើលក្នុងសៀវភៅ MoEYS ({getSheetOption(qrModalItem.sheetType).badge})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  បិទ
                </button>
                <button
                  type="button"
                  disabled={printingQr}
                  onClick={() => handlePrintQrStickers([qrModalItem])}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-50"
                >
                  {printingQr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
                  <span>បោះពុម្ពស្លាក QR ទាំង {toKhmerNum(Math.max(1, qrModalItem.quantity))} សន្លឹក</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live QR Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-700" />
                <span>ស្កែន QR សម្ភារៈទ្រព្យសម្បត្តិរដ្ឋ</span>
              </h3>
              <button
                type="button"
                onClick={() => setScannerOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div
                id="state-prop-qr-reader"
                className="w-full min-h-[220px] rounded-xl overflow-hidden bg-slate-900 border border-slate-200"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualScanInput}
                  onChange={(e) => setManualScanInput(e.target.value)}
                  placeholder="ឬបញ្ចូលលេខស្លាកសំគាល់ / Serial..."
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => lookupScannedAsset(manualScanInput)}
                  className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold"
                >
                  ស្វែងរក
                </button>
              </div>

              {scannedItem && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      {scannedItem.description}
                    </span>
                    <span className="font-mono font-bold text-blue-700 text-[11px]">
                      {scannedUnitLabel || scannedItem.assetTag}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-700">
                    <div>សន្លឹក៖ <strong>{getSheetOption(scannedItem.sheetType).badge}</strong></div>
                    <div>ស្ថានភាព៖ <strong>{scannedItem.condition}</strong></div>
                    <div>អ្នកផលិត៖ {scannedItem.manufacturer || '—'}</div>
                    <div>លេខតាមធុន៖ {scannedItem.serialNumber || '—'}</div>
                    <div>បរិមាណ៖ {toKhmerNum(scannedItem.quantity)} គ្រឿង</div>
                    <div>តម្លៃ៖ {toKhmerNum(scannedItem.valueRiels.toLocaleString())} ៛</div>
                    <div className="col-span-2">អ្នកប្រើប្រាស់៖ {scannedItem.assignedUser || scannedItem.roomLocation || '—'}</div>
                  </div>
                  {canEdit && (
                    <div className="pt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setScannerOpen(false);
                          openEditForm(scannedItem);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-[11px] font-bold"
                      >
                        កែប្រែស្ថានភាព / អ្នកប្រើប្រាស់
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setScannerOpen(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>បិទកាមេរ៉ា</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Finance Purchased Equipment Import Modal */}
      {finImportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-amber-50">
              <div>
                <h3 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-600" />
                  <span>ទាញសម្ភារៈទិញរួចពី គណនេយ្យ & ហិរញ្ញវត្ថុ</span>
                </h3>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  ជ្រើសរើសមុខសម្ភារៈដែលបានទិញរួច (PURCHASED) ឬការចំណាយទិញសម្ភារៈ ដើម្បីបញ្ចូលក្នុងបញ្ជីទ្រព្យសម្បត្តិរដ្ឋ និងបង្កើតស្លាក QR
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFinImportOpen(false)}
                className="p-1.5 rounded-lg hover:bg-amber-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={finShowLedger}
                    onChange={(e) => setFinShowLedger(e.target.checked)}
                    className="accent-amber-600"
                  />
                  <span>បង្ហាញប្រតិបត្តិការចំណាយសៀវភៅគណនេយ្យផង</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">បញ្ចូលទៅតារាង៖</span>
                <select
                  value={finTargetSheet}
                  onChange={(e) => setFinTargetSheet(e.target.value === '7' ? '7' : '9')}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800"
                >
                  <option value="9">តារាងទី ៩ — សម្ភារៈ និងសង្ហារិម</option>
                  <option value="7">តារាងទី ៧ — បរិក្ខារបច្ចេកទេស</option>
                </select>
              </div>
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              {finImportLoading ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-amber-600" />
                  កំពុងទាញទិន្នន័យសម្ភារៈទិញរួចពីគណនេយ្យ និងហិរញ្ញវត្ថុ...
                </div>
              ) : (
                (() => {
                  const visibleList = finCandidates.filter(
                    (c) => finShowLedger || c.sourceType === 'PROCUREMENT'
                  );
                  if (visibleList.length === 0) {
                    return (
                      <div className="py-12 text-center text-xs text-slate-500 space-y-1">
                        <div className="font-bold text-slate-700">
                          មិនទាន់មានមុខទំនិញទិញរួច (PURCHASED) នៅក្នុងផ្នែកគណនេយ្យ និងហិរញ្ញវត្ថុទេ។
                        </div>
                        <div>
                          សូមប្តូរស្ថានភាពលទ្ធកម្មទៅជា «ទិញរួច (PURCHASED)» ឬធីក «បង្ហាញប្រតិបត្តិការចំណាយ» ខាងលើ។
                        </div>
                      </div>
                    );
                  }
                  const allVisibleChecked =
                    visibleList.length > 0 &&
                    visibleList.every((c) => finSelectedKeys.has(c.sourceKey));
                  return (
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 text-slate-800 font-bold text-center">
                          <th className="border border-slate-300 px-2 py-2 w-8">
                            <input
                              type="checkbox"
                              checked={allVisibleChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setFinSelectedKeys(new Set(visibleList.map((c) => c.sourceKey)));
                                } else {
                                  setFinSelectedKeys(new Set());
                                }
                              }}
                              className="accent-amber-600"
                            />
                          </th>
                          <th className="border border-slate-300 px-2 py-2">ប្រភព</th>
                          <th className="border border-slate-300 px-2 py-2">ឈ្មោះសម្ភារៈ / បរិយាយ</th>
                          <th className="border border-slate-300 px-2 py-2">អ្នកផ្គត់ផ្គង់ / គណនី</th>
                          <th className="border border-slate-300 px-2 py-2">បរិមាណ</th>
                          <th className="border border-slate-300 px-2 py-2">តម្លៃសរុប (រៀល)</th>
                          <th className="border border-slate-300 px-2 py-2">ស្ថានភាព</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleList.map((c) => {
                          const checked = finSelectedKeys.has(c.sourceKey);
                          return (
                            <tr key={c.sourceKey} className="hover:bg-slate-50">
                              <td className="border border-slate-200 px-2 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setFinSelectedKeys((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(c.sourceKey)) next.delete(c.sourceKey);
                                      else next.add(c.sourceKey);
                                      return next;
                                    });
                                  }}
                                  className="accent-amber-600"
                                />
                              </td>
                              <td className="border border-slate-200 px-2 py-2 text-center whitespace-nowrap">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    c.sourceType === 'PROCUREMENT'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-sky-50 text-sky-700'
                                  }`}
                                >
                                  {c.sourceType === 'PROCUREMENT' ? 'លទ្ធកម្មទិញរួច' : 'ចំណាយសៀវភៅ'}
                                </span>
                              </td>
                              <td className="border border-slate-200 px-2 py-2">
                                <div className="font-bold text-slate-900">{c.description}</div>
                                {c.specification && (
                                  <div className="text-[11px] text-slate-500">{c.specification}</div>
                                )}
                              </td>
                              <td className="border border-slate-200 px-2 py-2 text-[11px]">
                                <div>{c.supplier || '—'}</div>
                                {c.accountCode && (
                                  <div className="font-mono text-slate-500">គណនី៖ {c.accountCode}</div>
                                )}
                              </td>
                              <td className="border border-slate-200 px-2 py-2 text-center font-bold">
                                {toKhmerNum(c.quantity)}
                              </td>
                              <td className="border border-slate-200 px-2 py-2 text-right font-mono font-bold">
                                {toKhmerNum(c.valueRiels.toLocaleString())} ៛
                              </td>
                              <td className="border border-slate-200 px-2 py-2 text-center">
                                {c.alreadyImported ? (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                    ✓ បានទាញរួច
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[10px] font-bold">
                                    ថ្មី
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  );
                })()
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600">
                បានជ្រើសរើស៖ <strong className="text-amber-700">{toKhmerNum(finSelectedKeys.size)} មុខ</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFinImportOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  បោះបង់
                </button>
                <button
                  type="button"
                  disabled={finImportSaving || finSelectedKeys.size === 0}
                  onClick={() => void handleImportSelectedFromFinance()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50"
                >
                  {finImportSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Coins className="w-3.5 h-3.5" />}
                  <span>ទាញចូលបញ្ជីទ្រព្យសម្បត្តិរដ្ឋ ({toKhmerNum(finSelectedKeys.size)})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
