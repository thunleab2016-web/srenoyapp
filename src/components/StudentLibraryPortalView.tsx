import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  ArrowLeft,
  BookCheck,
  BookOpen,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  LibraryBook,
  LibraryDigitalItem,
  LibraryRequest,
  OrgInfo,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { haversineMeters, toKhmerNum } from '../utils/khmer';
import {
  isLibraryFeedbackEnabled,
  playLibraryFeedback,
  setLibraryFeedbackEnabled,
} from '../utils/libraryFeedback';
import rabbitMascotImg from '../assets/images/khmer_rabbit_sampeah_1795255592762.jpg';
import { DigitalLibrarySection } from './DigitalLibrarySection';
import { extractBookCodeFromQr } from '../utils/libraryBookQr';

interface StudentLibraryPortalViewProps {
  defaultOrgInfo: OrgInfo;
  previewMode?: boolean;
  onExit: () => void;
}

interface StudentDirectoryOption {
  id: string;
  studentId: string;
  studentName: string;
  gender: string;
}

interface VerifiedStudent {
  id: string;
  studentId: string;
  studentName: string;
  className: string;
  gender: string;
  isGuest?: boolean;
  visitorRole?: string;
  visitorOrganization?: string;
}

interface PublicInitResponse {
  success: boolean;
  orgInfo?: OrgInfo;
  geofence?: {
    lat: number;
    lon: number;
    radiusMeters: number;
    requireGeofence: boolean;
  };
  classes?: string[];
  studentsByClass?: Record<string, StudentDirectoryOption[]>;
  digitalItems?: LibraryDigitalItem[];
  cabinets?: Array<{ id: string; code: string; name: string; zone: string; categories: string[] }>;
  internalRules?: string[];
  booksLocationIndex?: Array<{
    id: string;
    code: string;
    title: string;
    author: string;
    category: string;
    source: string;
    publishYear: string;
    cabinetId: string;
    shelfCode: string;
    status: string;
  }>;
  totalBooks?: number;
  availableBooks?: number;
}

interface VerifyStudentResponse {
  success: boolean;
  code?: string;
  message?: string;
  student?: VerifiedStudent;
  borrowedBooks?: LibraryBook[];
  myRequests?: LibraryRequest[];
  digitalItems?: LibraryDigitalItem[];
  availableBooks?: LibraryBook[];
}

interface StudentStateResponse {
  success: boolean;
  borrowedBooks?: LibraryBook[];
  myRequests?: LibraryRequest[];
  availableBooks?: LibraryBook[];
  digitalItems?: LibraryDigitalItem[];
}

type StudentTab = 'borrow' | 'return' | 'digital';

const KH_DIGITS: Record<string, string> = {
  '០': '0',
  '១': '1',
  '២': '2',
  '៣': '3',
  '៤': '4',
  '៥': '5',
  '៦': '6',
  '៧': '7',
  '៨': '8',
  '៩': '9',
};

function formatDobAuto(raw: string): string {
  const ascii = String(raw || '').replace(/[០-៩]/g, (ch) => KH_DIGITS[ch] ?? ch);
  const digits = ascii.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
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

function computeDueStatus(dueDate?: string): {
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
      detail: 'ត្រូវសងថ្ងៃនេះ',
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

function InlineBarcodeScanner({
  containerId,
  active,
  onDetected,
  onClose,
}: {
  containerId: string;
  active: boolean;
  onDetected: (code: string) => void;
  onClose: () => void;
}) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const callbackRef = useRef(onDetected);
  callbackRef.current = onDetected;
  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const [camError, setCamError] = useState<string>('');
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setCamError('');
    setStarting(true);

    const startScanner = async () => {
      try {
        const qr = new Html5Qrcode(containerId);
        scannerRef.current = qr;
        await qr.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
          },
          (decodedText) => {
            const clean = extractBookCodeFromQr(decodedText);
            if (!clean) return;
            const now = Date.now();
            if (lastScanRef.current.code === clean && now - lastScanRef.current.time < 1800) {
              return;
            }
            lastScanRef.current = { code: clean, time: now };
            playLibraryFeedback('scan');
            callbackRef.current(clean);
          },
          () => {
            // ignore frame read errors
          }
        );
        if (!cancelled) setStarting(false);
      } catch (err) {
        if (!cancelled) {
          setStarting(false);
          setCamError(
            err instanceof Error
              ? 'មិនអាចបើកកាមេរ៉ាបានទេ សូមអនុញ្ញាតសិទ្ធិកាមេរ៉ា ឬវាយលេខកូដ QR សៀវភៅដោយផ្ទាល់។'
              : 'មិនអាចបើកកាមេរ៉ាបានទេ!'
          );
        }
      }
    };

    const timer = window.setTimeout(() => {
      void startScanner();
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
    <div className="bg-slate-950 rounded-xl p-3 space-y-2.5 text-white">
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-teal-300">
          <Camera className="w-4 h-4" />
          ដាក់កាមេរ៉ាឱ្យចំ QR Code លើសៀវភៅ
        </span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold transition"
        >
          <CameraOff className="w-3.5 h-3.5" />
          បិទកាមេរ៉ា
        </button>
      </div>
      {starting && (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-teal-400" />
          កំពុងបើកកាមេរ៉ាស្កែន...
        </div>
      )}
      {camError && (
        <div className="p-3 rounded-lg bg-rose-950/70 border border-rose-700 text-rose-200 text-xs">
          {camError}
        </div>
      )}
      {/* Unmanaged container for html5-qrcode */}
      <div id={containerId} className="w-full overflow-hidden rounded-lg bg-black min-h-[180px]" />
    </div>
  );
}

export function StudentLibraryPortalView({
  defaultOrgInfo,
  previewMode = false,
  onExit,
}: StudentLibraryPortalViewProps) {
  const [loadingInit, setLoadingInit] = useState(true);
  const [orgInfo, setOrgInfo] = useState<OrgInfo>(defaultOrgInfo);
  const [geofence, setGeofence] = useState<{
    lat: number;
    lon: number;
    radiusMeters: number;
    requireGeofence: boolean;
  }>({ lat: 0, lon: 0, radiusMeters: 200, requireGeofence: true });
  const [classes, setClasses] = useState<string[]>([]);
  const [studentsByClass, setStudentsByClass] = useState<Record<string, StudentDirectoryOption[]>>({});

  // GPS state
  const [gpsStatus, setGpsStatus] = useState<'loading' | 'ok' | 'out' | 'error'>('loading');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsDistance, setGpsDistance] = useState<number | null>(null);
  const [gpsMessage, setGpsMessage] = useState<string>('');

  const [soundOn, setSoundOn] = useState(() => isLibraryFeedbackEnabled());
  const [entryMode, setEntryMode] = useState<'student' | 'guest' | 'digital'>('student');

  // Immediate 3-second animated welcome splash upon scanning Library QR
  const [qrWelcomeOpen, setQrWelcomeOpen] = useState(true);
  const [qrWelcomeSeconds, setQrWelcomeSeconds] = useState(3);

  // Step 1: Student verification form
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [dobInput, setDobInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState('');

  // Step 1b: Guest (External Visitor) form & session timer
  const [guestName, setGuestName] = useState('');
  const [guestRole, setGuestRole] = useState('');
  const [guestOrg, setGuestOrg] = useState('');
  const [guestWelcomeOpen, setGuestWelcomeOpen] = useState(false);
  const [guestSessionSeconds, setGuestSessionSeconds] = useState(600); // 10 minutes
  const [welcomeAutoSeconds, setWelcomeAutoSeconds] = useState(3);

  // Step 2: Authenticated Student / Guest Library Workspace
  const [student, setStudent] = useState<VerifiedStudent | null>(null);
  const [activeTab, setActiveTab] = useState<StudentTab>('borrow');
  const [borrowedBooks, setBorrowedBooks] = useState<LibraryBook[]>([]);
  const [availableBooks, setAvailableBooks] = useState<LibraryBook[]>([]);
  const [myRequests, setMyRequests] = useState<LibraryRequest[]>([]);
  const [digitalItems, setDigitalItems] = useState<LibraryDigitalItem[]>([]);
  const [refreshingState, setRefreshingState] = useState(false);

  // Banner feedback inside workspace
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Tab 1: Borrow state
  const [borrowCameraOpen, setBorrowCameraOpen] = useState(false);
  const [borrowBarcodeInput, setBorrowBarcodeInput] = useState('');
  const [borrowCart, setBorrowCart] = useState<LibraryBook[]>([]);
  const todayIso = useMemo(() => getTodayIso(), []);
  const maxDueIso = useMemo(() => addDaysIso(todayIso, 5), [todayIso]);
  const [borrowDueDate, setBorrowDueDate] = useState(() => addDaysIso(getTodayIso(), 3));
  const [submittingBorrow, setSubmittingBorrow] = useState(false);
  const [quickBookSearch, setQuickBookSearch] = useState('');
  const borrowInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: Return / Renew state
  const [returnCameraOpen, setReturnCameraOpen] = useState(false);
  const [returnBarcodeInput, setReturnBarcodeInput] = useState('');
  const [returnActions, setReturnActions] = useState<Record<string, 'none' | 'return' | 'renew'>>(
    {}
  );
  const [renewDueDate, setRenewDueDate] = useState(() => addDaysIso(getTodayIso(), 5));
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Tab 3: Digital Library state
  const [digitalSearch, setDigitalSearch] = useState('');
  const [internalRules, setInternalRules] = useState<string[]>([]);
  const [rulesExpanded, setRulesExpanded] = useState(true);
  const [cabinets, setCabinets] = useState<
    Array<{ id: string; code: string; name: string; zone: string; categories: string[] }>
  >([]);
  const [booksLocationIndex, setBooksLocationIndex] = useState<
    Array<{
      id: string;
      code: string;
      title: string;
      author: string;
      category: string;
      source: string;
      publishYear: string;
      cabinetId: string;
      shelfCode: string;
      status: string;
    }>
  >([]);
  const [locateQuery] = useState<string>(() => {
    try {
      return new URLSearchParams(window.location.search).get('locate') || '';
    } catch {
      return '';
    }
  });

  const schoolName = orgInfo.orgName || defaultOrgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

  const checkLocation = useCallback(
    (geo: { lat: number; lon: number; radiusMeters: number; requireGeofence: boolean }) => {
      if (previewMode) {
        setGpsStatus('ok');
        setGpsMessage('កំពុងសាកល្បងពីគណនីបណ្ណារក្ស/Admin (មិនចាំបាច់ផ្ទៀងផ្ទាត់ GPS)');
        return;
      }
      if (!geo.requireGeofence) {
        setGpsStatus('ok');
        setGpsMessage('ប្រព័ន្ធមិនបានកំណត់ការរឹតត្បិតទីតាំង GPS ទេ។');
        return;
      }
      if (!navigator.geolocation) {
        setGpsStatus('error');
        setGpsMessage('ឧបករណ៍របស់អ្នកមិនគាំទ្រ GPS ទេ។');
        return;
      }
      setGpsStatus('loading');
      setGpsMessage('កំពុងផ្ទៀងផ្ទាត់ទីតាំងក្នុងបរិវេណសាលារៀន...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          setGpsCoords({ lat, lon });
          const dist = Math.round(haversineMeters(lat, lon, geo.lat, geo.lon));
          setGpsDistance(dist);
          if (dist <= geo.radiusMeters) {
            setGpsStatus('ok');
            setGpsMessage(`ទីតាំងត្រឹមត្រូវ៖ នៅក្នុងបរិវេណសាលា (${toKhmerNum(dist)} ម៉ែត្រ)`);
          } else {
            setGpsStatus('out');
            setGpsMessage(
              `អ្នកនៅក្រៅបរិវេណសាលារៀន (${toKhmerNum(dist)} ម៉ែត្រ — កំណត់អនុញ្ញាត ${toKhmerNum(geo.radiusMeters)} ម៉ែត្រ)`
            );
          }
        },
        () => {
          setGpsStatus('error');
          setGpsMessage('សូមបើកទីតាំង (GPS) លើទូរស័ព្ទ រួចចុចពិនិត្យទីតាំងម្ដងទៀត!');
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 }
      );
    },
    [previewMode]
  );

  useEffect(() => {
    let active = true;
    const loadInit = async () => {
      setLoadingInit(true);
      try {
        const res = await apiGet<PublicInitResponse>('/api/library/public/init');
        if (!active) return;
        if (res.success) {
          if (res.orgInfo) setOrgInfo(res.orgInfo);
          const geo = res.geofence || {
            lat: 0,
            lon: 0,
            radiusMeters: 200,
            requireGeofence: true,
          };
          setGeofence(geo);
          setClasses(res.classes || []);
          setStudentsByClass(res.studentsByClass || {});
          setDigitalItems(res.digitalItems || []);
          if (Array.isArray(res.internalRules)) setInternalRules(res.internalRules);
          if (Array.isArray(res.cabinets)) setCabinets(res.cabinets);
          if (Array.isArray(res.booksLocationIndex)) setBooksLocationIndex(res.booksLocationIndex);
          checkLocation(geo);
        }
      } catch {
        if (active) {
          setVerifyError('មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបណ្ណាល័យបានទេ សូមសាកល្បងម្ដងទៀត!');
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    void loadInit();
    return () => {
      active = false;
    };
  }, [checkLocation]);

  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    return studentsByClass[selectedClass] || [];
  }, [selectedClass, studentsByClass]);

  const handleClassChange = (cls: string) => {
    setSelectedClass(cls);
    setSelectedStudentId('');
    setVerifyError('');
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setLibraryFeedbackEnabled(next);
    if (next) playLibraryFeedback('tap');
  };

  // Immediate 3-second QR scan welcome splash auto-dismiss countdown
  useEffect(() => {
    if (!qrWelcomeOpen) return;
    if (qrWelcomeSeconds <= 0) {
      setQrWelcomeOpen(false);
      return;
    }
    const id = window.setTimeout(() => {
      setQrWelcomeSeconds((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [qrWelcomeOpen, qrWelcomeSeconds]);

  // Guest 10-minute session countdown + gentle splash timer
  useEffect(() => {
    if (!student?.isGuest) return;
    const id = window.setInterval(() => {
      setGuestSessionSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [student?.isGuest]);

  useEffect(() => {
    if (!guestWelcomeOpen) return;
    if (welcomeAutoSeconds <= 0) {
      setGuestWelcomeOpen(false);
      return;
    }
    const id = window.setTimeout(() => {
      setWelcomeAutoSeconds((s) => s - 1);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [guestWelcomeOpen, welcomeAutoSeconds]);

  const handleGuestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');

    if (!guestName.trim() || !guestRole.trim() || !guestOrg.trim()) {
      playLibraryFeedback('error');
      setVerifyError('សូមបញ្ចូលឈ្មោះ តួនាទី និងអង្គភាពរបស់អ្នកឱ្យបានគ្រប់គ្រាន់!');
      return;
    }

    if (!previewMode && geofence.requireGeofence) {
      if (gpsStatus === 'error' || !gpsCoords) {
        playLibraryFeedback('error');
        setVerifyError(
          'សូមបើកទីតាំង GPS លើទូរស័ព្ទ! តំណភ្ជាប់បណ្ណាល័យអាចប្រើប្រាស់បានតែនៅក្នុងបរិវេណសាលារៀនប៉ុណ្ណោះ។'
        );
        return;
      }
      if (gpsStatus === 'out') {
        playLibraryFeedback('error');
        setVerifyError(gpsMessage);
        return;
      }
    }

    setVerifying(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        guest?: VerifiedStudent;
        borrowedBooks?: LibraryBook[];
        myRequests?: LibraryRequest[];
        digitalItems?: LibraryDigitalItem[];
        availableBooks?: LibraryBook[];
      }>('/api/library/public/guest-checkin', {
        guestName: guestName.trim(),
        visitorRole: guestRole.trim(),
        visitorOrganization: guestOrg.trim(),
        lat: gpsCoords?.lat ?? null,
        lon: gpsCoords?.lon ?? null,
        previewBypass: previewMode,
      });

      if (!res.success || !res.guest) {
        playLibraryFeedback('error');
        setVerifyError(res.message || 'មិនអាចចុះឈ្មោះចូលអានបានទេ សូមសាកល្បងម្ដងទៀត!');
        return;
      }

      playLibraryFeedback('welcome');
      setStudent({ ...res.guest, isGuest: true });
      setBorrowedBooks(res.borrowedBooks || []);
      setMyRequests(res.myRequests || []);
      setDigitalItems(res.digitalItems || []);
      setAvailableBooks(res.availableBooks || []);
      setGuestSessionSeconds(600);
      setWelcomeAutoSeconds(3);
      setGuestWelcomeOpen(true);
      setNotice({
        type: 'success',
        text: `សូមស្វាគមន៍ ${res.guest.studentName} (${res.guest.visitorRole} · ${res.guest.visitorOrganization}) មកកាន់បណ្ណាល័យ ${schoolName}!`,
      });
    } catch {
      playLibraryFeedback('error');
      setVerifyError('មានបញ្ហាក្នុងការចុះឈ្មោះចូលអាន សូមសាកល្បងម្ដងទៀត!');
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyError('');

    if (!selectedClass || !selectedStudentId) {
      playLibraryFeedback('error');
      setVerifyError('សូមជ្រើសរើសថ្នាក់ទី និងឈ្មោះសិស្សជាមុនសិន!');
      return;
    }
    const cleanDigits = dobInput.replace(/\D/g, '');
    if (cleanDigits.length !== 8) {
      playLibraryFeedback('error');
      setVerifyError('សូមបញ្ចូលថ្ងៃខែឆ្នាំកំណើតឱ្យគ្រប់ ៨ ខ្ទង់ (ឧ. 23111994 → 23-11-1994)');
      return;
    }

    if (!previewMode && geofence.requireGeofence) {
      if (gpsStatus === 'error' || !gpsCoords) {
        playLibraryFeedback('error');
        setVerifyError(
          'សូមបើកទីតាំង GPS លើទូរស័ព្ទ! តំណភ្ជាប់បណ្ណាល័យអាចប្រើប្រាស់បានតែនៅក្នុងបរិវេណសាលារៀនប៉ុណ្ណោះ។'
        );
        return;
      }
      if (gpsStatus === 'out') {
        playLibraryFeedback('error');
        setVerifyError(gpsMessage);
        return;
      }
    }

    setVerifying(true);
    try {
      const res = await apiPost<VerifyStudentResponse>('/api/library/public/verify-student', {
        className: selectedClass,
        studentId: selectedStudentId,
        dobInput,
        lat: gpsCoords?.lat ?? null,
        lon: gpsCoords?.lon ?? null,
        previewBypass: previewMode,
      });

      if (!res.success || !res.student) {
        playLibraryFeedback('error');
        setVerifyError(res.message || 'ព័ត៌មានសិស្សមិនត្រឹមត្រូវ សូមសាកល្បងម្ដងទៀត');
        return;
      }

      playLibraryFeedback('success');
      setStudent(res.student);
      setBorrowedBooks(res.borrowedBooks || []);
      setMyRequests(res.myRequests || []);
      setDigitalItems(res.digitalItems || []);
      setAvailableBooks(res.availableBooks || []);
      setNotice({
        type: 'success',
        text: `សូមស្វាគមន៍ ${res.student.studentName} (ថ្នាក់ ${res.student.className})! ប្រព័ន្ធបានកត់ត្រាការចូលអានរបស់អ្នករួចរាល់។`,
      });
    } catch {
      playLibraryFeedback('error');
      setVerifyError('ព័ត៌មានសិស្សមិនត្រឹមត្រូវ សូមសាកល្បងម្ដងទៀត');
    } finally {
      setVerifying(false);
    }
  };

  const refreshStudentState = useCallback(async () => {
    if (!student) return;
    setRefreshingState(true);
    try {
      const res = await apiGet<StudentStateResponse>(
        `/api/library/public/student-state?studentId=${encodeURIComponent(student.id)}&studentName=${encodeURIComponent(student.studentName)}`
      );
      if (res.success) {
        setBorrowedBooks(res.borrowedBooks || []);
        setMyRequests(res.myRequests || []);
        setAvailableBooks(res.availableBooks || []);
        if (res.digitalItems) setDigitalItems(res.digitalItems);
      }
    } catch {
      // ignore transient error
    } finally {
      setRefreshingState(false);
    }
  }, [student]);

  const pendingBorrowBooksCount = useMemo(() => {
    return myRequests
      .filter((r) => r.type === 'BORROW' && r.status === 'PENDING')
      .reduce((sum, r) => sum + r.books.length, 0);
  }, [myRequests]);

  const remainingBorrowQuota = Math.max(
    0,
    5 - borrowedBooks.length - pendingBorrowBooksCount - borrowCart.length
  );

  // Add a book by QR code to borrowCart
  const handleAddBookByBarcode = useCallback(
    async (rawCode: string) => {
      const clean = extractBookCodeFromQr(rawCode);
      if (!clean) return;
      setNotice(null);

      if (borrowCart.some((b) => b.code.toUpperCase() === clean)) {
        setNotice({
          type: 'info',
          text: `សៀវភៅលេខកូដ ${clean} មានក្នុងបញ្ជីត្រូវខ្ចីរួចហើយ!`,
        });
        return;
      }

      if (borrowedBooks.length + pendingBorrowBooksCount + borrowCart.length >= 5) {
        setNotice({
          type: 'error',
          text: 'សិស្សម្នាក់អាចខ្ចីសៀវភៅបានយ៉ាងច្រើន ៥ ក្បាលប៉ុណ្ណោះ!',
        });
        return;
      }

      // Check local availableBooks first, else query server
      const localFound = availableBooks.find((b) => b.code.toUpperCase() === clean);
      if (localFound) {
        setBorrowCart((prev) => [...prev, localFound]);
        setBorrowBarcodeInput('');
        setNotice({
          type: 'success',
          text: `បានបញ្ចូលសៀវភៅ «${localFound.title}» (${localFound.code}) ទៅក្នុងបញ្ជីខ្ចី!`,
        });
        return;
      }

      try {
        const res = await apiGet<{ success: boolean; book?: LibraryBook; message?: string }>(
          `/api/library/public/book/${encodeURIComponent(clean)}`
        );
        if (!res.success || !res.book) {
          setNotice({
            type: 'error',
            text: res.message || `រកមិនឃើញសៀវភៅលេខកូដ ${clean} ក្នុងប្រព័ន្ធទេ!`,
          });
          return;
        }
        if (res.book.status !== 'available') {
          setNotice({
            type: 'error',
            text: `សៀវភៅ «${res.book.title}» (${res.book.code}) កំពុងត្រូវបានខ្ចីរួចហើយ!`,
          });
          return;
        }
        setBorrowCart((prev) => [...prev, res.book!]);
        setBorrowBarcodeInput('');
        setNotice({
          type: 'success',
          text: `បានបញ្ចូលសៀវភៅ «${res.book.title}» (${res.book.code}) ទៅក្នុងបញ្ជីខ្ចី!`,
        });
      } catch {
        setNotice({
          type: 'error',
          text: `រកមិនឃើញសៀវភៅលេខកូដ ${clean} ក្នុងបណ្ណាល័យទេ!`,
        });
      }
    },
    [availableBooks, borrowCart, borrowedBooks.length, pendingBorrowBooksCount]
  );

  const handleSubmitBorrowRequest = async () => {
    if (!student) return;
    if (borrowCart.length === 0) {
      setNotice({ type: 'error', text: 'សូមស្កែន ឬជ្រើសរើសសៀវភៅយ៉ាងតិច ១ ក្បាលជាមុនសិន!' });
      return;
    }
    if (!borrowDueDate || borrowDueDate < todayIso || borrowDueDate > maxDueIso) {
      setNotice({
        type: 'error',
        text: 'សូមជ្រើសរើសថ្ងៃសងត្រឡប់ (យ៉ាងយូរ ៥ ថ្ងៃគិតពីថ្ងៃនេះ)!',
      });
      return;
    }

    setSubmittingBorrow(true);
    setNotice(null);
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(
        '/api/library/public/request',
        {
          type: 'BORROW',
          requesterRole: student.isGuest ? 'GUEST' : 'STUDENT',
          visitorRole: student.visitorRole,
          visitorOrganization: student.visitorOrganization,
          studentId: student.id,
          studentCode: student.studentId,
          studentName: student.studentName,
          className: student.className,
          bookCodes: borrowCart.map((b) => b.code),
          requestedDueDate: borrowDueDate,
        }
      );
      if (!res.success) {
        playLibraryFeedback('error');
        setNotice({ type: 'error', text: res.message || 'មិនអាចផ្ញើសំណើខ្ចីសៀវភៅបានទេ!' });
        return;
      }
      playLibraryFeedback('success');
      setBorrowCart([]);
      setBorrowCameraOpen(false);
      setNotice({
        type: 'success',
        text:
          res.message ||
          'បានផ្ញើសំណើខ្ចីសៀវភៅជោគជ័យ! សូមរង់ចាំបណ្ណារក្ស ឬ Admin ពិនិត្យ និងអនុម័ត។',
      });
      await refreshStudentState();
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើខ្ចីសៀវភៅ!' });
    } finally {
      setSubmittingBorrow(false);
    }
  };

  // Tab 2: Scan borrowed book QR code to mark for return
  const handleScanBorrowedBook = useCallback(
    (rawCode: string) => {
      const clean = extractBookCodeFromQr(rawCode);
      if (!clean) return;
      const matched = borrowedBooks.find((b) => b.code.toUpperCase() === clean);
      if (!matched) {
        setNotice({
          type: 'error',
          text: `សៀវភៅលេខកូដ ${clean} មិនស្ថិតក្នុងបញ្ជីសៀវភៅដែលអ្នកកំពុងខ្ចីទេ!`,
        });
        return;
      }
      setReturnActions((prev) => ({
        ...prev,
        [matched.code]: prev[matched.code] === 'return' ? 'return' : 'return',
      }));
      setReturnBarcodeInput('');
      setNotice({
        type: 'success',
        text: `បានជ្រើសសៀវភៅ «${matched.title}» (${matched.code}) សម្រាប់សងត្រឡប់! អ្នកអាចប្ដូរទៅ "ខ្ចីបន្ត" ប្រសិនបើត្រូវការ។`,
      });
    },
    [borrowedBooks]
  );

  const selectedReturnCodes = useMemo(
    () =>
      borrowedBooks
        .filter((b) => returnActions[b.code] === 'return')
        .map((b) => b.code),
    [borrowedBooks, returnActions]
  );

  const selectedRenewCodes = useMemo(
    () =>
      borrowedBooks
        .filter((b) => returnActions[b.code] === 'renew')
        .map((b) => b.code),
    [borrowedBooks, returnActions]
  );

  const handleSubmitReturnOrRenew = async () => {
    if (!student) return;
    if (selectedReturnCodes.length === 0 && selectedRenewCodes.length === 0) {
      setNotice({
        type: 'error',
        text: 'សូមស្កែន ឬជ្រើសរើសសៀវភៅដែលត្រូវសង ឬខ្ចីបន្តយ៉ាងតិច ១ ក្បាល!',
      });
      return;
    }
    if (selectedRenewCodes.length > 0 && (!renewDueDate || renewDueDate < todayIso || renewDueDate > maxDueIso)) {
      setNotice({
        type: 'error',
        text: 'ថ្ងៃសងថ្មីសម្រាប់ការខ្ចីបន្ត អាចជ្រើសបានយ៉ាងយូរ ៥ ថ្ងៃគិតពីថ្ងៃនេះ!',
      });
      return;
    }

    setSubmittingReturn(true);
    setNotice(null);
    try {
      const messages: string[] = [];
      if (selectedReturnCodes.length > 0) {
        const resRet = await apiPost<{ success: boolean; message?: string }>(
          '/api/library/public/request',
          {
            type: 'RETURN',
            studentId: student.id,
            studentCode: student.studentId,
            studentName: student.studentName,
            className: student.className,
            bookCodes: selectedReturnCodes,
          }
        );
        if (!resRet.success) {
          setNotice({ type: 'error', text: resRet.message || 'មិនអាចផ្ញើសំណើសងសៀវភៅបានទេ!' });
          return;
        }
        messages.push(`សំណើសងសៀវភៅ ${toKhmerNum(selectedReturnCodes.length)} ក្បាល`);
      }

      if (selectedRenewCodes.length > 0) {
        const resRen = await apiPost<{ success: boolean; message?: string }>(
          '/api/library/public/request',
          {
            type: 'RENEW',
            studentId: student.id,
            studentCode: student.studentId,
            studentName: student.studentName,
            className: student.className,
            bookCodes: selectedRenewCodes,
            requestedDueDate: renewDueDate,
          }
        );
        if (!resRen.success) {
          setNotice({ type: 'error', text: resRen.message || 'មិនអាចផ្ញើសំណើខ្ចីបន្តបានទេ!' });
          return;
        }
        messages.push(`សំណើខ្ចីបន្ត ${toKhmerNum(selectedRenewCodes.length)} ក្បាល`);
      }

      setReturnActions({});
      setReturnCameraOpen(false);
      setNotice({
        type: 'success',
        text: `បានផ្ញើ ${messages.join(' និង ')} ជោគជ័យ! សូមយកសៀវភៅជូនបណ្ណារក្សពិនិត្យ និងចុចទទួល/យល់ព្រម។`,
      });
      await refreshStudentState();
    } catch {
      setNotice({ type: 'error', text: 'មានបញ្ហាក្នុងការផ្ញើសំណើ!' });
    } finally {
      setSubmittingReturn(false);
    }
  };

  const filteredQuickAvailable = useMemo(() => {
    const q = quickBookSearch.trim().toLowerCase();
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
      .slice(0, 12);
  }, [availableBooks, borrowCart, quickBookSearch]);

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

  // =================== STEP 0: 3-SECOND ANIMATED WELCOME SPLASH ON QR SCAN ===================
  if (qrWelcomeOpen) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-teal-50 dark:from-slate-950 dark:via-slate-900 dark:to-teal-950 flex items-center justify-center p-4 overflow-hidden relative">
        <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-amber-200/35 blur-3xl animate-mascot-halo" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-teal-200/35 blur-3xl animate-mascot-halo" />

        <div className="animate-welcome-enter relative z-10 w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur rounded-3xl border border-amber-200/90 dark:border-amber-700/40 p-6 sm:p-8 text-center space-y-5 shadow-xl">
          <div className="text-xs font-bold tracking-wide text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>សូមគោរពស្វាគមន៍ · បណ្ណាល័យសាលារៀន</span>
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
          </div>

          <h1 className="font-moul text-lg sm:text-xl text-teal-800 dark:text-teal-300 leading-loose">
            សូមស្វាគមន៍មកកាន់បណ្ណាល័យ នៃ{schoolName}
          </h1>

          {/* Animated Cambodia SEA Games 2023 White Rabbit Mascot Dancing & Sampeah Greeting */}
          <div className="relative mx-auto w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
            <div className="absolute inset-1 rounded-full bg-gradient-to-tr from-amber-200/70 via-yellow-100/50 to-teal-200/70 animate-mascot-halo" />
            <img
              src={rabbitMascotImg}
              alt="ទន្សាយស រចនាបថស៊ីហ្គេម ២០២៣ កម្ពុជា រាំជម្រាបសួរស្វាគមន៍បណ្ណាល័យ"
              referrerPolicy="no-referrer"
              className="relative z-10 w-52 h-52 sm:w-60 sm:h-60 object-cover rounded-full border-4 border-amber-300/90 shadow-lg animate-rabbit-dance"
            />
          </div>

          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            ជម្រាបសួរ! រីករាយស្វាគមន៍មកកាន់បណ្ណាល័យ និងបណ្ណាល័យឌីជីថល
          </p>

          {/* 3-second smooth progress bar + instant enter */}
          <div className="space-y-3 pt-1">
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div className="h-full w-full rounded-full bg-gradient-to-r from-amber-500 via-teal-600 to-emerald-500 animate-splash-progress" />
            </div>

            <div className="flex items-center justify-between gap-3 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="tabular-nums">
                ចូលដោយស្វ័យប្រវត្តិក្នុង {toKhmerNum(Math.max(0, qrWelcomeSeconds))} វិនាទី
              </span>
              <button
                type="button"
                onClick={() => {
                  playLibraryFeedback('tap');
                  setQrWelcomeOpen(false);
                }}
                className="font-bold text-teal-700 dark:text-teal-300 hover:underline whitespace-nowrap"
              >
                ចូលឥឡូវនេះ →
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =================== STEP 1: WELCOME, DIRECT DIGITAL LIBRARY & STUDENT VERIFICATION ===================
  if (!student) {
    const isDigitalPreview = entryMode === 'digital';
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 py-3 sticky top-0 z-30">
          <div className={`${isDigitalPreview ? 'max-w-5xl' : 'max-w-lg'} mx-auto flex items-center justify-between gap-2 transition-all`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-sm font-bold text-slate-900 truncate">
                  បណ្ណាល័យ {schoolName}
                </h1>
                <p className="text-[11px] text-slate-500 truncate">
                  ប្រព័ន្ធចូលអាន ខ្ចី-សងសៀវភៅ និងបណ្ណាល័យឌីជីថល
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                title="បើក/បិទសម្លេង និងញ័រ"
              >
                {soundOn ? <Volume2 className="w-3.5 h-3.5 text-teal-700" /> : <VolumeX className="w-3.5 h-3.5" />}
              </button>
              {previewMode && (
                <button
                  type="button"
                  onClick={() => {
                    playLibraryFeedback('tap');
                    onExit();
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  ត្រឡប់ទៅបណ្ណារក្ស
                </button>
              )}
            </div>
          </div>
        </header>

        <main className={`flex-1 flex ${isDigitalPreview ? 'items-start' : 'items-center'} justify-center p-4`}>
          <div className={`w-full ${isDigitalPreview ? 'max-w-5xl' : 'max-w-lg'} bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 transition-all`}>
            <div className="text-center space-y-1.5">
              <h2 className="font-moul text-base sm:text-lg text-teal-800 leading-relaxed">
                បណ្ណាល័យ {schoolName} ស្វាគមន៍
              </h2>
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                {isDigitalPreview
                  ? 'អានសៀវភៅ PDF និងចូលបណ្ណាល័យឌីជីថលដោយសេរី មិនចាំបាច់ចុះឈ្មោះ'
                  : 'សូមជ្រើសរើសព័ត៌មានរបស់អ្នក ឬចូលមើលបណ្ណាល័យឌីជីថលភ្លាមៗ'}
              </p>
            </div>

            {/* Book Location Finder Card when scanned via Master Book Directory Location QR */}
            {locateQuery && (() => {
              const q = locateQuery.trim().toLowerCase();
              const matched = booksLocationIndex.filter(
                (b) => b.title.toLowerCase().includes(q) || b.code.toLowerCase() === q
              );
              const first = matched[0];
              const cab = first
                ? cabinets.find(
                    (c) =>
                      c.id === first.cabinetId ||
                      (!first.cabinetId && c.categories.includes(first.category))
                  )
                : null;
              return (
                <div className="p-3.5 rounded-xl bg-blue-50 border-2 border-blue-300 text-xs space-y-1.5">
                  <div className="font-extrabold text-blue-900 flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>ទីតាំងសៀវភៅក្នុងបណ្ណាល័យ៖ {locateQuery}</span>
                  </div>
                  {first ? (
                    <div className="text-blue-900 space-y-0.5">
                      <div>
                        ទីតាំង៖{' '}
                        <strong className="text-sm text-blue-800">
                          {cab ? `${cab.code} (${cab.zone})` : 'ទូរ A'} · {first.shelfCode || 'ធ្នើរ ១'}
                        </strong>
                      </div>
                      <div className="text-[11px] text-blue-700">
                        ចំនួនសរុប {toKhmerNum(matched.length)} ក្បាល (នៅសល់អាចខ្ចីបាន{' '}
                        {toKhmerNum(matched.filter((m) => m.status === 'available').length)} ក្បាល)
                        {first.source ? ` · ប្រភព៖ ${first.source}` : ''}
                      </div>
                    </div>
                  ) : (
                    <div className="text-slate-600">
                      កំពុងស្វែងរកទីតាំងសៀវភៅ «{locateQuery}» — សូមសាកសួរបណ្ណារក្សប្រសិនបើរកមិនឃើញ។
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Library Internal Rules Panel shown on QR Check-in */}
            {internalRules.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                <button
                  type="button"
                  onClick={() => setRulesExpanded((v) => !v)}
                  className="w-full flex items-center justify-between text-left"
                >
                  <span className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>បទបញ្ជាផ្ទៃក្នុងរបស់បណ្ណាល័យ ({toKhmerNum(internalRules.length)} ប្រការ)</span>
                  </span>
                  <span className="text-[11px] font-bold text-amber-700">
                    {rulesExpanded ? 'បង្រួម ▲' : 'មើលលម្អិត ▼'}
                  </span>
                </button>
                {rulesExpanded && (
                  <ul className="space-y-1 text-[11px] text-amber-950 leading-relaxed pt-1 border-t border-amber-200/80">
                    {internalRules.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* 3-Mode Selector: Student | Guest | Immediate Digital Library (no registration required) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100">
              <button
                type="button"
                onClick={() => {
                  playLibraryFeedback('tap');
                  setEntryMode('student');
                  setVerifyError('');
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                  entryMode === 'student'
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                ខ្ញុំជាសិស្ស
              </button>
              <button
                type="button"
                onClick={() => {
                  playLibraryFeedback('tap');
                  setEntryMode('guest');
                  setVerifyError('');
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                  entryMode === 'guest'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                <UserRound className="w-3.5 h-3.5 shrink-0" />
                ខ្ញុំមិនមែនជាសិស្សទេ
              </button>
              <button
                type="button"
                onClick={() => {
                  playLibraryFeedback('tap');
                  setEntryMode('digital');
                  setVerifyError('');
                }}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                  entryMode === 'digital'
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-700 hover:bg-white/70'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                បណ្ណាល័យឌីជីថល
              </button>
            </div>

            {previewMode && (
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  មុខងារសាកល្បងសម្រាប់បណ្ណារក្ស/Admin៖ អាចសាកល្បងផ្ទៀងផ្ទាត់សិស្ស អ្នកក្រៅ ឬមើលបណ្ណាល័យឌីជីថលដោយមិនចាំបាច់ស្ថិតក្នុងដែន GPS សាលា។
                </span>
              </div>
            )}

            {/* Campus GPS Geofence Banner (only when GPS verification is enabled AND user is registering as student/guest) */}
            {!previewMode && !isDigitalPreview && geofence.requireGeofence && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                  gpsStatus === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : gpsStatus === 'loading'
                      ? 'bg-slate-50 border-slate-200 text-slate-600'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0">
                  {gpsStatus === 'loading' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0 mt-0.5" />
                  ) : (
                    <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span className="font-medium leading-relaxed">{gpsMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playLibraryFeedback('tap');
                    checkLocation(geofence);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  ពិនិត្យ GPS
                </button>
              </div>
            )}

            {loadingInit ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-5 h-5 animate-spin text-teal-700" />
                កំពុងទាញទិន្នន័យបណ្ណាល័យ...
              </div>
            ) : entryMode === 'digital' ? (
              /* IMMEDIATE DIGITAL LIBRARY ACCESS WITHOUT REGISTRATION */
              <div className="space-y-4">
                <DigitalLibrarySection
                  schoolName={schoolName}
                  items={digitalItems}
                  canManage={false}
                  visitorContext={{
                    visitorType: 'PUBLIC_QR',
                    sourceView: 'QR_STEP1',
                  }}
                />
              </div>
            ) : entryMode === 'guest' ? (
              /* EXTERNAL VISITOR / GUEST FORM */
              <form onSubmit={handleGuestSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ១. ឈ្មោះពេញរបស់អ្នក
                  </label>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => {
                      setGuestName(e.target.value);
                      setVerifyError('');
                    }}
                    placeholder="គោត្តនាម និងនាម..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ២. តួនាទី
                  </label>
                  <input
                    type="text"
                    value={guestRole}
                    onChange={(e) => {
                      setGuestRole(e.target.value);
                      setVerifyError('');
                    }}
                    placeholder="ឧ. មាតាបិតាសិស្ស, មន្ត្រីអប់រំ, ភ្ញៀវកិត្តិយស..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ៣. អង្គភាព / ស្ថាប័ន
                  </label>
                  <input
                    type="text"
                    value={guestOrg}
                    onChange={(e) => {
                      setGuestOrg(e.target.value);
                      setVerifyError('');
                    }}
                    placeholder="ឧ. ការិយាល័យអប់រំ, ឃុំស្រែណូយ, សហគមន៍..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    required
                  />
                </div>

                {verifyError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{verifyError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    verifying ||
                    (!previewMode && geofence.requireGeofence && gpsStatus === 'out')
                  }
                  className="w-full py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold transition inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      កំពុងចុះឈ្មោះចូលអាន...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      ចុចចូលបណ្ណាល័យ
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifySubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ១. ថ្នាក់ទី
                  </label>
                  <select
                    value={selectedClass}
                    onChange={(e) => {
                      playLibraryFeedback('tap');
                      handleClassChange(e.target.value);
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    required
                  >
                    <option value="">-- សូមជ្រើសរើសថ្នាក់ទី --</option>
                    {classes.map((cls) => (
                      <option key={cls} value={cls}>
                        ថ្នាក់ទី {cls} ({toKhmerNum((studentsByClass[cls] || []).length)} នាក់)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ២. ឈ្មោះសិស្ស
                  </label>
                  <select
                    value={selectedStudentId}
                    onChange={(e) => {
                      playLibraryFeedback('tap');
                      setSelectedStudentId(e.target.value);
                      setVerifyError('');
                    }}
                    disabled={!selectedClass}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-slate-100 disabled:text-slate-400"
                    required
                  >
                    <option value="">
                      {selectedClass
                        ? '-- សូមជ្រើសរើសឈ្មោះរបស់អ្នក --'
                        : '-- សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន --'}
                    </option>
                    {classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.studentName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ៣. ថ្ងៃខែឆ្នាំកំណើត (វាយតែលេខ ៨ ខ្ទង់ មិនបាច់វាយសញ្ញា -)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={dobInput}
                    onChange={(e) => {
                      setDobInput(formatDobAuto(e.target.value));
                      setVerifyError('');
                    }}
                    placeholder="ឧ. 23111994 → ចេញ 23-11-1994"
                    maxLength={10}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-base font-mono font-bold tracking-wider text-slate-900 placeholder:text-slate-400 placeholder:font-sans placeholder:tracking-normal placeholder:text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                    required
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    ទម្រង់ស្វ័យប្រវត្តិ៖ <span className="font-mono font-bold text-slate-700">DD-MM-YYYY</span>{' '}
                    (ឧទាហរណ៍ វាយ <span className="font-mono">23111994</span> នឹងបង្ហាញ{' '}
                    <span className="font-mono font-bold">23-11-1994</span>)
                  </p>
                </div>

                {verifyError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{verifyError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    verifying ||
                    (!previewMode && geofence.requireGeofence && gpsStatus === 'out')
                  }
                  className="w-full py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold transition inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      កំពុងផ្ទៀងផ្ទាត់ព័ត៌មានសិស្ស...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      ផ្ទៀងផ្ទាត់ និងចូលបណ្ណាល័យ
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  // =================== STEP 1.5: ANIMATED GUEST WELCOME (WHITE RABBIT SEA GAMES 2023) ===================
  if (student.isGuest && guestWelcomeOpen) {
    const mins = Math.floor(guestSessionSeconds / 60);
    const secs = guestSessionSeconds % 60;
    return (
      <div className="min-h-screen bg-gradient-to-b from-amber-50 via-white to-teal-50 flex items-center justify-center p-4 overflow-hidden relative">
        {/* Soft decorative floating ambient rings */}
        <div className="pointer-events-none absolute -top-20 -left-20 w-72 h-72 rounded-full bg-amber-200/30 blur-3xl animate-pulse" />
        <div className="pointer-events-none absolute -bottom-24 -right-20 w-80 h-80 rounded-full bg-teal-200/35 blur-3xl animate-pulse" />

        <div className="relative z-10 w-full max-w-lg bg-white/95 backdrop-blur rounded-3xl border border-amber-200/80 p-6 sm:p-8 text-center space-y-5 shadow-xl">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5 text-amber-600 animate-spin" />
            <span>សូមគោរពស្វាគមន៍ភ្ញៀវកិត្តិយស</span>
          </div>

          <h1 className="font-moul text-lg sm:text-xl text-teal-800 leading-loose">
            សូមស្វាគមន៍មកកាន់បណ្ណាល័យ នៃ{schoolName}
          </h1>

          {/* Animated White Rabbit Mascot (SEA Games 2023 Cambodia style) */}
          <div className="relative mx-auto w-56 h-56 sm:w-64 sm:h-64 flex items-center justify-center">
            <div className="absolute inset-2 rounded-full bg-gradient-to-tr from-amber-200/60 via-yellow-100/40 to-teal-200/60 animate-mascot-halo" />
            <img
              src={rabbitMascotImg}
              alt="ទន្សាយស ស្វាគមន៍បណ្ណាល័យ"
              referrerPolicy="no-referrer"
              className="relative z-10 w-52 h-52 sm:w-60 sm:h-60 object-cover rounded-full border-4 border-amber-300/80 shadow-lg animate-rabbit-dance"
            />
          </div>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-sm font-bold text-slate-900">{student.studentName}</p>
            <p className="text-xs font-semibold text-teal-700">
              {student.visitorRole} · {student.visitorOrganization}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              រយៈពេលប្រើប្រាស់បណ្ណាល័យ៖{' '}
              <strong className="text-amber-700">
                {toKhmerNum(String(mins).padStart(2, '0'))}:{toKhmerNum(String(secs).padStart(2, '0'))} នាទី
              </strong>
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('success');
                setGuestWelcomeOpen(false);
              }}
              className="w-full py-3 px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold transition shadow-md"
            >
              ចូលទៅកាន់មុខងារបណ្ណាល័យឥឡូវនេះ →
            </button>
            <p className="text-[11px] text-slate-400 tabular-nums">
              នឹងចូលដោយស្វ័យប្រវត្តិក្នុងរយៈពេល {toKhmerNum(welcomeAutoSeconds)} វិនាទី...
            </p>
          </div>
        </div>
      </div>
    );
  }

  // =================== STEP 2: STUDENT / GUEST LIBRARY WORKSPACE (ONLY 3 TABS) ===================
  const guestMins = Math.floor(guestSessionSeconds / 60);
  const guestSecs = guestSessionSeconds % 60;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Student / Guest Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-slate-900 truncate">
              បណ្ណាល័យ {schoolName}
            </h1>
            <p className="text-xs text-teal-700 font-semibold truncate">
              {student.studentName} ·{' '}
              {student.isGuest
                ? `${student.visitorRole} (${toKhmerNum(String(guestMins).padStart(2, '0'))}:${toKhmerNum(String(guestSecs).padStart(2, '0'))})`
                : `ថ្នាក់ទី ${student.className}`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleSound}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              title="បើក/បិទសម្លេង និងញ័រ"
            >
              {soundOn ? <Volume2 className="w-4 h-4 text-teal-700" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                void refreshStudentState();
              }}
              disabled={refreshingState}
              className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
              title="ធ្វើបច្ចុប្បន្នភាពស្ថានភាព"
            >
              <RefreshCw className={`w-4 h-4 ${refreshingState ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                playLibraryFeedback('tap');
                setBorrowCameraOpen(false);
                setReturnCameraOpen(false);
                setStudent(null);
                setDobInput('');
                setNotice(null);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-bold whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              ប្ដូរអ្នកប្រើប្រាស់
            </button>
          </div>
        </div>

        {/* ONLY 3 Student Library Tabs */}
        <div className="max-w-3xl mx-auto px-4 pb-2.5">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setReturnCameraOpen(false);
                setActiveTab('borrow');
                setNotice(null);
              }}
              className={`py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                activeTab === 'borrow'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ScanBarcode className="w-4 h-4 shrink-0" />
              <span className="truncate">ខ្ចីសៀវភៅ</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBorrowCameraOpen(false);
                setActiveTab('return');
                setNotice(null);
              }}
              className={`py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                activeTab === 'return'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span className="truncate">
                សងសៀវភៅ ({toKhmerNum(borrowedBooks.length)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setBorrowCameraOpen(false);
                setReturnCameraOpen(false);
                setActiveTab('digital');
                setNotice(null);
              }}
              className={`py-2.5 px-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                activeTab === 'digital'
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span className="truncate">បណ្ណាល័យឌីជីថល</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto p-4 space-y-4">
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

        {/* ==================== TAB 1: BORROW BOOKS ==================== */}
        {activeTab === 'borrow' && (
          <div className="space-y-4">
            {/* Quota Strip */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-3 gap-3 text-center tabular-nums">
              <div>
                <p className="text-[11px] font-semibold text-slate-500">កំពុងខ្ចី</p>
                <p className="text-lg font-bold text-amber-700">
                  {toKhmerNum(borrowedBooks.length)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">ក្នុងបញ្ជីខ្ចីថ្មី</p>
                <p className="text-lg font-bold text-teal-700">
                  {toKhmerNum(borrowCart.length)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-slate-500">អាចខ្ចីបន្ថែមបាន</p>
                <p className="text-lg font-bold text-slate-900">
                  {toKhmerNum(remainingBorrowQuota)} / ៥
                </p>
              </div>
            </div>

            {/* Barcode Scan Box */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <ScanBarcode className="w-4 h-4 text-teal-700" />
                  ស្កែន QR Code លើសៀវភៅដើម្បីខ្ចី
                </h2>
                <button
                  type="button"
                  onClick={() => setBorrowCameraOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    borrowCameraOpen
                      ? 'bg-slate-800 text-white'
                      : 'bg-teal-700 hover:bg-teal-800 text-white'
                  }`}
                >
                  {borrowCameraOpen ? (
                    <>
                      <CameraOff className="w-3.5 h-3.5" />
                      បិទកាមេរ៉ា
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      បើកកាមេរ៉ាស្កែន QR
                    </>
                  )}
                </button>
              </div>

              <InlineBarcodeScanner
                containerId="student-borrow-barcode-reader"
                active={borrowCameraOpen}
                onDetected={(code) => void handleAddBookByBarcode(code)}
                onClose={() => setBorrowCameraOpen(false)}
              />

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAddBookByBarcode(borrowBarcodeInput);
                }}
                className="flex gap-2"
              >
                <input
                  ref={borrowInputRef}
                  type="text"
                  value={borrowBarcodeInput}
                  onChange={(e) => setBorrowBarcodeInput(e.target.value)}
                  placeholder="វាយ ឬស្កែនលេខកូដ QR សៀវភៅ (ឧ. LIB-2026-001)..."
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  បញ្ចូល
                </button>
              </form>

              {/* Quick Pick Available Books */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-500">
                    ឬជ្រើសរើសពីបញ្ជីសៀវភៅទំនេរ៖
                  </span>
                  <input
                    type="text"
                    value={quickBookSearch}
                    onChange={(e) => setQuickBookSearch(e.target.value)}
                    placeholder="ស្វែងរកសៀវភៅ..."
                    className="w-40 sm:w-52 px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
                  {filteredQuickAvailable.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-400">
                      មិនមានសៀវភៅទំនេរត្រូវនឹងការស្វែងរកទេ
                    </div>
                  ) : (
                    filteredQuickAvailable.map((b) => (
                      <div
                        key={b.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-teal-800 mr-2">{b.code}</span>
                          <span className="font-semibold text-slate-900">{b.title}</span>
                        </div>
                        <button
                          type="button"
                          disabled={remainingBorrowQuota <= 0}
                          onClick={() => void handleAddBookByBarcode(b.code)}
                          className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-[11px] whitespace-nowrap disabled:opacity-40"
                        >
                          + ខ្ចី
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Selected Borrow Cart + Return Date + Submit */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  បញ្ជីសៀវភៅត្រូវខ្ចី ({toKhmerNum(borrowCart.length)} / ៥ ក្បាល)
                </h3>
                {borrowCart.length > 0 && remainingBorrowQuota > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBorrowCameraOpen(true);
                      borrowInputRef.current?.focus();
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-bold transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    ខ្ចីបន្ថែម
                  </button>
                )}
              </div>

              {borrowCart.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  មិនទាន់មានសៀវភៅក្នុងបញ្ជីខ្ចីទេ។ សូមស្កែន QR Code លើសៀវភៅដើម្បីបន្ថែម (យ៉ាងច្រើន ៥ ក្បាល)។
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {borrowCart.map((b, idx) => (
                    <div
                      key={b.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {toKhmerNum(idx + 1)}. {b.title}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {b.code} · {b.author}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBorrowCart((prev) => prev.filter((item) => item.id !== b.id))
                        }
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 shrink-0"
                        title="ដកចេញ"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-teal-700" />
                    ជ្រើសរើសថ្ងៃសងត្រឡប់ (យ៉ាងយូរ ៥ ថ្ងៃ)
                  </label>
                  <input
                    type="date"
                    value={borrowDueDate}
                    min={todayIso}
                    max={maxDueIso}
                    onChange={(e) => setBorrowDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    អនុញ្ញាតពី {todayIso} ដល់ {maxDueIso}
                  </p>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={submittingBorrow || borrowCart.length === 0}
                    onClick={() => void handleSubmitBorrowRequest()}
                    className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {submittingBorrow ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>ស្នើសុំខ្ចីសៀវភៅ ({toKhmerNum(borrowCart.length)} ក្បាល)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Student Request History */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-500" />
                ស្ថានភាពសំណើរបស់អ្នក ({toKhmerNum(myRequests.length)})
              </h3>
              {myRequests.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  មិនទាន់មានប្រវត្តិសំណើខ្ចី-សងទេ។
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {myRequests.slice(0, 10).map((req) => (
                    <div key={req.id} className="py-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-900">
                          {req.type === 'BORROW'
                            ? 'សំណើខ្ចីសៀវភៅ'
                            : req.type === 'RETURN'
                              ? 'សំណើសងសៀវភៅ'
                              : 'សំណើខ្ចីបន្ត'}{' '}
                          ({toKhmerNum(req.books.length)} ក្បាល)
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
                              : 'រង់ចាំបណ្ណារក្សអនុម័ត'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {req.books.map((b) => `${b.title} (${b.code})`).join(', ')}
                      </p>
                      <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3">
                        <span>ថ្ងៃផ្ញើ៖ {req.createdAt}</span>
                        {req.requestedDueDate && <span>ថ្ងៃសង៖ {req.requestedDueDate}</span>}
                      </div>
                      {req.status === 'REJECTED' && req.rejectionReason && (
                        <div className="mt-1 p-2 rounded-lg bg-rose-50 text-rose-700 text-[11px] font-semibold flex items-start gap-1.5">
                          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>មូលហេតុបដិសេធ៖ {req.rejectionReason}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 2: RETURN / RENEW BOOKS ==================== */}
        {activeTab === 'return' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <BookCheck className="w-4 h-4 text-teal-700" />
                    សៀវភៅដែលអ្នកកំពុងខ្ចី ({toKhmerNum(borrowedBooks.length)} ក្បាល)
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    ស្កែន QR Code ឬចុចជ្រើសសៀវភៅដែលត្រូវ «សងសៀវភៅ» ឬ «ខ្ចីបន្ត» រួចយកជូនបណ្ណារក្សពិនិត្យ និងចុចទទួល។
                  </p>
                </div>
                {borrowedBooks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setReturnCameraOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 ${
                      returnCameraOpen
                        ? 'bg-slate-800 text-white'
                        : 'bg-teal-700 hover:bg-teal-800 text-white'
                    }`}
                  >
                    {returnCameraOpen ? (
                      <>
                        <CameraOff className="w-3.5 h-3.5" />
                        បិទកាមេរ៉ា
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        ស្កែន QR សៀវភៅ
                      </>
                    )}
                  </button>
                )}
              </div>

              <InlineBarcodeScanner
                containerId="student-return-barcode-reader"
                active={returnCameraOpen}
                onDetected={handleScanBorrowedBook}
                onClose={() => setReturnCameraOpen(false)}
              />

              {borrowedBooks.length > 0 && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleScanBorrowedBook(returnBarcodeInput);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={returnBarcodeInput}
                    onChange={(e) => setReturnBarcodeInput(e.target.value)}
                    placeholder="ស្កែន ឬវាយលេខកូដ QR សៀវភៅត្រូវសង..."
                    className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
                  >
                    ជ្រើសសង
                  </button>
                </form>
              )}

              {borrowedBooks.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  អ្នកមិនមានសៀវភៅកំពុងខ្ចីដែលត្រូវសងទេ។
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {borrowedBooks.map((b) => {
                    const dueInfo = computeDueStatus(b.dueDate);
                    const choice = returnActions[b.code] || 'none';
                    return (
                      <div
                        key={b.id}
                        className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-xs font-bold text-slate-900">{b.title}</p>
                          <p className="text-[11px] font-mono text-slate-500">
                            {b.code} · ខ្ចីថ្ងៃ៖ {b.borrowedAt || '-'} · ថ្ងៃសង៖ {b.dueDate || '-'}
                          </p>
                          <p className={`text-[11px] font-bold ${dueInfo.colorClass}`}>
                            {dueInfo.label} ({dueInfo.detail})
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setReturnActions((prev) => ({
                                ...prev,
                                [b.code]: choice === 'return' ? 'none' : 'return',
                              }))
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                              choice === 'return'
                                ? 'bg-emerald-700 border-emerald-700 text-white'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            សងសៀវភៅ
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReturnActions((prev) => ({
                                ...prev,
                                [b.code]: choice === 'renew' ? 'none' : 'renew',
                              }))
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                              choice === 'renew'
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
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
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 space-y-1.5">
                  <label className="block text-xs font-bold text-blue-900">
                    ជ្រើសរើសថ្ងៃសងថ្មីសម្រាប់សៀវភៅខ្ចីបន្ត ({toKhmerNum(selectedRenewCodes.length)} ក្បាល — យ៉ាងយូរ ៥ ថ្ងៃ)
                  </label>
                  <input
                    type="date"
                    value={renewDueDate}
                    min={todayIso}
                    max={maxDueIso}
                    onChange={(e) => setRenewDueDate(e.target.value)}
                    className="w-full sm:w-64 px-3 py-2 rounded-lg border border-blue-300 bg-white text-xs font-semibold text-slate-900"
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
                  onClick={() => void handleSubmitReturnOrRenew()}
                  className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {submittingReturn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>
                    ផ្ញើសំណើទៅបណ្ណារក្ស (សង {toKhmerNum(selectedReturnCodes.length)} · ខ្ចីបន្ត{' '}
                    {toKhmerNum(selectedRenewCodes.length)})
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 3: DIGITAL LIBRARY ==================== */}
        {activeTab === 'digital' && (
          <DigitalLibrarySection
            schoolName={orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
            items={digitalItems}
            canManage={false}
            visitorContext={{
              visitorType: student?.isGuest ? 'GUEST' : 'STUDENT',
              visitorName: student?.studentName,
              className: student?.isGuest ? student?.visitorOrganization : student?.className,
              sourceView: 'STUDENT_WORKSPACE',
            }}
          />
        )}
      </main>
    </div>
  );
}
