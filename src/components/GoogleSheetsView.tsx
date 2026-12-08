import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudUpload,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  History,
  Link2,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  AppSettings,
  AttendanceRecord,
  Employee,
  InforRecord,
  LeaveRecord,
  MasterImportRowInput,
  MissionRecord,
  OperationAuditEntry,
  OrgInfo,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportAoAToExcel, matrixToTsv } from '../utils/export';
import { hasGrantedTab } from '../utils/rolePermissions';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleAuth,
} from '../utils/googleAuth';
import {
  addSheetTab,
  addSheetTabsBatch,
  appendSheetRow,
  clearSheetRangesBatch,
  clearSheetValues,
  createSpreadsheet,
  extractSpreadsheetId,
  getSpreadsheetMeta,
  GoogleApiAuthError,
  listGoogleSpreadsheets,
  readSheetValues,
  writeSheetRangesBatch,
  writeSheetValues,
  type DriveSpreadsheetFile,
  type SpreadsheetMeta,
} from '../utils/googleSheetsApi';
import { getKhmerFormattedDates, getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface GoogleSheetsViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  settings?: AppSettings | null;
  staffList: Employee[];
  attendance: AttendanceRecord[];
  leaves: LeaveRecord[];
  missions: MissionRecord[];
  pendingArchiveOpsCount?: number;
  recentPendingOps?: OperationAuditEntry[];
  onDataChanged: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

interface ArchiveTabPayload {
  key: string;
  tabName: string;
  label: string;
  rows: number;
  matrix: (string | number)[][];
}

interface ArchiveExportResponse {
  success: boolean;
  generatedAt: string;
  academicYear?: string;
  attendanceTabName?: string;
  pendingArchiveOpsCount?: number;
  recentPendingOps?: OperationAuditEntry[];
  hasEnvWebhook?: boolean;
  tabs: ArchiveTabPayload[];
}

const APPS_SCRIPT_AUTO_SYNC_CODE = `// 1. បើក Google Sheet ឃ្លាំងទិន្នន័យរបស់សាលា
// 2. ចុច Extensions -> Apps Script -> បិទភ្ជាប់កូដនេះ -> Save
// 3. ចុច Deploy -> New deployment -> Web app
//    - Execute as: Me
//    - Who has access: Anyone
// 4. ចម្លង Web app URL មកដាក់ក្នុងប្រព័ន្ធ (ធ្វើតែម្ដង រក្សាទុកស្វ័យប្រវត្តិរហូត!)

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (!data || !Array.isArray(data.tabs)) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'Invalid payload' }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    data.tabs.forEach(function(tab) {
      var name = String(tab.tabName || 'Sheet').slice(0, 99);
      var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
      sheet.clearContents();
      var matrix = tab.matrix || [];
      if (matrix.length > 0 && matrix[0].length > 0) {
        var maxCols = 0;
        for (var i = 0; i < matrix.length; i++) {
          if (matrix[i].length > maxCols) maxCols = matrix[i].length;
        }
        var normalized = matrix.map(function(row) {
          var copy = row.slice();
          while (copy.length < maxCols) copy.push('');
          return copy;
        });
        sheet.getRange(1, 1, normalized.length, maxCols).setValues(normalized);
      }
    });
    return ContentService.createTextOutput(JSON.stringify({ ok: true, syncedTabs: data.tabs.length }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

type SyncDataset = string;
type ViewPanel = 'browser' | 'push' | 'import';
type ImportTarget = 'infor' | 'attendance' | 'missions' | 'students' | 'lib_books';

export function GoogleSheetsView({
  user,
  orgInfo,
  settings,
  staffList,
  attendance,
  leaves,
  missions,
  pendingArchiveOpsCount: propPendingOpsCount,
  recentPendingOps: propRecentPendingOps,
  onDataChanged,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: GoogleSheetsViewProps) {
  const { notify, confirmAction } = useUi();

  // Google Auth State
  const [needsAuth, setNeedsAuth] = useState(true);
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Master Warehouse Sheet Config
  const [masterSheetId, setMasterSheetId] = useState(settings?.masterSheetId || '');
  const [masterSheetName, setMasterSheetName] = useState(settings?.masterSheetName || '');
  const [masterSheetUrl, setMasterSheetUrl] = useState(settings?.masterSheetUrl || '');
  const [masterSheetLastSync, setMasterSheetLastSync] = useState(settings?.masterSheetLastSync || '');
  const [masterSheetAttendanceTab, setMasterSheetAttendanceTab] = useState(
    settings?.masterSheetAttendanceTab || 'Attendance'
  );
  const [masterSheetWebhookUrl, setMasterSheetWebhookUrl] = useState(
    settings?.masterSheetWebhookUrl || ''
  );
  const [masterSheetAutoSync, setMasterSheetAutoSync] = useState<boolean>(
    settings?.masterSheetAutoSync !== false
  );
  const [masterSheetLastAutoError, setMasterSheetLastAutoError] = useState(
    settings?.masterSheetLastAutoError || ''
  );
  const [hasEnvWebhook, setHasEnvWebhook] = useState(false);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [masterLinkInput, setMasterLinkInput] = useState('');
  const [linkingMaster, setLinkingMaster] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');
  const [archivePreviewTabs, setArchivePreviewTabs] = useState<ArchiveTabPayload[]>([]);
  const [pendingOpsCount, setPendingOpsCount] = useState<number>(propPendingOpsCount || 0);
  const [recentPendingOps, setRecentPendingOps] = useState<OperationAuditEntry[]>(propRecentPendingOps || []);
  const [showPendingOps, setShowPendingOps] = useState(false);
  const autoOpenedMasterRef = useRef(false);

  const canAccessSheetImport = Boolean(user.isAdmin || hasGrantedTab(user, 'gsheets'));

  // Panel State
  const [panel, setPanel] = useState<ViewPanel>(() => {
    if (
      externalSubTab === 'browser' ||
      externalSubTab === 'push' ||
      (externalSubTab === 'import' && canAccessSheetImport)
    ) {
      return externalSubTab;
    }
    return 'browser';
  });
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (
      externalSubTab === 'browser' ||
      externalSubTab === 'push' ||
      (externalSubTab === 'import' && canAccessSheetImport)
    ) {
      setPanel(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab, canAccessSheetImport]);

  useEffect(() => {
    onSubTabChange?.(panel);
  }, [panel, onSubTabChange]);

  // Drive Spreadsheets State
  const [files, setFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [fileSearch, setFileSearch] = useState('');
  const [urlInput, setUrlInput] = useState('');

  // Open Spreadsheet State
  const [activeMeta, setActiveMeta] = useState<SpreadsheetMeta | null>(null);
  const [activeTabTitle, setActiveTabTitle] = useState('');
  const [rows, setRows] = useState<string[][]>([]);
  const [dirty, setDirty] = useState(false);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [rowSearch, setRowSearch] = useState('');
  const [newTabName, setNewTabName] = useState('');

  // Create New Spreadsheet State
  const [newSheetTitle, setNewSheetTitle] = useState(
    `${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — ឃ្លាំងទិន្នន័យប្រព័ន្ធ ${getTodayYMDLocal()}`
  );
  const [creatingSheet, setCreatingSheet] = useState(false);

  // Push School Data State
  const [pushDataset, setPushDataset] = useState<SyncDataset>('attendance');
  const [pushTargetMode, setPushTargetMode] = useState<'new' | 'active'>('active');
  const [pushing, setPushing] = useState(false);

  // Import From Sheet State
  const [importTarget, setImportTarget] = useState<ImportTarget>('attendance');
  const [importing, setImporting] = useState(false);
  const [linkingStudentAutoSync, setLinkingStudentAutoSync] = useState(false);

  const sheetPrintRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (settings?.masterSheetId !== undefined) setMasterSheetId(settings.masterSheetId || '');
    if (settings?.masterSheetName !== undefined) setMasterSheetName(settings.masterSheetName || '');
    if (settings?.masterSheetUrl !== undefined) setMasterSheetUrl(settings.masterSheetUrl || '');
    if (settings?.masterSheetLastSync !== undefined) setMasterSheetLastSync(settings.masterSheetLastSync || '');
    if (settings?.masterSheetAttendanceTab !== undefined) {
      setMasterSheetAttendanceTab(settings.masterSheetAttendanceTab || 'Attendance');
    }
    if (settings?.masterSheetWebhookUrl !== undefined) {
      setMasterSheetWebhookUrl(settings.masterSheetWebhookUrl || '');
    }
    if (settings?.masterSheetAutoSync !== undefined) {
      setMasterSheetAutoSync(settings.masterSheetAutoSync !== false);
    }
    if (settings?.masterSheetLastAutoError !== undefined) {
      setMasterSheetLastAutoError(settings.masterSheetLastAutoError || '');
    }
  }, [
    settings?.masterSheetId,
    settings?.masterSheetName,
    settings?.masterSheetUrl,
    settings?.masterSheetLastSync,
    settings?.masterSheetAttendanceTab,
    settings?.masterSheetWebhookUrl,
    settings?.masterSheetAutoSync,
    settings?.masterSheetLastAutoError,
  ]);

  useEffect(() => {
    if (typeof propPendingOpsCount === 'number') setPendingOpsCount(propPendingOpsCount);
    if (Array.isArray(propRecentPendingOps)) setRecentPendingOps(propRecentPendingOps);
  }, [propPendingOpsCount, propRecentPendingOps]);

  const loadArchiveSummary = useCallback(async () => {
    try {
      const res = await apiGet<ArchiveExportResponse>('/api/sheets-archive/export');
      if (res.success && Array.isArray(res.tabs)) {
        setArchivePreviewTabs(res.tabs);
        if (typeof res.pendingArchiveOpsCount === 'number') {
          setPendingOpsCount(res.pendingArchiveOpsCount);
        }
        if (Array.isArray(res.recentPendingOps)) {
          setRecentPendingOps(res.recentPendingOps);
        }
        if (res.attendanceTabName) {
          setMasterSheetAttendanceTab(res.attendanceTabName);
        }
        if (typeof res.hasEnvWebhook === 'boolean') {
          setHasEnvWebhook(res.hasEnvWebhook);
        }
      }
    } catch {
      // non-fatal
    }
  }, []);

  const handleSaveWebhookConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSavingWebhook(true);
    try {
      const res = await apiPost<{
        success: boolean;
        settings?: AppSettings;
        hasEnvWebhook?: boolean;
        message?: string;
      }>('/api/sheets-archive/config', {
        masterSheetWebhookUrl: masterSheetWebhookUrl.trim(),
        masterSheetAutoSync,
        masterSheetUrl: masterSheetUrl.trim() || undefined,
      });
      if (res.success) {
        if (res.settings?.masterSheetLastAutoError !== undefined) {
          setMasterSheetLastAutoError(res.settings.masterSheetLastAutoError || '');
        }
        if (typeof res.hasEnvWebhook === 'boolean') setHasEnvWebhook(res.hasEnvWebhook);
        notify(
          masterSheetWebhookUrl.trim()
            ? 'បានរក្សាទុក Webhook! ប្រព័ន្ធនឹងរក្សាទុកទិន្នន័យទៅ Google Sheet ដោយស្វ័យប្រវត្តិរៀងរាល់ពេលមានការផ្លាស់ប្ដូរ។'
            : 'បានធ្វើបច្ចុប្បន្នភាពការកំណត់រក្សាទុកស្វ័យប្រវត្តិ!',
          'success'
        );
        onDataChanged();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុក Webhook URL បានទេ!', 'error');
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleToggleAutoSync = async (nextVal: boolean) => {
    setMasterSheetAutoSync(nextVal);
    try {
      await apiPost('/api/sheets-archive/config', {
        masterSheetAutoSync: nextVal,
      });
      notify(
        nextVal
          ? 'បានបើកការរក្សាទុកទិន្នន័យទៅ Google Sheet ដោយស្វ័យប្រវត្តិ!'
          : 'បានផ្អាកការរក្សាទុកស្វ័យប្រវត្តិជាបណ្ដោះអាសន្ន។',
        'info'
      );
      onDataChanged();
    } catch {
      // ignore
    }
  };

  const handleAutoSyncNow = async () => {
    setTestingWebhook(true);
    try {
      // Save latest URL first if user typed a new one
      if (masterSheetWebhookUrl.trim() !== (settings?.masterSheetWebhookUrl || '').trim()) {
        await apiPost('/api/sheets-archive/config', {
          masterSheetWebhookUrl: masterSheetWebhookUrl.trim(),
          masterSheetAutoSync,
        });
      }
      const res = await apiPost<{
        success: boolean;
        syncedAt?: string;
        tabCount?: number;
        message?: string;
        settings?: AppSettings;
      }>('/api/sheets-archive/auto-sync-now', {});
      if (res.success) {
        if (res.syncedAt) setMasterSheetLastSync(res.syncedAt);
        setMasterSheetLastAutoError('');
        setPendingOpsCount(0);
        setRecentPendingOps([]);
        notify(res.message || 'បានរក្សាទុកទិន្នន័យទៅ Google Sheet ដោយស្វ័យប្រវត្តិជោគជ័យ!', 'success');
        await loadArchiveSummary();
        onDataChanged();
      } else {
        setMasterSheetLastAutoError(res.message || 'Sync failed');
        notify(res.message || 'មិនអាចរក្សាទុកទៅ Google Sheet បានទេ!', 'error');
      }
    } catch (err: any) {
      const msg = err?.message || 'មិនអាចតភ្ជាប់ទៅ Google Sheet Webhook បានទេ!';
      setMasterSheetLastAutoError(msg);
      notify(msg, 'error');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_AUTO_SYNC_CODE);
      notify('បានចម្លងកូដ Google Apps Script រួចរាល់! សូមបិទភ្ជាប់ក្នុង Extensions → Apps Script នៃ Google Sheet របស់អ្នក។', 'success');
    } catch {
      notify('មិនអាចចម្លងស្វ័យប្រវត្តិបានទេ សូមជ្រើសរើសកូដដោយដៃ។', 'warning');
    }
  };

  useEffect(() => {
    void loadArchiveSummary();
  }, [loadArchiveSummary]);
  const officialDtFmt = useMemo(
    () => getKhmerFormattedDates(undefined, orgInfo.placeShort),
    [orgInfo.placeShort]
  );

  const handleAuthExpired = useCallback(() => {
    clearGoogleAccessToken();
    setNeedsAuth(true);
    setGoogleUser(null);
    notify('សម័យចូលប្រើប្រាស់ Google បានផុតកំណត់ សូមចុច Sign in with Google ម្ដងទៀត!', 'warning');
  }, [notify]);

  const loadDriveFiles = useCallback(
    async (query = '') => {
      const token = await getGoogleAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingFiles(true);
      try {
        const list = await listGoogleSpreadsheets(token, query);
        setFiles(list);
      } catch (err: any) {
        if (err instanceof GoogleApiAuthError) {
          handleAuthExpired();
        } else {
          notify(err?.message || 'មិនអាចទាញបញ្ជី Google Sheets បានទេ!', 'error');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [handleAuthExpired, notify]
  );

  useEffect(() => {
    const unsub = initGoogleAuth(
      (gUser) => {
        setGoogleUser(gUser);
        setNeedsAuth(false);
        loadDriveFiles('');
      },
      () => {
        setGoogleUser(null);
        setNeedsAuth(true);
      }
    );
    return () => unsub();
  }, [loadDriveFiles]);

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    try {
      const res = await googleSignIn();
      if (res) {
        setGoogleUser(res.user);
        setNeedsAuth(false);
        notify(`ភ្ជាប់គណនី Google ជោគជ័យ (${res.user.email || res.user.displayName || 'Google'})!`, 'success');
        await loadDriveFiles('');
      }
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') {
        notify('បានបោះបង់ការចូលគណនី Google។', 'info');
      } else {
        notify(err?.message || 'មិនអាចភ្ជាប់គណនី Google បានទេ!', 'error');
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleLogout = async () => {
    await googleSignOut();
    setGoogleUser(null);
    setNeedsAuth(true);
    setFiles([]);
    setActiveMeta(null);
    setActiveTabTitle('');
    setRows([]);
    setDirty(false);
    notify('បានផ្តាច់ការភ្ជាប់គណនី Google រួចរាល់!', 'info');
  };

  const loadTabData = useCallback(
    async (spreadsheetId: string, tabTitle: string) => {
      const token = await getGoogleAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingSheet(true);
      try {
        const values = await readSheetValues(token, spreadsheetId, tabTitle);
        setActiveTabTitle(tabTitle);
        setRows(values);
        setDirty(false);
      } catch (err: any) {
        if (err instanceof GoogleApiAuthError) {
          handleAuthExpired();
        } else {
          notify(err?.message || 'មិនអាចអានទិន្នន័យ Tab នេះបានទេ!', 'error');
        }
      } finally {
        setLoadingSheet(false);
      }
    },
    [handleAuthExpired, notify]
  );

  const openSpreadsheet = useCallback(
    async (spreadsheetId: string) => {
      const token = await getGoogleAccessToken();
      if (!token) {
        setNeedsAuth(true);
        return;
      }
      setLoadingSheet(true);
      try {
        const meta = await getSpreadsheetMeta(token, spreadsheetId);
        setActiveMeta(meta);
        const firstTab = meta.sheets[0]?.title || '';
        if (firstTab) {
          const values = await readSheetValues(token, meta.spreadsheetId, firstTab);
          setActiveTabTitle(firstTab);
          setRows(values);
          setDirty(false);
        } else {
          setActiveTabTitle('');
          setRows([]);
          setDirty(false);
        }
      } catch (err: any) {
        if (err instanceof GoogleApiAuthError) {
          handleAuthExpired();
        } else {
          notify(err?.message || 'មិនអាចបើកឯកសារ Google Sheets នេះបានទេ!', 'error');
        }
      } finally {
        setLoadingSheet(false);
      }
    },
    [handleAuthExpired, notify]
  );

  useEffect(() => {
    if (!needsAuth && masterSheetId && !activeMeta && !autoOpenedMasterRef.current) {
      autoOpenedMasterRef.current = true;
      void openSpreadsheet(masterSheetId);
    }
  }, [needsAuth, masterSheetId, activeMeta, openSpreadsheet]);

  // Auto-detect provided v5.2 Google Sheet in user's Drive when no Master Sheet is linked yet
  const suggestedProvidedSheet = useMemo(() => {
    if (masterSheetId) return null;
    return (
      files.find((f) => /គ្រប់គ្រងវត្តមានផ្លូវការ|v5[,.]2|ស្រែណូយ/i.test(f.name || '')) || null
    );
  }, [files, masterSheetId]);

  // Detect if the user's spreadsheet already has an existing v5.2 Attendance tab so we update it in-place
  const detectAttendanceTabName = useCallback(
    async (token: string, meta: SpreadsheetMeta): Promise<string> => {
      const hasExplicitAttendance = meta.sheets.find((s) => s.title === 'Attendance');
      const firstTab = meta.sheets[0]?.title;
      if (firstTab) {
        try {
          const preview = await readSheetValues(token, meta.spreadsheetId, firstTab);
          const headerJoined = (preview[0] || []).join(' ');
          if (
            headerJoined.includes('កាលបរិច្ឆេទ') &&
            (headerJoined.includes('អត្តលេខ') || headerJoined.includes('ឈ្មោះ'))
          ) {
            return firstTab;
          }
        } catch {
          // fallback below
        }
      }
      if (hasExplicitAttendance) return hasExplicitAttendance.title;
      return 'Attendance';
    },
    []
  );

  const linkSpreadsheetAsMaster = async (targetMeta: SpreadsheetMeta) => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកចង់កំណត់ឯកសារ Google Sheet «${targetMeta.title}» ជាឃ្លាំងរក្សាទុកទិន្នន័យ និងប្រតិបត្តិការទាំងអស់របស់ប្រព័ន្ធ (Master Sheet — ${toKhmerNum(archivePreviewTabs.length || 25)} Tabs) មែនទេ?`,
      'កំណត់ Master Google Sheet',
      false
    );
    if (!ok) return;

    setLinkingMaster(true);
    try {
      const detectedAttTab = await detectAttendanceTabName(token, targetMeta);
      const url =
        targetMeta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${targetMeta.spreadsheetId}/edit`;
      const res = await apiPost<{ success: boolean; message: string }>('/api/sheets-archive/config', {
        masterSheetId: targetMeta.spreadsheetId,
        masterSheetName: targetMeta.title,
        masterSheetUrl: url,
        masterSheetAttendanceTab: detectedAttTab,
      });
      if (res.success) {
        setMasterSheetId(targetMeta.spreadsheetId);
        setMasterSheetName(targetMeta.title);
        setMasterSheetUrl(url);
        setMasterSheetAttendanceTab(detectedAttTab);
        notify(
          `${res.message} (Tab វត្តមាន v5.2៖ «${detectedAttTab}»)`,
          'success'
        );
        await loadArchiveSummary();
        onDataChanged();
      }
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចរក្សាទុក Master Sheet បានទេ!', 'error');
      }
    } finally {
      setLinkingMaster(false);
    }
  };

  const handleLinkActiveAsMasterSheet = async () => {
    if (!activeMeta) {
      notify('សូមបើកឯកសារ Google Sheet ដែលចង់កំណត់ជាឃ្លាំងមេជាមុនសិន!', 'warning');
      return;
    }
    await linkSpreadsheetAsMaster(activeMeta);
  };

  const handleLinkByUrlAsMasterSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractSpreadsheetId(masterLinkInput);
    if (!id) {
      notify('សូមបិទភ្ជាប់តំណភ្ជាប់ (URL) ឬលេខសម្គាល់ Google Sheet របស់អ្នក!', 'warning');
      return;
    }
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLinkingMaster(true);
    try {
      const meta = await getSpreadsheetMeta(token, id);
      setActiveMeta(meta);
      const firstTab = meta.sheets[0]?.title || '';
      if (firstTab) {
        const values = await readSheetValues(token, meta.spreadsheetId, firstTab);
        setActiveTabTitle(firstTab);
        setRows(values);
        setDirty(false);
      }
      setLinkingMaster(false);
      await linkSpreadsheetAsMaster(meta);
      setMasterLinkInput('');
    } catch (err: any) {
      setLinkingMaster(false);
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបើក Google Sheet តាមតំណភ្ជាប់នេះបានទេ!', 'error');
      }
    }
  };

  const handleLinkSuggestedProvidedSheet = async (file: DriveSpreadsheetFile) => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    setLinkingMaster(true);
    try {
      const meta = await getSpreadsheetMeta(token, file.id);
      setActiveMeta(meta);
      const firstTab = meta.sheets[0]?.title || '';
      if (firstTab) {
        const values = await readSheetValues(token, meta.spreadsheetId, firstTab);
        setActiveTabTitle(firstTab);
        setRows(values);
        setDirty(false);
      }
      setLinkingMaster(false);
      await linkSpreadsheetAsMaster(meta);
    } catch (err: any) {
      setLinkingMaster(false);
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបើកឯកសារ Google Sheet នេះបានទេ!', 'error');
      }
    }
  };

  const handleCreateMasterWarehouseSheet = async () => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const tabCountLabel = toKhmerNum(archivePreviewTabs.length || 25);
    const title = `${orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'} — ឃ្លាំងទិន្នន័យប្រព័ន្ធផ្លូវការ`;
    const ok = await confirmAction(
      `តើអ្នកចង់បង្កើតឯកសារ Master Google Sheet ថ្មីឈ្មោះ «${title}» ដែលមាន Tab គ្រប់ប្រតិបត្តិការ និងឯកសារទាំង ${tabCountLabel} របស់ប្រព័ន្ធ ហើយតភ្ជាប់ជាឃ្លាំងមេស្វ័យប្រវត្តិមែនទេ?`,
      `បង្កើត Master Google Sheet (${tabCountLabel} Tabs)`,
      false
    );
    if (!ok) return;

    setSyncingAll(true);
    setSyncProgress('កំពុងទាញទិន្នន័យប្រព័ន្ធទាំងអស់...');
    try {
      const archive = await apiGet<ArchiveExportResponse>('/api/sheets-archive/export');
      if (!archive.success || !archive.tabs?.length) {
        throw new Error('មិនអាចទាញទិន្នន័យប្រព័ន្ធសម្រាប់បម្រុងទុកបានទេ!');
      }
      setArchivePreviewTabs(archive.tabs);
      setSyncProgress(`កំពុងបង្កើត Master Google Sheet (${toKhmerNum(archive.tabs.length)} Tabs) លើ Google Drive...`);
      const tabTitles = archive.tabs.map((t) => t.tabName);
      const created = await createSpreadsheet(token, title, tabTitles);

      await writeSheetRangesBatch(
        token,
        created.spreadsheetId,
        archive.tabs.map((t) => ({ title: t.tabName, values: t.matrix })),
        (done, total) => {
          setSyncProgress(`កំពុងរក្សាទុកទិន្នន័យ (${toKhmerNum(done)}/${toKhmerNum(total)} Tabs)...`);
        }
      );

      const url = created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`;
      await apiPost('/api/sheets-archive/config', {
        masterSheetId: created.spreadsheetId,
        masterSheetName: created.title,
        masterSheetUrl: url,
        masterSheetLastSync: archive.generatedAt,
        masterSheetAttendanceTab: archive.tabs[0]?.tabName || 'Attendance',
      });

      setMasterSheetId(created.spreadsheetId);
      setMasterSheetName(created.title);
      setMasterSheetUrl(url);
      setMasterSheetLastSync(archive.generatedAt);
      setMasterSheetAttendanceTab(archive.tabs[0]?.tabName || 'Attendance');
      setPendingOpsCount(0);
      setRecentPendingOps([]);
      setActiveMeta(created);
      setActiveTabTitle(archive.tabs[0].tabName);
      setRows(archive.tabs[0].matrix.map((r) => r.map((c) => String(c ?? ''))));
      setDirty(false);
      await loadDriveFiles(fileSearch);
      await loadArchiveSummary();
      onDataChanged();
      notify(`បានបង្កើត និងរក្សាទុកទិន្នន័យប្រព័ន្ធទាំង ${toKhmerNum(archive.tabs.length)} Tabs ទៅ Master Sheet ជោគជ័យ!`, 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបង្កើត Master Google Sheet បានទេ!', 'error');
      }
    } finally {
      setSyncingAll(false);
      setSyncProgress('');
    }
  };

  const handleSyncAllToMasterSheet = async () => {
    const targetId = masterSheetId || activeMeta?.spreadsheetId || '';
    const targetName = masterSheetName || activeMeta?.title || 'Master Google Sheet';
    if (!targetId) {
      notify('សូមបិទភ្ជាប់ Link ឬបើក Google Sheet របស់អ្នក ហើយកំណត់ជា Master Sheet ឬចុច «បង្កើត Master Sheet ថ្មី» ជាមុនសិន!', 'warning');
      return;
    }
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    const totalTabsCount = archivePreviewTabs.length || 27;
    setSyncingAll(true);
    setSyncProgress(`កំពុងរៀបចំទិន្នន័យប្រព័ន្ធទាំង ${toKhmerNum(totalTabsCount)} Tabs...`);
    try {
      const archive = await apiGet<ArchiveExportResponse>('/api/sheets-archive/export');
      if (!archive.success || !archive.tabs?.length) {
        throw new Error('មិនអាចទាញទិន្នន័យពីប្រព័ន្ធបានទេ!');
      }

      setSyncProgress('កំពុងពិនិត្យរចនាសម្ព័ន្ធ Tab ក្នុង Google Sheet...');
      const meta = await getSpreadsheetMeta(token, targetId);
      const existingTitles = new Set(meta.sheets.map((s) => s.title));

      // Keep the user's original v5.2 Attendance tab name if present
      let effectiveAttTab = masterSheetAttendanceTab || archive.attendanceTabName || 'Attendance';
      if (!existingTitles.has(effectiveAttTab)) {
        effectiveAttTab = await detectAttendanceTabName(token, meta);
      }

      const finalTabs = archive.tabs.map((t) =>
        t.key === 'attendance' ? { ...t, tabName: effectiveAttTab } : t
      );
      setArchivePreviewTabs(finalTabs);

      const missingTabNames = finalTabs
        .map((t) => t.tabName)
        .filter((name) => !existingTitles.has(name));
      const existingToClear = finalTabs
        .map((t) => t.tabName)
        .filter((name) => existingTitles.has(name));

      const updatedSheets = [...meta.sheets];
      if (missingTabNames.length > 0) {
        setSyncProgress(`កំពុងបង្កើត Tab ថ្មីចំនួន ${toKhmerNum(missingTabNames.length)}...`);
        const addedTabs = await addSheetTabsBatch(token, targetId, missingTabNames);
        addedTabs.forEach((added) => {
          existingTitles.add(added.title);
          updatedSheets.push(added);
        });
      }

      if (existingToClear.length > 0) {
        setSyncProgress(`កំពុងសម្អាតទិន្នន័យចាស់ (${toKhmerNum(existingToClear.length)} Tabs)...`);
        await clearSheetRangesBatch(token, targetId, existingToClear);
      }

      await writeSheetRangesBatch(
        token,
        targetId,
        finalTabs.map((t) => ({ title: t.tabName, values: t.matrix })),
        (done, total) => {
          setSyncProgress(`កំពុងរក្សាទុកទិន្នន័យ (${toKhmerNum(done)}/${toKhmerNum(total)} Tabs)...`);
        }
      );

      const url = meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${meta.spreadsheetId}/edit`;
      await apiPost('/api/sheets-archive/config', {
        masterSheetId: meta.spreadsheetId,
        masterSheetName: meta.title,
        masterSheetUrl: url,
        masterSheetLastSync: archive.generatedAt,
        masterSheetAttendanceTab: effectiveAttTab,
      });

      setMasterSheetId(meta.spreadsheetId);
      setMasterSheetName(meta.title);
      setMasterSheetUrl(url);
      setMasterSheetLastSync(archive.generatedAt);
      setMasterSheetAttendanceTab(effectiveAttTab);
      setPendingOpsCount(0);
      setRecentPendingOps([]);
      setActiveMeta({ ...meta, sheets: updatedSheets });
      if (activeTabTitle && existingTitles.has(activeTabTitle)) {
        await loadTabData(meta.spreadsheetId, activeTabTitle);
      } else {
        await loadTabData(meta.spreadsheetId, finalTabs[0].tabName);
      }
      await loadArchiveSummary();
      onDataChanged();
      notify(
        `បានរក្សាទុកប្រតិបត្តិការ និងឯកសារប្រព័ន្ធទាំង ${toKhmerNum(finalTabs.length)} Tabs ទៅកាន់ «${meta.title}» ជោគជ័យ!`,
        'success'
      );
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចរក្សាទុកទិន្នន័យទៅ Master Sheet បានទេ!', 'error');
      }
    } finally {
      setSyncingAll(false);
      setSyncProgress('');
    }
  };

  const handleOpenByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      notify('សូមបញ្ចូលតំណភ្ជាប់ (URL) ឬលេខសម្គាល់ Google Sheet!', 'warning');
      return;
    }
    await openSpreadsheet(id);
  };

  const colCount = useMemo(() => {
    const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    return Math.max(maxCols, 4);
  }, [rows]);

  const handleCellChange = (rIdx: number, cIdx: number, val: string) => {
    setRows((prev) => {
      const next = prev.map((r) => [...r]);
      while (next.length <= rIdx) next.push([]);
      while (next[rIdx].length <= cIdx) next[rIdx].push('');
      next[rIdx][cIdx] = val;
      return next;
    });
    setDirty(true);
  };

  const handleAddEmptyRow = () => {
    setRows((prev) => [...prev, new Array(colCount).fill('')]);
    setDirty(true);
  };

  const handleDeleteLocalRow = async (rIdx: number) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបជួរទី ${toKhmerNum(rIdx + 1)} ចេញពីតារាងនេះ (បន្ទាប់មកចុចរក្សាទុកដើម្បីអនុវត្តលើ Google Sheets) មែនទេ?`,
      'លុបជួរទិន្នន័យ'
    );
    if (!ok) return;
    setRows((prev) => prev.filter((_, idx) => idx !== rIdx));
    setDirty(true);
  };

  const handleSaveSheetChanges = async () => {
    if (!activeMeta || !activeTabTitle) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់រក្សាទុក និងជំនួសទិន្នន័យចំនួន ${toKhmerNum(rows.length)} ជួរ ទៅកាន់ Tab «${activeTabTitle}» ក្នុងឯកសារ Google Sheets «${activeMeta.title}» មែនទេ?`,
      'បញ្ជាក់ការកែប្រែ Google Sheets',
      false
    );
    if (!ok) return;

    setSavingSheet(true);
    try {
      await clearSheetValues(token, activeMeta.spreadsheetId, activeTabTitle);
      if (rows.length > 0) {
        const res = await writeSheetValues(token, activeMeta.spreadsheetId, activeTabTitle, rows);
        notify(
          `បានរក្សាទុកទិន្នន័យ ${toKhmerNum(res.updatedRows)} ជួរ (${toKhmerNum(res.updatedCells)} ក្រឡា) ទៅ Google Sheets ជោគជ័យ!`,
          'success'
        );
      } else {
        notify(`បានសម្អាតទិន្នន័យក្នុង Tab «${activeTabTitle}» ជោគជ័យ!`, 'success');
      }
      setDirty(false);
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'រក្សាទុកទៅ Google Sheets មិនជោគជ័យ!', 'error');
      }
    } finally {
      setSavingSheet(false);
    }
  };

  const handleClearTab = async () => {
    if (!activeMeta || !activeTabTitle) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបទិន្នន័យទាំងអស់ (${toKhmerNum(rows.length)} ជួរ) ចេញពី Tab «${activeTabTitle}» ក្នុងឯកសារ «${activeMeta.title}» មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។`,
      'សម្អាតទិន្នន័យ Google Sheets',
      true
    );
    if (!ok) return;

    setSavingSheet(true);
    try {
      await clearSheetValues(token, activeMeta.spreadsheetId, activeTabTitle);
      setRows([]);
      setDirty(false);
      notify(`បានសម្អាត Tab «${activeTabTitle}» ជោគជ័យ!`, 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចសម្អាត Tab បានទេ!', 'error');
      }
    } finally {
      setSavingSheet(false);
    }
  };

  const handleAddTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMeta || !newTabName.trim()) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const cleanName = newTabName.trim();
    const ok = await confirmAction(
      `តើអ្នកចង់បង្កើត Tab ថ្មីឈ្មោះ «${cleanName}» ក្នុងឯកសារ «${activeMeta.title}» មែនទេ?`,
      'បង្កើត Tab ថ្មី',
      false
    );
    if (!ok) return;

    setSavingSheet(true);
    try {
      const added = await addSheetTab(token, activeMeta.spreadsheetId, cleanName);
      setActiveMeta((prev) => (prev ? { ...prev, sheets: [...prev.sheets, added] } : prev));
      setNewTabName('');
      await loadTabData(activeMeta.spreadsheetId, added.title);
      notify(`បានបង្កើត Tab «${added.title}» ជោគជ័យ!`, 'success');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបង្កើត Tab ថ្មីបានទេ!', 'error');
      }
    } finally {
      setSavingSheet(false);
    }
  };

  const handleCreateEmptySpreadsheet = async () => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const title = newSheetTitle.trim() || `${orgInfo.orgName} — Google Sheet`;
    const ok = await confirmAction(
      `តើអ្នកចង់បង្កើតឯកសារ Google Sheets ថ្មីឈ្មោះ «${title}» នៅក្នុង Google Drive របស់អ្នកមែនទេ?`,
      'បង្កើត Google Sheet ថ្មី',
      false
    );
    if (!ok) return;

    setCreatingSheet(true);
    try {
      const created = await createSpreadsheet(token, title, ['ទិន្នន័យសាលា']);
      notify(`បានបង្កើតឯកសារ Google Sheets «${created.title}» ជោគជ័យ!`, 'success');
      await loadDriveFiles(fileSearch);
      setActiveMeta(created);
      setActiveTabTitle(created.sheets[0]?.title || 'ទិន្នន័យសាលា');
      setRows([]);
      setDirty(false);
      setPanel('browser');
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបង្កើត Google Sheet ថ្មីបានទេ!', 'error');
      }
    } finally {
      setCreatingSheet(false);
    }
  };

  const buildSchoolDatasetMatrix = async (
    dataset: SyncDataset
  ): Promise<{ title: string; tabName: string; matrix: (string | number)[][] }> => {
    if (dataset === 'infor') {
      const res = await apiGet<{ success: boolean; headers: string[]; records: InforRecord[] }>(
        `/api/infor?isAdmin=${user.isAdmin}&userName=${encodeURIComponent(user.nameKh)}`
      );
      const hdrs = (res.headers || []).slice(0, 26); // exclude base64 signature col AA
      const dataRows = (res.records || []).map((r) =>
        hdrs.map((_, i) => (i === 13 ? '' : r.values[i] || ''))
      );
      return {
        title: `${orgInfo.orgName} — បញ្ជីបុគ្គលិក INFOR (${getTodayYMDLocal()})`,
        tabName: 'INFOR',
        matrix: [hdrs, ...dataRows],
      };
    }

    const archive = await apiGet<{ success: boolean; tabs: ArchiveTabPayload[] }>('/api/sheets-archive/export');
    const matched = (archive.tabs || []).find((t) => t.key === dataset);
    if (matched) {
      return {
        title: `${orgInfo.orgName} — ${matched.label} (${getTodayYMDLocal()})`,
        tabName: matched.tabName,
        matrix: matched.matrix,
      };
    }

    // Fallback attendance v5.2 matrix
    const header = [
      'កាលបរិច្ឆេទ',
      'ម៉ោង',
      'អត្តលេខ (ID)',
      'វេន',
      'ប្រភេទ',
      'ចម្ងាយពីទីតាំង (ម៉ែត្រ)',
      'ស្ថានភាពម៉ោង',
      'វិធីសាស្ត្រ',
      'មូលហេតុពិសេស',
    ];
    const dataRows = attendance.map((a) => [
      a.date,
      a.time,
      a.employee,
      a.session,
      a.type,
      a.distance || '0 m',
      a.status,
      a.method || '',
      a.reason || '',
    ]);
    return {
      title: `${orgInfo.orgName} — ប្រវត្តិវត្តមាន (${getTodayYMDLocal()})`,
      tabName: 'Attendance',
      matrix: [header, ...dataRows],
    };
  };

  const handlePushSchoolData = async () => {
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    setPushing(true);
    try {
      const { title, tabName, matrix } = await buildSchoolDatasetMatrix(pushDataset);
      const dataRowCount = Math.max(0, matrix.length - 1);

      if (pushTargetMode === 'active') {
        if (!activeMeta || !activeTabTitle) {
          notify('សូមបើកឯកសារ Google Sheets និងជ្រើសរើស Tab ជាមុនសិន!', 'warning');
          return;
        }
        const ok = await confirmAction(
          `តើអ្នកពិតជាចង់សរសេរជាន់ទិន្នន័យចំនួន ${toKhmerNum(dataRowCount)} ជួរ ទៅកាន់ Tab «${activeTabTitle}» ក្នុងឯកសារ «${activeMeta.title}» មែនទេ?`,
          'បញ្ជាក់ការផ្ញើទិន្នន័យទៅ Google Sheets',
          true
        );
        if (!ok) return;

        await clearSheetValues(token, activeMeta.spreadsheetId, activeTabTitle);
        await writeSheetValues(token, activeMeta.spreadsheetId, activeTabTitle, matrix);
        notify(`បានផ្ញើទិន្នន័យ ${toKhmerNum(dataRowCount)} ជួរ ទៅ Tab «${activeTabTitle}» ជោគជ័យ!`, 'success');
        await loadTabData(activeMeta.spreadsheetId, activeTabTitle);
        setPanel('browser');
      } else {
        const ok = await confirmAction(
          `តើអ្នកពិតជាចង់បង្កើតឯកសារ Google Sheets ថ្មីឈ្មោះ «${title}» និងផ្ញើទិន្នន័យចំនួន ${toKhmerNum(dataRowCount)} ជួរ ទៅក្នុង Google Drive របស់អ្នកមែនទេ?`,
          'បង្កើត និងផ្ញើទិន្នន័យទៅ Google Sheets',
          false
        );
        if (!ok) return;

        const created = await createSpreadsheet(token, title, [tabName]);
        await writeSheetValues(token, created.spreadsheetId, tabName, matrix);
        notify(`បានបង្កើត Google Sheets «${created.title}» និងផ្ញើ ${toKhmerNum(dataRowCount)} ជួរជោគជ័យ!`, 'success');
        await loadDriveFiles(fileSearch);
        setActiveMeta(created);
        setActiveTabTitle(tabName);
        setRows(matrix.map((r) => r.map((c) => String(c ?? ''))));
        setDirty(false);
        setPanel('browser');
      }
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចផ្ញើទិន្នន័យទៅ Google Sheets បានទេ!', 'error');
      }
    } finally {
      setPushing(false);
    }
  };

  const handleImportFromOpenSheet = async () => {
    if (!canAccessSheetImport) {
      notify('មានតែ Admin ឬអ្នកមានសិទ្ធិតួនាទីប៉ុណ្ណោះដែលអាចនាំចូលទិន្នន័យពី Google Sheets ចូលប្រព័ន្ធបាន!', 'warning');
      return;
    }
    if (!activeMeta || !activeTabTitle || rows.length < 2) {
      notify('សូមបើកឯកសារ Google Sheets ដែលមានយ៉ាងតិច ២ ជួរ (ក្បាលតារាង + ទិន្នន័យ) ជាមុនសិន!', 'warning');
      return;
    }

    const rowCount = rows.length - 1;
    const targetLabel =
      importTarget === 'infor'
        ? 'ព័ត៌មានបុគ្គលិក (INFOR)'
        : importTarget === 'attendance'
        ? 'ប្រវត្តិវត្តមាន (Attendance v5.2)'
        : importTarget === 'missions'
        ? 'បញ្ជីបេសកកម្ម (Missions)'
        : importTarget === 'students'
        ? 'ទិន្នន័យសិស្ស (Students_Infor)'
        : 'បញ្ជីសៀវភៅបណ្ណាល័យ (Library_Books)';

    const ok = await confirmAction(
      `ការនាំចូលទិន្នន័យចំនួន ${toKhmerNum(rowCount)} ជួរ ពី Google Sheets «${activeMeta.title}» (Tab: ${activeTabTitle}) នឹងលុបទិន្នន័យចាស់ចេញពី «${targetLabel}» ទាំងអស់មុននឹងបញ្ចូលទិន្នន័យថ្មី។\n\nតើអ្នកយល់ព្រមបន្តដែរឬទេ?`,
      'បញ្ជាក់ការនាំចូល (លុបទិន្នន័យចាស់)',
      true
    );
    if (!ok) return;

    setImporting(true);
    try {
      if (importTarget === 'infor') {
        const rawText = matrixToTsv(rows);
        const res = await apiPost<{ success: boolean; message: string }>('/api/infor/import', {
          isAdmin: true,
          rawText,
          mode: 'replace',
        });
        notify(res.message, res.success ? 'success' : 'error');
        if (res.success) {
          await loadArchiveSummary();
          onDataChanged();
        }
        return;
      }

      if (importTarget === 'students') {
        const rawText = matrixToTsv(rows);
        const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/import', {
          isAdmin: true,
          rawText,
          mode: 'replace',
        });
        notify(res.message, res.success ? 'success' : 'error');
        if (res.success) {
          await loadArchiveSummary();
          onDataChanged();
        }
        return;
      }

      const headerRow = rows[0].map((h) => h.trim());
      const objects: Record<string, string>[] = rows.slice(1).map((r) => {
        const obj: Record<string, string> = {};
        headerRow.forEach((h, i) => {
          if (h) obj[h] = String(r[i] ?? '').trim();
        });
        return obj;
      });

      if (importTarget === 'missions') {
        const res = await apiPost<{ success: boolean; message: string }>('/api/missions/import', {
          isAdmin: true,
          mode: 'replace',
          rows: objects,
        });
        notify(res.message, res.success ? 'success' : 'error');
        if (res.success) {
          await loadArchiveSummary();
          onDataChanged();
        }
        return;
      }

      if (importTarget === 'lib_books') {
        const res = await apiPost<{ success: boolean; message: string }>(
          '/api/sheets-archive/import-library-books',
          {
            isAdmin: true,
            mode: 'replace',
            rows: objects,
          }
        );
        notify(res.message, res.success ? 'success' : 'error');
        if (res.success) {
          await loadArchiveSummary();
          onDataChanged();
        }
        return;
      }

      // Attendance import (supports both standard & v5.2 Google Sheet headers)
      const pick = (r: Record<string, string>, keys: string[]) => {
        for (const k of keys) {
          if (r[k]?.trim()) return r[k].trim();
          const trimmedMatch = Object.keys(r).find((rk) => rk.trim() === k.trim());
          if (trimmedMatch && r[trimmedMatch]?.trim()) return r[trimmedMatch].trim();
        }
        return '';
      };
      const attRows: MasterImportRowInput[] = objects
        .map((r) => ({
          date: pick(r, ['date', 'កាលបរិច្ឆេទ', 'ថ្ងៃទី']),
          time: pick(r, ['time', 'ម៉ោង']) || '07:00:00',
          employee: pick(r, ['employee', 'អត្តលេខ (ID)', 'ឈ្មោះបុគ្គលិក', 'គោត្តនាម និងនាម', 'គោត្តនាម-នាម']),
          session: pick(r, ['session', 'វេន']) || 'វេនព្រឹក',
          type: pick(r, ['type', 'ប្រភេទ']) || 'ចូល',
          distance: pick(r, ['distance', 'ចម្ងាយពីទីតាំង (ម៉ែត្រ)', 'ចម្ងាយ']) || '0 m',
          status: pick(r, ['status', 'ស្ថានភាពម៉ោង', 'ស្ថានភាព']) || 'ទាន់ពេល',
          method: pick(r, ['method', 'វិធីសាស្ត្រ']) || 'Google Sheets Import',
          reason: pick(r, ['reason', 'មូលហេតុពិសេស', 'ផ្សេងៗ']),
        }))
        .filter((r) => r.date && r.employee);

      if (!attRows.length) {
        notify('មិនរកឃើញជួរឈរ «កាលបរិច្ឆេទ» និង «អត្តលេខ (ID) / ឈ្មោះបុគ្គលិក» ក្នុង Tab នេះទេ!', 'warning');
        return;
      }

      const res = await apiPost<{ success: boolean; message: string }>('/api/master-data/import', {
        isAdmin: true,
        mode: 'replace',
        rows: attRows,
      });
      notify(res.message, res.success ? 'success' : 'error');
      if (res.success) onDataChanged();
    } catch (err: any) {
      notify(err?.message || 'នាំចូលទិន្នន័យមិនជោគជ័យ!', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleLinkOpenSheetAsStudentAutoSync = async () => {
    if (!user.isAdmin || !activeMeta) return;
    const sheetUrl =
      activeMeta.spreadsheetUrl?.trim() ||
      `https://docs.google.com/spreadsheets/d/${activeMeta.spreadsheetId}/edit`;
    const activeTabMeta = activeMeta.sheets.find((s) => s.title === activeTabTitle);
    const gid = activeTabMeta ? String(activeTabMeta.sheetId) : '';
    const ok = await confirmAction(
      `ភ្ជាប់ Google Sheet «${activeMeta.title}» (Tab: ${activeTabTitle || 'Auto'}) ជាប្រភព Auto-Sync ទិន្នន័យសិស្ស?\n\nរាល់ពេលទិន្នន័យសិស្សក្នុង Sheet នេះត្រូវបានកែប្រែ ប្រព័ន្ធនឹងទាញយកមកធ្វើបច្ចុប្បន្នភាពដោយស្វ័យប្រវត្តិ (សូមប្រាកដថា Sheet ត្រូវបាន Share ជា Viewer ឬ Publish to web ជា CSV)។`,
      'ភ្ជាប់ Auto-Sync ទិន្នន័យសិស្ស',
      false
    );
    if (!ok) return;
    setLinkingStudentAutoSync(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
      }>('/api/homeroom/live-sheet/config', {
        url: sheetUrl,
        sheetName: activeTabTitle || '',
        gid,
        syncMode: 'replace',
        pollIntervalMinutes: 5,
        enabled: true,
        syncNow: true,
      });
      notify(res.message || 'បានភ្ជាប់ Auto-Sync ទិន្នន័យសិស្សជោគជ័យ!', res.success ? 'success' : 'warning');
      if (res.success) {
        await loadArchiveSummary();
        onDataChanged();
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចភ្ជាប់ Auto-Sync បានទេ!', 'error');
    } finally {
      setLinkingStudentAutoSync(false);
    }
  };

  const handleAppendQuickSampleRow = async () => {
    if (!activeMeta || !activeTabTitle) return;
    const token = await getGoogleAccessToken();
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    const newRow = [getTodayYMDLocal(), user.nameKh, user.duty || 'បុគ្គលិក', ''];
    const ok = await confirmAction(
      `តើអ្នកចង់បន្ថែមជួរថ្មី ១ ជួរនៅចុងបញ្ចប់នៃ Tab «${activeTabTitle}» ក្នុង «${activeMeta.title}» មែនទេ?`,
      'បន្ថែមជួរទៅ Google Sheets',
      false
    );
    if (!ok) return;

    setSavingSheet(true);
    try {
      await appendSheetRow(token, activeMeta.spreadsheetId, activeTabTitle, newRow);
      notify('បានបន្ថែមជួរថ្មីទៅ Google Sheets ជោគជ័យ!', 'success');
      await loadTabData(activeMeta.spreadsheetId, activeTabTitle);
    } catch (err: any) {
      if (err instanceof GoogleApiAuthError) {
        handleAuthExpired();
      } else {
        notify(err?.message || 'មិនអាចបន្ថែមជួរបានទេ!', 'error');
      }
    } finally {
      setSavingSheet(false);
    }
  };

  const filteredRowEntries = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    return rows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row, idx }) => {
        if (!q || idx === 0) return true;
        return row.join(' ').toLowerCase().includes(q);
      });
  }, [rows, rowSearch]);

  const launcherItems: LauncherItem[] = [
    {
      id: 'browser',
      label: 'បើក & កែប្រែ Sheets',
      desc: 'បើកមើល កែប្រែក្រឡា បង្កើត Google Sheet ថ្មី និងគ្រប់គ្រងឃ្លាំងទិន្នន័យ ២៧ Tabs',
      icon: Table2,
      colorKey: 'emerald',
    },
    {
      id: 'push',
      label: 'ផ្ញើទិន្នន័យសាលា → Sheets',
      desc: 'បញ្ជូនទិន្នន័យវត្តមាន បុគ្គលិក កាលវិភាគ ច្បាប់ និងបេសកកម្មទៅ Google Sheets',
      icon: Upload,
      colorKey: 'blue',
    },
    ...(canAccessSheetImport
      ? [
          {
            id: 'import',
            label: 'នាំចូលពី Sheets → ប្រព័ន្ធ',
            desc: 'ទាញទិន្នន័យពី Google Sheets ចូលមកក្នុងមូលដ្ឋានទិន្នន័យសាលា',
            icon: Download,
            colorKey: 'indigo',
          } satisfies LauncherItem,
        ]
      : []),
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === panel)?.label || launcherItems[0].label;

  const googleSessionControls =
    !needsAuth && googleUser ? (
      <>
        <button
          type="button"
          onClick={() => loadDriveFiles(fileSearch)}
          disabled={loadingFiles}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
          <span>ផ្ទុកបញ្ជីឡើងវិញ</span>
        </button>
        <button
          type="button"
          onClick={handleGoogleLogout}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>ផ្តាច់ Google</span>
        </button>
      </>
    ) : null;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="តភ្ជាប់ និងគ្រប់គ្រង Google Sheets"
          subtitle={
            googleUser
              ? `ភ្ជាប់ជាមួយ ${googleUser.email || googleUser.displayName} · អាន កែប្រែ និងផ្ទេរទិន្នន័យសាលា`
              : 'អាន កែប្រែ បង្កើត និងផ្ទេរទិន្នន័យសាលាទៅ-មកជាមួយ Google Sheets'
          }
          headerIcon={<FileSpreadsheet className="w-6 h-6" />}
          headerColorKey="emerald"
          columns={canAccessSheetImport ? 3 : 2}
          items={launcherItems}
          onSelect={(id) => {
            if (id === 'browser' || id === 'push' || (id === 'import' && canAccessSheetImport)) {
              setPanel(id);
              setShowLauncher(false);
            }
          }}
          topRightExtra={googleSessionControls}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="Google Sheets"
            rightExtra={
              <>
                {!needsAuth && activeMeta?.spreadsheetUrl && (
                  <a
                    href={activeMeta.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>បើកក្នុង Google Sheets</span>
                  </a>
                )}
                {googleSessionControls}
              </>
            }
          />

      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">

        {/* ZERO-LOGIN AUTOMATIC BACKGROUND GOOGLE SHEET WAREHOUSE (WORKS WITHOUT SIGN IN GOOGLE OR CLICKING SAVE) */}
        <div className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/80 via-white to-emerald-50/50 p-4 md:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-teal-950">
                  <Zap className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>
                    រក្សាទុកទិន្នន័យទៅ Google Sheet ឃ្លាំងទិន្នន័យដោយស្វ័យប្រវត្តិ ({toKhmerNum(archivePreviewTabs.length || 27)} Tabs · មិនបាច់ភ្ជាប់ Google ឬចុចរក្សាទុក)
                  </span>
                </span>
                {(masterSheetWebhookUrl.trim() || hasEnvWebhook) && masterSheetAutoSync ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                    <CheckCircle2 className="w-3 h-3" />
                    កំពុងដំណើរការស្វ័យប្រវត្តិ
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                    តភ្ជាប់ Webhook ម្ដង ប្រើស្វ័យប្រវត្តិរហូត
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                រាល់ពេលមានប្រតិបត្តិការថ្មី (វត្តមាន, សិស្ស, បណ្ណាល័យ, អ្នកចូលអានតាមថ្នាក់, ស្ថិតិបណ្ណាល័យឌីជីថល, អាហារូបករណ៍, ប្រឡង...) ម៉ាស៊ីនមេនឹងរក្សាទុកទិន្នន័យទាំង{' '}
                <strong>{toKhmerNum(archivePreviewTabs.length || 27)} សន្លឹក</strong> ចូល Google Sheet ឃ្លាំងទិន្នន័យរបស់សាលាដោយស្វ័យប្រវត្តិក្នុងផ្ទៃខាងក្រោយ ដោយមិនបាច់សួរ មិនបាច់ចុចរក្សាទុក និងមិនបាច់ចូលគណនី Google ឡើយ។
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-0.5">
                {masterSheetLastSync && (
                  <span className="text-slate-600 font-mono-num">
                    រក្សាទុកស្វ័យប្រវត្តិចុងក្រោយ៖{' '}
                    <strong className="text-teal-800">{masterSheetLastSync}</strong>
                  </span>
                )}
                {masterSheetUrl && (
                  <a
                    href={masterSheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-bold"
                  >
                    <ExternalLink className="w-3 h-3" />
                    បើក Google Sheet ឃ្លាំងទិន្នន័យ
                  </a>
                )}
                {masterSheetLastAutoError && (
                  <span className="text-rose-700 font-semibold">
                    កំណត់សម្គាល់៖ {masterSheetLastAutoError}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-xs font-bold text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={masterSheetAutoSync}
                  onChange={(e) => void handleToggleAutoSync(e.target.checked)}
                  className="w-4 h-4 accent-teal-700 rounded"
                />
                <span>រក្សាទុកស្វ័យប្រវត្តិ</span>
              </label>
            </div>
          </div>

          <form onSubmit={handleSaveWebhookConfig} className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
            <div className="lg:col-span-7 space-y-1">
              <label className="block text-[11px] font-bold text-slate-700">
                Google Apps Script Web App URL (តភ្ជាប់ឃ្លាំង Google Sheet ដោយមិនបាច់ Login Google)
              </label>
              <input
                type="url"
                value={masterSheetWebhookUrl}
                onChange={(e) => setMasterSheetWebhookUrl(e.target.value)}
                placeholder={
                  hasEnvWebhook
                    ? 'បានកំណត់ក្នុង Server Environment រួចរាល់ (អាចបញ្ចូល URL ថ្មីដើម្បីប្ដូរ)'
                    : 'https://script.google.com/macros/s/AKfycb.../exec'
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingWebhook}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingWebhook ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក URL ស្វ័យប្រវត្តិ'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleAutoSyncNow()}
                disabled={testingWebhook || (!masterSheetWebhookUrl.trim() && !hasEnvWebhook)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-xl border border-teal-300 bg-white hover:bg-teal-50 text-teal-900 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingWebhook ? 'animate-spin' : ''}`} />
                <span>{testingWebhook ? 'កំពុងបញ្ជូន...' : 'បញ្ជូនឥឡូវ'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAppsScriptCode((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-2 min-h-[36px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
              >
                <Code2 className="w-3.5 h-3.5 text-teal-700" />
                <span>{showAppsScriptCode ? 'លាក់កូដ' : 'កូដតភ្ជាប់ ១ នាទី'}</span>
              </button>
            </div>
          </form>

          {showAppsScriptCode && (
            <div className="rounded-xl border border-slate-200 bg-slate-900 text-slate-100 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-teal-300">
                  ជំហានតភ្ជាប់ម្ដងគត់៖ បើក Google Sheet របស់សាលា → Extensions → Apps Script → បិទភ្ជាប់កូដ → Deploy (Web app · Anyone) → ចម្លង URL មកដាក់ខាងលើ
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopyAppsScript()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  ចម្លងកូដ
                </button>
              </div>
              <pre className="text-[11px] font-mono overflow-x-auto max-h-56 p-2.5 rounded-lg bg-slate-950 text-emerald-200 leading-relaxed">
                {APPS_SCRIPT_AUTO_SYNC_CODE}
              </pre>
            </div>
          )}

          {/* Compact Live 27-Tab Overview */}
          {archivePreviewTabs.length > 0 && (
            <div className="pt-1 border-t border-teal-100/80 flex flex-wrap gap-1.5">
              {archivePreviewTabs.map((t) => (
                <span
                  key={t.key}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] text-slate-700 tabular-nums"
                  title={t.tabName}
                >
                  <span className="font-semibold">{t.label}</span>
                  <span className="text-teal-700 font-bold">({toKhmerNum(t.rows)})</span>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Auth Gate: Optional Google Drive Browser & Direct Editor */}
        {needsAuth ? (
          <div className="border border-slate-200 bg-slate-50/70 rounded-xl p-5 md:p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center mx-auto text-emerald-700">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="max-w-lg mx-auto space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                បើកមើល ឬកែប្រែ Google Sheets ផ្ទាល់ក្នុងកម្មវិធី (ជម្រើសបន្ថែម)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                សម្រាប់ការរក្សាទុកស្វ័យប្រវត្តិខាងលើមិនបាច់ចូលគណនី Google ទេ។ ប្រសិនបើអ្នកចង់បើកមើលតារាង កែប្រែក្រឡាផ្ទាល់ ឬនាំចូលទិន្នន័យពី Google Drive សូមភ្ជាប់គណនី Google ខាងក្រោម។
              </p>
            </div>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isLoggingIn}
                className="gsi-material-button inline-flex items-center gap-3 px-5 py-2.5 min-h-[44px] rounded-full bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-300 shadow-xs text-slate-800 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="w-5 h-5 block"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap">
                  {isLoggingIn ? 'កំពុងភ្ជាប់គណនី Google...' : 'Sign in with Google'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Master Google Sheet Central Warehouse Card */}
            <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-emerald-950">
                      <Database className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>ឃ្លាំងរក្សាទុកឯកសារ និងប្រតិបត្តិការប្រព័ន្ធ (Master Google Sheet · {toKhmerNum(archivePreviewTabs.length || 25)} Tabs)</span>
                    </span>
                    {masterSheetId && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        បានតភ្ជាប់ឃ្លាំងមេ
                      </span>
                    )}
                    {pendingOpsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowPendingOps((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 text-[11px] font-bold transition-colors"
                      >
                        <Clock className="w-3 h-3" />
                        <span>មានប្រតិបត្តិការថ្មី {toKhmerNum(pendingOpsCount)} រង់ចាំរក្សាទុក</span>
                        {showPendingOps ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    រាល់ប្រតិបត្តិការ និងឯកសារទាំងអស់ក្នុងប្រព័ន្ធ ({toKhmerNum(archivePreviewTabs.length || 25)} Tabs៖ វត្តមាន v5.2, កំណត់ត្រាប្រតិបត្តិការសរុប, បុគ្គលិក, កាលវិភាគ, ច្បាប់, បេសកកម្ម, ថវិកា-សម្ភារៈ, របាយការណ៍, មតិកែលម្អ, ប្រជុំ, សិស្ស, វត្តមានសិស្ស, ពិន្ទុប្រឡង, អាហារូបករណ៍ មជជ, SEC_School, អធិការកិច្ច, ដីកា, ជូនដំណឹង, និងបណ្ណាល័យទាំង ៧ ផ្នែក) ត្រូវបានរៀបចំសម្រាប់រក្សាទុក ឆែកមើល និងកែប្រែក្នុង Google Sheet តែមួយ។
                  </p>
                  {masterSheetId ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-0.5">
                      <span className="font-bold text-slate-900">
                        ឯកសារឃ្លាំងមេ៖ <span className="text-emerald-800">{masterSheetName || masterSheetId}</span>
                      </span>
                      <span className="text-slate-500">
                        Tab វត្តមាន៖ <span className="font-semibold text-slate-700">{masterSheetAttendanceTab}</span>
                      </span>
                      {masterSheetLastSync && (
                        <span className="text-slate-500 font-mono-num">
                          រក្សាទុកចុងក្រោយ៖ {masterSheetLastSync}
                        </span>
                      )}
                      {masterSheetUrl && (
                        <a
                          href={masterSheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-bold underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>បើកលើ Google Sheets</span>
                        </a>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs font-semibold text-amber-800">
                      មិនទាន់បានកំណត់ Master Google Sheet ទេ — សូមបិទភ្ជាប់ Link Google Sheet របស់អ្នក (ឧ. គ្រប់គ្រងវត្តមានផ្លូវការ v5,2) ខាងក្រោម ឬចុច «បង្កើត Master Sheet ថ្មី»។
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {masterSheetId && activeMeta?.spreadsheetId !== masterSheetId && (
                    <button
                      type="button"
                      onClick={() => openSpreadsheet(masterSheetId)}
                      disabled={loadingSheet || syncingAll}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 text-xs font-bold whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>បើក Master Sheet</span>
                    </button>
                  )}
                  {activeMeta && activeMeta.spreadsheetId !== masterSheetId && (
                    <button
                      type="button"
                      onClick={handleLinkActiveAsMasterSheet}
                      disabled={syncingAll || linkingMaster}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold whitespace-nowrap"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>កំណត់ឯកសារកំពុងបើកជាឃ្លាំងមេ</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCreateMasterWarehouseSheet}
                    disabled={syncingAll}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-emerald-700" />
                    <span>បង្កើត Master Sheet ថ្មី ({toKhmerNum(archivePreviewTabs.length || 25)} Tabs)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncAllToMasterSheet}
                    disabled={syncingAll || (!masterSheetId && !activeMeta)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-bold whitespace-nowrap shadow-xs"
                  >
                    <CloudUpload className={`w-4 h-4 ${syncingAll ? 'animate-pulse' : ''}`} />
                    <span>
                      {syncingAll
                        ? 'កំពុងរក្សាទុកទិន្នន័យ...'
                        : `រក្សាទុកប្រតិបត្តិការទាំងអស់ (${toKhmerNum(archivePreviewTabs.length || 25)} Tabs) → Master Sheet`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Auto-detected Provided Sheet Banner */}
              {suggestedProvidedSheet && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                    <span className="text-amber-950 font-semibold truncate">
                      រកឃើញឯកសារ Google Sheet របស់អ្នកក្នុង Drive៖{' '}
                      <strong className="font-extrabold">{suggestedProvidedSheet.name}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={linkingMaster}
                    onClick={() => handleLinkSuggestedProvidedSheet(suggestedProvidedSheet)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold whitespace-nowrap shrink-0"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>តភ្ជាប់ឯកសារនេះជាឃ្លាំងមេ</span>
                  </button>
                </div>
              )}

              {/* Direct Link-by-URL/ID as Master Warehouse Sheet */}
              <form
                onSubmit={handleLinkByUrlAsMasterSheet}
                className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-100 text-xs"
              >
                <label className="font-bold text-slate-700 whitespace-nowrap flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-emerald-700" />
                  <span>ភ្ជាប់ Google Sheet ផ្ដល់ឱ្យ (URL ឬ ID) ជាឃ្លាំងមេ៖</span>
                </label>
                <input
                  type="text"
                  value={masterLinkInput}
                  onChange={(e) => setMasterLinkInput(e.target.value)}
                  placeholder="បិទភ្ជាប់ Link Google Sheet (ឧ. https://docs.google.com/spreadsheets/d/...)"
                  className="flex-1 min-w-[220px] px-3 py-1.5 min-h-[34px] rounded-lg border border-emerald-200 bg-white text-xs"
                />
                <button
                  type="submit"
                  disabled={linkingMaster || !masterLinkInput.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-lg bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 text-white font-bold whitespace-nowrap shrink-0"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{linkingMaster ? 'កំពុងភ្ជាប់...' : 'ភ្ជាប់ជាឃ្លាំងមេ'}</span>
                </button>
              </form>

              {/* Expandable Live Pending Operations Queue */}
              {showPendingOps && recentPendingOps.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-white overflow-hidden">
                  <div className="px-3 py-2 bg-amber-50/80 border-b border-amber-200 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-950 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-amber-700" />
                      <span>បញ្ជីប្រតិបត្តិការថ្មីៗដែលកំពុងរង់ចាំរក្សាទុកទៅ Google Sheet ({toKhmerNum(pendingOpsCount)} សកម្មភាព)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowPendingOps(false)}
                      className="text-amber-800 hover:underline font-semibold text-[11px]"
                    >
                      បិទបង្ហាញ
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto text-[11px]">
                    {recentPendingOps.map((op) => (
                      <div key={op.id} className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-mono-num text-slate-500 shrink-0">{op.timestamp}</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold shrink-0">
                            {op.module}
                          </span>
                          <span className="font-semibold text-slate-800 truncate">{op.summary}</span>
                        </div>
                        <span className="text-slate-500 shrink-0">ដោយ៖ {op.actor}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {syncProgress && (
                <div className="px-3 py-2 rounded-xl bg-emerald-900 text-emerald-50 text-xs font-semibold flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{syncProgress}</span>
                </div>
              )}

              {archivePreviewTabs.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-emerald-100 text-[11px]">
                  {archivePreviewTabs.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        if (activeMeta && activeMeta.sheets.some((s) => s.title === t.tabName)) {
                          setPanel('browser');
                          void loadTabData(activeMeta.spreadsheetId, t.tabName);
                        }
                      }}
                      title={`${t.label} (${t.rows} ជួរ)`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-emerald-50 border border-emerald-200/80 text-slate-700 font-medium transition-colors"
                    >
                      <span className="font-bold text-emerald-900">{t.tabName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono-num text-slate-600">{toKhmerNum(t.rows)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Active Panel Content */}

            {/* ================= PANEL 1: BROWSE, VIEW & EDIT GOOGLE SHEETS ================= */}
            {panel === 'browser' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left Column: Drive Spreadsheets Picker + Open by URL + Create New */}
                <div className="lg:col-span-4 space-y-3">
                  {/* Open by URL / ID */}
                  <form onSubmit={handleOpenByUrl} className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <label className="block font-bold text-slate-800">
                      បើកតាមតំណភ្ជាប់ (URL) ឬ Spreadsheet ID
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={urlInput}
                        onChange={(e) => setUrlInput(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="flex-1 min-w-0 px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 min-h-[38px] rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold whitespace-nowrap shrink-0"
                      >
                        បើក
                      </button>
                    </div>
                  </form>

                  {/* Create New Sheet */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                    <label className="block font-bold text-slate-800">បង្កើត Google Sheet ថ្មី</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newSheetTitle}
                        onChange={(e) => setNewSheetTitle(e.target.value)}
                        placeholder="ឈ្មោះឯកសារ Google Sheet..."
                        className="flex-1 min-w-0 px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white text-xs"
                      />
                      <button
                        type="button"
                        disabled={creatingSheet}
                        onClick={handleCreateEmptySpreadsheet}
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold whitespace-nowrap shrink-0"
                      >
                        <FilePlus2 className="w-3.5 h-3.5" />
                        <span>{creatingSheet ? '...' : 'បង្កើត'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Drive Spreadsheet List */}
                  <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                    <div className="p-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5">
                      <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={fileSearch}
                        onChange={(e) => setFileSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            loadDriveFiles(fileSearch);
                          }
                        }}
                        placeholder="ស្វែងរក Google Sheets ក្នុង Drive..."
                        className="flex-1 bg-transparent text-xs outline-none text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => loadDriveFiles(fileSearch)}
                        className="px-2 py-1 rounded-md bg-white border border-slate-300 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        រក
                      </button>
                    </div>

                    <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                      {loadingFiles ? (
                        <div className="p-4 space-y-2">
                          {[1, 2, 3, 4].map((n) => (
                            <div key={n} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
                          ))}
                        </div>
                      ) : files.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          មិនទាន់រកឃើញឯកសារ Google Sheets ក្នុង Drive ទេ
                        </div>
                      ) : (
                        files.map((f) => {
                          const isSelected = activeMeta?.spreadsheetId === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => openSpreadsheet(f.id)}
                              className={`w-full text-left px-3 py-2.5 transition-colors flex items-start justify-between gap-2 ${
                                isSelected ? 'bg-emerald-50 text-emerald-950' : 'hover:bg-slate-50 text-slate-900'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">{f.name}</div>
                                <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                                  {f.modifiedTime ? f.modifiedTime.slice(0, 10) : f.id.slice(0, 14)}
                                </div>
                              </div>
                              <FolderOpen className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Right Column: Active Spreadsheet Tabs + Grid Editor */}
                <div className="lg:col-span-8 space-y-3">
                  {!activeMeta ? (
                    <div className="border border-slate-200 bg-slate-50/60 rounded-xl p-10 text-center space-y-2">
                      <Table2 className="w-8 h-8 text-slate-400 mx-auto" />
                      <div className="text-sm font-bold text-slate-800">
                        សូមជ្រើសរើសឯកសារ Google Sheets ពីបញ្ជីខាងឆ្វេង
                      </div>
                      <p className="text-xs text-slate-500">
                        ឬបិទភ្ជាប់តំណភ្ជាប់ Google Sheets ដើម្បីមើល កែប្រែ និងផ្ទេរទិន្នន័យតាម Tab
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Active Sheet Info + Tab Selector */}
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">{activeMeta.title}</div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 tabular-nums">
                              <span>Tab៖ {activeTabTitle || '-'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{toKhmerNum(rows.length)} ជួរ</span>
                              {dirty && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-bold text-amber-700">មានការកែប្រែមិនទាន់រក្សាទុក</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <ExportActionBar
                              onExportExcel={() => {
                                if (!rows.length) {
                                  notify('គ្មានទិន្នន័យសម្រាប់ទាញយក Excel ទេ!', 'warning');
                                  return;
                                }
                                exportAoAToExcel(
                                  rows,
                                  activeTabTitle.slice(0, 30) || 'Sheet',
                                  `${activeMeta.title}_${activeTabTitle}.xlsx`
                                );
                                notify('បានទាញយក Excel ជោគជ័យ!', 'success');
                              }}
                              printRef={sheetPrintRef}
                              fileName={`${activeMeta.title}_${activeTabTitle}`}
                              orientation="landscape"
                              shareTitle={`${activeMeta.title} (${activeTabTitle})`}
                              shareText={`ទិន្នន័យ ${rows.length} ជួរ`}
                              clearModuleKey={
                                importTarget === 'infor'
                                  ? 'infor'
                                  : importTarget === 'students'
                                  ? 'students'
                                  : importTarget === 'missions'
                                  ? 'missions'
                                  : importTarget === 'lib_books'
                                  ? 'library_books'
                                  : 'attendance'
                              }
                              clearModuleLabel={`${activeMeta.title} (${activeTabTitle})`}
                              userForClear={user}
                              canClearOnExport={user.isAdmin}
                              onAfterClear={() => {
                                void loadArchiveSummary();
                                onDataChanged();
                              }}
                              compact
                            />
                          </div>
                        </div>

                        {/* Real Sheet Tabs (dynamically fetched from spreadsheet metadata) */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200">
                          {activeMeta.sheets.map((s) => (
                            <button
                              key={s.sheetId}
                              type="button"
                              onClick={() => loadTabData(activeMeta.spreadsheetId, s.title)}
                              className={`px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                activeTabTitle === s.title
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {s.title}
                            </button>
                          ))}
                          <form onSubmit={handleAddTab} className="inline-flex items-center gap-1 ml-auto">
                            <input
                              type="text"
                              value={newTabName}
                              onChange={(e) => setNewTabName(e.target.value)}
                              placeholder="ឈ្មោះ Tab ថ្មី..."
                              className="w-32 px-2 py-1 min-h-[34px] rounded-lg border border-slate-300 bg-white text-xs"
                            />
                            <button
                              type="submit"
                              disabled={!newTabName.trim() || savingSheet}
                              className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[34px] rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-800 whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Tab</span>
                            </button>
                          </form>
                        </div>

                        {/* Toolbar Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 text-xs">
                          <div className="relative flex-1 min-w-[160px] max-w-xs">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={rowSearch}
                              onChange={(e) => setRowSearch(e.target.value)}
                              placeholder="ច្រោះទិន្នន័យក្នុងតារាង..."
                              className="w-full pl-8 pr-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handleAddEmptyRow}
                              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>បន្ថែមជួរ</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleAppendQuickSampleRow}
                              disabled={savingSheet}
                              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-semibold whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Append ថ្ងៃនេះ</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleClearTab}
                              disabled={savingSheet || rows.length === 0}
                              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-700 font-semibold whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>សម្អាត Tab</span>
                            </button>
                            <button
                              type="button"
                              disabled={savingSheet || !dirty}
                              onClick={handleSaveSheetChanges}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold whitespace-nowrap"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingSheet ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកទៅ Google Sheets'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Editable Spreadsheet Grid */}
                      <div ref={sheetPrintRef} className="bg-white border border-slate-200 rounded-xl p-2 overflow-x-auto">
                        <div className="hidden print:block text-center pb-2 mb-2 border-b border-slate-300">
                          <div className="font-muol text-xs text-slate-900">{orgInfo.orgName}</div>
                          <div className="font-bold text-xs text-slate-800">
                            {activeMeta.title} — {activeTabTitle}
                          </div>
                        </div>

                        {loadingSheet ? (
                          <div className="p-6 space-y-2">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <div key={n} className="h-9 rounded bg-slate-100 animate-pulse" />
                            ))}
                          </div>
                        ) : rows.length === 0 ? (
                          <div className="p-8 text-center text-xs text-slate-500 space-y-2">
                            <p>Tab «{activeTabTitle}» នេះមិនទាន់មានទិន្នន័យទេ</p>
                            <button
                              type="button"
                              onClick={handleAddEmptyRow}
                              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-emerald-700 text-white font-bold"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>បន្ថែមជួរដំបូង</span>
                            </button>
                          </div>
                        ) : (
                          <div className="max-h-[480px] overflow-auto">
                            <table className="official-table text-xs">
                              <thead>
                                <tr>
                                  <th className="w-10 text-center">#</th>
                                  {Array.from({ length: colCount }).map((_, cIdx) => (
                                    <th key={cIdx} className="min-w-[110px] text-left">
                                      {rows[0]?.[cIdx] || `ជួរឈរ ${cIdx + 1}`}
                                    </th>
                                  ))}
                                  <th className="w-12 text-center no-print">លុប</th>
                                </tr>
                              </thead>
                              <tbody>
                                {filteredRowEntries.slice(0, 150).map(({ row, idx }) => (
                                  <tr key={idx} className={idx === 0 ? 'bg-slate-50 font-semibold' : ''}>
                                    <td className="text-center font-mono-num text-slate-500 tabular-nums">
                                      {idx + 1}
                                    </td>
                                    {Array.from({ length: colCount }).map((__, cIdx) => (
                                      <td key={cIdx} className="p-0.5">
                                        <input
                                          type="text"
                                          value={row[cIdx] ?? ''}
                                          onChange={(e) => handleCellChange(idx, cIdx, e.target.value)}
                                          className="w-full px-2 py-1 text-xs bg-transparent focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600 rounded"
                                        />
                                      </td>
                                    ))}
                                    <td className="text-center no-print">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteLocalRow(idx)}
                                        aria-label="លុបជួរ"
                                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                          <div className="text-center min-w-[240px] space-y-0.5">
                            <div>{officialDtFmt.lunarLine}</div>
                            <div>{officialDtFmt.solarLine}</div>
                            <div className="font-bold mt-1">នាយកសាលា</div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ================= PANEL 2: PUSH SCHOOL DATA TO GOOGLE SHEETS ================= */}
            {panel === 'push' && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 md:p-5 space-y-4 text-xs">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    ផ្ញើទិន្នន័យសាលាទៅកាន់ Google Sheets
                  </h3>
                  <p className="text-xs text-slate-600">
                    ជ្រើសរើសប្រភេទទិន្នន័យដែលចង់ផ្ញើ រួចជ្រើសរើសបង្កើតឯកសារថ្មី ឬសរសេរចូល Tab ដែលកំពុងបើក។
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {(archivePreviewTabs.length > 0
                    ? archivePreviewTabs.map((t) => ({
                        id: t.key as SyncDataset,
                        label: t.label,
                        tabName: t.tabName,
                        count: t.rows,
                      }))
                    : [
                        { id: 'attendance' as SyncDataset, label: 'ប្រវត្តិវត្តមាន (v5.2)', tabName: 'Attendance', count: attendance.length },
                        { id: 'infor' as SyncDataset, label: 'បញ្ជីបុគ្គលិក (INFOR)', tabName: 'INFOR', count: staffList.length },
                        { id: 'leaves' as SyncDataset, label: 'ប្រវត្តិសុំច្បាប់', tabName: 'Leaves', count: leaves.length },
                        { id: 'missions' as SyncDataset, label: 'បញ្ជីបេសកកម្ម', tabName: 'Missions', count: missions.length },
                      ]
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPushDataset(item.id)}
                      className={`text-left p-3 rounded-xl border transition-colors ${
                        pushDataset === item.id
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-bold text-xs">{item.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums flex items-center justify-between gap-1">
                        <span>Tab: {item.tabName}</span>
                        <span className="font-bold text-emerald-700">{toKhmerNum(item.count)} ជួរ</span>
                      </div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                      pushTargetMode === 'new'
                        ? 'bg-white border-emerald-600'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pushTargetMode"
                      checked={pushTargetMode === 'new'}
                      onChange={() => setPushTargetMode('new')}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-bold text-slate-900">បង្កើតឯកសារ Google Sheet ថ្មី</div>
                      <div className="text-[11px] text-slate-500">
                        បង្កើតឯកសារថ្មីស្វ័យប្រវត្តិនៅក្នុង Google Drive របស់អ្នក
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer ${
                      pushTargetMode === 'active'
                        ? 'bg-white border-emerald-600'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <input
                      type="radio"
                      name="pushTargetMode"
                      checked={pushTargetMode === 'active'}
                      onChange={() => setPushTargetMode('active')}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-bold text-slate-900">
                        សរសេរចូល Tab ដែលកំពុងបើក
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {activeMeta && activeTabTitle
                          ? `${activeMeta.title} → Tab «${activeTabTitle}»`
                          : 'មិនទាន់បានបើកឯកសារ Google Sheets ណាមួយទេ'}
                      </div>
                    </div>
                  </label>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    disabled={pushing || (pushTargetMode === 'active' && !activeMeta)}
                    onClick={handlePushSchoolData}
                    className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold text-xs whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{pushing ? 'កំពុងផ្ញើទិន្នន័យ...' : 'ផ្ញើទិន្នន័យទៅ Google Sheets'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* ================= PANEL 3: IMPORT FROM OPEN GOOGLE SHEET (ADMIN) ================= */}
            {panel === 'import' && canAccessSheetImport && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 md:p-5 space-y-4 text-xs">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-900">
                    នាំចូលទិន្នន័យពី Google Sheets ចូលប្រព័ន្ធសាលា (Admin)
                  </h3>
                  <p className="text-xs text-slate-600">
                    ប្រើប្រាស់ទិន្នន័យពី Tab ដែលអ្នកកំពុងបើកនៅក្នុងផ្ទាំង «បើក & កែប្រែ Sheets» ដើម្បីនាំចូលទៅក្នុងមូលដ្ឋានទិន្នន័យសាលា។
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-900">
                      ប្រភព៖ {activeMeta ? activeMeta.title : 'មិនទាន់បានជ្រើសរើសឯកសារ Google Sheets ទេ'}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {activeMeta
                        ? `Tab៖ ${activeTabTitle} · មាន ${toKhmerNum(Math.max(0, rows.length - 1))} ជួរទិន្នន័យ`
                        : 'សូមត្រឡប់ទៅផ្ទាំង «បើក & កែប្រែ Sheets» ដើម្បីបើកឯកសារជាមុនសិន'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPanel('browser')}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold whitespace-nowrap"
                  >
                    ជ្រើសរើសឯកសារ
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                  {(
                    [
                      { id: 'attendance', label: 'ប្រវត្តិវត្តមាន (v5.2)', desc: 'កាលបរិច្ឆេទ & អត្តលេខ (ID)' },
                      { id: 'infor', label: 'ព័ត៌មានបុគ្គលិក (INFOR)', desc: 'ជួរឈរ A–Z ដូច Sheet INFOR' },
                      { id: 'missions', label: 'បញ្ជីបេសកកម្ម (Missions)', desc: 'នាំចូលកំណត់ត្រាបេសកកម្ម' },
                      { id: 'students', label: 'ទិន្នន័យសិស្ស (Students)', desc: 'នាំចូលពី Tab Students_Infor' },
                      { id: 'lib_books', label: 'សៀវភៅបណ្ណាល័យ', desc: 'នាំចូលពី Tab Library_Books' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setImportTarget(opt.id)}
                      className={`text-left p-3 rounded-xl border transition-colors ${
                        importTarget === opt.id
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                          : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-bold text-xs">{opt.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {importTarget === 'students' && user.isAdmin && activeMeta && (
                    <button
                      type="button"
                      disabled={linkingStudentAutoSync || importing}
                      onClick={handleLinkOpenSheetAsStudentAutoSync}
                      className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 text-indigo-900 font-bold text-xs whitespace-nowrap shrink-0"
                    >
                      <Link2 className="w-4 h-4" />
                      <span>
                        {linkingStudentAutoSync
                          ? 'កំពុងភ្ជាប់ Auto-Sync...'
                          : 'ភ្ជាប់ Sheet នេះជា Auto-Sync ទិន្នន័យសិស្ស'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={importing || !activeMeta || rows.length < 2}
                    onClick={handleImportFromOpenSheet}
                    className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500 text-white font-bold text-xs whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>{importing ? 'កំពុងនាំចូល...' : 'នាំចូលទិន្នន័យចូលប្រព័ន្ធ'}</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
        </>
      )}
    </div>
  );
}
