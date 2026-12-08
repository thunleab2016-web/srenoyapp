import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Html5Qrcode } from 'html5-qrcode';
import { exportElementAsJpg } from '../utils/export';
import {
  X,
  QrCode,
  Printer,
  Save,
  MapPin,
  ChevronDown,
  ChevronUp,
  Check,
  XCircle,
  Send,
  Camera,
  Upload,
  Download,
  Trash2,
  Image as ImageIcon,
  Megaphone,
  Mail,
  CheckCheck,
  FileText,
  Volume2,
  VolumeX,
  Vibrate,
  Plane,
  Calendar,
  BellRing,
  BellOff,
  Smartphone,
  BookOpen,
  Fingerprint,
  Shield,
  Plus,
  RotateCcw,
  Users,
} from 'lucide-react';
import type {
  AppSettings,
  AttendanceRecord,
  Employee,
  LeaveRecord,
  LibraryRequest,
  MissionRecord,
  NotificationItem,
  ResourceRequest,
  UserSession,
} from '../types';
import { playLibraryFeedback } from '../utils/libraryFeedback';
import { apiDelete, apiPost } from '../utils/api';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import {
  canUserApproveLeave,
  extractQrToken,
  getCambodiaNowParts,
  getTodayYMDLocal,
  haversineMeters,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { withAutoLogoutSuspended } from '../utils/sessionGuard';
import { SchoolLocationMap } from './SchoolLocationMap';
import {
  ALWAYS_PUBLIC_FEATURES,
  ASSIGNABLE_SYSTEM_FEATURES,
  DEFAULT_ADDITIONAL_ROLE_PERMISSIONS,
  DEFAULT_ADDITIONAL_ROLES,
  FEATURE_CATEGORY_LABELS,
  getAllAdditionalRoles,
  getEffectiveRolePermissionsMap,
  normalizeRoleName,
  type SystemFeatureCategory,
} from '../utils/rolePermissions';
import { AdminAuditLogsTab } from './AdminAuditLogsTab';
import { AdminTelegramSettingsTab } from './AdminTelegramSettingsTab';
import { AudioAlertSettingsCard } from './AudioAlertSettingsCard';
import { AcademicYearSettingsPanel } from './AcademicYearModal';
import type { AcademicYear } from '../utils/academicYear';
import { PWAInstallButton } from './PwaControls';
import {
  disableLockScreenNotifications,
  enableLockScreenNotifications,
  getLockScreenPushStatus,
  sendTestLockScreenNotification,
  type LockScreenPushStatus,
} from '../utils/lockScreenNotifications';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  expectedToken: string;
  staffList: Array<Employee & { onLeaveToday?: any; onMissionToday?: any }>;
  user: UserSession;
  gps: { lat: number | null; lon: number | null };
  onRefreshGps?: () => void;
  attendance?: AttendanceRecord[];
  settings?: AppSettings;
  preset?: { empName?: string; session?: string; type?: 'ចូល' | 'ចេញ'; initialToken?: string } | null;
  onRecorded: () => void;
  onStudentQrScanned?: (studentCode: string) => void;
}

export function QrScannerModal({
  open,
  onClose,
  expectedToken,
  staffList,
  user,
  gps,
  onRefreshGps,
  attendance = [],
  settings,
  preset,
  onRecorded,
  onStudentQrScanned,
}: QrScannerModalProps) {
  const { notify } = useUi();
  const [empName, setEmpName] = useState(user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh);
  const [session, setSession] = useState(() => (getCambodiaNowParts().hour < 12 ? 'វេនព្រឹក' : 'វេនរសៀល'));
  const [type, setType] = useState<'ចូល' | 'ចេញ'>('ចូល');
  const [manualToken, setManualToken] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    if (!open) return;
    if (preset?.empName) {
      setEmpName(preset.empName);
    } else {
      setEmpName(user.nameKh === 'Admin' && staffList[0] ? staffList[0].nameKh : user.nameKh);
    }
    if (preset?.session) {
      setSession(preset.session);
    } else {
      setSession(getCambodiaNowParts().hour < 12 ? 'វេនព្រឹក' : 'វេនរសៀល');
    }
    if (preset?.type) {
      setType(preset.type);
    } else {
      setType('ចូល');
    }
    setManualToken(preset?.initialToken ? extractQrToken(preset.initialToken) : '');
    setSubmitting(false);
  }, [open, preset, user.nameKh, staffList]);

  useEffect(() => {
    if (open && user.isAdmin && staffList.length > 0) {
      const exists = staffList.some((s) => s.nameKh === empName);
      if (!exists) setEmpName(staffList[0].nameKh);
    }
  }, [open, user.isAdmin, staffList, empName]);

  const today = getTodayYMDLocal();
  const norm = (s: string) => s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const isAfternoonSession = session.includes('រសៀល') || session.includes('ល្ងាច');

  const todayShiftRecs = attendance.filter((r) => {
    if (r.date !== today) return false;
    if (norm(r.employee) !== norm(empName || '')) return false;
    if (r.status === 'សុំច្បាប់' || r.status === 'បេសកកម្ម') return false;
    if (r.session.includes('កម្មវិធី') || r.session.includes('ប្រជុំ')) return false;
    const rAfternoon = r.session.includes('រសៀល') || r.session.includes('ល្ងាច');
    return rAfternoon === isAfternoonSession;
  });

  const checkInRec = todayShiftRecs.find((r) => r.type === 'ចូល') || null;
  const checkOutRec = todayShiftRecs.find((r) => r.type === 'ចេញ') || null;
  const hasCheckInForSelectedShift = Boolean(checkInRec);

  const selectedStaffObj = staffList.find((s) => norm(s.nameKh) === norm(empName || '')) || null;
  let shiftBlockReason = '';
  if (settings?.blockOnLeaveOrMission !== false && selectedStaffObj) {
    if (selectedStaffObj.onLeaveToday) {
      const lv = selectedStaffObj.onLeaveToday;
      const p = lv.sessionPeriod || 'ពេញមួយថ្ងៃ';
      const multi = lv.returnDate && lv.returnDate > lv.startDate;
      if (multi || !p || p === 'ពេញមួយថ្ងៃ' || (!isAfternoonSession && p === 'ពេលព្រឹក') || (isAfternoonSession && p === 'ពេលរសៀល')) {
        shiftBlockReason = `ជាប់ច្បាប់ឈប់សម្រាក (${p})`;
      }
    }
    if (!shiftBlockReason && selectedStaffObj.onMissionToday) {
      const ms = selectedStaffObj.onMissionToday;
      const p = ms.sessionPeriod || 'ពេញមួយថ្ងៃ';
      const multi = ms.fromDate !== ms.toDate;
      if (multi || !p || p === 'ពេញមួយថ្ងៃ' || (!isAfternoonSession && p === 'ពេលព្រឹក') || (isAfternoonSession && p === 'ពេលរសៀល')) {
        shiftBlockReason = `ជាប់បេសកកម្ម (${p}): ${ms.missionName}`;
      }
    }
  }

  useEffect(() => {
    if (!hasCheckInForSelectedShift && type === 'ចេញ') {
      setType('ចូល');
    }
  }, [hasCheckInForSelectedShift, type]);

  useEffect(() => {
    if (!open && scannerRef.current) {
      const qr = scannerRef.current;
      scannerRef.current = null;
      qr.stop()
        .then(() => {
          try {
            qr.clear();
          } catch {}
        })
        .catch(() => {});
      setCameraActive(false);
    }
    return () => {
      if (scannerRef.current) {
        const qr = scannerRef.current;
        scannerRef.current = null;
        qr.stop()
          .then(() => {
            try {
              qr.clear();
            } catch {}
          })
          .catch(() => {});
      }
    };
  }, [open]);

  if (!open) return null;

  const submitWithToken = async (rawToken: string) => {
    if (submitting) return;
    // Detect Student Badge QR code URL (?student=... or /student/...)
    const trimmedRaw = String(rawToken || '').trim();
    if (onStudentQrScanned && trimmedRaw) {
      let studentCodeMatch = '';
      try {
        const u = new URL(trimmedRaw);
        const qStu = (u.searchParams.get('student') || '').trim();
        if (qStu) studentCodeMatch = qStu;
        else {
          const pm = u.pathname.match(/^\/student\/([^/]+)$/);
          if (pm) studentCodeMatch = decodeURIComponent(pm[1]).trim();
        }
      } catch {
        const m = trimmedRaw.match(/[?&]student=([^&]+)/i);
        if (m) studentCodeMatch = decodeURIComponent(m[1]).trim();
      }
      if (studentCodeMatch) {
        onClose();
        onStudentQrScanned(studentCodeMatch);
        return;
      }
    }
    // Detect Staff ID Badge QR code (STAFF:<ID>|<NAME>)
    if (trimmedRaw.toUpperCase().startsWith('STAFF:')) {
      const payload = trimmedRaw.slice(6);
      const [staffIdPart, staffNamePart] = payload.split('|').map((s) => String(s || '').trim());
      const matchedStaff = staffList.find(
        (s) =>
          (staffIdPart && s.id === staffIdPart) ||
          (staffNamePart && norm(s.nameKh) === norm(staffNamePart))
      );
      if (matchedStaff) {
        if (user.isAdmin) {
          setEmpName(matchedStaff.nameKh);
          notify(`🪪 បានសម្គាល់កាតបុគ្គលិក៖ ${matchedStaff.nameKh} — សូមចុចបញ្ជាក់ ឬស្កែន QR ការិយាល័យ!`, 'success');
        } else {
          notify(`🪪 កាតបុគ្គលិក៖ ${matchedStaff.nameKh}`, 'info');
        }
        return;
      }
    }
    if (settings?.isSystemDenied) {
      notify('⛔ ប្រព័ន្ធចុះវត្តមានត្រូវបានបិទការអនុញ្ញាតជាបណ្ដោះអាសន្ន!', 'error');
      return;
    }
    if (selectedStaffObj?.isDenied) {
      notify(`⛔ គណនី ${empName} ត្រូវបានបិទ មិនអាចចុះវត្តមានបានទេ!`, 'error');
      return;
    }
    if (shiftBlockReason) {
      notify(`⛔ មិនអាចចុះវត្តមានបានទេ! ${empName} កំពុង${shiftBlockReason}។`, 'error');
      return;
    }
    if (settings?.preventDuplicateShift !== false) {
      if (type === 'ចូល' && checkInRec) {
        notify(`⛔ បានចុះវត្តមាន «ចូល» (${session}) រួចហើយនៅម៉ោង ${checkInRec.time.slice(0, 5)}!`, 'warning');
        return;
      }
      if (type === 'ចេញ' && checkOutRec) {
        notify(`⛔ បានចុះវត្តមាន «ចេញ» (${session}) រួចហើយនៅម៉ោង ${checkOutRec.time.slice(0, 5)}!`, 'warning');
        return;
      }
    }
    if (type === 'ចេញ' && !hasCheckInForSelectedShift) {
      notify(`⛔ សូមស្កែនចុះវត្តមាន «ចូល» (${session}) ជាមុនសិន!`, 'warning');
      return;
    }
    if (settings?.requireLiveGps !== false && (gps.lat === null || gps.lon === null)) {
      notify('⛔ ត្រូវការទីតាំង GPS ពិតប្រាកដ! សូមចុចទាញ GPS ជាមុនសិន។', 'error');
      onRefreshGps?.();
      return;
    }
    if (gps.lat !== null && gps.lon !== null && settings) {
      const targetLat = type === 'ចេញ' ? settings.latOut : settings.latIn;
      const targetLon = type === 'ចេញ' ? settings.lonOut : settings.lonIn;
      const maxDist = Number(type === 'ចេញ' ? settings.maxDistOut : settings.maxDistIn) || 150;
      const d = Math.round(haversineMeters(gps.lat, gps.lon, targetLat, targetLon));
      if (d > maxDist) {
        notify(`⛔ អ្នកនៅក្រៅរង្វង់ទីតាំង (${d}m > ${maxDist}m)!`, 'error');
        return;
      }
    }
    const parsedToken = extractQrToken(rawToken);
    if (!parsedToken) {
      notify('សូមស្កែន QR ឬវាយបញ្ចូលកូដ QR ការិយាល័យ!', 'warning');
      return;
    }
    if (parsedToken !== expectedToken.trim()) {
      notify('⛔ លេខកូដ QR មិនត្រូវនឹងការិយាល័យ វិទ្យាល័យ ស្រែណូយ ទេ!', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/attendance/record', {
        empName,
        session,
        type,
        lat: gps.lat,
        lon: gps.lon,
        method: 'ស្កែន QR ការិយាល័យ',
        qrToken: parsedToken,
      });
      if (res.success) {
        notify(res.message, 'success');
        onRecorded();
        onClose();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហា!', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const startCamera = async () => {
    try {
      setCameraActive(true);
      const qr = new Html5Qrcode('qr-reader-region');
      scannerRef.current = qr;
      await withAutoLogoutSuspended(
        () =>
          qr.start(
            { facingMode: 'environment' },
            { fps: 10, qrbox: { width: 220, height: 220 } },
            (decodedText) => {
              scannerRef.current = null;
              qr.stop()
                .then(() => {
                  try {
                    qr.clear();
                  } catch {}
                })
                .catch(() => {});
              setCameraActive(false);
              submitWithToken(decodedText);
            },
            () => {}
          ),
        45_000
      );
    } catch {
      scannerRef.current = null;
      setCameraActive(false);
      notify('មិនអាចបើកកាមេរ៉ាស្កែន QR បានទេ (អាចស្កែនពីរូបភាព ឬវាយបញ្ចូលកូដខាងក្រោមបាន)។', 'warning');
    }
  };

  const handleScanQrImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const fileScanner = new Html5Qrcode('qr-file-reader-hidden');
      const decodedText = await fileScanner.scanFile(file, false);
      try {
        fileScanner.clear();
      } catch {}
      setManualToken(decodedText);
      notify('អានកូដ QR ពីរូបភាពបានជោគជ័យ! កំពុងផ្ទៀងផ្ទាត់...', 'info');
      await submitWithToken(decodedText);
    } catch {
      notify('⛔ មិនអាចអានកូដ QR ពីរូបភាពនេះបានទេ! សូមប្រើរូបភាព QR ច្បាស់។', 'error');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden pb-safe sm:pb-0">
        <div className="bg-emerald-700 text-white px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-sm">
            <QrCode className="w-4 h-4" />
            <span>ស្កែន QR ការិយាល័យ</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto">
          {user.isAdmin && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">បុគ្គលិក</label>
              <select
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              >
                {staffList.map((s) => (
                  <option key={s.id} value={s.nameKh}>
                    {s.nameKh}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <select
              value={session}
              onChange={(e) => setSession(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              <option value="វេនព្រឹក">វេនព្រឹក</option>
              <option value="វេនរសៀល">វេនរសៀល</option>
            </select>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as 'ចូល' | 'ចេញ')}
              className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              <option value="ចូល" disabled={Boolean(checkInRec)}>
                ចូល (Check-in){checkInRec ? ` — ចូលរួច (${checkInRec.time.slice(0, 5)})` : ''}
              </option>
              <option value="ចេញ" disabled={!hasCheckInForSelectedShift || Boolean(checkOutRec)}>
                ចេញ (Check-out)
                {checkOutRec
                  ? ` — ចេញរួច (${checkOutRec.time.slice(0, 5)})`
                  : !hasCheckInForSelectedShift
                  ? ' — ត្រូវចូលមុន'
                  : ''}
              </option>
            </select>
          </div>

          {shiftBlockReason && (
            <div className="text-[11px] bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-1.5 font-semibold">
              🚫 មិនអាចចុះវត្តមានបានទេ៖ {shiftBlockReason}
            </div>
          )}

          {gps.lat === null || gps.lon === null ? (
            <div className="flex items-center justify-between gap-2 text-[11px] bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-1.5">
              <span className="font-semibold">⛔ មិនទាន់មាន GPS ផ្ទាល់ (តម្រូវ Location ពិតប្រាកដ)</span>
              {onRefreshGps && (
                <button
                  type="button"
                  onClick={onRefreshGps}
                  className="px-2 py-0.5 rounded bg-red-700 text-white font-bold shrink-0"
                >
                  ទាញ GPS
                </button>
              )}
            </div>
          ) : (
            <div className="text-[11px] bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3 py-1.5 font-semibold">
              📍 GPS ផ្ទាល់រួចរាល់ ({gps.lat.toFixed(5)}, {gps.lon.toFixed(5)})
            </div>
          )}

          {!hasCheckInForSelectedShift && (
            <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 rounded-xl px-3 py-1.5">
              ⚠️ សម្រាប់ <strong>{session}</strong> ថ្ងៃនេះ មិនទាន់មានវត្តមាន <strong>«ចូល»</strong> ទេ — ត្រូវស្កែន «ចូល» ជាមុនសិនទើបអាចស្កែន «ចេញ» បាន។
            </div>
          )}

          {settings && (
            <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 font-mono-num">
              ម៉ោងចូលព្រឹក៖ {settings.allowedStart} - {settings.morningInEnd || '11:30'} • ចូលរសៀល៖ {settings.afternoonAllowedStart} - {settings.afternoonInEnd || '17:00'}
            </div>
          )}

          <div id="qr-file-reader-hidden" className="hidden" />
          <div className="relative w-full min-h-[140px] rounded-xl bg-slate-100 border border-dashed border-slate-300 flex items-center justify-center overflow-hidden">
            {/* Unmanaged container for html5-qrcode so React never reconciles its children */}
            <div id="qr-reader-region" className="w-full" />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-wrap items-center justify-center gap-2 p-3">
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold shadow-xs hover:bg-emerald-800"
                >
                  <Camera className="w-4 h-4" />
                  <span>បើកកាមេរ៉ាស្កែន QR</span>
                </button>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold shadow-xs cursor-pointer">
                  <ImageIcon className="w-4 h-4 text-blue-700" />
                  <span>ស្កែនពីរូបភាព QR</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleScanQrImageFile}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-2">
            <label className="block text-[11px] font-semibold text-slate-600">
              ឬបញ្ចូលកូដ QR ការិយាល័យដោយដៃ៖
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder={expectedToken}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
              />
              <button
                type="button"
                disabled={submitting || Boolean(settings?.isSystemDenied)}
                onClick={() => submitWithToken(manualToken)}
                className="px-3.5 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 disabled:opacity-50"
              >
                {submitting ? 'កំពុងរក្សាទុក...' : 'បញ្ជាក់ QR'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface AdminSettingsModalProps {
  open: boolean;
  onClose: () => void;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  currentUserName?: string;
  academicYear: AcademicYear;
  onChangeAcademicYear: (year: AcademicYear) => void;
  onDataCopied?: () => void;
  settings: AppSettings;
  holidays: string[];
  leaveSettings: {
    maxAnnualDays: number;
    approver1: string;
    approver2: string;
    approver3: string;
  };
  staffList: Employee[];
  gps: { lat: number | null; lon: number | null };
  onSaved: (
    s: AppSettings,
    holidays?: string[],
    leaveSettings?: {
      maxAnnualDays: number;
      approver1: string;
      approver2: string;
      approver3: string;
    }
  ) => void;
  onOpenMasterData?: () => void;
  onOpenBiometricSecurity?: () => void;
}

export function AdminSettingsModal({
  open,
  onClose,
  isAdmin = true,
  isSuperAdmin = false,
  currentUserName,
  academicYear,
  onChangeAcademicYear,
  onDataCopied,
  settings,
  holidays,
  leaveSettings,
  staffList,
  gps,
  onSaved,
  onOpenMasterData,
  onOpenBiometricSecurity,
}: AdminSettingsModalProps) {
  const { notify, confirmAction, soundEnabled, vibrateEnabled, setSoundEnabled, setVibrateEnabled } = useUi();
  const [innerTab, setInnerTab] = useState<
    'qr' | 'org' | 'roles' | 'holidays' | 'academicYear' | 'telegram' | 'audit' | 'backup' | 'alerts'
  >(isAdmin ? 'qr' : 'academicYear');
  const [backupBusy, setBackupBusy] = useState(false);
  const backupFileRef = useRef<HTMLInputElement | null>(null);
  const [form, setForm] = useState<AppSettings>(settings);
  const [selectedRoleForMatrix, setSelectedRoleForMatrix] = useState<string>(DEFAULT_ADDITIONAL_ROLES[0]);
  const [newCustomRoleInput, setNewCustomRoleInput] = useState('');
  const [masterPassInput, setMasterPassInput] = useState('');
  const [holidayList, setHolidayList] = useState<string[]>(holidays || []);
  const [newHoliday, setNewHoliday] = useState('');
  const [lvSet, setLvSet] = useState(leaveSettings);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [showPickerMap, setShowPickerMap] = useState(false);
  const qrPosterRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setForm(settings);
      setMasterPassInput('');
      setNewCustomRoleInput('');
      setHolidayList(holidays || []);
      setLvSet(leaveSettings);
      setInnerTab((prev) => {
        if (!isAdmin) return prev === 'alerts' ? 'alerts' : 'academicYear';
        return prev === 'alerts' ? 'qr' : prev;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isAdmin]);

  useEffect(() => {
    if (!open || !isAdmin) return;
    QRCode.toDataURL(form.qrToken || 'SRAENOY-OFFICE-QR-V6', { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [form.qrToken, open, isAdmin]);

  if (!open) return null;

  const handleStampFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, stampUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddHoliday = () => {
    const val = newHoliday.trim();
    if (!val) return;
    if (holidayList.includes(val)) {
      notify('ថ្ងៃឈប់សម្រាកនេះមានរួចហើយ!', 'warning');
      return;
    }
    setHolidayList((prev) => [...prev, val].sort());
    setNewHoliday('');
  };

  const handleSave = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        ...form,
        holidays: holidayList,
        leaveSettings: lvSet,
      };
      if (masterPassInput.trim()) {
        payload.masterPass = masterPassInput.trim();
      } else {
        delete payload.masterPass;
      }

      const res = await apiPost<{
        success: boolean;
        message: string;
        settings: AppSettings;
        holidays?: string[];
        leaveSettings?: typeof lvSet;
      }>('/api/settings', payload);
      if (res.success) {
        notify(res.message, 'success');
        onSaved(res.settings, res.holidays, res.leaveSettings);
        onClose();
      } else {
        notify(res.message || 'បរាជ័យ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'Error', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6">
      <div
        className={`bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full max-h-[92vh] flex flex-col overflow-hidden pb-safe sm:pb-0 transition-all ${
          innerTab === 'audit' ? 'max-w-5xl' : 'max-w-4xl'
        }`}
      >
        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="font-bold text-xs sm:text-sm truncate">
            {isAdmin
              ? '🖨️ QR ការិយាល័យ & ការកំណត់ប្រព័ន្ធ (Admin)'
              : '⚙️ ការកំណត់ផ្សេងៗ & ឆ្នាំសិក្សា'}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-3 sm:px-5 pt-2.5 bg-slate-50 border-b border-slate-200 flex overflow-x-auto no-scrollbar gap-1.5 shrink-0 no-print">
          {(isAdmin
            ? [
                { id: 'qr', label: '📍 QR ទីតាំង & ម៉ោងចុះវត្តមាន' },
                { id: 'org', label: '🏛️ អង្គភាព, ត្រា & គណនី Admin' },
                { id: 'roles', label: '🔐 តួនាទីបន្ថែម & មុខងារ' },
                { id: 'holidays', label: '📅 ថ្ងៃឈប់សម្រាក & កំណត់ច្បាប់' },
                { id: 'academicYear', label: '🗓️ ការកំណត់ឆ្នាំសិក្សា' },
                { id: 'telegram', label: '✈️ ជូនដំណឹង Telegram' },
                { id: 'audit', label: '📋 ប្រវត្តិសកម្មភាព' },
                { id: 'backup', label: '💾 បម្រុងទុក & ស្ដារទិន្នន័យ' },
              ]
            : [
                { id: 'academicYear', label: '🗓️ ការកំណត់ឆ្នាំសិក្សា' },
                { id: 'alerts', label: '🔔 សម្លេង & ការជូនដំណឹង' },
              ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setInnerTab(t.id as any)}
              className={`px-3 py-1.5 rounded-t-xl text-xs font-bold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                innerTab === t.id
                  ? 'bg-white text-blue-800 border-blue-700'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {isAdmin && innerTab === 'qr' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* QR Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col items-center text-center space-y-3">
                <div
                  ref={qrPosterRef}
                  className="w-full bg-white border border-slate-200 rounded-2xl p-4 flex flex-col items-center text-center space-y-2.5 print-target"
                >
                  <div className="text-[11px] font-semibold text-slate-500">
                    {form.orgInfo.parentOrg} • {form.orgInfo.district}
                  </div>
                  <div className="font-muol text-sm text-blue-900">{form.orgInfo.orgName}</div>
                  <div className="text-xs text-slate-600">ស្កែន QR កូដនេះដើម្បីចុះវត្តមានការិយាល័យ</div>
                  {qrDataUrl && (
                    <img
                      src={qrDataUrl}
                      alt="Office QR Code"
                      className="w-48 h-48 rounded-xl border border-slate-300 bg-white p-2"
                    />
                  )}
                  <div className="text-xs font-mono-num font-bold text-slate-700 bg-slate-50 px-3 py-1 rounded-lg border border-slate-200">
                    {form.qrToken}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 w-full no-print">
                  <input
                    type="text"
                    value={form.qrToken}
                    onChange={(e) => setForm({ ...form, qrToken: e.target.value })}
                    className="flex-1 min-w-[140px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-mono-num bg-white"
                    placeholder="QR Token"
                  />
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ព</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!qrPosterRef.current) return;
                      try {
                        await exportElementAsJpg(
                          qrPosterRef.current,
                          `QR-Poster-${form.orgInfo.placeShort || 'School'}.jpg`
                        );
                        notify('បានទាញយករូបភាព Poster QR ជោគជ័យ!', 'success');
                      } catch {
                        notify('មិនអាចទាញយក Poster JPG បានទេ!', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>JPG Poster</span>
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 no-print cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.requireQr}
                    onChange={(e) => setForm({ ...form, requireQr: e.target.checked })}
                    className="w-4 h-4 rounded text-blue-700"
                  />
                  <span>តម្រូវឱ្យស្កែន QR មុនចុះវត្តមាន</span>
                </label>

                {isSuperAdmin && (
                  <label className="w-full flex items-center justify-between gap-2 text-xs font-bold px-3 py-2 rounded-xl border border-red-300 bg-red-50 text-red-900 no-print cursor-pointer">
                    <span>⛔ បិទប្រព័ន្ធចុះវត្តមានទាំងស្រុង (System Lockout)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.isSystemDenied)}
                      onChange={(e) => setForm({ ...form, isSystemDenied: e.target.checked })}
                      className="w-4 h-4 rounded text-red-600"
                    />
                  </label>
                )}
              </div>

              {/* Location & Time */}
              <div className="space-y-3 text-xs">
                <div className="bg-blue-50/60 border border-blue-200 rounded-xl p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-blue-900">📍 ទីតាំង GPS & ចម្ងាយចុះវត្តមាន ចូល / ចេញ</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (gps.lat !== null && gps.lon !== null) {
                          setForm({
                            ...form,
                            latIn: Number(gps.lat.toFixed(6)),
                            lonIn: Number(gps.lon.toFixed(6)),
                            latOut: Number(gps.lat.toFixed(6)),
                            lonOut: Number(gps.lon.toFixed(6)),
                          });
                          notify('បានទាញទីតាំង GPS បច្ចុប្បន្នរួចរាល់!', 'success');
                        } else {
                          notify('មិនទាន់ចាប់ទីតាំង GPS បានទេ!', 'warning');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-700 text-white font-semibold"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>យកទីតាំងបច្ចុប្បន្ន</span>
                    </button>
                  </div>

                  {/* Check-in Coordinates & Radius */}
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Lat ចូល</label>
                      <input
                        type="number"
                        step="0.000001"
                        value={form.latIn}
                        onChange={(e) => setForm({ ...form, latIn: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Lon ចូល</label>
                      <input
                        type="number"
                        step="0.000001"
                        value={form.lonIn}
                        onChange={(e) => setForm({ ...form, lonIn: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-emerald-800">ចម្ងាយចូល (m)</label>
                      <input
                        type="number"
                        min={10}
                        value={form.maxDistIn}
                        onChange={(e) => setForm({ ...form, maxDistIn: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono-num font-bold"
                      />
                    </div>
                  </div>

                  {/* Check-out Coordinates & Radius */}
                  <div className="grid grid-cols-3 gap-2 pt-1 border-t border-blue-200/70">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Lat ចេញ</label>
                      <input
                        type="number"
                        step="0.000001"
                        value={form.latOut}
                        onChange={(e) => setForm({ ...form, latOut: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">Lon ចេញ</label>
                      <input
                        type="number"
                        step="0.000001"
                        value={form.lonOut}
                        onChange={(e) => setForm({ ...form, lonOut: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-indigo-800">ចម្ងាយចេញ (m)</label>
                      <input
                        type="number"
                        min={10}
                        value={form.maxDistOut}
                        onChange={(e) => setForm({ ...form, maxDistOut: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-indigo-300 bg-white font-mono-num font-bold"
                      />
                    </div>
                  </div>

                  <div className="pt-1 no-print space-y-2">
                    <button
                      type="button"
                      onClick={() => setShowPickerMap((v) => !v)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-900 font-bold text-xs"
                    >
                      <span>🗺️ ផែនទីកំណត់ទីតាំងសាលា (Google Maps)</span>
                      <span className="inline-flex items-center gap-1 text-blue-700">
                        {showPickerMap ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" /> បង្រួម
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" /> ចុចបង្ហាញផែនទី
                          </>
                        )}
                      </span>
                    </button>
                    {showPickerMap && (
                      <SchoolLocationMap
                        mode="picker"
                        schoolName={form.orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                        schoolLat={Number(form.latIn) || 13.6815}
                        schoolLon={Number(form.lonIn) || 104.0412}
                        maxDistMeters={Number(form.maxDistIn) || 150}
                        heightClass="h-[190px]"
                        onPickLocation={(lat, lon) =>
                          setForm((prev) => ({
                            ...prev,
                            latIn: lat,
                            lonIn: lon,
                            latOut: lat,
                            lonOut: lon,
                          }))
                        }
                      />
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">⏰ ថ្ងៃអនុវត្ត & ម៉ោងចុះវត្តមានចូល (ព្រឹក / រសៀល)</span>
                    <div className="flex items-center gap-1.5">
                      <label className="text-[11px] font-bold text-slate-700">📅 ថ្ងៃចាប់ផ្ដើមអនុវត្ត៖</label>
                      <input
                        type="date"
                        value={form.effectiveStartDate || ''}
                        onChange={(e) => setForm({ ...form, effectiveStartDate: e.target.value })}
                        className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num text-[11px]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-emerald-800">ចាប់ផ្ដើមចូលព្រឹក</label>
                      <input
                        type="time"
                        value={form.allowedStart}
                        onChange={(e) => setForm({ ...form, allowedStart: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-emerald-800">បញ្ចប់ចូលព្រឹក</label>
                      <input
                        type="time"
                        value={form.morningInEnd || '11:30'}
                        onChange={(e) => setForm({ ...form, morningInEnd: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-emerald-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-blue-800">ចាប់ផ្ដើមចូលរសៀល</label>
                      <input
                        type="time"
                        value={form.afternoonAllowedStart}
                        onChange={(e) => setForm({ ...form, afternoonAllowedStart: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-blue-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-blue-800">បញ្ចប់ចូលរសៀល</label>
                      <input
                        type="time"
                        value={form.afternoonInEnd || '17:00'}
                        onChange={(e) => setForm({ ...form, afternoonInEnd: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-blue-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-700">បិទវត្តមានប្រចាំថ្ងៃ</label>
                      <input
                        type="time"
                        value={form.allowedEnd}
                        onChange={(e) => setForm({ ...form, allowedEnd: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                    <div>
                      <label className="text-[11px] text-slate-600">អនុគ្រោះមកយឺត (នាទី)</label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={form.lateGraceMinutes ?? 5}
                        onChange={(e) =>
                          setForm({ ...form, lateGraceMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-600">អនុគ្រោះចេញមុន (នាទី)</label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={form.earlyOutGraceMinutes ?? 5}
                        onChange={(e) =>
                          setForm({ ...form, earlyOutGraceMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-amber-900">រយៈពេលអប្បបរមាមុនចេញ (នាទី)</label>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        value={form.minShiftDurationMinutes ?? 30}
                        onChange={(e) =>
                          setForm({ ...form, minShiftDurationMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-amber-300 bg-white font-mono-num font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-red-900">យឺតអតិបរមាមុនបិទចូល (នាទី)</label>
                      <input
                        type="number"
                        min={0}
                        max={360}
                        value={form.maxLateCheckInMinutes ?? 120}
                        onChange={(e) =>
                          setForm({ ...form, maxLateCheckInMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-red-300 bg-white font-mono-num font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-indigo-900">ចេញមុនម៉ោងមិនលើស (នាទី)</label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={form.maxEarlyCheckOutMinutes ?? 15}
                        onChange={(e) =>
                          setForm({ ...form, maxEarlyCheckOutMinutes: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-indigo-300 bg-white font-mono-num font-bold"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-slate-200">
                    <label className="flex items-center gap-2 font-semibold text-blue-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.enforceTimeWindow !== false}
                        onChange={(e) => setForm({ ...form, enforceTimeWindow: e.target.checked })}
                        className="w-4 h-4 rounded text-blue-700"
                      />
                      <span>⏱️ ផ្ទៀងផ្ទាត់ការចុះវត្តមានជាមួយពេលវេលាជាក់ស្ដែង & ម៉ោងចូល-ចេញ</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-emerald-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.requireLiveGps !== false}
                        onChange={(e) => setForm({ ...form, requireLiveGps: e.target.checked })}
                        className="w-4 h-4 rounded text-emerald-700"
                      />
                      <span>📍 តម្រូវទីតាំង GPS ពិតប្រាកដជានិច្ច (ហាមប្រើទីតាំងបណ្ដោះអាសន្ន)</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.preventDuplicateShift !== false}
                        onChange={(e) => setForm({ ...form, preventDuplicateShift: e.target.checked })}
                        className="w-4 h-4 rounded text-amber-700"
                      />
                      <span>🚫 ហាមចុះវត្តមានចូល ឬចេញស្ទួនក្នុងវេនតែមួយ</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-purple-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.blockOnLeaveOrMission !== false}
                        onChange={(e) => setForm({ ...form, blockOnLeaveOrMission: e.target.checked })}
                        className="w-4 h-4 rounded text-purple-700"
                      />
                      <span>📝 ហាមចុះវត្តមានពេលជាប់ច្បាប់អនុម័ត ឬបេសកកម្ម</span>
                    </label>
                    <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.allowEmpScheduleEdit !== false}
                        onChange={(e) => setForm({ ...form, allowEmpScheduleEdit: e.target.checked })}
                        className="w-4 h-4 rounded text-blue-700"
                      />
                      <span>📅 បើកសិទ្ធិឱ្យបុគ្គលិកកែប្រែកាលវិភាគធ្វើការផ្ទាល់ខ្លួនបាន</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {isAdmin && innerTab === 'org' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="font-bold text-slate-900">🏛️ ព័ត៌មានអង្គភាព (ប្រើលើលិខិតផ្លូវការ PDF)</div>
                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                      មន្ទីរ / ខេត្ត
                    </label>
                    <input
                      type="text"
                      value={form.orgInfo.province}
                      onChange={(e) =>
                        setForm({ ...form, orgInfo: { ...form.orgInfo, province: e.target.value } })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                      ការិយាល័យអាណាព្យាបាល
                    </label>
                    <input
                      type="text"
                      value={form.orgInfo.parentOrg}
                      onChange={(e) =>
                        setForm({ ...form, orgInfo: { ...form.orgInfo, parentOrg: e.target.value } })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ស្រុក/ក្រុង</label>
                      <input
                        type="text"
                        value={form.orgInfo.district}
                        onChange={(e) =>
                          setForm({ ...form, orgInfo: { ...form.orgInfo, district: e.target.value } })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ឈ្មោះទីកន្លែងខ្លី</label>
                      <input
                        type="text"
                        value={form.orgInfo.placeShort}
                        onChange={(e) =>
                          setForm({ ...form, orgInfo: { ...form.orgInfo, placeShort: e.target.value } })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ឈ្មោះអង្គភាព / សាលា</label>
                    <input
                      type="text"
                      value={form.orgInfo.orgName}
                      onChange={(e) =>
                        setForm({ ...form, orgInfo: { ...form.orgInfo, orgName: e.target.value } })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="font-bold text-slate-900">🔏 ត្រាអង្គភាព (PNG Transparent)</div>
                  <div className="flex flex-wrap items-center gap-3">
                    {form.stampUrl && (
                      <img
                        src={form.stampUrl}
                        alt="School Stamp"
                        className="w-20 h-20 object-contain rounded-lg border border-slate-200 bg-white p-1"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 cursor-pointer font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      <span>ប្ដូររូបត្រាសាលា</span>
                      <input type="file" accept="image/*" onChange={handleStampFile} className="hidden" />
                    </label>
                    {form.stampUrl && (
                      <button
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, stampUrl: '' }))}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>លុបត្រា</span>
                      </button>
                    )}
                  </div>
                </div>

                {isSuperAdmin && (
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2.5">
                    <div className="font-bold text-amber-950">🛡️ សិទ្ធិ Admin, បច្ចេកទេស & លេខសម្ងាត់គ្រប់គ្រង</div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        បញ្ជីឈ្មោះគណៈគ្រប់គ្រង (ផ្ដាច់ដោយសញ្ញាក្បៀស ,)
                      </label>
                      <input
                        type="text"
                        value={form.adminNames}
                        onChange={(e) => setForm({ ...form, adminNames: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        placeholder="យឹម សាអួន, ណៃ ទៀន..."
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        សិទ្ធិក្រុមបច្ចេកទេស & អធិការកិច្ច (ពាក្យគន្លឹះតួនាទី ឬឈ្មោះ)
                      </label>
                      <input
                        type="text"
                        value={form.techInspectRule ?? 'ADMIN, នាយក, ប្រធាន'}
                        onChange={(e) => setForm({ ...form, techInspectRule: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        placeholder="ADMIN, នាយក, ប្រធាន"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-0.5">
                        ផ្លាស់ប្ដូរលេខសម្ងាត់រួម Admin (ចូលបានគ្រប់គណនី — ទុកទទេបើមិនប្ដូរ)
                      </label>
                      <input
                        type="password"
                        value={masterPassInput}
                        onChange={(e) => setMasterPassInput(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                        placeholder="••••••••"
                      />
                    </div>
                  </div>
                )}

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="font-bold text-slate-900">👤 ព័ត៌មានអ្នកគ្រប់គ្រងប្រព័ន្ធ (Footer)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        ឈ្មោះអ្នកគ្រប់គ្រង/អភិវឌ្ឍន៍
                      </label>
                      <input
                        type="text"
                        value={form.ownerName || ''}
                        onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                        placeholder="ឧ. លោក យឹម សាអួន"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                        លេខទូរស័ព្ទទំនាក់ទំនង
                      </label>
                      <input
                        type="text"
                        value={form.ownerPhone || ''}
                        onChange={(e) => setForm({ ...form, ownerPhone: e.target.value })}
                        placeholder="012 345 678"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                      ព័ត៌មានបន្ថែម (Email / Telegram / ចំណាំ)
                    </label>
                    <input
                      type="text"
                      value={form.ownerOther || ''}
                      onChange={(e) => setForm({ ...form, ownerOther: e.target.value })}
                      placeholder="Telegram / ព័ត៌មានទំនាក់ទំនងផ្សេងៗ..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {isAdmin && innerTab === 'roles' && (() => {
            const allRoles = getAllAdditionalRoles(form);
            const defaultSet = new Set<string>(DEFAULT_ADDITIONAL_ROLES);
            const effectiveMap = getEffectiveRolePermissionsMap(form);
            const activeRole = allRoles.includes(selectedRoleForMatrix)
              ? selectedRoleForMatrix
              : allRoles[0] || '';
            const activePerms = activeRole ? effectiveMap[activeRole] || [] : [];
            const isDefaultRole = defaultSet.has(activeRole);
            const categories: SystemFeatureCategory[] = ['daily', 'academic', 'management', 'system'];

            const updateRolePerms = (roleName: string, nextIds: string[]) => {
              const currentMap = getEffectiveRolePermissionsMap(form);
              setForm((prev) => ({
                ...prev,
                additionalRolePermissions: {
                  ...currentMap,
                  ...(prev.additionalRolePermissions || {}),
                  [roleName]: Array.from(new Set(nextIds)),
                },
              }));
            };

            const handleAddCustomRole = () => {
              const clean = normalizeRoleName(newCustomRoleInput);
              if (!clean || clean === 'ផ្សេងៗ') return;
              if (allRoles.includes(clean)) {
                setSelectedRoleForMatrix(clean);
                setNewCustomRoleInput('');
                notify('តួនាទីនេះមានរួចហើយ!', 'info');
                return;
              }
              const currentMap = getEffectiveRolePermissionsMap(form);
              setForm((prev) => ({
                ...prev,
                customAdditionalRoles: Array.from(
                  new Set([...(prev.customAdditionalRoles || []), clean])
                ),
                additionalRolePermissions: {
                  ...currentMap,
                  ...(prev.additionalRolePermissions || {}),
                  [clean]: [],
                },
              }));
              setSelectedRoleForMatrix(clean);
              setNewCustomRoleInput('');
            };

            const handleDeleteCustomRole = (roleName: string) => {
              if (defaultSet.has(roleName)) return;
              setForm((prev) => {
                const nextCustom = (prev.customAdditionalRoles || []).filter((r) => r !== roleName);
                const nextPerms = { ...(prev.additionalRolePermissions || {}) };
                delete nextPerms[roleName];
                return {
                  ...prev,
                  customAdditionalRoles: nextCustom,
                  additionalRolePermissions: nextPerms,
                };
              });
              if (activeRole === roleName) {
                setSelectedRoleForMatrix(DEFAULT_ADDITIONAL_ROLES[0]);
              }
            };

            return (
              <div className="space-y-4 text-xs">
                <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-bold text-blue-950 flex items-center gap-1.5">
                      <Shield className="w-4 h-4 text-blue-700" />
                      <span>កំណត់មុខងារប្រព័ន្ធតាម «តួនាទីបន្ថែម» (បន្ថែមថ្មីបានទៀត)</span>
                    </div>
                    <p className="text-[11px] text-blue-800/90">
                      រាល់មុខងារដែលបើកឱ្យតួនាទីណាមួយ នឹងបង្ហាញលើគណនីបុគ្គលិកដែលមានតួនាទីនោះក្នុង「ព័ត៌មានបុគ្គលិក」ដោយស្វ័យប្រវត្តិ (រួមទាំងមុខងារថ្មីៗដែលបន្ថែមពេលក្រោយ)។
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Left: Roles list + Add custom role */}
                  <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-3">
                    <div className="font-bold text-slate-900">
                      ១. បញ្ជីតួនាទីបន្ថែម ({toKhmerNum(allRoles.length)})
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newCustomRoleInput}
                        onChange={(e) => setNewCustomRoleInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomRole();
                          }
                        }}
                        placeholder="វាយឈ្មោះតួនាទីបន្ថែមថ្មី..."
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomRole}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>បន្ថែម</span>
                      </button>
                    </div>

                    <div className="max-h-[360px] overflow-y-auto space-y-1 pr-0.5">
                      {allRoles.map((roleName) => {
                        const count = (effectiveMap[roleName] || []).length;
                        const isSelected = roleName === activeRole;
                        const isCustom = !defaultSet.has(roleName);
                        return (
                          <div
                            key={roleName}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border transition-colors ${
                              isSelected
                                ? 'bg-blue-700 border-blue-700 text-white'
                                : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedRoleForMatrix(roleName)}
                              className="flex-1 min-w-0 text-left flex items-center justify-between gap-2"
                            >
                              <span className="font-semibold truncate">{roleName}</span>
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums shrink-0 ${
                                  isSelected
                                    ? 'bg-white/20 text-white'
                                    : count > 0
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {toKhmerNum(count)} មុខងារ
                              </span>
                            </button>
                            {isCustom && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomRole(roleName)}
                                title="លុបតួនាទីបន្ថែមនេះ"
                                className={`p-1 rounded hover:bg-red-500/20 shrink-0 ${
                                  isSelected ? 'text-white/90 hover:text-white' : 'text-red-600'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right: Feature Matrix for selected role */}
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500">២. មុខងារអនុញ្ញាតសម្រាប់តួនាទី៖</div>
                        <div className="font-bold text-sm text-slate-900 truncate">{activeRole}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateRolePerms(
                              activeRole,
                              ASSIGNABLE_SYSTEM_FEATURES.map((f) => f.id)
                            )
                          }
                          className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                        >
                          ជ្រើសទាំងអស់
                        </button>
                        <button
                          type="button"
                          onClick={() => updateRolePerms(activeRole, [])}
                          className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 whitespace-nowrap"
                        >
                          ដោះទាំងអស់
                        </button>
                        {isDefaultRole && (
                          <button
                            type="button"
                            onClick={() =>
                              updateRolePerms(
                                activeRole,
                                DEFAULT_ADDITIONAL_ROLE_PERMISSIONS[activeRole] || []
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-800 whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>លំនាំដើម</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3 max-h-[300px] overflow-y-auto pr-1">
                      {categories.map((cat) => {
                        const items = ASSIGNABLE_SYSTEM_FEATURES.filter((f) => f.category === cat);
                        if (items.length === 0) return null;
                        return (
                          <div key={cat} className="space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wide">
                              {FEATURE_CATEGORY_LABELS[cat]}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {items.map((feat) => {
                                const checked = activePerms.includes(feat.id);
                                return (
                                  <label
                                    key={feat.id}
                                    className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-colors ${
                                      checked
                                        ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                                        : 'bg-slate-50/50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? [...activePerms, feat.id]
                                          : activePerms.filter((id) => id !== feat.id);
                                        updateRolePerms(activeRole, next);
                                      }}
                                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                                    />
                                    <div className="min-w-0">
                                      <div className="font-bold text-[11px] leading-tight">
                                        {feat.label}
                                      </div>
                                      {feat.description && (
                                        <div className="text-[10px] text-slate-500 leading-snug mt-0.5">
                                          {feat.description}
                                        </div>
                                      )}
                                    </div>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-2 border-t border-slate-100">
                      <div className="text-[11px] font-semibold text-slate-500 mb-1 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        <span>មុខងារមូលដ្ឋានដែលគ្រប់គណនីមានស្រាប់៖</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {ALWAYS_PUBLIC_FEATURES.map((f) => (
                          <span
                            key={f.id}
                            className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-medium border border-slate-200"
                          >
                            {f.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {isAdmin && innerTab === 'holidays' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="font-bold text-slate-900">📅 ថ្ងៃឈប់សម្រាកបុណ្យជាតិ (មិនគិតអវត្តមាន)</div>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={newHoliday}
                    onChange={(e) => setNewHoliday(e.target.value)}
                    className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={handleAddHoliday}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 text-white font-bold"
                  >
                    + បន្ថែមថ្ងៃ
                  </button>
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1.5">
                  {holidayList.length === 0 ? (
                    <div className="text-slate-400 text-center py-4">មិនទាន់មានថ្ងៃឈប់សម្រាកកំណត់ទេ</div>
                  ) : (
                    holidayList.map((h) => (
                      <div
                        key={h}
                        className="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-3 py-1.5"
                      >
                        <span className="font-mono-num font-bold text-slate-800">{h}</span>
                        <button
                          type="button"
                          onClick={() => setHolidayList((prev) => prev.filter((x) => x !== h))}
                          className="text-red-600 hover:underline text-[11px] font-bold"
                        >
                          ដកចេញ
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="font-bold text-slate-900">📝 កំណត់ច្បាប់ឈប់សម្រាក & អ្នកអនុម័ត</div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                    ចំនួនថ្ងៃឈប់សម្រាកប្រចាំឆ្នាំអតិបរមា
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={lvSet.maxAnnualDays}
                    onChange={(e) =>
                      setLvSet({ ...lvSet, maxAnnualDays: Number(e.target.value) || 15 })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num"
                  />
                </div>
                {[
                  { key: 'approver1' as const, label: 'អ្នកអនុម័តទី ១' },
                  { key: 'approver2' as const, label: 'អ្នកអនុម័តទី ២' },
                  { key: 'approver3' as const, label: 'អ្នកអនុម័តទី ៣' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                      {f.label}
                    </label>
                    <select
                      value={lvSet[f.key]}
                      onChange={(e) => setLvSet({ ...lvSet, [f.key]: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="">-- ជ្រើសរើស --</option>
                      {staffList.map((s) => (
                        <option key={s.id} value={s.nameKh}>
                          {s.nameKh}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}
          {innerTab === 'academicYear' && (
            <AcademicYearSettingsPanel
              activeYear={academicYear}
              isAdmin={isAdmin}
              onSelectYear={onChangeAcademicYear}
              onDataCopied={onDataCopied}
              active={open && innerTab === 'academicYear'}
            />
          )}
          {innerTab === 'alerts' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800">ការកំណត់សម្លេង និងការញ័រពេលមានសារជូនដំណឹងថ្មី៖</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition-colors ${
                      soundEnabled
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    <span>{soundEnabled ? 'សម្លេង៖ បើក' : 'សម្លេង៖ បិទ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVibrateEnabled(!vibrateEnabled)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition-colors ${
                      vibrateEnabled
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    <Vibrate className="w-3.5 h-3.5" />
                    <span>{vibrateEnabled ? 'ញ័រ៖ បើក' : 'ញ័រ៖ បិទ'}</span>
                  </button>
                </div>
              </div>
              <AudioAlertSettingsCard />
            </div>
          )}
          {isAdmin && innerTab === 'telegram' && (
            <AdminTelegramSettingsTab form={form} setForm={setForm} />
          )}
          {isAdmin && innerTab === 'audit' && (
            <AdminAuditLogsTab currentUserName={currentUserName} orgInfo={form.orgInfo} />
          )}
          {isAdmin && innerTab === 'backup' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
                <h4 className="font-bold text-indigo-900 text-sm">
                  💾 បម្រុងទុក និងស្ដារទិន្នន័យសាលាទាំងមូល (Full Backup / Restore JSON)
                </h4>
                <p className="text-xs text-indigo-800/90 mt-1 leading-relaxed">
                  នាំចេញទិន្នន័យសាលាទាំងមូល (បុគ្គលិក សិស្ស វត្តមាន ច្បាប់ បេសកកម្ម បណ្ណាល័យ វិន័យ ប្រតិទិន ទ្រព្យសម្បត្តិរដ្ឋ និងការកំណត់) ជាឯកសារ JSON សម្រាប់រក្សាទុកសុវត្ថិភាពរយៈពេលវែង ឬស្ដារទិន្នន័យមកវិញគ្រប់ពេល។
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="font-bold text-slate-800 text-sm">⬇️ ១. ទាញយកឯកសារបម្រុងទុក (Export JSON)</div>
                  <p className="text-xs text-slate-600">
                    បង្កើតចំណុចបម្រុងទុកលើម៉ាស៊ីនមេ និងទាញយកឯកសារ JSON ទុកក្នុងកុំព្យូទ័រ ឬ USB របស់នាយកសាលា។
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={async () => {
                        setBackupBusy(true);
                        try {
                          const res = await fetch('/api/backups/download', { cache: 'no-store' });
                          if (!res.ok) throw new Error('download failed');
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = `attendance_backup_${getTodayYMDLocal()}.json`;
                          link.click();
                          URL.revokeObjectURL(url);
                          notify('បានទាញយកឯកសារ Backup (JSON) រួចរាល់!', 'success');
                          await confirmClearModuleAfterExport({
                            moduleKey: 'full_backup',
                            moduleLabel: 'ទិន្នន័យប្រព័ន្ធទាំងមូល (Backup JSON)',
                            auth: { isAdmin, canManage: true },
                            confirmAction,
                            notify,
                            onCleared: () => onSaved(form),
                          });
                        } catch {
                          notify('មិនអាចទាញយកឯកសារ Backup បានទេ!', 'error');
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
                    >
                      <Download className="w-4 h-4" />
                      ទាញយក Backup (JSON)
                    </button>
                    <button
                      type="button"
                      disabled={backupBusy}
                      onClick={async () => {
                        setBackupBusy(true);
                        try {
                          const res = await apiPost<{ success: boolean; message?: string }>('/api/backups/create', {
                            label: 'admin-settings',
                          });
                          notify(res.message || 'បានបង្កើតចំណុចបម្រុងទុករួចរាល់!', res.success ? 'success' : 'error');
                        } catch {
                          notify('មិនអាចបង្កើតចំណុចបម្រុងទុកបានទេ!', 'error');
                        } finally {
                          setBackupBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {backupBusy ? 'កំពុងបង្កើត...' : 'បង្កើត Snapshot លើម៉ាស៊ីនមេ'}
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                  <div className="font-bold text-amber-950 text-sm">⬆️ ២. ស្ដារទិន្នន័យមកវិញ (Restore JSON)</div>
                  <p className="text-xs text-amber-900/90">
                    ជ្រើសរើសឯកសារ JSON ដែលបានទាញយកពីមុន ដើម្បីស្ដារទិន្នន័យសាលាឡើងវិញ។ ទិន្នន័យចាស់ទាំងអស់នឹងត្រូវលុបចេញមុនពេលស្ដារទិន្នន័យថ្មី។
                  </p>
                  <input
                    ref={backupFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const ok = await confirmReplaceOnImport(confirmAction, 'ទិន្នន័យប្រព័ន្ធទាំងមូល (Restore JSON)');
                      if (!ok) return;
                      setBackupBusy(true);
                      try {
                        const text = await file.text();
                        const parsed = JSON.parse(text);
                        const res = await apiPost<{ success: boolean; message?: string }>('/api/backups/restore', {
                          snapshot: parsed,
                        });
                        if (res.success) {
                          notify(res.message || 'បានស្ដារទិន្នន័យសាលាមកវិញដោយជោគជ័យ!', 'success');
                          onSaved(form);
                        } else {
                          notify(res.message || 'ឯកសារ JSON មិនត្រឹមត្រូវ!', 'error');
                        }
                      } catch {
                        notify('មិនអាចអានឯកសារ JSON បម្រុងទុកបានទេ!', 'error');
                      } finally {
                        setBackupBusy(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={backupBusy}
                    onClick={() => backupFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
                  >
                    <Upload className="w-4 h-4" />
                    {backupBusy ? 'កំពុងស្ដារទិន្នន័យ...' : 'ជ្រើសរើសឯកសារ JSON ដើម្បីស្ដារ'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenBiometricSecurity && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBiometricSecurity();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold whitespace-nowrap shrink-0"
              >
                <Fingerprint className="w-3.5 h-3.5" />
                <span>ក្រយៅដៃ & ទម្រង់មុខ (iOS/Android)</span>
              </button>
            )}
            {isAdmin && isSuperAdmin && onOpenMasterData && (
              <button
                type="button"
                onClick={onOpenMasterData}
                className="px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold whitespace-nowrap shrink-0"
              >
                🗂️ បំពេញ & កែប្រែក្នុង Master Data Sheet
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
            >
              បិទ
            </button>
            {isAdmin &&
              innerTab !== 'academicYear' &&
              innerTab !== 'alerts' &&
              innerTab !== 'audit' &&
              innerTab !== 'backup' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកការកំណត់'}</span>
                </button>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}

interface NotificationsModalProps {
  open: boolean;
  onClose: () => void;
  user: UserSession;
  notifications: NotificationItem[];
  activeMissions?: MissionRecord[];
  pendingLeaves: LeaveRecord[];
  pendingRequests: ResourceRequest[];
  pendingLibraryRequests?: LibraryRequest[];
  canManageLibrary?: boolean;
  staffList: Employee[];
  onActionCompleted: () => void;
  onOpenTab?: (tabId: string) => void;
}

export function NotificationsModal({
  open,
  onClose,
  user,
  notifications,
  activeMissions = [],
  pendingLeaves,
  pendingRequests,
  pendingLibraryRequests = [],
  canManageLibrary = false,
  staffList,
  onActionCompleted,
  onOpenTab,
}: NotificationsModalProps) {
  const { notify, confirmAction, soundEnabled, vibrateEnabled, setSoundEnabled, setVibrateEnabled } =
    useUi();
  const [targetUser, setTargetUser] = useState('ALL');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [rejectingKey, setRejectingKey] = useState<string | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState('');
  const [lockPushStatus, setLockPushStatus] = useState<LockScreenPushStatus | null>(null);
  const [lockPushBusy, setLockPushBusy] = useState(false);

  const refreshLockPushStatus = async () => {
    const st = await getLockScreenPushStatus();
    setLockPushStatus(st);
  };

  useEffect(() => {
    if (!open) return;
    setRejectingKey(null);
    setRejectReasonText('');
    refreshLockPushStatus();
  }, [open]);

  if (!open) return null;

  const handleToggleLockScreenPush = async () => {
    if (lockPushBusy) return;
    setLockPushBusy(true);
    try {
      if (lockPushStatus?.enabled) {
        await disableLockScreenNotifications();
        notify('បានបិទការជូនដំណឹង Lock Screen រួចរាល់!', 'info');
      } else {
        const res = await enableLockScreenNotifications(user);
        notify(res.message, res.success ? 'success' : 'warning');
      }
      await refreshLockPushStatus();
    } finally {
      setLockPushBusy(false);
    }
  };

  const handleTestLockScreenPush = async () => {
    if (lockPushBusy) return;
    setLockPushBusy(true);
    try {
      const res = await sendTestLockScreenNotification(user, 5);
      notify(res.message, res.success ? 'success' : 'warning');
      await refreshLockPushStatus();
    } finally {
      setLockPushBusy(false);
    }
  };

  const todayYMD = getTodayYMDLocal();

  const handleMarkAllRead = async () => {
    await apiPost('/api/notifications/read-all', { userName: user.nameKh, isAdmin: user.isAdmin });
    notify('បានសម្គាល់ថាអានទាំងអស់រួចរាល់!', 'success');
    onActionCompleted();
  };

  const handleDeleteNotif = async (id: string) => {
    const ok = await confirmAction('តើអ្នកពិតជាចង់លុបសារជូនដំណឹងនេះមែនទេ?', 'លុបសារជូនដំណឹង');
    if (!ok) return;
    await apiDelete(`/api/notifications/${id}`);
    notify('បានលុបសារជូនដំណឹង!', 'success');
    onActionCompleted();
  };

  const handleLeaveAction = async (id: string, action: 'APPROVED' | 'REJECTED', reason = '') => {
    try {
      const res = await apiPost<{ success: boolean; message?: string }>(`/api/leaves/${id}/action`, {
        action,
        approver: user.nameKh,
        rejectReason: action === 'REJECTED' ? reason || 'មិនអនុញ្ញាតតាមការពិនិត្យ' : '',
      });
      if (!res.success) {
        notify(res.message || 'មិនអាចអនុម័តពាក្យសុំច្បាប់នេះបានទេ!', 'error');
        return;
      }
      setRejectingKey(null);
      setRejectReasonText('');
      notify(action === 'APPROVED' ? 'បានអនុម័តពាក្យសុំច្បាប់!' : 'បានបដិសេធពាក្យសុំច្បាប់!', 'success');
      onActionCompleted();
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអនុម័តពាក្យសុំច្បាប់នេះបានទេ!', 'error');
    }
  };

  const handleReqAction = async (id: string, action: 'APPROVED' | 'REJECTED', reason = '') => {
    await apiPost(`/api/requests/${id}/action`, {
      action,
      approver: user.nameKh,
      rejectReason: action === 'REJECTED' ? reason || 'មិនទាន់អនុម័ត' : '',
    });
    setRejectingKey(null);
    setRejectReasonText('');
    notify(action === 'APPROVED' ? 'បានអនុម័តសំណើ!' : 'បានបដិសេធសំណើ!', 'success');
    onActionCompleted();
  };

  const handleLibraryReqAction = async (id: string, decision: 'APPROVED' | 'REJECTED', reason = '') => {
    try {
      const cleanReason = decision === 'REJECTED' ? reason || 'មិនអនុញ្ញាតតាមការពិនិត្យរបស់បណ្ណារក្ស' : '';
      const res = await apiPost<{ success: boolean; message?: string }>(`/api/library/requests/${id}/review`, {
        decision,
        reviewedBy: user.nameKh,
        reason: cleanReason,
        rejectionReason: cleanReason,
      });
      if (!res.success) {
        playLibraryFeedback('error');
        notify(res.message || 'មិនអាចអនុវត្តសំណើបណ្ណាល័យបានទេ!', 'error');
        return;
      }
      playLibraryFeedback(decision === 'APPROVED' ? 'success' : 'error');
      setRejectingKey(null);
      setRejectReasonText('');
      notify(
        decision === 'APPROVED' ? '✅ បានយល់ព្រមសំណើបណ្ណាល័យរួចរាល់!' : '❌ បានបដិសេធសំណើបណ្ណាល័យរួចរាល់!',
        decision === 'APPROVED' ? 'success' : 'info'
      );
      onActionCompleted();
    } catch (err: any) {
      playLibraryFeedback('error');
      notify(err?.message || 'មិនអាចអនុវត្តសំណើបណ្ណាល័យបានទេ!', 'error');
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    await apiPost('/api/notifications/broadcast', {
      targetUser,
      title,
      message,
      senderName: user.nameKh,
      isAnnouncement: targetUser === 'ALL',
    });
    setTitle('');
    setMessage('');
    notify('បានផ្ញើសារជូនដំណឹងជោគជ័យ!', 'success');
    onActionCompleted();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden pb-safe sm:pb-0">
        <div className="bg-blue-800 text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="font-bold text-xs sm:text-sm truncate">🔔 សារជូនដំណឹង និងការអនុម័ត</div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              title={soundEnabled ? 'បិទសម្លេងជូនដំណឹង' : 'បើកសម្លេងជូនដំណឹង'}
              className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                soundEnabled
                  ? 'bg-emerald-500/25 text-white border border-emerald-300/40 hover:bg-emerald-500/35'
                  : 'bg-white/10 text-blue-100 hover:bg-white/20'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'សម្លេង៖ បើក' : 'សម្លេង៖ បិទ'}</span>
            </button>
            <button
              type="button"
              onClick={() => setVibrateEnabled(!vibrateEnabled)}
              title={vibrateEnabled ? 'បិទការញ័រជូនដំណឹង' : 'បើកការញ័រជូនដំណឹង'}
              className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                vibrateEnabled
                  ? 'bg-emerald-500/25 text-white border border-emerald-300/40 hover:bg-emerald-500/35'
                  : 'bg-white/10 text-blue-100 hover:bg-white/20'
              }`}
            >
              <Vibrate className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{vibrateEnabled ? 'ញ័រ៖ បើក' : 'ញ័រ៖ បិទ'}</span>
            </button>
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>អានទាំងអស់</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="បិទ"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/15"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* Audio Alert Melody & Volume Control Card */}
          <AudioAlertSettingsCard />

          {/* Lock Screen & Background Push Notification Control Card */}
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div className="p-1.5 rounded-lg bg-indigo-600 text-white shrink-0 mt-0.5">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-indigo-950 flex flex-wrap items-center gap-1.5">
                    <span>ការជូនដំណឹងពេល Lock Screen (ទូរស័ព្ទ និងកុំព្យូទ័រ)</span>
                    {lockPushStatus?.enabled ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                        {lockPushStatus.subscribedToPush ? 'កំពុងបើក (Web Push)' : 'កំពុងបើក'}
                      </span>
                    ) : lockPushStatus?.permission === 'denied' ? (
                      <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                        ត្រូវបានបិទក្នុង Browser
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-500 text-white text-[10px] font-bold">
                        មិនទាន់បើក
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    {lockPushStatus?.permission === 'denied'
                      ? 'សូមចុចរូបសោ 🔒 លើ Address Bar របស់ Browser រួចបើក Notifications → Allow ដើម្បីទទួលដំណឹងពេល Lock Screen។'
                      : lockPushStatus?.needsIOSInstall
                      ? 'សម្រាប់ iPhone/iPad សូមដំឡើងកម្មវិធីលើអេក្រង់ដើម (Add to Home Screen) ជាមុនសិន ទើបអាចទទួលដំណឹងពេល Lock Screen បាន។'
                      : 'ទទួលសារជូនដំណឹងវត្តមាន ពាក្យសុំច្បាប់ បេសកកម្ម និងប្រកាសសាលា ទោះបីអេក្រង់កំពុង Lock Screen ក៏ដោយ។'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {lockPushStatus?.needsIOSInstall && <PWAInstallButton compact />}
                <button
                  type="button"
                  disabled={lockPushBusy || !lockPushStatus?.supported}
                  onClick={handleToggleLockScreenPush}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl font-bold text-xs transition-colors disabled:opacity-50 ${
                    lockPushStatus?.enabled
                      ? 'bg-slate-700 hover:bg-slate-800 text-white'
                      : 'bg-indigo-700 hover:bg-indigo-800 text-white'
                  }`}
                >
                  {lockPushStatus?.enabled ? (
                    <>
                      <BellOff className="w-3.5 h-3.5" />
                      <span>បិទ Lock Screen</span>
                    </>
                  ) : (
                    <>
                      <BellRing className="w-3.5 h-3.5" />
                      <span>បើកជូនដំណឹង Lock Screen</span>
                    </>
                  )}
                </button>
                {lockPushStatus?.enabled && (
                  <button
                    type="button"
                    disabled={lockPushBusy}
                    onClick={handleTestLockScreenPush}
                    title="ផ្ញើសារជូនដំណឹងសាកល្បងក្នុង ៥ វិនាទី ដើម្បីសាកពេល Lock Screen"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-300 bg-white hover:bg-indigo-100 text-indigo-800 font-bold text-xs transition-colors disabled:opacity-50"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>សាកល្បង (៥ វិ.)</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Active & Upcoming Missions in Bell */}
          {activeMissions.length > 0 && (
            <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-sky-900 inline-flex items-center gap-1.5">
                  <Plane className="w-3.5 h-3.5 text-sky-600" />
                  <span>បេសកកម្មកំពុងអនុវត្ត និងខាងមុខ ({toKhmerNum(activeMissions.length)})</span>
                </div>
                {onOpenTab && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenTab('mission');
                      onClose();
                    }}
                    className="text-[11px] font-bold text-sky-700 hover:text-sky-900 underline"
                  >
                    មើលបញ្ជីបេសកកម្ម
                  </button>
                )}
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                {activeMissions.slice(0, 10).map((ms) => {
                  const isToday = ms.fromDate <= todayYMD && ms.toDate >= todayYMD;
                  const isSameDay = ms.fromDate === ms.toDate;
                  return (
                    <div
                      key={ms.id}
                      className="bg-white border border-sky-200 rounded-xl p-2.5 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">{ms.employee}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isToday ? 'bg-sky-600 text-white' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {isToday ? 'កំពុងបេសកកម្មថ្ងៃនេះ' : 'បេសកកម្មខាងមុខ'}
                        </span>
                      </div>
                      <div className="text-slate-700 font-medium">{ms.missionName}</div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Calendar className="w-3 h-3 text-sky-600" />
                          {isSameDay
                            ? `${ms.fromDate}${ms.sessionPeriod ? ` (${ms.sessionPeriod})` : ''}`
                            : `${ms.fromDate} ➔ ${ms.toDate}`}
                        </span>
                        <span className="font-semibold text-sky-800">{toKhmerNum(ms.days || 1)} ថ្ងៃ</span>
                        {ms.location && <span>📍 {ms.location}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pending Leaves */}
          {user.isApprover && pendingLeaves.length > 0 && (
            <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-bold text-purple-900">
                📝 ពាក្យសុំច្បាប់រង់ចាំអនុម័ត ({toKhmerNum(pendingLeaves.length)})
              </div>
              {pendingLeaves.map((l) => {
                const rKey = `LV:${l.id}`;
                const canApproveThis = canUserApproveLeave(user, l.employee, staffList);
                return (
                  <div
                    key={l.id}
                    className="bg-white border border-purple-200 rounded-xl p-2.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {l.employee} — {l.leaveType}
                        </div>
                        <div className="text-slate-600">
                          {l.startDate}
                          {l.sessionPeriod ? ` (${l.sessionPeriod})` : ` ដល់ ${l.returnDate}`} •{' '}
                          {toKhmerNum(l.days)} ថ្ងៃ • {l.reason}
                        </div>
                      </div>
                      {canApproveThis ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLeaveAction(l.id, 'APPROVED')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>អនុម័ត</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingKey(rejectingKey === rKey ? null : rKey);
                              setRejectReasonText('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>បដិសេធ</span>
                          </button>
                        </div>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 border border-amber-200 font-bold text-[11px]">
                          ⏳ រង់ចាំ នាយក ឬ Admin អនុម័ត
                        </span>
                      )}
                    </div>
                    {canApproveThis && rejectingKey === rKey && (
                      <div className="flex gap-2 pt-1 border-t border-purple-100">
                        <input
                          type="text"
                          value={rejectReasonText}
                          onChange={(e) => setRejectReasonText(e.target.value)}
                          placeholder="បញ្ជាក់មូលហេតុបដិសេធ..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-red-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleLeaveAction(l.id, 'REJECTED', rejectReasonText)}
                          className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold text-xs"
                        >
                          បញ្ជាក់បដិសេធ
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pending Resource Requests */}
          {user.isResourceApprover && pendingRequests.length > 0 && (
            <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-bold text-teal-900">
                📦 សំណើសុំថវិកា/សម្ភារៈរង់ចាំ ({toKhmerNum(pendingRequests.length)})
              </div>
              {pendingRequests.map((r) => {
                const rKey = `REQ:${r.id}`;
                return (
                  <div
                    key={r.id}
                    className="bg-white border border-teal-200 rounded-xl p-2.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">
                          {r.requesterName} — {r.reqType}៖{' '}
                          {r.itemName ? `${r.itemName} (${r.amountQty})` : r.amountQty}
                        </div>
                        <div className="text-slate-600">{r.purpose}</div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleReqAction(r.id, 'APPROVED')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                        >
                          អនុម័ត
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingKey(rejectingKey === rKey ? null : rKey);
                            setRejectReasonText('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-bold"
                        >
                          បដិសេធ
                        </button>
                      </div>
                    </div>
                    {rejectingKey === rKey && (
                      <div className="flex gap-2 pt-1 border-t border-teal-100">
                        <input
                          type="text"
                          value={rejectReasonText}
                          onChange={(e) => setRejectReasonText(e.target.value)}
                          placeholder="បញ្ជាក់មូលហេតុបដិសេធសំណើ..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-red-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleReqAction(r.id, 'REJECTED', rejectReasonText)}
                          className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold text-xs"
                        >
                          បញ្ជាក់បដិសេធ
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Pending Library Borrow/Return/Renew Requests (Admin & Librarians) */}
          {canManageLibrary && pendingLibraryRequests.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-emerald-950 inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-emerald-700" />
                  <span>សំណើខ្ចី-សងសៀវភៅបណ្ណាល័យរង់ចាំអនុម័ត ({toKhmerNum(pendingLibraryRequests.length)})</span>
                </div>
                {onOpenTab && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenTab('library');
                      onClose();
                    }}
                    className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 underline"
                  >
                    បើកទំព័របណ្ណាល័យ
                  </button>
                )}
              </div>
              {pendingLibraryRequests.map((lr) => {
                const rKey = `LIB:${lr.id}`;
                const typeLabel =
                  lr.type === 'BORROW'
                    ? 'ខ្ចីសៀវភៅ'
                    : lr.type === 'RETURN'
                    ? 'សងសៀវភៅ'
                    : lr.type === 'RENEW'
                    ? 'ខ្ចីបន្ត'
                    : lr.type === 'TEACHING_BORROW'
                    ? 'ខ្ចីសម្រាប់បង្រៀន'
                    : 'ខ្ចីសៀវភៅសិក្សាគោល';
                const roleLabel =
                  lr.requesterRole === 'STAFF'
                    ? 'បុគ្គលិក'
                    : lr.requesterRole === 'GUEST'
                    ? lr.visitorOrganization || 'ភ្ញៀវខាងក្រៅ'
                    : lr.className || 'សិស្ស';
                return (
                  <div
                    key={lr.id}
                    className="bg-white border border-emerald-200 rounded-xl p-2.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-slate-900">
                          {lr.studentName}{' '}
                          <span className="text-slate-500 font-semibold">({roleLabel})</span> —{' '}
                          <span className="text-emerald-800">{typeLabel}</span>
                        </div>
                        <div className="text-slate-600">
                          {(lr.books || [])
                            .map((b) => `${b.title}${b.quantity && b.quantity > 1 ? ` x${b.quantity}` : ''}`)
                            .join(', ')}{' '}
                          ({toKhmerNum(lr.totalCopies || (lr.books || []).length)} ក្បាល)
                          {lr.requestedDueDate ? ` • ថ្ងៃសង៖ ${lr.requestedDueDate}` : ''}
                          {lr.returnMonth ? ` • ខែសង៖ ${lr.returnMonth}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLibraryReqAction(lr.id, 'APPROVED')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>យល់ព្រម</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingKey(rejectingKey === rKey ? null : rKey);
                            setRejectReasonText('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>បដិសេធ</span>
                        </button>
                      </div>
                    </div>
                    {rejectingKey === rKey && (
                      <div className="flex gap-2 pt-1 border-t border-emerald-100">
                        <input
                          type="text"
                          value={rejectReasonText}
                          onChange={(e) => setRejectReasonText(e.target.value)}
                          placeholder="បញ្ជាក់មូលហេតុបដិសេធការខ្ចីសៀវភៅ..."
                          className="flex-1 px-2.5 py-1.5 rounded-lg border border-red-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleLibraryReqAction(lr.id, 'REJECTED', rejectReasonText)}
                          className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold text-xs"
                        >
                          បញ្ជាក់បដិសេធ
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Admin Quick Broadcast */}
          {user.isAdmin && (
            <form onSubmit={handleBroadcast} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-bold text-slate-800">📢 ផ្ញើសេចក្ដីជូនដំណឹងថ្មីរហ័ស</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={targetUser}
                  onChange={(e) => setTargetUser(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                >
                  <option value="ALL">ផ្ញើជូនបុគ្គលិកទាំងអស់ (ALL)</option>
                  {staffList.map((s) => (
                    <option key={s.id} value={s.nameKh}>
                      ជូនចំពោះ៖ {s.nameKh}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="ចំណងជើង..."
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="ខ្លឹមសារជូនដំណឹង..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>ផ្ញើ</span>
                </button>
              </div>
            </form>
          )}

          {/* Notification Feed */}
          <div className="space-y-2">
            {notifications.length === 0 ? (
              <div className="text-center text-xs text-slate-400 py-6">មិនទាន់មានសារជូនដំណឹងទេ</div>
            ) : (
              notifications.map((n) => {
                const isUnread = !n.readBy?.includes(user.nameKh);
                const isApprovedLeave = n.type === 'LEAVE' && n.title.includes('អនុម័ត');
                const isAttendance = n.type === 'ATTENDANCE';
                const isMission = n.type === 'MISSION';
                const isLibrary = n.type === 'LIBRARY';
                const isLibraryApproved = isLibrary && n.title.includes('យល់ព្រម');
                const isLibraryRejected = isLibrary && n.title.includes('បដិសេធ');
                return (
                  <div
                    key={n.id}
                    className={`border rounded-xl p-3 text-xs space-y-1 ${
                      isUnread
                        ? isLibraryRejected
                          ? 'bg-rose-50/70 border-rose-200'
                          : isLibraryApproved
                          ? 'bg-emerald-50/70 border-emerald-200'
                          : isLibrary
                          ? 'bg-teal-50/60 border-teal-200'
                          : isAttendance
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : isMission
                          ? 'bg-sky-50/60 border-sky-200'
                          : 'bg-blue-50/40 border-blue-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isUnread && <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />}
                        <span className="font-bold text-slate-900">{n.title}</span>
                        {isLibrary && (
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded border font-bold ${
                              isLibraryRejected
                                ? 'bg-rose-100 text-rose-800 border-rose-200'
                                : isLibraryApproved
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                : 'bg-teal-100 text-teal-800 border-teal-200'
                            }`}
                          >
                            បណ្ណាល័យ
                          </span>
                        )}
                        {isAttendance && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">
                            វត្តមាន
                          </span>
                        )}
                        {isMission && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 border border-sky-200 font-bold">
                            បេសកកម្ម
                          </span>
                        )}
                        {n.targetUser === 'ALL' && !isMission && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-bold">
                            ALL
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-slate-400 font-mono-num">{n.createdAt}</span>
                        {user.isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDeleteNotif(n.id)}
                            className="text-red-500 hover:text-red-700 p-0.5"
                            title="លុបសារនេះ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-slate-600 whitespace-pre-wrap">{n.message}</p>
                    {isApprovedLeave && onOpenTab && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenTab('leave');
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[11px]"
                        >
                          <FileText className="w-3 h-3" />
                          <span>បើកទំព័រសុំច្បាប់ / បោះពុម្ព PDF</span>
                        </button>
                      </div>
                    )}
                    {isLibrary && onOpenTab && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            onOpenTab('library');
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold text-[11px]"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>បើកទំព័របណ្ណាល័យ</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== ADMIN ANNOUNCEMENT MODAL (Broadcast to ALL + History + Delete) ==================== */
interface AdminAnnouncementModalProps {
  open: boolean;
  onClose: () => void;
  user: UserSession;
  announcements: NotificationItem[];
  onUpdated: () => void;
}

export function AdminAnnouncementModal({
  open,
  onClose,
  user,
  announcements,
  onUpdated,
}: AdminAnnouncementModalProps) {
  const { notify, confirmAction } = useUi();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      notify('សូមបំពេញចំណងជើង និងខ្លឹមសារប្រកាសព័ត៌មាន!', 'warning');
      return;
    }
    setSending(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/notifications/broadcast', {
        targetUser: 'ALL',
        title: title.trim(),
        message: message.trim(),
        isAnnouncement: true,
        senderName: user.nameKh,
        type: 'ALERT',
      });
      if (res.success) {
        setTitle('');
        setMessage('');
        notify('បានប្រកាសព័ត៌មានជាសាធារណៈជោគជ័យ!', 'success');
        onUpdated();
      }
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await confirmAction(
      'តើអ្នកចង់លុបសេចក្ដីប្រកាសនេះចេញពីទំព័រ Login និងប្រព័ន្ធមែនទេ?',
      'លុបសេចក្ដីប្រកាសព័ត៌មាន'
    );
    if (!ok) return;
    await apiDelete(`/api/notifications/${id}`);
    notify('បានលុបសេចក្ដីប្រកាស!', 'success');
    onUpdated();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden pb-safe sm:pb-0">
        <div className="bg-red-700 text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="font-bold text-xs sm:text-sm flex items-center gap-2 min-w-0">
            <Megaphone className="w-4 h-4 shrink-0" />
            <span className="truncate">📢 ប្រកាសព័ត៌មានសាធារណៈ (ALL)</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          <form onSubmit={handleSubmit} className="bg-red-50/70 border border-red-200 rounded-xl p-3.5 space-y-2.5 text-xs">
            <div>
              <label className="block font-bold text-red-900 mb-1">ចំណងជើងសេចក្ដីប្រកាស *</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="ឧ. ជូនដំណឹងស្ដីពីកិច្ចប្រជុំបូកសរុបប្រចាំខែ..."
                className="w-full px-3 py-2 rounded-xl border border-red-300 bg-white text-xs"
              />
            </div>
            <div>
              <label className="block font-bold text-red-900 mb-1">ខ្លឹមសារសេចក្ដីប្រកាស *</label>
              <textarea
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="សរសេរខ្លឹមសារលម្អិតដែលត្រូវបង្ហាញជូនបុគ្គលិកទាំងអស់..."
                className="w-full px-3 py-2 rounded-xl border border-red-300 bg-white text-xs"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white font-bold text-xs"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'កំពុងប្រកាស...' : 'ផ្សាយប្រកាសព័ត៌មាន (ALL)'}</span>
              </button>
            </div>
          </form>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800">
              ប្រវត្តិសេចក្ដីប្រកាសសាធារណៈ ({toKhmerNum(announcements.length)})
            </div>
            {announcements.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-6">មិនទាន់មានសេចក្ដីប្រកាសទេ</div>
            ) : (
              announcements.map((a) => (
                <div
                  key={a.id}
                  className="bg-white border border-slate-200 rounded-xl p-3 text-xs space-y-1 flex items-start justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-red-900">{a.title}</div>
                    <p className="text-slate-600 whitespace-pre-wrap">{a.message}</p>
                    <div className="text-[10px] text-slate-400 font-mono-num">
                      {a.createdAt} {a.senderName ? `• ដោយ ${a.senderName}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(a.id)}
                    className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 shrink-0"
                    title="លុបប្រកាស"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ==================== ADMIN DIRECT INFO MODAL (Searchable Multi-Select Staff) ==================== */
interface AdminDirectInfoModalProps {
  open: boolean;
  onClose: () => void;
  user: UserSession;
  staffList: Employee[];
  onSent: () => void;
}

export function AdminDirectInfoModal({
  open,
  onClose,
  user,
  staffList,
  onSent,
}: AdminDirectInfoModalProps) {
  const { notify } = useUi();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) {
      setSearch('');
      setSelected([]);
      setTitle('');
      setMessage('');
    }
  }, [open]);

  if (!open) return null;

  const filtered = staffList.filter(
    (s) =>
      !search.trim() ||
      s.nameKh.toLowerCase().includes(search.toLowerCase()) ||
      (s.duty || '').toLowerCase().includes(search.toLowerCase())
  );

  const toggleName = (name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selected.length === 0) {
      notify('សូមជ្រើសរើសបុគ្គលិកយ៉ាងតិច ១ នាក់!', 'warning');
      return;
    }
    if (!title.trim() || !message.trim()) {
      notify('សូមបំពេញចំណងជើង និងខ្លឹមសារព័ត៌មាន!', 'warning');
      return;
    }
    setSending(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/notifications/broadcast', {
        targets: selected,
        title: title.trim(),
        message: message.trim(),
        isAnnouncement: false,
        senderName: user.nameKh,
        type: 'INFO',
      });
      if (res.success) {
        notify(res.message, 'success');
        onSent();
        onClose();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6">
      <div className="bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden pb-safe sm:pb-0">
        <div className="bg-sky-800 text-white px-4 sm:px-5 py-3 flex items-center justify-between gap-2 shrink-0">
          <div className="font-bold text-xs sm:text-sm flex items-center gap-2 min-w-0">
            <Mail className="w-4 h-4 shrink-0" />
            <span className="truncate">✉️ ផ្ដល់ព័ត៌មានផ្ទាល់ទៅកាន់បុគ្គលិក</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="បិទ"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSend} className="p-4 overflow-y-auto space-y-3 text-xs">
          <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800">
                ជ្រើសរើសអ្នកទទួល ({toKhmerNum(selected.length)} នាក់)
              </span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelected(filtered.map((s) => s.nameKh))}
                  className="px-2 py-1 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-bold text-[11px]"
                >
                  ជ្រើសទាំងអស់
                </button>
                <button
                  type="button"
                  onClick={() => setSelected([])}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-[11px]"
                >
                  សម្អាត
                </button>
              </div>
            </div>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ស្វែងរកឈ្មោះបុគ្គលិក ឬតួនាទី..."
              className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            />

            <div className="max-h-44 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
              {filtered.map((s) => {
                const checked = selected.includes(s.nameKh);
                return (
                  <label
                    key={s.id || s.nameKh}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                      checked
                        ? 'bg-sky-50 border-sky-300 text-sky-950 font-bold'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleName(s.nameKh)}
                      className="w-3.5 h-3.5 rounded text-sky-700"
                    />
                    <span className="truncate">{s.nameKh}</span>
                    {s.duty && <span className="text-[10px] text-slate-400 truncate ml-auto">{s.duty}</span>}
                  </label>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">ចំណងជើងព័ត៌មាន *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ឧ. ការណែនាំភារកិច្ចបន្ទាន់..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">ខ្លឹមសារព័ត៌មាន *</label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="សរសេរខ្លឹមសារផ្ញើជូនបុគ្គលិកដែលបានជ្រើស..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-700"
            >
              បិទ
            </button>
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{sending ? 'កំពុងផ្ញើ...' : `ផ្ញើជូន (${toKhmerNum(selected.length)} នាក់)`}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
