import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CalendarCheck2,
  Check,
  ClipboardList,
  Database,
  Download,
  FileSpreadsheet,
  FileUp,
  HardDrive,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  AttendanceRecord,
  Employee,
  LeaveRecord,
  LeaveSettings,
  MasterImportRowInput,
  MasterImportSummary,
  MissionRecord,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import { getTodayYMDLocal, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { AcademicYearSettingsPanel } from './AcademicYearModal';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import type { AcademicYear } from '../utils/academicYear';

type MasterSheetTab = 'ledger' | 'staff' | 'missions_leaves' | 'config' | 'backup';

interface MasterDataResponse {
  success: boolean;
  message?: string;
  settings: AppSettings;
  holidays: string[];
  leaveSettings: LeaveSettings;
  employees: Employee[];
  attendance: AttendanceRecord[];
  missions: MissionRecord[];
  leaveHistory: LeaveRecord[];
  attachedCsv?: { available: boolean; rowCount: number };
  migrations?: { v52CsvImported?: boolean; v52ImportedAt?: string };
}

function stripInvisibleChars(val: unknown): string {
  return String(val ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseClientCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(stripInvisibleChars(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(stripInvisibleChars(cur));
  return cells;
}

function normalizeClientDate(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val) && val > 25569) {
    const utcDays = Math.floor(val - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
  }
  const s = stripInvisibleChars(val);
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
}

function parseMatrixToImportRows(matrix: unknown[][]): MasterImportRowInput[] {
  const nonEmpty = matrix.filter(
    (r) => Array.isArray(r) && r.some((cell) => stripInvisibleChars(cell) !== '')
  );
  if (nonEmpty.length === 0) return [];

  const first = nonEmpty[0].map((c) => stripInvisibleChars(c).toLowerCase());
  const looksLikeHeader =
    first[0]?.includes('កាលបរិច្ឆេទ') ||
    first[0]?.includes('date') ||
    first[1]?.includes('ម៉ោង') ||
    first[1]?.includes('time');

  let colMap = {
    date: 0,
    time: 1,
    employee: 2,
    session: 3,
    type: 4,
    distance: 5,
    status: 6,
    method: 7,
    reason: 8,
  };
  let startIdx = 0;

  if (looksLikeHeader) {
    startIdx = 1;
    const findCol = (preds: string[], fallback: number) => {
      const idx = first.findIndex((h) => preds.some((p) => h.includes(p)));
      return idx !== -1 ? idx : fallback;
    };
    colMap = {
      date: findCol(['កាលបរិច្ឆេទ', 'date'], 0),
      time: findCol(['ម៉ោង', 'time'], 1),
      employee: findCol(['អត្តលេខ', 'ឈ្មោះ', 'employee', 'name'], 2),
      session: findCol(['វេន', 'session'], 3),
      type: findCol(['ប្រភេទ', 'type'], 4),
      distance: findCol(['ចម្ងាយ', 'distance'], 5),
      status: findCol(['ស្ថានភាព', 'status'], 6),
      method: findCol(['វិធីសាស្ត្រ', 'method'], 7),
      reason: findCol(['មូលហេតុ', 'reason', 'note'], 8),
    };
  }

  const out: MasterImportRowInput[] = [];
  for (let i = startIdx; i < nonEmpty.length; i++) {
    const row = nonEmpty[i];
    const date = normalizeClientDate(row[colMap.date]);
    const employee = stripInvisibleChars(row[colMap.employee]);
    if (!date || !employee) continue;
    out.push({
      date,
      time: stripInvisibleChars(row[colMap.time]),
      employee,
      session: stripInvisibleChars(row[colMap.session] || 'ពេញមួយថ្ងៃ'),
      type: stripInvisibleChars(row[colMap.type] || '-'),
      distance: stripInvisibleChars(row[colMap.distance] || '-'),
      status: stripInvisibleChars(row[colMap.status]),
      method: stripInvisibleChars(row[colMap.method]),
      reason: stripInvisibleChars(row[colMap.reason]),
    });
  }
  return out;
}

export function MasterDataView({
  user,
  onDataChanged,
  activeAcademicYear,
  onChangeAcademicYear,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: {
  user: UserSession;
  onDataChanged: () => void;
  activeAcademicYear?: AcademicYear;
  onChangeAcademicYear?: (year: AcademicYear) => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}) {
  const { notify, confirmAction } = useUi();
  const [sheetTab, setSheetTab] = useState<MasterSheetTab>(() => {
    const valid: MasterSheetTab[] = ['ledger', 'staff', 'missions_leaves', 'config', 'backup'];
    return valid.includes(externalSubTab as MasterSheetTab)
      ? (externalSubTab as MasterSheetTab)
      : 'ledger';
  });
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    const valid: MasterSheetTab[] = ['ledger', 'staff', 'missions_leaves', 'config', 'backup'];
    if (cur > 0 && valid.includes(externalSubTab as MasterSheetTab)) {
      setSheetTab(externalSubTab as MasterSheetTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(sheetTab);
  }, [sheetTab, onSubTabChange]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Master snapshot state
  const [settingsDraft, setSettingsDraft] = useState<AppSettings | null>(null);
  const [newMasterPass, setNewMasterPass] = useState('');
  const [holidaysDraft, setHolidaysDraft] = useState<Array<{ date: string; name: string }>>([]);
  const [leaveSettingsDraft, setLeaveSettingsDraft] = useState<LeaveSettings>({
    maxAnnualDays: 18,
    approver1: '',
    approver2: '',
    approver3: '',
  });

  const [staffDraft, setStaffDraft] = useState<Employee[]>([]);
  const [dirtyStaffIds, setDirtyStaffIds] = useState<Set<string>>(new Set());
  const [deletedStaffIds, setDeletedStaffIds] = useState<string[]>([]);
  const [staffSearch, setStaffSearch] = useState('');

  const [attendanceRows, setAttendanceRows] = useState<AttendanceRecord[]>([]);
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [leaveHistory, setLeaveHistory] = useState<LeaveRecord[]>([]);
  const [attachedCsv, setAttachedCsv] = useState<{ available: boolean; rowCount: number }>({
    available: false,
    rowCount: 0,
  });
  const [migrations, setMigrations] = useState<{ v52CsvImported?: boolean; v52ImportedAt?: string }>({});

  // Staff detail panel state (click-to-fill / edit)
  const [editingStaffDetail, setEditingStaffDetail] = useState<Employee | null>(null);

  // Missions & Leaves inline create/edit state
  const [missionFormOpen, setMissionFormOpen] = useState(false);
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [missionDraft, setMissionDraft] = useState<{
    employee: string;
    missionName: string;
    location: string;
    refLetter: string;
    fromDate: string;
    toDate: string;
    sessionPeriod: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល';
    assignedBy: string;
    note: string;
  }>({
    employee: '',
    missionName: '',
    location: '',
    refLetter: '',
    fromDate: getTodayYMDLocal(),
    toDate: getTodayYMDLocal(),
    sessionPeriod: 'ពេញមួយថ្ងៃ',
    assignedBy: user.nameKh || 'Admin',
    note: '',
  });

  const [leaveFormOpen, setLeaveFormOpen] = useState(false);
  const [leaveDraft, setLeaveDraft] = useState<{
    employee: string;
    leaveType: string;
    startDate: string;
    returnDate: string;
    sessionPeriod: 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល';
    reason: string;
  }>({
    employee: '',
    leaveType: 'ច្បាប់ធម្មតា',
    startDate: getTodayYMDLocal(),
    returnDate: getTodayYMDLocal(),
    sessionPeriod: 'ពេញមួយថ្ងៃ',
    reason: '',
  });

  // Ledger filtering & inline editing
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerDate, setLedgerDate] = useState('');
  const [ledgerEmp, setLedgerEmp] = useState('ALL');
  const [editingAttId, setEditingAttId] = useState<string | null>(null);
  const [editingAttDraft, setEditingAttDraft] = useState<AttendanceRecord | null>(null);
  const [newAttOpen, setNewAttOpen] = useState(false);
  const [newAttDraft, setNewAttDraft] = useState<Partial<AttendanceRecord>>({
    date: getTodayYMDLocal(),
    time: '07:00:00',
    employee: '',
    session: 'ពេលព្រឹក',
    type: 'ចូល',
    distance: '0 m',
    status: 'ទាន់ពេល',
    method: 'Master Data',
    reason: '',
  });

  // Bulk CSV / Excel importer state
  const [importPreviewRows, setImportPreviewRows] = useState<MasterImportRowInput[] | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('replace');
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteCsvText, setPasteCsvText] = useState('');
  const [lastImportSummary, setLastImportSummary] = useState<MasterImportSummary | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const masterPrintRef = useRef<HTMLDivElement>(null);

  const loadMasterData = useCallback(async () => {
    if (!user.isAdmin) return;
    setLoading(true);
    try {
      const res = await apiGet<MasterDataResponse>(`/api/master-data?isAdmin=${user.isAdmin}`);
      if (res.success) {
        setSettingsDraft(res.settings);
        setHolidaysDraft(
          (res.holidays || []).map((h) => {
            const [d, ...rest] = String(h).split('|');
            return { date: (d || '').trim(), name: rest.join('|').trim() };
          })
        );
        if (res.leaveSettings) setLeaveSettingsDraft(res.leaveSettings);
        setStaffDraft(res.employees || []);
        setDirtyStaffIds(new Set());
        setDeletedStaffIds([]);
        setAttendanceRows(res.attendance || []);
        setMissions(res.missions || []);
        setLeaveHistory(res.leaveHistory || []);
        if (res.attachedCsv) setAttachedCsv(res.attachedCsv);
        if (res.migrations) setMigrations(res.migrations);
        setNewAttDraft((prev) => ({
          ...prev,
          employee: prev.employee || res.employees?.[0]?.nameKh || '',
        }));
        setMissionDraft((prev) => ({
          ...prev,
          employee: prev.employee || res.employees?.[0]?.nameKh || '',
        }));
        setLeaveDraft((prev) => ({
          ...prev,
          employee: prev.employee || res.employees?.[0]?.nameKh || '',
        }));
      } else {
        notify(res.message || 'មិនអាចទាញទិន្នន័យ Master Data បានទេ', 'error');
      }
    } catch {
      notify('មានបញ្ហាការតភ្ជាប់ទៅកាន់ Master Data API', 'error');
    } finally {
      setLoading(false);
    }
  }, [user.isAdmin, notify]);

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  // ---------- SHEET 1: SAVE SYSTEM CONFIG & HOLIDAYS ----------
  const handleSaveConfig = async () => {
    if (!settingsDraft) return;
    setSaving(true);
    try {
      const holidayStrings = holidaysDraft
        .filter((h) => h.date.trim())
        .map((h) => (h.name.trim() ? `${h.date.trim()}|${h.name.trim()}` : h.date.trim()));

      const res = await apiPost<{ success: boolean; message: string }>('/api/master-data/settings', {
        isAdmin: user.isAdmin,
        settings: settingsDraft,
        orgInfo: settingsDraft.orgInfo,
        holidays: holidayStrings,
        leaveSettings: leaveSettingsDraft,
        masterPass: newMasterPass.trim() || undefined,
      });
      if (res.success) {
        notify(res.message, 'success');
        setNewMasterPass('');
        onDataChanged();
        loadMasterData();
      } else {
        notify(res.message || 'បរាជ័យក្នុងការរក្សាទុកការកំណត់', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  // ---------- SHEET 2: STAFF MASTER GRID ----------
  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staffDraft;
    return staffDraft.filter((e) =>
      `${e.id} ${e.nameKh} ${e.nameLatin} ${e.duty} ${e.subject} ${e.homeroomClass} ${e.phone}`
        .toLowerCase()
        .includes(q)
    );
  }, [staffDraft, staffSearch]);

  const updateStaffCell = <K extends keyof Employee>(id: string, field: K, val: Employee[K]) => {
    setStaffDraft((prev) => prev.map((e) => (e.id === id ? { ...e, [field]: val } : e)));
    setDirtyStaffIds((prev) => new Set(prev).add(id));
  };

  const handleAddStaffRow = () => {
    const nextNum =
      staffDraft.reduce((max, e) => {
        const m = String(e.id || '').match(/EMP-(\d+)/i);
        return m ? Math.max(max, parseInt(m[1], 10)) : max;
      }, 0) + 1;
    const newId = `EMP-${String(nextNum).padStart(3, '0')}`;
    const created: Employee = {
      id: newId,
      nameKh: '',
      nameLatin: '',
      gender: 'ប្រុស',
      dob: '',
      level: 'គ្រូបង្រៀន',
      subject: '',
      duty: 'គ្រូបង្រៀន',
      phone: '',
      password: '1234',
      homeroomClass: '',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
      isDenied: false,
    };
    setStaffDraft((prev) => [created, ...prev]);
    setDirtyStaffIds((prev) => new Set(prev).add(newId));
    setEditingStaffDetail(created);
  };

  const handleApplyStandardHoursAllStaff = () => {
    setStaffDraft((prev) =>
      prev.map((e) => ({
        ...e,
        morningIn: '07:00',
        morningOut: '11:30',
        afternoonIn: '13:30',
        afternoonOut: '17:00',
      }))
    );
    setDirtyStaffIds(new Set(staffDraft.map((e) => e.id)));
    notify(
      'បានបំពេញម៉ោងស្ដង់ដារ (07:00-11:30 / 13:30-17:00) លើបុគ្គលិកទាំងអស់ — សូមចុច "រក្សាទុកបញ្ជីបុគ្គលិក" ដើម្បីបញ្ជាក់!',
      'info'
    );
  };

  const handleApplyStaffDetailModal = () => {
    if (!editingStaffDetail) return;
    if (!editingStaffDetail.nameKh.trim()) {
      notify('សូមបំពេញគោត្តនាម-នាមបុគ្គលិក!', 'warning');
      return;
    }
    setStaffDraft((prev) =>
      prev.map((e) => (e.id === editingStaffDetail.id ? { ...editingStaffDetail } : e))
    );
    setDirtyStaffIds((prev) => new Set(prev).add(editingStaffDetail.id));
    setEditingStaffDetail(null);
    notify('បានកែប្រែព័ត៌មានបុគ្គលិកក្នុងតារាង — ចុច "រក្សាទុកបញ្ជីបុគ្គលិក" ដើម្បីរក្សាទុកអចិន្ត្រៃយ៍!', 'success');
  };

  const handleRemoveStaffRow = async (emp: Employee) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុប "${emp.nameKh || emp.id}" ចេញពី Staff Master និង INFOR មែនទេ?`,
      'លុបបុគ្គលិកចេញពី Master List',
      true
    );
    if (!ok) return;
    setStaffDraft((prev) => prev.filter((e) => e.id !== emp.id));
    setDeletedStaffIds((prev) => (prev.includes(emp.id) ? prev : [...prev, emp.id]));
    if (editingStaffDetail?.id === emp.id) setEditingStaffDetail(null);
  };

  const handleSaveStaffBatch = async () => {
    const rowsToSave = staffDraft.filter((e) => dirtyStaffIds.has(e.id) && e.nameKh.trim());
    if (rowsToSave.length === 0 && deletedStaffIds.length === 0) {
      notify('មិនមានការផ្លាស់ប្តូរដើម្បីរក្សាទុកទេ', 'info');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/master-data/staff', {
        isAdmin: user.isAdmin,
        staffRows: rowsToSave,
        deleteIds: deletedStaffIds,
      });
      if (res.success) {
        notify(res.message, 'success');
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'រក្សាទុកបុគ្គលិកបរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  // ---------- MISSIONS & LEAVES CLICK-TO-FILL / EDIT / APPROVE / DELETE ----------
  const handleSaveMission = async () => {
    if (!missionDraft.employee || !missionDraft.missionName.trim() || !missionDraft.fromDate || !missionDraft.toDate) {
      notify('សូមបំពេញបុគ្គលិក ឈ្មោះបេសកកម្ម និងកាលបរិច្ឆេទ!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/missions', {
        ...(editingMissionId ? { id: editingMissionId } : {}),
        ...missionDraft,
      });
      if (res.success) {
        notify(res.message, 'success');
        setMissionFormOpen(false);
        setEditingMissionId(null);
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'រក្សាទុកបេសកកម្មបរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMission = async (m: MissionRecord) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបបេសកកម្ម "${m.missionName}" របស់ ${m.employee} មែនទេ?`,
      'លុបកំណត់ត្រាបេសកកម្ម',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; message: string }>(`/api/missions/${encodeURIComponent(m.id)}`);
    if (res.success) {
      notify(res.message, 'success');
      if (editingMissionId === m.id) {
        setEditingMissionId(null);
        setMissionFormOpen(false);
      }
      onDataChanged();
      await loadMasterData();
    }
  };

  const handleCreateLeave = async () => {
    if (!leaveDraft.employee || !leaveDraft.startDate || !leaveDraft.returnDate || !leaveDraft.reason.trim()) {
      notify('សូមបំពេញបុគ្គលិក កាលបរិច្ឆេទ និងមូលហេតុសុំច្បាប់!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/leaves', leaveDraft);
      if (res.success) {
        notify(res.message, 'success');
        setLeaveFormOpen(false);
        setLeaveDraft((prev) => ({ ...prev, reason: '' }));
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'បញ្ជូនពាក្យសុំច្បាប់បរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLeaveAction = async (rec: LeaveRecord, action: 'APPROVED' | 'REJECTED') => {
    const res = await apiPost<{ success: boolean; message: string }>(
      `/api/leaves/${encodeURIComponent(rec.id)}/action`,
      {
        action,
        approver: user.nameKh || 'Admin',
        rejectReason: action === 'REJECTED' ? 'កែសម្រួលពី Master Data Sheet' : '',
      }
    );
    if (res.success) {
      notify(res.message, 'success');
      onDataChanged();
      await loadMasterData();
    }
  };

  const handleDeleteLeave = async (rec: LeaveRecord) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបពាក្យសុំច្បាប់ថ្ងៃ ${rec.startDate} របស់ ${rec.employee} មែនទេ?`,
      'លុបកំណត់ត្រាសុំច្បាប់',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; message: string }>(`/api/leaves/${encodeURIComponent(rec.id)}`);
    if (res.success) {
      notify(res.message, 'success');
      onDataChanged();
      await loadMasterData();
    }
  };

  const handleQuickFillNewAttendance = () => {
    const emp = staffDraft.find((e) => e.nameKh === newAttDraft.employee);
    const isAfternoon = String(newAttDraft.session || '').includes('រសៀល');
    const isOut = newAttDraft.type === 'ចេញ';
    let hhmm = isAfternoon ? (isOut ? emp?.afternoonOut || '17:00' : emp?.afternoonIn || '13:30') : isOut ? emp?.morningOut || '11:30' : emp?.morningIn || '07:00';
    if (hhmm.length === 5) hhmm = `${hhmm}:00`;
    setNewAttDraft((prev) => ({
      ...prev,
      time: hhmm,
      distance: '0 m',
      status: 'ទាន់ពេល',
      method: prev.method || 'Master Data',
    }));
  };

  // ---------- SHEET 3: ATTENDANCE LEDGER & CSV/EXCEL IMPORTER ----------
  const filteredAttendance = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return attendanceRows.filter((a) => {
      if (ledgerDate && a.date !== ledgerDate) return false;
      if (ledgerEmp !== 'ALL' && stripInvisibleChars(a.employee) !== stripInvisibleChars(ledgerEmp)) {
        return false;
      }
      if (
        q &&
        !`${a.date} ${a.time} ${a.employee} ${a.session} ${a.type} ${a.status} ${a.method} ${a.reason || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [attendanceRows, ledgerSearch, ledgerDate, ledgerEmp]);

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setImportFileName(file.name);

    try {
      if (file.name.toLowerCase().endsWith('.csv') || file.type.includes('csv') || file.type === 'text/plain') {
        const text = await file.text();
        const matrix = text
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .map(parseClientCsvLine);
        const parsed = parseMatrixToImportRows(matrix);
        if (parsed.length === 0) {
          notify('ឯកសារ CSV មិនមានជួរទិន្នន័យត្រឹមត្រូវទេ!', 'warning');
          return;
        }
        setImportPreviewRows(parsed);
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        const ws = wb.Sheets[sheetName];
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true });
        const parsed = parseMatrixToImportRows(matrix);
        if (parsed.length === 0) {
          notify('ឯកសារ Excel មិនមានជួរទិន្នន័យត្រឹមត្រូវទេ!', 'warning');
          return;
        }
        setImportPreviewRows(parsed);
      }
    } catch {
      notify('មិនអាចអានឯកសារបានទេ សូមពិនិត្យទម្រង់ CSV/Excel ឡើងវិញ!', 'error');
    }
  };

  const handleParsePastedCsv = () => {
    if (!pasteCsvText.trim()) {
      notify('សូមបិទភ្ជាប់ទិន្នន័យ CSV ជាមុនសិន!', 'warning');
      return;
    }
    const matrix = pasteCsvText
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map(parseClientCsvLine);
    const parsed = parseMatrixToImportRows(matrix);
    if (parsed.length === 0) {
      notify('រកមិនឃើញជួរទិន្នន័យ CSV ត្រឹមត្រូវទេ', 'warning');
      return;
    }
    setImportFileName('អត្ថបទ CSV ដែលបានបិទភ្ជាប់');
    setImportPreviewRows(parsed);
    setPasteBoxOpen(false);
  };

  const handleConfirmBulkImport = async () => {
    if (!importPreviewRows?.length) return;
    if (importMode === 'replace') {
      const ok = await confirmReplaceOnImport(confirmAction, 'តារាងវត្តមាន Master Data');
      if (!ok) return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        summary?: MasterImportSummary;
      }>('/api/master-data/import', {
        isAdmin: user.isAdmin,
        rows: importPreviewRows,
        mode: importMode,
      });
      if (res.success) {
        notify(res.message, 'success');
        if (res.summary) setLastImportSummary(res.summary);
        setImportPreviewRows(null);
        setImportFileName('');
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'នាំចូលទិន្នន័យបរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReimportAttachedV52 = async () => {
    const ok = await confirmAction(
      `នាំចូលទិន្នន័យ ${toKhmerNum(attachedCsv.rowCount)} ជួរពីឯកសារ v5.2 ដោយលុបទិន្នន័យចាស់ចេញ និងជំនួសដោយទិន្នន័យថ្មី?`,
      'នាំចូលទិន្នន័យ v5.2 (លុបទិន្នន័យចាស់)',
      true
    );
    if (!ok) return;
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        summary?: MasterImportSummary;
      }>('/api/master-data/import', {
        isAdmin: user.isAdmin,
        source: 'attached_v52',
        mode: 'replace',
      });
      if (res.success) {
        notify(res.message, 'success');
        if (res.summary) setLastImportSummary(res.summary);
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'មានបញ្ហាក្នុងការនាំចូល', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInlineAttendance = async () => {
    if (!editingAttDraft) return;
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>(
        '/api/master-data/attendance/upsert',
        { isAdmin: user.isAdmin, record: editingAttDraft }
      );
      if (res.success) {
        notify(res.message, 'success');
        setEditingAttId(null);
        setEditingAttDraft(null);
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'រក្សាទុកបរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAttendanceRow = async () => {
    if (!newAttDraft.date || !newAttDraft.employee) {
      notify('សូមបំពេញកាលបរិច្ឆេទ និងឈ្មោះបុគ្គលិក!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>(
        '/api/master-data/attendance/upsert',
        { isAdmin: user.isAdmin, record: newAttDraft }
      );
      if (res.success) {
        notify(res.message, 'success');
        setNewAttOpen(false);
        onDataChanged();
        await loadMasterData();
      } else {
        notify(res.message || 'បន្ថែមបរាជ័យ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAttendanceRow = async (rec: AttendanceRecord) => {
    const ok = await confirmAction(
      `តើអ្នកចង់លុបកំណត់ត្រាថ្ងៃ ${rec.date} របស់ ${rec.employee} (${rec.session}) មែនទេ?`,
      'លុបកំណត់ត្រាវត្តមាន',
      true
    );
    if (!ok) return;
    const res = await apiDelete<{ success: boolean; message: string }>(
      `/api/master-data/attendance/${encodeURIComponent(rec.id)}?isAdmin=${user.isAdmin}`
    );
    if (res.success) {
      notify(res.message, 'success');
      onDataChanged();
      await loadMasterData();
    }
  };

  // ---------- SHEET 4: WORKBOOK BACKUP & RESTORE ----------
  const handleExportMasterWorkbook = async () => {
    if (!settingsDraft) return;
    const wb = XLSX.utils.book_new();

    const cfgRows = [
      { Key: 'orgName', Value: settingsDraft.orgInfo?.orgName || '', Description: 'ឈ្មោះអង្គភាព/សាលា' },
      { Key: 'parentOrg', Value: settingsDraft.orgInfo?.parentOrg || '', Description: 'អង្គភាពគ្រប់គ្រង' },
      { Key: 'district', Value: settingsDraft.orgInfo?.district || '', Description: 'ស្រុក/ក្រុង' },
      { Key: 'province', Value: settingsDraft.orgInfo?.province || '', Description: 'ខេត្ត/រាជធានី' },
      { Key: 'placeShort', Value: settingsDraft.orgInfo?.placeShort || '', Description: 'ទីកន្លែងសង្ខេបលើលិខិត' },
      { Key: 'latIn', Value: settingsDraft.latIn, Description: 'រយៈទទឹង GPS ចូល' },
      { Key: 'lonIn', Value: settingsDraft.lonIn, Description: 'រយៈបណ្ដោយ GPS ចូល' },
      { Key: 'maxDistIn', Value: settingsDraft.maxDistIn, Description: 'ចម្ងាយអនុញ្ញាតចូល (ម៉ែត្រ)' },
      { Key: 'latOut', Value: settingsDraft.latOut, Description: 'រយៈទទឹង GPS ចេញ' },
      { Key: 'lonOut', Value: settingsDraft.lonOut, Description: 'រយៈបណ្ដោយ GPS ចេញ' },
      { Key: 'maxDistOut', Value: settingsDraft.maxDistOut, Description: 'ចម្ងាយអនុញ្ញាតចេញ (ម៉ែត្រ)' },
      { Key: 'effectiveStartDate', Value: settingsDraft.effectiveStartDate || '2026-11-16', Description: 'ថ្ងៃចាប់ផ្ដើមអនុវត្តប្រព័ន្ធ' },
      { Key: 'allowedStart', Value: settingsDraft.allowedStart, Description: 'ម៉ោងចាប់ផ្ដើមចូលវេនព្រឹក' },
      { Key: 'morningInEnd', Value: settingsDraft.morningInEnd || '11:30', Description: 'ម៉ោងបញ្ចប់ចូលវេនព្រឹក' },
      { Key: 'afternoonAllowedStart', Value: settingsDraft.afternoonAllowedStart, Description: 'ម៉ោងចាប់ផ្ដើមចូលវេនរសៀល' },
      { Key: 'afternoonInEnd', Value: settingsDraft.afternoonInEnd || '17:00', Description: 'ម៉ោងបញ្ចប់ចូលវេនរសៀល' },
      { Key: 'allowedEnd', Value: settingsDraft.allowedEnd, Description: 'ម៉ោងបិទវត្តមានប្រចាំថ្ងៃ' },
      { Key: 'enforceTimeWindow', Value: String(settingsDraft.enforceTimeWindow !== false), Description: 'ផ្ទៀងផ្ទាត់ម៉ោងជាក់ស្ដែង' },
      { Key: 'lateGraceMinutes', Value: settingsDraft.lateGraceMinutes ?? 5, Description: 'អនុគ្រោះមកយឺត (នាទី)' },
      { Key: 'earlyOutGraceMinutes', Value: settingsDraft.earlyOutGraceMinutes ?? 5, Description: 'អនុគ្រោះចេញមុន (នាទី)' },
      { Key: 'minShiftDurationMinutes', Value: settingsDraft.minShiftDurationMinutes ?? 30, Description: 'រយៈពេលអប្បបរមាមុនចេញ (នាទី)' },
      { Key: 'maxLateCheckInMinutes', Value: settingsDraft.maxLateCheckInMinutes ?? 120, Description: 'យឺតអតិបរមាមុនបិទចូល (នាទី)' },
      { Key: 'maxEarlyCheckOutMinutes', Value: settingsDraft.maxEarlyCheckOutMinutes ?? 15, Description: 'ចេញមុនម៉ោងមិនលើស (នាទី)' },
      { Key: 'requireLiveGps', Value: String(settingsDraft.requireLiveGps !== false), Description: 'តម្រូវទីតាំង GPS ពិតប្រាកដ' },
      { Key: 'preventDuplicateShift', Value: String(settingsDraft.preventDuplicateShift !== false), Description: 'ហាមចុះវត្តមានស្ទួនក្នុងវេន' },
      { Key: 'blockOnLeaveOrMission', Value: String(settingsDraft.blockOnLeaveOrMission !== false), Description: 'ហាមចុះវត្តមានពេលជាប់ច្បាប់/បេសកកម្ម' },
      { Key: 'qrToken', Value: settingsDraft.qrToken, Description: 'កូដ QR ការិយាល័យ' },
      { Key: 'requireQr', Value: String(settingsDraft.requireQr), Description: 'តម្រូវឱ្យស្កែន QR' },
      { Key: 'allowEmpScheduleEdit', Value: String(settingsDraft.allowEmpScheduleEdit !== false), Description: 'អនុញ្ញាតបុគ្គលិកកែកាលវិភាគ' },
      { Key: 'adminNames', Value: settingsDraft.adminNames, Description: 'បញ្ជីឈ្មោះ Admin' },
      { Key: 'leave_maxAnnualDays', Value: leaveSettingsDraft.maxAnnualDays, Description: 'ច្បាប់ប្រចាំឆ្នាំអតិបរមា' },
      { Key: 'leave_approver1', Value: leaveSettingsDraft.approver1, Description: 'អ្នកអនុម័តទី១' },
      { Key: 'leave_approver2', Value: leaveSettingsDraft.approver2, Description: 'អ្នកអនុម័តទី២' },
      { Key: 'leave_approver3', Value: leaveSettingsDraft.approver3, Description: 'អ្នកអនុម័តទី៣' },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cfgRows), 'SystemConfig');

    const holRows = holidaysDraft.map((h, i) => ({ '#': i + 1, Date: h.date, Description: h.name }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(holRows), 'Holidays');

    const staffExport = staffDraft.map((e) => ({
      ID: e.id,
      NameKh: e.nameKh,
      NameLatin: e.nameLatin,
      Gender: e.gender,
      DOB: e.dob,
      Duty: e.duty,
      Level: e.level,
      Subject: e.subject,
      HomeroomClass: e.homeroomClass,
      Phone: e.phone,
      MorningIn: e.morningIn,
      MorningOut: e.morningOut,
      AfternoonIn: e.afternoonIn,
      AfternoonOut: e.afternoonOut,
      IsDenied: e.isDenied ? 'TRUE' : 'FALSE',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(staffExport), 'StaffMaster');

    const attExport = attendanceRows.map((a) => ({
      កាលបរិច្ឆេទ: a.date,
      ម៉ោង: a.time,
      ឈ្មោះបុគ្គលិក: a.employee,
      វេន: a.session,
      ប្រភេទ: a.type,
      ចម្ងាយ: a.distance,
      ស្ថានភាពម៉ោង: a.status,
      វិធីសាស្ត្រ: a.method,
      មូលហេតុពិសេស: a.reason || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(attExport), 'AttendanceLedger');

    const misExport = missions.map((m) => ({
      ID: m.id,
      Employee: m.employee,
      MissionName: m.missionName,
      RefLetter: m.refLetter || '',
      FromDate: m.fromDate,
      ToDate: m.toDate,
      Days: m.days,
      Session: m.sessionPeriod || '',
      Location: m.location,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(misExport), 'Missions');

    const lvExport = leaveHistory.map((l) => ({
      ID: l.id,
      Employee: l.employee,
      LeaveType: l.leaveType,
      StartDate: l.startDate,
      ReturnDate: l.returnDate,
      Days: l.days,
      Status: l.status,
      Reason: l.reason,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lvExport), 'Leaves');

    XLSX.writeFile(wb, `Master_Data_Workbook_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយក Master Workbook (.xlsx) ៦ Sheets ជោគជ័យ!', 'success');
    await confirmClearModuleAfterExport({
      moduleKey: 'master_all',
      moduleLabel: 'Master Data Workbook',
      user,
      confirmAction,
      notify,
      onCleared: () => {
        onDataChanged();
        void loadMasterData();
      },
    });
  };

  const handleExportJsonSnapshot = async () => {
    if (!settingsDraft) return;
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: settingsDraft,
      holidays: holidaysDraft.map((h) => (h.name ? `${h.date}|${h.name}` : h.date)),
      leaveSettings: leaveSettingsDraft,
      employees: staffDraft,
      attendance: attendanceRows,
      missions,
      leaveHistory,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `master_data_snapshot_${getTodayYMDLocal()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('បានទាញយកឯកសារ JSON Backup ជោគជ័យ!', 'success');
    await confirmClearModuleAfterExport({
      moduleKey: 'full_backup',
      moduleLabel: 'ទិន្នន័យប្រព័ន្ធទាំងមូល (JSON Snapshot)',
      user,
      confirmAction,
      notify,
      onCleared: () => {
        onDataChanged();
        void loadMasterData();
      },
    });
  };

  const handleRestoreJsonChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.employees)) {
        notify('ឯកសារ JSON Backup មិនត្រឹមត្រូវទេ!', 'error');
        return;
      }
      const ok = await confirmAction(
        `តើអ្នកចង់ស្ដារទិន្នន័យ (បុគ្គលិក ${toKhmerNum(parsed.employees.length)} • វត្តមាន ${toKhmerNum((parsed.attendance || []).length)}) ជំនួសទិន្នន័យបច្ចុប្បន្នមែនទេ?`,
        'ស្ដារទិន្នន័យពីឯកសារ Backup',
        true
      );
      if (!ok) return;
      setSaving(true);
      try {
        const res = await apiPost<{ success: boolean; message: string }>(
          '/api/master-data/restore',
          { isAdmin: user.isAdmin, snapshot: parsed }
        );
        if (res.success) {
          notify(res.message, 'success');
          onDataChanged();
          await loadMasterData();
        } else {
          notify(res.message || 'ការស្ដារទិន្នន័យបរាជ័យ', 'error');
        }
      } finally {
        setSaving(false);
      }
    } catch {
      notify('មិនអាចអានឯកសារ JSON បានទេ', 'error');
    }
  };

  if (!user.isAdmin) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <p className="text-sm font-bold text-red-700">
          មានតែ Admin ប៉ុណ្ណោះដែលមានសិទ្ធិចូលប្រើប្រាស់ Master Data Sheet!
        </p>
      </section>
    );
  }

  const masterLauncherItems: LauncherItem[] = [
    {
      id: 'ledger',
      label: '១. តារាងវត្តមាន & នាំចូល CSV/Excel',
      desc: 'មើល កែសម្រួល និងនាំចូលកំណត់ត្រាវត្តមានពីឯកសារ CSV/Excel',
      icon: Table2,
      colorKey: 'blue',
      badge: `${toKhmerNum(attendanceRows.length)} កំណត់ត្រា`,
    },
    {
      id: 'staff',
      label: '២. បញ្ជីបុគ្គលិកស្នូល (Staff Master)',
      desc: 'គ្រប់គ្រងឈ្មោះ តួនាទី លេខសម្ងាត់ សិទ្ធិ និងព័ត៌មានលម្អិតបុគ្គលិក',
      icon: Users,
      colorKey: 'indigo',
      badge: `${toKhmerNum(staffDraft.length)} នាក់`,
    },
    {
      id: 'missions_leaves',
      label: '៣. បេសកកម្ម & សុំច្បាប់',
      desc: 'កែប្រែ ឬបន្ថែមប្រវត្តិបេសកកម្ម និងច្បាប់សម្រាករបស់បុគ្គលិក',
      icon: ClipboardList,
      colorKey: 'amber',
      badge: `${toKhmerNum(missions.length + leaveHistory.length)}`,
    },
    {
      id: 'config',
      label: '៤. ការកំណត់ប្រព័ន្ធ & ថ្ងៃឈប់សម្រាក',
      desc: 'កំណត់ទីតាំង GPS កូដ QR លក្ខខណ្ឌវត្តមាន និងថ្ងៃបុណ្យជាតិ',
      icon: Settings,
      colorKey: 'violet',
      badge: `${toKhmerNum(holidaysDraft.length)} ថ្ងៃឈប់`,
    },
    {
      id: 'backup',
      label: '៥. បម្រុងទុក & ស្ដារទិន្នន័យ',
      desc: 'ទាញយកឯកសារបម្រុងទុក JSON ពេញលេញ ឬស្ដារទិន្នន័យប្រព័ន្ធឡើងវិញ',
      icon: HardDrive,
      colorKey: 'emerald',
    },
  ];
  const activeMasterLabel =
    masterLauncherItems.find((it) => it.id === sheetTab)?.label || 'Master Data Sheet';

  const masterRightActions = (
    <div className="flex flex-wrap items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={loadMasterData}
        disabled={loading}
        className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        <span>ផ្ទុកឡើងវិញ</span>
      </button>
      <ExportActionBar
        onExportExcel={settingsDraft ? handleExportMasterWorkbook : undefined}
        printRef={masterPrintRef}
        fileName={`Master_Data_${sheetTab}_${getTodayYMDLocal()}`}
        orientation="landscape"
        shareTitle="Master Data Sheet — វិទ្យាល័យ ស្រែណូយ"
        shareText={`បុគ្គលិក ${staffDraft.length} នាក់ • វត្តមាន ${attendanceRows.length} កំណត់ត្រា • បេសកកម្ម ${missions.length} • ច្បាប់ ${leaveHistory.length}`}
        compact
      />
    </div>
  );

  if (showLauncher) {
    return (
      <ModuleLauncherGrid
        title="Master Data Sheet — កំណត់ និងគ្រប់គ្រងទិន្នន័យស្នូលប្រព័ន្ធ"
        subtitle={`បុគ្គលិក ${toKhmerNum(staffDraft.length)} · វត្តមាន ${toKhmerNum(attendanceRows.length)} · បេសកកម្ម ${toKhmerNum(missions.length)} · ច្បាប់សម្រាក ${toKhmerNum(leaveHistory.length)}${migrations.v52CsvImported ? ' · v5.2 CSV រួចរាល់' : ''}`}
        headerIcon={<Database className="w-6 h-6" />}
        headerColorKey="blue"
        items={masterLauncherItems}
        topRightExtra={masterRightActions}
        onSelect={(id) => {
          setSheetTab(id as MasterSheetTab);
          setShowLauncher(false);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <ModuleBackBar
        onBack={() => setShowLauncher(true)}
        moduleTitle="Master Data Sheet"
        activeLabel={activeMasterLabel}
        rightExtra={masterRightActions}
      />
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">

      {/* Body Content */}
      <div ref={masterPrintRef} className="p-4 space-y-4 bg-white">
        {loading ? (
          <div className="space-y-2 py-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded border border-slate-200" />
            ))}
          </div>
        ) : (
          <>
            {/* ================= SHEET 1: ATTENDANCE LEDGER & CSV/EXCEL IMPORTER ================= */}
            {sheetTab === 'ledger' && (
              <div className="space-y-4">
                {/* Import Action Strip */}
                <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.xlsx,.xls"
                      onChange={handleImportFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>បញ្ចូលឯកសារ CSV / Excel (.xlsx)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPasteBoxOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold whitespace-nowrap"
                    >
                      <FileUp className="w-3.5 h-3.5" />
                      <span>បិទភ្ជាប់អត្ថបទ CSV</span>
                    </button>

                    {attachedCsv.available && (
                      <button
                        type="button"
                        onClick={handleReimportAttachedV52}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>
                          នាំចូលទិន្នន័យ v5.2 ដែលភ្ជាប់មកជាមួយ ({toKhmerNum(attachedCsv.rowCount)} ជួរ)
                        </span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setNewAttOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>បន្ថែមកំណត់ត្រាវត្តមានថ្មី</span>
                  </button>
                </div>

                {/* Paste CSV Box */}
                {pasteBoxOpen && (
                  <div className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                    <label className="block text-xs font-bold text-slate-800">
                      បិទភ្ជាប់ទិន្នន័យ CSV (ទម្រង់ កាលបរិច្ឆេទ, ម៉ោង, អត្តលេខ/ឈ្មោះ, វេន, ប្រភេទ, ចម្ងាយ, ស្ថានភាពម៉ោង, វិធីសាស្ត្រ, មូលហេតុពិសេស)
                    </label>
                    <textarea
                      value={pasteCsvText}
                      onChange={(e) => setPasteCsvText(e.target.value)}
                      rows={5}
                      placeholder="2026-11-18,13:03:11,ធន់ លាប,ពេលរសៀល,ចូល,49 m,ទាន់ពេល,ប៊ូតុងផ្ទាល់,"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono-num"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleParsePastedCsv}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                      >
                        ពិនិត្យមើលទិន្នន័យមុននាំចូល
                      </button>
                      <button
                        type="button"
                        onClick={() => setPasteBoxOpen(false)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                      >
                        បោះបង់
                      </button>
                    </div>
                  </div>
                )}

                {/* Preview Table before Confirming Import */}
                {importPreviewRows && (
                  <div className="border border-blue-200 rounded-lg overflow-hidden bg-white">
                    <div className="px-3 py-2.5 bg-blue-50 border-b border-blue-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-blue-900">
                        ពិនិត្យមើលមុននាំចូល៖ {importFileName} ({toKhmerNum(importPreviewRows.length)} ជួរ)
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <select
                          value={importMode}
                          onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                          className="px-2.5 py-1 border border-blue-300 rounded bg-white font-semibold text-slate-800"
                        >
                          <option value="merge">បញ្ចូលបន្ថែម & រំលងជួរស្ទួន (Merge)</option>
                          <option value="replace">ជំនួសតារាងវត្តមានទាំងមូល (Replace)</option>
                        </select>
                        <button
                          type="button"
                          onClick={handleConfirmBulkImport}
                          disabled={saving}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{saving ? 'កំពុងនាំចូល...' : 'បញ្ជាក់ការនាំចូល'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportPreviewRows(null)}
                          className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 font-semibold"
                        >
                          បោះបង់
                        </button>
                      </div>
                    </div>
                    <div className="max-h-60 overflow-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead className="sticky top-0 bg-slate-100 text-slate-700">
                          <tr>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">កាលបរិច្ឆេទ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ម៉ោង</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">បុគ្គលិក</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">វេន</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ប្រភេទ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-right">ចម្ងាយ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ស្ថានភាព</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">វិធីសាស្ត្រ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">មូលហេតុពិសេស</th>
                          </tr>
                        </thead>
                        <tbody>
                          {importPreviewRows.slice(0, 50).map((r, idx) => (
                            <tr key={idx} className="border-b border-slate-100 hover:bg-slate-50 h-9">
                              <td className="px-2.5 py-1.5 font-mono-num tabular-nums whitespace-nowrap">{r.date}</td>
                              <td className="px-2.5 py-1.5 font-mono-num tabular-nums whitespace-nowrap">{r.time}</td>
                              <td className="px-2.5 py-1.5 font-semibold whitespace-nowrap">{r.employee}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{r.session}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{r.type}</td>
                              <td className="px-2.5 py-1.5 text-right font-mono-num tabular-nums whitespace-nowrap">{r.distance}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{r.status}</td>
                              <td className="px-2.5 py-1.5 font-mono-num whitespace-nowrap">{r.method}</td>
                              <td className="px-2.5 py-1.5 max-w-xs truncate">{r.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {lastImportSummary && (
                  <div className="border border-emerald-200 bg-emerald-50 rounded-lg px-3 py-2 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                    <span className="tabular-nums">
                      លទ្ធផលនាំចូលចុងក្រោយ៖ បន្ថែមវត្តមាន {toKhmerNum(lastImportSummary.attendanceAdded)} • រំលងស្ទួន {toKhmerNum(lastImportSummary.attendanceSkipped)} • បុគ្គលិកថ្មី {toKhmerNum(lastImportSummary.employeesCreated.length)} ({lastImportSummary.employeesCreated.join(', ') || 'គ្មាន'}) • បេសកកម្ម {toKhmerNum(lastImportSummary.missionsSynced)} • ច្បាប់ {toKhmerNum(lastImportSummary.leavesSynced)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLastImportSummary(null)}
                      className="text-emerald-800 hover:text-emerald-950 font-bold"
                    >
                      បិទ
                    </button>
                  </div>
                )}

                {/* Inline New Attendance Row Form */}
                {newAttOpen && (
                  <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">កាលបរិច្ឆេទ</label>
                      <input
                        type="date"
                        value={newAttDraft.date || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, date: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ម៉ោង</label>
                      <input
                        type="text"
                        value={newAttDraft.time || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, time: e.target.value }))}
                        placeholder="07:00:00"
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">បុគ្គលិក</label>
                      <select
                        value={newAttDraft.employee || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, employee: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-semibold"
                      >
                        {staffDraft.map((emp) => (
                          <option key={emp.id} value={emp.nameKh}>
                            {emp.nameKh}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">វេន</label>
                      <select
                        value={newAttDraft.session || 'ពេលព្រឹក'}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, session: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      >
                        <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                        <option value="ពេលរសៀល">ពេលរសៀល</option>
                        <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                        <option value="កម្មវិធី/ប្រជុំ (វេនព្រឹក)">កម្មវិធី/ប្រជុំ (វេនព្រឹក)</option>
                        <option value="កម្មវិធី/ប្រជុំ (វេនរសៀល)">កម្មវិធី/ប្រជុំ (វេនរសៀល)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ប្រភេទ</label>
                      <select
                        value={newAttDraft.type || 'ចូល'}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, type: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      >
                        <option value="ចូល">ចូល</option>
                        <option value="ចេញ">ចេញ</option>
                        <option value="-">-</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ចម្ងាយ</label>
                      <input
                        type="text"
                        value={newAttDraft.distance || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, distance: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">ស្ថានភាពម៉ោង</label>
                      <input
                        type="text"
                        value={newAttDraft.status || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, status: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-600 mb-0.5">វិធីសាស្ត្រ</label>
                      <input
                        type="text"
                        value={newAttDraft.method || ''}
                        onChange={(e) => setNewAttDraft((p) => ({ ...p, method: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2 flex items-end gap-2">
                      <div className="flex-1">
                        <label className="block font-semibold text-slate-600 mb-0.5">មូលហេតុពិសេស</label>
                        <input
                          type="text"
                          value={newAttDraft.reason || ''}
                          onChange={(e) => setNewAttDraft((p) => ({ ...p, reason: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleQuickFillNewAttendance}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 font-semibold whitespace-nowrap"
                        title="ទាញម៉ោងចូល-ចេញស្ដង់ដាររបស់បុគ្គលិកមកបំពេញស្វ័យប្រវត្តិ"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>បំពេញម៉ោងស្ដង់ដារ</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateAttendanceRow}
                        disabled={saving}
                        className="px-3 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold whitespace-nowrap"
                      >
                        រក្សាទុក
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAttOpen(false)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-700"
                      >
                        បិទ
                      </button>
                    </div>
                  </div>
                )}

                {/* Search & Filter Row */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះ វិធីសាស្ត្រ មូលហេតុ ស្ថានភាព..."
                      className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <input
                    type="date"
                    value={ledgerDate}
                    onChange={(e) => setLedgerDate(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono-num"
                  />
                  <select
                    value={ledgerEmp}
                    onChange={(e) => setLedgerEmp(e.target.value)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    <option value="ALL">បុគ្គលិកទាំងអស់ ({toKhmerNum(staffDraft.length)})</option>
                    {staffDraft.map((e) => (
                      <option key={e.id} value={e.nameKh}>
                        {e.nameKh}
                      </option>
                    ))}
                  </select>
                  {(ledgerSearch || ledgerDate || ledgerEmp !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerSearch('');
                        setLedgerDate('');
                        setLedgerEmp('ALL');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50"
                    >
                      សម្អាតតម្រង
                    </button>
                  )}
                  <span className="text-[11px] text-slate-500 ml-auto">
                    ចុចលើជួរណាមួយក្នុងតារាងដើម្បីកែប្រែដោយផ្ទាល់
                  </span>
                </div>

                {/* Attendance Master Spreadsheet */}
                {filteredAttendance.length === 0 ? (
                  <div className="border border-slate-200 rounded-lg p-8 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      មិនមានកំណត់ត្រាវត្តមានដែលត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ។
                    </p>
                    {attachedCsv.available && (
                      <button
                        type="button"
                        onClick={handleReimportAttachedV52}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-bold"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>នាំចូលទិន្នន័យ v5.2</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-lg overflow-auto max-h-[540px]">
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-100 text-slate-700 z-10">
                        <tr>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-center w-10">#</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">កាលបរិច្ឆេទ</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">ម៉ោង</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">ឈ្មោះបុគ្គលិក</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">វេន</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">ប្រភេទ</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-right">ចម្ងាយ</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">ស្ថានភាពម៉ោង</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">វិធីសាស្ត្រ</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-left">មូលហេតុពិសេស</th>
                          <th className="border-b border-slate-200 px-2.5 py-2 text-center w-20">សកម្មភាព</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredAttendance.map((rec, idx) => {
                          const isEditing = editingAttId === rec.id && editingAttDraft;
                          const statusColor = rec.status.includes('ទាន់ពេល')
                            ? 'text-emerald-700'
                            : rec.status.includes('យឺត') || rec.status.includes('មុន')
                            ? 'text-amber-700'
                            : rec.status.includes('បេសកកម្ម')
                            ? 'text-blue-700'
                            : rec.status.includes('សុំច្បាប់')
                            ? 'text-purple-700'
                            : 'text-slate-700';

                          if (isEditing && editingAttDraft) {
                            return (
                              <tr key={rec.id} className="bg-amber-50/70 border-b border-slate-200">
                                <td className="px-2 py-1.5 text-center font-mono-num tabular-nums">
                                  {idx + 1}
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="date"
                                    value={editingAttDraft.date}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, date: e.target.value })
                                    }
                                    className="w-32 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono-num"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.time}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, time: e.target.value })
                                    }
                                    className="w-24 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono-num"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.employee}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, employee: e.target.value })
                                    }
                                    className="w-28 px-1.5 py-1 border border-slate-300 rounded bg-white font-semibold"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.session}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, session: e.target.value })
                                    }
                                    className="w-28 px-1.5 py-1 border border-slate-300 rounded bg-white"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.type}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, type: e.target.value })
                                    }
                                    className="w-16 px-1.5 py-1 border border-slate-300 rounded bg-white"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.distance}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, distance: e.target.value })
                                    }
                                    className="w-20 px-1.5 py-1 border border-slate-300 rounded bg-white text-right font-mono-num"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.status}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, status: e.target.value })
                                    }
                                    className="w-28 px-1.5 py-1 border border-slate-300 rounded bg-white"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.method}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, method: e.target.value })
                                    }
                                    className="w-32 px-1.5 py-1 border border-slate-300 rounded bg-white font-mono-num"
                                  />
                                </td>
                                <td className="px-1.5 py-1">
                                  <input
                                    type="text"
                                    value={editingAttDraft.reason || ''}
                                    onChange={(e) =>
                                      setEditingAttDraft({ ...editingAttDraft, reason: e.target.value })
                                    }
                                    className="w-40 px-1.5 py-1 border border-slate-300 rounded bg-white"
                                  />
                                </td>
                                <td className="px-1.5 py-1 text-center whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={handleSaveInlineAttendance}
                                    className="p-1 text-emerald-700 hover:bg-emerald-100 rounded mr-1"
                                    title="រក្សាទុក"
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingAttId(null);
                                      setEditingAttDraft(null);
                                    }}
                                    className="p-1 text-slate-500 hover:bg-slate-200 rounded"
                                    title="បោះបង់"
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          }

                          return (
                            <tr
                              key={rec.id}
                              onClick={() => {
                                setEditingAttId(rec.id);
                                setEditingAttDraft({ ...rec });
                              }}
                              title="ចុចដើម្បីកែប្រែជួរនេះ"
                              className="border-b border-slate-100 hover:bg-blue-50/50 h-10 cursor-pointer"
                            >
                              <td className="px-2.5 py-1.5 text-center font-mono-num tabular-nums text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono-num tabular-nums whitespace-nowrap">
                                {rec.date}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono-num tabular-nums whitespace-nowrap">
                                {rec.time}
                              </td>
                              <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                                {rec.employee}
                              </td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{rec.session}</td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{rec.type}</td>
                              <td className="px-2.5 py-1.5 text-right font-mono-num tabular-nums whitespace-nowrap">
                                {rec.distance}
                              </td>
                              <td className={`px-2.5 py-1.5 font-semibold whitespace-nowrap ${statusColor}`}>
                                {rec.status}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono-num whitespace-nowrap text-slate-600">
                                {rec.method}
                              </td>
                              <td className="px-2.5 py-1.5 max-w-[260px] truncate" title={rec.reason || ''}>
                                {rec.reason || '-'}
                              </td>
                              <td
                                className="px-2 py-1.5 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAttId(rec.id);
                                    setEditingAttDraft({ ...rec });
                                  }}
                                  className="p-1 text-blue-700 hover:bg-blue-50 rounded mr-1"
                                  title="កែប្រែ"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAttendanceRow(rec)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="លុប"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ================= SHEET 2: STAFF MASTER DIRECTORY ================= */}
            {sheetTab === 'staff' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="relative flex-1 min-w-[220px] max-w-md">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="ស្វែងរកបុគ្គលិកតាមអត្តលេខ ឈ្មោះ តួនាទី មុខវិជ្ជា..."
                      className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleApplyStandardHoursAllStaff}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>អនុវត្តម៉ោងស្ដង់ដារលើបុគ្គលិកទាំងអស់</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddStaffRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>បន្ថែមបុគ្គលិកថ្មី</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveStaffBatch}
                      disabled={saving || (dirtyStaffIds.size === 0 && deletedStaffIds.length === 0)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        រក្សាទុកបញ្ជីបុគ្គលិក ({toKhmerNum(dirtyStaffIds.size + deletedStaffIds.length)})
                      </span>
                    </button>
                  </div>
                </div>

                {/* Click-to-Fill / Detail Edit Drawer */}
                {editingStaffDetail && (
                  <div className="border border-blue-200 rounded-lg p-3.5 bg-blue-50/40 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200 pb-2">
                      <span className="font-bold text-blue-900">
                        បំពេញ និងកែប្រែព័ត៌មានលម្អិត៖ {editingStaffDetail.nameKh || editingStaffDetail.id}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingStaffDetail({
                              ...editingStaffDetail,
                              morningIn: '07:00',
                              morningOut: '11:30',
                              afternoonIn: '13:30',
                              afternoonOut: '17:00',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-300 bg-white hover:bg-blue-50 text-blue-800 font-semibold"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>បំពេញម៉ោងស្ដង់ដារ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStaffDetail(null)}
                          className="p-1 text-slate-500 hover:bg-slate-200 rounded"
                          title="បិទ"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">អត្តលេខ</label>
                        <input
                          type="text"
                          value={editingStaffDetail.id}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, id: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-600 mb-0.5">គោត្តនាម-នាម</label>
                        <input
                          type="text"
                          value={editingStaffDetail.nameKh}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, nameKh: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ឈ្មោះឡាតាំង</label>
                        <input
                          type="text"
                          value={editingStaffDetail.nameLatin}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, nameLatin: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ភេទ</label>
                        <select
                          value={editingStaffDetail.gender}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, gender: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          <option value="ប្រុស">ប្រុស</option>
                          <option value="ស្រី">ស្រី</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ថ្ងៃខែឆ្នាំកំណើត</label>
                        <input
                          type="text"
                          value={editingStaffDetail.dob || ''}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, dob: e.target.value })
                          }
                          placeholder="YYYY-MM-DD"
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">កម្រិត / ក្របខ័ណ្ឌ</label>
                        <input
                          type="text"
                          value={editingStaffDetail.level || ''}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, level: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">តួនាទី</label>
                        <input
                          type="text"
                          value={editingStaffDetail.duty}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, duty: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">មុខវិជ្ជា</label>
                        <input
                          type="text"
                          value={editingStaffDetail.subject}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, subject: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">បន្ទុកថ្នាក់</label>
                        <input
                          type="text"
                          value={editingStaffDetail.homeroomClass}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, homeroomClass: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ទូរសព្ទ</label>
                        <input
                          type="text"
                          value={editingStaffDetail.phone}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, phone: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">លេខសម្ងាត់</label>
                        <input
                          type="text"
                          value={editingStaffDetail.password}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, password: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ព្រឹក ចូល</label>
                        <input
                          type="text"
                          value={editingStaffDetail.morningIn}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, morningIn: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">ព្រឹក ចេញ</label>
                        <input
                          type="text"
                          value={editingStaffDetail.morningOut}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, morningOut: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">រសៀល ចូល</label>
                        <input
                          type="text"
                          value={editingStaffDetail.afternoonIn}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, afternoonIn: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-0.5">រសៀល ចេញ</label>
                        <input
                          type="text"
                          value={editingStaffDetail.afternoonOut}
                          onChange={(e) =>
                            setEditingStaffDetail({ ...editingStaffDetail, afternoonOut: e.target.value })
                          }
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            checked={Boolean(editingStaffDetail.isDenied)}
                            onChange={(e) =>
                              setEditingStaffDetail({
                                ...editingStaffDetail,
                                isDenied: e.target.checked,
                              })
                            }
                          />
                          <span>បិទសិទ្ធិគណនី</span>
                        </label>
                      </div>
                      <div className="flex items-end justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleApplyStaffDetailModal}
                          className="px-3.5 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold whitespace-nowrap"
                        >
                          អនុវត្តចូលតារាង
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="border border-slate-200 rounded-lg overflow-auto max-h-[560px]">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-100 text-slate-700 z-10">
                      <tr>
                        <th className="border-b border-slate-200 px-2 py-2 text-center w-9">#</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">អត្តលេខ</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">គោត្តនាម-នាម</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">អក្សរឡាតាំង</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">ភេទ</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">តួនាទី</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">មុខវិជ្ជា</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">បន្ទុក</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">ទូរសព្ទ</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">វេនព្រឹក</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">វេនរសៀល</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-left">លេខសម្ងាត់</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-center">បិទគណនី</th>
                        <th className="border-b border-slate-200 px-2 py-2 text-center w-20">សកម្មភាព</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStaff.map((emp, idx) => {
                        const isDirty = dirtyStaffIds.has(emp.id);
                        return (
                          <tr
                            key={emp.id}
                            className={`border-b border-slate-100 h-10 ${
                              isDirty ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="px-2 py-1 text-center font-mono-num tabular-nums text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.id}
                                onChange={(e) => updateStaffCell(emp.id, 'id', e.target.value)}
                                className="w-20 px-1.5 py-1 border border-slate-200 rounded bg-white font-mono-num"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.nameKh}
                                onChange={(e) => updateStaffCell(emp.id, 'nameKh', e.target.value)}
                                className="w-32 px-1.5 py-1 border border-slate-200 rounded bg-white font-semibold"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.nameLatin}
                                onChange={(e) => updateStaffCell(emp.id, 'nameLatin', e.target.value)}
                                className="w-28 px-1.5 py-1 border border-slate-200 rounded bg-white font-mono-num"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <select
                                value={emp.gender}
                                onChange={(e) => updateStaffCell(emp.id, 'gender', e.target.value)}
                                className="px-1.5 py-1 border border-slate-200 rounded bg-white"
                              >
                                <option value="ប្រុស">ប្រុស</option>
                                <option value="ស្រី">ស្រី</option>
                              </select>
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.duty}
                                onChange={(e) => updateStaffCell(emp.id, 'duty', e.target.value)}
                                className="w-28 px-1.5 py-1 border border-slate-200 rounded bg-white"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.subject}
                                onChange={(e) => updateStaffCell(emp.id, 'subject', e.target.value)}
                                className="w-28 px-1.5 py-1 border border-slate-200 rounded bg-white"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.homeroomClass}
                                onChange={(e) => updateStaffCell(emp.id, 'homeroomClass', e.target.value)}
                                className="w-16 px-1.5 py-1 border border-slate-200 rounded bg-white font-mono-num"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.phone}
                                onChange={(e) => updateStaffCell(emp.id, 'phone', e.target.value)}
                                className="w-28 px-1.5 py-1 border border-slate-200 rounded bg-white font-mono-num"
                              />
                            </td>
                            <td className="px-1.5 py-1 whitespace-nowrap">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={emp.morningIn}
                                  onChange={(e) => updateStaffCell(emp.id, 'morningIn', e.target.value)}
                                  className="w-14 px-1 py-1 border border-slate-200 rounded bg-white font-mono-num text-center"
                                />
                                <input
                                  type="text"
                                  value={emp.morningOut}
                                  onChange={(e) => updateStaffCell(emp.id, 'morningOut', e.target.value)}
                                  className="w-14 px-1 py-1 border border-slate-200 rounded bg-white font-mono-num text-center"
                                />
                              </div>
                            </td>
                            <td className="px-1.5 py-1 whitespace-nowrap">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={emp.afternoonIn}
                                  onChange={(e) => updateStaffCell(emp.id, 'afternoonIn', e.target.value)}
                                  className="w-14 px-1 py-1 border border-slate-200 rounded bg-white font-mono-num text-center"
                                />
                                <input
                                  type="text"
                                  value={emp.afternoonOut}
                                  onChange={(e) => updateStaffCell(emp.id, 'afternoonOut', e.target.value)}
                                  className="w-14 px-1 py-1 border border-slate-200 rounded bg-white font-mono-num text-center"
                                />
                              </div>
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="text"
                                value={emp.password}
                                onChange={(e) => updateStaffCell(emp.id, 'password', e.target.value)}
                                className="w-20 px-1.5 py-1 border border-slate-200 rounded bg-white font-mono-num"
                              />
                            </td>
                            <td className="px-2 py-1 text-center">
                              <input
                                type="checkbox"
                                checked={Boolean(emp.isDenied)}
                                onChange={(e) => updateStaffCell(emp.id, 'isDenied', e.target.checked)}
                              />
                            </td>
                            <td className="px-2 py-1 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setEditingStaffDetail({ ...emp })}
                                className="p-1 text-blue-700 hover:bg-blue-50 rounded mr-1"
                                title="បំពេញ & កែប្រែលម្អិត"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveStaffRow(emp)}
                                className="p-1 text-red-600 hover:bg-red-50 rounded"
                                title="លុប"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ================= SHEET 3: MISSIONS & LEAVES CLICK-TO-FILL / EDIT ================= */}
            {sheetTab === 'missions_leaves' && (
              <div className="space-y-6">
                {/* Missions Panel */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <CalendarCheck2 className="w-4 h-4 text-blue-700" />
                      <span>បញ្ជីបេសកកម្មផ្លូវការ ({toKhmerNum(missions.length)})</span>
                      <span className="text-[11px] font-normal text-slate-500">
                        (ចុចលើជួរណាមួយដើម្បីទាញមកកែប្រែ)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMissionId(null);
                        setMissionDraft({
                          employee: staffDraft[0]?.nameKh || '',
                          missionName: '',
                          location: '',
                          refLetter: '',
                          fromDate: getTodayYMDLocal(),
                          toDate: getTodayYMDLocal(),
                          sessionPeriod: 'ពេញមួយថ្ងៃ',
                          assignedBy: user.nameKh || 'Admin',
                          note: '',
                        });
                        setMissionFormOpen((v) => !v || editingMissionId !== null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>បំពេញបេសកកម្មថ្មី</span>
                    </button>
                  </div>

                  {missionFormOpen && (
                    <div className="p-3.5 bg-blue-50/40 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">បុគ្គលិក</label>
                        <select
                          value={missionDraft.employee}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, employee: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-semibold"
                        >
                          {staffDraft.map((emp) => (
                            <option key={emp.id} value={emp.nameKh}>
                              {emp.nameKh}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-0.5">ឈ្មោះបេសកកម្ម / ប្រធានបទ</label>
                        <input
                          type="text"
                          value={missionDraft.missionName}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, missionName: e.target.value }))}
                          placeholder="ឧ. ប្រជុំបូកសរុប / សិក្ខាសាលា..."
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">លិខិតយោង / លេខ</label>
                        <input
                          type="text"
                          value={missionDraft.refLetter}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, refLetter: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ទីតាំងបេសកកម្ម</label>
                        <input
                          type="text"
                          value={missionDraft.location}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, location: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ពីថ្ងៃ</label>
                        <input
                          type="date"
                          value={missionDraft.fromDate}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, fromDate: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ដល់ថ្ងៃ</label>
                        <input
                          type="date"
                          value={missionDraft.toDate}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, toDate: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">វេន (បើថ្ងៃតែមួយ)</label>
                        <select
                          value={missionDraft.sessionPeriod}
                          onChange={(e) =>
                            setMissionDraft((p) => ({
                              ...p,
                              sessionPeriod: e.target.value as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល',
                            }))
                          }
                          disabled={missionDraft.fromDate !== missionDraft.toDate}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white disabled:bg-slate-100"
                        >
                          <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                          <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                          <option value="ពេលរសៀល">ពេលរសៀល</option>
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block font-semibold text-slate-700 mb-0.5">កំណត់សម្គាល់</label>
                        <input
                          type="text"
                          value={missionDraft.note}
                          onChange={(e) => setMissionDraft((p) => ({ ...p, note: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div className="flex items-end justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleSaveMission}
                          disabled={saving}
                          className="px-3.5 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold whitespace-nowrap"
                        >
                          {editingMissionId ? 'រក្សាទុកការកែប្រែ' : 'រក្សាទុកបេសកកម្ម'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMissionFormOpen(false);
                            setEditingMissionId(null);
                          }}
                          className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700"
                        >
                          បិទ
                        </button>
                      </div>
                    </div>
                  )}

                  {missions.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">មិនទាន់មានកំណត់ត្រាបេសកកម្មទេ។</div>
                  ) : (
                    <div className="overflow-auto max-h-72">
                      <table className="w-full text-xs border-collapse">
                        <thead className="sticky top-0 bg-slate-50 text-slate-700 z-10">
                          <tr>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-center w-9">#</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">បុគ្គលិក</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ឈ្មោះបេសកកម្ម</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ទីតាំង</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ពីថ្ងៃ ➔ ដល់ថ្ងៃ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">វេន / ថ្ងៃ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-center w-20">សកម្មភាព</th>
                          </tr>
                        </thead>
                        <tbody>
                          {missions.map((m, idx) => (
                            <tr
                              key={m.id}
                              onClick={() => {
                                setEditingMissionId(m.id);
                                setMissionDraft({
                                  employee: m.employee,
                                  missionName: m.missionName,
                                  location: m.location || '',
                                  refLetter: m.refLetter || '',
                                  fromDate: m.fromDate,
                                  toDate: m.toDate,
                                  sessionPeriod:
                                    (m.sessionPeriod as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល') ||
                                    'ពេញមួយថ្ងៃ',
                                  assignedBy: m.assignedBy || 'Admin',
                                  note: m.note || '',
                                });
                                setMissionFormOpen(true);
                              }}
                              title="ចុចដើម្បីបំពេញ/កែប្រែបេសកកម្មនេះ"
                              className="border-b border-slate-100 hover:bg-blue-50/50 h-10 cursor-pointer"
                            >
                              <td className="px-2.5 py-1.5 text-center font-mono-num text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                                {m.employee}
                              </td>
                              <td className="px-2.5 py-1.5">{m.missionName}</td>
                              <td className="px-2.5 py-1.5 text-slate-600">{m.location || '-'}</td>
                              <td className="px-2.5 py-1.5 font-mono-num whitespace-nowrap">
                                {m.fromDate} ➔ {m.toDate}
                              </td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap tabular-nums">
                                {m.sessionPeriod || 'ពេញថ្ងៃ'} ({toKhmerNum(m.days)} ថ្ងៃ)
                              </td>
                              <td
                                className="px-2 py-1.5 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMissionId(m.id);
                                    setMissionDraft({
                                      employee: m.employee,
                                      missionName: m.missionName,
                                      location: m.location || '',
                                      refLetter: m.refLetter || '',
                                      fromDate: m.fromDate,
                                      toDate: m.toDate,
                                      sessionPeriod:
                                        (m.sessionPeriod as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល') ||
                                        'ពេញមួយថ្ងៃ',
                                      assignedBy: m.assignedBy || 'Admin',
                                      note: m.note || '',
                                    });
                                    setMissionFormOpen(true);
                                  }}
                                  className="p-1 text-blue-700 hover:bg-blue-50 rounded mr-1"
                                  title="កែប្រែ"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMission(m)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="លុប"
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
                </div>

                {/* Leaves Panel */}
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      <span>បញ្ជីពាក្យសុំច្បាប់ ({toKhmerNum(leaveHistory.length)})</span>
                      <span className="text-[11px] font-normal text-slate-500">
                        (ចុចលើជួរដើម្បីទាញយកគំរូមកបំពេញថ្មី ឬចុចប៊ូតុងអនុម័ត/បដិសេធ)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLeaveFormOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>បំពេញពាក្យសុំច្បាប់ថ្មី</span>
                    </button>
                  </div>

                  {leaveFormOpen && (
                    <div className="p-3.5 bg-blue-50/40 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">បុគ្គលិក</label>
                        <select
                          value={leaveDraft.employee}
                          onChange={(e) => setLeaveDraft((p) => ({ ...p, employee: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-semibold"
                        >
                          {staffDraft.map((emp) => (
                            <option key={emp.id} value={emp.nameKh}>
                              {emp.nameKh}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ប្រភេទច្បាប់</label>
                        <select
                          value={leaveDraft.leaveType}
                          onChange={(e) => setLeaveDraft((p) => ({ ...p, leaveType: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        >
                          <option value="ច្បាប់ធម្មតា">ច្បាប់ធម្មតា</option>
                          <option value="ច្បាប់ប្រចាំឆ្នាំ">ច្បាប់ប្រចាំឆ្នាំ</option>
                          <option value="ច្បាប់ឈឺ">ច្បាប់ឈឺ</option>
                          <option value="ច្បាប់ពិសេស">ច្បាប់ពិសេស</option>
                          <option value="ច្បាប់មាតុភាព">ច្បាប់មាតុភាព</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ថ្ងៃឈប់សម្រាក</label>
                        <input
                          type="date"
                          value={leaveDraft.startDate}
                          onChange={(e) => setLeaveDraft((p) => ({ ...p, startDate: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">ថ្ងៃចូលបម្រើការវិញ</label>
                        <input
                          type="date"
                          value={leaveDraft.returnDate}
                          onChange={(e) => setLeaveDraft((p) => ({ ...p, returnDate: e.target.value }))}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white font-mono-num"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-0.5">វេន (បើថ្ងៃតែមួយ)</label>
                        <select
                          value={leaveDraft.sessionPeriod}
                          onChange={(e) =>
                            setLeaveDraft((p) => ({
                              ...p,
                              sessionPeriod: e.target.value as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល',
                            }))
                          }
                          disabled={leaveDraft.startDate !== leaveDraft.returnDate}
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white disabled:bg-slate-100"
                        >
                          <option value="ពេញមួយថ្ងៃ">ពេញមួយថ្ងៃ</option>
                          <option value="ពេលព្រឹក">ពេលព្រឹក</option>
                          <option value="ពេលរសៀល">ពេលរសៀល</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-0.5">មូលហេតុសុំច្បាប់</label>
                        <input
                          type="text"
                          value={leaveDraft.reason}
                          onChange={(e) => setLeaveDraft((p) => ({ ...p, reason: e.target.value }))}
                          placeholder="បញ្ជាក់មូលហេតុ..."
                          className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                        />
                      </div>
                      <div className="flex items-end justify-end gap-2">
                        <button
                          type="button"
                          onClick={handleCreateLeave}
                          disabled={saving}
                          className="px-3.5 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-bold whitespace-nowrap"
                        >
                          បញ្ជូនសំណើច្បាប់
                        </button>
                        <button
                          type="button"
                          onClick={() => setLeaveFormOpen(false)}
                          className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700"
                        >
                          បិទ
                        </button>
                      </div>
                    </div>
                  )}

                  {leaveHistory.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">មិនទាន់មានកំណត់ត្រាសុំច្បាប់ទេ។</div>
                  ) : (
                    <div className="overflow-auto max-h-72">
                      <table className="w-full text-xs border-collapse">
                        <thead className="sticky top-0 bg-slate-50 text-slate-700 z-10">
                          <tr>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-center w-9">#</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">បុគ្គលិក</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ប្រភេទច្បាប់</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ថ្ងៃឈប់ ➔ ចូលវិញ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">វេន / ថ្ងៃ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">មូលហេតុ</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-left">ស្ថានភាព</th>
                            <th className="border-b border-slate-200 px-2.5 py-2 text-center">សកម្មភាព</th>
                          </tr>
                        </thead>
                        <tbody>
                          {leaveHistory.map((lv, idx) => (
                            <tr
                              key={lv.id}
                              onClick={() => {
                                setLeaveDraft({
                                  employee: lv.employee,
                                  leaveType: lv.leaveType,
                                  startDate: lv.startDate,
                                  returnDate: lv.returnDate,
                                  sessionPeriod:
                                    (lv.sessionPeriod as 'ពេញមួយថ្ងៃ' | 'ពេលព្រឹក' | 'ពេលរសៀល') ||
                                    'ពេញមួយថ្ងៃ',
                                  reason: lv.reason || '',
                                });
                                setLeaveFormOpen(true);
                              }}
                              title="ចុចដើម្បីទាញយកទិន្នន័យនេះមកបំពេញសំណើថ្មី"
                              className="border-b border-slate-100 hover:bg-blue-50/50 h-10 cursor-pointer"
                            >
                              <td className="px-2.5 py-1.5 text-center font-mono-num text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                                {lv.employee}
                              </td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap">{lv.leaveType}</td>
                              <td className="px-2.5 py-1.5 font-mono-num whitespace-nowrap">
                                {lv.startDate} ➔ {lv.returnDate}
                              </td>
                              <td className="px-2.5 py-1.5 whitespace-nowrap tabular-nums">
                                {lv.sessionPeriod || 'ពេញថ្ងៃ'} ({toKhmerNum(lv.days)} ថ្ងៃ)
                              </td>
                              <td className="px-2.5 py-1.5 max-w-[200px] truncate" title={lv.reason}>
                                {lv.reason}
                              </td>
                              <td
                                className={`px-2.5 py-1.5 font-bold whitespace-nowrap ${
                                  lv.status === 'APPROVED'
                                    ? 'text-emerald-700'
                                    : lv.status === 'REJECTED'
                                    ? 'text-red-600'
                                    : 'text-amber-700'
                                }`}
                              >
                                {lv.status === 'APPROVED'
                                  ? 'អនុម័ត'
                                  : lv.status === 'REJECTED'
                                  ? 'បដិសេធ'
                                  : 'រង់ចាំ'}
                              </td>
                              <td
                                className="px-2 py-1.5 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {lv.status !== 'APPROVED' && (
                                  <button
                                    type="button"
                                    onClick={() => handleLeaveAction(lv, 'APPROVED')}
                                    className="px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-bold mr-1"
                                  >
                                    អនុម័ត
                                  </button>
                                )}
                                {lv.status !== 'REJECTED' && (
                                  <button
                                    type="button"
                                    onClick={() => handleLeaveAction(lv, 'REJECTED')}
                                    className="px-2 py-1 rounded bg-amber-50 text-amber-700 hover:bg-amber-100 font-bold mr-1"
                                  >
                                    បដិសេធ
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLeave(lv)}
                                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                                  title="លុប"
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
                </div>
              </div>
            )}

            {/* ================= SHEET 4: SYSTEM PARAMETERS & HOLIDAYS ================= */}
            {sheetTab === 'config' && settingsDraft && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">
                    កែប្រែប៉ារ៉ាម៉ែត្រប្រព័ន្ធ GPS កាលវិភាគ ការិយាល័យ Admin និងថ្ងៃឈប់សម្រាកប្រចាំឆ្នាំក្នុងតារាងតែមួយ៖
                  </p>
                  <button
                    type="button"
                    onClick={handleSaveConfig}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកការកំណត់ប្រព័ន្ធទាំងអស់'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Left: Key-Value System Parameters Sheet */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-800">
                      តារាងការកំណត់ស្ថាប័ន ទីតាំង និងពេលវេលា (System Parameters)
                    </div>
                    <table className="w-full text-xs border-collapse">
                      <tbody>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700 w-44">ឈ្មោះសាលា/ស្ថាប័ន</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={settingsDraft.orgInfo?.orgName || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  orgInfo: { ...settingsDraft.orgInfo, orgName: e.target.value },
                                })
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-semibold"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">អង្គភាពលើ (ការិយាល័យ)</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={settingsDraft.orgInfo?.parentOrg || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  orgInfo: { ...settingsDraft.orgInfo, parentOrg: e.target.value },
                                })
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">ស្រុក / ខេត្ត / កន្លែងសង្ខេប</td>
                          <td className="px-3 py-1.5 grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={settingsDraft.orgInfo?.district || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  orgInfo: { ...settingsDraft.orgInfo, district: e.target.value },
                                })
                              }
                              placeholder="ស្រុក"
                              className="px-2 py-1 border border-slate-300 rounded bg-white"
                            />
                            <input
                              type="text"
                              value={settingsDraft.orgInfo?.province || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  orgInfo: { ...settingsDraft.orgInfo, province: e.target.value },
                                })
                              }
                              placeholder="ខេត្ត"
                              className="px-2 py-1 border border-slate-300 rounded bg-white"
                            />
                            <input
                              type="text"
                              value={settingsDraft.orgInfo?.placeShort || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  orgInfo: { ...settingsDraft.orgInfo, placeShort: e.target.value },
                                })
                              }
                              placeholder="ទីកន្លែង"
                              className="px-2 py-1 border border-slate-300 rounded bg-white"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">GPS ចូល (Lat / Lon / ម៉ែត្រ)</td>
                          <td className="px-3 py-1.5 grid grid-cols-3 gap-1.5">
                            <input
                              type="number"
                              step="0.0001"
                              value={settingsDraft.latIn}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, latIn: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                            <input
                              type="number"
                              step="0.0001"
                              value={settingsDraft.lonIn}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, lonIn: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                            <input
                              type="number"
                              value={settingsDraft.maxDistIn}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, maxDistIn: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">GPS ចេញ (Lat / Lon / ម៉ែត្រ)</td>
                          <td className="px-3 py-1.5 grid grid-cols-3 gap-1.5">
                            <input
                              type="number"
                              step="0.0001"
                              value={settingsDraft.latOut}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, latOut: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                            <input
                              type="number"
                              step="0.0001"
                              value={settingsDraft.lonOut}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, lonOut: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                            <input
                              type="number"
                              value={settingsDraft.maxDistOut}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, maxDistOut: Number(e.target.value) })
                              }
                              className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">ថ្ងៃចាប់ផ្ដើមអនុវត្តប្រព័ន្ធ</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="date"
                              value={settingsDraft.effectiveStartDate || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  effectiveStartDate: e.target.value,
                                })
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100">
                          <td className="px-3 py-2 font-semibold text-slate-700">
                            ម៉ោងចុះវត្តមានចូល (ព្រឹក / រសៀល) & បិទវត្តមាន
                          </td>
                          <td className="px-3 py-2 space-y-1.5">
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                              <div>
                                <div className="text-[10px] text-emerald-800 font-semibold">ចាប់ផ្ដើមចូលព្រឹក</div>
                                <input
                                  type="time"
                                  value={settingsDraft.allowedStart}
                                  onChange={(e) =>
                                    setSettingsDraft({ ...settingsDraft, allowedStart: e.target.value })
                                  }
                                  className="w-full px-2 py-1 border border-emerald-300 rounded bg-white font-mono-num"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-emerald-800 font-semibold">បញ្ចប់ចូលព្រឹក</div>
                                <input
                                  type="time"
                                  value={settingsDraft.morningInEnd || '11:30'}
                                  onChange={(e) =>
                                    setSettingsDraft({ ...settingsDraft, morningInEnd: e.target.value })
                                  }
                                  className="w-full px-2 py-1 border border-emerald-300 rounded bg-white font-mono-num"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-blue-800 font-semibold">ចាប់ផ្ដើមចូលរសៀល</div>
                                <input
                                  type="time"
                                  value={settingsDraft.afternoonAllowedStart}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      afternoonAllowedStart: e.target.value,
                                    })
                                  }
                                  className="w-full px-2 py-1 border border-blue-300 rounded bg-white font-mono-num"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-blue-800 font-semibold">បញ្ចប់ចូលរសៀល</div>
                                <input
                                  type="time"
                                  value={settingsDraft.afternoonInEnd || '17:00'}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      afternoonInEnd: e.target.value,
                                    })
                                  }
                                  className="w-full px-2 py-1 border border-blue-300 rounded bg-white font-mono-num"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-slate-700 font-semibold">បិទវត្តមានប្រចាំថ្ងៃ</div>
                                <input
                                  type="time"
                                  value={settingsDraft.allowedEnd}
                                  onChange={(e) =>
                                    setSettingsDraft({ ...settingsDraft, allowedEnd: e.target.value })
                                  }
                                  className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">អនុគ្រោះមកយឺត / ចេញមុន (នាទី)</td>
                          <td className="px-3 py-1.5 space-y-1.5">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="number"
                                min={0}
                                value={settingsDraft.lateGraceMinutes ?? 5}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    lateGraceMinutes: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                placeholder="អនុគ្រោះយឺត"
                                className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                              />
                              <input
                                type="number"
                                min={0}
                                value={settingsDraft.earlyOutGraceMinutes ?? 5}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    earlyOutGraceMinutes: Math.max(0, Number(e.target.value)),
                                  })
                                }
                                placeholder="អនុគ្រោះចេញមុន"
                                className="px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                              />
                            </div>
                            <label className="inline-flex items-center gap-1.5 text-slate-800">
                              <input
                                type="checkbox"
                                checked={settingsDraft.enforceTimeWindow !== false}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    enforceTimeWindow: e.target.checked,
                                  })
                                }
                              />
                              <span>ផ្ទៀងផ្ទាត់ការចុះវត្តមានជាមួយពេលវេលាជាក់ស្ដែង & ម៉ោងចូល-ចេញ</span>
                            </label>
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100">
                          <td className="px-3 py-2 font-semibold text-slate-700">
                            វិធានរឹតបន្តឹងវត្តមាន (Strict Rules)
                          </td>
                          <td className="px-3 py-2 space-y-2">
                            <div className="grid grid-cols-3 gap-1.5">
                              <div>
                                <div className="text-[10px] text-amber-900 font-semibold">អប្បបរមាមុនចេញ (នាទី)</div>
                                <input
                                  type="number"
                                  min={0}
                                  value={settingsDraft.minShiftDurationMinutes ?? 30}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      minShiftDurationMinutes: Math.max(0, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full px-2 py-1 border border-amber-300 rounded bg-white font-mono-num font-bold"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-red-900 font-semibold">យឺតអតិបរមាបិទចូល (នាទី)</div>
                                <input
                                  type="number"
                                  min={0}
                                  value={settingsDraft.maxLateCheckInMinutes ?? 120}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      maxLateCheckInMinutes: Math.max(0, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full px-2 py-1 border border-red-300 rounded bg-white font-mono-num font-bold"
                                />
                              </div>
                              <div>
                                <div className="text-[10px] text-indigo-900 font-semibold">ចេញមុនមិនលើស (នាទី)</div>
                                <input
                                  type="number"
                                  min={0}
                                  value={settingsDraft.maxEarlyCheckOutMinutes ?? 15}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      maxEarlyCheckOutMinutes: Math.max(0, Number(e.target.value)),
                                    })
                                  }
                                  className="w-full px-2 py-1 border border-indigo-300 rounded bg-white font-mono-num font-bold"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-x-4 gap-y-1">
                              <label className="inline-flex items-center gap-1.5 text-emerald-900 font-semibold">
                                <input
                                  type="checkbox"
                                  checked={settingsDraft.requireLiveGps !== false}
                                  onChange={(e) =>
                                    setSettingsDraft({ ...settingsDraft, requireLiveGps: e.target.checked })
                                  }
                                />
                                <span>តម្រូវ GPS ពិតប្រាកដជានិច្ច</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-amber-900 font-semibold">
                                <input
                                  type="checkbox"
                                  checked={settingsDraft.preventDuplicateShift !== false}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      preventDuplicateShift: e.target.checked,
                                    })
                                  }
                                />
                                <span>ហាមចុះស្ទួនក្នុងវេនតែមួយ</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-purple-900 font-semibold">
                                <input
                                  type="checkbox"
                                  checked={settingsDraft.blockOnLeaveOrMission !== false}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      blockOnLeaveOrMission: e.target.checked,
                                    })
                                  }
                                />
                                <span>ហាមពេលជាប់ច្បាប់/បេសកកម្ម</span>
                              </label>
                            </div>
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">កូដ QR & សិទ្ធិ</td>
                          <td className="px-3 py-1.5 space-y-1.5">
                            <input
                              type="text"
                              value={settingsDraft.qrToken}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, qrToken: e.target.value })
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                            <div className="flex flex-wrap gap-4">
                              <label className="inline-flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={Boolean(settingsDraft.requireQr)}
                                  onChange={(e) =>
                                    setSettingsDraft({ ...settingsDraft, requireQr: e.target.checked })
                                  }
                                />
                                <span>តម្រូវស្កែន QR ការិយាល័យ</span>
                              </label>
                              <label className="inline-flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={settingsDraft.allowEmpScheduleEdit !== false}
                                  onChange={(e) =>
                                    setSettingsDraft({
                                      ...settingsDraft,
                                      allowEmpScheduleEdit: e.target.checked,
                                    })
                                  }
                                />
                                <span>អនុញ្ញាតបុគ្គលិកកែកាលវិភាគខ្លួនឯង</span>
                              </label>
                            </div>
                          </td>
                        </tr>
                        <tr className="border-b border-slate-100 h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">ឈ្មោះ Admin (បំបែកដោយ ,)</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={settingsDraft.adminNames}
                              onChange={(e) =>
                                setSettingsDraft({ ...settingsDraft, adminNames: e.target.value })
                              }
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                            />
                          </td>
                        </tr>
                        <tr className="h-10">
                          <td className="px-3 py-1.5 font-semibold text-slate-700">ប្តូរលេខសម្ងាត់ Master Admin</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="password"
                              value={newMasterPass}
                              onChange={(e) => setNewMasterPass(e.target.value)}
                              placeholder="ទុកទទេ ប្រសិនបើមិនប្តូរ"
                              className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                            />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Right: Leave Governance & Holidays Sheet */}
                  <div className="space-y-4">
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-800">
                        គោលការណ៍សុំច្បាប់ & អ្នកអនុម័ត (Leave Policy)
                      </div>
                      <table className="w-full text-xs border-collapse">
                        <tbody>
                          <tr className="border-b border-slate-100 h-10">
                            <td className="px-3 py-1.5 font-semibold text-slate-700 w-44">ច្បាប់ប្រចាំឆ្នាំ (ថ្ងៃ/ឆ្នាំ)</td>
                            <td className="px-3 py-1.5">
                              <input
                                type="number"
                                value={leaveSettingsDraft.maxAnnualDays}
                                onChange={(e) =>
                                  setLeaveSettingsDraft({
                                    ...leaveSettingsDraft,
                                    maxAnnualDays: Number(e.target.value),
                                  })
                                }
                                className="w-28 px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                              />
                            </td>
                          </tr>
                          <tr className="border-b border-slate-100 h-10">
                            <td className="px-3 py-1.5 font-semibold text-slate-700">អ្នកអនុម័តទី ១ / ២ / ៣</td>
                            <td className="px-3 py-1.5 grid grid-cols-3 gap-1.5">
                              <input
                                type="text"
                                value={leaveSettingsDraft.approver1}
                                onChange={(e) =>
                                  setLeaveSettingsDraft({ ...leaveSettingsDraft, approver1: e.target.value })
                                }
                                className="px-2 py-1 border border-slate-300 rounded bg-white"
                              />
                              <input
                                type="text"
                                value={leaveSettingsDraft.approver2}
                                onChange={(e) =>
                                  setLeaveSettingsDraft({ ...leaveSettingsDraft, approver2: e.target.value })
                                }
                                className="px-2 py-1 border border-slate-300 rounded bg-white"
                              />
                              <input
                                type="text"
                                value={leaveSettingsDraft.approver3}
                                onChange={(e) =>
                                  setLeaveSettingsDraft({ ...leaveSettingsDraft, approver3: e.target.value })
                                }
                                className="px-2 py-1 border border-slate-300 rounded bg-white"
                              />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">
                          បញ្ជីថ្ងៃបុណ្យជាតិ & ថ្ងៃឈប់សម្រាក ({toKhmerNum(holidaysDraft.length)})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setHolidaysDraft((prev) => [
                              ...prev,
                              { date: getTodayYMDLocal(), name: 'ថ្ងៃបុណ្យជាតិ' },
                            ])
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-slate-300 hover:bg-slate-50 font-bold text-slate-700"
                        >
                          <Plus className="w-3 h-3" />
                          <span>បន្ថែមថ្ងៃឈប់</span>
                        </button>
                      </div>
                      {holidaysDraft.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          មិនទាន់មានថ្ងៃឈប់សម្រាកបានកំណត់នៅឡើយទេ។
                        </div>
                      ) : (
                        <div className="max-h-60 overflow-auto">
                          <table className="w-full text-xs border-collapse">
                            <tbody>
                              {holidaysDraft.map((h, i) => (
                                <tr key={i} className="border-b border-slate-100 h-10">
                                  <td className="px-2 py-1 w-36">
                                    <input
                                      type="date"
                                      value={h.date}
                                      onChange={(e) =>
                                        setHolidaysDraft((prev) =>
                                          prev.map((x, idx) =>
                                            idx === i ? { ...x, date: e.target.value } : x
                                          )
                                        )
                                      }
                                      className="w-full px-2 py-1 border border-slate-300 rounded bg-white font-mono-num"
                                    />
                                  </td>
                                  <td className="px-2 py-1">
                                    <input
                                      type="text"
                                      value={h.name}
                                      onChange={(e) =>
                                        setHolidaysDraft((prev) =>
                                          prev.map((x, idx) =>
                                            idx === i ? { ...x, name: e.target.value } : x
                                          )
                                        )
                                      }
                                      placeholder="ឈ្មោះពិធីបុណ្យ..."
                                      className="w-full px-2 py-1 border border-slate-300 rounded bg-white"
                                    />
                                  </td>
                                  <td className="px-2 py-1 w-10 text-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setHolidaysDraft((prev) => prev.filter((_, idx) => idx !== i))
                                      }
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
                    </div>
                  </div>
                </div>

                {activeAcademicYear && onChangeAcademicYear && (
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-800">
                      ការកំណត់ និងគ្រប់គ្រងឆ្នាំសិក្សា (Academic Year & Rollover)
                    </div>
                    <div className="p-4 bg-white">
                      <AcademicYearSettingsPanel
                        activeYear={activeAcademicYear}
                        isAdmin={user.isAdmin}
                        onSelectYear={onChangeAcademicYear}
                        onDataCopied={onDataChanged}
                        active={sheetTab === 'config'}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ================= SHEET 4: BACKUP & WORKBOOK RESTORE ================= */}
            {sheetTab === 'backup' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    នាំចេញ Master Workbook (.xlsx) និង Backup (.json)
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    ទាញយកទិន្នន័យស្នូលទាំងអស់ (SystemConfig, Holidays, StaffMaster, AttendanceLedger, Missions, Leaves) ទុកជាឯកសារ Excel ច្រើន Sheet ឬ JSON Snapshot សម្រាប់សុវត្ថិភាព និងកែសម្រួលក្រៅបណ្ដាញ។
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportMasterWorkbook}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                    >
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>ទាញយក Master Workbook (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportJsonSnapshot}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold"
                    >
                      <Download className="w-4 h-4" />
                      <span>ទាញយក JSON Snapshot</span>
                    </button>
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg p-4 space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">
                    ស្ដារទិន្នន័យពីឯកសារ Backup (.json)
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    ជ្រើសរើសឯកសារ <code className="font-mono-num">master_data_snapshot_*.json</code> ដែលបានទាញយកពីមុន ដើម្បីស្ដារការកំណត់ បញ្ជីបុគ្គលិក វត្តមាន បេសកកម្ម និងច្បាប់សម្រាកឡើងវិញ។
                  </p>
                  <div>
                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleRestoreJsonChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => restoreInputRef.current?.click()}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold"
                    >
                      <Upload className="w-4 h-4" />
                      <span>ជ្រើសរើសឯកសារ JSON ដើម្បីស្ដារ</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
    </div>
  );
}
