import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  User,
  LogIn,
  MapPin,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Megaphone,
  ChevronDown,
  ChevronUp,
  Plane,
  Calendar,
  Moon,
  Sun,
  Fingerprint,
  ScanFace,
  Loader2,
  X,
} from 'lucide-react';
import { startAuthentication } from '@simplewebauthn/browser';
import type {
  AppSettings,
  BiometricKind,
  Employee,
  MissionRecord,
  NotificationItem,
  OrgInfo,
  WeeklyActivityItem,
} from '../types';
import { apiGet, apiPost, setApiSessionToken } from '../utils/api';
import {
  detectMobilePlatform,
  getDeviceBiometricForUser,
  getDevicePasskeyUserNames,
  getRememberedBiometricUser,
  isPlatformBiometricSupported,
  recordDeviceFaceEnrollment,
  recordDevicePasskeyEnrollment,
  syncDevicePublicStatus,
  translateWebAuthnErrorKh,
} from '../utils/biometricClient';
import { BiometricFaceCameraModal } from './BiometricFaceCameraModal';
import {
  getCambodiaNowParts,
  getDeviceSummary,
  haversineMeters,
  KH_DAYS,
  KH_MONTHS,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { useTheme } from '../utils/theme';
import { PWAInstallButton } from './PwaControls';

interface LoginViewProps {
  orgInfo: OrgInfo;
  settings: AppSettings;
  staffList: Employee[];
  publicAnnouncements: NotificationItem[];
  activeMissions?: MissionRecord[];
  weeklyActivities?: WeeklyActivityItem[];
  weeklyRange?: { start: string; end: string } | null;
  todayHoliday?: string;
  gps: { lat: number | null; lon: number | null; distIn?: number | null };
  onRefreshGps: () => void;
  onLoginSuccess: (user: any, authToken?: string) => void;
}

function toMins(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00')
    .split(':')
    .map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

export function LoginView({
  orgInfo,
  settings,
  staffList,
  publicAnnouncements,
  activeMissions = [],
  weeklyActivities = [],
  weeklyRange = null,
  todayHoliday = '',
  gps,
  onRefreshGps,
  onLoginSuccess,
}: LoginViewProps) {
  const { notify } = useUi();
  const { isDark, toggleTheme } = useTheme();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [faceChallengeBusy, setFaceChallengeBusy] = useState(false);
  const [faceModalOpen, setFaceModalOpen] = useState(false);
  const [faceVerifyBusy, setFaceVerifyBusy] = useState(false);
  const [faceError, setFaceError] = useState('');
  const [faceChallenge, setFaceChallenge] = useState<{
    challengeId: string;
    posePrompt: string;
  } | null>(null);
  const [publicBioStatus, setPublicBioStatus] = useState<{
    hasPasskeys: boolean;
    passkeyCount: number;
    hasFaceEnrolled: boolean;
    preferredKind: BiometricKind | null;
  }>({ hasPasskeys: false, passkeyCount: 0, hasFaceEnrolled: false, preferredKind: null });
  const [quickBioPromptOpen, setQuickBioPromptOpen] = useState(false);
  const [platformBioAvailable, setPlatformBioAvailable] = useState(false);
  const [showStatusDetails, setShowStatusDetails] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());

  const autoPromptedUserRef = useRef<string>('');
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const platformBioPromiseRef = useRef<Promise<boolean> | null>(null);
  const prefetchedAuthMapRef = useRef<
    Map<
      string,
      {
        options: any;
        challengeId: string;
        fetchedAt: number;
      }
    >
  >(new Map());
  const prefetchInFlightKeysRef = useRef<Set<string>>(new Set());

  const mobilePlat = useMemo(() => detectMobilePlatform(), []);

  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const prefetchPasskeyLoginOptions = useCallback(
    async (targetUser: string) => {
      const clean = targetUser.trim();
      const key = clean.toLowerCase();
      if (!key || mobilePlat.isEmbeddedIframe) return;
      const existing = prefetchedAuthMapRef.current.get(key);
      if (existing && Date.now() - existing.fetchedAt < 3 * 60 * 1000) {
        return;
      }
      if (prefetchInFlightKeysRef.current.has(key)) return;
      prefetchInFlightKeysRef.current.add(key);
      try {
        const optRes = await apiPost<{
          success: boolean;
          options?: any;
          challengeId?: string;
        }>('/api/auth/biometric/login/options', { username: clean });
        if (optRes.success && optRes.options && optRes.challengeId) {
          prefetchedAuthMapRef.current.set(key, {
            options: optRes.options,
            challengeId: optRes.challengeId,
            fetchedAt: Date.now(),
          });
        }
      } catch {
        // silent background prefetch
      } finally {
        prefetchInFlightKeysRef.current.delete(key);
      }
    },
    [mobilePlat.isEmbeddedIframe]
  );

  useEffect(() => {
    const p = isPlatformBiometricSupported();
    platformBioPromiseRef.current = p;
    void p.then((supported) => {
      setPlatformBioAvailable(supported);
      if (!supported || mobilePlat.isEmbeddedIframe) return;
      const candidates = Array.from(
        new Set([...getDevicePasskeyUserNames(), getRememberedBiometricUser()].filter(Boolean))
      ).slice(0, 4);
      for (const name of candidates) {
        void prefetchPasskeyLoginOptions(name);
      }
    });
  }, [mobilePlat.isEmbeddedIframe, prefetchPasskeyLoginOptions]);

  useEffect(() => {
    const clean = username.trim();
    if (!clean) {
      setPublicBioStatus({
        hasPasskeys: false,
        passkeyCount: 0,
        hasFaceEnrolled: false,
        preferredKind: null,
      });
      setQuickBioPromptOpen(false);
      autoPromptedUserRef.current = '';
      return;
    }
    const normClean = clean.toLowerCase();
    let active = true;
    const timer = setTimeout(() => {
      apiGet<{
        success: boolean;
        hasPasskeys?: boolean;
        passkeyCount?: number;
        hasFaceEnrolled?: boolean;
        passkeyIdHashes?: string[];
        preferredKind?: BiometricKind | null;
      }>(`/api/auth/biometric/public-status?username=${encodeURIComponent(clean)}`)
        .then(async (res) => {
          if (!active || !res.success) return;
          const nextStatus = {
            hasPasskeys: Boolean(res.hasPasskeys),
            passkeyCount: Number(res.passkeyCount || 0),
            hasFaceEnrolled: Boolean(res.hasFaceEnrolled),
            preferredKind: res.preferredKind ?? null,
          };
          setPublicBioStatus(nextStatus);
          syncDevicePublicStatus(clean, res);

          const hasPlatformBio = await (platformBioPromiseRef.current ?? isPlatformBiometricSupported());
          if (!active) return;

          if (nextStatus.hasPasskeys && hasPlatformBio && !mobilePlat.isEmbeddedIframe) {
            void prefetchPasskeyLoginOptions(clean);
          }

          const devBio = getDeviceBiometricForUser(clean);
          const iosBuiltInFaceReady =
            mobilePlat.isIOS &&
            !mobilePlat.isEmbeddedIframe &&
            hasPlatformBio &&
            nextStatus.hasPasskeys;

          if (
            (devBio.hasAnyOnDevice || iosBuiltInFaceReady) &&
            autoPromptedUserRef.current !== normClean &&
            !faceModalOpen &&
            !passkeyBusy &&
            !loading
          ) {
            autoPromptedUserRef.current = normClean;
            const hasPass =
              (devBio.hasPasskeyOnDevice && nextStatus.hasPasskeys) || iosBuiltInFaceReady;
            const hasFace = devBio.hasFaceOnDevice && nextStatus.hasFaceEnrolled;
            if (hasPass || hasFace) {
              if (!hasPass && hasFace) {
                void handleStartFaceLogin(clean);
              } else {
                setQuickBioPromptOpen(true);
              }
            }
          }
        })
        .catch(() => {});
    }, 130);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  // Only show non-Admin staff members in the selection list (Admin is hidden and must be typed manually)
  const visibleStaffList = useMemo(
    () => staffList.filter((e) => (e.nameKh || '').trim().toLowerCase() !== 'admin'),
    [staffList]
  );

  const filteredStaffList = useMemo(() => {
    const q = username.trim().toLowerCase();
    if (!q) return visibleStaffList;
    // Never suggest anything when typing "admin"
    if ('admin'.startsWith(q) || q === 'admin') return [];
    return visibleStaffList.filter((emp) => {
      const name = (emp.nameKh || '').toLowerCase();
      const duty = (emp.duty || '').toLowerCase();
      return name.includes(q) || duty.includes(q);
    });
  }, [visibleStaffList, username]);

  const groupedFilteredStaff = useMemo(() => {
    const map = new Map<string, Employee[]>();
    filteredStaffList.forEach((emp) => {
      const role = (emp.duty || '').trim() || 'បុគ្គលិក';
      const arr = map.get(role) || [];
      arr.push(emp);
      map.set(role, arr);
    });
    const priority = (r: string) => {
      if (r === 'នាយក' || r.includes('នាយកសាលា')) return 1;
      if (r.includes('នាយករង')) return 2;
      if (r.includes('លេខា') || r.includes('រដ្ឋបាល') || r.includes('គណនេយ្យ')) return 3;
      if (r.includes('ប្រធាន')) return 4;
      if (r.includes('បណ្ណារក្ស')) return 5;
      if (r.includes('គ្រូ')) return 6;
      return 7;
    };
    return Array.from(map.entries())
      .sort(([a], [b]) => priority(a) - priority(b) || a.localeCompare(b))
      .map(([role, members]) => ({ role, members }));
  }, [filteredStaffList]);

  const selectedEmp = useMemo(
    () => visibleStaffList.find((e) => e.nameKh === username.trim()) || null,
    [visibleStaffList, username]
  );

  const distIn = useMemo(() => {
    if (gps.lat === null || gps.lon === null) return null;
    return Math.round(haversineMeters(gps.lat, gps.lon, settings.latIn, settings.lonIn));
  }, [gps.lat, gps.lon, settings.latIn, settings.lonIn]);

  const khClock = getCambodiaNowParts(clock);
  const todayYMD = khClock.ymd;
  const dowKey = String(khClock.weekday);
  const empDayRule =
    selectedEmp?.dailySchedules?.[dowKey] || settings.globalDailySchedules?.[dowKey];
  const mIn = empDayRule?.morningIn || selectedEmp?.morningIn || '07:00';
  const mOut = empDayRule?.morningOut || selectedEmp?.morningOut || '11:30';
  const aIn = empDayRule?.afternoonIn || selectedEmp?.afternoonIn || '13:30';
  const aOut = empDayRule?.afternoonOut || selectedEmp?.afternoonOut || '17:00';

  const nowMins = khClock.mins;
  const inAllowedTime =
    nowMins >= toMins(settings.allowedStart || '06:30') &&
    nowMins <= toMins(settings.allowedEnd || '17:30');
  const empOffToday = Boolean(
    empDayRule?.isOff ||
      (selectedEmp?.offDates || '')
        .split(',')
        .map((s) => s.trim())
        .includes(todayYMD)
  );

  const checks = [
    {
      ok: !settings.isSystemDenied && !selectedEmp?.isDenied,
      label: settings.isSystemDenied
        ? 'ប្រព័ន្ធចុះវត្តមានកំពុងបិទ'
        : selectedEmp?.isDenied
        ? 'គណនីនេះត្រូវបានបិទ'
        : 'ប្រព័ន្ធកំពុងបើកដំណើរការ',
    },
    {
      ok: distIn !== null && distIn <= (settings.maxDistIn || 150),
      label:
        distIn !== null
          ? distIn <= (settings.maxDistIn || 150)
            ? `GPS ក្នុងរង្វង់ (${toKhmerNum(distIn)}m / ${toKhmerNum(settings.maxDistIn)}m)`
            : `GPS ក្រៅរង្វង់ (${toKhmerNum(distIn)}m / ${toKhmerNum(settings.maxDistIn)}m)`
          : 'មិនទាន់ចាប់បានទីតាំង GPS',
    },
    {
      ok: settings.enforceTimeWindow === false || inAllowedTime,
      label: `ម៉ោងអនុញ្ញាត ${settings.allowedStart} - ${settings.allowedEnd}`,
    },
    {
      ok: !todayHoliday && !empOffToday,
      label: todayHoliday
        ? `ថ្ងៃបុណ្យជាតិ (${todayHoliday})`
        : empOffToday
        ? 'ថ្ងៃឈប់តាមកាលវិភាគ'
        : `កាលវិភាគ៖ ព្រឹក ${mIn}-${mOut} · រសៀល ${aIn}-${aOut}`,
    },
  ];

  const hh = String(khClock.hour).padStart(2, '0');
  const mm = String(khClock.minute).padStart(2, '0');
  const ss = String(khClock.second).padStart(2, '0');
  const dayLabel = `ថ្ងៃ${KH_DAYS[khClock.weekday]} ទី${toKhmerNum(String(khClock.day).padStart(2, '0'))} ខែ${KH_MONTHS[khClock.month - 1]} ${toKhmerNum(khClock.year)}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      notify('សូមជ្រើសរើស ឬវាយឈ្មោះគណនីរបស់អ្នកជាមុនសិន!', 'warning');
      return;
    }
    if (!password.trim()) {
      notify('សូមបញ្ចូលលេខសម្ងាត់!', 'warning');
      return;
    }
    setLoading(true);
    try {
      const { deviceInfo, screenSize } = getDeviceSummary();
      const res = await apiPost<{
        success: boolean;
        user?: any;
        authToken?: string;
        message?: string;
      }>('/api/login', {
        username: username.trim(),
        password: password.trim(),
        deviceInfo,
        screenSize,
        lat: gps.lat,
        lon: gps.lon,
      });
      if (!res.success || !res.user) {
        notify(res.message || 'ចូលប្រព័ន្ធមិនជោគជ័យ!', 'error');
        return;
      }
      if (res.authToken) setApiSessionToken(res.authToken);
      notify(`សូមស្វាគមន៍ ${res.user.nameKh}!`, 'success');
      onLoginSuccess(res.user, res.authToken);
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការចូលប្រព័ន្ធ!', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async (
    targetUsername?: string,
    opts?: { silentGestureExpiredOnAuto?: boolean }
  ) => {
    if (passkeyBusy || loading) return;
    const targetName = (targetUsername !== undefined ? targetUsername : username).trim();
    const targetKey = targetName.toLowerCase();
    const cached = prefetchedAuthMapRef.current.get(targetKey);
    const hasFreshCache = Boolean(
      cached &&
        cached.options &&
        cached.challengeId &&
        Date.now() - cached.fetchedAt < 4 * 60 * 1000
    );
    if (hasFreshCache) {
      prefetchedAuthMapRef.current.delete(targetKey);
    }

    setPasskeyBusy(true);
    try {
      let optionsToUse = hasFreshCache ? cached?.options : undefined;
      let challengeIdToUse = hasFreshCache ? cached?.challengeId : undefined;

      if (!optionsToUse || !challengeIdToUse) {
        const optRes = await apiPost<{
          success: boolean;
          options?: any;
          challengeId?: string;
          message?: string;
        }>('/api/auth/biometric/login/options', {
          username: targetName,
        });
        if (!optRes.success || !optRes.options || !optRes.challengeId) {
          if (targetName) {
            syncDevicePublicStatus(targetName, { hasPasskeys: false });
          }
          notify(optRes.message || 'មិនអាចចាប់ផ្ដើមការស្កែនក្រយៅដៃ ឬ Face ID បានទេ!', 'warning');
          return;
        }
        optionsToUse = optRes.options;
        challengeIdToUse = optRes.challengeId;
      }

      const authResp = await startAuthentication({ optionsJSON: optionsToUse });
      const { deviceInfo, screenSize } = getDeviceSummary();
      const verifyRes = await apiPost<{
        success: boolean;
        user?: any;
        authToken?: string;
        biometricKind?: BiometricKind;
        message?: string;
      }>('/api/auth/biometric/login/verify', {
        challengeId: challengeIdToUse,
        response: authResp,
        deviceInfo,
        screenSize,
        lat: gps.lat,
        lon: gps.lon,
      });
      if (!verifyRes.success || !verifyRes.user) {
        notify(verifyRes.message || 'ការផ្ទៀងផ្ទាត់ក្រយៅដៃ/Face ID មិនជោគជ័យ!', 'error');
        return;
      }
      await recordDevicePasskeyEnrollment(
        verifyRes.user.nameKh,
        authResp.id,
        verifyRes.biometricKind || publicBioStatus.preferredKind || (mobilePlat.isIOS ? 'face' : 'fingerprint')
      );
      setQuickBioPromptOpen(false);
      if (verifyRes.authToken) setApiSessionToken(verifyRes.authToken);
      notify(`សូមស្វាគមន៍ ${verifyRes.user.nameKh}!`, 'success');
      onLoginSuccess(verifyRes.user, verifyRes.authToken);
    } catch (err: any) {
      const suppressAutoGestureWarning =
        Boolean(opts?.silentGestureExpiredOnAuto) &&
        !hasFreshCache &&
        String(err?.name || '') === 'NotAllowedError';
      if (!suppressAutoGestureWarning) {
        notify(translateWebAuthnErrorKh(err, 'login'), 'error');
      }
      if (targetName && !mobilePlat.isEmbeddedIframe) {
        void prefetchPasskeyLoginOptions(targetName);
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleStartFaceLogin = async (targetUsername?: string) => {
    const targetName = (targetUsername !== undefined ? targetUsername : username).trim();
    if (!targetName) {
      notify('សូមជ្រើសរើស ឬវាយឈ្មោះគណនីជាមុនសិន មុននឹងស្កែនទម្រង់មុខ!', 'warning');
      return;
    }
    if (faceChallengeBusy || loading) return;
    setFaceChallengeBusy(true);
    setFaceError('');
    try {
      const res = await apiPost<{
        success: boolean;
        challengeId?: string;
        posePrompt?: string;
        message?: string;
      }>('/api/auth/face/challenge', { username: targetName });
      if (!res.success || !res.challengeId || !res.posePrompt) {
        syncDevicePublicStatus(targetName, { hasFaceEnrolled: false });
        notify(res.message || 'មិនអាចចាប់ផ្ដើមការស្កែនទម្រង់មុខបានទេ!', 'warning');
        return;
      }
      setQuickBioPromptOpen(false);
      setFaceChallenge({
        challengeId: res.challengeId,
        posePrompt: res.posePrompt,
      });
      setFaceModalOpen(true);
    } catch (err: any) {
      notify(err?.message || 'មិនអាចចាប់ផ្ដើមការស្កែនទម្រង់មុខបានទេ!', 'error');
    } finally {
      setFaceChallengeBusy(false);
    }
  };

  const handleSelectStaffAccount = (empName: string) => {
    const clean = empName.trim();
    setUsername(clean);
    setDropdownOpen(false);

    const devBio = getDeviceBiometricForUser(clean);
    if (!devBio.hasAnyOnDevice) return;

    autoPromptedUserRef.current = clean.toLowerCase();

    if (devBio.hasPasskeyOnDevice && !mobilePlat.isEmbeddedIframe) {
      setQuickBioPromptOpen(true);
      void handlePasskeyLogin(clean, { silentGestureExpiredOnAuto: true });
    } else if (devBio.hasFaceOnDevice) {
      void handleStartFaceLogin(clean);
    } else {
      setQuickBioPromptOpen(true);
    }
  };

  const handleUsePasswordFallback = () => {
    setQuickBioPromptOpen(false);
    setFaceModalOpen(false);
    setFaceError('');
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 60);
  };

  const handleFaceCapturedLogin = async (liveImageDataUrl: string) => {
    if (!faceChallenge) return;
    const targetName = username.trim();
    setFaceVerifyBusy(true);
    setFaceError('');
    try {
      const { deviceInfo, screenSize } = getDeviceSummary();
      const res = await apiPost<{
        success: boolean;
        user?: any;
        authToken?: string;
        message?: string;
      }>('/api/auth/face/login/verify', {
        challengeId: faceChallenge.challengeId,
        username: targetName,
        liveImageDataUrl,
        deviceInfo,
        screenSize,
        lat: gps.lat,
        lon: gps.lon,
      });
      if (!res.success || !res.user) {
        setFaceError(res.message || 'ការផ្ទៀងផ្ទាត់ទម្រង់មុខមិនជោគជ័យ!');
        // Request a fresh one-time challenge automatically so the user can retry cleanly
        const retry = await apiPost<{
          success: boolean;
          challengeId?: string;
          posePrompt?: string;
        }>('/api/auth/face/challenge', { username: targetName }).catch(() => null);
        if (retry?.success && retry.challengeId && retry.posePrompt) {
          setFaceChallenge({
            challengeId: retry.challengeId,
            posePrompt: retry.posePrompt,
          });
        }
        return;
      }
      recordDeviceFaceEnrollment(res.user.nameKh, true);
      if (res.authToken) setApiSessionToken(res.authToken);
      setFaceModalOpen(false);
      notify(`សូមស្វាគមន៍ ${res.user.nameKh}!`, 'success');
      onLoginSuccess(res.user, res.authToken);
    } catch (err: any) {
      setFaceError(err?.message || 'មានបញ្ហាក្នុងការផ្ទៀងផ្ទាត់ទម្រង់មុខ!');
    } finally {
      setFaceVerifyBusy(false);
    }
  };

  const hasAnnouncements = publicAnnouncements.length > 0;
  const hasActiveMissions = activeMissions.length > 0;
  const hasWeeklyActivities = weeklyActivities.length > 0;
  const hasSideBoard = hasAnnouncements || hasActiveMissions || hasWeeklyActivities;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-4 md:p-8 relative">
      {/* Top-right Dark Mode & PWA Install bar */}
      <div className="flex items-center justify-end gap-2 max-w-5xl w-full mx-auto pb-2">
        <PWAInstallButton compact />
        <button
          type="button"
          onClick={toggleTheme}
          title={isDark ? 'ប្ដូរទៅពន្លឺ (Light Mode)' : 'ប្ដូរទៅងងឹត (Dark Mode)'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-100 shadow-xs transition-colors"
        >
          {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
          <span>{isDark ? 'ពន្លឺ (Light)' : 'ងងឹត (Dark)'}</span>
        </button>
      </div>

      <div className={`w-full mx-auto my-auto space-y-5 ${hasSideBoard ? 'max-w-5xl' : 'max-w-md'}`}>
        {/* Clean School Header */}
        <div className="text-center space-y-1.5">
          <div className="w-12 h-12 rounded-2xl bg-blue-800 text-white flex items-center justify-center mx-auto shadow-sm">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="font-muol text-lg sm:text-xl text-slate-900">{orgInfo.orgName}</h1>
          <div className="text-xs text-slate-500 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5">
            <span>{orgInfo.district} · {orgInfo.province}</span>
            <span aria-hidden="true">·</span>
            <span>{dayLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num font-bold text-slate-700">
              {hh}:{mm}:{ss}
            </span>
          </div>
        </div>

        <div className={hasSideBoard ? 'grid grid-cols-1 lg:grid-cols-12 gap-5 items-start' : ''}>
          {/* Main Login Card */}
          <div className={hasSideBoard ? 'lg:col-span-5 space-y-3' : 'space-y-3'}>
            <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">ចូលប្រើប្រាស់ប្រព័ន្ធ</span>
                {settings.isSystemDenied && (
                  <span className="text-[11px] font-bold text-red-700">បិទវត្តមានបណ្ដោះអាសន្ន</span>
                )}
              </div>

              <form onSubmit={handleSubmit} className="p-5 space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    ឈ្មោះគណនីបុគ្គលិក
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                    <input
                      type="text"
                      value={username}
                      onFocus={() => setDropdownOpen(true)}
                      onBlur={() => setTimeout(() => setDropdownOpen(false), 160)}
                      onChange={(e) => {
                        setUsername(e.target.value);
                        setDropdownOpen(true);
                      }}
                      placeholder="ជ្រើសរើស ឬវាយឈ្មោះគណនីរបស់អ្នក..."
                      autoComplete="username"
                      className="w-full min-h-[46px] pl-9 pr-16 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    {username && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setUsername('');
                          setDropdownOpen(true);
                        }}
                        aria-label="សម្អាតឈ្មោះគណនី"
                        className="absolute right-9 top-1/2 -translate-y-1/2 min-w-[30px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setDropdownOpen((prev) => !prev);
                      }}
                      aria-label="បើកបញ្ជីឈ្មោះគណនី"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[38px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                    >
                      {dropdownOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {dropdownOpen && groupedFilteredStaff.length > 0 && (
                      <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                        {groupedFilteredStaff.map((grp) => (
                          <div key={grp.role}>
                            <div className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs px-3 py-1 text-[11px] font-extrabold text-slate-600 border-y border-slate-200/80 flex items-center justify-between">
                              <span>{grp.role}</span>
                              <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                                {toKhmerNum(grp.members.length)} នាក់
                              </span>
                            </div>
                            <div className="divide-y divide-slate-100">
                              {grp.members.map((emp) => {
                                const isSelected = emp.nameKh === username.trim();
                                const devBio = getDeviceBiometricForUser(emp.nameKh);
                                return (
                                  <button
                                    key={emp.id || emp.nameKh}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                    }}
                                    onClick={() => handleSelectStaffAccount(emp.nameKh)}
                                    className={`w-full text-left px-3.5 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
                                      isSelected
                                        ? 'bg-blue-50 text-blue-800 font-bold'
                                        : 'text-slate-800 hover:bg-slate-50'
                                    }`}
                                  >
                                    <span className="truncate font-medium flex items-center gap-1.5 min-w-0">
                                      <span className="truncate">{emp.nameKh}</span>
                                      {devBio.hasPasskeyOnDevice &&
                                        (devBio.preferredKind === 'face' ? (
                                          <ScanFace
                                            className="w-3.5 h-3.5 text-blue-700 shrink-0"
                                            aria-label="បានកំណត់ Face ID លើឧបករណ៍នេះ"
                                          />
                                        ) : (
                                          <Fingerprint
                                            className="w-3.5 h-3.5 text-blue-700 shrink-0"
                                            aria-label="បានកំណត់ក្រយៅដៃលើឧបករណ៍នេះ"
                                          />
                                        ))}
                                      {devBio.hasFaceOnDevice && (
                                        <ScanFace
                                          className="w-3.5 h-3.5 text-emerald-700 shrink-0"
                                          aria-label="បានកំណត់ទម្រង់មុខលើឧបករណ៍នេះ"
                                        />
                                      )}
                                    </span>
                                    <span className="text-[11px] text-slate-500 shrink-0">
                                      {emp.subject || emp.homeroomClass || grp.role}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {username.trim() &&
                    (getDeviceBiometricForUser(username.trim()).hasAnyOnDevice ||
                      publicBioStatus.hasPasskeys ||
                      publicBioStatus.hasFaceEnrolled) && (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <p className="text-[11px] font-medium text-emerald-700 tabular-nums">
                          ជីវមាត្រសកម្ម៖{' '}
                          {publicBioStatus.hasPasskeys
                            ? mobilePlat.isIOS
                              ? `Face ID / Touch ID (${toKhmerNum(publicBioStatus.passkeyCount)})`
                              : `ក្រយៅដៃ / Passkey (${toKhmerNum(publicBioStatus.passkeyCount)})`
                            : ''}
                          {publicBioStatus.hasPasskeys && publicBioStatus.hasFaceEnrolled ? ' · ' : ''}
                          {publicBioStatus.hasFaceEnrolled ? 'ស្កែនផ្ទៃមុខ' : ''}
                        </p>
                        {(getDeviceBiometricForUser(username.trim()).hasAnyOnDevice ||
                          (mobilePlat.isIOS &&
                            !mobilePlat.isEmbeddedIframe &&
                            platformBioAvailable &&
                            publicBioStatus.hasPasskeys)) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (publicBioStatus.hasPasskeys && !mobilePlat.isEmbeddedIframe) {
                                void prefetchPasskeyLoginOptions(username.trim());
                              }
                              setQuickBioPromptOpen(true);
                            }}
                            className="text-[11px] font-bold text-blue-700 hover:text-blue-800 underline underline-offset-2 whitespace-nowrap shrink-0"
                          >
                            {mobilePlat.isIOS && publicBioStatus.hasPasskeys
                              ? 'ស្កែន Face ID'
                              : 'បើកផ្ទាំងស្កែន'}
                          </button>
                        )}
                      </div>
                    )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">លេខសម្ងាត់</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={passwordInputRef}
                      type={showPass ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="បញ្ចូលលេខសម្ងាត់..."
                      className="w-full min-h-[46px] pl-9 pr-12 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                      aria-label="Toggle password visibility"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || passkeyBusy || faceChallengeBusy}
                  className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'កំពុងផ្ទៀងផ្ទាត់...' : 'ចូលប្រើប្រាស់ប្រព័ន្ធ'}</span>
                </button>
              </form>
            </div>

            {/* Optional Collapsible GPS & Time Check */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowStatusDetails((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-600 hover:bg-slate-50 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <MapPin className="w-3.5 h-3.5 text-blue-700" />
                  <span>
                    {distIn !== null
                      ? `GPS (${toKhmerNum(distIn)}m / ${toKhmerNum(settings.maxDistIn)}m)`
                      : 'ពិនិត្យស្ថានភាព GPS និងម៉ោង'}
                  </span>
                </span>
                {showStatusDetails ? (
                  <ChevronUp className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {showStatusDetails && (
                <div className="px-4 pb-3.5 pt-2 border-t border-slate-100 space-y-2 text-xs">
                  <div className="space-y-1.5">
                    {checks.map((c, idx) => (
                      <div key={idx} className="flex items-center gap-2 text-slate-700">
                        {c.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                        )}
                        <span>{c.label}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={onRefreshGps}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-[11px]"
                  >
                    <MapPin className="w-3 h-3 text-blue-700" />
                    <span>ទាញ GPS ឡើងវិញ</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Side Board: Weekly Activity Plan + Active Missions + Public Announcements */}
          {hasSideBoard && (
            <div className="lg:col-span-7 space-y-4">
              {hasWeeklyActivities && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="font-bold text-slate-900 text-xs md:text-sm flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-teal-700 shrink-0" />
                      <span>ផែនការសកម្មភាពប្រចាំសប្ដាហ៍ ({toKhmerNum(weeklyActivities.length)})</span>
                    </div>
                    {weeklyRange && (
                      <span className="text-[11px] font-mono-num text-slate-500">
                        {weeklyRange.start} → {weeklyRange.end}
                      </span>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 pr-1">
                    {weeklyActivities.map((act) => {
                      const catLabel =
                        act.category === 'MISSION'
                          ? 'បេសកកម្ម'
                          : act.category === 'MEETING'
                          ? 'កិច្ចប្រជុំ'
                          : act.category === 'INSPECTION'
                          ? 'អធិការកិច្ច'
                          : act.category === 'HOLIDAY'
                          ? 'ថ្ងៃបុណ្យ/ឈប់សម្រាក'
                          : 'ព្រឹត្តិការណ៍';
                      const catCls =
                        act.category === 'MISSION'
                          ? 'bg-sky-100 text-sky-800 border-sky-200'
                          : act.category === 'MEETING'
                          ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                          : act.category === 'INSPECTION'
                          ? 'bg-amber-100 text-amber-800 border-amber-200'
                          : act.category === 'HOLIDAY'
                          ? 'bg-rose-100 text-rose-800 border-rose-200'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-200';
                      return (
                        <div key={act.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold shrink-0 ${catCls}`}
                              >
                                {catLabel}
                              </span>
                              <span className="font-bold text-slate-900 truncate">{act.title}</span>
                            </div>
                            <span className="text-[11px] font-mono-num text-slate-500 shrink-0">
                              {act.date}
                              {act.endDate && act.endDate !== act.date ? ` - ${act.endDate}` : ''}
                            </span>
                          </div>
                          {(act.subtitle || act.participants || act.timeLabel || act.location) && (
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600">
                              {act.subtitle && <span className="font-medium">{act.subtitle}</span>}
                              {act.participants && (
                                <span className="text-slate-500">អ្នកចូលរួម៖ {act.participants}</span>
                              )}
                              {act.timeLabel && (
                                <span className="font-mono-num text-slate-500">{act.timeLabel}</span>
                              )}
                              {act.location && (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <MapPin className="w-3 h-3" />
                                  {act.location}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {hasActiveMissions && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="font-bold text-slate-900 text-xs md:text-sm flex items-center gap-2">
                      <Plane className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>បេសកកម្មកំពុងអនុវត្ត និងខាងមុខ ({toKhmerNum(activeMissions.length)})</span>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 pr-1">
                    {activeMissions.slice(0, 12).map((ms) => {
                      const isOngoingToday = ms.fromDate <= todayYMD && ms.toDate >= todayYMD;
                      const isSameDay = ms.fromDate === ms.toDate;
                      return (
                        <div key={ms.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{ms.employee}</span>
                            <span
                              className={`text-[11px] font-semibold ${
                                isOngoingToday ? 'text-blue-700' : 'text-amber-700'
                              }`}
                            >
                              {isOngoingToday ? 'កំពុងបេសកកម្មថ្ងៃនេះ' : 'បេសកកម្មខាងមុខ'}
                            </span>
                          </div>
                          <p className="text-slate-700 leading-relaxed">{ms.missionName}</p>
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                            <span className="inline-flex items-center gap-1 font-mono-num">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              {isSameDay
                                ? `${ms.fromDate}${ms.sessionPeriod ? ` (${ms.sessionPeriod})` : ''}`
                                : `${ms.fromDate} - ${ms.toDate}`}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-slate-700">
                              {toKhmerNum(ms.days || 1)} ថ្ងៃ
                            </span>
                            {ms.location && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-slate-400" />
                                  {ms.location}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {hasAnnouncements && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="font-bold text-slate-900 text-xs md:text-sm flex items-center gap-2">
                      <Megaphone className="w-4 h-4 text-red-600 shrink-0" />
                      <span>សេចក្ដីប្រកាសព័ត៌មាន ({toKhmerNum(publicAnnouncements.length)})</span>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 pr-1">
                    {publicAnnouncements.slice(0, 8).map((ann) => (
                      <div key={ann.id} className="py-2.5 first:pt-0 last:pb-0 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">{ann.title}</span>
                          <span className="text-[11px] font-mono-num text-slate-400 shrink-0">
                            {ann.createdAt}
                          </span>
                        </div>
                        <p className="text-slate-600 whitespace-pre-wrap leading-relaxed">{ann.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Minimal Footer */}
      <footer className="max-w-4xl w-full mx-auto mt-6 pt-3 border-t border-slate-200/80 text-center text-[11px] text-slate-500">
        {orgInfo.orgName} · {orgInfo.parentOrg} · © {toKhmerNum(clock.getFullYear())}
      </footer>

      <BiometricFaceCameraModal
        open={faceModalOpen}
        mode="login"
        username={username.trim()}
        posePrompt={faceChallenge?.posePrompt}
        submitting={faceVerifyBusy}
        errorMessage={faceError}
        onClose={() => {
          if (!faceVerifyBusy) {
            setFaceModalOpen(false);
            setFaceError('');
          }
        }}
        onCaptured={handleFaceCapturedLogin}
        onUsePasswordFallback={handleUsePasswordFallback}
      />

      {/* Quick Biometric Sheet shown when selected account has biometric configured */}
      {quickBioPromptOpen &&
        username.trim() &&
        (() => {
          const devBio = getDeviceBiometricForUser(username.trim());
          const showPasskeyBtn = devBio.hasPasskeyOnDevice || publicBioStatus.hasPasskeys;
          const iosNativeFacePriority =
            mobilePlat.isIOS && !mobilePlat.isEmbeddedIframe && showPasskeyBtn;
          const showFaceBtn =
            (devBio.hasFaceOnDevice || publicBioStatus.hasFaceEnrolled) && !iosNativeFacePriority;
          if (!showPasskeyBtn && !showFaceBtn) return null;
          const effectiveKind =
            publicBioStatus.preferredKind ||
            devBio.preferredKind ||
            (mobilePlat.isIOS ? 'face' : 'fingerprint');
          return (
            <div
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
              onClick={() => {
                if (!passkeyBusy && !faceChallengeBusy) setQuickBioPromptOpen(false);
              }}
            >
              <div
                className="w-full sm:max-w-sm bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden pb-safe sm:pb-0 p-5 space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-2xl bg-blue-700 text-white flex items-center justify-center shrink-0">
                      {effectiveKind === 'face' || (!showPasskeyBtn && showFaceBtn) ? (
                        <ScanFace className="w-6 h-6" />
                      ) : (
                        <Fingerprint className="w-6 h-6" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {iosNativeFacePriority
                          ? 'ដោះសោចូលគណនីដោយ Face ID'
                          : 'ជ្រើសរើសវិធីចូលប្រព័ន្ធ'}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{username.trim()}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={passkeyBusy || faceChallengeBusy}
                    onClick={() => setQuickBioPromptOpen(false)}
                    aria-label="បិទ"
                    className="min-w-[36px] min-h-[36px] rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {iosNativeFacePriority
                    ? 'គណនីនេះបានភ្ជាប់ជាមួយ Face ID របស់ទូរស័ព្ទ iOS រួចហើយ។ ចុចប៊ូតុងខាងក្រោមដើម្បីស្កែនមុខដោះសោ ឬប្រើប្រាស់លេខកូដ៖'
                    : 'គណនីនេះបានកំណត់ការស្កែនជីវមាត្រលើឧបករណ៍នេះរួចហើយ។ សូមជ្រើសរើសវិធីស្កែន ឬប្រើប្រាស់លេខកូដ៖'}
                </p>

                <div className="space-y-2">
                  {showPasskeyBtn && (
                    <button
                      type="button"
                      disabled={passkeyBusy || faceChallengeBusy}
                      onClick={() => void handlePasskeyLogin(username.trim())}
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
                    >
                      {passkeyBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : mobilePlat.isIOS && effectiveKind !== 'fingerprint' ? (
                        <ScanFace className="w-4 h-4" />
                      ) : (
                        <Fingerprint className="w-4 h-4" />
                      )}
                      <span>
                        {mobilePlat.isIOS
                          ? effectiveKind === 'fingerprint'
                            ? 'ស្កែន Touch ID / Face ID ដើម្បីចូលគណនី'
                            : 'ស្កែនមុខ Face ID ដើម្បីចូលគណនី'
                          : 'ស្កែនក្រយៅដៃ / Passkey'}
                      </span>
                    </button>
                  )}

                  {showFaceBtn && (
                    <button
                      type="button"
                      disabled={passkeyBusy || faceChallengeBusy}
                      onClick={() => void handleStartFaceLogin(username.trim())}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all"
                    >
                      {faceChallengeBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ScanFace className="w-4 h-4" />
                      )}
                      <span>ស្កែនផ្ទៃមុខ (កាមេរ៉ា)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={passkeyBusy || faceChallengeBusy}
                    onClick={handleUsePasswordFallback}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Lock className="w-3.5 h-3.5 text-slate-500" />
                    <span>ប្រើប្រាស់លេខកូដ / លេខសម្ងាត់</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
