import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  BarChart3,
  BookCheck,
  BookMarked,
  BookOpen,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Layers,
  LayoutDashboard,
  Loader2,
  MousePointerClick,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  Employee,
  LibraryBook,
  LibraryClassLoan,
  LibraryData,
  LibraryDigitalItem,
  LibraryDigitalVisit,
  LibraryMember,
  LibraryReaderLog,
  LibraryRequest,
  LibraryTransaction,
  OrgInfo,
  UserSession,
} from '../types';
import type { AcademicYear } from '../utils/academicYear';
import { apiGet, apiPost } from '../utils/api';
import { toKhmerNum } from '../utils/khmer';
import {
  isLibraryFeedbackEnabled,
  playLibraryFeedback,
  setLibraryFeedbackEnabled,
} from '../utils/libraryFeedback';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import {
  LibraryActiveLoansPanel,
  LibraryApprovalsPanel,
  LibraryDirectBorrowPanel,
  LibraryQrCheckinPanel,
  LibraryReadersPanel,
  type StudentDirEntry,
} from './LibraryPortalTools';
import { DigitalLibrarySection } from './DigitalLibrarySection';
import {
  LibraryDigitalVisitsPanel,
  LibraryOverdueBannerCard,
} from './LibraryAnalyticsPanels';
import { computeBorrowedDays, computeOverdueDays } from '../utils/libraryDigitalTracking';
import type { DigitalLibraryPortal } from '../utils/digitalLibraryPortals';
import { buildBookQrPayload, extractBookCodeFromQr } from '../utils/libraryBookQr';

import {
  DEFAULT_CABINETS,
  DEFAULT_INTERNAL_RULES,
  LibraryDamagedLostPanel,
  LibraryInternalRulesPanel,
  LibraryMapDirectoryPanel,
  LibraryTextbooksBulkQrPanel,
} from './LibraryExtendedPanels';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import type { LibraryCabinet } from '../types';

interface LibraryViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  activeAcademicYear?: AcademicYear;
  staffList?: Employee[];
  onPreviewStudentLibrary?: () => void;
  onSwitchToStaffView?: () => void;
  onLibrariansChanged?: (next: string[]) => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type LibrarySubTab =
  | 'dashboard'
  | 'direct_borrow'
  | 'textbooks_bulk'
  | 'damaged_lost'
  | 'map_directory'
  | 'internal_rules'
  | 'qr_checkin'
  | 'approvals'
  | 'readers'
  | 'loans'
  | 'barcode'
  | 'opac'
  | 'digital'
  | 'digital_stats'
  | 'members'
  | 'reports';

interface LibraryApiResponse {
  success: boolean;
  data?: LibraryData;
  schoolCoords?: { lat: number; lon: number };
  classes?: string[];
  studentsByClass?: Record<string, StudentDirEntry[]>;
  added?: number;
  message?: string;
}

const BOOK_CATEGORIES = [
  'អក្សរសាស្ត្រខ្មែរ',
  'គណិតវិទ្យា',
  'វិទ្យាសាស្ត្រ',
  'ប្រវត្តិសាស្ត្រ',
  'ព័ត៌មានវិទ្យា',
  'ភាសាបរទេស',
  'គ្រប់គ្រង',
  'ចំណេះដឹងទូទៅ',
];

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

function getDefaultDueDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getNowTimestamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

async function renderQrDataUrl(payload: string, width = 220): Promise<string> {
  const clean = (payload || 'BOOK:LIB-000').trim();
  try {
    return await QRCode.toDataURL(clean, {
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
    new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
  ]);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  };
  win.addEventListener('afterprint', cleanup, { once: true });
  window.setTimeout(cleanup, 60000);

  await new Promise<void>((resolve) => window.setTimeout(resolve, 180));
  try {
    win.focus();
    win.print();
  } catch {
    cleanup();
  }
}

function BookQrPreview({
  code,
  title,
  size = 112,
}: {
  code: string;
  title?: string;
  size?: number;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const cleanCode = (code || '').trim().toUpperCase();
  const payload = useMemo(() => buildBookQrPayload(cleanCode, title), [cleanCode, title]);

  useEffect(() => {
    let cancelled = false;
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    renderQrDataUrl(payload, Math.max(180, size * 2)).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [payload, size]);

  return (
    <div className="inline-flex flex-col items-center gap-1">
      {qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt={`QR ${cleanCode}`}
          width={size}
          height={size}
          className="rounded-md border border-slate-200 bg-white p-1 block"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="rounded-md border border-slate-200 bg-slate-100 flex items-center justify-center text-[10px] text-slate-400"
        >
          QR
        </div>
      )}
      <span className="font-mono text-[11px] font-bold text-slate-900 tracking-wide">
        {cleanCode || 'LIB-2026-004'}
      </span>
    </div>
  );
}

export function LibraryView({
  user,
  orgInfo,
  activeAcademicYear,
  staffList = [],
  onPreviewStudentLibrary,
  onSwitchToStaffView,
  onLibrariansChanged,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: LibraryViewProps) {
  const { notify, confirmAction } = useUi();
  const schoolName = orgInfo.orgName || 'បណ្ណាល័យស្មាត';

  const validLibrarySubTabs: LibrarySubTab[] = [
    'dashboard',
    'direct_borrow',
    'textbooks_bulk',
    'damaged_lost',
    'map_directory',
    'internal_rules',
    'qr_checkin',
    'approvals',
    'readers',
    'loans',
    'barcode',
    'opac',
    'digital',
    'digital_stats',
    'members',
    'reports',
  ];

  const [activeSubTab, setActiveSubTab] = useState<LibrarySubTab>(() =>
    validLibrarySubTabs.includes(externalSubTab as LibrarySubTab)
      ? (externalSubTab as LibrarySubTab)
      : 'dashboard'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur > 0 && validLibrarySubTabs.includes(externalSubTab as LibrarySubTab)) {
      setActiveSubTab(externalSubTab as LibrarySubTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(activeSubTab);
  }, [activeSubTab, onSubTabChange]);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [members, setMembers] = useState<LibraryMember[]>([]);
  const [digitalItems, setDigitalItems] = useState<LibraryDigitalItem[]>([]);
  const [transactions, setTransactions] = useState<LibraryTransaction[]>([]);
  const [requests, setRequests] = useState<LibraryRequest[]>([]);
  const [classLoans, setClassLoans] = useState<LibraryClassLoan[]>([]);
  const [librarians, setLibrarians] = useState<string[]>([]);
  const [readerLogs, setReaderLogs] = useState<LibraryReaderLog[]>([]);
  const [digitalVisits, setDigitalVisits] = useState<LibraryDigitalVisit[]>([]);
  const [soundOn, setSoundOn] = useState<boolean>(() => isLibraryFeedbackEnabled());
  const [geofenceRadiusMeters, setGeofenceRadiusMeters] = useState(200);
  const [requireGeofence, setRequireGeofence] = useState(true);
  const [qrToken, setQrToken] = useState('SRAENOY-LIB-QR-2026');
  const [schoolCoords, setSchoolCoords] = useState<{ lat: number; lon: number }>({
    lat: 0,
    lon: 0,
  });
  const [classes, setClasses] = useState<string[]>([]);
  const [studentsByClass, setStudentsByClass] = useState<Record<string, StudentDirEntry[]>>({});
  const [cabinets, setCabinets] = useState<LibraryCabinet[]>(DEFAULT_CABINETS);
  const [internalRules, setInternalRules] = useState<string[]>(DEFAULT_INTERNAL_RULES);
  const [lastOverdueReminderDate, setLastOverdueReminderDate] = useState<string | undefined>(undefined);
  const [adminCheckinBusy, setAdminCheckinBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Header & Table Search
  const [globalSearch, setGlobalSearch] = useState('');
  const [tableStatusFilter, setTableStatusFilter] = useState<
    'all' | 'available' | 'borrowed' | 'qr_labeled' | 'unlabeled'
  >('all');

  // QR Code Book Generator Form
  const [bookCode, setBookCode] = useState('LIB-2026-004');
  const [bookTitle, setBookTitle] = useState('បច្ចេកវិទ្យា AI ទំនើប');
  const [bookAuthor, setBookAuthor] = useState('សុខ វិបុល (ធ្នើរ A-02)');
  const [bookCategory, setBookCategory] = useState('ព័ត៌មានវិទ្យា');
  const [bookCopiesCount, setBookCopiesCount] = useState<number>(1);
  const [showInventoryBreakdown, setShowInventoryBreakdown] = useState(true);

  // Scanner & Borrow/Return State
  const [scannerInput, setScannerInput] = useState('');
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const [scanNotFoundCode, setScanNotFoundCode] = useState<string | null>(null);
  const [borrowerInput, setBorrowerInput] = useState('');
  const [dueDateInput, setDueDateInput] = useState(() => getDefaultDueDate());
  const scannerInputRef = useRef<HTMLInputElement | null>(null);
  const [dashCamOpen, setDashCamOpen] = useState(false);
  const [dashCamErr, setDashCamErr] = useState('');
  const dashScannerRef = useRef<Html5Qrcode | null>(null);
  const dashLastScanRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });

  // Batch QR Code Label Print State
  const [selectedBarcodeIds, setSelectedBarcodeIds] = useState<string[]>([]);
  const [labelColumns, setLabelColumns] = useState<3 | 4>(3);

  // OPAC State
  const [opacQuery, setOpacQuery] = useState('');
  const [opacCategory, setOpacCategory] = useState('ALL');
  const [opacStatus, setOpacStatus] = useState<'all' | 'available' | 'borrowed'>('all');

  // Digital Library Form
  const [digTitle, setDigTitle] = useState('');
  const [digAuthor, setDigAuthor] = useState('');
  const [digCategory, setDigCategory] = useState('ចំណេះដឹងទូទៅ');
  const [digFormat, setDigFormat] = useState<'PDF' | 'E-Book' | 'Video' | 'Link'>('PDF');
  const [digUrl, setDigUrl] = useState('');
  const [digDesc, setDigDesc] = useState('');
  const [digSearch, setDigSearch] = useState('');
  const [importingPortalId, setImportingPortalId] = useState<string | null>(null);

  // Member Management Form
  const [memCode, setMemCode] = useState('');
  const [memName, setMemName] = useState('');
  const [memRole, setMemRole] = useState<'សិស្ស' | 'គ្រូបង្រៀន' | 'បុគ្គលិក'>('សិស្ស');
  const [memClass, setMemClass] = useState('');
  const [memPhone, setMemPhone] = useState('');
  const [memSearch, setMemSearch] = useState('');
  const [importingStudents, setImportingStudents] = useState(false);

  // Reports State
  const [reportMonth, setReportMonth] = useState(() => getTodayIso().slice(0, 7));

  const applyLibraryResponse = useCallback(
    (res: LibraryApiResponse, initial = false) => {
      if (!res.success || !res.data) return;
      setBooks(res.data.books || []);
      setMembers(res.data.members || []);
      setDigitalItems(res.data.digitalItems || []);
      setTransactions(res.data.transactions || []);
      setRequests(res.data.requests || []);
      setClassLoans(res.data.classLoans || []);
      setLibrarians(res.data.librarians || []);
      if (onLibrariansChanged && Array.isArray(res.data.librarians)) {
        onLibrariansChanged(res.data.librarians);
      }
      setReaderLogs(res.data.readerLogs || []);
      setDigitalVisits(res.data.digitalVisits || []);
      if (typeof res.data.geofenceRadiusMeters === 'number') {
        setGeofenceRadiusMeters(res.data.geofenceRadiusMeters);
      }
      if (typeof res.data.requireGeofence === 'boolean') {
        setRequireGeofence(res.data.requireGeofence);
      }
      if (res.data.qrToken) setQrToken(res.data.qrToken);
      if (Array.isArray(res.data.cabinets) && res.data.cabinets.length > 0) {
        setCabinets(res.data.cabinets);
      }
      if (Array.isArray(res.data.internalRules) && res.data.internalRules.length > 0) {
        setInternalRules(res.data.internalRules);
      }
      if (res.data.lastOverdueReminderDate) {
        setLastOverdueReminderDate(res.data.lastOverdueReminderDate);
      }
      if (res.schoolCoords) setSchoolCoords(res.schoolCoords);
      if (res.classes) setClasses(res.classes);
      if (res.studentsByClass) setStudentsByClass(res.studentsByClass);
      if (initial) {
        setSelectedBarcodeIds((res.data.books || []).map((b) => b.id));
      }
    },
    [onLibrariansChanged]
  );

  const loadLibrary = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await apiGet<LibraryApiResponse>('/api/library');
        if (res.success && res.data) {
          applyLibraryResponse(res, !silent);
        }
      } catch {
        if (!silent) notify('មិនអាចទាញទិន្នន័យបណ្ណាល័យបានទេ!', 'error');
      } finally {
        if (silent) setRefreshing(false);
        else setLoading(false);
      }
    },
    [applyLibraryResponse, notify]
  );

  useEffect(() => {
    void loadLibrary(false);
  }, [loadLibrary, activeAcademicYear]);

  // Auto-poll every 12s so incoming student QR requests & reader logs appear live
  useEffect(() => {
    const id = window.setInterval(() => {
      void loadLibrary(true);
    }, 12000);
    return () => window.clearInterval(id);
  }, [loadLibrary]);

  const persistLibrary = useCallback(
    async (next: {
      books?: LibraryBook[];
      members?: LibraryMember[];
      digitalItems?: LibraryDigitalItem[];
      transactions?: LibraryTransaction[];
      requests?: LibraryRequest[];
      classLoans?: LibraryClassLoan[];
      librarians?: string[];
      readerLogs?: LibraryReaderLog[];
      cabinets?: LibraryCabinet[];
      internalRules?: string[];
      geofenceRadiusMeters?: number;
      requireGeofence?: boolean;
      qrToken?: string;
    }) => {
      setSaving(true);
      try {
        const res = await apiPost<LibraryApiResponse>('/api/library/save', {
          books: next.books ?? books,
          members: next.members ?? members,
          digitalItems: next.digitalItems ?? digitalItems,
          transactions: next.transactions ?? transactions,
          requests: next.requests ?? requests,
          classLoans: next.classLoans ?? classLoans,
          librarians: next.librarians ?? librarians,
          readerLogs: next.readerLogs ?? readerLogs,
          cabinets: next.cabinets ?? cabinets,
          internalRules: next.internalRules ?? internalRules,
          geofenceRadiusMeters: next.geofenceRadiusMeters ?? geofenceRadiusMeters,
          requireGeofence: next.requireGeofence ?? requireGeofence,
          qrToken: next.qrToken ?? qrToken,
        });
        if (!res.success) {
          notify(res.message || 'មិនអាចរក្សាទុកទិន្នន័យបណ្ណាល័យបានទេ!', 'error');
        }
      } catch {
        notify('មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេដើម្បីរក្សាទុកទិន្នន័យបានទេ!', 'error');
      } finally {
        setSaving(false);
      }
    },
    [
      books,
      members,
      digitalItems,
      transactions,
      requests,
      classLoans,
      librarians,
      readerLogs,
      cabinets,
      internalRules,
      geofenceRadiusMeters,
      requireGeofence,
      qrToken,
      notify,
    ]
  );

  const handleSaveGeofenceSettings = async (next: {
    geofenceRadiusMeters: number;
    requireGeofence: boolean;
  }) => {
    setGeofenceRadiusMeters(next.geofenceRadiusMeters);
    setRequireGeofence(next.requireGeofence);
    await persistLibrary(next);
    playLibraryFeedback('success');
    notify('បានរក្សាទុកការកំណត់ដែនទីតាំងបណ្ណាល័យរួចរាល់!', 'success');
  };

  const handleSaveLibrarians = async (nextLibrarians: string[]) => {
    setLibrarians(nextLibrarians);
    if (onLibrariansChanged) onLibrariansChanged(nextLibrarians);
    await persistLibrary({ librarians: nextLibrarians });
    playLibraryFeedback('success');
    notify(`បានរក្សាទុកបញ្ជីបណ្ណារក្ស (${toKhmerNum(nextLibrarians.length)} នាក់) រួចរាល់!`, 'success');
  };

  const handleDirectBorrow = async (payload: {
    studentId: string;
    className: string;
    bookCodes: string[];
    dueDate: string;
  }) => {
    try {
      const res = await apiPost<LibraryApiResponse>('/api/library/direct-borrow', {
        ...payload,
        handledBy: user.nameKh,
      });
      if (res.success && res.data) {
        applyLibraryResponse(res, false);
        playLibraryFeedback('success');
        notify(res.message || 'បានកត់ត្រាការខ្ចីសៀវភៅជោគជ័យ!', 'success');
      } else {
        playLibraryFeedback('error');
        notify(res.message || 'មិនអាចកត់ត្រាការខ្ចីសៀវភៅបានទេ!', 'error');
      }
    } catch {
      playLibraryFeedback('error');
      notify('មានបញ្ហាក្នុងការកត់ត្រាការខ្ចីសៀវភៅ!', 'error');
    }
  };

  const handleReturnClassLoan = async (loan: LibraryClassLoan) => {
    const ok = await confirmAction(
      `បញ្ជាក់ការទទួលសងសៀវភៅ (${toKhmerNum(loan.totalTypes)} ប្រភេទ · ${toKhmerNum(loan.totalCopies)} ក្បាល) ពី ${loan.staffName}?`,
      'ទទួលសងសៀវភៅសម្រាប់ថ្នាក់'
    );
    if (!ok) return;
    try {
      const res = await apiPost<LibraryApiResponse>(`/api/library/class-loans/${loan.id}/return`, {
        returnedBy: user.nameKh,
      });
      if (res.success && res.data) {
        applyLibraryResponse(res, false);
        playLibraryFeedback('success');
        notify(res.message || 'បានទទួលសងសៀវភៅរួចរាល់!', 'success');
      } else {
        playLibraryFeedback('error');
        notify(res.message || 'មិនអាចកត់ត្រាការសងបានទេ!', 'error');
      }
    } catch {
      playLibraryFeedback('error');
      notify('មានបញ្ហាក្នុងការកត់ត្រាការសង!', 'error');
    }
  };

  const handleReviewRequest = async (
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    reason?: string
  ) => {
    try {
      const res = await apiPost<LibraryApiResponse>(`/api/library/requests/${id}/review`, {
        decision,
        reason,
        reviewedBy: user.nameKh,
      });
      if (res.success && res.data) {
        applyLibraryResponse(res, false);
        notify(
          res.message ||
            (decision === 'APPROVED' ? 'បានយល់ព្រមសំណើជោគជ័យ!' : 'បានបដិសេធសំណើរួចរាល់!'),
          'success'
        );
      } else {
        notify(res.message || 'មិនអាចដំណើរការសំណើនេះបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការដំណើរការសំណើ!', 'error');
    }
  };

  const handleCheckinBadgeQr = async (badgeQrRaw: string) => {
    try {
      const res = await apiPost<LibraryApiResponse>('/api/library/reader-checkin', {
        badgeQrRaw,
        method: 'LIBRARIAN_BADGE_QR',
        recordedBy: user.nameKh,
      });
      if (res.success && res.data) {
        applyLibraryResponse(res, false);
        notify(res.message || 'បានកត់ត្រាអ្នកចូលអានជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'រកមិនឃើញព័ត៌មានសិស្សពី QR នេះទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការកត់ត្រាអ្នកចូលអាន!', 'error');
    }
  };

  const handleCheckinManual = async (studentId: string, className: string) => {
    try {
      const res = await apiPost<LibraryApiResponse>('/api/library/reader-checkin', {
        studentId,
        className,
        method: 'LIBRARIAN_MANUAL',
        recordedBy: user.nameKh,
      });
      if (res.success && res.data) {
        applyLibraryResponse(res, false);
        notify(res.message || 'បានកត់ត្រាអ្នកចូលអានជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចកត់ត្រាអ្នកចូលអានបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការកត់ត្រាអ្នកចូលអាន!', 'error');
    }
  };

  const handleQuickReturnBook = async (targetBook: LibraryBook) => {
    const ok = await confirmAction(
      `បញ្ជាក់ការទទួលសៀវភៅ «${targetBook.title}» (${targetBook.code}) ពី ${targetBook.borrower} សងចូលបណ្ណាល័យវិញ?`,
      'ទទួលសៀវភៅសងត្រឡប់'
    );
    if (!ok) return;
    const nowTs = getNowTimestamp();
    const nextBooks = books.map((b) =>
      b.id === targetBook.id
        ? {
            ...b,
            status: 'available' as const,
            borrower: '-',
            borrowerId: undefined,
            borrowerStudentId: undefined,
            borrowerClass: undefined,
            borrowedAt: undefined,
            dueDate: undefined,
          }
        : b
    );
    const txn: LibraryTransaction = {
      id: `TXN-${Date.now()}`,
      bookCode: targetBook.code,
      bookTitle: targetBook.title,
      memberName: targetBook.borrower || '-',
      memberCode: targetBook.borrowerId,
      className: targetBook.borrowerClass,
      action: 'RETURN',
      date: nowTs,
      handledBy: user.nameKh,
    };
    const nextTxns = [txn, ...transactions];
    setBooks(nextBooks);
    setTransactions(nextTxns);
    await persistLibrary({ books: nextBooks, transactions: nextTxns });
    notify(`បានទទួលសៀវភៅ «${targetBook.title}» សងចូលបណ្ណាល័យវិញរួចរាល់!`, 'success');
  };

  const stats = useMemo(() => {
    const today = getTodayIso();
    const total = books.length;
    const available = books.filter((b) => b.status === 'available').length;
    const borrowedBooks = books.filter((b) => b.status === 'borrowed');
    const borrowed = borrowedBooks.length;
    const qrLabeledCount = books.filter((b) => Boolean(b.qrLabeled)).length;
    const qrUnlabeledCount = total - qrLabeledCount;
    const distinctTitles = new Set(books.map((b) => b.title.trim().toLowerCase())).size;
    const overdueCount = borrowedBooks.filter((b) => computeOverdueDays(b.dueDate) > 0).length;
    const longBorrowedCount = borrowedBooks.filter(
      (b) => computeOverdueDays(b.dueDate) > 0 || computeBorrowedDays(b.borrowedAt) >= 5
    ).length;
    const pendingRequests = requests.filter((r) => r.status === 'PENDING').length;
    const todayReaders = readerLogs.filter((l) => l.date === today).length;
    const digitalVisitsCount = digitalVisits.length;
    return {
      total,
      available,
      borrowed,
      qrLabeledCount,
      qrUnlabeledCount,
      distinctTitles,
      overdueCount,
      longBorrowedCount,
      membersCount: members.length,
      pendingRequests,
      todayReaders,
      digitalVisitsCount,
    };
  }, [books, members.length, requests, readerLogs, digitalVisits]);

  const categoryInventory = useMemo(() => {
    const map = new Map<
      string,
      {
        category: string;
        total: number;
        qrLabeled: number;
        available: number;
        borrowed: number;
        titleSet: Set<string>;
      }
    >();
    books.forEach((b) => {
      const cat = (b.category || 'មិនទាន់កំណត់ប្រភេទ').trim() || 'មិនទាន់កំណត់ប្រភេទ';
      const entry = map.get(cat) || {
        category: cat,
        total: 0,
        qrLabeled: 0,
        available: 0,
        borrowed: 0,
        titleSet: new Set<string>(),
      };
      entry.total += 1;
      if (b.qrLabeled) entry.qrLabeled += 1;
      if (b.status === 'available') entry.available += 1;
      else entry.borrowed += 1;
      entry.titleSet.add(b.title.trim().toLowerCase());
      map.set(cat, entry);
    });
    return Array.from(map.values())
      .map((e) => ({
        category: e.category,
        total: e.total,
        qrLabeled: e.qrLabeled,
        available: e.available,
        borrowed: e.borrowed,
        distinctTitles: e.titleSet.size,
      }))
      .sort((a, b) => b.total - a.total);
  }, [books]);

  const visitCountsByTarget = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const v of digitalVisits) {
      if (v.targetId) counts[v.targetId] = (counts[v.targetId] || 0) + 1;
    }
    return counts;
  }, [digitalVisits]);

  const scannedBook = useMemo(() => {
    if (!scannedCode) return null;
    return books.find((b) => b.code.toUpperCase() === scannedCode.toUpperCase()) || null;
  }, [books, scannedCode]);

  const filteredDashboardBooks = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return books.filter((b) => {
      const matchQ =
        !q ||
        b.code.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.category || '').toLowerCase().includes(q) ||
        b.borrower.toLowerCase().includes(q);
      const matchStatus =
        tableStatusFilter === 'all'
          ? true
          : tableStatusFilter === 'qr_labeled'
            ? Boolean(b.qrLabeled)
            : tableStatusFilter === 'unlabeled'
              ? !b.qrLabeled
              : b.status === tableStatusFilter;
      return matchQ && matchStatus;
    });
  }, [books, globalSearch, tableStatusFilter]);

  const filteredOpacBooks = useMemo(() => {
    const q = opacQuery.trim().toLowerCase();
    return books.filter((b) => {
      const matchQ =
        !q ||
        b.code.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        (b.category || '').toLowerCase().includes(q);
      const matchCat = opacCategory === 'ALL' || (b.category || '') === opacCategory;
      const matchSt = opacStatus === 'all' || b.status === opacStatus;
      return matchQ && matchCat && matchSt;
    });
  }, [books, opacQuery, opacCategory, opacStatus]);

  const filteredDigital = useMemo(() => {
    const q = digSearch.trim().toLowerCase();
    return digitalItems.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        d.author.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        (d.description || '').toLowerCase().includes(q)
    );
  }, [digitalItems, digSearch]);

  const filteredMembers = useMemo(() => {
    const q = memSearch.trim().toLowerCase();
    return members.filter(
      (m) =>
        !q ||
        m.memberCode.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (m.className || '').toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [members, memSearch]);

  const reportTransactions = useMemo(() => {
    if (!reportMonth) return transactions;
    return transactions.filter((t) => (t.date || '').startsWith(reportMonth));
  }, [transactions, reportMonth]);

  const reportStats = useMemo(() => {
    const today = getTodayIso();
    const borrowCount = reportTransactions.filter((t) => t.action === 'BORROW').length;
    const returnCount = reportTransactions.filter((t) => t.action === 'RETURN').length;
    const overdueCount = books.filter(
      (b) => b.status === 'borrowed' && b.dueDate && b.dueDate < today
    ).length;
    return { borrowCount, returnCount, overdueCount };
  }, [reportTransactions, books]);

  const suggestNextCode = (list: LibraryBook[]) => {
    const yr = new Date().getFullYear();
    let maxNum = list.length;
    list.forEach((b) => {
      const m = b.code.match(/(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return `LIB-${yr}-${String(maxNum + 1).padStart(3, '0')}`;
  };

  // 1. Generate QR Code(s) & Save Book(s)
  const handleGenerateAndSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = bookCode.trim().toUpperCase();
    const cleanTitle = bookTitle.trim();
    const cleanAuthor = bookAuthor.trim() || 'មិនបញ្ជាក់';
    const copies = Math.max(1, Math.min(50, Math.floor(Number(bookCopiesCount) || 1)));
    const today = getTodayIso();

    if (!cleanCode || !cleanTitle) {
      notify('សូមបញ្ចូលលេខកូដ និងចំណងជើងសៀវភៅ!', 'warning');
      return;
    }

    const existingIdx = books.findIndex((b) => b.code.toUpperCase() === cleanCode);
    let nextBooks: LibraryBook[];

    if (existingIdx === -1) {
      const createdList: LibraryBook[] = [];
      let workingList = [...books];
      for (let i = 0; i < copies; i++) {
        const nextCode = i === 0 ? cleanCode : suggestNextCode(workingList);
        const item: LibraryBook = {
          id: `BOOK-${Date.now()}-${i}`,
          code: nextCode,
          title: cleanTitle,
          author: cleanAuthor,
          category: bookCategory,
          status: 'available',
          borrower: '-',
          createdAt: today,
          qrLabeled: true,
          qrGeneratedAt: today,
          qrPrintedCount: 0,
        };
        createdList.push(item);
        workingList.push(item);
      }
      nextBooks = workingList;
      setBooks(nextBooks);
      setSelectedBarcodeIds((prev) => [...prev, ...createdList.map((c) => c.id)]);
      await persistLibrary({ books: nextBooks });
      playLibraryFeedback('success');
      notify(
        copies === 1
          ? `បានបង្កើត QR Code (${cleanCode}) និងរក្សាទុកសៀវភៅជោគជ័យ!`
          : `បានបង្កើត QR Code ចំនួន ${toKhmerNum(copies)} ក្បាល (${createdList[0].code} – ${createdList[createdList.length - 1].code}) រួចរាល់!`,
        'success'
      );
      setBookCode(suggestNextCode(nextBooks));
      setBookCopiesCount(1);
    } else {
      nextBooks = books.map((b, i) =>
        i === existingIdx
          ? {
              ...b,
              title: cleanTitle,
              author: cleanAuthor,
              category: bookCategory,
              qrLabeled: true,
              qrGeneratedAt: b.qrGeneratedAt || today,
            }
          : b
      );
      setBooks(nextBooks);
      await persistLibrary({ books: nextBooks });
      playLibraryFeedback('success');
      notify(`បានធ្វើបច្ចុប្បន្នភាព QR Code (${cleanCode}) រួចរាល់!`, 'success');
    }
  };

  const handleToggleQrLabeled = async (book: LibraryBook) => {
    const nextState = !book.qrLabeled;
    const today = getTodayIso();
    const nextBooks = books.map((b) =>
      b.id === book.id
        ? {
            ...b,
            qrLabeled: nextState,
            qrGeneratedAt: nextState ? b.qrGeneratedAt || today : b.qrGeneratedAt,
          }
        : b
    );
    setBooks(nextBooks);
    await persistLibrary({ books: nextBooks });
    notify(
      nextState
        ? `បានសម្គាល់សៀវភៅ «${book.title}» ថាបានបិទ QR Code រួចហើយ!`
        : `បានដកសញ្ញាបិទ QR Code ចេញពី «${book.title}»`,
      'info'
    );
  };

  const handlePrintSingleBarcode = async (code: string, title: string, author?: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      notify('សូមបញ្ចូលលេខកូដសៀវភៅជាមុនសិន!', 'warning');
      return;
    }
    const payload = buildBookQrPayload(cleanCode, title);
    const qrDataUrl = await renderQrDataUrl(payload, 260);
    if (!qrDataUrl) {
      notify('មិនអាចបង្កើត QR Code សៀវភៅបានទេ!', 'error');
      return;
    }

    // Mark matching book as QR-labeled and increment print counter
    const matched = books.find((b) => b.code.toUpperCase() === cleanCode);
    if (matched) {
      const today = getTodayIso();
      const nextBooks = books.map((b) =>
        b.id === matched.id
          ? {
              ...b,
              qrLabeled: true,
              qrGeneratedAt: b.qrGeneratedAt || today,
              qrPrintedCount: (b.qrPrintedCount || 0) + 1,
            }
          : b
      );
      setBooks(nextBooks);
      void persistLibrary({ books: nextBooks });
    }

    await printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>QR Code ${escapeHtml(cleanCode)}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Siemreap&display=swap');
        @page { margin: 6mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; margin: 0; padding: 8px; background: #fff; }
        .sticker { display: inline-flex; flex-direction: column; align-items: center; border: 1.5px dashed #475569; border-radius: 8px; padding: 10px 14px; text-align: center; width: 58mm; }
        .school { font-size: 7.5pt; font-weight: 700; color: #0f766e; }
        .title { font-size: 9pt; font-weight: 700; color: #0f172a; margin: 3px 0 2px; line-height: 1.3; }
        .author { font-size: 7.5pt; color: #475569; margin-bottom: 6px; }
        .qr { width: 32mm; height: 32mm; display: block; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px; }
        .code { font-family: ui-monospace, monospace; font-size: 9.5pt; font-weight: 700; color: #0f172a; margin-top: 4px; letter-spacing: 0.4px; }
      </style></head><body>
      <div class="sticker">
        <div class="school">${escapeHtml(schoolName)}</div>
        <div class="title">${escapeHtml(title || cleanCode)}</div>
        ${author ? `<div class="author">${escapeHtml(author)}</div>` : ''}
        <img src="${qrDataUrl}" alt="QR ${escapeHtml(cleanCode)}" class="qr" />
        <div class="code">${escapeHtml(cleanCode)}</div>
      </div></body></html>`);
  };

  const handlePrintBatchBarcodes = async () => {
    const chosen = books.filter((b) => selectedBarcodeIds.includes(b.id));
    if (chosen.length === 0) {
      notify('សូមជ្រើសរើសសៀវភៅយ៉ាងតិច ១ ក្បាលសម្រាប់ព្រីន QR Code!', 'warning');
      return;
    }

    const qrEntries = await Promise.all(
      chosen.map(async (b) => ({
        book: b,
        qr: await renderQrDataUrl(buildBookQrPayload(b.code, b.title), 220),
      }))
    );

    // Mark all printed books as QR-labeled and increment print count
    const today = getTodayIso();
    const chosenIdSet = new Set(chosen.map((b) => b.id));
    const nextBooks = books.map((b) =>
      chosenIdSet.has(b.id)
        ? {
            ...b,
            qrLabeled: true,
            qrGeneratedAt: b.qrGeneratedAt || today,
            qrPrintedCount: (b.qrPrintedCount || 0) + 1,
          }
        : b
    );
    setBooks(nextBooks);
    void persistLibrary({ books: nextBooks });

    const qrSizeMm = labelColumns === 4 ? 26 : 31;
    const cardsHtml = qrEntries
      .map(
        ({ book: b, qr }) => `<div class="label-card">
          <div class="school">${escapeHtml(schoolName)}</div>
          <div class="title">${escapeHtml(b.title)}</div>
          <div class="author">${escapeHtml(b.author)}</div>
          <img src="${qr}" alt="QR ${escapeHtml(b.code)}" class="qr" />
          <div class="code">${escapeHtml(b.code)}</div>
        </div>`
      )
      .join('');

    await printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>សន្លឹក QR Code បិទលើសៀវភៅ (${chosen.length} ក្បាល)</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Siemreap&display=swap');
        @page { size: A4 portrait; margin: 8mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; margin: 0; background: #fff; }
        .grid { display: grid; grid-template-columns: repeat(${labelColumns}, 1fr); gap: 6px; }
        .label-card { border: 1px dashed #64748b; border-radius: 6px; padding: 7px 6px; text-align: center; break-inside: avoid; page-break-inside: avoid; display: flex; flex-direction: column; align-items: center; }
        .school { font-size: 7pt; font-weight: 700; color: #0f766e; }
        .title { font-size: 8.2pt; font-weight: 700; color: #0f172a; margin: 2px 0; line-height: 1.25; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .author { font-size: 7pt; color: #475569; margin-bottom: 4px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .qr { width: ${qrSizeMm}mm; height: ${qrSizeMm}mm; display: block; border: 1px solid #e2e8f0; border-radius: 4px; padding: 1.5px; }
        .code { font-family: ui-monospace, monospace; font-size: 8.5pt; font-weight: 700; color: #0f172a; margin-top: 3px; }
      </style></head><body><div class="grid">${cardsHtml}</div></body></html>`);
  };

  // 2. Scanner & Borrow / Return (supports QR payload "BOOK:CODE | TITLE" or plain code)
  const triggerScan = useCallback(
    (rawCode: string) => {
      const clean = extractBookCodeFromQr(rawCode);
      if (!clean) return;
      const found = books.find((b) => b.code.toUpperCase() === clean);
      if (!found) {
        setScannedCode(null);
        setScanNotFoundCode(clean);
        playLibraryFeedback('error');
        return;
      }
      setScanNotFoundCode(null);
      setScannedCode(found.code);
      playLibraryFeedback('scan');
    },
    [books]
  );

  const triggerScanRef = useRef(triggerScan);
  triggerScanRef.current = triggerScan;

  useEffect(() => {
    if (!dashCamOpen) return;
    let cancelled = false;
    setDashCamErr('');
    const timer = window.setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('librarian-dashboard-qr-scanner');
        dashScannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            const clean = extractBookCodeFromQr(decodedText);
            if (!clean) return;
            const now = Date.now();
            if (
              dashLastScanRef.current.val === clean &&
              now - dashLastScanRef.current.ts < 1800
            ) {
              return;
            }
            dashLastScanRef.current = { val: clean, ts: now };
            setScannerInput(clean);
            triggerScanRef.current(clean);
          },
          () => {}
        );
      } catch {
        if (!cancelled) {
          setDashCamErr(
            'មិនអាចបើកកាមេរ៉ាស្កែន QR Code បានទេ សូមអនុញ្ញាតសិទ្ធិកាមេរ៉ា ឬវាយលេខកូដសៀវភៅដោយផ្ទាល់។'
          );
        }
      }
    }, 100);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      const inst = dashScannerRef.current;
      dashScannerRef.current = null;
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
  }, [dashCamOpen]);

  const handleQuickScanFromTable = (code: string) => {
    setActiveSubTab('dashboard');
    setScannerInput(code);
    triggerScan(code);
    window.setTimeout(() => {
      scannerInputRef.current?.focus();
    }, 60);
  };

  const handleConfirmBorrow = async () => {
    if (!scannedBook) return;
    const cleanBorrower = borrowerInput.trim();
    if (!cleanBorrower) {
      notify('សូមបញ្ចូលឈ្មោះ ឬស្កែនកាតអ្នកខ្ចីជាមុនសិន!', 'warning');
      return;
    }

    const matchedMember = members.find(
      (m) =>
        m.memberCode.toUpperCase() === cleanBorrower.toUpperCase() ||
        `${m.name} (${m.memberCode})` === cleanBorrower
    );
    const displayBorrower = matchedMember
      ? `${matchedMember.name} (${matchedMember.memberCode}${matchedMember.className ? ` · ${matchedMember.className}` : ''})`
      : cleanBorrower;

    const nowTs = getNowTimestamp();
    const today = getTodayIso();

    const nextBooks = books.map((b) =>
      b.code === scannedBook.code
        ? {
            ...b,
            status: 'borrowed' as const,
            borrower: displayBorrower,
            borrowerId: matchedMember?.memberCode,
            borrowedAt: today,
            dueDate: dueDateInput || getDefaultDueDate(),
          }
        : b
    );
    const txn: LibraryTransaction = {
      id: `TXN-${Date.now()}`,
      bookCode: scannedBook.code,
      bookTitle: scannedBook.title,
      memberName: displayBorrower,
      memberCode: matchedMember?.memberCode,
      action: 'BORROW',
      date: nowTs,
      dueDate: dueDateInput || getDefaultDueDate(),
      handledBy: user.nameKh,
    };
    const nextTxns = [txn, ...transactions];
    setBooks(nextBooks);
    setTransactions(nextTxns);
    setBorrowerInput('');
    await persistLibrary({ books: nextBooks, transactions: nextTxns });
    notify(`បានកត់ត្រាការខ្ចីសៀវភៅ «${scannedBook.title}» ជូន ${displayBorrower} រួចរាល់!`, 'success');
  };

  const handleConfirmReturn = async () => {
    if (!scannedBook) return;
    const prevBorrower = scannedBook.borrower;
    const prevBorrowerId = scannedBook.borrowerId;
    const nowTs = getNowTimestamp();

    const nextBooks = books.map((b) =>
      b.code === scannedBook.code
        ? {
            ...b,
            status: 'available' as const,
            borrower: '-',
            borrowerId: undefined,
            borrowedAt: undefined,
            dueDate: undefined,
          }
        : b
    );
    const txn: LibraryTransaction = {
      id: `TXN-${Date.now()}`,
      bookCode: scannedBook.code,
      bookTitle: scannedBook.title,
      memberName: prevBorrower || '-',
      memberCode: prevBorrowerId,
      action: 'RETURN',
      date: nowTs,
      handledBy: user.nameKh,
    };
    const nextTxns = [txn, ...transactions];
    setBooks(nextBooks);
    setTransactions(nextTxns);
    await persistLibrary({ books: nextBooks, transactions: nextTxns });
    notify(`បានទទួលសៀវភៅ «${scannedBook.title}» សងចូលបណ្ណាល័យវិញរួចរាល់!`, 'success');
  };

  const handleDeleteBook = async (book: LibraryBook) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបសៀវភៅ «${book.title}» (${book.code}) ចេញពីប្រព័ន្ធមែនទេ?`,
      'បញ្ជាក់ការលុបសៀវភៅ',
      true
    );
    if (!ok) return;
    const nextBooks = books.filter((b) => b.id !== book.id);
    setBooks(nextBooks);
    if (scannedCode === book.code) setScannedCode(null);
    setSelectedBarcodeIds((prev) => prev.filter((id) => id !== book.id));
    await persistLibrary({ books: nextBooks });
    notify('បានលុបសៀវភៅចេញពីបញ្ជីរួចរាល់!', 'success');
  };

  // 4. Digital Library Handlers
  const handleAddDigitalItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!digTitle.trim() || !digUrl.trim()) {
      notify('សូមបញ្ចូលចំណងជើង និងតំណភ្ជាប់ (URL) ឯកសារឌីជីថល!', 'warning');
      return;
    }
    const item: LibraryDigitalItem = {
      id: `DIG-${Date.now()}`,
      title: digTitle.trim(),
      author: digAuthor.trim() || 'មិនបញ្ជាក់',
      category: digCategory,
      format: digFormat,
      url: digUrl.trim().startsWith('http') ? digUrl.trim() : `https://${digUrl.trim()}`,
      description: digDesc.trim(),
      addedAt: getTodayIso(),
    };
    const nextItems = [item, ...digitalItems];
    setDigitalItems(nextItems);
    setDigTitle('');
    setDigAuthor('');
    setDigUrl('');
    setDigDesc('');
    await persistLibrary({ digitalItems: nextItems });
    notify('បានបន្ថែមឯកសារបណ្ណាល័យឌីជីថលជោគជ័យ!', 'success');
  };

  const handleDeleteDigitalItem = async (item: LibraryDigitalItem) => {
    const ok = await confirmAction(`លុបឯកសារ «${item.title}» ចេញពីបណ្ណាល័យឌីជីថល?`, 'បញ្ជាក់ការលុប', true);
    if (!ok) return;
    const nextItems = digitalItems.filter((d) => d.id !== item.id);
    setDigitalItems(nextItems);
    await persistLibrary({ digitalItems: nextItems });
    notify('បានលុបឯកសារឌីជីថលរួចរាល់!', 'success');
  };

  const handleImportFromPortal = async (portal: DigitalLibraryPortal) => {
    setImportingPortalId(portal.id);
    try {
      const res = await apiPost<LibraryApiResponse>('/api/library/digital/import-source', {
        portalId: portal.id,
      });
      if (res.success && res.data) {
        setDigitalItems(res.data.digitalItems || []);
        playLibraryFeedback('success');
        notify(res.message || `បានទាញយកឯកសារពី ${portal.shortName} រួចរាល់!`, 'success');
      } else {
        playLibraryFeedback('error');
        notify(res.message || 'មិនអាចទាញឯកសារពីប្រភពនេះបានទេ!', 'error');
      }
    } catch (err: any) {
      playLibraryFeedback('error');
      notify(err?.message || 'មិនអាចទាញឯកសារពីប្រភពនេះបានទេ!', 'error');
    } finally {
      setImportingPortalId(null);
    }
  };

  // 5. Member Management Handlers
  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = memName.trim();
    const cleanCode =
      memCode.trim().toUpperCase() || `MEM-${String(members.length + 1).padStart(3, '0')}`;
    if (!cleanName) {
      notify('សូមបញ្ចូលឈ្មោះសមាជិក!', 'warning');
      return;
    }
    if (members.some((m) => m.memberCode.toUpperCase() === cleanCode)) {
      notify(`លេខកូដសមាជិក ${cleanCode} មានរួចហើយ!`, 'warning');
      return;
    }
    const member: LibraryMember = {
      id: `MEM-${Date.now()}`,
      memberCode: cleanCode,
      name: cleanName,
      role: memRole,
      className: memClass.trim(),
      phone: memPhone.trim(),
      createdAt: getTodayIso(),
    };
    const nextMembers = [member, ...members];
    setMembers(nextMembers);
    setMemCode('');
    setMemName('');
    setMemClass('');
    setMemPhone('');
    await persistLibrary({ members: nextMembers });
    notify(`បានចុះឈ្មោះសមាជិក «${cleanName}» (${cleanCode}) ជោគជ័យ!`, 'success');
  };

  const handleImportStudentsAsMembers = async () => {
    const ok = await confirmReplaceOnImport(confirmAction, 'សមាជិកបណ្ណាល័យ (សិស្ស)');
    if (!ok) return;
    setImportingStudents(true);
    try {
      const res = await apiPost<LibraryApiResponse>('/api/library/import-students', {
        mode: 'replace',
      });
      if (res.success && res.data) {
        setMembers(res.data.members || []);
        notify(res.message || 'បានទាញសិស្សចូលបញ្ជីសមាជិកបណ្ណាល័យជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចទាញទិន្នន័យសិស្សបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការទាញទិន្នន័យសិស្ស!', 'error');
    } finally {
      setImportingStudents(false);
    }
  };

  const handleDeleteMember = async (member: LibraryMember) => {
    const ok = await confirmAction(
      `លុបសមាជិក «${member.name}» (${member.memberCode}) ចេញពីបញ្ជី?`,
      'បញ្ជាក់ការលុបសមាជិក',
      true
    );
    if (!ok) return;
    const nextMembers = members.filter((m) => m.id !== member.id);
    setMembers(nextMembers);
    await persistLibrary({ members: nextMembers });
    notify('បានលុបសមាជិករួចរាល់!', 'success');
  };

  const handlePrintMemberCard = async (member: LibraryMember) => {
    const qrDataUrl = await renderQrDataUrl(`MEMBER:${member.memberCode} | ${member.name}`, 220);
    await printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>កាតសមាជិក ${escapeHtml(member.memberCode)}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap');
        @page { margin: 10mm; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        body { font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; margin: 0; padding: 12px; background: #fff; }
        .card { width: 88mm; border: 1.5px solid #0f172a; border-radius: 10px; overflow: hidden; }
        .head { background: #0f172a; color: #fff; padding: 8px 12px; text-align: center; }
        .head h4 { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; font-size: 10pt; margin: 0; }
        .head p { font-size: 8.5pt; margin: 2px 0 0; color: #99f6e4; }
        .body { padding: 10px 12px; text-align: center; }
        .name { font-size: 11pt; font-weight: 700; color: #0f172a; }
        .meta { font-size: 9pt; color: #475569; margin: 3px 0 8px; }
        .qr { width: 28mm; height: 28mm; display: block; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 6px; padding: 2px; }
        .code { font-family: ui-monospace, monospace; font-size: 9.5pt; font-weight: 700; color: #0f172a; margin-top: 4px; }
      </style></head><body>
      <div class="card">
        <div class="head">
          <h4>កាតសមាជិកបណ្ណាល័យ</h4>
          <p>${escapeHtml(schoolName)}</p>
        </div>
        <div class="body">
          <div class="name">${escapeHtml(member.name)}</div>
          <div class="meta">${escapeHtml(member.role)}${member.className ? ` · ថ្នាក់ ${escapeHtml(member.className)}` : ''}</div>
          <img src="${qrDataUrl}" alt="QR ${escapeHtml(member.memberCode)}" class="qr" />
          <div class="code">${escapeHtml(member.memberCode)}</div>
        </div>
      </div></body></html>`);
  };

  // 6. Reports Export & Print
  const handleExportReportExcel = () => {
    if (reportTransactions.length === 0) {
      notify('មិនមានប្រតិបត្តិការសម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }
    const rows = reportTransactions.map((t, idx) => ({
      'ល.រ': idx + 1,
      'កាលបរិច្ឆេទ': t.date,
      'ប្រភេទប្រតិបត្តិការ':
        t.action === 'BORROW' ? 'ខ្ចីសៀវភៅ' : t.action === 'RENEW' ? 'ខ្ចីបន្ត' : 'សងសៀវភៅ',
      'លេខកូដសៀវភៅ': t.bookCode,
      'ចំណងជើងសៀវភៅ': t.bookTitle,
      'អ្នកខ្ចី / សមាជិក': t.memberName,
      'កំណត់ថ្ងៃសង': t.dueDate || '-',
      'បណ្ណារក្ស': t.handledBy || '-',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'របាយការណ៍បណ្ណាល័យ');
    XLSX.writeFile(wb, `របាយការណ៍បណ្ណាល័យ_${reportMonth || 'ទាំងអស់'}.xlsx`);
    notify('បានទាញយករបាយការណ៍ Excel រួចរាល់!', 'success');
    void confirmClearModuleAfterExport({
      moduleKey: 'library_transactions',
      moduleLabel: 'ប្រវត្តិខ្ចី-សង និងចូលអានបណ្ណាល័យ',
      user,
      auth: { isAdmin: user.isAdmin, isLibrarian: true, canManage: true },
      confirmAction,
      notify,
      onCleared: () => {
        void loadLibrary(true);
      },
    });
  };

  const handlePrintMonthlyReport = () => {
    const rowsHtml = reportTransactions
      .map(
        (t, idx) => `<tr>
          <td class="tc">${toKhmerNum(idx + 1)}</td>
          <td class="tc">${escapeHtml(t.date)}</td>
          <td class="tc">${t.action === 'BORROW' ? 'ខ្ចីសៀវភៅ' : t.action === 'RENEW' ? 'ខ្ចីបន្ត' : 'សងសៀវភៅ'}</td>
          <td class="tc">${escapeHtml(t.bookCode)}</td>
          <td>${escapeHtml(t.bookTitle)}</td>
          <td>${escapeHtml(t.memberName)}</td>
          <td class="tc">${escapeHtml(t.dueDate || '-')}</td>
          <td>${escapeHtml(t.handledBy || '-')}</td>
        </tr>`
      )
      .join('');

    printHtmlViaIframe(`<!DOCTYPE html><html lang="km"><head><meta charset="UTF-8" />
      <title>របាយការណ៍បណ្ណាល័យប្រចាំខែ</title>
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
      <h2>របាយការណ៍ប្រតិបត្តិការបណ្ណាល័យ — ${escapeHtml(schoolName)}</h2>
      <div class="sub">ប្រចាំខែ៖ ${escapeHtml(reportMonth || 'ទាំងអស់')} · ខ្ចីសរុប៖ ${toKhmerNum(reportStats.borrowCount)} ដង · សងសរុប៖ ${toKhmerNum(reportStats.returnCount)} ដង · កំពុងខ្ចី៖ ${toKhmerNum(stats.borrowed)} ក្បាល</div>
      <table>
        <thead><tr>
          <th>ល.រ</th><th>កាលបរិច្ឆេទ</th><th>ប្រតិបត្តិការ</th><th>លេខកូដ</th>
          <th>ចំណងជើងសៀវភៅ</th><th>អ្នកខ្ចី / សមាជិក</th><th>ថ្ងៃកំណត់សង</th><th>បណ្ណារក្ស</th>
        </tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="8" class="tc">មិនមានប្រតិបត្តិការក្នុងខែនេះទេ</td></tr>'}</tbody>
      </table></body></html>`);
  };

  const navItems: Array<{
    id: LibrarySubTab;
    label: string;
    desc: string;
    colorKey: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    {
      id: 'dashboard',
      label: 'ផ្ទាំងគ្រប់គ្រង & បញ្ជីសៀវភៅ',
      desc: 'ទិដ្ឋភាពសរុប បញ្ជីសៀវភៅក្នុងស្តុក និងការស្កែនបារកូដ',
      colorKey: 'teal',
      icon: LayoutDashboard,
      badge: stats.total,
    },
    {
      id: 'direct_borrow',
      label: 'ចូលអាន & ខ្ចីផ្ទាល់ (អត់ទូរស័ព្ទ)',
      desc: 'កត់ត្រាសិស្សចូលអាន និងខ្ចីសៀវភៅផ្ទាល់នៅតុបណ្ណារក្ស',
      colorKey: 'blue',
      icon: ScanLine,
    },
    {
      id: 'textbooks_bulk',
      label: 'សៀវភៅសិក្សាគោល & Excel QR',
      desc: 'គ្រប់គ្រងសៀវភៅសិក្សាគោល នាំចូល Excel និងបោះពុម្ព QR ច្រើន',
      colorKey: 'indigo',
      icon: BookMarked,
    },
    {
      id: 'damaged_lost',
      label: 'ខូចខាត/បាត់ & រំលឹក Telegram',
      desc: 'តាមដានសៀវភៅខូចខាត បាត់ និងផ្ញើសាររំលឹកហួសកំណត់',
      colorKey: 'rose',
      icon: AlertTriangle,
      badge: books.filter((b) => b.status === 'damaged' || b.status === 'lost').length + stats.overdueCount,
    },
    {
      id: 'map_directory',
      label: 'ផែនទីទូរ & បញ្ជីទីតាំង QR',
      desc: 'កំណត់ទូរដាក់សៀវភៅ និងបោះពុម្ព QR សម្គាល់ទីតាំងធ្នើរ',
      colorKey: 'cyan',
      icon: Layers,
    },
    {
      id: 'internal_rules',
      label: 'បទបញ្ជាផ្ទៃក្នុងបណ្ណាល័យ',
      desc: 'កែសម្រួល និងបោះពុម្ពបទបញ្ជាផ្ទៃក្នុងសម្រាប់បិទតាំង',
      colorKey: 'amber',
      icon: Tag,
    },
    {
      id: 'qr_checkin',
      label: 'QR Code & កំណត់បណ្ណារក្ស',
      desc: 'បោះពុម្ព QR ចូលអាន ការកំណត់ GPS និងសមាសភាពបណ្ណារក្ស',
      colorKey: 'violet',
      icon: QrCode,
    },
    {
      id: 'approvals',
      label: 'សំណើខ្ចី-សង-ខ្ចីបន្ត',
      desc: 'អនុម័តសំណើខ្ចី-សងពីសិស្ស និងគ្រូបង្រៀន',
      colorKey: 'rose',
      icon: ClipboardCheck,
      badge: stats.pendingRequests,
    },
    {
      id: 'readers',
      label: 'បញ្ជីអ្នកចូលអាន & តាមថ្នាក់',
      desc: 'ស្ថិតិអ្នកចូលអានប្រចាំថ្ងៃ និងប្រចាំខែតាមថ្នាក់',
      colorKey: 'emerald',
      icon: UserCheck,
      badge: stats.todayReaders,
    },
    {
      id: 'loans',
      label: 'សៀវភៅខ្ចី & ផុតកំណត់',
      desc: 'តាមដានសៀវភៅកំពុងខ្ចី និងសៀវភៅហួសកាលបរិច្ឆេទសង',
      colorKey: 'amber',
      icon: BookCheck,
      badge: stats.overdueCount > 0 ? stats.overdueCount : stats.borrowed + classLoans.filter((l) => l.status === 'active').length,
    },
    {
      id: 'barcode',
      label: 'បង្កើត & ព្រីន QR Code សៀវភៅ',
      desc: 'បង្កើតលេខកូដ QR សៀវភៅ និងបោះពុម្ពស្លាកបិទលើសៀវភៅ',
      colorKey: 'blue',
      icon: QrCode,
      badge: stats.qrLabeledCount,
    },
    {
      id: 'opac',
      label: 'ស្វែងរកសៀវភៅ (OPAC)',
      desc: 'ស្វែងរកសៀវភៅតាមចំណងជើង អ្នកនិពន្ធ ប្រភេទ និងស្ថានភាព',
      colorKey: 'cyan',
      icon: Search,
    },
    {
      id: 'digital',
      label: 'បណ្ណាល័យឌីជីថល',
      desc: 'ឯកសារអេឡិចត្រូនិក PDF វីដេអូ និងប្រភពសិក្សាអនឡាញ',
      colorKey: 'indigo',
      icon: Globe,
    },
    {
      id: 'digital_stats',
      label: 'ស្ថិតិបណ្ណាល័យឌីជីថល',
      desc: 'តាមដានចំនួនអ្នកចូលមើល និងអានធនធានឌីជីថល',
      colorKey: 'fuchsia',
      icon: MousePointerClick,
      badge: stats.digitalVisitsCount,
    },
    {
      id: 'members',
      label: 'គ្រប់គ្រងសមាជិក',
      desc: 'ចុះឈ្មោះសមាជិក និងបោះពុម្ពកាត QR សមាជិកបណ្ណាល័យ',
      colorKey: 'teal',
      icon: Users,
    },
    {
      id: 'reports',
      label: 'របាយការណ៍ប្រចាំខែ',
      desc: 'ទាញយក Excel និងបោះពុម្ពរបាយការណ៍ខ្ចី-សងប្រចាំខែ',
      colorKey: 'emerald',
      icon: BarChart3,
    },
  ];

  const handleAdminReadingCheckin = async () => {
    setAdminCheckinBusy(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>('/api/library/staff/checkin', {
        staffName: user.nameKh,
        staffRole: user.isAdmin ? 'Admin / បណ្ណារក្ស' : user.duty || 'បណ្ណារក្ស',
        method: 'STAFF_BUTTON',
      });
      if (res.success) {
        playLibraryFeedback('success');
        notify(res.message || 'បានកត់ត្រាការចូលអានបណ្ណាល័យជោគជ័យ!', 'success');
        await loadLibrary(true);
      } else {
        notify(res.message || 'មិនអាចកត់ត្រាការចូលអានបានទេ!', 'error');
      }
    } finally {
      setAdminCheckinBusy(false);
    }
  };

  const handleManualStudentReadingCheckin = async (payload: {
    studentId: string;
    studentCode: string;
    studentName: string;
    className: string;
  }) => {
    const res = await apiPost<{ success: boolean; message?: string }>(
      '/api/library/student-manual-checkin',
      {
        ...payload,
        recordedBy: user.nameKh,
      }
    );
    if (res.success) {
      playLibraryFeedback('success');
      notify(res.message || 'បានកត់ត្រាសិស្សចូលអានបណ្ណាល័យជោគជ័យ!', 'success');
      await loadLibrary(true);
    } else {
      notify(res.message || 'មិនអាចកត់ត្រាការចូលអានបានទេ!', 'error');
    }
  };

  const libLauncherItems: LauncherItem[] = navItems.map((it) => ({
    id: it.id,
    label: it.label,
    desc: it.desc,
    icon: it.icon,
    colorKey: it.colorKey,
    badge: typeof it.badge === 'number' && it.badge > 0 ? toKhmerNum(it.badge) : undefined,
  }));
  const activeLibLabel =
    navItems.find((it) => it.id === activeSubTab)?.label || 'បណ្ណាល័យស្មាត';

  const libQuickActions = (
    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 shrink-0">
      {saving && (
        <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          កំពុងរក្សាទុក...
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          const next = !soundOn;
          setSoundOn(next);
          setLibraryFeedbackEnabled(next);
          if (next) playLibraryFeedback('tap');
        }}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-semibold transition"
        title={soundOn ? 'បិទសម្លេង និងរំញ័រ' : 'បើកសម្លេង និងរំញ័រ'}
      >
        {soundOn ? (
          <Volume2 className="w-3.5 h-3.5 text-teal-700" />
        ) : (
          <VolumeX className="w-3.5 h-3.5 text-slate-400" />
        )}
        <span className="hidden xl:inline">{soundOn ? 'សម្លេង/ញ័រ' : 'បិទសម្លេង'}</span>
      </button>
      <button
        type="button"
        disabled={adminCheckinBusy}
        onClick={handleAdminReadingCheckin}
        className="nav-btn-animated inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition whitespace-nowrap disabled:opacity-50"
        title="កត់ត្រាការចូលអានក្នុងបណ្ណាល័យសម្រាប់ Admin / បណ្ណារក្ស"
      >
        {adminCheckinBusy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <UserCheck className="w-3.5 h-3.5 nav-icon-animated" />
        )}
        <span>ចូលអានបណ្ណាល័យ (Admin)</span>
      </button>
      {onSwitchToStaffView && (
        <button
          type="button"
          onClick={() => {
            playLibraryFeedback('tap');
            onSwitchToStaffView();
          }}
          className="nav-btn-animated inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold transition whitespace-nowrap"
        >
          <BookOpen className="w-3.5 h-3.5 nav-icon-animated" />
          ទិដ្ឋភាពបុគ្គលិក
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          playLibraryFeedback('tap');
          void loadLibrary(true);
        }}
        disabled={refreshing}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 font-semibold transition"
        title="ធ្វើបច្ចុប្បន្នភាពទិន្នន័យបណ្ណាល័យ"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
        <span className="hidden sm:inline">ផ្ទុកឡើងវិញ</span>
      </button>
    </div>
  );

  if (showLauncher) {
    return (
      <ModuleLauncherGrid
        title={`បណ្ណាល័យស្មាត — ${schoolName}`}
        subtitle={`សៀវភៅសរុប ${toKhmerNum(stats.total)} · កំពុងខ្ចី ${toKhmerNum(stats.borrowed)} · សំណើរង់ចាំ ${toKhmerNum(stats.pendingRequests)} · អ្នកអានថ្ងៃនេះ ${toKhmerNum(stats.todayReaders)}`}
        headerIcon={<BookOpen className="w-6 h-6" />}
        headerColorKey="teal"
        columns={3}
        items={libLauncherItems}
        topRightExtra={libQuickActions}
        onSelect={(id) => {
          playLibraryFeedback('tap');
          setActiveSubTab(id as LibrarySubTab);
          setShowLauncher(false);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <ModuleBackBar
        onBack={() => setShowLauncher(true)}
        moduleTitle="បណ្ណាល័យស្មាត"
        activeLabel={activeLibLabel}
        rightExtra={libQuickActions}
      />
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden min-h-[70vh] flex flex-col">
      {/* Main Workspace Viewport */}
      <div className="flex-1 min-w-0 bg-slate-50/70 flex flex-col">
        {/* Top Bar */}
        <div className="bg-white border-b border-slate-200 px-4 py-3 md:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={activeSubTab === 'opac' ? opacQuery : globalSearch}
                onChange={(e) => {
                  if (activeSubTab === 'opac') setOpacQuery(e.target.value);
                  else setGlobalSearch(e.target.value);
                }}
                placeholder="ស្វែងរកចំណងជើង, អ្នកនិពន្ធ ឬលេខកូដ QR សៀវភៅ..."
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-teal-500"
              />
              {(activeSubTab === 'opac' ? opacQuery : globalSearch) && (
                <button
                  type="button"
                  onClick={() =>
                    activeSubTab === 'opac' ? setOpacQuery('') : setGlobalSearch('')
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="សម្អាត"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                if (activeSubTab !== 'dashboard' && activeSubTab !== 'opac') {
                  setOpacQuery(globalSearch);
                  setActiveSubTab('opac');
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap shrink-0"
            >
              ស្វែងរក
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
            <span className="font-semibold text-slate-800 whitespace-nowrap">
              បណ្ណារក្ស៖ {user.nameKh}
            </span>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 md:p-6 space-y-5 flex-1">
          {loading ? (
            <div className="py-16 flex items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
              <span>កំពុងផ្ទុកប្រព័ន្ធបណ្ណាល័យ...</span>
            </div>
          ) : (
            <>
              {/* DIRECT BORROW & MANUAL READING CHECK-IN FOR STUDENTS WITHOUT SMARTPHONES */}
              {activeSubTab === 'direct_borrow' && (
                <LibraryDirectBorrowPanel
                  classes={classes}
                  studentsByClass={studentsByClass}
                  availableBooks={books.filter((b) => b.status === 'available')}
                  onDirectBorrow={handleDirectBorrow}
                  onManualStudentCheckin={handleManualStudentReadingCheckin}
                  onNotify={notify}
                />
              )}

              {/* CORE TEXTBOOKS COUNTER, STRUCTURED QR GENERATOR & EXCEL BULK IMPORT */}
              {activeSubTab === 'textbooks_bulk' && (
                <LibraryTextbooksBulkQrPanel
                  books={books}
                  cabinets={cabinets}
                  orgInfo={orgInfo}
                  onReloadLibrary={() => loadLibrary(true)}
                  onNotify={notify}
                />
              )}

              {/* DAMAGED / LOST BOOKS & OVERDUE TELEGRAM REMINDER */}
              {activeSubTab === 'damaged_lost' && (
                <LibraryDamagedLostPanel
                  books={books}
                  saving={saving}
                  lastOverdueReminderDate={lastOverdueReminderDate}
                  onSaveBooks={async (nextBooks) => {
                    setBooks(nextBooks);
                    await persistLibrary({ books: nextBooks });
                  }}
                  onReloadLibrary={() => loadLibrary(true)}
                  onNotify={notify}
                />
              )}

              {/* INTERACTIVE CABINET MAP & MASTER DIRECTORY WITH LOCATION QR */}
              {activeSubTab === 'map_directory' && (
                <LibraryMapDirectoryPanel
                  books={books}
                  cabinets={cabinets}
                  orgInfo={orgInfo}
                  saving={saving}
                  onSaveCabinets={async (nextCabs) => {
                    setCabinets(nextCabs);
                    await persistLibrary({ cabinets: nextCabs });
                  }}
                  onNotify={notify}
                />
              )}

              {/* EDITABLE LIBRARY INTERNAL RULES */}
              {activeSubTab === 'internal_rules' && (
                <LibraryInternalRulesPanel
                  rules={internalRules}
                  orgInfo={orgInfo}
                  saving={saving}
                  onSaveRules={async (nextRules) => {
                    setInternalRules(nextRules);
                    await persistLibrary({ internalRules: nextRules });
                  }}
                  onNotify={notify}
                />
              )}

              {/* QR CODE CHECK-IN, GEOFENCE & ADMIN LIBRARIAN ASSIGNMENT */}
              {activeSubTab === 'qr_checkin' && (
                <LibraryQrCheckinPanel
                  orgInfo={orgInfo}
                  schoolCoords={schoolCoords}
                  geofenceRadiusMeters={geofenceRadiusMeters}
                  requireGeofence={requireGeofence}
                  qrToken={qrToken}
                  saving={saving}
                  isAdmin={Boolean(user.isAdmin)}
                  staffList={staffList}
                  librarians={librarians}
                  onSaveSettings={handleSaveGeofenceSettings}
                  onSaveLibrarians={handleSaveLibrarians}
                  onPreviewStudentLibrary={onPreviewStudentLibrary}
                  onNotify={notify}
                />
              )}

              {/* APPROVALS QUEUE */}
              {activeSubTab === 'approvals' && (
                <LibraryApprovalsPanel
                  requests={requests}
                  onReview={handleReviewRequest}
                />
              )}

              {/* READER ATTENDANCE LOG */}
              {activeSubTab === 'readers' && (
                <LibraryReadersPanel
                  schoolName={schoolName}
                  readerLogs={readerLogs}
                  classes={classes}
                  studentsByClass={studentsByClass}
                  onCheckinBadgeQr={handleCheckinBadgeQr}
                  onCheckinManual={handleCheckinManual}
                  onNotify={notify}
                />
              )}

              {/* ACTIVE LOANS TRACKER */}
              {activeSubTab === 'loans' && (
                <LibraryActiveLoansPanel
                  schoolName={schoolName}
                  books={books}
                  classLoans={classLoans}
                  classes={classes}
                  onQuickReturnBook={handleQuickReturnBook}
                  onReturnClassLoan={handleReturnClassLoan}
                  onNotify={notify}
                />
              )}

              {/* TAB 1: DASHBOARD & SCANNER */}
              {activeSubTab === 'dashboard' && (
                <div className="space-y-5">
                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3 tabular-nums">
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                      <p className="text-xs font-semibold text-slate-500">សៀវភៅសរុប</p>
                      <p className="mt-1 text-2xl font-bold text-slate-900">
                        {toKhmerNum(stats.total)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('barcode')}
                      className="text-left bg-teal-50/60 rounded-xl border border-teal-200 hover:border-teal-400 p-3.5 transition"
                    >
                      <p className="text-xs font-semibold text-teal-800 flex items-center gap-1">
                        <QrCode className="w-3.5 h-3.5 shrink-0" />
                        បិទ QR លើសៀវភៅ
                      </p>
                      <p className="mt-1 text-2xl font-bold text-teal-800">
                        {toKhmerNum(stats.qrLabeledCount)}
                        <span className="text-xs font-semibold text-slate-500 ml-1">
                          /{toKhmerNum(stats.total)}
                        </span>
                      </p>
                    </button>
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5">
                      <p className="text-xs font-semibold text-slate-500">សៀវភៅទំនេរ</p>
                      <p className="mt-1 text-2xl font-bold text-emerald-700">
                        {toKhmerNum(stats.available)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('loans')}
                      className="text-left bg-white rounded-xl border border-slate-200 hover:border-amber-400 p-3.5 transition"
                    >
                      <p className="text-xs font-semibold text-slate-500">កំពុងត្រូវបានខ្ចី</p>
                      <p className="mt-1 text-2xl font-bold text-amber-700">
                        {toKhmerNum(stats.borrowed)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('loans')}
                      className={`text-left rounded-xl border p-3.5 transition ${
                        stats.overdueCount > 0
                          ? 'bg-rose-50/70 border-rose-300 hover:border-rose-500'
                          : 'bg-white border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      <p className="text-xs font-semibold text-rose-700 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        ផុតកំណត់ / យូរថ្ងៃ
                      </p>
                      <p className="mt-1 text-2xl font-bold text-rose-700">
                        {toKhmerNum(stats.overdueCount)}
                        <span className="text-xs font-semibold text-amber-700 ml-1.5">
                          ({toKhmerNum(stats.longBorrowedCount)} យូរ)
                        </span>
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('approvals')}
                      className="text-left bg-white rounded-xl border border-slate-200 hover:border-rose-400 p-3.5 transition"
                    >
                      <p className="text-xs font-semibold text-slate-500">សំណើរង់ចាំអនុម័ត</p>
                      <p className="mt-1 text-2xl font-bold text-rose-700">
                        {toKhmerNum(stats.pendingRequests)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('readers')}
                      className="text-left bg-white rounded-xl border border-slate-200 hover:border-teal-400 p-3.5 transition"
                    >
                      <p className="text-xs font-semibold text-slate-500">អ្នកចូលអានថ្ងៃនេះ</p>
                      <p className="mt-1 text-2xl font-bold text-teal-700">
                        {toKhmerNum(stats.todayReaders)}
                      </p>
                    </button>
                  </div>

                  {/* Overdue & Long-Term Borrowed Books Tracker right on LibraryView Dashboard */}
                  <LibraryOverdueBannerCard
                    schoolName={schoolName}
                    books={books}
                    onQuickReturnBook={handleQuickReturnBook}
                    onOpenLoansTab={() => setActiveSubTab('loans')}
                    onNotify={notify}
                  />

                  {/* Library Book Count & QR-Labeled Inventory Summary */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-teal-700 shrink-0" />
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">
                            ចំនួនសៀវភៅក្នុងបណ្ណាល័យ (សៀវភៅបានបង្កើត & បិទ QR Code)
                          </h3>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            សរុប {toKhmerNum(stats.total)} ក្បាល ({toKhmerNum(stats.distinctTitles)} ចំណងជើង) · បិទ QR រួច {toKhmerNum(stats.qrLabeledCount)} ក្បាល · មិនទាន់បិទ QR {toKhmerNum(stats.qrUnlabeledCount)} ក្បាល
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {stats.qrUnlabeledCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBarcodeIds(
                                books.filter((b) => !b.qrLabeled).map((b) => b.id)
                              );
                              setActiveSubTab('barcode');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition whitespace-nowrap"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>ព្រីន QR សៀវភៅមិនទាន់បិទ ({toKhmerNum(stats.qrUnlabeledCount)})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowInventoryBreakdown((v) => !v)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold transition whitespace-nowrap"
                        >
                          {showInventoryBreakdown ? 'បង្រួមតារាង' : 'មើលតាមប្រភេទ'}
                        </button>
                      </div>
                    </div>

                    {showInventoryBreakdown && (
                      <div className="p-4 space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
                          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                            <div className="text-slate-500 font-semibold">សៀវភៅសរុបក្នុងបណ្ណាល័យ</div>
                            <div className="text-lg font-bold text-slate-900 mt-0.5">
                              {toKhmerNum(stats.total)} ក្បាល
                            </div>
                          </div>
                          <div className="p-3 rounded-lg bg-teal-50/70 border border-teal-200">
                            <div className="text-teal-800 font-semibold">សៀវភៅបានបិទ QR Code</div>
                            <div className="text-lg font-bold text-teal-800 mt-0.5">
                              {toKhmerNum(stats.qrLabeledCount)} ក្បាល
                            </div>
                          </div>
                          <div className="p-3 rounded-lg bg-amber-50/70 border border-amber-200">
                            <div className="text-amber-800 font-semibold">មិនទាន់បង្កើត/បិទ QR</div>
                            <div className="text-lg font-bold text-amber-800 mt-0.5">
                              {toKhmerNum(stats.qrUnlabeledCount)} ក្បាល
                            </div>
                          </div>
                          <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-200">
                            <div className="text-blue-800 font-semibold">ចំនួនចំណងជើងសៀវភៅ</div>
                            <div className="text-lg font-bold text-blue-900 mt-0.5">
                              {toKhmerNum(stats.distinctTitles)} ចំណងជើង
                            </div>
                          </div>
                        </div>

                        {categoryInventory.length > 0 && (
                          <div className="overflow-x-auto border border-slate-200 rounded-lg">
                            <table className="w-full border-collapse text-xs tabular-nums">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                  <th className="px-3.5 py-2 text-left font-bold">ប្រភេទសៀវភៅ</th>
                                  <th className="px-3.5 py-2 text-center font-bold">ចំណងជើង</th>
                                  <th className="px-3.5 py-2 text-center font-bold">សរុប (ក្បាល)</th>
                                  <th className="px-3.5 py-2 text-center font-bold text-teal-800">
                                    បិទ QR Code រួច
                                  </th>
                                  <th className="px-3.5 py-2 text-center font-bold text-emerald-700">
                                    ទំនេរ
                                  </th>
                                  <th className="px-3.5 py-2 text-center font-bold text-amber-700">
                                    កំពុងខ្ចី
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {categoryInventory.map((row) => (
                                  <tr key={row.category} className="hover:bg-slate-50/70">
                                    <td className="px-3.5 py-2 font-semibold text-slate-900">
                                      {row.category}
                                    </td>
                                    <td className="px-3.5 py-2 text-center text-slate-600">
                                      {toKhmerNum(row.distinctTitles)}
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-bold text-slate-900">
                                      {toKhmerNum(row.total)}
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-bold text-teal-800">
                                      {toKhmerNum(row.qrLabeled)} / {toKhmerNum(row.total)}
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-semibold text-emerald-700">
                                      {toKhmerNum(row.available)}
                                    </td>
                                    <td className="px-3.5 py-2 text-center font-semibold text-amber-700">
                                      {toKhmerNum(row.borrowed)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Two-Column QR Code Generator & Scanner Studio */}
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-stretch">
                    {/* Left: Book QR Code Generator */}
                    <form
                      onSubmit={handleGenerateAndSaveBook}
                      className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
                    >
                      <div className="space-y-3.5">
                        <div className="pb-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <QrCode className="w-4 h-4 text-teal-700" />
                            <h3 className="text-sm font-bold text-slate-900">
                              បង្កើត QR Code កំណត់ឈ្មោះសៀវភៅនីមួយៗ
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => setBookCode(suggestNextCode(books))}
                            className="text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap"
                          >
                            បង្កើតកូដថ្មីស្វ័យប្រវត្តិ
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              លេខកូដសៀវភៅ (QR ID)
                            </label>
                            <input
                              type="text"
                              value={bookCode}
                              onChange={(e) => setBookCode(e.target.value)}
                              placeholder="ឧ. LIB-2026-004"
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              ប្រភេទសៀវភៅ
                            </label>
                            <select
                              value={bookCategory}
                              onChange={(e) => setBookCategory(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                            >
                              {BOOK_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              ចំនួនសៀវភៅ (ក្បាល)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={50}
                              value={bookCopiesCount}
                              onChange={(e) =>
                                setBookCopiesCount(
                                  Math.max(1, Math.min(50, Number(e.target.value) || 1))
                                )
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            ចំណងជើងសៀវភៅ (បង្កប់ក្នុង QR Code)
                          </label>
                          <input
                            type="text"
                            value={bookTitle}
                            onChange={(e) => setBookTitle(e.target.value)}
                            placeholder="បញ្ចូលចំណងជើងសៀវភៅ"
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            អ្នកនិពន្ធ / ទីតាំងធ្នើរ
                          </label>
                          <input
                            type="text"
                            value={bookAuthor}
                            onChange={(e) => setBookAuthor(e.target.value)}
                            placeholder="ឈ្មោះអ្នកនិពន្ធ និងលេខធ្នើរ"
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>
                              {bookCopiesCount > 1
                                ? `បង្កើត QR Code (${toKhmerNum(bookCopiesCount)} ក្បាល)`
                                : 'បង្កើត QR Code & រក្សាទុក'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handlePrintSingleBarcode(bookCode, bookTitle, bookAuthor)
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>ព្រីន QR បិទលើសៀវភៅ</span>
                          </button>
                        </div>
                      </div>

                      {/* Live QR Code Sticker Preview */}
                      <div className="p-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 flex flex-col items-center text-center gap-1.5">
                        <div className="text-[11px] font-bold text-teal-800">{schoolName}</div>
                        <div className="text-xs font-bold text-slate-900">
                          {bookTitle || 'ចំណងជើងសៀវភៅ'}
                        </div>
                        <BookQrPreview
                          code={bookCode || 'LIB-2026-004'}
                          title={bookTitle}
                          size={108}
                        />
                      </div>
                    </form>

                    {/* Right: QR Code Scanner & Borrow/Return */}
                    <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col space-y-4">
                      <div className="pb-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ScanLine className="w-4 h-4 text-teal-700" />
                          <h3 className="text-sm font-bold text-slate-900">
                            ស្កែន QR Code (មើលព័ត៌មាន & ខ្ចី-សង)
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            playLibraryFeedback('tap');
                            setDashCamOpen((v) => !v);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                            dashCamOpen
                              ? 'bg-slate-800 text-white'
                              : 'bg-teal-700 hover:bg-teal-800 text-white'
                          }`}
                        >
                          {dashCamOpen ? (
                            <>
                              <CameraOff className="w-3.5 h-3.5" />
                              <span>បិទកាមេរ៉ា</span>
                            </>
                          ) : (
                            <>
                              <Camera className="w-3.5 h-3.5" />
                              <span>បើកកាមេរ៉ាស្កែន QR</span>
                            </>
                          )}
                        </button>
                      </div>

                      {dashCamOpen && (
                        <div className="bg-slate-950 rounded-xl p-2.5 space-y-2">
                          {dashCamErr && (
                            <div className="p-2.5 rounded-lg bg-rose-950 text-rose-200 text-xs">
                              {dashCamErr}
                            </div>
                          )}
                          <div
                            id="librarian-dashboard-qr-scanner"
                            className="w-full rounded-lg overflow-hidden bg-black min-h-[180px]"
                          />
                        </div>
                      )}

                      <p className="text-xs text-slate-500 leading-relaxed">
                        ប្រើកាមេរ៉ា ឬម៉ាស៊ីនស្កែន QR Code លើសៀវភៅ ឬចុចលេខកូដសាកល្បង៖{' '}
                        {books.slice(0, 3).map((b, i) => (
                          <React.Fragment key={b.id}>
                            {i > 0 && ' · '}
                            <button
                              type="button"
                              onClick={() => {
                                setScannerInput(b.code);
                                triggerScan(b.code);
                              }}
                              className="font-mono font-bold text-teal-700 hover:underline"
                            >
                              {b.code}
                            </button>
                          </React.Fragment>
                        ))}
                      </p>

                      <div className="flex items-center gap-2">
                        <input
                          ref={scannerInputRef}
                          type="text"
                          value={scannerInput}
                          onChange={(e) => setScannerInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              triggerScan(scannerInput);
                            }
                          }}
                          placeholder="ចុចទីនេះ ដើម្បីស្កែន QR Code ឬវាយលេខកូដសៀវភៅ..."
                          className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        <button
                          type="button"
                          onClick={() => triggerScan(scannerInput)}
                          className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition whitespace-nowrap"
                        >
                          ស្កែន
                        </button>
                      </div>

                      {/* Scan Result Area */}
                      {scanNotFoundCode ? (
                        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                          <strong>រកមិនឃើញសៀវភៅ!</strong> លេខកូដ{' '}
                          <span className="font-mono font-bold">{scanNotFoundCode}</span>{' '}
                          មិនមានក្នុងប្រព័ន្ធទេ។
                        </div>
                      ) : scannedBook ? (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5 flex-1">
                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="text-sm font-bold text-slate-900">
                                {scannedBook.title}
                              </h4>
                              <span
                                className={`text-xs font-bold whitespace-nowrap ${
                                  scannedBook.status === 'available'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {scannedBook.status === 'available'
                                  ? 'ទំនេរ (អាចខ្ចីបាន)'
                                  : 'កំពុងត្រូវបានខ្ចី'}
                              </span>
                            </div>
                            <div className="text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                              <span>
                                កូដ QR៖ <strong className="font-mono text-slate-900">{scannedBook.code}</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>អ្នកនិពន្ធ/ធ្នើរ៖ {scannedBook.author}</span>
                            </div>
                            {scannedBook.status === 'borrowed' && (
                              <div className="pt-1 text-slate-700 space-y-0.5">
                                <div>
                                  អ្នកកំពុងខ្ចី៖ <strong>{scannedBook.borrower}</strong>
                                </div>
                                {scannedBook.dueDate && (
                                  <div className="text-slate-500">
                                    កំណត់ថ្ងៃសង៖ <span className="font-mono">{scannedBook.dueDate}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="pt-3 border-t border-slate-200 space-y-3">
                            {scannedBook.status === 'available' ? (
                              <>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                  <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      ស្កែនកាតសមាជិក ឬបញ្ចូលឈ្មោះអ្នកខ្ចី
                                    </label>
                                    <input
                                      type="text"
                                      list="library-member-datalist"
                                      value={borrowerInput}
                                      onChange={(e) => setBorrowerInput(e.target.value)}
                                      placeholder="ឧ. ជា សុផល ឬ STU-889"
                                      className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                    <datalist id="library-member-datalist">
                                      {members.map((m) => (
                                        <option
                                          key={m.id}
                                          value={`${m.name} (${m.memberCode})`}
                                        />
                                      ))}
                                    </datalist>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      កំណត់ថ្ងៃសង
                                    </label>
                                    <input
                                      type="date"
                                      value={dueDateInput}
                                      onChange={(e) => setDueDateInput(e.target.value)}
                                      className="w-full px-2.5 py-2 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                                    />
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={handleConfirmBorrow}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold transition"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>បញ្ជាក់ការខ្ចីសៀវភៅ</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={handleConfirmReturn}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>ទទួលសៀវភៅសងវិញ</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex-1 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 flex flex-col items-center justify-center text-center text-xs text-slate-500">
                          <QrCode className="w-8 h-8 text-slate-300 mb-2" />
                          <p>បើកកាមេរ៉ា ឬស្កែន QR Code លើសៀវភៅ ដើម្បីពិនិត្យស្ថានភាព ខ្ចី ឬសងសៀវភៅ</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Books Table */}
                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <BookMarked className="w-4 h-4 text-teal-700" />
                        <h3 className="text-sm font-bold text-slate-900">
                          បញ្ជីសៀវភៅ និងស្ថានភាពបិទ QR Code
                        </h3>
                        <span className="text-xs text-slate-500 tabular-nums">
                          · {toKhmerNum(filteredDashboardBooks.length)} ក្បាល
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        {(
                          [
                            { id: 'all', label: 'ទាំងអស់' },
                            { id: 'qr_labeled', label: `បិទ QR រួច (${toKhmerNum(stats.qrLabeledCount)})` },
                            { id: 'unlabeled', label: `មិនទាន់បិទ QR (${toKhmerNum(stats.qrUnlabeledCount)})` },
                            { id: 'available', label: 'ទំនេរ' },
                            { id: 'borrowed', label: 'កំពុងខ្ចី' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTableStatusFilter(opt.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                              tableStatusFilter === opt.id
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs tabular-nums">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              លេខកូដ QR
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ចំណងជើងសៀវភៅ
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              អ្នកនិពន្ធ / ទីតាំង
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ស្លាក QR Code
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ស្ថានភាព
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              អ្នកកំពុងខ្ចី
                            </th>
                            <th className="px-4 py-2.5 text-right font-bold whitespace-nowrap">
                              សកម្មភាព
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredDashboardBooks.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-500">
                                មិនមានសៀវភៅត្រូវនឹងការស្វែងរកទេ។
                              </td>
                            </tr>
                          ) : (
                            filteredDashboardBooks.map((book) => (
                              <tr key={book.id} className="hover:bg-slate-50/80 transition-colors">
                                <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {book.code}
                                </td>
                                <td className="px-4 py-2.5 font-semibold text-slate-900">
                                  {book.title}
                                  {book.category && (
                                    <span className="ml-2 text-[11px] font-normal text-slate-500">
                                      · {book.category}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                                  {book.author}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleQrLabeled(book)}
                                    title="ចុចដើម្បីបញ្ជាក់ ឬដកស្ថានភាពបិទស្លាក QR Code"
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold transition ${
                                      book.qrLabeled
                                        ? 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
                                        : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                                    }`}
                                  >
                                    <Tag className="w-3 h-3" />
                                    <span>{book.qrLabeled ? 'បានបិទ QR' : 'មិនទាន់បិទ'}</span>
                                  </button>
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`font-bold ${
                                      book.status === 'available'
                                        ? 'text-emerald-700'
                                        : 'text-rose-700'
                                    }`}
                                  >
                                    {book.status === 'available' ? 'ទំនេរ' : 'កំពុងខ្ចី'}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 text-slate-700">
                                  {book.borrower}
                                  {book.status === 'borrowed' && book.dueDate && (
                                    <span className="ml-1.5 text-[11px] text-slate-500 font-mono">
                                      (សង {book.dueDate})
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleQuickScanFromTable(book.code)}
                                      className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition"
                                    >
                                      ស្កែន
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handlePrintSingleBarcode(
                                          book.code,
                                          book.title,
                                          book.author
                                        )
                                      }
                                      title="ព្រីន QR Code បិទលើសៀវភៅ"
                                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBookCode(book.code);
                                        setBookTitle(book.title);
                                        setBookAuthor(book.author);
                                        setBookCategory(book.category || BOOK_CATEGORIES[0]);
                                        setBookCopiesCount(1);
                                      }}
                                      title="កែសម្រួល"
                                      className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteBook(book)}
                                      title="លុបសៀវភៅ"
                                      className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: BATCH QR CODE LABEL STUDIO */}
              {activeSubTab === 'barcode' && (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        បង្កើត & ព្រីនសន្លឹក QR Code បិទលើសៀវភៅ (A4)
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        ជ្រើសរើសរួច {toKhmerNum(selectedBarcodeIds.length)} / {toKhmerNum(books.length)}{' '}
                        ក្បាល · បានបិទ QR រួច {toKhmerNum(stats.qrLabeledCount)} ក្បាល · មិនទាន់បិទ {toKhmerNum(stats.qrUnlabeledCount)} ក្បាល
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {stats.qrUnlabeledCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedBarcodeIds(
                              books.filter((b) => !b.qrLabeled).map((b) => b.id)
                            )
                          }
                          className="px-3 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition whitespace-nowrap"
                        >
                          ជ្រើសតែមិនទាន់បិទ QR ({toKhmerNum(stats.qrUnlabeledCount)})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedBarcodeIds(
                            selectedBarcodeIds.length === books.length
                              ? []
                              : books.map((b) => b.id)
                          )
                        }
                        className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition whitespace-nowrap"
                      >
                        {selectedBarcodeIds.length === books.length ? 'ដកការជ្រើសទាំងអស់' : 'ជ្រើសទាំងអស់'}
                      </button>
                      <select
                        value={labelColumns}
                        onChange={(e) => setLabelColumns(Number(e.target.value) as 3 | 4)}
                        aria-label="ចំនួនជួរឈរ"
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value={3}>៣ ស្លាក / ជួរ</option>
                        <option value={4}>៤ ស្លាក / ជួរ</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handlePrintBatchBarcodes()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>ព្រីនសន្លឹក QR Code (A4)</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                    {books.map((book) => {
                      const checked = selectedBarcodeIds.includes(book.id);
                      return (
                        <label
                          key={book.id}
                          className={`block p-3.5 rounded-xl border cursor-pointer transition ${
                            checked
                              ? 'border-teal-600 bg-teal-50/30'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex items-start gap-2 mb-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedBarcodeIds((prev) =>
                                  prev.includes(book.id)
                                    ? prev.filter((id) => id !== book.id)
                                    : [...prev, book.id]
                                )
                              }
                              className="mt-0.5 accent-teal-700"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {book.title}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">{book.author}</div>
                            </div>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap ${
                                book.qrLabeled
                                  ? 'bg-teal-100 text-teal-800'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {book.qrLabeled ? 'បិទ QR រួច' : 'ថ្មី'}
                            </span>
                          </div>
                          <div className="bg-white rounded-lg border border-dashed border-slate-200 p-2.5 flex justify-center">
                            <BookQrPreview code={book.code} title={book.title} size={92} />
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: OPAC CATALOG */}
              {activeSubTab === 'opac' && (
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        កាតាឡុកស្វែងរកសៀវភៅសាធារណៈ (OPAC)
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        រកឃើញ {toKhmerNum(filteredOpacBooks.length)} ក្បាល
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={opacCategory}
                        onChange={(e) => setOpacCategory(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value="ALL">គ្រប់ប្រភេទសៀវភៅ</option>
                        {BOOK_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <select
                        value={opacStatus}
                        onChange={(e) =>
                          setOpacStatus(e.target.value as 'all' | 'available' | 'borrowed')
                        }
                        className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 bg-white"
                      >
                        <option value="all">គ្រប់ស្ថានភាព</option>
                        <option value="available">ទំនេរ (អាចខ្ចីបាន)</option>
                        <option value="borrowed">កំពុងត្រូវបានខ្ចី</option>
                      </select>
                    </div>
                  </div>

                  {filteredOpacBooks.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      រកមិនឃើញសៀវភៅត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {filteredOpacBooks.map((book) => (
                        <div
                          key={book.id}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <h4 className="text-sm font-bold text-slate-900">{book.title}</h4>
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                              <span className="font-mono font-semibold text-slate-700">
                                {book.code}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{book.author}</span>
                              {book.category && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{book.category}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-bold ${
                                  book.status === 'available'
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {book.status === 'available'
                                  ? 'ទំនេរ'
                                  : `កំពុងខ្ចីដោយ ${book.borrower}`}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleQuickScanFromTable(book.code)}
                            className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap self-start sm:self-center"
                          >
                            ស្កែន / ខ្ចី-សង
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: DIGITAL LIBRARY */}
              {activeSubTab === 'digital' && (
                <div className="space-y-5">
                  <DigitalLibrarySection
                    schoolName={orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                    items={digitalItems}
                    canManage={true}
                    importingPortalId={importingPortalId}
                    onImportFromPortal={handleImportFromPortal}
                    onDeleteItem={handleDeleteDigitalItem}
                    visitorContext={{
                      visitorType: 'STAFF',
                      visitorName: user.nameKh,
                      sourceView: 'LIBRARIAN_VIEW',
                    }}
                    visitCountsByTarget={visitCountsByTarget}
                    onVisitTracked={() => {
                      void loadLibrary(true);
                    }}
                  />

                  <form
                    onSubmit={handleAddDigitalItem}
                    className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
                      បន្ថែមសៀវភៅ PDF / Link ដោយដៃចូលបណ្ណាល័យឌីជីថល {orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          ចំណងជើងឯកសារ / E-Book
                        </label>
                        <input
                          type="text"
                          value={digTitle}
                          onChange={(e) => setDigTitle(e.target.value)}
                          placeholder="ឧ. សៀវភៅគណិតវិទ្យា ថ្នាក់ទី១២"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          អ្នកនិពន្ធ / ប្រភព
                        </label>
                        <input
                          type="text"
                          value={digAuthor}
                          onChange={(e) => setDigAuthor(e.target.value)}
                          placeholder="ឧ. ក្រសួងអប់រំ យុវជន និងកីឡា"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            ប្រភេទ
                          </label>
                          <select
                            value={digCategory}
                            onChange={(e) => setDigCategory(e.target.value)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            {BOOK_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            ទម្រង់ឯកសារ
                          </label>
                          <select
                            value={digFormat}
                            onChange={(e) =>
                              setDigFormat(e.target.value as 'PDF' | 'E-Book' | 'Video' | 'Link')
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                          >
                            <option value="PDF">PDF</option>
                            <option value="E-Book">E-Book</option>
                            <option value="Video">Video</option>
                            <option value="Link">គេហទំព័រ (Link)</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          តំណភ្ជាប់ឯកសារ (URL / PDF / Google Drive)
                        </label>
                        <input
                          type="text"
                          value={digUrl}
                          onChange={(e) => setDigUrl(e.target.value)}
                          placeholder="https://..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          ការពិពណ៌នាសង្ខេប
                        </label>
                        <input
                          type="text"
                          value={digDesc}
                          onChange={(e) => setDigDesc(e.target.value)}
                          placeholder="ព័ត៌មានបន្ថែម..."
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[36px] rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>បន្ថែមឯកសារឌីជីថល</span>
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              )}

              {/* TAB 4B: DIGITAL LIBRARY ANALYTICS & LINK CLICK STATS */}
              {activeSubTab === 'digital_stats' && (
                <LibraryDigitalVisitsPanel
                  schoolName={schoolName}
                  digitalVisits={digitalVisits}
                  onNotify={notify}
                />
              )}

              {/* TAB 5: MEMBER MANAGEMENT */}
              {activeSubTab === 'members' && (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
                  <form
                    onSubmit={handleAddMember}
                    className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100">
                      ចុះឈ្មោះសមាជិកបណ្ណាល័យថ្មី
                    </h3>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        លេខកូដសមាជិក (Member ID)
                      </label>
                      <input
                        type="text"
                        value={memCode}
                        onChange={(e) => setMemCode(e.target.value)}
                        placeholder="ឧ. STU-2026-001 (ទុកទំនេរដើម្បីបង្កើតស្វ័យប្រវត្តិ)"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        ឈ្មោះពេញសមាជិក
                      </label>
                      <input
                        type="text"
                        value={memName}
                        onChange={(e) => setMemName(e.target.value)}
                        placeholder="គោត្តនាម-នាម"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          តួនាទី
                        </label>
                        <select
                          value={memRole}
                          onChange={(e) =>
                            setMemRole(e.target.value as 'សិស្ស' | 'គ្រូបង្រៀន' | 'បុគ្គលិក')
                          }
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs bg-white"
                        >
                          <option value="សិស្ស">សិស្ស</option>
                          <option value="គ្រូបង្រៀន">គ្រូបង្រៀន</option>
                          <option value="បុគ្គលិក">បុគ្គលិក</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          ថ្នាក់ / ផ្នែក
                        </label>
                        <input
                          type="text"
                          value={memClass}
                          onChange={(e) => setMemClass(e.target.value)}
                          placeholder="ឧ. 12A"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        លេខទូរស័ព្ទ
                      </label>
                      <input
                        type="text"
                        value={memPhone}
                        onChange={(e) => setMemPhone(e.target.value)}
                        placeholder="0xx xxx xxx"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>បន្ថែមសមាជិក</span>
                    </button>

                    <div className="pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={importingStudents}
                        onClick={handleImportStudentsAsMembers}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition disabled:opacity-60"
                      >
                        {importingStudents ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        <span>ទាញសិស្សពីព័ត៌មានសិស្សស្វ័យប្រវត្តិ</span>
                      </button>
                    </div>
                  </form>

                  <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 tabular-nums">
                        បញ្ជីសមាជិកបណ្ណាល័យ ({toKhmerNum(filteredMembers.length)} នាក់)
                      </h3>
                      <input
                        type="text"
                        value={memSearch}
                        onChange={(e) => setMemSearch(e.target.value)}
                        placeholder="ស្វែងរកឈ្មោះ លេខកូដ ឬថ្នាក់..."
                        className="w-full sm:w-56 px-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>

                    <div className="overflow-x-auto max-h-[60vh]">
                      <table className="w-full border-collapse text-xs tabular-nums">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              លេខកូដកាត
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ឈ្មោះសមាជិក
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              តួនាទី / ថ្នាក់
                            </th>
                            <th className="px-4 py-2.5 text-center font-bold whitespace-nowrap">
                              កំពុងខ្ចី
                            </th>
                            <th className="px-4 py-2.5 text-right font-bold whitespace-nowrap">
                              សកម្មភាព
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredMembers.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-10 text-center text-slate-500">
                                មិនមានសមាជិកត្រូវនឹងការស្វែងរកទេ។
                              </td>
                            </tr>
                          ) : (
                            filteredMembers.slice(0, 120).map((m) => {
                              const activeBorrowed = books.filter(
                                (b) =>
                                  b.status === 'borrowed' &&
                                  (b.borrowerId === m.memberCode || b.borrower.includes(m.name))
                              ).length;
                              return (
                                <tr key={m.id} className="hover:bg-slate-50/80">
                                  <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                    {m.memberCode}
                                  </td>
                                  <td className="px-4 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                                    {m.name}
                                  </td>
                                  <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                                    {m.role}
                                    {m.className ? ` · ${m.className}` : ''}
                                  </td>
                                  <td className="px-4 py-2.5 text-center font-bold">
                                    <span
                                      className={
                                        activeBorrowed > 0 ? 'text-amber-700' : 'text-slate-400'
                                      }
                                    >
                                      {toKhmerNum(activeBorrowed)}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handlePrintMemberCard(m)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold transition"
                                      >
                                        <Printer className="w-3 h-3" />
                                        <span>ព្រីនកាត</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteMember(m)}
                                        className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50"
                                        title="លុប"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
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
              )}

              {/* TAB 6: MONTHLY REPORTS */}
              {activeSubTab === 'reports' && (
                <div className="space-y-4">
                  <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
                        <span>ជ្រើសខែរបាយការណ៍៖</span>
                        <input
                          type="month"
                          value={reportMonth}
                          onChange={(e) => setReportMonth(e.target.value)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900"
                        />
                      </label>
                      {reportMonth && (
                        <button
                          type="button"
                          onClick={() => setReportMonth('')}
                          className="text-xs font-semibold text-teal-700 hover:underline"
                        >
                          មើលទាំងអស់
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportReportExcel}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>ទាញយក Excel</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintMonthlyReport}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>បោះពុម្ពរបាយការណ៍</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 tabular-nums">
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500">ចំនួនដងខ្ចីសៀវភៅ</p>
                      <p className="mt-1 text-2xl font-bold text-blue-700">
                        {toKhmerNum(reportStats.borrowCount)}
                      </p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500">ចំនួនដងសងសៀវភៅ</p>
                      <p className="mt-1 text-2xl font-bold text-emerald-700">
                        {toKhmerNum(reportStats.returnCount)}
                      </p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500">កំពុងខ្ចីបច្ចុប្បន្ន</p>
                      <p className="mt-1 text-2xl font-bold text-amber-700">
                        {toKhmerNum(stats.borrowed)}
                      </p>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500">ហួសកំណត់ថ្ងៃសង</p>
                      <p className="mt-1 text-2xl font-bold text-rose-700">
                        {toKhmerNum(reportStats.overdueCount)}
                      </p>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200">
                      <h3 className="text-sm font-bold text-slate-900">
                        ប្រវត្តិប្រតិបត្តិការខ្ចី-សងសៀវភៅ
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs tabular-nums">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              កាលបរិច្ឆេទ
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ប្រតិបត្តិការ
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              លេខកូដ
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ចំណងជើងសៀវភៅ
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              អ្នកខ្ចី / សមាជិក
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              ថ្ងៃកំណត់សង
                            </th>
                            <th className="px-4 py-2.5 text-left font-bold whitespace-nowrap">
                              បណ្ណារក្ស
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reportTransactions.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-10 text-center text-slate-500">
                                មិនមានប្រតិបត្តិការក្នុងអំឡុងពេលនេះទេ។
                              </td>
                            </tr>
                          ) : (
                            reportTransactions.map((t) => (
                              <tr key={t.id} className="hover:bg-slate-50/80">
                                <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                                  {t.date}
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`font-bold ${
                                      t.action === 'BORROW'
                                        ? 'text-amber-700'
                                        : t.action === 'RENEW'
                                          ? 'text-blue-700'
                                          : 'text-emerald-700'
                                    }`}
                                  >
                                    {t.action === 'BORROW'
                                      ? 'ខ្ចីសៀវភៅ'
                                      : t.action === 'RENEW'
                                        ? 'ខ្ចីបន្ត'
                                        : 'សងសៀវភៅ'}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                  {t.bookCode}
                                </td>
                                <td className="px-4 py-2.5 font-semibold text-slate-900">
                                  {t.bookTitle}
                                </td>
                                <td className="px-4 py-2.5 text-slate-700">{t.memberName}</td>
                                <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap">
                                  {t.dueDate || '-'}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                                  {t.handledBy || '-'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
