import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  BookCheck,
  BookOpen,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  GraduationCap,
  Layers,
  Loader2,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  Send,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  LibraryBook,
  LibraryClassLoan,
  LibraryDigitalItem,
  LibraryReaderLog,
  LibraryRequest,
  OrgInfo,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { haversineMeters, toKhmerNum } from '../utils/khmer';
import {
  isLibraryFeedbackEnabled,
  playLibraryFeedback,
  setLibraryFeedbackEnabled,
} from '../utils/libraryFeedback';
import { DigitalLibrarySection } from './DigitalLibrarySection';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface StaffLibraryViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  onSwitchToLibrarian?: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type StaffLibTab = 'checkin' | 'personal' | 'class_borrow' | 'return' | 'digital';
type ClassBorrowMode = 'teaching' | 'homeroom';

interface StaffStateResponse {
  success: boolean;
  isLibrarian?: boolean;
  geofence?: {
    lat: number;
    lon: number;
    radiusMeters: number;
    requireGeofence: boolean;
  };
  classes?: string[];
  borrowedBooks?: LibraryBook[];
  myRequests?: LibraryRequest[];
  myClassLoans?: LibraryClassLoan[];
  myReaderLogs?: LibraryReaderLog[];
  availableBooks?: LibraryBook[];
  allBooks?: LibraryBook[];
  digitalItems?: LibraryDigitalItem[];
}

const COMMON_TEXTBOOK_SUBJECTS = [
  'អក្សរសាស្ត្រខ្មែរ',
  'គណិតវិទ្យា',
  'រូបវិទ្យា',
  'គីមីវិទ្យា',
  'ជីវវិទ្យា',
  'ផែនដី និងបរិស្ថានវិទ្យា',
  'ប្រវត្តិវិទ្យា',
  'ភូមិវិទ្យា',
  'សីលធម៌-ពលរដ្ឋវិជ្ជា',
  'ភាសាអង់គ្លេស',
  'ព័ត៌មានវិទ្យា',
  'សេដ្ឋកិច្ច',
];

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

function getDefaultReturnMonth(): string {
  const d = new Date();
  const y = d.getMonth() >= 8 ? d.getFullYear() + 1 : d.getFullYear();
  return `${y}-07`;
}

function StaffCameraScanner({
  containerId,
  active,
  promptText,
  onDetected,
  onClose,
}: {
  containerId: string;
  active: boolean;
  promptText: string;
  onDetected: (decoded: string) => void;
  onClose: () => void;
}) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cbRef = useRef(onDetected);
  cbRef.current = onDetected;
  const lastRef = useRef<{ val: string; ts: number }>({ val: '', ts: 0 });
  const [camErr, setCamErr] = useState('');

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setCamErr('');
    const timer = window.setTimeout(async () => {
      try {
        const qr = new Html5Qrcode(containerId);
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 150 } },
          (decoded) => {
            const clean = String(decoded || '').trim();
            if (!clean) return;
            const now = Date.now();
            if (lastRef.current.val === clean && now - lastRef.current.ts < 1800) return;
            lastRef.current = { val: clean, ts: now };
            playLibraryFeedback('scan');
            cbRef.current(clean);
          },
          () => {}
        );
      } catch {
        if (!cancelled) {
          setCamErr('មិនអាចបើកកាមេរ៉ាបានទេ សូមអនុញ្ញាតសិទ្ធិកាមេរ៉ា ឬប្រើការបញ្ចូលដោយដៃ។');
          playLibraryFeedback('error');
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
  }, [active, containerId]);

  if (!active) return null;

  return (
    <div className="bg-slate-950 rounded-xl p-3 space-y-2 text-white">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-teal-300 flex items-center gap-1.5">
          <Camera className="w-4 h-4" />
          {promptText}
        </span>
        <button
          type="button"
          onClick={() => {
            playLibraryFeedback('tap');
            onClose();
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
        >
          <CameraOff className="w-3.5 h-3.5" />
          បិទកាមេរ៉ា
        </button>
      </div>
      {camErr && (
        <div className="p-2.5 rounded-lg bg-rose-950/80 border border-rose-700 text-rose-200 text-xs">
          {camErr}
        </div>
      )}
      <div id={containerId} className="w-full rounded-lg overflow-hidden bg-black min-h-[180px]" />
    </div>
  );
}

export function StaffLibraryView({
  user,
  orgInfo,
  onSwitchToLibrarian,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: StaffLibraryViewProps) {
  const schoolName = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';
  const staffId = `STAFF-${user.nameKh}`;
  const todayIso = useMemo(() => getTodayIso(), []);
  const maxDueIso = useMemo(() => addDaysIso(todayIso, 5), [todayIso]);

  const [soundOn, setSoundOn] = useState(() => isLibraryFeedbackEnabled());
  const [activeTab, setActiveTab] = useState<StaffLibTab>(() => {
    const valid: StaffLibTab[] = ['checkin', 'personal', 'class_borrow', 'return', 'digital'];
    return valid.includes(externalSubTab as StaffLibTab)
      ? (externalSubTab as StaffLibTab)
      : 'checkin';
  });
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    const valid: StaffLibTab[] = ['checkin', 'personal', 'class_borrow', 'return', 'digital'];
    if (cur > 0 && valid.includes(externalSubTab as StaffLibTab)) {
      setActiveTab(externalSubTab as StaffLibTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(activeTab);
  }, [activeTab, onSubTabChange]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Loaded data
  const [geofence, setGeofence] = useState({
    lat: 0,
    lon: 0,
    radiusMeters: 200,
    requireGeofence: true,
  });
  const [classes, setClasses] = useState<string[]>([]);
  const [borrowedBooks, setBorrowedBooks] = useState<LibraryBook[]>([]);
  const [availableBooks, setAvailableBooks] = useState<LibraryBook[]>([]);
  const [allBooks, setAllBooks] = useState<LibraryBook[]>([]);
  const [myRequests, setMyRequests] = useState<LibraryRequest[]>([]);
  const [myClassLoans, setMyClassLoans] = useState<LibraryClassLoan[]>([]);
  const [myReaderLogs, setMyReaderLogs] = useState<LibraryReaderLog[]>([]);
  const [digitalItems, setDigitalItems] = useState<LibraryDigitalItem[]>([]);

  // Tab 1: Check-In state
  const [qrCamOpen, setQrCamOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsDist, setGpsDist] = useState<number | null>(null);

  // Tab 2: Personal Borrow state (same as student)
  const [borrowCamOpen, setBorrowCamOpen] = useState(false);
  const [borrowBarcode, setBorrowBarcode] = useState('');
  const [borrowCart, setBorrowCart] = useState<LibraryBook[]>([]);
  const [borrowDueDate, setBorrowDueDate] = useState(() => addDaysIso(getTodayIso(), 3));
  const [submittingPersonal, setSubmittingPersonal] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  // Tab 3: Class Borrow state (Teaching + Homeroom Textbooks)
  const [classBorrowMode, setClassBorrowMode] = useState<ClassBorrowMode>('teaching');
  // 3a. Teaching Borrow
  const [teachClass, setTeachClass] = useState(() => user.assignedClasses?.[0] || '');
  const [teachManualTitle, setTeachManualTitle] = useState('');
  const [teachManualQty, setTeachManualQty] = useState(1);
  const [teachSearch, setTeachSearch] = useState('');
  const [teachItems, setTeachItems] = useState<
    Array<{ id: string; title: string; code?: string; quantity: number }>
  >([]);
  const [teachDueDate, setTeachDueDate] = useState(() => addDaysIso(getTodayIso(), 3));
  const [submittingTeach, setSubmittingTeach] = useState(false);

  // 3b. Homeroom Textbook Borrow
  const [homeClass, setHomeClass] = useState(() => user.assignedClasses?.[0] || '');
  const [homeSubject, setHomeSubject] = useState('');
  const [homeQty, setHomeQty] = useState(10);
  const [homeItems, setHomeItems] = useState<Array<{ id: string; title: string; quantity: number }>>(
    []
  );
  const [homeReturnMonth, setHomeReturnMonth] = useState(() => getDefaultReturnMonth());
  const [submittingHome, setSubmittingHome] = useState(false);

  // Tab 4: Return / Renew Personal
  const [returnCamOpen, setReturnCamOpen] = useState(false);
  const [returnBarcode, setReturnBarcode] = useState('');
  const [returnActions, setReturnActions] = useState<Record<string, 'none' | 'return' | 'renew'>>(
    {}
  );
  const [renewDueDate, setRenewDueDate] = useState(() => addDaysIso(getTodayIso(), 5));
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Tab 5: Digital Library
  const [digitalSearch, setDigitalSearch] = useState('');

  const loadState = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await apiGet<StaffStateResponse>(
          `/api/library/staff/state?staffName=${encodeURIComponent(user.nameKh)}`
        );
        if (res.success) {
          if (res.geofence) setGeofence(res.geofence);
          setClasses(res.classes || []);
          setBorrowedBooks(res.borrowedBooks || []);
          setAvailableBooks(res.availableBooks || []);
          setAllBooks(res.allBooks || res.availableBooks || []);
          setMyRequests(res.myRequests || []);
          setMyClassLoans(res.myClassLoans || []);
          setMyReaderLogs(res.myReaderLogs || []);
          setDigitalItems(res.digitalItems || []);
        }
      } catch {
        if (!silent) {
          setNotice({ type: 'error', text: 'មិនអាចទាញទិន្នន័យបណ្ណាល័យបានទេ!' });
        }
      } finally {
        if (silent) setRefreshing(false);
        else setLoading(false);
      }
    },
    [user.nameKh]
  );

  useEffect(() => {
    void loadState(false);
  }, [loadState]);

  const probeGps = useCallback(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setGpsCoords({ lat, lon });
        if (geofence.lat && geofence.lon) {
          setGpsDist(Math.round(haversineMeters(lat, lon, geofence.lat, geofence.lon)));
        }
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [geofence.lat, geofence.lon]);

  useEffect(() => {
    probeGps();
  }, [probeGps]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setLibraryFeedbackEnabled(next);
    if (next) playLibraryFeedback('tap');
  };

  // 1. Staff Check-In handler
  const handleStaffCheckin = async (method: 'STAFF_BUTTON' | 'STAFF_QR', qrRaw?: string) => {
    setCheckingIn(true);
    setNotice(null);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(
        '/api/library/staff/checkin',
        {
          staffName: user.nameKh,
          staffRole: user.duty || 'បុគ្គលិក/គ្រូបង្រៀន',
          method,
          qrRaw,
          lat: gpsCoords?.lat ?? null,
          lon: gpsCoords?.lon ?? null,
        }
      );
      if (!res.success) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: res.message || 'មិនអាចកត់ត្រាការចូលអានបានទេ!' });
        return;
      }
      playLibraryFeedback('success');
      setQrCamOpen(false);
      setNotice({
        type: 'success',
        text: res.message || 'បានកត់ត្រាការចូលអានបណ្ណាល័យជោគជ័យ!',
      });
      await loadState(true);
    } catch {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការកត់ត្រាការចូលអាន!' });
    } finally {
      setCheckingIn(false);
    }
  };

  // 2. Personal Borrow handlers
  const pendingPersonalCount = useMemo(
    () =>
      myRequests
        .filter((r) => r.type === 'BORROW' && r.status === 'PENDING')
        .reduce((sum, r) => sum + r.books.length, 0),
    [myRequests]
  );

  const remainingPersonalQuota = Math.max(
    0,
    5 - borrowedBooks.length - pendingPersonalCount - borrowCart.length
  );

  const handleAddPersonalBook = useCallback(
    async (rawCode: string) => {
      const clean = rawCode.trim().toUpperCase();
      if (!clean) return;
      setNotice(null);
      if (borrowCart.some((b) => b.code.toUpperCase() === clean)) {
        playLibraryFeedback('tap');
        setNotice({ type: 'info', text: `សៀវភៅលេខកូដ ${clean} មានក្នុងបញ្ជីខ្ចីរួចហើយ!` });
        return;
      }
      if (borrowedBooks.length + pendingPersonalCount + borrowCart.length >= 5) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: 'អាចខ្ចីផ្ទាល់ខ្លួនបានយ៉ាងច្រើន ៥ ក្បាលប៉ុណ្ណោះ!' });
        return;
      }
      const localFound = availableBooks.find((b) => b.code.toUpperCase() === clean);
      if (localFound) {
        playLibraryFeedback('scan');
        setBorrowCart((prev) => [...prev, localFound]);
        setBorrowBarcode('');
        setNotice({
          type: 'success',
          text: `បានបន្ថែមសៀវភៅ «${localFound.title}» (${localFound.code})!`,
        });
        return;
      }
      try {
        const res = await apiGet<{ success: boolean; book?: LibraryBook; message?: string }>(
          `/api/library/public/book/${encodeURIComponent(clean)}`
        );
        if (!res.success || !res.book) {
          playLibraryFeedback('error');
          setNotice({ type: 'error', text: res.message || `រកមិនឃើញលេខកូដ ${clean}!` });
          return;
        }
        if (res.book.status !== 'available') {
          playLibraryFeedback('error');
          setNotice({
            type: 'error',
            text: `សៀវភៅ «${res.book.title}» កំពុងត្រូវបានខ្ចីរួចហើយ!`,
          });
          return;
        }
        playLibraryFeedback('scan');
        setBorrowCart((prev) => [...prev, res.book!]);
        setBorrowBarcode('');
      } catch {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: `រកមិនឃើញលេខកូដ ${clean}!` });
      }
    },
    [availableBooks, borrowCart, borrowedBooks.length, pendingPersonalCount]
  );

  const handleSubmitPersonalBorrow = async () => {
    if (borrowCart.length === 0) return;
    setSubmittingPersonal(true);
    setNotice(null);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(
        '/api/library/public/request',
        {
          type: 'BORROW',
          requesterRole: 'STAFF',
          studentId: staffId,
          studentCode: 'បុគ្គលិក',
          studentName: user.nameKh,
          className: user.duty || 'បុគ្គលិក',
          bookCodes: borrowCart.map((b) => b.code),
          requestedDueDate: borrowDueDate,
        }
      );
      if (!res.success) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: res.message || 'មិនអាចផ្ញើសំណើបានទេ!' });
        return;
      }
      playLibraryFeedback('success');
      setBorrowCart([]);
      setBorrowCamOpen(false);
      setNotice({
        type: 'success',
        text: res.message || 'បានផ្ញើសំណើខ្ចីសៀវភៅផ្ទាល់ខ្លួនជោគជ័យ!',
      });
      await loadState(true);
    } catch {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើ!' });
    } finally {
      setSubmittingPersonal(false);
    }
  };

  // 3a. Teaching Borrow Handlers
  const teachTotals = useMemo(() => {
    const types = teachItems.length;
    const copies = teachItems.reduce((s, it) => s + (it.quantity || 1), 0);
    return { types, copies };
  }, [teachItems]);

  const handleAddTeachItem = (title: string, qty: number, code?: string) => {
    const clean = title.trim();
    if (!clean) return;
    const safeQty = Math.max(1, Math.min(500, qty || 1));
    playLibraryFeedback('tap');
    setTeachItems((prev) => {
      const idx = prev.findIndex((p) => p.title.toLowerCase() === clean.toLowerCase());
      if (idx !== -1) {
        return prev.map((p, i) => (i === idx ? { ...p, quantity: p.quantity + safeQty } : p));
      }
      return [...prev, { id: `T-${Date.now()}-${Math.random()}`, title: clean, code, quantity: safeQty }];
    });
    setTeachManualTitle('');
    setTeachManualQty(1);
  };

  const handleSubmitTeachingBorrow = async () => {
    if (teachItems.length === 0) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមបន្ថែមសៀវភៅសម្រាប់បង្រៀនយ៉ាងតិច ១ ប្រភេទ!' });
      return;
    }
    if (!teachDueDate) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមជ្រើសរើសថ្ងៃសងត្រឡប់!' });
      return;
    }
    setSubmittingTeach(true);
    setNotice(null);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(
        '/api/library/public/request',
        {
          type: 'TEACHING_BORROW',
          requesterRole: 'STAFF',
          studentId: staffId,
          studentCode: 'បុគ្គលិក',
          studentName: user.nameKh,
          className: teachClass || 'សម្រាប់បង្រៀន',
          customItems: teachItems.map((it) => ({
            title: it.title,
            code: it.code || 'TEACH',
            quantity: it.quantity,
          })),
          requestedDueDate: teachDueDate,
        }
      );
      if (!res.success) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: res.message || 'មិនអាចផ្ញើសំណើបានទេ!' });
        return;
      }
      playLibraryFeedback('success');
      setTeachItems([]);
      setNotice({
        type: 'success',
        text: res.message || 'បានផ្ញើសំណើខ្ចីសៀវភៅសម្រាប់បង្រៀនជោគជ័យ! រង់ចាំបណ្ណារក្សយល់ព្រម។',
      });
      await loadState(true);
    } catch {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើ!' });
    } finally {
      setSubmittingTeach(false);
    }
  };

  // 3b. Homeroom Textbook Borrow Handlers
  const homeTotals = useMemo(() => {
    const types = homeItems.length;
    const copies = homeItems.reduce((s, it) => s + (it.quantity || 1), 0);
    return { types, copies };
  }, [homeItems]);

  const handleAddHomeroomItem = () => {
    const clean = homeSubject.trim();
    if (!clean) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមបញ្ចូលឈ្មោះមុខវិជ្ជាសៀវភៅជាមុនសិន!' });
      return;
    }
    const safeQty = Math.max(1, Math.min(500, homeQty || 1));
    playLibraryFeedback('tap');
    setHomeItems((prev) => {
      const idx = prev.findIndex((p) => p.title.toLowerCase() === clean.toLowerCase());
      if (idx !== -1) {
        return prev.map((p, i) => (i === idx ? { ...p, quantity: p.quantity + safeQty } : p));
      }
      return [...prev, { id: `H-${Date.now()}-${Math.random()}`, title: clean, quantity: safeQty }];
    });
    setHomeSubject('');
  };

  const handleSubmitHomeroomBorrow = async () => {
    if (!homeClass) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមជ្រើសរើសថ្នាក់បន្ទុកជាមុនសិន!' });
      return;
    }
    if (homeItems.length === 0) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមបន្ថែមមុខវិជ្ជាសៀវភៅសិក្សាគោលយ៉ាងតិច ១ មុខវិជ្ជា!' });
      return;
    }
    if (!homeReturnMonth) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'សូមជ្រើសរើសខែសងត្រឡប់មកវិញ!' });
      return;
    }
    setSubmittingHome(true);
    setNotice(null);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(
        '/api/library/public/request',
        {
          type: 'HOMEROOM_TEXTBOOK',
          requesterRole: 'STAFF',
          studentId: staffId,
          studentCode: 'គ្រូបន្ទុកថ្នាក់',
          studentName: user.nameKh,
          className: homeClass,
          customItems: homeItems.map((it) => ({
            title: it.title,
            code: 'TEXTBOOK',
            quantity: it.quantity,
          })),
          returnMonth: homeReturnMonth,
        }
      );
      if (!res.success) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: res.message || 'មិនអាចផ្ញើសំណើបានទេ!' });
        return;
      }
      playLibraryFeedback('success');
      setHomeItems([]);
      setNotice({
        type: 'success',
        text:
          res.message ||
          'បានផ្ញើសំណើខ្ចីសៀវភៅសិក្សាគោលជោគជ័យ! រង់ចាំបណ្ណារក្ស/អនុរក្សយល់ព្រម។',
      });
      await loadState(true);
    } catch {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើ!' });
    } finally {
      setSubmittingHome(false);
    }
  };

  // 4. Return / Renew Personal Books
  const selectedReturnCodes = useMemo(
    () => borrowedBooks.filter((b) => returnActions[b.code] === 'return').map((b) => b.code),
    [borrowedBooks, returnActions]
  );
  const selectedRenewCodes = useMemo(
    () => borrowedBooks.filter((b) => returnActions[b.code] === 'renew').map((b) => b.code),
    [borrowedBooks, returnActions]
  );

  const handleScanPersonalReturn = (raw: string) => {
    const clean = raw.trim().toUpperCase();
    if (!clean) return;
    const found = borrowedBooks.find((b) => b.code.toUpperCase() === clean);
    if (!found) {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: `សៀវភៅ ${clean} មិនស្ថិតក្នុងបញ្ជីកំពុងខ្ចីរបស់អ្នកទេ!` });
      return;
    }
    playLibraryFeedback('scan');
    setReturnActions((prev) => ({ ...prev, [found.code]: 'return' }));
    setReturnBarcode('');
  };

  const handleSubmitPersonalReturn = async () => {
    if (selectedReturnCodes.length === 0 && selectedRenewCodes.length === 0) return;
    setSubmittingReturn(true);
    setNotice(null);
    try {
      if (selectedReturnCodes.length > 0) {
        await apiPost('/api/library/public/request', {
          type: 'RETURN',
          requesterRole: 'STAFF',
          studentId: staffId,
          studentCode: 'បុគ្គលិក',
          studentName: user.nameKh,
          className: user.duty || 'បុគ្គលិក',
          bookCodes: selectedReturnCodes,
        });
      }
      if (selectedRenewCodes.length > 0) {
        await apiPost('/api/library/public/request', {
          type: 'RENEW',
          requesterRole: 'STAFF',
          studentId: staffId,
          studentCode: 'បុគ្គលិក',
          studentName: user.nameKh,
          className: user.duty || 'បុគ្គលិក',
          bookCodes: selectedRenewCodes,
          requestedDueDate: renewDueDate,
        });
      }
      playLibraryFeedback('success');
      setReturnActions({});
      setReturnCamOpen(false);
      setNotice({
        type: 'success',
        text: 'បានផ្ញើសំណើសង/ខ្ចីបន្តជោគជ័យ! សូមយកសៀវភៅជូនបណ្ណារក្សពិនិត្យ និងចុចទទួល។',
      });
      await loadState(true);
    } catch {
      playLibraryFeedback('error');
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើ!' });
    } finally {
      setSubmittingReturn(false);
    }
  };

  const filteredTeachSystemBooks = useMemo(() => {
    const q = teachSearch.trim().toLowerCase();
    return allBooks
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          b.code.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [allBooks, teachSearch]);

  const filteredQuickAvailable = useMemo(() => {
    const q = quickSearch.trim().toLowerCase();
    const inCart = new Set(borrowCart.map((b) => b.code.toUpperCase()));
    return availableBooks
      .filter((b) => !inCart.has(b.code.toUpperCase()))
      .filter(
        (b) =>
          !q ||
          b.code.toLowerCase().includes(q) ||
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [availableBooks, borrowCart, quickSearch]);

  const filteredDigital = useMemo(() => {
    const q = digitalSearch.trim().toLowerCase();
    return digitalItems.filter(
      (d) =>
        !q ||
        d.title.toLowerCase().includes(q) ||
        d.author.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
    );
  }, [digitalItems, digitalSearch]);

  const staffTabs: Array<{
    id: StaffLibTab;
    label: string;
    desc: string;
    colorKey: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string | number;
  }> = [
    {
      id: 'checkin',
      label: 'ចូលអានបណ្ណាល័យ',
      desc: 'ស្កែន QR ឬចុចប៊ូតុងចុះឈ្មោះចូលអានបណ្ណាល័យ',
      colorKey: 'teal',
      icon: UserCheck,
      badge: myReaderLogs.length > 0 ? toKhmerNum(myReaderLogs.length) : undefined,
    },
    {
      id: 'personal',
      label: 'ខ្ចីផ្ទាល់ខ្លួន',
      desc: 'ស្កែន Barcode ឬស្វែងរកសៀវភៅសម្រាប់ខ្ចីផ្ទាល់ខ្លួន',
      colorKey: 'blue',
      icon: ScanBarcode,
    },
    {
      id: 'class_borrow',
      label: 'ខ្ចីសម្រាប់ថ្នាក់',
      desc: 'ស្នើសុំខ្ចីសៀវភៅបង្រៀន ឬសៀវភៅសិក្សាគោលសម្រាប់ថ្នាក់',
      colorKey: 'indigo',
      icon: GraduationCap,
    },
    {
      id: 'return',
      label: `សងសៀវភៅ (${toKhmerNum(borrowedBooks.length)})`,
      desc: 'សងសៀវភៅ ឬស្នើសុំខ្ចីបន្តសៀវភៅដែលកំពុងខ្ចី',
      colorKey: 'amber',
      icon: RotateCcw,
      badge: borrowedBooks.length > 0 ? toKhmerNum(borrowedBooks.length) : undefined,
    },
    {
      id: 'digital',
      label: 'បណ្ណាល័យឌីជីថល',
      desc: 'អានឯកសារ PDF វីដេអូ និងធនធានសិក្សាអនឡាញ',
      colorKey: 'violet',
      icon: Globe,
    },
  ];

  const staffLibLauncherItems: LauncherItem[] = staffTabs.map((t) => ({
    id: t.id,
    label: t.label,
    desc: t.desc,
    icon: t.icon,
    colorKey: t.colorKey,
    badge: t.badge,
  }));
  const activeStaffLibLabel =
    staffTabs.find((t) => t.id === activeTab)?.label || 'បណ្ណាល័យសម្រាប់បុគ្គលិក';

  const staffLibActions = (
    <div className="flex flex-wrap items-center gap-2">
      {onSwitchToLibrarian && (
        <button
          type="button"
          onClick={() => {
            playLibraryFeedback('tap');
            onSwitchToLibrarian();
          }}
          className="nav-btn-animated px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold transition"
        >
          ត្រឡប់ទៅផ្ទាំងបណ្ណារក្ស
        </button>
      )}
      <button
        type="button"
        onClick={toggleSound}
        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
          soundOn
            ? 'bg-slate-800 border-teal-500/50 text-teal-300'
            : 'bg-slate-800 border-slate-700 text-slate-300'
        }`}
        title="បើក/បិទសម្លេង និងញ័រ"
      >
        {soundOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
        <span className="hidden sm:inline">{soundOn ? 'សម្លេង/ញ័រ' : 'បិទសម្លេង'}</span>
      </button>
      <button
        type="button"
        onClick={() => {
          playLibraryFeedback('tap');
          void loadState(true);
        }}
        disabled={refreshing}
        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
        title="ផ្ទុកឡើងវិញ"
      >
        <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
      </button>
    </div>
  );

  if (showLauncher) {
    return (
      <ModuleLauncherGrid
        title={`បណ្ណាល័យ ${schoolName} — សម្រាប់បុគ្គលិក`}
        subtitle={`${user.nameKh}${user.duty ? ` · ${user.duty}` : ''} · ចុចជ្រើសរើសមុខងារ`}
        headerIcon={<BookOpen className="w-6 h-6" />}
        headerColorKey="teal"
        items={staffLibLauncherItems}
        topRightExtra={staffLibActions}
        onSelect={(id) => {
          playLibraryFeedback('tap');
          setQrCamOpen(false);
          setBorrowCamOpen(false);
          setReturnCamOpen(false);
          setActiveTab(id as StaffLibTab);
          setNotice(null);
          setShowLauncher(false);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <ModuleBackBar
        onBack={() => {
          setQrCamOpen(false);
          setBorrowCamOpen(false);
          setReturnCamOpen(false);
          setShowLauncher(true);
        }}
        moduleTitle="បណ្ណាល័យបុគ្គលិក"
        activeLabel={activeStaffLibLabel}
        rightExtra={staffLibActions}
      />
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">

      {/* Body */}
      <div className="p-4 sm:p-6 space-y-5 bg-slate-50/40">
        {notice && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
              notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : notice.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-blue-50 border-blue-200 text-blue-800'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
            កំពុងផ្ទុកទិន្នន័យបណ្ណាល័យ...
          </div>
        ) : (
          <>
            {/* =============== TAB 1: STAFF CHECK-IN TO READ =============== */}
            {activeTab === 'checkin' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
                  <div className="pb-3 border-b border-slate-100">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-teal-700" />
                      ចុះឈ្មោះចូលអានបណ្ណាល័យ (សម្រាប់បុគ្គលិក)
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      លោក/លោកស្រីអាចស្កែន QR Code មុខបណ្ណាល័យ ឬចុចប៊ូតុង «ចូលបណ្ណាល័យ» ផ្ទាល់។
                    </p>
                  </div>

                  {gpsDist !== null && (
                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                        gpsDist <= geofence.radiusMeters
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border-amber-200 text-amber-800'
                      }`}
                    >
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span>
                        ចម្ងាយបច្ចុប្បន្នពីបណ្ណាល័យ៖ <strong>{toKhmerNum(gpsDist)} ម៉ែត្រ</strong>{' '}
                        (ដែនអនុញ្ញាត {toKhmerNum(geofence.radiusMeters)} ម៉ែត្រ)
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={checkingIn}
                      onClick={() => {
                        playLibraryFeedback('tap');
                        setQrCamOpen((v) => !v);
                      }}
                      className="py-3.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition"
                    >
                      <QrCode className="w-4 h-4 text-teal-400" />
                      {qrCamOpen ? 'បិទកាមេរ៉ាស្កែន QR' : 'ស្កែន QR ចូលអាន'}
                    </button>

                    <button
                      type="button"
                      disabled={checkingIn}
                      onClick={() => void handleStaffCheckin('STAFF_BUTTON')}
                      className="py-3.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-50"
                    >
                      {checkingIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      ចុចចូលបណ្ណាល័យ
                    </button>
                  </div>

                  <StaffCameraScanner
                    containerId="staff-library-qr-checkin"
                    active={qrCamOpen}
                    promptText="ដាក់កាមេរ៉ាឱ្យចំ QR Code មុខបណ្ណាល័យ"
                    onDetected={(qrRaw) => void handleStaffCheckin('STAFF_QR', qrRaw)}
                    onClose={() => setQrCamOpen(false)}
                  />
                </div>

                {/* Staff Check-in History */}
                <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-slate-500" />
                    ប្រវត្តិចូលអានរបស់អ្នក ({toKhmerNum(myReaderLogs.length)} ដង)
                  </h3>
                  {myReaderLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      មិនទាន់មានប្រវត្តិចូលអានបណ្ណាល័យទេ។
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {myReaderLogs.map((log) => (
                        <div
                          key={log.id}
                          className="py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-mono text-slate-700">
                            {log.date} · {log.time}
                          </span>
                          <span className="font-semibold text-teal-700">
                            {log.method === 'STAFF_QR' ? 'ស្កែន QR' : 'ចុចចូលផ្ទាល់'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =============== TAB 2: PERSONAL BORROW (SAME AS STUDENT) =============== */}
            {activeTab === 'personal' && (
              <div className="space-y-4">
                <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-3 gap-3 text-center tabular-nums">
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">កំពុងខ្ចីផ្ទាល់ខ្លួន</p>
                    <p className="text-lg font-bold text-amber-700">
                      {toKhmerNum(borrowedBooks.length)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">ក្នុងបញ្ជីត្រូវខ្ចី</p>
                    <p className="text-lg font-bold text-teal-700">
                      {toKhmerNum(borrowCart.length)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold text-slate-500">អាចខ្ចីបន្ថែម</p>
                    <p className="text-lg font-bold text-slate-900">
                      {toKhmerNum(remainingPersonalQuota)} / ៥
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        ស្កែន Barcode សៀវភៅ (ខ្ចីផ្ទាល់ខ្លួន)
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          playLibraryFeedback('tap');
                          setBorrowCamOpen((v) => !v);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        {borrowCamOpen ? 'បិទកាមេរ៉ា' : 'បើកកាមេរ៉ាស្កែន'}
                      </button>
                    </div>

                    <StaffCameraScanner
                      containerId="staff-personal-borrow-cam"
                      active={borrowCamOpen}
                      promptText="ស្កែន Barcode លើសៀវភៅ"
                      onDetected={(code) => void handleAddPersonalBook(code)}
                      onClose={() => setBorrowCamOpen(false)}
                    />

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleAddPersonalBook(borrowBarcode);
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={borrowBarcode}
                        onChange={(e) => setBorrowBarcode(e.target.value)}
                        placeholder="វាយ ឬស្កែនលេខកូដ Barcode (ឧ. LIB-2026-001)..."
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold"
                      >
                        បន្ថែម
                      </button>
                    </form>

                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <input
                        type="text"
                        value={quickSearch}
                        onChange={(e) => setQuickSearch(e.target.value)}
                        placeholder="ឬស្វែងរកសៀវភៅទំនេរក្នុងប្រព័ន្ធ..."
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                      />
                      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
                        {filteredQuickAvailable.map((b) => (
                          <div
                            key={b.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-teal-800 mr-2">
                                {b.code}
                              </span>
                              <span className="font-semibold text-slate-900">{b.title}</span>
                            </div>
                            <button
                              type="button"
                              disabled={remainingPersonalQuota <= 0}
                              onClick={() => void handleAddPersonalBook(b.code)}
                              className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-[11px] disabled:opacity-40"
                            >
                              + ខ្ចី
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">
                        បញ្ជីសៀវភៅត្រូវខ្ចី ({toKhmerNum(borrowCart.length)} / ៥ ក្បាល)
                      </h3>
                      {borrowCart.length > 0 && remainingPersonalQuota > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            playLibraryFeedback('tap');
                            setBorrowCamOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-800 text-xs font-bold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          ខ្ចីបន្ថែម
                        </button>
                      )}
                    </div>

                    {borrowCart.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                        មិនទាន់មានសៀវភៅក្នុងបញ្ជីទេ។
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                        {borrowCart.map((b, i) => (
                          <div
                            key={b.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <p className="font-bold text-slate-900">
                                {toKhmerNum(i + 1)}. {b.title}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500">{b.code}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                playLibraryFeedback('tap');
                                setBorrowCart((prev) => prev.filter((x) => x.id !== b.id));
                              }}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        ថ្ងៃសងត្រឡប់ (យ៉ាងយូរ ៥ ថ្ងៃ)
                      </label>
                      <input
                        type="date"
                        value={borrowDueDate}
                        min={todayIso}
                        max={maxDueIso}
                        onChange={(e) => setBorrowDueDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={submittingPersonal || borrowCart.length === 0}
                      onClick={() => void handleSubmitPersonalBorrow()}
                      className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {submittingPersonal ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                      ស្នើសុំខ្ចីផ្ទាល់ខ្លួន ({toKhmerNum(borrowCart.length)} ក្បាល)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* =============== TAB 3: CLASS BORROW (TEACHING + HOMEROOM TEXTBOOKS) =============== */}
            {activeTab === 'class_borrow' && (
              <div className="space-y-5">
                {/* Sub-mode switcher */}
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      playLibraryFeedback('tap');
                      setClassBorrowMode('teaching');
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                      classBorrowMode === 'teaching'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    ១. សម្រាប់បង្រៀន
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playLibraryFeedback('tap');
                      setClassBorrowMode('homeroom');
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-bold transition ${
                      classBorrowMode === 'homeroom'
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    ២. សម្រាប់បន្ទុកថ្នាក់ (ខ្ចីសៀវភៅសិក្សាគោល)
                  </button>
                </div>

                {/* 3A: FOR TEACHING */}
                {classBorrowMode === 'teaching' && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                      <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 flex items-center gap-1.5">
                        <Layers className="w-4 h-4 text-teal-700" />
                        ជ្រើសរើសសៀវភៅសម្រាប់បង្រៀន (បញ្ចូលដោយដៃ ឬរើសពីប្រព័ន្ធ)
                      </h3>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          ថ្នាក់ត្រូវបង្រៀន
                        </label>
                        <select
                          value={teachClass}
                          onChange={(e) => setTeachClass(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                        >
                          <option value="">-- ជ្រើសរើសថ្នាក់ទី (ឬទុកទំនេរ) --</option>
                          {classes.map((cls) => (
                            <option key={cls} value={cls}>
                              ថ្នាក់ទី {cls}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Manual Entry */}
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <p className="text-xs font-bold text-slate-800">បញ្ចូលឈ្មោះសៀវភៅដោយដៃ៖</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="text"
                            value={teachManualTitle}
                            onChange={(e) => setTeachManualTitle(e.target.value)}
                            placeholder="ឈ្មោះសៀវភៅ / មុខវិជ្ជា..."
                            className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={teachManualQty}
                            onChange={(e) => setTeachManualQty(Math.max(1, Number(e.target.value) || 1))}
                            placeholder="ចំនួន"
                            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddTeachItem(teachManualTitle, teachManualQty)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          បន្ថែមចូលបញ្ជីខ្ចី
                        </button>
                      </div>

                      {/* Search System Books */}
                      <div className="space-y-2">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={teachSearch}
                            onChange={(e) => setTeachSearch(e.target.value)}
                            placeholder="ឬចុចស្វែងរកសៀវភៅដែលមានក្នុងប្រព័ន្ធស្រាប់..."
                            className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                          {filteredTeachSystemBooks.map((b) => (
                            <div
                              key={b.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">{b.title}</p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {b.code} · {b.author}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAddTeachItem(b.title, 1, b.code)}
                                className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold whitespace-nowrap"
                              >
                                + ជ្រើស
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Right: Teaching Borrow Summary & Submit */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                      <div className="grid grid-cols-2 gap-3 tabular-nums">
                        <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-center">
                          <p className="text-[11px] font-bold text-teal-800">
                            ចំនួនប្រភេទសៀវភៅបានខ្ចី
                          </p>
                          <p className="text-xl font-bold text-teal-900 mt-0.5">
                            {toKhmerNum(teachTotals.types)} ប្រភេទ
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-center">
                          <p className="text-[11px] font-bold text-blue-800">
                            ចំនួនសៀវភៅសរុបបានខ្ចី
                          </p>
                          <p className="text-xl font-bold text-blue-900 mt-0.5">
                            {toKhmerNum(teachTotals.copies)} ក្បាល
                          </p>
                        </div>
                      </div>

                      {teachItems.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                          មិនទាន់មានសៀវភៅក្នុងបញ្ជីសម្រាប់បង្រៀនទេ។
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {teachItems.map((it, idx) => (
                            <div
                              key={it.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-bold text-slate-900 min-w-0 truncate">
                                {toKhmerNum(idx + 1)}. {it.title}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={it.quantity}
                                  onChange={(e) => {
                                    const q = Math.max(1, Number(e.target.value) || 1);
                                    setTeachItems((prev) =>
                                      prev.map((p) => (p.id === it.id ? { ...p, quantity: q } : p))
                                    );
                                  }}
                                  className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-center font-mono font-bold"
                                />
                                <span className="text-[11px] text-slate-500">ក្បាល</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    playLibraryFeedback('tap');
                                    setTeachItems((prev) => prev.filter((p) => p.id !== it.id));
                                  }}
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-teal-700" />
                          ជ្រើសរើសថ្ងៃសងត្រឡប់
                        </label>
                        <input
                          type="date"
                          value={teachDueDate}
                          min={todayIso}
                          onChange={(e) => setTeachDueDate(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={submittingTeach || teachItems.length === 0}
                        onClick={() => void handleSubmitTeachingBorrow()}
                        className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {submittingTeach ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        ស្នើសុំខ្ចីសម្រាប់បង្រៀន (រង់ចាំយល់ព្រម/បដិសេធ)
                      </button>
                    </div>
                  </div>
                )}

                {/* 3B: HOMEROOM TEXTBOOK BORROW */}
                {classBorrowMode === 'homeroom' && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                      <h3 className="text-sm font-bold text-slate-900 pb-2 border-b border-slate-100 flex items-center gap-1.5">
                        <GraduationCap className="w-4 h-4 text-teal-700" />
                        ខ្ចីសៀវភៅសិក្សាគោលសម្រាប់គ្រូបន្ទុកថ្នាក់
                      </h3>

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          ជ្រើសរើសថ្នាក់បន្ទុក
                        </label>
                        <select
                          value={homeClass}
                          onChange={(e) => setHomeClass(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                        >
                          <option value="">-- សូមជ្រើសរើសថ្នាក់ទី --</option>
                          {classes.map((cls) => (
                            <option key={cls} value={cls}>
                              ថ្នាក់ទី {cls}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Quick subject buttons */}
                      <div>
                        <p className="text-[11px] font-bold text-slate-500 mb-1.5">
                          ជ្រើសមុខវិជ្ជារហ័ស ឬវាយឈ្មោះមុខវិជ្ជាខាងក្រោម៖
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {COMMON_TEXTBOOK_SUBJECTS.map((subj) => (
                            <button
                              key={subj}
                              type="button"
                              onClick={() => {
                                playLibraryFeedback('tap');
                                setHomeSubject(subj);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                                homeSubject === subj
                                  ? 'bg-teal-700 border-teal-700 text-white'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {subj}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            ឈ្មោះមុខវិជ្ជាសៀវភៅសិក្សាគោល
                          </label>
                          <input
                            type="text"
                            value={homeSubject}
                            onChange={(e) => setHomeSubject(e.target.value)}
                            placeholder="ឧ. គណិតវិទ្យា ថ្នាក់ទី១០..."
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            ចំនួនសៀវភៅ (ក្បាល)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={homeQty}
                            onChange={(e) => setHomeQty(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleAddHomeroomItem}
                        className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        បន្ថែមមុខវិជ្ជាបន្តបន្ទាប់
                      </button>
                    </div>

                    {/* Right: Homeroom Textbook Summary & Submit */}
                    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                      <div className="grid grid-cols-2 gap-3 tabular-nums">
                        <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-center">
                          <p className="text-[11px] font-bold text-teal-800">
                            ចំនួនប្រភេទសៀវភៅបានខ្ចី
                          </p>
                          <p className="text-xl font-bold text-teal-900 mt-0.5">
                            {toKhmerNum(homeTotals.types)} មុខវិជ្ជា
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-center">
                          <p className="text-[11px] font-bold text-blue-800">
                            ចំនួនសៀវភៅសរុបបានខ្ចី
                          </p>
                          <p className="text-xl font-bold text-blue-900 mt-0.5">
                            {toKhmerNum(homeTotals.copies)} ក្បាល
                          </p>
                        </div>
                      </div>

                      {homeItems.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                          មិនទាន់មានមុខវិជ្ជាសៀវភៅសិក្សាគោលក្នុងបញ្ជីទេ។
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {homeItems.map((it, idx) => (
                            <div
                              key={it.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-bold text-slate-900">
                                {toKhmerNum(idx + 1)}. {it.title}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={it.quantity}
                                  onChange={(e) => {
                                    const q = Math.max(1, Number(e.target.value) || 1);
                                    setHomeItems((prev) =>
                                      prev.map((p) => (p.id === it.id ? { ...p, quantity: q } : p))
                                    );
                                  }}
                                  className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-center font-mono font-bold"
                                />
                                <span className="text-[11px] text-slate-500">ក្បាល</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    playLibraryFeedback('tap');
                                    setHomeItems((prev) => prev.filter((p) => p.id !== it.id));
                                  }}
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-teal-700" />
                          ជ្រើសរើសខែសងត្រឡប់មកវិញ
                        </label>
                        <input
                          type="month"
                          value={homeReturnMonth}
                          onChange={(e) => setHomeReturnMonth(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={submittingHome || homeItems.length === 0 || !homeClass}
                        onClick={() => void handleSubmitHomeroomBorrow()}
                        className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {submittingHome ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        ស្នើសុំខ្ចីសៀវភៅសិក្សាគោល (រង់ចាំអនុរក្ស/បណ្ណារក្សយល់ព្រម)
                      </button>
                    </div>
                  </div>
                )}

                {/* Staff Requests & Active Class Loans History */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <BookCheck className="w-4 h-4 text-teal-700" />
                    ស្ថានភាពសំណើ និងបញ្ជីខ្ចីរបស់អ្នក ({toKhmerNum(myRequests.length)})
                  </h3>
                  {myRequests.length === 0 && myClassLoans.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      មិនទាន់មានសំណើខ្ចីសៀវភៅទេ។
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {myRequests.slice(0, 12).map((req) => (
                        <div key={req.id} className="py-3 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">
                              {req.type === 'TEACHING_BORROW'
                                ? `ខ្ចីសម្រាប់បង្រៀន (${req.className})`
                                : req.type === 'HOMEROOM_TEXTBOOK'
                                  ? `ខ្ចីសៀវភៅសិក្សាគោល — ថ្នាក់ ${req.className}`
                                  : req.type === 'BORROW'
                                    ? 'ខ្ចីផ្ទាល់ខ្លួន'
                                    : req.type === 'RENEW'
                                      ? 'សុំខ្ចីបន្ត'
                                      : 'សុំសងសៀវភៅ'}{' '}
                              · {toKhmerNum(req.totalTypes || req.books.length)} ប្រភេទ /{' '}
                              {toKhmerNum(
                                req.totalCopies ||
                                  req.books.reduce((s, b) => s + (b.quantity || 1), 0)
                              )}{' '}
                              ក្បាល
                            </span>
                            <span
                              className={`font-bold ${
                                req.status === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : req.status === 'REJECTED'
                                    ? 'text-rose-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {req.status === 'APPROVED'
                                ? 'បានយល់ព្រម'
                                : req.status === 'REJECTED'
                                  ? 'ត្រូវបានបដិសេធ'
                                  : 'រង់ចាំអនុម័ត'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600">
                            {req.books
                              .map(
                                (b) =>
                                  `${b.title}${b.quantity && b.quantity > 1 ? ` (${toKhmerNum(b.quantity)} ក្បាល)` : ''}`
                              )
                              .join(', ')}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            ផ្ញើថ្ងៃ៖ {req.createdAt}
                            {req.requestedDueDate ? ` · ថ្ងៃសង៖ ${req.requestedDueDate}` : ''}
                            {req.returnMonth ? ` · ខែសង៖ ${req.returnMonth}` : ''}
                          </p>
                          {req.status === 'REJECTED' && req.rejectionReason && (
                            <p className="text-[11px] text-rose-700 font-semibold flex items-center gap-1">
                              <XCircle className="w-3.5 h-3.5" />
                              មូលហេតុបដិសេធ៖ {req.rejectionReason}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* =============== TAB 4: RETURN / RENEW PERSONAL =============== */}
            {activeTab === 'return' && (
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    សៀវភៅផ្ទាល់ខ្លួនដែលកំពុងខ្ចី ({toKhmerNum(borrowedBooks.length)} ក្បាល)
                  </h3>
                  {borrowedBooks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        playLibraryFeedback('tap');
                        setReturnCamOpen((v) => !v);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 text-white text-xs font-bold"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {returnCamOpen ? 'បិទកាមេរ៉ា' : 'ស្កែន Barcode សង'}
                    </button>
                  )}
                </div>

                <StaffCameraScanner
                  containerId="staff-personal-return-cam"
                  active={returnCamOpen}
                  promptText="ស្កែន Barcode សៀវភៅត្រូវសង"
                  onDetected={handleScanPersonalReturn}
                  onClose={() => setReturnCamOpen(false)}
                />

                {borrowedBooks.length > 0 && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleScanPersonalReturn(returnBarcode);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={returnBarcode}
                      onChange={(e) => setReturnBarcode(e.target.value)}
                      placeholder="វាយលេខកូដ Barcode សៀវភៅត្រូវសង..."
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold"
                    >
                      ជ្រើសសង
                    </button>
                  </form>
                )}

                {borrowedBooks.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                    អ្នកមិនមានសៀវភៅផ្ទាល់ខ្លួនកំពុងខ្ចីទេ។
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {borrowedBooks.map((b) => {
                      const choice = returnActions[b.code] || 'none';
                      return (
                        <div
                          key={b.id}
                          className="p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-900">{b.title}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {b.code} · ថ្ងៃសង៖ {b.dueDate || '-'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                playLibraryFeedback('tap');
                                setReturnActions((prev) => ({
                                  ...prev,
                                  [b.code]: choice === 'return' ? 'none' : 'return',
                                }));
                              }}
                              className={`px-3 py-1.5 rounded-lg font-bold border ${
                                choice === 'return'
                                  ? 'bg-emerald-700 border-emerald-700 text-white'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              សងសៀវភៅ
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                playLibraryFeedback('tap');
                                setReturnActions((prev) => ({
                                  ...prev,
                                  [b.code]: choice === 'renew' ? 'none' : 'renew',
                                }));
                              }}
                              className={`px-3 py-1.5 rounded-lg font-bold border ${
                                choice === 'renew'
                                  ? 'bg-blue-700 border-blue-700 text-white'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              ខ្ចីបន្ត
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {selectedRenewCodes.length > 0 && (
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1">
                    <label className="block text-xs font-bold text-blue-900">
                      ថ្ងៃសងថ្មីសម្រាប់ខ្ចីបន្ត (យ៉ាងយូរ ៥ ថ្ងៃ)
                    </label>
                    <input
                      type="date"
                      value={renewDueDate}
                      min={todayIso}
                      max={maxDueIso}
                      onChange={(e) => setRenewDueDate(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-blue-300 bg-white text-xs font-semibold"
                    />
                  </div>
                )}

                {borrowedBooks.length > 0 && (
                  <button
                    type="button"
                    disabled={
                      submittingReturn ||
                      (selectedReturnCodes.length === 0 && selectedRenewCodes.length === 0)
                    }
                    onClick={() => void handleSubmitPersonalReturn()}
                    className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold disabled:opacity-50"
                  >
                    ផ្ញើសំណើទៅបណ្ណារក្ស (សង {toKhmerNum(selectedReturnCodes.length)} · ខ្ចីបន្ត{' '}
                    {toKhmerNum(selectedRenewCodes.length)})
                  </button>
                )}
              </div>
            )}

            {/* =============== TAB 5: DIGITAL LIBRARY =============== */}
            {activeTab === 'digital' && (
              <DigitalLibrarySection
                schoolName={orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                items={digitalItems}
                canManage={false}
                visitorContext={{
                  visitorType: 'STAFF',
                  visitorName: user.nameKh,
                  sourceView: 'STAFF_VIEW',
                }}
              />
            )}
          </>
        )}
      </div>
    </div>
    </div>
  );
}
