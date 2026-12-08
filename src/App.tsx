import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type {
  AppSettings,
  AttendanceRecord,
  DailyAdminSummary,
  Employee,
  LeaveRecord,
  LeaveSettings,
  LibraryRequest,
  MeetingRecord,
  MissionRecord,
  MonthlyPersonalSummary,
  NotificationItem,
  OperationAuditEntry,
  OrgInfo,
  ResourceRequest,
  StudentScopeStats,
  UserSession,
  WeeklyActivityItem,
} from './types';
import { apiGet, apiPost, setApiActorName, setApiSessionToken } from './utils/api';
import {
  getStoredAcademicYear,
  setStoredAcademicYear,
  toKhmerAcademicYear,
  type AcademicYear,
} from './utils/academicYear';
import {
  canUserApproveLeave,
  getDeviceSummary,
  haversineMeters,
  isThunLeabAccount,
  toKhmerNum,
} from './utils/khmer';
import { getGoogleAccessToken } from './utils/googleAuth';
import {
  addSheetTabsBatch,
  clearSheetRangesBatch,
  getSpreadsheetMeta,
  writeSheetRangesBatch,
} from './utils/googleSheetsApi';
import { UiProvider, useUi } from './components/UiFeedback';
import { LoginView } from './components/LoginView';
import {
  AttendanceSummaryStrip,
  UnifiedHeader,
  type WorkspaceTabDef,
} from './components/UnifiedHeader';
import { DesktopSidebar } from './components/DesktopSidebar';
import { MobileNavBar } from './components/MobileNavBar';
import { OfflineIndicator } from './components/PwaControls';
import { PersistentStateProvider } from './components/PersistentStateProvider';
import { usePersistedState } from './utils/persistentDraftStore';
import {
  registerAppServiceWorker,
  showLocalLockScreenNotification,
  syncExistingPushSubscription,
} from './utils/lockScreenNotifications';
import {
  AdminAnnouncementModal,
  AdminDirectInfoModal,
  AdminSettingsModal,
  NotificationsModal,
  QrScannerModal,
} from './components/HeaderModals';
import { AttendanceView } from './components/AttendanceView';
import { ScheduleView } from './components/ScheduleView';
import { WorkHoursView } from './components/WorkHoursView';
import { LeaveView } from './components/LeaveView';
import { MissionView } from './components/MissionView';
import { InforView } from './components/InforView';
import { HomeroomView } from './components/HomeroomView';
import { TechInspectView } from './components/TechInspectView';
import {
  ResourceRequestView,
  StaffReportView,
  SuggestionView,
} from './components/OperationsViews';
import {
  MeetingsAdminView,
  UsageTrackingView,
} from './components/AdminExtrasViews';
import { AttendanceReportView } from './components/AttendanceReportView';
import { MasterDataView } from './components/MasterDataView';
import { GoogleSheetsView } from './components/GoogleSheetsView';
import { GoogleSlidesView } from './components/GoogleSlidesView';
import { StudentQrPortalView } from './components/StudentQrPortalView';
import { StudentLibraryPortalView } from './components/StudentLibraryPortalView';
import { SecSchoolView } from './components/SecSchoolView';
import { ScholarshipView } from './components/ScholarshipView';
import { LibraryView } from './components/LibraryView';
import { StaffLibraryView } from './components/StaffLibraryView';
import { SchoolAnnouncementsCalendarView } from './components/SchoolAnnouncementsCalendarView';
import { StatePropertyView } from './components/StatePropertyView';
import { StatePropertyQrFormPortal, type PropQrFormId } from './components/StatePropertyQrFormPortal';
import { YouthCouncilView } from './components/YouthCouncilView';
import { CouncilMemberQrPortalView } from './components/CouncilMemberQrPortalView';
import { SchoolFinanceView } from './components/SchoolFinanceView';
import { TeacherInspectionRecordsPanel } from './components/TeacherInspectionRecordsPanel';
import { BiometricSecurityModal } from './components/BiometricSecurityModal';
import { AccountProfileSecurityModal } from './components/AccountProfileSecurityModal';
import {
  SYSTEM_FEATURE_CATALOG,
  canAccessSystemFeature,
  hasGrantedTab,
} from './utils/rolePermissions';

const WORKSPACE_TABS: WorkspaceTabDef[] = SYSTEM_FEATURE_CATALOG.map((f) => ({
  id: f.id,
  label: f.id === 'library' ? 'បណ្ណាល័យ' : f.label,
  superAdminOnly: f.accessMode === 'super_admin_only',
  permission: (u) => canAccessSystemFeature(u, f.id),
}));

const DEFAULT_ORG: OrgInfo = {
  province: 'ខេត្តសៀមរាប',
  parentOrg: 'ការិយាល័យអប់រំ យុវជន និងកីឡា',
  district: 'ស្រុកវ៉ារិន',
  orgName: 'វិទ្យាល័យ ស្រែណូយ',
  placeShort: 'ស្រែណូយ',
};

const DEFAULT_SETTINGS: AppSettings = {
  latIn: 13.6815,
  lonIn: 104.0412,
  maxDistIn: 150,
  latOut: 13.6815,
  lonOut: 104.0412,
  maxDistOut: 150,
  allowedStart: '06:30',
  morningInEnd: '11:30',
  afternoonAllowedStart: '12:30',
  afternoonInEnd: '17:00',
  allowedEnd: '17:30',
  requireQr: true,
  qrToken: 'SRAENOY-OFFICE-QR-V6',
  adminNames: 'យឹម សាអួន, ណៃ ទៀន, ធន់ លាប, សុខ បូរី',
  masterPass: '',
  allowEmpScheduleEdit: true,
  effectiveStartDate: '2026-11-16',
  enforceTimeWindow: true,
  lateGraceMinutes: 5,
  earlyOutGraceMinutes: 5,
  requireLiveGps: true,
  preventDuplicateShift: true,
  blockOnLeaveOrMission: true,
  minShiftDurationMinutes: 30,
  maxLateCheckInMinutes: 120,
  maxEarlyCheckOutMinutes: 15,
  orgInfo: DEFAULT_ORG,
};

function normalizeUserSession(raw: UserSession | null): UserSession | null {
  if (!raw) return null;
  if (isThunLeabAccount(raw.nameKh)) {
    return {
      ...raw,
      isAdmin: true,
      isApprover: true,
      isResourceApprover: true,
      canTechInspect: true,
      canInspect: true,
      canMeetings: true,
    };
  }
  return raw;
}

function MainShell() {
  const { notify, triggerIncomingAlert } = useUi();
  const [user, setUser] = useState<UserSession | null>(() => {
    try {
      // Ensure login never persists in localStorage across full app/browser close & CLEAR
      localStorage.removeItem('sraenoy_v6_user');
      const savedUserRaw = sessionStorage.getItem('sraenoy_v6_user');
      const savedToken = sessionStorage.getItem('sraenoy_v6_token') || '';
      if (savedUserRaw) {
        const parsed = normalizeUserSession(JSON.parse(savedUserRaw) as UserSession);
        if (parsed && parsed.nameKh) {
          if (savedToken) setApiSessionToken(savedToken);
          return parsed;
        }
      }
    } catch {
      // ignore storage access errors
    }
    return null;
  });
  const hadInitialSessionUserRef = useRef<boolean>(Boolean(user));
  const skipSessionRestoreRef = useRef<boolean>(Boolean(user));
  const [restoringSession, setRestoringSession] = useState<boolean>(() => !user);
  useEffect(() => {
    setApiActorName(user?.nameKh || '');
  }, [user?.nameKh]);
  const isValidWorkspaceTab = useCallback(
    (v: unknown): v is string =>
      typeof v === 'string' && WORKSPACE_TABS.some((t) => t.id === v),
    []
  );
  const [activeTab, setActiveTab] = usePersistedState<string>(
    user ? `active_tab:${user.nameKh}` : 'active_tab:guest',
    'attendance',
    {
      delayMs: 250,
      maxWaitMs: 2000,
      enabled: Boolean(user),
      validate: isValidWorkspaceTab,
    }
  );
  const [academicYear, setAcademicYear] = useState<AcademicYear>(() => getStoredAcademicYear());
  const [publicStudentCode, setPublicStudentCode] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = (params.get('student') || '').trim();
      if (q) return q;
      const m = window.location.pathname.match(/^\/student\/([^/]+)$/);
      return m ? decodeURIComponent(m[1]).trim() : '';
    } catch {
      return '';
    }
  });

  const openStudentQrPortal = useCallback((code: string) => {
    const clean = String(code || '').trim();
    if (!clean) return;
    setPublicStudentCode(clean);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('student', clean);
      window.history.pushState({}, '', url.pathname + url.search);
    } catch {
      // ignore history update failure
    }
  }, []);

  const exitStudentQrPortal = useCallback(() => {
    setPublicStudentCode('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('student');
      const nextPath = url.pathname.startsWith('/student/') ? '/' : url.pathname;
      window.history.replaceState({}, '', nextPath + (url.search || ''));
    } catch {
      // ignore history update failure
    }
  }, []);

  const [publicCouncilMemberCode, setPublicCouncilMemberCode] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('councilMember') || '').trim();
    } catch {
      return '';
    }
  });

  const openCouncilMemberQrPortal = useCallback((code: string) => {
    const clean = String(code || '').trim();
    if (!clean) return;
    setPublicCouncilMemberCode(clean);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('councilMember', clean);
      window.history.pushState({}, '', url.pathname + url.search);
    } catch {
      // ignore
    }
  }, []);

  const exitCouncilMemberQrPortal = useCallback(() => {
    setPublicCouncilMemberCode('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('councilMember');
      window.history.replaceState({}, '', url.pathname + (url.search || ''));
    } catch {
      // ignore
    }
  }, []);

  const [libraryPortalMode, setLibraryPortalMode] = useState<null | 'public' | 'preview'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const lib = (params.get('library') || '').trim().toLowerCase();
      if (lib === 'checkin' || window.location.pathname === '/library-checkin') {
        return 'public';
      }
      return null;
    } catch {
      return null;
    }
  });

  const openLibraryPreview = useCallback(() => {
    setLibraryPortalMode('preview');
  }, []);

  const exitLibraryPortal = useCallback(() => {
    setLibraryPortalMode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('library');
      url.searchParams.delete('token');
      const nextPath = url.pathname === '/library-checkin' ? '/' : url.pathname;
      window.history.replaceState({}, '', nextPath + (url.search || ''));
    } catch {
      // ignore history update failure
    }
  }, []);

  const parsePropQrFromUrl = useCallback((): null | {
    formId: PropQrFormId;
    token: string;
    preview: boolean;
  } => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawForm = (params.get('propform') || '').trim().toLowerCase();
      if (!rawForm) return null;
      const validIds: PropQrFormId[] = ['5', '6', '7', '8', '9'];
      const formId: PropQrFormId = validIds.includes(rawForm as PropQrFormId)
        ? (rawForm as PropQrFormId)
        : rawForm === 'all'
          ? '5'
          : '5';
      const token = (params.get('token') || '').trim();
      return { formId, token, preview: false };
    } catch {
      return null;
    }
  }, []);

  const [propQrPortal, setPropQrPortal] = useState<null | {
    formId: PropQrFormId;
    token: string;
    preview: boolean;
  }>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawForm = (params.get('propform') || '').trim().toLowerCase();
      if (!rawForm) return null;
      const validIds: PropQrFormId[] = ['5', '6', '7', '8', '9'];
      const formId: PropQrFormId = validIds.includes(rawForm as PropQrFormId)
        ? (rawForm as PropQrFormId)
        : '5';
      const token = (params.get('token') || '').trim();
      return { formId, token, preview: false };
    } catch {
      return null;
    }
  });

  const openPropQrPreview = useCallback((formId: PropQrFormId, token: string) => {
    setPropQrPortal({ formId, token, preview: true });
  }, []);

  const exitPropQrPortal = useCallback(() => {
    setPropQrPortal(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('propform');
      url.searchParams.delete('token');
      window.history.replaceState({}, '', url.pathname + (url.search || ''));
    } catch {
      // ignore history update failure
    }
  }, []);

  useEffect(() => {
    const onPop = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const lib = (params.get('library') || '').trim().toLowerCase();
        if (lib === 'checkin' || window.location.pathname === '/library-checkin') {
          setLibraryPortalMode('public');
        } else {
          setLibraryPortalMode(null);
        }
        setPropQrPortal(parsePropQrFromUrl());
        setPublicCouncilMemberCode((params.get('councilMember') || '').trim());
        const q = (params.get('student') || '').trim();
        if (q) {
          setPublicStudentCode(q);
          return;
        }
        const m = window.location.pathname.match(/^\/student\/([^/]+)$/);
        setPublicStudentCode(m ? decodeURIComponent(m[1]).trim() : '');
      } catch {
        setPublicStudentCode('');
        setPublicCouncilMemberCode('');
        setLibraryPortalMode(null);
        setPropQrPortal(null);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [parsePropQrFromUrl]);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [orgInfo, setOrgInfo] = useState<OrgInfo>(DEFAULT_ORG);
  const [staffList, setStaffList] = useState<Employee[]>([]);
  const [todayMeetings, setTodayMeetings] = useState<MeetingRecord[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRecord[]>([]);
  const [leaveSettings, setLeaveSettings] = useState<LeaveSettings>({
    maxAnnualDays: 18,
    approver1: 'យឹម សាអួន',
    approver2: 'ណៃ ទៀន',
    approver3: 'សុខ បូរី',
  });
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [activeMissions, setActiveMissions] = useState<MissionRecord[]>([]);
  const [requests, setRequests] = useState<ResourceRequest[]>([]);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [publicAnnouncements, setPublicAnnouncements] = useState<NotificationItem[]>([]);
  const [todayHoliday, setTodayHoliday] = useState<string>('');
  const [weeklyActivities, setWeeklyActivities] = useState<WeeklyActivityItem[]>([]);
  const [weeklyRange, setWeeklyRange] = useState<{ start: string; end: string } | null>(null);
  const [studentStats, setStudentStats] = useState<StudentScopeStats | null>(null);
  const [mySummary, setMySummary] = useState<MonthlyPersonalSummary | null>(null);
  const [adminSummary, setAdminSummary] = useState<DailyAdminSummary | null>(null);

  const [gps, setGps] = useState<{ lat: number | null; lon: number | null; distIn: number | null }>({
    lat: null,
    lon: null,
    distIn: null,
  });

  const [syncing, setSyncing] = useState(false);
  const [pendingArchiveOpsCount, setPendingArchiveOpsCount] = useState(0);
  const [recentPendingOps, setRecentPendingOps] = useState<OperationAuditEntry[]>([]);
  const silentSheetSyncInFlightRef = useRef(false);
  const [qrScanOpen, setQrScanOpen] = useState(false);
  const [qrPreset, setQrPreset] = useState<{
    session?: string;
    type?: 'ចូល' | 'ចេញ';
    empName?: string;
    initialToken?: string;
  } | null>(null);
  const [adminSettingsOpen, setAdminSettingsOpen] = useState(false);
  const [biometricSecurityOpen, setBiometricSecurityOpen] = useState(false);
  const [accountProfileOpen, setAccountProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [directInfoOpen, setDirectInfoOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [reportPreset, setReportPreset] = useState<{
    subTab: 'official' | 'filter';
    status: string;
    signal: number;
  }>({ subTab: 'official', status: 'ALL', signal: 0 });
  const [runtimeMapsKey, setRuntimeMapsKey] = useState('');
  const [libraryLibrarians, setLibraryLibrarians] = useState<string[]>([]);
  const [pendingLibraryRequests, setPendingLibraryRequests] = useState<LibraryRequest[]>([]);
  const [libraryViewMode, setLibraryViewMode] = useState<'librarian' | 'staff'>('librarian');
  const [moduleSubTabs, setModuleSubTabs] = useState<Record<string, string>>({});
  const [moduleSubTabSignals, setModuleSubTabSignals] = useState<Record<string, number>>({});

  const subTabChangeHandlers = useMemo(() => {
    const handlers: Record<string, (subId: string) => void> = {};
    for (const t of WORKSPACE_TABS) {
      handlers[t.id] = (subId: string) => {
        setModuleSubTabs((prev) => (prev[t.id] === subId ? prev : { ...prev, [t.id]: subId }));
      };
    }
    return handlers;
  }, []);

  const handleSelectMainTab = useCallback(
    (tabId: string) => {
      setModuleSubTabSignals((prev) => ({ ...prev, [tabId]: 0 }));
      setActiveTab(tabId);
    },
    [setActiveTab]
  );

  const handleSelectSidebarSubTab = useCallback(
    (tabId: string, subTabId: string) => {
      setModuleSubTabs((prev) => ({ ...prev, [tabId]: subTabId }));
      setModuleSubTabSignals((prev) => ({ ...prev, [tabId]: (prev[tabId] || 0) + 1 }));
      setActiveTab(tabId);
    },
    [setActiveTab]
  );

  const lastTrackedTabRef = useRef<string>('');
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const seenPendingRef = useRef<{ leaves: number; requests: number; library: number }>({
    leaves: 0,
    requests: 0,
    library: 0,
  });
  const notifBootstrappedRef = useRef(false);

  useEffect(() => {
    seenNotifIdsRef.current = new Set();
    seenPendingRef.current = { leaves: 0, requests: 0, library: 0 };
    notifBootstrappedRef.current = false;
  }, [user?.nameKh]);

  // Register Service Worker & listen for Lock Screen notification click messages
  useEffect(() => {
    registerAppServiceWorker();
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_NOTIFICATION') {
        setNotifOpen(true);
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMessage);
    };
  }, []);

  // Re-sync existing Web Push subscription with current logged-in user
  useEffect(() => {
    if (!user) return;
    syncExistingPushSubscription(user).catch(() => {});
  }, [user]);

  const refreshGps = useCallback(
    (silent = false) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGps({ lat: null, lon: null, distIn: null });
        if (!silent) {
          notify('⛔ ឧបករណ៍មិនគាំទ្រ GPS ទេ — មិនអាចចុះវត្តមានដោយគ្មាន GPS ផ្ទាល់បានឡើយ!', 'error');
        }
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          const distIn = Math.round(haversineMeters(lat, lon, settings.latIn, settings.lonIn));
          setGps({ lat, lon, distIn });
          if (!silent) {
            notify(`ចាប់ទីតាំង GPS ផ្ទាល់ជោគជ័យ (ចម្ងាយ ${distIn} m)`, 'success');
          }
        },
        () => {
          setGps({ lat: null, lon: null, distIn: null });
          if (!silent) {
            notify(
              '⛔ មិនអាចទាញ GPS ផ្ទាល់បាន — សូមបើក Location លើឧបករណ៍ ទើបអាចចុះវត្តមានបាន!',
              'error'
            );
          }
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    },
    [settings.latIn, settings.lonIn, notify]
  );

  useEffect(() => {
    if (gps.lat !== null && gps.lon !== null) {
      const d = Math.round(haversineMeters(gps.lat, gps.lon, settings.latIn, settings.lonIn));
      setGps((prev) => (prev.distIn === d ? prev : { ...prev, distIn: d }));
    }
  }, [settings.latIn, settings.lonIn, gps.lat, gps.lon]);

  // Initial Bootstrap
  const loadBootstrap = useCallback(async () => {
    const res = await apiGet<any>('/api/init');
    if (res.success) {
      setSettings(res.settings);
      setOrgInfo(res.orgInfo);
      setStaffList(res.staffList || []);
      setTodayMeetings(res.todayMeetings || []);
      if (Array.isArray(res.activeMissions)) setActiveMissions(res.activeMissions);
      if (res.leaveSettings) setLeaveSettings(res.leaveSettings);
      if (Array.isArray(res.holidays)) setHolidays(res.holidays);
      if (Array.isArray(res.publicAnnouncements)) setPublicAnnouncements(res.publicAnnouncements);
      if (Array.isArray(res.weeklyActivities)) setWeeklyActivities(res.weeklyActivities);
      if (res.weeklyRange) setWeeklyRange(res.weeklyRange);
      if (typeof res.todayHoliday === 'string') setTodayHoliday(res.todayHoliday);
      if (res.studentStats) setStudentStats(res.studentStats);
      if (typeof res.mapsApiKey === 'string' && res.mapsApiKey) {
        setRuntimeMapsKey(res.mapsApiKey);
      }
    }
  }, []);

  // Silent 5-second Auto-Refresh Sync (v6 Requirement)
  const syncAll = useCallback(async () => {
    if (!user) return;
    setSyncing(true);
    try {
      const [syncRes, lvRes, msRes, reqRes] = await Promise.all([
        apiGet<any>(
          `/api/sync?userName=${encodeURIComponent(user.nameKh)}&isAdmin=${user.isAdmin}`
        ),
        apiGet<{ success: boolean; leaves: LeaveRecord[] }>('/api/leaves'),
        apiGet<{ success: boolean; missions: MissionRecord[] }>('/api/missions'),
        apiGet<{ success: boolean; items: ResourceRequest[] }>('/api/requests'),
      ]);

      if (syncRes.success) {
        const nextSettings = syncRes.settings;
        setSettings((prev) =>
          JSON.stringify(prev) === JSON.stringify(nextSettings) ? prev : nextSettings
        );
        const nextOrg = syncRes.settings.orgInfo || DEFAULT_ORG;
        setOrgInfo((prev) => (JSON.stringify(prev) === JSON.stringify(nextOrg) ? prev : nextOrg));
        const syncedStaff: Employee[] = syncRes.staffList || [];
        setStaffList((prev) =>
          JSON.stringify(prev) === JSON.stringify(syncedStaff) ? prev : syncedStaff
        );
        const meMatch = syncedStaff.find(
          (e) =>
            (user.id && e.id === user.id) ||
            e.nameKh.trim().toLowerCase() === user.nameKh.trim().toLowerCase()
        );
        if (meMatch?.isDenied) {
          handleLogout();
          return;
        }
        const scope = syncRes.mySessionScope as
          | {
              homeroomClass?: string;
              assignedClasses?: string[];
              teachingClasses?: string[];
              additionalRoles?: string[];
              allowedTabs?: string[];
              isAdmin?: boolean;
              isApprover?: boolean;
              isResourceApprover?: boolean;
              canTechInspect?: boolean;
              canInspect?: boolean;
              canMeetings?: boolean;
            }
          | null
          | undefined;
        const nextPhoto = meMatch ? meMatch.photoUrl || '' : user.photoUrl || '';
        const nextHomeroomClass = scope ? scope.homeroomClass || '' : user.homeroomClass;
        const nextAssignedClasses = scope
          ? scope.assignedClasses || []
          : user.assignedClasses || [];
        const nextTeachingClasses = scope
          ? scope.teachingClasses || []
          : user.teachingClasses || [];
        const nextAdditionalRoles = scope
          ? scope.additionalRoles || []
          : user.additionalRoles || [];
        const nextAllowedTabs = scope ? scope.allowedTabs || [] : user.allowedTabs || [];
        const nextCanTechInspect =
          scope && typeof scope.canTechInspect === 'boolean'
            ? scope.canTechInspect
            : user.canTechInspect;
        const nextCanInspect =
          scope && typeof scope.canInspect === 'boolean' ? scope.canInspect : user.canInspect;
        const nextCanMeetings =
          scope && typeof scope.canMeetings === 'boolean' ? scope.canMeetings : user.canMeetings;
        const nextIsApprover =
          scope && typeof scope.isApprover === 'boolean' ? scope.isApprover : user.isApprover;
        const nextIsResourceApprover =
          scope && typeof scope.isResourceApprover === 'boolean'
            ? scope.isResourceApprover
            : user.isResourceApprover;
        const photoChanged = nextPhoto !== (user.photoUrl || '');
        const scopeChanged =
          Boolean(scope) &&
          (nextHomeroomClass !== (user.homeroomClass || '') ||
            JSON.stringify(nextAssignedClasses) !== JSON.stringify(user.assignedClasses || []) ||
            JSON.stringify(nextTeachingClasses) !== JSON.stringify(user.teachingClasses || []) ||
            JSON.stringify(nextAdditionalRoles) !== JSON.stringify(user.additionalRoles || []) ||
            JSON.stringify(nextAllowedTabs) !== JSON.stringify(user.allowedTabs || []) ||
            nextCanTechInspect !== user.canTechInspect ||
            nextCanInspect !== user.canInspect ||
            nextCanMeetings !== user.canMeetings ||
            nextIsApprover !== user.isApprover ||
            nextIsResourceApprover !== user.isResourceApprover);
        if (photoChanged || scopeChanged) {
          setUser((prev) => {
            if (!prev) return prev;
            const nextUser = {
              ...prev,
              photoUrl: nextPhoto,
              homeroomClass: nextHomeroomClass,
              assignedClasses: nextAssignedClasses,
              teachingClasses: nextTeachingClasses,
              additionalRoles: nextAdditionalRoles,
              allowedTabs: nextAllowedTabs,
              canTechInspect: nextCanTechInspect,
              canInspect: nextCanInspect,
              canMeetings: nextCanMeetings,
              isApprover: nextIsApprover,
              isResourceApprover: nextIsResourceApprover,
            };
            try {
              sessionStorage.setItem('sraenoy_v6_user', JSON.stringify(nextUser));
            } catch {
              // ignore storage errors
            }
            return nextUser;
          });
        }
        setTodayMeetings(syncRes.todayMeetings || []);
        if (Array.isArray(syncRes.activeMissions)) setActiveMissions(syncRes.activeMissions);
        setAttendance(syncRes.attendance || []);
        setMySummary(syncRes.mySummary || null);
        setAdminSummary(syncRes.adminSummary || null);
        setNotifications(syncRes.notifications || []);
        if (Array.isArray(syncRes.publicAnnouncements)) {
          setPublicAnnouncements(syncRes.publicAnnouncements);
        }
        if (typeof syncRes.todayHoliday === 'string') {
          setTodayHoliday(syncRes.todayHoliday);
        }
        if (syncRes.studentStats) {
          setStudentStats(syncRes.studentStats);
        }
        if (syncRes.leaveSettings) {
          const nextLeave = syncRes.leaveSettings;
          setLeaveSettings((prev) =>
            JSON.stringify(prev) === JSON.stringify(nextLeave) ? prev : nextLeave
          );
        }
        if (Array.isArray(syncRes.holidays)) {
          const nextHolidays = syncRes.holidays;
          setHolidays((prev) =>
            JSON.stringify(prev) === JSON.stringify(nextHolidays) ? prev : nextHolidays
          );
        }
        if (Array.isArray(syncRes.pendingLibraryRequests)) {
          setPendingLibraryRequests(syncRes.pendingLibraryRequests);
        }
        if (Array.isArray(syncRes.libraryLibrarians)) {
          setLibraryLibrarians(syncRes.libraryLibrarians);
        }
        if (typeof syncRes.pendingArchiveOpsCount === 'number') {
          setPendingArchiveOpsCount(syncRes.pendingArchiveOpsCount);
        }
        if (Array.isArray(syncRes.recentPendingOps)) {
          setRecentPendingOps(syncRes.recentPendingOps);
        }
      }
      if (lvRes.success) setLeaves(lvRes.leaves || []);
      if (msRes.success) setMissions(msRes.missions || []);
      if (reqRes.success) setRequests(reqRes.items || []);

      // Detect newly arrived unread notifications or pending approval requests & play sound + vibrate
      const latestNotifs: NotificationItem[] = syncRes.success ? syncRes.notifications || [] : [];
      const latestLeaves: LeaveRecord[] = lvRes.success ? lvRes.leaves || [] : [];
      const latestReqs: ResourceRequest[] = reqRes.success ? reqRes.items || [] : [];
      const latestLibReqs: LibraryRequest[] =
        syncRes.success && Array.isArray(syncRes.pendingLibraryRequests)
          ? syncRes.pendingLibraryRequests
          : [];
      const latestStaff: Employee[] = syncRes.success ? syncRes.staffList || [] : staffList;
      const pendingLeaveCount = user.isApprover
        ? latestLeaves.filter(
            (l) => l.status === 'PENDING' && canUserApproveLeave(user, l.employee, latestStaff)
          ).length
        : 0;
      const pendingReqCount = user.isResourceApprover
        ? latestReqs.filter((r) => r.status === 'PENDING').length
        : 0;
      const pendingLibCount = latestLibReqs.length;

      if (!notifBootstrappedRef.current) {
        latestNotifs.forEach((n) => seenNotifIdsRef.current.add(n.id));
        seenPendingRef.current = {
          leaves: pendingLeaveCount,
          requests: pendingReqCount,
          library: pendingLibCount,
        };
        notifBootstrappedRef.current = true;
      } else {
        const newUnread = latestNotifs.filter(
          (n) => !seenNotifIdsRef.current.has(n.id) && !n.readBy?.includes(user.nameKh)
        );
        latestNotifs.forEach((n) => seenNotifIdsRef.current.add(n.id));

        const hasNewLeave = pendingLeaveCount > seenPendingRef.current.leaves;
        const hasNewReq = pendingReqCount > seenPendingRef.current.requests;
        const hasNewLib = pendingLibCount > seenPendingRef.current.library;
        seenPendingRef.current = {
          leaves: pendingLeaveCount,
          requests: pendingReqCount,
          library: pendingLibCount,
        };

        const hasAnyNewRequest = hasNewLeave || hasNewReq || hasNewLib;

        if (hasNewLeave) {
          triggerIncomingAlert('request');
          notify('🔔 មានពាក្យសុំច្បាប់ថ្មីរង់ចាំការអនុម័ត!', 'info', { silent: true });
          showLocalLockScreenNotification({
            title: '📝 មានពាក្យសុំច្បាប់ថ្មីរង់ចាំការអនុម័ត',
            body: `មានពាក្យសុំច្បាប់រង់ចាំសរុប ${toKhmerNum(pendingLeaveCount)} សំណើ`,
            tag: `pending-leave-${pendingLeaveCount}`,
            type: 'LEAVE',
          }).catch(() => {});
        } else if (hasNewReq) {
          triggerIncomingAlert('request');
          notify('🔔 មានសំណើសម្ភារៈ/ធនធានថ្មីរង់ចាំការអនុម័ត!', 'info', { silent: true });
          showLocalLockScreenNotification({
            title: '📦 មានសំណើសម្ភារៈ/ថវិកាថ្មីរង់ចាំការអនុម័ត',
            body: `មានសំណើរង់ចាំសរុប ${toKhmerNum(pendingReqCount)} សំណើ`,
            tag: `pending-req-${pendingReqCount}`,
            type: 'REQUEST',
          }).catch(() => {});
        } else if (hasNewLib) {
          triggerIncomingAlert('request');
          notify('🔔 មានសំណើខ្ចី-សងសៀវភៅបណ្ណាល័យថ្មីរង់ចាំអនុម័ត!', 'info', { silent: true });
          showLocalLockScreenNotification({
            title: '📚 មានសំណើខ្ចី-សងសៀវភៅបណ្ណាល័យថ្មី',
            body: `មានសំណើបណ្ណាល័យរង់ចាំសរុប ${toKhmerNum(pendingLibCount)} សំណើ`,
            tag: `pending-lib-${pendingLibCount}`,
            type: 'LIBRARY',
          }).catch(() => {});
        } else if (newUnread.length > 0) {
          triggerIncomingAlert('message');
          notify(`🔔 សារជូនដំណឹងថ្មី៖ ${newUnread[0].title}`, 'info', { silent: true });
          showLocalLockScreenNotification({
            title: newUnread[0].title || '🔔 សារជូនដំណឹងថ្មី — វិទ្យាល័យ ស្រែណូយ',
            body: newUnread[0].message || 'សូមចូលពិនិត្យសារជូនដំណឹងថ្មីក្នុងប្រព័ន្ធ',
            tag: newUnread[0].id,
            type: newUnread[0].type,
          }).catch(() => {});
        }

        // If both a new request and a distinct unread notification arrived together, still show the toast silently
        if (hasAnyNewRequest && newUnread.length > 0) {
          notify(`🔔 សារជូនដំណឹងថ្មី៖ ${newUnread[0].title}`, 'info', { silent: true });
        }
      }
    } catch {
      // Ignore transient polling error
    } finally {
      setSyncing(false);
    }
  }, [user, notify, triggerIncomingAlert]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  // v6: Automatic refresh every 5 seconds & initial silent live GPS acquisition
  useEffect(() => {
    if (!user) return;
    refreshGps(true);
    syncAll();
    const interval = setInterval(syncAll, 5000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, syncAll]);

  // Silent background Master Google Sheet auto-sync (fallback if server webhook isn't set yet & admin already has a Google token)
  useEffect(() => {
    if (!user?.isAdmin) return;
    if (!settings.masterSheetId) return;
    if (settings.masterSheetAutoSync === false) return;
    if (settings.masterSheetWebhookUrl?.trim()) return; // Server-side webhook already handles auto-sync!
    if (pendingArchiveOpsCount <= 0) return;

    const timer = window.setTimeout(async () => {
      if (silentSheetSyncInFlightRef.current) return;
      const token = await getGoogleAccessToken();
      if (!token) return; // Never prompt user to sign in!
      silentSheetSyncInFlightRef.current = true;
      try {
        const archive = await apiGet<{
          success: boolean;
          generatedAt: string;
          attendanceTabName?: string;
          tabs: Array<{ key: string; tabName: string; matrix: (string | number)[][] }>;
        }>('/api/sheets-archive/export');
        if (!archive.success || !archive.tabs?.length) return;

        const targetId = settings.masterSheetId!;
        const meta = await getSpreadsheetMeta(token, targetId);
        const existingTitles = new Set(meta.sheets.map((s) => s.title));
        const effectiveAttTab = settings.masterSheetAttendanceTab || archive.attendanceTabName || 'Attendance';
        const finalTabs = archive.tabs.map((t) =>
          t.key === 'attendance' ? { ...t, tabName: effectiveAttTab } : t
        );
        const missing = finalTabs.map((t) => t.tabName).filter((name) => !existingTitles.has(name));
        const existingToClear = finalTabs.map((t) => t.tabName).filter((name) => existingTitles.has(name));

        if (missing.length > 0) {
          await addSheetTabsBatch(token, targetId, missing);
        }
        if (existingToClear.length > 0) {
          await clearSheetRangesBatch(token, targetId, existingToClear);
        }
        await writeSheetRangesBatch(
          token,
          targetId,
          finalTabs.map((t) => ({ title: t.tabName, values: t.matrix }))
        );
        await apiPost('/api/sheets-archive/config', {
          masterSheetLastSync: archive.generatedAt,
        });
        setPendingArchiveOpsCount(0);
        setRecentPendingOps([]);
      } catch {
        // Silent background sync must never disrupt UI
      } finally {
        silentSheetSyncInFlightRef.current = false;
      }
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [
    user?.isAdmin,
    settings.masterSheetId,
    settings.masterSheetAutoSync,
    settings.masterSheetWebhookUrl,
    settings.masterSheetAttendanceTab,
    pendingArchiveOpsCount,
  ]);

  // Fetch assigned library librarians whenever user changes or opens Library tab
  useEffect(() => {
    if (!user) {
      setLibraryLibrarians([]);
      setLibraryViewMode('librarian');
      return;
    }
    let active = true;
    apiGet<{ success: boolean; librarians?: string[] }>(
      `/api/library/staff/state?staffName=${encodeURIComponent(user.nameKh)}`
    )
      .then((res) => {
        if (active && res.success && Array.isArray(res.librarians)) {
          setLibraryLibrarians(res.librarians);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.nameKh, activeTab]);

  // Auto-open QR modal if URL contains ?qr=TOKEN once logged in
  useEffect(() => {
    if (!user) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const qrTokenParam = params.get('qr');
      if (qrTokenParam && qrTokenParam.trim()) {
        setQrPreset({ initialToken: qrTokenParam.trim() });
        setQrScanOpen(true);
        params.delete('qr');
        const nextUrl =
          window.location.pathname +
          (params.toString() ? `?${params.toString()}` : '') +
          window.location.hash;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch {
      // ignore URL parsing issue
    }
  }, [user]);

  // v6: Automatic Usage Tracking log whenever user navigates to a module
  useEffect(() => {
    if (!user) return;
    if (lastTrackedTabRef.current === activeTab) return;
    lastTrackedTabRef.current = activeTab;

    const tabObj = WORKSPACE_TABS.find((t) => t.id === activeTab);
    const { deviceInfo, screenSize } = getDeviceSummary();
    apiPost('/api/usage-logs', {
      userName: user.nameKh,
      userRole: user.isAdmin ? 'Admin' : user.duty || 'បុគ្គលិក',
      feature: tabObj ? tabObj.label : activeTab,
      action: `បើកប្រើប្រាស់មុខងារ ${tabObj ? tabObj.label : activeTab}`,
      locationText:
        gps.lat !== null && gps.lon !== null
          ? `${gps.lat.toFixed(4)}, ${gps.lon.toFixed(4)}${gps.distIn !== null ? ` (${gps.distIn}m)` : ''}`
          : 'មិនបានបើក GPS',
      lat: gps.lat,
      lon: gps.lon,
      deviceInfo,
      screenSize,
    }).catch(() => {});
  }, [user, activeTab, gps.lat, gps.lon, gps.distIn]);

  // Smoothly return to top when switching modules
  useEffect(() => {
    if (!user) return;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeTab, user]);

  const handleLoginSuccess = useCallback((u: UserSession, authToken?: string) => {
    skipSessionRestoreRef.current = true;
    const normalized = normalizeUserSession(u) || u;
    if (authToken) {
      setApiSessionToken(authToken);
    }
    try {
      localStorage.removeItem('sraenoy_v6_user');
      sessionStorage.setItem('sraenoy_v6_user', JSON.stringify(normalized));
      if (authToken) {
        sessionStorage.setItem('sraenoy_v6_token', authToken);
      }
      sessionStorage.setItem('sraenoy_v6_active_session', '1');
    } catch {
      // ignore
    }
    setUser(normalized);
    setRestoringSession(false);
  }, []);

  const handleAccountSessionUpdated = useCallback(
    (updatedUser: UserSession, freshAuthToken?: string) => {
      const normalized = normalizeUserSession(updatedUser) || updatedUser;
      if (freshAuthToken) {
        setApiSessionToken(freshAuthToken);
      }
      try {
        sessionStorage.setItem('sraenoy_v6_user', JSON.stringify(normalized));
        if (freshAuthToken) {
          sessionStorage.setItem('sraenoy_v6_token', freshAuthToken);
        }
      } catch {
        // ignore storage errors
      }
      setUser(normalized);
      setStaffList((prev) =>
        prev.map((emp) =>
          emp.nameKh === normalized.nameKh
            ? {
                ...emp,
                signatureUrl:
                  normalized.signatureUrl !== undefined ? normalized.signatureUrl : emp.signatureUrl,
              }
            : emp
        )
      );
    },
    []
  );

  const handleLogout = useCallback(() => {
    skipSessionRestoreRef.current = true;
    setApiSessionToken(null);
    setApiActorName('');
    setBiometricSecurityOpen(false);
    setAccountProfileOpen(false);
    setAdminSettingsOpen(false);
    setQrScanOpen(false);
    setNotifOpen(false);
    setAnnouncementOpen(false);
    setDirectInfoOpen(false);
    setMobileMenuOpen(false);
    try {
      localStorage.removeItem('sraenoy_v6_user');
      sessionStorage.removeItem('sraenoy_v6_user');
      sessionStorage.removeItem('sraenoy_v6_token');
      sessionStorage.removeItem('sraenoy_v6_active_session');
    } catch {
      // ignore
    }
    void apiPost('/api/auth/logout', {}).catch(() => {});
    setUser(null);
    lastTrackedTabRef.current = '';
  }, []);

  // Restore active browser-session login once on initial mount if tab was closed & reopened while app/browser remains open
  useEffect(() => {
    if (hadInitialSessionUserRef.current) {
      setRestoringSession(false);
      return;
    }
    let active = true;
    const timeoutId = window.setTimeout(() => {
      if (active) setRestoringSession(false);
    }, 2200);
    apiGet<{ success: boolean; user?: UserSession; authToken?: string }>('/api/auth/session/me')
      .then((res) => {
        if (!active || skipSessionRestoreRef.current) return;
        if (res.success && res.user) {
          handleLoginSuccess(res.user, res.authToken);
        }
      })
      .catch(() => {})
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (active) setRestoringSession(false);
      });
    return () => {
      active = false;
      window.clearTimeout(timeoutId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const effectiveMapsKey =
    (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || runtimeMapsKey || '';

  const isSuperAdmin = Boolean(user && (user.isSuperAdmin || user.nameKh === 'Admin'));
  const canManageLibrary = Boolean(
    user && (user.isAdmin || libraryLibrarians.includes(user.nameKh) || hasGrantedTab(user, 'library'))
  );
  const sidebarNavContext = useMemo(
    () => ({ canManageLibrary, libraryViewMode }),
    [canManageLibrary, libraryViewMode]
  );

  useEffect(() => {
    if (!user) return;
    const currentDef = WORKSPACE_TABS.find((t) => t.id === activeTab);
    if (
      (currentDef?.superAdminOnly && !isSuperAdmin) ||
      (currentDef?.adminOnly && !user.isAdmin) ||
      (currentDef?.permission && !currentDef.permission(user))
    ) {
      setActiveTab('attendance');
    }
  }, [user, activeTab, isSuperAdmin]);

  const shellContent = propQrPortal ? (
    <StatePropertyQrFormPortal
      key={`prop-qr-${propQrPortal.formId}-${propQrPortal.preview ? 'preview' : 'public'}`}
      initialFormId={propQrPortal.formId}
      token={propQrPortal.token}
      defaultOrgInfo={orgInfo}
      previewMode={propQrPortal.preview}
      canReturnToApp={Boolean(user) || propQrPortal.preview}
      onExit={exitPropQrPortal}
    />
  ) : libraryPortalMode ? (
    <StudentLibraryPortalView
      key={`library-portal-${libraryPortalMode}`}
      defaultOrgInfo={orgInfo}
      previewMode={libraryPortalMode === 'preview'}
      onExit={exitLibraryPortal}
    />
  ) : publicCouncilMemberCode ? (
    <CouncilMemberQrPortalView
      key={`council-member-qr-${publicCouncilMemberCode}`}
      memberCode={publicCouncilMemberCode}
      defaultOrgInfo={orgInfo}
      canReturnToApp={Boolean(user)}
      onExit={exitCouncilMemberQrPortal}
    />
  ) : publicStudentCode ? (
    <StudentQrPortalView
      key={`student-qr-${publicStudentCode}`}
      studentCode={publicStudentCode}
      defaultOrgInfo={orgInfo}
      canReturnToApp={Boolean(user)}
      onExit={exitStudentQrPortal}
    />
  ) : restoringSession && !user ? (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="text-center space-y-2">
        <div className="w-9 h-9 rounded-full border-2 border-blue-700 border-t-transparent animate-spin mx-auto" />
        <p className="text-xs font-semibold text-slate-600">កំពុងផ្ទៀងផ្ទាត់ការចូលគណនី...</p>
      </div>
    </div>
  ) : !user ? (
    <LoginView
      key="login-shell"
      orgInfo={orgInfo}
      settings={settings}
      staffList={staffList}
      publicAnnouncements={publicAnnouncements}
      activeMissions={activeMissions}
      weeklyActivities={weeklyActivities}
      weeklyRange={weeklyRange}
      todayHoliday={todayHoliday}
      gps={gps}
      onRefreshGps={refreshGps}
      onLoginSuccess={handleLoginSuccess}
    />
  ) : (
    <PersistentStateProvider scopeKey={`${user.nameKh}::${academicYear}::${activeTab}`}>
      <div key="app-shell" className="min-h-screen bg-slate-50 flex flex-col">
      <UnifiedHeader
        user={user!}
        orgInfo={orgInfo}
        settings={settings}
        activeTab={activeTab}
        tabs={WORKSPACE_TABS}
        onSelectTab={setActiveTab}
        studentStats={studentStats}
        gps={gps}
        onRefreshGps={() => refreshGps(false)}
        onOpenQrScan={() => {
          setQrPreset(null);
          setQrScanOpen(true);
        }}
        onOpenAdminSettings={() => setAdminSettingsOpen(true)}
        onOpenBiometricSecurity={() => setBiometricSecurityOpen(true)}
        onOpenAccountProfile={() => setAccountProfileOpen(true)}
        onOpenNotifications={() => setNotifOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onOpenAnnouncement={() => setAnnouncementOpen(true)}
        onOpenDirectInfo={() => setDirectInfoOpen(true)}
        unreadCount={notifications.filter((n) => !n.readBy?.includes(user!.nameKh)).length}
        pendingCount={
          leaves.filter(
            (l) => l.status === 'PENDING' && canUserApproveLeave(user, l.employee, staffList)
          ).length +
          (user!.isResourceApprover ? requests.filter((r) => r.status === 'PENDING').length : 0) +
          (canManageLibrary ? pendingLibraryRequests.length : 0)
        }
        syncing={syncing}
        onManualSync={syncAll}
        onLogout={handleLogout}
        academicYear={academicYear}
      />

      <div className="flex-1 flex min-w-0">
        <DesktopSidebar
          user={user!}
          activeTab={activeTab}
          tabs={WORKSPACE_TABS}
          activeSubTabs={moduleSubTabs}
          navContext={sidebarNavContext}
          onSelectTab={handleSelectMainTab}
          onSelectSubTab={handleSelectSidebarSubTab}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          {(activeTab === 'attendance' || activeTab === 'attreport') && (
            <AttendanceSummaryStrip
              user={user!}
              mySummary={mySummary}
              adminSummary={adminSummary}
              onOpenReportFilter={(status) => {
                setReportPreset((prev) => ({ subTab: 'filter', status, signal: prev.signal + 1 }));
                setActiveTab('attreport');
              }}
            />
          )}

          <main key={`${activeTab}-${academicYear}`} className="flex-1 max-w-7xl w-full mx-auto px-3 md:px-6 pt-3.5 pb-24 md:py-5 animate-view-enter">
        {activeTab === 'attendance' && (
          <AttendanceView
            user={user}
            settings={settings}
            staffList={staffList}
            todayMeetings={todayMeetings}
            todayHoliday={todayHoliday}
            attendance={attendance}
            gps={gps}
            onRefreshGps={() => refreshGps(false)}
            onOpenQrScan={(preset) => {
              setQrPreset(preset || null);
              setQrScanOpen(true);
            }}
            onDataChanged={syncAll}
          />
        )}

        {activeTab === 'announcements' && canAccessSystemFeature(user, 'announcements') && (
          <SchoolAnnouncementsCalendarView user={user} orgInfo={orgInfo} />
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            user={user}
            orgInfo={orgInfo}
            onChanged={syncAll}
            externalSubTab={moduleSubTabs.schedule}
            externalSubTabSignal={moduleSubTabSignals.schedule || 0}
            onSubTabChange={subTabChangeHandlers.schedule}
          />
        )}

        {activeTab === 'workhours' && (
          <WorkHoursView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            externalSubTab={moduleSubTabs.workhours}
            externalSubTabSignal={moduleSubTabSignals.workhours || 0}
            onSubTabChange={subTabChangeHandlers.workhours}
          />
        )}

        {activeTab === 'leave' && (
          <LeaveView
            user={user}
            settings={settings}
            staffList={staffList}
            leaves={leaves}
            leaveSettings={leaveSettings}
            onChanged={syncAll}
            onOpenApprovals={() => setNotifOpen(true)}
          />
        )}

        {activeTab === 'mission' && (
          <MissionView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            missions={missions}
            onChanged={syncAll}
          />
        )}

        {activeTab === 'infor' && (
          <InforView
            user={user}
            orgInfo={orgInfo}
            settings={settings}
            onSettingsChanged={(nextSettings) => setSettings(nextSettings)}
            onDataChanged={syncAll}
            externalSubTab={moduleSubTabs.infor}
            externalSubTabSignal={moduleSubTabSignals.infor || 0}
            onSubTabChange={subTabChangeHandlers.infor}
          />
        )}

        {activeTab === 'gsheets' && canAccessSystemFeature(user, 'gsheets') && (
          <GoogleSheetsView
            user={user}
            orgInfo={orgInfo}
            settings={settings}
            staffList={staffList}
            attendance={attendance}
            leaves={leaves}
            missions={missions}
            pendingArchiveOpsCount={pendingArchiveOpsCount}
            recentPendingOps={recentPendingOps}
            onDataChanged={syncAll}
            externalSubTab={moduleSubTabs.gsheets}
            externalSubTabSignal={moduleSubTabSignals.gsheets || 0}
            onSubTabChange={subTabChangeHandlers.gsheets}
          />
        )}

        {activeTab === 'gslides' && isSuperAdmin && (
          <GoogleSlidesView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            attendance={attendance}
            leaves={leaves}
            missions={missions}
            todayMeetings={todayMeetings}
            studentStats={studentStats}
            externalSubTab={moduleSubTabs.gslides}
            externalSubTabSignal={moduleSubTabSignals.gslides || 0}
            onSubTabChange={subTabChangeHandlers.gslides}
          />
        )}

        {activeTab === 'homeroom' && (
          <HomeroomView
            user={user}
            orgInfo={orgInfo}
            activeAcademicYear={academicYear}
            onDataChanged={syncAll}
            onPreviewStudentPortal={openStudentQrPortal}
            externalSubTab={moduleSubTabs.homeroom}
            externalSubTabSignal={moduleSubTabSignals.homeroom || 0}
            onSubTabChange={subTabChangeHandlers.homeroom}
          />
        )}

        {activeTab === 'youthcouncil' && canAccessSystemFeature(user, 'youthcouncil') && (
          <YouthCouncilView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            activeAcademicYear={academicYear}
            onPreviewCouncilMember={openCouncilMemberQrPortal}
            externalSubTab={moduleSubTabs.youthcouncil}
            externalSubTabSignal={moduleSubTabSignals.youthcouncil || 0}
            onSubTabChange={subTabChangeHandlers.youthcouncil}
          />
        )}

        {activeTab === 'secschool' && canAccessSystemFeature(user, 'secschool') && (
          <SecSchoolView user={user} orgInfo={orgInfo} activeAcademicYear={academicYear} />
        )}

        {activeTab === 'scholarship' && canAccessSystemFeature(user, 'scholarship') && (
          <ScholarshipView
            user={user}
            orgInfo={orgInfo}
            activeAcademicYear={academicYear}
            externalSubTab={moduleSubTabs.scholarship}
            externalSubTabSignal={moduleSubTabSignals.scholarship || 0}
            onSubTabChange={subTabChangeHandlers.scholarship}
          />
        )}

        {activeTab === 'library' &&
          (!canManageLibrary ? (
            <StaffLibraryView
              user={user}
              orgInfo={orgInfo}
              externalSubTab={moduleSubTabs.library}
              externalSubTabSignal={moduleSubTabSignals.library || 0}
              onSubTabChange={subTabChangeHandlers.library}
            />
          ) : libraryViewMode === 'staff' ? (
            <StaffLibraryView
              user={user}
              orgInfo={orgInfo}
              onSwitchToLibrarian={() => setLibraryViewMode('librarian')}
              externalSubTab={moduleSubTabs.library}
              externalSubTabSignal={moduleSubTabSignals.library || 0}
              onSubTabChange={subTabChangeHandlers.library}
            />
          ) : (
            <LibraryView
              user={user}
              orgInfo={orgInfo}
              activeAcademicYear={academicYear}
              staffList={staffList}
              onPreviewStudentLibrary={openLibraryPreview}
              onSwitchToStaffView={() => setLibraryViewMode('staff')}
              onLibrariansChanged={setLibraryLibrarians}
              externalSubTab={moduleSubTabs.library}
              externalSubTabSignal={moduleSubTabSignals.library || 0}
              onSubTabChange={subTabChangeHandlers.library}
            />
          ))}

        {activeTab === 'techinspect' && (
          <TechInspectView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            externalSubTab={moduleSubTabs.techinspect}
            externalSubTabSignal={moduleSubTabSignals.techinspect || 0}
            onSubTabChange={subTabChangeHandlers.techinspect}
          />
        )}

        {activeTab === 'teacherinspect' && (
          <TeacherInspectionRecordsPanel
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            mode="teacher"
            assignedClasses={user.assignedClasses}
            teachingClasses={user.teachingClasses}
            externalSubTab={moduleSubTabs.teacherinspect}
            externalSubTabSignal={moduleSubTabSignals.teacherinspect || 0}
            onSubTabChange={subTabChangeHandlers.teacherinspect}
          />
        )}

        {activeTab === 'requests' && (
          <ResourceRequestView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            onChanged={syncAll}
            externalSubTab={moduleSubTabs.requests}
            externalSubTabSignal={moduleSubTabSignals.requests || 0}
            onSubTabChange={subTabChangeHandlers.requests}
          />
        )}

        {activeTab === 'finance' && canAccessSystemFeature(user, 'finance') && (
          <SchoolFinanceView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            activeAcademicYear={academicYear}
            externalSubTab={moduleSubTabs.finance}
            externalSubTabSignal={moduleSubTabSignals.finance || 0}
            onSubTabChange={subTabChangeHandlers.finance}
          />
        )}

        {activeTab === 'stateproperty' && canAccessSystemFeature(user, 'stateproperty') && (
          <StatePropertyView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            stampUrl={settings.stampUrl}
            onPreviewPropQrForm={openPropQrPreview}
            externalSubTab={moduleSubTabs.stateproperty}
            externalSubTabSignal={moduleSubTabSignals.stateproperty || 0}
            onSubTabChange={subTabChangeHandlers.stateproperty}
          />
        )}

        {activeTab === 'reports' && (
          <StaffReportView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            externalSubTab={moduleSubTabs.reports}
            externalSubTabSignal={moduleSubTabSignals.reports || 0}
            onSubTabChange={subTabChangeHandlers.reports}
          />
        )}

        {activeTab === 'suggestions' && <SuggestionView user={user} staffList={staffList} />}

        {activeTab === 'attreport' && canAccessSystemFeature(user, 'attreport') && (
          <AttendanceReportView
            orgInfo={orgInfo}
            stampUrl={settings.stampUrl}
            isAdmin={user.isAdmin}
            isSuperAdmin={isSuperAdmin}
            initialSubTab={reportPreset.subTab}
            initialStatusFilter={reportPreset.status}
            filterSignal={reportPreset.signal}
            onDataRestored={syncAll}
            externalSubTab={moduleSubTabs.attreport}
            externalSubTabSignal={moduleSubTabSignals.attreport || 0}
            onSubTabChange={subTabChangeHandlers.attreport}
          />
        )}

        {activeTab === 'meetings' && canAccessSystemFeature(user, 'meetings') && (
          <MeetingsAdminView
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            attendance={attendance}
            gps={gps}
            settings={settings}
            onChanged={syncAll}
          />
        )}

        {activeTab === 'usagelogs' && isSuperAdmin && <UsageTrackingView staffList={staffList} />}

        {activeTab === 'masterdata' && isSuperAdmin && (
          <MasterDataView
            user={user}
            onDataChanged={syncAll}
            activeAcademicYear={academicYear}
            onChangeAcademicYear={(nextYr) => {
              const normalized = setStoredAcademicYear(nextYr);
              setAcademicYear(normalized);
              notify(`បានប្ដូរទៅឆ្នាំសិក្សា ${toKhmerAcademicYear(normalized)} (${normalized})!`, 'info');
              setTimeout(() => {
                syncAll();
              }, 30);
            }}
            externalSubTab={moduleSubTabs.masterdata}
            externalSubTabSignal={moduleSubTabSignals.masterdata || 0}
            onSubTabChange={subTabChangeHandlers.masterdata}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="bg-white border-t border-slate-200/80 py-2.5 px-4 pb-20 md:pb-2.5 text-center text-[11px] text-slate-500 print:hidden">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5">
          <span className="font-semibold text-slate-700">{orgInfo.orgName}</span>
          <span aria-hidden="true">·</span>
          <span>{orgInfo.district}</span>
          {settings.ownerName && (
            <>
              <span aria-hidden="true">·</span>
              <span>{settings.ownerName}</span>
            </>
          )}
          {settings.ownerPhone && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-num">{settings.ownerPhone}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>ឆ្នាំសិក្សា {toKhmerAcademicYear(academicYear)}</span>
          <span aria-hidden="true">·</span>
          <span>© {toKhmerNum(new Date().getFullYear())}</span>
        </div>
      </footer>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar & Categorized Feature Drawer */}
      <MobileNavBar
        user={user!}
        studentStats={studentStats}
        activeTab={activeTab}
        tabs={WORKSPACE_TABS}
        activeSubTabs={moduleSubTabs}
        navContext={sidebarNavContext}
        menuOpen={mobileMenuOpen}
        onSetMenuOpen={setMobileMenuOpen}
        onSelectTab={handleSelectMainTab}
        onSelectSubTab={handleSelectSidebarSubTab}
        onOpenQrScan={() => {
          setQrPreset(null);
          setQrScanOpen(true);
        }}
        onRefreshGps={() => refreshGps(false)}
        onManualSync={syncAll}
        syncing={syncing}
        gps={gps}
        unreadBellCount={
          notifications.filter((n) => !n.readBy?.includes(user!.nameKh)).length +
          leaves.filter(
            (l) => l.status === 'PENDING' && canUserApproveLeave(user, l.employee, staffList)
          ).length +
          (user!.isResourceApprover ? requests.filter((r) => r.status === 'PENDING').length : 0) +
          (canManageLibrary ? pendingLibraryRequests.length : 0)
        }
        onOpenNotifications={() => setNotifOpen(true)}
        onOpenAnnouncement={() => setAnnouncementOpen(true)}
        onOpenDirectInfo={() => setDirectInfoOpen(true)}
        onOpenAdminSettings={() => setAdminSettingsOpen(true)}
        onOpenBiometricSecurity={() => setBiometricSecurityOpen(true)}
        onOpenAccountProfile={() => setAccountProfileOpen(true)}
        onLogout={handleLogout}
        academicYear={academicYear}
      />

      {/* Modals */}
      <QrScannerModal
        open={qrScanOpen}
        onClose={() => {
          setQrScanOpen(false);
          setQrPreset(null);
        }}
        expectedToken={settings.qrToken}
        staffList={staffList}
        user={user}
        gps={gps}
        onRefreshGps={() => refreshGps(false)}
        attendance={attendance}
        settings={settings}
        preset={qrPreset}
        onRecorded={syncAll}
        onStudentQrScanned={openStudentQrPortal}
      />

      <AdminSettingsModal
        open={adminSettingsOpen}
        onClose={() => setAdminSettingsOpen(false)}
        isAdmin={user.isAdmin}
        isSuperAdmin={isSuperAdmin}
        currentUserName={user.nameKh}
        academicYear={academicYear}
        onChangeAcademicYear={(nextYr) => {
          const normalized = setStoredAcademicYear(nextYr);
          setAcademicYear(normalized);
          notify(`បានប្ដូរទៅឆ្នាំសិក្សា ${toKhmerAcademicYear(normalized)} (${normalized})!`, 'info');
          setTimeout(() => {
            syncAll();
          }, 30);
        }}
        onDataCopied={syncAll}
        settings={settings}
        holidays={holidays}
        leaveSettings={leaveSettings}
        staffList={staffList}
        gps={gps}
        onSaved={(s, nextHolidays, nextLeaveSettings) => {
          setSettings(s);
          setOrgInfo(s.orgInfo);
          if (nextHolidays) setHolidays(nextHolidays);
          if (nextLeaveSettings) setLeaveSettings(nextLeaveSettings);
          syncAll();
        }}
        onOpenBiometricSecurity={() => setBiometricSecurityOpen(true)}
        onOpenMasterData={
          isSuperAdmin
            ? () => {
                setAdminSettingsOpen(false);
                setActiveTab('masterdata');
              }
            : undefined
        }
      />

      <BiometricSecurityModal
        open={biometricSecurityOpen}
        onClose={() => setBiometricSecurityOpen(false)}
        user={user}
      />

      <AccountProfileSecurityModal
        open={accountProfileOpen}
        onClose={() => setAccountProfileOpen(false)}
        user={user}
        onSessionUpdated={handleAccountSessionUpdated}
      />

      {user.isAdmin && (
        <>
          <AdminAnnouncementModal
            open={announcementOpen}
            onClose={() => setAnnouncementOpen(false)}
            user={user}
            announcements={publicAnnouncements}
            onUpdated={syncAll}
          />

          <AdminDirectInfoModal
            open={directInfoOpen}
            onClose={() => setDirectInfoOpen(false)}
            user={user}
            staffList={staffList}
            onSent={syncAll}
          />
        </>
      )}

      <NotificationsModal
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        user={user}
        notifications={notifications}
        activeMissions={activeMissions}
        pendingLeaves={leaves.filter((l) => l.status === 'PENDING')}
        pendingRequests={requests.filter((r) => r.status === 'PENDING')}
        pendingLibraryRequests={pendingLibraryRequests}
        canManageLibrary={canManageLibrary}
        staffList={staffList}
        onActionCompleted={syncAll}
        onOpenTab={setActiveTab}
      />
    </div>
    </PersistentStateProvider>
  );

  if (effectiveMapsKey) {
    return (
      <APIProvider
        apiKey={effectiveMapsKey}
        libraries={['marker']}
        language="km"
        region="KH"
      >
        {shellContent}
      </APIProvider>
    );
  }

  return shellContent;
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMsg: error?.message || 'Unknown error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full text-center space-y-3 shadow-sm">
            <h2 className="font-bold text-base text-slate-900">មានបញ្ហាបង្ហាញទិន្នន័យបណ្ដោះអាសន្ន</h2>
            <p className="text-xs text-slate-500">{this.state.errorMsg}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMsg: '' })}
              className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800"
            >
              ផ្ទុកទំព័រឡើងវិញ
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  return (
    <AppErrorBoundary>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <UiProvider>
        <MainShell />
        <OfflineIndicator />
      </UiProvider>
    </AppErrorBoundary>
  );
}
