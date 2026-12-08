import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Copy,
  Eye,
  IdCard,
  Link2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  InforRecord,
  OrgInfo,
  StaffInforProfile,
  StructuredAddress,
  StudentLiveSheetConfig,
  UserSession,
} from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import {
  CAMBODIA_PROVINCES,
  emptyStructuredAddress,
  formatCambodiaAddress,
  hasAnyAddressPart,
  parseCambodiaAddress,
  sanitizeStructuredAddress,
} from '../utils/cambodiaAddress';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { exportObjectsToExcel, matrixToTsv, readExcelFileToMatrix } from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, isFemStr, toKhmerNum } from '../utils/khmer';
import {
  getAllAdditionalRoles,
  getEffectiveRolePermissionsMap,
  getFeatureLabelById,
  normalizeRoleName,
  resolveAllowedTabsForRoles,
} from '../utils/rolePermissions';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { CameraProfileModal } from './CameraProfileModal';
import { BatchStaffBadgesModal, SingleStaffBadgeModal } from './StaffBadgeModal';
import {
  createDebouncedSync,
  readDraftRecord,
  removeDraftRecord,
  writeDraftRecord,
  type DebouncedSync,
} from '../utils/persistentDraftStore';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface InforViewProps {
  user: UserSession;
  orgInfo?: OrgInfo;
  settings?: AppSettings;
  onSettingsChanged?: (settings: AppSettings) => void;
  onDataChanged: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type InforSubTab = 'list' | 'edit';

const STAFF_DUTY_OPTIONS = [
  'នាយក',
  'នាយករង',
  'លេខាធិការ',
  'គណនេយ្យ',
  'ហិរញ្ញិក',
  'គ្រូបង្រៀន',
] as const;

const TEACHER_FRAMEWORKS = ['ក្របខ័ណ្ឌ', 'កិច្ចព្រមព្រៀង'] as const;
const TEACHER_TIERS = ['កម្រិតបឋម', 'មូលដ្ឋាន', 'ឧត្តមសិក្សា'] as const;

const EDU_LEVEL_OPTIONS = [
  'មធ្យមសិក្សាទុតិយភូមិ',
  'សញ្ញាបត្រមធ្យមសិក្សាទុតិយភូមិ',
  'សញ្ញាបត្របរិញ្ញាបត្រ',
  'សញ្ញាបត្របរិញ្ញាបត្រជាន់ខ្ពស់',
  'អនុបណ្ឌិត',
  'បណ្ឌិត',
  'ផ្សេងៗ',
] as const;

const SALARY_GROUP_OPTIONS = ['មិនមាន', 'ក', 'ខ', 'គ'] as const;
const SALARY_SUB_TIER_OPTIONS = ['', '១', '២', '៣'] as const;
const SALARY_STEP_OPTIONS = ['១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩', '១០'] as const;

// Role options are resolved dynamically via getAllAdditionalRoles(settings)

const HOMEROOM_GRADES = ['7', '8', '9', '10', '11', '12'] as const;
const HOMEROOM_SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

const WORK_STATUS_OPTIONS = [
  'កំពុងបម្រើការងារ',
  'ទៅបម្រើការងារកន្លែងផ្សេង',
  'ទៅរៀនបន្ដ',
  'លំហែមាតុភាព',
  'សុំច្បាប់ឈប់សម្រាកព្យាបាលជម្ងឺ',
  'សុំច្បាប់ឈប់សម្រាកផ្ទាល់ខ្លួន',
  'ទំនេរគ្មានបៀវត្ស',
  'ចូលនិវត្តន៍',
] as const;

const KH_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'] as const;

function toArabicDigitsStr(s: string): string {
  return String(s || '').replace(/[០-៩]/g, (c) => {
    const idx = KH_DIGITS.indexOf(c as (typeof KH_DIGITS)[number]);
    return idx >= 0 ? String(idx) : c;
  });
}

function toKhmerDigitStr(s: string): string {
  return String(s || '').replace(/\d/g, (d) => KH_DIGITS[Number(d)] || d);
}

function padInforValues(values?: string[]): string[] {
  const padded = [...(values || [])];
  while (padded.length < 27) padded.push('');
  return padded;
}

function formatDotAddress(addr?: Partial<StructuredAddress> | null, prefix = ''): string {
  if (!addr) return '';
  const clean = sanitizeStructuredAddress(addr);
  if (!hasAnyAddressPart(clean)) return '';
  const parts = [clean.village, clean.commune, clean.district, clean.province].filter(Boolean);
  if (parts.length === 4) {
    return `${prefix}${parts.join('.')}`;
  }
  const formatted = formatCambodiaAddress(clean);
  return formatted ? `${prefix}${formatted}` : '';
}

function parseDutyAndAdditional(rawDuty: string): { duty: string; inferredRoles: string[] } {
  const d = String(rawDuty || '').trim();
  const inferredRoles: string[] = [];
  if (!d) return { duty: 'គ្រូបង្រៀន', inferredRoles };
  if (d === 'ហេរញ្ញិក' || d === 'ហិរញ្ញិក') return { duty: 'ហិរញ្ញិក', inferredRoles };
  if (d === 'លេខា' || d === 'លេខាធិការ') return { duty: 'លេខាធិការ', inferredRoles };
  if (d === 'នាយក') return { duty: 'នាយក', inferredRoles };
  if (d === 'នាយករង') return { duty: 'នាយករង', inferredRoles };
  if (d === 'គណនេយ្យ') return { duty: 'គណនេយ្យ', inferredRoles };
  if (d.includes('អនុប្រធានក្រុមបច្ចេកទេស')) {
    inferredRoles.push('អនុប្រធានក្រុមបច្ចេកទេស');
    return { duty: 'គ្រូបង្រៀន', inferredRoles };
  }
  if (d.includes('ប្រធានក្រុមបច្ចេកទេស')) {
    inferredRoles.push('ប្រធានក្រុមបច្ចេកទេស');
    return { duty: 'គ្រូបង្រៀន', inferredRoles };
  }
  if ((STAFF_DUTY_OPTIONS as readonly string[]).includes(d)) {
    return { duty: d, inferredRoles };
  }
  return { duty: 'គ្រូបង្រៀន', inferredRoles };
}

function parseTeacherLevel(rawLevel: string): { framework: string; tier: string } {
  const l = String(rawLevel || '').trim();
  const framework = l.includes('កិច្ចព្រមព្រៀង') ? 'កិច្ចព្រមព្រៀង' : 'ក្របខ័ណ្ឌ';
  let tier = 'ឧត្តមសិក្សា';
  if (l.includes('បឋម')) tier = 'កម្រិតបឋម';
  else if (l.includes('មូលដ្ឋាន')) tier = 'មូលដ្ឋាន';
  else if (l.includes('ឧត្តម')) tier = 'ឧត្តមសិក្សា';
  return { framework, tier };
}

function formatTeacherLevel(framework: string, tier: string): string {
  const fw = framework || 'ក្របខ័ណ្ឌ';
  const t = tier || 'ឧត្តមសិក្សា';
  if (fw === 'កិច្ចព្រមព្រៀង') {
    const tierLabel = t === 'កម្រិតបឋម' ? 'កម្រិតបឋមសិក្សា' : t;
    return `គ្រូផ្អែកលើកិច្ចព្រមព្រៀង ${tierLabel}`;
  }
  if (t === 'កម្រិតបឋម') return 'គ្រូបង្រៀនកម្រិតបឋមសិក្សា';
  if (t === 'មូលដ្ឋាន') return 'គ្រូបង្រៀនកម្រិតមូលដ្ឋាន';
  return 'គ្រូបង្រៀនកម្រិតឧត្តមសិក្សា';
}

function parseEduFields(
  rawLevel: string,
  rawExtra22: string
): { eduLevel: string; eduOther: string; eduExamDate: string; eduGradDate: string } {
  const lvl = String(rawLevel || '').trim();
  let eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  let eduOther = '';
  if (!lvl) {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  } else if (lvl === 'បរិញ្ញាបត្រ' || lvl === 'សញ្ញាបត្របរិញ្ញាបត្រ') {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រ';
  } else if (lvl === 'បរិញ្ញាបត្រជាន់ខ្ពស់' || lvl === 'សញ្ញាបត្របរិញ្ញាបត្រជាន់ខ្ពស់') {
    eduLevel = 'សញ្ញាបត្របរិញ្ញាបត្រជាន់ខ្ពស់';
  } else if (lvl === 'ស.ទុតិយភូមិ' || lvl === 'សញ្ញាបត្រមធ្យមសិក្សាទុតិយភូមិ') {
    eduLevel = 'សញ្ញាបត្រមធ្យមសិក្សាទុតិយភូមិ';
  } else if (lvl === 'មធ្យមសិក្សាទុតិយភូមិ') {
    eduLevel = 'មធ្យមសិក្សាទុតិយភូមិ';
  } else if (lvl === 'អនុបណ្ឌិត') {
    eduLevel = 'អនុបណ្ឌិត';
  } else if (lvl === 'បណ្ឌិត') {
    eduLevel = 'បណ្ឌិត';
  } else {
    eduLevel = 'ផ្សេងៗ';
    eduOther = lvl;
  }

  const extra = String(rawExtra22 || '').trim();
  let eduExamDate = '';
  let eduGradDate = '';
  if (extra) {
    if (extra.includes('•')) {
      const [left, ...rest] = extra.split('•');
      eduExamDate = left.trim();
      eduGradDate = rest.join('•').trim();
    } else if (/\d{2,4}/.test(extra)) {
      eduGradDate = extra;
    } else {
      eduExamDate = extra;
    }
  }
  return { eduLevel, eduOther, eduExamDate, eduGradDate };
}

function parseSalaryGrade(raw: string): { group: string; subTier: string; step: string } {
  const clean = toArabicDigitsStr(String(raw || '').replace(/\s+/g, '').trim());
  if (!clean || clean === 'មិនមាន') {
    return { group: 'មិនមាន', subTier: '', step: '១' };
  }
  const groupMatch = clean.match(/^[កខគ]/);
  const group = groupMatch ? groupMatch[0] : 'មិនមាន';
  const numMatches = clean.match(/\d+/g) || [];
  let subTier = '';
  let stepNum = 1;
  if (numMatches.length >= 2) {
    subTier = toKhmerDigitStr(numMatches[0] || '');
    stepNum = Math.min(10, Math.max(1, parseInt(numMatches[1] || '1', 10) || 1));
  } else if (numMatches.length === 1) {
    stepNum = Math.min(10, Math.max(1, parseInt(numMatches[0] || '1', 10) || 1));
  }
  return {
    group,
    subTier: (SALARY_SUB_TIER_OPTIONS as readonly string[]).includes(subTier) ? subTier : '',
    step: toKhmerDigitStr(String(stepNum)),
  };
}

function formatSalaryGrade(group: string, subTier: string, step: string): string {
  if (!group || group === 'មិនមាន') return '';
  if (subTier) return `${group}.${subTier}.${step || '១'}`;
  return `${group}.${step || '១'}`;
}

function parseHomeroomClassParts(raw: string): { grade: string; section: string } {
  const clean = toArabicDigitsStr(String(raw || '').trim().toUpperCase());
  if (!clean || clean === 'មិនមាន') return { grade: 'មិនមាន', section: 'A' };
  const m = clean.match(/^(7|8|9|10|11|12)\s*([A-H])/);
  if (m) return { grade: m[1], section: m[2] };
  const gOnly = clean.match(/^(7|8|9|10|11|12)/);
  if (gOnly) return { grade: gOnly[1], section: 'A' };
  return { grade: 'មិនមាន', section: 'A' };
}

function parseNotesAndNssf(raw25: string): { nssf: string; csNssf: string; other: string } {
  const text = String(raw25 || '').trim();
  if (!text) return { nssf: '', csNssf: '', other: '' };
  const parts = text
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean);
  let nssf = '';
  let csNssf = '';
  const remaining: string[] = [];
  for (const part of parts) {
    if (/^(?:ប\.?\s*ស\.?\s*ស(?:\/មន្ត្រី)?|លេខប័ណ្ណបសស)\s*[:៖]?/i.test(part)) {
      nssf = part.replace(/^(?:ប\.?\s*ស\.?\s*ស(?:\/មន្ត្រី)?|លេខប័ណ្ណបសស)\s*[:៖]?\s*/i, '').trim();
    } else if (/^(?:ស\.?\s*ប\.?\s*ស\.?\s*ខ|លេខប័ណ្ណសបសខ)\s*[:៖]?/i.test(part)) {
      csNssf = part.replace(/^(?:ស\.?\s*ប\.?\s*ស\.?\s*ខ|លេខប័ណ្ណសបសខ)\s*[:៖]?\s*/i, '').trim();
    } else {
      remaining.push(part);
    }
  }
  return { nssf, csNssf, other: remaining.join(' | ') };
}

function parseWorkStatus(raw24: string): { status: string; detail: string } {
  const text = String(raw24 || '').trim();
  if (!text) return { status: 'កំពុងបម្រើការងារ', detail: '' };
  if (text.startsWith('ទៅបម្រើការងារកន្លែងផ្សេង')) {
    const m = text.match(/\(([^)]+)\)/);
    return {
      status: 'ទៅបម្រើការងារកន្លែងផ្សេង',
      detail: m ? m[1].trim() : text.replace(/^ទៅបម្រើការងារកន្លែងផ្សេង\s*[:៖-]?\s*/, '').trim(),
    };
  }
  if (text.startsWith('ទៅរៀនបន្ដ') || text.startsWith('ទៅរៀនបន្ត')) {
    const m = text.match(/\((?:នៅ\s*)?([^)]+)\)/);
    return {
      status: 'ទៅរៀនបន្ដ',
      detail: m ? m[1].trim() : text.replace(/^ទៅរៀនបន្[ដត]\s*(?:នៅ\s*)?[:៖-]?\s*/, '').trim(),
    };
  }
  const matched = (WORK_STATUS_OPTIONS as readonly string[]).find((s) => text.includes(s));
  return { status: matched || 'កំពុងបម្រើការងារ', detail: '' };
}

function hydrateStaffProfile(rec?: InforRecord | null, overrideValues?: string[]): StaffInforProfile {
  const v = padInforValues(overrideValues || rec?.values);
  const saved = rec?.profile;
  const { duty: parsedDuty, inferredRoles } = parseDutyAndAdditional(v[7]);
  const { framework, tier } = parseTeacherLevel(v[5]);
  const edu = parseEduFields(v[18], v[22]);
  const sal = parseSalaryGrade(v[17]);
  const hr = parseHomeroomClassParts(v[15]);
  const notes = parseNotesAndNssf(v[25]);
  const ws = parseWorkStatus(v[24]);

  const birthPlace = hasAnyAddressPart(saved?.birthPlace)
    ? sanitizeStructuredAddress(saved?.birthPlace)
    : parseCambodiaAddress(v[23] || '');
  const currentAddress = hasAnyAddressPart(saved?.currentAddress)
    ? sanitizeStructuredAddress(saved?.currentAddress)
    : parseCambodiaAddress(v[12] || '');

  const additionalRoles =
    saved?.additionalRoles && saved.additionalRoles.length > 0
      ? saved.additionalRoles
      : inferredRoles;

  return {
    birthPlace,
    currentAddress,
    teacherFramework: saved?.teacherFramework || framework,
    teacherTier: saved?.teacherTier || tier,
    eduLevel: saved?.eduLevel || edu.eduLevel,
    eduOther: saved?.eduOther || edu.eduOther,
    eduExamDate: saved?.eduExamDate ?? edu.eduExamDate,
    eduGradDate: saved?.eduGradDate ?? edu.eduGradDate,
    salaryGroup: saved?.salaryGroup || sal.group,
    salarySubTier: saved?.salarySubTier !== undefined ? saved.salarySubTier : sal.subTier,
    salaryStep: saved?.salaryStep || sal.step,
    salaryGradeDate: saved?.salaryGradeDate ?? v[19] ?? '',
    additionalRoles,
    additionalRoleOther: saved?.additionalRoleOther || '',
    homeroomGrade: saved?.homeroomGrade || hr.grade,
    homeroomSection: saved?.homeroomSection || hr.section,
    nssfCardNo: saved?.nssfCardNo ?? notes.nssf,
    csNssfCardNo: saved?.csNssfCardNo ?? notes.csNssf,
    workStatus: saved?.workStatus || ws.status,
    workStatusDetail: saved?.workStatusDetail ?? ws.detail,
    otherNote: saved?.otherNote ?? notes.other,
    honorific: saved?.honorific ?? '',
    geipId: saved?.geipId ?? '',
    civilServiceId: saved?.civilServiceId ?? '',
    nationality: saved?.nationality ?? '',
    ethnicity: saved?.ethnicity ?? '',
    prakasNo: saved?.prakasNo ?? '',
    prakasDate: saved?.prakasDate ?? '',
    currentSchoolStartDate: saved?.currentSchoolStartDate ?? '',
    teachingSubject1: saved?.teachingSubject1 ?? '',
    teachingSubject2: saved?.teachingSubject2 ?? '',
    teachingClasses: saved?.teachingClasses ?? '',
    teachingHoursPerWeek: saved?.teachingHoursPerWeek ?? '',
    pedagogyLevel: saved?.pedagogyLevel ?? '',
    pedagogySchool: saved?.pedagogySchool ?? '',
    graduatedSchool: saved?.graduatedSchool ?? '',
    familyStatus: saved?.familyStatus ?? v[11] ?? '',
    spouseName: saved?.spouseName ?? '',
    spouseJob: saved?.spouseJob ?? '',
    childrenCount: saved?.childrenCount ?? '',
    foreignLanguages: saved?.foreignLanguages ?? '',
    trainingCourses: saved?.trainingCourses ?? '',
    honorsAwards: saved?.honorsAwards ?? '',
    telegramPhone: saved?.telegramPhone ?? '',
    linkFields: Array.isArray(saved?.linkFields) ? saved.linkFields : undefined,
    // Keep parsed duty available on values[7] if empty
    ...(parsedDuty ? {} : {}),
  };
}

function getStaffInitials(name?: string): string {
  const clean = String(name || '').trim();
  if (!clean) return 'ប';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`;
  return clean.slice(0, 2);
}

function StaffAvatar({
  photoUrl,
  name,
  size = 'md',
}: {
  photoUrl?: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const dims =
    size === 'sm'
      ? 'w-8 h-8 text-[11px]'
      : size === 'lg'
      ? 'w-14 h-14 text-base'
      : size === 'xl'
      ? 'w-20 h-20 text-xl'
      : 'w-10 h-10 text-xs';

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name || 'រូបប្រវត្តិរូបបុគ្គលិក'}
        referrerPolicy="no-referrer"
        className={`${dims} rounded-full object-cover border border-slate-200 bg-slate-100 shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${dims} rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold flex items-center justify-center shrink-0 select-none`}
    >
      {getStaffInitials(name)}
    </div>
  );
}

export function InforView({
  user,
  orgInfo,
  settings,
  onSettingsChanged,
  onDataChanged,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: InforViewProps) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<InforSubTab>(() =>
    externalSubTab === 'edit' ? 'edit' : 'list'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);
  const [newRoleDraft, setNewRoleDraft] = useState('');
  const [addingCustomRole, setAddingCustomRole] = useState(false);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (externalSubTab === 'list' || externalSubTab === 'edit') {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [records, setRecords] = useState<InforRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Search & Teacher Selector (must pick a teacher before opening edit form)
  const [searchQ, setSearchQ] = useState('');
  const [pickedTeacherRow, setPickedTeacherRow] = useState<string>('');

  // Active editor state (null = locked until a teacher is selected or + New clicked)
  const [editingRowNum, setEditingRowNum] = useState<number | 'NEW' | null>(null);
  const [formValues, setFormValues] = useState<string[]>(() => new Array(27).fill(''));
  const [formProfile, setFormProfile] = useState<StaffInforProfile>(() => hydrateStaffProfile(null));
  const [formPhotoUrl, setFormPhotoUrl] = useState<string>('');
  const [sigLinkUrl, setSigLinkUrl] = useState<string>('');
  const [fetchingSigLink, setFetchingSigLink] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);

  const dynamicAdditionalRoleOptions = useMemo(() => {
    const base = getAllAdditionalRoles(settings);
    const currentSelected = formProfile?.additionalRoles || [];
    const merged = Array.from(new Set([...base, ...currentSelected.filter((r) => r && r !== 'ផ្សេងៗ')]));
    return [...merged, 'ផ្សេងៗ'];
  }, [settings, formProfile?.additionalRoles]);

  const rolePermissionsMap = useMemo(() => getEffectiveRolePermissionsMap(settings), [settings]);

  const handleAddInlineCustomRole = async () => {
    const clean = normalizeRoleName(newRoleDraft);
    if (!clean || clean === 'ផ្សេងៗ') return;
    if (!user.isAdmin) return;
    setAddingCustomRole(true);
    try {
      const nextCustom = Array.from(new Set([...(settings?.customAdditionalRoles || []), clean]));
      const res = await apiPost<{ success: boolean; settings?: AppSettings; message?: string }>(
        '/api/settings/role-permissions',
        {
          customAdditionalRoles: nextCustom,
          additionalRolePermissions: settings?.additionalRolePermissions || {},
        }
      );
      if (res.success && res.settings) {
        onSettingsChanged?.(res.settings);
      }
      updateProfileState((p) => ({
        ...p,
        additionalRoles: Array.from(new Set([...(p.additionalRoles || []), clean])),
      }));
      setNewRoleDraft('');
      notify(`បានបន្ថែមតួនាទីថ្មី «${clean}» រួចរាល់! អាចកំណត់មុខងារនៅ ការកំណត់ Admin -> តួនាទីបន្ថែម & មុខងារ។`, 'success');
    } catch (err: any) {
      notify(err?.message || 'មិនអាចបន្ថែមតួនាទីថ្មីបានទេ!', 'error');
    } finally {
      setAddingCustomRole(false);
    }
  };

  // Live Camera Profile Photo Modal state
  const [cameraTarget, setCameraTarget] = useState<
    { mode: 'record'; record: InforRecord } | { mode: 'editor' } | null
  >(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  // View detail modal & Staff ID Card modals
  const [viewingRecord, setViewingRecord] = useState<InforRecord | null>(null);
  const [badgeModalRecord, setBadgeModalRecord] = useState<InforRecord | null>(null);
  const [batchBadgesOpen, setBatchBadgesOpen] = useState(false);

  // Bulk TSV/CSV & Live Google Sheet Link Import
  const [importOpen, setImportOpen] = useState(false);
  const [importPanelTab, setImportPanelTab] = useState<'link' | 'paste'>('link');
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [importText, setImportText] = useState('');
  const csvFileInputRef = useRef<HTMLInputElement>(null);

  // Live Google Sheet Auto-Sync for Staff
  const [liveSheetConfig, setLiveSheetConfig] = useState<StudentLiveSheetConfig | null>(null);
  const [liveLinkUrl, setLiveLinkUrl] = useState('');
  const [liveLinkSheetName, setLiveLinkSheetName] = useState('');
  const [liveLinkGid, setLiveLinkGid] = useState('');
  const [liveLinkMode, setLiveLinkMode] = useState<'replace' | 'merge'>('replace');
  const [liveLinkInterval, setLiveLinkInterval] = useState<number>(5);
  const [liveLinkAutoSync, setLiveLinkAutoSync] = useState<boolean>(true);
  const [savingLiveLink, setSavingLiveLink] = useState(false);
  const [syncingLiveLink, setSyncingLiveLink] = useState(false);
  const [syncingSignatures, setSyncingSignatures] = useState(false);
  const [discoveringTabs, setDiscoveringTabs] = useState(false);
  const [discoveredTabs, setDiscoveredTabs] = useState<Array<{ gid: string; name: string }>>([]);
  const liveFormSeededRef = useRef(false);

  // Print/PDF refs
  const listPrintRef = useRef<HTMLDivElement>(null);
  const editorPrintRef = useRef<HTMLFormElement>(null);
  const detailPrintRef = useRef<HTMLDivElement>(null);

  // Debounced LocalStorage draft backup (strictly excludes index 13 PIN/password & index 26 base64 signature)
  const getInforDraftKey = useCallback(
    (row: number | 'NEW') => `infor_edit:${user.nameKh}:${row}`,
    [user.nameKh]
  );

  const buildSafeInforDraft = useCallback(
    (vals: string[], profile?: StaffInforProfile): { values: Record<string, string>; profile?: StaffInforProfile } => {
      const safe: Record<string, string> = {};
      vals.forEach((v, idx) => {
        if (idx === 13 || idx === 26) return;
        if (typeof v === 'string' && !(v.startsWith('data:') && v.length > 4096)) {
          safe[String(idx)] = v;
        }
      });
      return { values: safe, ...(profile ? { profile } : {}) };
    },
    []
  );

  const debouncedInforDraftRef = useRef<DebouncedSync<[string, string[], StaffInforProfile?]> | null>(null);
  if (!debouncedInforDraftRef.current) {
    debouncedInforDraftRef.current = createDebouncedSync(
      (key: string, vals: string[], profile?: StaffInforProfile) => {
        writeDraftRecord(key, buildSafeInforDraft(vals, profile));
      },
      350,
      3500
    );
  }

  useEffect(() => {
    const flushNow = () => debouncedInforDraftRef.current?.flush();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    const interval = window.setInterval(flushNow, 5000);
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
      flushNow();
    };
  }, []);

  const loadInfor = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        success: boolean;
        headers: string[];
        records: InforRecord[];
        liveSheetConfig?: StudentLiveSheetConfig | null;
      }>(`/api/infor?isAdmin=${user.isAdmin}&userName=${encodeURIComponent(user.nameKh)}`);
      if (res.success) {
        const recs = res.records || [];
        setHeaders(res.headers || []);
        setRecords(recs);
        if (!user.isAdmin && recs.length === 1) {
          setPickedTeacherRow((prev) => prev || String(recs[0].rowNum));
        }
        if (res.liveSheetConfig !== undefined) {
          setLiveSheetConfig(res.liveSheetConfig);
          if (res.liveSheetConfig && !liveFormSeededRef.current) {
            liveFormSeededRef.current = true;
            setLiveLinkUrl(res.liveSheetConfig.url || '');
            setLiveLinkSheetName(res.liveSheetConfig.sheetName || '');
            setLiveLinkGid(res.liveSheetConfig.gid || '');
            setLiveLinkMode(res.liveSheetConfig.syncMode === 'merge' ? 'merge' : 'replace');
            setLiveLinkInterval(res.liveSheetConfig.pollIntervalMinutes || 5);
            setLiveLinkAutoSync(res.liveSheetConfig.enabled !== false);
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user.isAdmin, user.nameKh]);

  useEffect(() => {
    loadInfor();
  }, [loadInfor]);

  // Auto-poll live staff Google Sheet link while Staff Info is active
  useEffect(() => {
    if (!liveSheetConfig?.enabled || !liveSheetConfig?.url) return;
    let cancelled = false;
    const pollNow = async () => {
      try {
        const res = await apiPost<{
          success: boolean;
          changed?: boolean;
          message?: string;
          config?: StudentLiveSheetConfig | null;
        }>('/api/infor/live-sheet/poll', {});
        if (cancelled) return;
        if (res.config !== undefined) {
          setLiveSheetConfig(res.config);
        }
        if (res.changed) {
          await loadInfor();
          onDataChanged();
          if (res.message) notify(res.message, 'success');
        }
      } catch {
        // Silent background check fallback
      }
    };

    const initialTimer = setTimeout(() => {
      void pollNow();
    }, 3000);
    const intervalHandle = setInterval(() => {
      void pollNow();
    }, 60_000);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(intervalHandle);
    };
  }, [liveSheetConfig?.enabled, liveSheetConfig?.url, loadInfor, onDataChanged, notify]);

  const filteredRecords = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => {
      const p = r.profile;
      const linkText = (p?.linkFields || []).map((f) => `${f.label} ${f.value}`).join(' ');
      const hay = [
        r.id,
        r.nameKh,
        r.values[2] || '',
        r.values[6] || '',
        r.values[7] || '',
        r.values[8] || '',
        r.values[15] || '',
        p?.geipId || '',
        p?.civilServiceId || '',
        p?.teachingSubject1 || '',
        p?.teachingSubject2 || '',
        p?.teachingClasses || '',
        p?.telegramPhone || '',
        p?.spouseName || '',
        ...(p?.additionalRoles || []),
        linkText,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [records, searchQ]);

  const pickedRecord = useMemo(() => {
    if (!pickedTeacherRow) return null;
    return records.find((r) => String(r.rowNum) === pickedTeacherRow) || null;
  }, [records, pickedTeacherRow]);

  const staffStats = useMemo(() => {
    let male = 0;
    let female = 0;
    records.forEach((r) => {
      if (isFemStr(r.values[3])) {
        female++;
      } else {
        male++;
      }
    });
    return { total: records.length, male, female };
  }, [records]);

  const officialDtFmt = useMemo(
    () => getKhmerFormattedDates(undefined, orgInfo?.placeShort),
    [orgInfo?.placeShort]
  );

  const openEditorForRecord = (rec: InforRecord) => {
    debouncedInforDraftRef.current?.flush();
    setPickedTeacherRow(String(rec.rowNum));
    setEditingRowNum(rec.rowNum);
    const base = padInforValues(rec.values);
    const { duty: parsedDuty } = parseDutyAndAdditional(base[7]);
    base[7] = parsedDuty;

    let initialProfile = hydrateStaffProfile(rec, base);
    const savedDraft = readDraftRecord<
      { values?: Record<string, string>; profile?: StaffInforProfile } | Record<string, string>
    >(getInforDraftKey(rec.rowNum));
    if (savedDraft?.data) {
      const rawValMap =
        'values' in savedDraft.data && savedDraft.data.values && typeof savedDraft.data.values === 'object'
          ? (savedDraft.data.values as Record<string, string>)
          : (savedDraft.data as Record<string, string>);
      for (const [k, v] of Object.entries(rawValMap)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx >= 0 && idx < 27 && idx !== 13 && idx !== 26 && typeof v === 'string') {
          base[idx] = v;
        }
      }
      if ('profile' in savedDraft.data && savedDraft.data.profile && typeof savedDraft.data.profile === 'object') {
        initialProfile = { ...initialProfile, ...(savedDraft.data.profile as StaffInforProfile) };
      } else {
        initialProfile = hydrateStaffProfile({ ...rec, values: base }, base);
      }
    }
    setFormValues(base);
    setFormProfile(initialProfile);
    setFormPhotoUrl(rec.photoUrl || '');
    setSigLinkUrl('');
    setViewingRecord(null);
    setSubTab('edit');
    setShowLauncher(false);
  };

  const handleEnterEditFromPicker = () => {
    if (!pickedRecord) {
      notify('សូមជ្រើសរើសឈ្មោះគ្រូ / បុគ្គលិក ជាមុនសិន ដើម្បីចូលទៅកែប្រែទិន្នន័យ!', 'warning');
      return;
    }
    openEditorForRecord(pickedRecord);
  };

  const startNewRecord = () => {
    if (!user.isAdmin) return;
    debouncedInforDraftRef.current?.flush();
    setPickedTeacherRow('');
    setEditingRowNum('NEW');
    const blank = new Array(27).fill('');
    blank[3] = 'ប្រុស';
    blank[5] = formatTeacherLevel('ក្របខ័ណ្ឌ', 'ឧត្តមសិក្សា');
    blank[7] = 'គ្រូបង្រៀន';
    blank[13] = '1234';
    blank[24] = 'កំពុងបម្រើការងារ';
    let initialProfile = hydrateStaffProfile(null, blank);
    const savedDraft = readDraftRecord<
      { values?: Record<string, string>; profile?: StaffInforProfile } | Record<string, string>
    >(getInforDraftKey('NEW'));
    if (savedDraft?.data) {
      const rawValMap =
        'values' in savedDraft.data && savedDraft.data.values && typeof savedDraft.data.values === 'object'
          ? (savedDraft.data.values as Record<string, string>)
          : (savedDraft.data as Record<string, string>);
      for (const [k, v] of Object.entries(rawValMap)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && idx >= 0 && idx < 27 && idx !== 13 && idx !== 26 && typeof v === 'string') {
          blank[idx] = v;
        }
      }
      if ('profile' in savedDraft.data && savedDraft.data.profile && typeof savedDraft.data.profile === 'object') {
        initialProfile = { ...initialProfile, ...(savedDraft.data.profile as StaffInforProfile) };
      }
    }
    setFormValues(blank);
    setFormProfile(initialProfile);
    setFormPhotoUrl('');
    setSigLinkUrl('');
    setSubTab('edit');
    setShowLauncher(false);
  };

  const handleFieldChange = (idx: number, val: string) => {
    setFormValues((prev) => {
      const next = [...prev];
      next[idx] = val;
      if (editingRowNum !== null && idx !== 13 && idx !== 26) {
        debouncedInforDraftRef.current?.(getInforDraftKey(editingRowNum), next, formProfile);
      }
      return next;
    });
  };

  const updateProfileState = (updater: (prev: StaffInforProfile) => StaffInforProfile) => {
    setFormProfile((prev) => {
      const nextProf = updater(prev);
      if (editingRowNum !== null) {
        debouncedInforDraftRef.current?.(getInforDraftKey(editingRowNum), formValues, nextProf);
      }
      return nextProf;
    });
  };

  const handleSignatureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleFieldChange(26, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleFetchSignatureFromLink = async () => {
    const trimmed = sigLinkUrl.trim();
    if (!trimmed) {
      notify('សូមបញ្ចូលតំណ Link រូបភាពហត្ថលេខាជាមុនសិន!', 'warning');
      return;
    }
    setFetchingSigLink(true);
    try {
      const res = await apiPost<{ success: boolean; dataUrl?: string; message?: string }>(
        '/api/auth/profile/fetch-signature-link',
        { url: trimmed, saveToProfile: false }
      );
      if (res.success && res.dataUrl) {
        handleFieldChange(26, res.dataUrl);
        setSigLinkUrl('');
        notify(
          res.message || 'ទាញយករូបហត្ថលេខាពី Link រួចរាល់! សូមចុចរក្សាទុកដើម្បីបញ្ជាក់។',
          'success'
        );
      } else {
        notify(res.message || 'មិនអាចទាញយករូបហត្ថលេខាពី Link បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយករូបហត្ថលេខាពី Link បានទេ!', 'error');
    } finally {
      setFetchingSigLink(false);
    }
  };

  const handleProfilePhotoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const sx = Math.max(0, (img.naturalWidth - side) / 2);
        const sy = Math.max(0, (img.naturalHeight - side) / 2);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        setFormPhotoUrl(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const persistPhotoForRecord = async (rec: InforRecord, dataUrl: string) => {
    setSavingPhoto(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        record?: InforRecord;
        photoUrl?: string;
      }>('/api/infor/photo', {
        rowNum: rec.rowNum,
        photoUrl: dataUrl,
        isAdmin: user.isAdmin,
        userName: user.nameKh,
      });
      if (res.success) {
        notify(res.message || 'បានរក្សាទុករូបប្រវត្តិរូបជោគជ័យ!', 'success');
        const updatedPhoto = res.photoUrl ?? dataUrl;
        setRecords((prev) =>
          prev.map((r) => (r.rowNum === rec.rowNum ? { ...r, photoUrl: updatedPhoto } : r))
        );
        setViewingRecord((prev) =>
          prev && prev.rowNum === rec.rowNum ? { ...prev, photoUrl: updatedPhoto } : prev
        );
        if (editingRowNum === rec.rowNum) {
          setFormPhotoUrl(updatedPhoto);
        }
        setCameraTarget(null);
        onDataChanged();
      } else {
        notify(res.message || 'មិនអាចរក្សាទុករូបប្រវត្តិរូបបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចរក្សាទុករូបប្រវត្តិរូបបានទេ!', 'error');
    } finally {
      setSavingPhoto(false);
    }
  };

  const handleCameraPhotoConfirmed = async (dataUrl: string) => {
    if (!cameraTarget) return;
    if (cameraTarget.mode === 'record') {
      await persistPhotoForRecord(cameraTarget.record, dataUrl);
      return;
    }
    // Editor mode: update form preview, and if editing an existing row also save right away!
    setFormPhotoUrl(dataUrl);
    if (typeof editingRowNum === 'number') {
      const existing = records.find((r) => r.rowNum === editingRowNum);
      if (existing) {
        await persistPhotoForRecord(existing, dataUrl);
        return;
      }
    }
    setCameraTarget(null);
    notify('បានថតរូបប្រវត្តិរូបរួចរាល់! សូមចុច «រក្សាទុក INFOR» ដើម្បីរក្សាទុក។', 'success');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingRowNum === null) {
      notify('សូមជ្រើសរើសឈ្មោះគ្រូ / បុគ្គលិកជាមុនសិន!', 'warning');
      return;
    }
    if (!formValues[1]?.trim()) {
      notify('សូមបញ្ចូលគោត្តនាម-នាមបុគ្គលិក!', 'warning');
      return;
    }

    // Build synchronized values[0..26] from structured formProfile + formValues
    const syncedValues = padInforValues(formValues);
    const cleanBirth = sanitizeStructuredAddress(formProfile.birthPlace);
    const cleanCurr = sanitizeStructuredAddress(formProfile.currentAddress);
    syncedValues[5] = formatTeacherLevel(
      formProfile.teacherFramework || 'ក្របខ័ណ្ឌ',
      formProfile.teacherTier || 'ឧត្តមសិក្សា'
    );
    syncedValues[12] = formatDotAddress(cleanCurr);
    syncedValues[15] =
      formProfile.homeroomGrade && formProfile.homeroomGrade !== 'មិនមាន'
        ? `${formProfile.homeroomGrade}${formProfile.homeroomSection || 'A'}`
        : '';
    syncedValues[17] = formatSalaryGrade(
      formProfile.salaryGroup || 'មិនមាន',
      formProfile.salarySubTier || '',
      formProfile.salaryStep || '១'
    );
    syncedValues[18] =
      formProfile.eduLevel === 'ផ្សេងៗ'
        ? (formProfile.eduOther || '').trim() || 'ផ្សេងៗ'
        : formProfile.eduLevel || '';
    syncedValues[19] = (formProfile.salaryGradeDate || '').trim();
    const eduParts = [(formProfile.eduExamDate || '').trim(), (formProfile.eduGradDate || '').trim()].filter(
      Boolean
    );
    syncedValues[22] = eduParts.join(' • ');
    syncedValues[23] = formatDotAddress(cleanBirth, 'កំណើត៖ ');
    if (formProfile.workStatus === 'ទៅបម្រើការងារកន្លែងផ្សេង') {
      syncedValues[24] = formProfile.workStatusDetail?.trim()
        ? `ទៅបម្រើការងារកន្លែងផ្សេង (${formProfile.workStatusDetail.trim()})`
        : 'ទៅបម្រើការងារកន្លែងផ្សេង';
    } else if (formProfile.workStatus === 'ទៅរៀនបន្ដ') {
      syncedValues[24] = formProfile.workStatusDetail?.trim()
        ? `ទៅរៀនបន្ដ (នៅ ${formProfile.workStatusDetail.trim()})`
        : 'ទៅរៀនបន្ដ';
    } else {
      syncedValues[24] = formProfile.workStatus || 'កំពុងបម្រើការងារ';
    }
    const zParts: string[] = [];
    if (formProfile.nssfCardNo?.trim()) zParts.push(`ប.ស.ស/មន្ត្រី៖ ${formProfile.nssfCardNo.trim()}`);
    if (formProfile.csNssfCardNo?.trim()) zParts.push(`ស.ប.ស.ខ៖ ${formProfile.csNssfCardNo.trim()}`);
    if (formProfile.otherNote?.trim()) zParts.push(formProfile.otherNote.trim());
    syncedValues[25] = zParts.join(' | ');
    const resolvedFamilyStatus = (syncedValues[11] || formProfile.familyStatus || '').trim();
    syncedValues[11] = resolvedFamilyStatus;

    const payloadProfile: StaffInforProfile = {
      ...formProfile,
      familyStatus: resolvedFamilyStatus,
      birthPlace: hasAnyAddressPart(cleanBirth) ? cleanBirth : emptyStructuredAddress(),
      currentAddress: hasAnyAddressPart(cleanCurr) ? cleanCurr : emptyStructuredAddress(),
    };

    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string; record?: InforRecord }>(
        '/api/infor/save',
        {
          rowNum: editingRowNum === 'NEW' ? null : editingRowNum,
          values: syncedValues,
          profile: payloadProfile,
          photoUrl: formPhotoUrl,
          isAdmin: user.isAdmin,
          userName: user.nameKh,
        }
      );
      if (res.success) {
        debouncedInforDraftRef.current?.cancel();
        removeDraftRecord(getInforDraftKey(editingRowNum));
        if (res.record) {
          removeDraftRecord(getInforDraftKey(res.record.rowNum));
        }
        notify(res.message, 'success');
        if (res.record) {
          setEditingRowNum(res.record.rowNum);
          setPickedTeacherRow(String(res.record.rowNum));
          setFormValues(padInforValues(res.record.values));
          setFormProfile(hydrateStaffProfile(res.record));
          setFormPhotoUrl(res.record.photoUrl || '');
        }
        await loadInfor();
        onDataChanged();
      } else {
        notify(res.message || 'រក្សាទុកមិនជោគជ័យ!', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rec: InforRecord) => {
    if (!user.isAdmin) {
      notify('មានតែ Admin ប៉ុណ្ណោះដែលអាចលុបបុគ្គលិកបាន!', 'warning');
      return;
    }
    const ok = await confirmAction(`តើអ្នកចង់លុបទិន្នន័យបុគ្គលិក «${rec.nameKh}» ពីបញ្ជី INFOR មែនទេ?`);
    if (!ok) return;
    await apiDelete(`/api/infor/${rec.rowNum}`);
    debouncedInforDraftRef.current?.cancel();
    removeDraftRecord(getInforDraftKey(rec.rowNum));
    notify(`បានលុបបុគ្គលិក «${rec.nameKh}» រួចរាល់!`, 'success');
    if (editingRowNum === rec.rowNum) {
      setEditingRowNum(null);
      setFormValues(new Array(27).fill(''));
    }
    if (pickedTeacherRow === String(rec.rowNum)) {
      setPickedTeacherRow('');
    }
    if (viewingRecord?.rowNum === rec.rowNum) {
      setViewingRecord(null);
    }
    await loadInfor();
    onDataChanged();
  };

  const handleBulkImportInfor = async () => {
    if (!importText.trim()) {
      notify('សូមបិទភ្ជាប់ជួរទិន្នន័យពី Google Sheet / CSV / TSV ជាមុនសិន!', 'warning');
      return;
    }
    if (importMode === 'replace') {
      const ok = await confirmReplaceOnImport(confirmAction, 'ព័ត៌មានបុគ្គលិក (INFOR)');
      if (!ok) return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/infor/import', {
        isAdmin: user.isAdmin,
        rawText: importText,
        mode: importMode,
      });
      if (res.success) {
        notify(res.message, 'success');
        setImportText('');
        setImportOpen(false);
        await loadInfor();
        onDataChanged();
      } else {
        notify(res.message || 'នាំចូលទិន្នន័យមិនជោគជ័យ!', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleLoadStaffFileToImport = async (file: File | null) => {
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const text = await file.text();
        setImportText(text);
        notify(`បានអានឯកសារ «${file.name}» រួចរាល់ — ចុច «បញ្ចូលទៅកាន់ INFOR»!`, 'success');
      } else {
        const matrix = await readExcelFileToMatrix(file);
        const tsv = matrixToTsv(matrix);
        setImportText(tsv);
        notify(`បានអានឯកសារ Excel «${file.name}» (${toKhmerNum(matrix.length)} ជួរ) រួចរាល់!`, 'success');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចអានឯកសារនេះបានទេ!', 'error');
    }
  };

  const handleDiscoverLiveLinkTabs = async () => {
    const cleanUrl = liveLinkUrl.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet ជាមុនសិន!', 'warning');
      return;
    }
    if (!/^https:\/\//i.test(cleanUrl)) {
      notify('តំណ Link ត្រូវតែចាប់ផ្ដើមដោយ https:// ប៉ុណ្ណោះ!', 'warning');
      return;
    }
    setDiscoveringTabs(true);
    try {
      const res = await apiPost<{
        success: boolean;
        tabs?: Array<{ gid: string; name: string }>;
        message?: string;
      }>('/api/infor/live-sheet/discover', { url: cleanUrl });
      const tabs = Array.isArray(res.tabs) ? res.tabs : [];
      setDiscoveredTabs(tabs);
      if (res.success && tabs.length > 0) {
        if (!liveLinkGid.trim() && !liveLinkSheetName.trim()) {
          const preferred =
            tabs.find((t) => /infor|staff|teacher|គ្រូ|បុគ្គលិក/i.test(t.name)) || tabs[0];
          if (preferred) {
            setLiveLinkGid(preferred.gid);
            setLiveLinkSheetName(preferred.name);
          }
        }
        notify(res.message || `រកឃើញ ${toKhmerNum(tabs.length)} Tab ក្នុង Link`, 'success');
      } else {
        notify(
          res.message || 'មិនរកឃើញបញ្ជី Tab ទេ — សូមពិនិត្យថា Sheet ត្រូវបាន Share ជា Public/Viewer រួចហើយ',
          'warning'
        );
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចស្វែងរក Tab ក្នុង Link បានទេ!', 'error');
    } finally {
      setDiscoveringTabs(false);
    }
  };

  const handleSaveAndSyncLiveLink = async () => {
    const cleanUrl = liveLinkUrl.trim();
    if (!cleanUrl) {
      notify('សូមបញ្ចូលតំណ Link Google Sheet ឬ Link CSV ជាមុនសិន!', 'warning');
      return;
    }
    if (!/^https:\/\//i.test(cleanUrl)) {
      notify('តំណ Link ត្រូវតែចាប់ផ្ដើមដោយ https:// ប៉ុណ្ណោះ!', 'warning');
      return;
    }
    if (liveLinkMode === 'replace' && liveLinkAutoSync && !liveSheetConfig?.enabled) {
      const ok = await confirmAction(
        'ការភ្ជាប់ Link ក្នុងរបៀប Mirror (Replace) នឹងធ្វើបច្ចុប្បន្នភាពបញ្ជីបុគ្គលិកឱ្យដូចក្នុង Link (រក្សាទុករូបភាព ហត្ថលេខា PIN និងតួនាទីបន្ថែមដែលមានស្រាប់)។\n\nតើអ្នកយល់ព្រមភ្ជាប់ និងទាញយកឥឡូវដែរឬទេ?',
        'បញ្ជាក់ការភ្ជាប់ Link ទិន្នន័យបុគ្គលិក'
      );
      if (!ok) return;
    }
    setSavingLiveLink(true);
    try {
      const res = await apiPost<{
        success: boolean;
        changed?: boolean;
        message: string;
        config?: StudentLiveSheetConfig | null;
        discoveredTabs?: Array<{ gid: string; name: string }>;
      }>('/api/infor/live-sheet/config', {
        url: cleanUrl,
        sheetName: liveLinkSheetName.trim(),
        gid: liveLinkGid.trim(),
        syncMode: liveLinkMode,
        pollIntervalMinutes: liveLinkInterval,
        enabled: liveLinkAutoSync,
        syncNow: liveLinkAutoSync,
      });
      if (res.config !== undefined) {
        setLiveSheetConfig(res.config);
        if (res.config) {
          setLiveLinkSheetName(res.config.sheetName || '');
          setLiveLinkGid(res.config.gid || '');
        }
      }
      if (Array.isArray(res.discoveredTabs) && res.discoveredTabs.length > 0) {
        setDiscoveredTabs(res.discoveredTabs);
      }
      if (res.success) {
        notify(res.message || 'បានភ្ជាប់ Link ទិន្នន័យបុគ្គលិកជោគជ័យ!', 'success');
        try {
          await apiPost('/api/infor/sync-signatures', {});
        } catch {
          // Non-fatal background signature resolve
        }
        await loadInfor();
        onDataChanged();
      } else {
        notify(res.message || 'មិនអាចទាញយកទិន្នន័យពី Link បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការភ្ជាប់ Link!', 'error');
    } finally {
      setSavingLiveLink(false);
    }
  };

  const handleSyncAllSignaturesFromLinks = async () => {
    setSyncingSignatures(true);
    try {
      const res = await apiPost<{
        success: boolean;
        updatedCount?: number;
        message?: string;
      }>('/api/infor/sync-signatures', {});
      if (res.success) {
        notify(res.message || 'បានទាញយករូបហត្ថលេខាពី Google Sheet Link រួចរាល់!', 'success');
        await loadInfor();
        onDataChanged();
      } else {
        notify(res.message || 'មិនមានតំណ Link រូបហត្ថលេខាថ្មីសម្រាប់ទាញយកទេ', 'info');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយករូបហត្ថលេខាបានទេ!', 'error');
    } finally {
      setSyncingSignatures(false);
    }
  };

  const handleSyncLiveLinkNow = async () => {
    setSyncingLiveLink(true);
    try {
      const res = await apiPost<{
        success: boolean;
        changed?: boolean;
        message: string;
        config?: StudentLiveSheetConfig | null;
        discoveredTabs?: Array<{ gid: string; name: string }>;
      }>('/api/infor/live-sheet/sync', { force: true });
      if (res.config !== undefined) {
        setLiveSheetConfig(res.config);
        if (res.config) {
          setLiveLinkSheetName(res.config.sheetName || '');
          setLiveLinkGid(res.config.gid || '');
        }
      }
      if (Array.isArray(res.discoveredTabs) && res.discoveredTabs.length > 0) {
        setDiscoveredTabs(res.discoveredTabs);
      }
      if (res.success) {
        notify(res.message, 'success');
        try {
          await apiPost('/api/infor/sync-signatures', {});
        } catch {
          // Non-fatal background signature resolve
        }
        await loadInfor();
        onDataChanged();
      } else {
        notify(res.message || 'ធ្វើបច្ចុប្បន្នភាពពី Link មិនជោគជ័យ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញយកទិន្នន័យពី Link បានទេ!', 'error');
    } finally {
      setSyncingLiveLink(false);
    }
  };

  const handleDisconnectLiveLink = async () => {
    const ok = await confirmAction(
      'តើអ្នកពិតជាចង់ផ្ដាច់តំណ Link ទិន្នន័យបុគ្គលិកមែនទេ? (ទិន្នន័យបុគ្គលិកដែលមានក្នុងប្រព័ន្ធស្រាប់នឹងមិនត្រូវបានលុបឡើយ)',
      'បញ្ជាក់ការផ្ដាច់ Link'
    );
    if (!ok) return;
    setSavingLiveLink(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        config?: StudentLiveSheetConfig | null;
      }>('/api/infor/live-sheet/config', { disconnect: true });
      if (res.success) {
        setLiveSheetConfig(res.config || null);
        setLiveLinkUrl('');
        setLiveLinkSheetName('');
        setLiveLinkGid('');
        setDiscoveredTabs([]);
        notify(res.message, 'success');
      } else {
        notify(res.message || 'ផ្ដាច់ Link មិនជោគជ័យ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការផ្ដាច់ Link!', 'error');
    } finally {
      setSavingLiveLink(false);
    }
  };

  const handleExportExcel = () => {
    const source = filteredRecords.length ? filteredRecords : records;
    if (!source.length) {
      notify('មិនមានទិន្នន័យបុគ្គលិកសម្រាប់ទាញយកទេ!', 'warning');
      return;
    }
    const rows = source.map((r, i) => {
      const p = r.profile || {};
      const obj: Record<string, string | number> = { 'ល.រ': i + 1 };
      headers.forEach((h, idx) => {
        if (idx === 13 || idx === 26) return;
        obj[h] = r.values[idx] || '';
      });
      obj['នាមសព្ទ'] = p.honorific || '';
      obj['លេខកូដ GEIP'] = p.geipId || '';
      obj['កូដមន្ត្រីរាជការ (HRMIS)'] = p.civilServiceId || '';
      obj['សញ្ជាតិ'] = p.nationality || '';
      obj['ជនជាតិ'] = p.ethnicity || '';
      obj['លេខប្រកាស'] = p.prakasNo || '';
      obj['ថ្ងៃខែឆ្នាំប្រកាស'] = p.prakasDate || '';
      obj['ថ្ងៃចូលសាលាបច្ចុប្បន្ន'] = p.currentSchoolStartDate || '';
      obj['មុខវិជ្ជាបង្រៀនទី១'] = p.teachingSubject1 || '';
      obj['មុខវិជ្ជាបង្រៀនទី២'] = p.teachingSubject2 || '';
      obj['ថ្នាក់បង្រៀន'] = p.teachingClasses || '';
      obj['ម៉ោងបង្រៀន/សប្ដាហ៍'] = p.teachingHoursPerWeek || '';
      obj['កម្រិតគរុកោសល្យ'] = p.pedagogyLevel || '';
      obj['សាលាគរុកោសល្យ'] = p.pedagogySchool || '';
      obj['គ្រឹះស្ថានបញ្ចប់ការសិក្សា'] = p.graduatedSchool || '';
      obj['ឈ្មោះសហព័ន្ធ'] = p.spouseName || '';
      obj['មុខរបរសហព័ន្ធ'] = p.spouseJob || '';
      obj['ចំនួនកូន'] = p.childrenCount || '';
      obj['Telegram / ទូរស័ព្ទទី២'] = p.telegramPhone || '';
      obj['ភាសាបរទេស'] = p.foreignLanguages || '';
      obj['វគ្គបណ្ដុះបណ្ដាល'] = p.trainingCourses || '';
      obj['ប័ណ្ណសរសើរ / មេដាយ'] = p.honorsAwards || '';
      return obj;
    });
    exportObjectsToExcel(rows, 'INFOR_Staff', `បញ្ជីឈ្មោះបុគ្គលិក_${getTodayYMDLocal()}.xlsx`);
    notify('បានទាញយកបញ្ជីឈ្មោះបុគ្គលិកជា Excel រួចរាល់!', 'success');
  };

  const activePrintRef = subTab === 'list' ? listPrintRef : editorPrintRef;
  const activeExportName =
    subTab === 'list'
      ? `បញ្ជីឈ្មោះបុគ្គលិក_${getTodayYMDLocal()}`
      : `ព័ត៌មានបុគ្គលិក_${formValues[1] || getTodayYMDLocal()}`;

  const launcherItems: LauncherItem[] = [
    {
      id: 'list',
      label: 'បញ្ជីឈ្មោះបុគ្គលិក',
      desc: 'ស្វែងរក មើលព័ត៌មានលម្អិត ថតរូបប្រវត្តិរូប និងបោះពុម្ពកាតបុគ្គលិក A4 / PDF',
      icon: Users,
      colorKey: 'indigo',
      badge: `${toKhmerNum(staffStats.total)} នាក់`,
    },
    {
      id: 'edit',
      label: 'កែប្រែទិន្នន័យបុគ្គលិក',
      desc: 'កែប្រែប្រវត្តិរូប អាសយដ្ឋាន កាំប្រាក់ តួនាទី និងហត្ថលេខាឌីជីថលបុគ្គលិក',
      icon: Pencil,
      colorKey: 'blue',
      badge: `ប្រុស ${toKhmerNum(staffStats.male)} · ស្រី ${toKhmerNum(staffStats.female)}`,
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === subTab)?.label || launcherItems[0].label;

  const headerActionButtons = (
    <>
      <button
        type="button"
        onClick={() => setBatchBadgesOpen(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold whitespace-nowrap shrink-0"
      >
        <IdCard className="w-3.5 h-3.5" />
        <span>កាតបុគ្គលិក A4 / PDF</span>
      </button>
      {user.isAdmin && (
        <>
          <button
            type="button"
            onClick={() => {
              setImportPanelTab('link');
              setImportOpen((v) => (importPanelTab === 'link' ? !v : true));
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              liveSheetConfig?.enabled
                ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                : 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>{liveSheetConfig?.enabled ? 'Link Auto-Sync (កំពុងភ្ជាប់)' : 'ភ្ជាប់ Link បុគ្គលិក'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setImportPanelTab('paste');
              setImportOpen((v) => (importPanelTab === 'paste' ? !v : true));
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>នាំចូល (CSV/TSV)</span>
          </button>
          <button
            type="button"
            onClick={startNewRecord}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>បន្ថែមបុគ្គលិកថ្មី</span>
          </button>
        </>
      )}
      <ExportActionBar
        onExportExcel={handleExportExcel}
        onImportExcelFile={
          user.isAdmin
            ? async (file) => {
                const matrix = await readExcelFileToMatrix(file);
                const rawText = matrixToTsv(matrix);
                if (!rawText.trim()) {
                  notify('មិនមានទិន្នន័យ INFOR ក្នុងឯកសារ Excel ទេ!', 'warning');
                  return;
                }
                const ok = await confirmReplaceOnImport(confirmAction, 'ព័ត៌មានបុគ្គលិក (INFOR)');
                if (!ok) return;
                const res = await apiPost<{ success: boolean; message: string }>('/api/infor/import', {
                  isAdmin: true,
                  rawText,
                  mode: 'replace',
                });
                notify(res.message, res.success ? 'success' : 'error');
                if (res.success) {
                  await loadInfor();
                  onDataChanged();
                }
              }
            : undefined
        }
        showImport={user.isAdmin}
        printRef={activePrintRef}
        fileName={activeExportName}
        orientation="landscape"
        shareTitle={
          subTab === 'list'
            ? `បញ្ជីឈ្មោះបុគ្គលិក — ${orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`
            : `ព័ត៌មានបុគ្គលិក — ${formValues[1] || orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}`
        }
        shareText={`បុគ្គលិកសរុប ${staffStats.total} នាក់`}
        clearModuleKey="infor"
        clearModuleLabel="ព័ត៌មានបុគ្គលិក (INFOR)"
        userForClear={user}
        canClearOnExport={user.isAdmin}
        onAfterClear={() => {
          void loadInfor();
          onDataChanged();
        }}
        compact
      />
    </>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="ព័ត៌មានបុគ្គលិក (INFOR)"
          subtitle={`សរុប ${toKhmerNum(staffStats.total)} នាក់ · ប្រុស ${toKhmerNum(staffStats.male)} នាក់ · ស្រី ${toKhmerNum(staffStats.female)} នាក់`}
          headerIcon={<IdCard className="w-6 h-6" />}
          headerColorKey="indigo"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setSubTab(id === 'edit' ? 'edit' : 'list');
            setShowLauncher(false);
          }}
          topRightExtra={headerActionButtons}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="ព័ត៌មានបុគ្គលិក"
            rightExtra={
              <>
                {editingRowNum !== null && subTab === 'edit' && (
                  <button
                    type="button"
                    onClick={() => setSubTab('list')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>ត្រឡប់ទៅបញ្ជីឈ្មោះ</span>
                  </button>
                )}
                {headerActionButtons}
              </>
            }
          />
        </>
      )}

      {(!showLauncher || (importOpen && user.isAdmin)) && (
      <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">

        {/* Live Staff Link Auto-Sync Status Banner */}
        {liveSheetConfig?.enabled && liveSheetConfig?.url && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-700 min-w-0">
              {liveSheetConfig.lastStatus === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span className="font-bold text-slate-900 whitespace-nowrap">
                ទាញយកបុគ្គលិកស្វ័យប្រវត្តិពី Link
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="tabular-nums text-slate-600 whitespace-nowrap">
                រៀងរាល់ {toKhmerNum(liveSheetConfig.pollIntervalMinutes || 5)} នាទី
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="tabular-nums text-slate-600 whitespace-nowrap">
                ធ្វើបច្ចុប្បន្នភាពចុងក្រោយ៖ {liveSheetConfig.lastSyncedAt || liveSheetConfig.lastCheckedAt || '—'}
              </span>
              {liveSheetConfig.lastStatus === 'error' && liveSheetConfig.lastError && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-rose-700 font-semibold truncate max-w-md">
                    {liveSheetConfig.lastError}
                  </span>
                </>
              )}
            </div>
            {user.isAdmin && (
              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  disabled={syncingSignatures}
                  onClick={handleSyncAllSignaturesFromLinks}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
                  title="ទាញរូបហត្ថលេខាពីជួរឈរ ហត្ថលេខា (Google Drive / Link) ក្នុងបញ្ជី Google Sheet"
                >
                  <Upload className={`w-3 h-3 ${syncingSignatures ? 'animate-spin' : ''}`} />
                  <span>{syncingSignatures ? 'កំពុងទាញហត្ថលេខា...' : 'ទាញហត្ថលេខា'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncingLiveLink}
                  onClick={handleSyncLiveLinkNow}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingLiveLink ? 'animate-spin' : ''}`} />
                  <span>{syncingLiveLink ? 'កំពុងទាញយក...' : 'Sync ឥឡូវ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportPanelTab('link');
                    setImportOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap shrink-0"
                >
                  កែសម្រួល Link
                </button>
              </div>
            )}
          </div>
        )}

        {/* Inline Quick Link Bar when drawer is closed and not yet linked */}
        {subTab === 'list' && user.isAdmin && !importOpen && !liveSheetConfig?.enabled && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
            <Link2 className="w-4 h-4 text-indigo-700 shrink-0 ml-1" />
            <input
              type="url"
              value={liveLinkUrl}
              onChange={(e) => setLiveLinkUrl(e.target.value)}
              placeholder="បិទភ្ជាប់ Link Google Sheet ឬ CSV URL ដើម្បីទាញយកព័ត៌មានបុគ្គលិក..."
              className="flex-1 min-w-[240px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono"
            />
            <button
              type="button"
              disabled={discoveringTabs || !liveLinkUrl.trim()}
              onClick={handleDiscoverLiveLinkTabs}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Search className={`w-3.5 h-3.5 ${discoveringTabs ? 'animate-spin' : ''}`} />
              <span>{discoveringTabs ? 'កំពុងរក...' : 'ស្វែងរក Tab'}</span>
            </button>
            <button
              type="button"
              disabled={savingLiveLink}
              onClick={handleSaveAndSyncLiveLink}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${savingLiveLink ? 'animate-spin' : ''}`} />
              <span>{savingLiveLink ? 'កំពុងទាញយក...' : 'ទាញយកពី Link'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setImportPanelTab('link');
                setImportOpen(true);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              កំណត់លម្អិត
            </button>
          </div>
        )}

        {/* 2-Tab Staff Link Auto-Sync & CSV/Excel/TSV Import Drawer */}
        {importOpen && user.isAdmin && (
          <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70">
                <button
                  type="button"
                  onClick={() => setImportPanelTab('link')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-colors whitespace-nowrap shrink-0 ${
                    importPanelTab === 'link'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>ភ្ជាប់ Link Google Sheet (Auto-Sync)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImportPanelTab('paste')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-bold transition-colors whitespace-nowrap shrink-0 ${
                    importPanelTab === 'paste'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>នាំចូលពីឯកសារ CSV / Excel ឬ Paste</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold whitespace-nowrap shrink-0"
              >
                បិទ
              </button>
            </div>

            {importPanelTab === 'link' ? (
              <div className="space-y-3">
                <p className="text-slate-600 leading-relaxed">
                  បិទភ្ជាប់ Link Google Sheet ឬ Link CSV ទិន្នន័យបុគ្គលិក/គ្រូបង្រៀន — រាល់ពេលទិន្នន័យក្នុង Link ប្រែប្រួល ប្រព័ន្ធនឹងទាញយក និងធ្វើបច្ចុប្បន្នភាពបញ្ជីបុគ្គលិកដោយស្វ័យប្រវត្តិ (ដោយរក្សាទុករូបភាព ហត្ថលេខា PIN និងតួនាទីបន្ថែមដែលមានស្រាប់)។
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                  <div className="lg:col-span-6">
                    <label className="block font-bold text-slate-700 mb-1">
                      តំណ Link Google Sheet ឬ Published CSV URL
                    </label>
                    <div className="flex items-stretch gap-1.5">
                      <input
                        type="url"
                        value={liveLinkUrl}
                        onChange={(e) => {
                          setLiveLinkUrl(e.target.value);
                          if (discoveredTabs.length > 0) setDiscoveredTabs([]);
                        }}
                        placeholder="https://docs.google.com/spreadsheets/d/.../edit#gid=0"
                        className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-[11px]"
                      />
                      <button
                        type="button"
                        disabled={discoveringTabs || !liveLinkUrl.trim()}
                        onClick={handleDiscoverLiveLinkTabs}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] whitespace-nowrap shrink-0 disabled:opacity-50"
                        title="ស្វែងរកបញ្ជី Tab ទាំងអស់ក្នុង Google Sheet"
                      >
                        <Search className={`w-3.5 h-3.5 ${discoveringTabs ? 'animate-spin' : ''}`} />
                        <span>{discoveringTabs ? 'កំពុងរក...' : 'ស្វែងរក Tab'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="lg:col-span-3">
                    <label className="block font-bold text-slate-700 mb-1">
                      ឈ្មោះ Tab / Sheet (ស្រេចចិត្ត)
                    </label>
                    <input
                      type="text"
                      value={liveLinkSheetName}
                      onChange={(e) => setLiveLinkSheetName(e.target.value)}
                      placeholder="ឧ. Infor ឬ បញ្ជីបុគ្គលិក"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div className="lg:col-span-3">
                    <label className="block font-bold text-slate-700 mb-1">
                      លេខ GID របស់ Tab (ស្រេចចិត្ត)
                    </label>
                    <input
                      type="text"
                      value={liveLinkGid}
                      onChange={(e) => setLiveLinkGid(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="ឧ. 0 ឬ 123456789"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>

                {discoveredTabs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50/70">
                    <label className="text-[11px] font-bold text-indigo-950 whitespace-nowrap shrink-0">
                      ជ្រើសរើស Tab ទិន្នន័យបុគ្គលិក ({toKhmerNum(discoveredTabs.length)})៖
                    </label>
                    <select
                      value={liveLinkGid}
                      onChange={(e) => {
                        const chosenGid = e.target.value;
                        const found = discoveredTabs.find((t) => t.gid === chosenGid);
                        setLiveLinkGid(chosenGid);
                        if (found) setLiveLinkSheetName(found.name);
                      }}
                      className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs font-semibold text-slate-800"
                    >
                      <option value="">-- ស្វែងរក Tab បុគ្គលិកដោយស្វ័យប្រវត្តិ --</option>
                      {discoveredTabs.map((t) => (
                        <option key={`${t.gid}-${t.name}`} value={t.gid}>
                          {t.name} (gid={t.gid})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">របៀបធ្វើបច្ចុប្បន្នភាព</label>
                    <select
                      value={liveLinkMode}
                      onChange={(e) => setLiveLinkMode(e.target.value as 'replace' | 'merge')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="replace">ដូចក្នុង Link ទាំងស្រុង (Mirror / Replace)</option>
                      <option value="merge">បន្ថែមថ្មី និងកែប្រែតាម Link (Merge)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">រយៈពេលត្រួតពិនិត្យស្វ័យប្រវត្តិ</label>
                    <select
                      value={liveLinkInterval}
                      onChange={(e) => setLiveLinkInterval(Number(e.target.value) || 5)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-semibold tabular-nums"
                    >
                      <option value={1}>រៀងរាល់ ១ នាទី</option>
                      <option value={5}>រៀងរាល់ ៥ នាទី</option>
                      <option value={15}>រៀងរាល់ ១៥ នាទី</option>
                      <option value={30}>រៀងរាល់ ៣០ នាទី</option>
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white cursor-pointer select-none font-semibold text-slate-800">
                    <input
                      type="checkbox"
                      checked={liveLinkAutoSync}
                      onChange={(e) => setLiveLinkAutoSync(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-700"
                    />
                    <span>បើកការទាញយកស្វ័យប្រវត្តិ (Auto-Sync)</span>
                  </label>
                </div>

                <div className="text-[11px] text-slate-600 leading-relaxed">
                  គន្លឹះ Google Sheet៖ សូមបើក <span className="font-semibold text-slate-800">Share -&gt; Anyone with the link (Viewer)</span> ឬ <span className="font-semibold text-slate-800">File -&gt; Share -&gt; Publish to web -&gt; CSV</span> រួចបិទភ្ជាប់ Link នៅខាងលើ។
                </div>

                {liveSheetConfig && (liveSheetConfig.lastCheckedAt || liveSheetConfig.lastMessage) && (
                  <div
                    className={`px-3 py-2 rounded-lg border text-[11px] space-y-0.5 ${
                      liveSheetConfig.lastStatus === 'error'
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    <div className="font-bold">
                      {liveSheetConfig.lastError || liveSheetConfig.lastMessage}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-slate-600 tabular-nums">
                      <span>ពិនិត្យចុងក្រោយ៖ {liveSheetConfig.lastCheckedAt || '—'}</span>
                      <span aria-hidden="true">·</span>
                      <span>ទាញយកចុងក្រោយ៖ {liveSheetConfig.lastSyncedAt || '—'}</span>
                      {liveSheetConfig.lastRowCount ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>ចំនួន {toKhmerNum(liveSheetConfig.lastRowCount)} នាក់</span>
                        </>
                      ) : null}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  {liveSheetConfig?.url && (
                    <button
                      type="button"
                      disabled={savingLiveLink}
                      onClick={handleDisconnectLiveLink}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      <span>ផ្ដាច់ Link</span>
                    </button>
                  )}
                  {liveSheetConfig?.url && (
                    <button
                      type="button"
                      disabled={syncingSignatures}
                      onClick={handleSyncAllSignaturesFromLinks}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Upload className={`w-3.5 h-3.5 ${syncingSignatures ? 'animate-spin' : ''}`} />
                      <span>{syncingSignatures ? 'កំពុងទាញហត្ថលេខា...' : 'ទាញរូបហត្ថលេខាពី Link'}</span>
                    </button>
                  )}
                  {liveSheetConfig?.url && (
                    <button
                      type="button"
                      disabled={syncingLiveLink}
                      onClick={handleSyncLiveLinkNow}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingLiveLink ? 'animate-spin' : ''}`} />
                      <span>{syncingLiveLink ? 'កំពុង Sync...' : 'ធ្វើបច្ចុប្បន្នភាពឥឡូវ'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingLiveLink}
                    onClick={handleSaveAndSyncLiveLink}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingLiveLink ? 'កំពុងភ្ជាប់...' : 'រក្សាទុក Link និងទាញយកភ្លាម'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    នាំចូលទិន្នន័យបុគ្គលិកពីឯកសារ CSV / Excel ឬ Paste ពី Google Sheet
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,.tsv,.txt,.xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        void handleLoadStaffFileToImport(f);
                        e.currentTarget.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => csvFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-semibold whitespace-nowrap shrink-0"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>ជ្រើសឯកសារ CSV / Excel</span>
                    </button>
                    <label className="font-semibold text-slate-700">វិធីនាំចូល៖</label>
                    <select
                      value={importMode}
                      onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                      className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="replace">ជំនួសបញ្ជីទាំងអស់ (Replace)</option>
                      <option value="merge">បន្ថែម / ធ្វើបច្ចុប្បន្នភាព (Merge)</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="បិទភ្ជាប់ជួរទិន្នន័យបុគ្គលិក (CSV ឬ Tab-separated មានក្បាលជួរឈរ / GEIP / INFOR) នៅទីនេះ..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono text-[11px]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleBulkImportInfor}
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {saving ? 'កំពុងបញ្ចូល...' : 'បញ្ចូលទៅកាន់ INFOR'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Unified Search + Teacher Selector Gate Bar */}
        {!showLauncher && (
        <>
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end text-xs">
            {/* Keyword Search */}
            <div className="md:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">
                ស្វែងរកតាមពាក្យគន្លឹះ (ឈ្មោះ / អត្តលេខ / ឯកទេស / ទូរសព្ទ)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="វាយឈ្មោះគ្រូ ឬអត្តលេខ..."
                  className="w-full pl-8 pr-8 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600"
                />
                {searchQ && (
                  <button
                    type="button"
                    onClick={() => setSearchQ('')}
                    aria-label="សម្អាតការស្វែងរក"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Required Teacher Name Selector */}
            <div className="md:col-span-5">
              <label className="block font-semibold text-slate-700 mb-1">
                ជម្រើសឈ្មោះគ្រូ / បុគ្គលិក (រើសឈ្មោះរួចទើបអាចចូលកែប្រែបាន)
              </label>
              <select
                value={pickedTeacherRow}
                onChange={(e) => {
                  const val = e.target.value;
                  setPickedTeacherRow(val);
                  if (!val && editingRowNum !== 'NEW') {
                    setEditingRowNum(null);
                  }
                }}
                className="w-full px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-600"
              >
                <option value="">-- សូមជ្រើសរើសឈ្មោះគ្រូ / បុគ្គលិក ({toKhmerNum(filteredRecords.length)} នាក់) --</option>
                {filteredRecords.map((rec, idx) => (
                  <option key={rec.rowNum} value={String(rec.rowNum)}>
                    {toKhmerNum(idx + 1)}. {rec.nameKh} ({rec.id}
                    {rec.values[7] ? ` - ${rec.values[7]}` : ''})
                  </option>
                ))}
              </select>
            </div>

            {/* Action Buttons driven by Teacher Selector */}
            <div className="md:col-span-3 flex items-center gap-2">
              <button
                type="button"
                disabled={!pickedRecord}
                onClick={handleEnterEditFromPicker}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
              >
                {pickedRecord ? <Pencil className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>ចូលកែប្រែទិន្នន័យ</span>
              </button>
              {pickedRecord && (
                <button
                  type="button"
                  onClick={() => setViewingRecord(pickedRecord)}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0"
                  title="មើលព័ត៌មានលម្អិត"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">មើល</span>
                </button>
              )}
            </div>
          </div>

          {pickedRecord && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                <StaffAvatar photoUrl={pickedRecord.photoUrl} name={pickedRecord.nameKh} size="sm" />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="font-bold text-slate-900">{pickedRecord.nameKh}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{pickedRecord.id}</span>
                  <span aria-hidden="true">·</span>
                  <span>{pickedRecord.values[7] || 'បុគ្គលិក'}</span>
                  {pickedRecord.values[6] && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>ឯកទេស {pickedRecord.values[6]}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCameraTarget({ mode: 'record', record: pickedRecord })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>ថតរូបប្រវត្តិរូប</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBadgeModalRecord(pickedRecord)}
                  className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 font-semibold whitespace-nowrap shrink-0"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>កាតបុគ្គលិក (QR)</span>
                </button>
                {user.isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDelete(pickedRecord)}
                    className="inline-flex items-center gap-1 text-red-700 hover:text-red-800 font-semibold whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>លុបបុគ្គលិកនេះ</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ================= SUBTAB 1: STAFF DIRECTORY LIST ================= */}
        {subTab === 'list' && (
          <div ref={listPrintRef} className="bg-white rounded-xl space-y-3">
            {/* Print-Only Official School Header */}
            <div className="hidden print:block text-center pb-2 border-b border-slate-300 space-y-0.5">
              <div className="font-muol text-xs text-slate-900">
                ព្រះរាជាណាចក្រកម្ពុជា — ជាតិ សាសនា ព្រះមហាក្សត្រ
              </div>
              <div className="font-muol text-xs text-slate-800">
                {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
              </div>
              <div className="font-bold text-xs text-slate-900 pt-1">
                បញ្ជីឈ្មោះបុគ្គលិក និងគ្រូបង្រៀន (សរុប {toKhmerNum(filteredRecords.length)} នាក់)
              </div>
            </div>

            {loading ? (
              <div className="space-y-2 py-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="h-11 rounded-lg bg-slate-100 animate-pulse" />
                ))}
              </div>
            ) : filteredRecords.length === 0 ? (
              <div className="border border-slate-200 rounded-xl p-8 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-700">
                  រកមិនឃើញទិន្នន័យបុគ្គលិកដែលត្រូវនឹងការស្វែងរកទេ
                </p>
                <p className="text-xs text-slate-500">
                  សូមសម្អាតពាក្យស្វែងរក ឬបន្ថែមបុគ្គលិកថ្មីក្នុងប្រព័ន្ធ
                </p>
                {searchQ && (
                  <button
                    type="button"
                    onClick={() => setSearchQ('')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 mt-1"
                  >
                    <span>បង្ហាញបុគ្គលិកទាំងអស់</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Mobile Touch-Friendly Staff List (hidden on desktop & print/PDF) */}
                <div className="md:hidden print:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {filteredRecords.map((rec, idx) => {
                    const isPicked = pickedTeacherRow === String(rec.rowNum);
                    return (
                      <div
                        key={rec.rowNum}
                        className={`p-3 space-y-2.5 transition-colors ${
                          isPicked ? 'bg-indigo-50/70' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <StaffAvatar photoUrl={rec.photoUrl} name={rec.nameKh} size="md" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-bold text-slate-900 truncate tabular-nums">
                              {toKhmerNum(idx + 1)}. {rec.nameKh}
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                              <span className="font-mono-num text-slate-700">{rec.id}</span>
                              <span aria-hidden="true">·</span>
                              <span>{rec.values[3] || '-'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{rec.values[7] || 'បុគ្គលិក'}</span>
                              {rec.values[6] && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{rec.values[6]}</span>
                                </>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 tabular-nums">
                              <span>{rec.values[8] || 'គ្មានលេខទូរសព្ទ'}</span>
                              {rec.values[15] && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>បន្ទុកថ្នាក់ {rec.values[15]}</span>
                                </>
                              )}
                              {rec.values[24] && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{rec.values[24]}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPickedTeacherRow(String(rec.rowNum));
                              setCameraTarget({ mode: 'record', record: rec });
                            }}
                            className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold whitespace-nowrap shrink-0"
                            title="ថតរូបប្រវត្តិរូប"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>ថតរូប</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPickedTeacherRow(String(rec.rowNum));
                              setViewingRecord(rec);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>មើល</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditorForRecord(rec)}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>កែប្រែ</span>
                          </button>
                          {user.isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDelete(rec)}
                              className="inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap shrink-0"
                              title="លុបបុគ្គលិក"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>លុប</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop & Print/PDF Official Staff Table */}
                <div className="hidden md:block print:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="official-table text-xs">
                    <thead>
                      <tr>
                        <th className="w-12 text-center">ល.រ</th>
                        <th className="w-24 text-center">អត្តលេខ</th>
                        <th>គោត្តនាម និងនាម</th>
                        <th className="w-16 text-center">ភេទ</th>
                        <th>តួនាទី / ភារកិច្ច</th>
                        <th>មុខវិជ្ជាឯកទេស</th>
                        <th className="text-center">លេខទូរសព្ទ</th>
                        <th className="text-center">បន្ទុកថ្នាក់</th>
                        <th className="text-center">ស្ថានភាព</th>
                        <th className="w-48 text-center no-print">សកម្មភាព</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRecords.map((rec, idx) => {
                        const isPicked = pickedTeacherRow === String(rec.rowNum);
                        return (
                          <tr
                            key={rec.rowNum}
                            onClick={() => setPickedTeacherRow(String(rec.rowNum))}
                            className={`cursor-pointer transition-colors ${
                              isPicked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td className="text-center font-mono-num whitespace-nowrap">{rec.id}</td>
                            <td className="font-bold text-slate-900 whitespace-nowrap">
                              <div className="flex items-center gap-2.5">
                                <StaffAvatar photoUrl={rec.photoUrl} name={rec.nameKh} size="sm" />
                                <div>
                                  <div>{rec.nameKh}</div>
                                  {rec.values[2] && (
                                    <div className="text-[11px] font-normal text-slate-500">
                                      {rec.values[2]}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="text-center whitespace-nowrap">{rec.values[3] || '-'}</td>
                            <td>{rec.values[7] || '-'}</td>
                            <td>{rec.values[6] || '-'}</td>
                            <td className="text-center font-mono-num whitespace-nowrap">
                              {rec.values[8] || '-'}
                            </td>
                            <td className="text-center whitespace-nowrap">{rec.values[15] || '-'}</td>
                            <td className="text-center whitespace-nowrap text-slate-700">
                              {rec.values[24] || 'កំពុងបម្រើការងារ'}
                            </td>
                            <td
                              className="text-center whitespace-nowrap no-print"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPickedTeacherRow(String(rec.rowNum));
                                    setCameraTarget({ mode: 'record', record: rec });
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold whitespace-nowrap shrink-0"
                                  title="ថតរូបប្រវត្តិរូបផ្ទាល់តាមកាមេរ៉ា"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  <span>ថតរូប</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPickedTeacherRow(String(rec.rowNum));
                                    setViewingRecord(rec);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[11px] font-semibold whitespace-nowrap shrink-0"
                                  title="មើលព័ត៌មានលម្អិត"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>មើល</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditorForRecord(rec)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                                  title="កែប្រែព័ត៌មាន"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>កែប្រែ</span>
                                </button>
                                {user.isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(rec)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold whitespace-nowrap shrink-0"
                                    title="លុបបុគ្គលិក"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>លុប</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Print-Only Official Khmer Lunar Date Footer */}
                <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                  <div className="text-center min-w-[240px] space-y-0.5">
                    <div>{officialDtFmt.lunarLine}</div>
                    <div>{officialDtFmt.solarLine}</div>
                    <div className="font-bold mt-1">នាយកសាលា</div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ================= SUBTAB 2: EDIT STAFF RECORD (GATED BY TEACHER SELECTION) ================= */}
        {subTab === 'edit' && (
          <>
            {editingRowNum === null ? (
              <div className="border border-slate-200 bg-slate-50/70 rounded-xl p-8 text-center space-y-3">
                <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center mx-auto text-indigo-700">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-sm font-bold text-slate-900">
                    សូមជ្រើសរើសឈ្មោះគ្រូ / បុគ្គលិកជាមុនសិន
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    ជ្រើសរើសឈ្មោះគ្រូពីប្រអប់ <b>«ជម្រើសឈ្មោះគ្រូ / បុគ្គលិក»</b> ខាងលើ រួចចុចប៊ូតុង{' '}
                    <b>«ចូលកែប្រែទិន្នន័យ»</b> ឬជ្រើសរើសប៊ូតុង «កែប្រែ» ពីក្នុងបញ្ជីឈ្មោះបុគ្គលិក ដើម្បីបើកទម្រង់កែប្រែ។
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSubTab('list')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold whitespace-nowrap"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>បើកបញ្ជីឈ្មោះបុគ្គលិក</span>
                  </button>
                  {pickedRecord && (
                    <button
                      type="button"
                      onClick={handleEnterEditFromPicker}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>ចូលកែប្រែ៖ {pickedRecord.nameKh}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form
                ref={editorPrintRef}
                onSubmit={handleSave}
                data-persisted-form="manual"
                className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4"
              >
                {/* Print-Only Header */}
                <div className="hidden print:block text-center pb-2 border-b border-slate-300 space-y-0.5">
                  <div className="font-muol text-xs text-slate-900">
                    {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                  </div>
                  <div className="font-bold text-xs text-slate-900">
                    ប្រវត្តិរូបសង្ខេប និងព័ត៌មានបុគ្គលិក (INFOR)
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="text-xs md:text-sm font-bold text-indigo-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span>
                      {editingRowNum === 'NEW'
                        ? 'បញ្ចូលបុគ្គលិកថ្មីក្នុង INFOR'
                        : `កំពុងកែប្រែព័ត៌មាន៖ ${formValues[1] || '-'}`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    {user.isAdmin && editingRowNum !== 'NEW' && (
                      <button
                        type="button"
                        onClick={() => {
                          const current = records.find((r) => r.rowNum === editingRowNum);
                          if (current) handleDelete(current);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>លុបបុគ្គលិក</span>
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក INFOR'}</span>
                    </button>
                  </div>
                </div>

                {/* Profile Picture Capture Section */}
                <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <StaffAvatar
                      photoUrl={formPhotoUrl}
                      name={formValues[1] || 'បុគ្គលិក'}
                      size="xl"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-slate-900">
                        រូបប្រវត្តិរូបបុគ្គលិក (Profile Picture)
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        ថតរូបផ្ទាល់តាមរយៈកាមេរ៉ា ឬជ្រើសរើសរូបភាពពីឧបករណ៍ ដើម្បីបង្ហាញលើប្រវត្តិរូប និងបញ្ជីបុគ្គលិក។
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 no-print">
                    <button
                      type="button"
                      onClick={() => setCameraTarget({ mode: 'editor' })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Camera className="w-4 h-4" />
                      <span>ថតរូបផ្ទាល់តាមកាមេរ៉ា</span>
                    </button>
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>រើសរូបពីឯកសារ</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleProfilePhotoFileUpload}
                        className="hidden"
                      />
                    </label>
                    {formPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setFormPhotoUrl('')}
                        className="inline-flex items-center gap-1 px-3 py-2 min-h-[40px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold whitespace-nowrap shrink-0"
                        title="លុបរូបប្រវត្តិរូប"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>លុបរូប</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* ១. ព័ត៌មានអត្តសញ្ញាណផ្ទាល់ខ្លួន */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-2">
                    ១. ព័ត៌មានអត្តសញ្ញាណផ្ទាល់ខ្លួន
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        អត្តលេខមន្ដ្រីរាជការ
                      </label>
                      <input
                        type="text"
                        disabled={!user.isAdmin}
                        value={formValues[0] || ''}
                        onChange={(e) => handleFieldChange(0, e.target.value)}
                        placeholder="ឧ. EMP-001"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num disabled:bg-slate-100 disabled:text-slate-500"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        គោត្តនាម-នាម
                      </label>
                      <input
                        type="text"
                        value={formValues[1] || ''}
                        onChange={(e) => handleFieldChange(1, e.target.value)}
                        placeholder="បញ្ចូលគោត្តនាម និងនាម"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        អក្សរឡាតាំង
                      </label>
                      <input
                        type="text"
                        value={formValues[2] || ''}
                        onChange={(e) => handleFieldChange(2, e.target.value.toUpperCase())}
                        placeholder="NAME IN LATIN"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ភេទ</label>
                      <select
                        value={formValues[3] || 'ប្រុស'}
                        onChange={(e) => handleFieldChange(3, e.target.value)}
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="ប្រុស">ប្រុស</option>
                        <option value="ស្រី">ស្រី</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃខែឆ្នាំកំណើត
                      </label>
                      <input
                        type="text"
                        value={formValues[4] || ''}
                        onChange={(e) => handleFieldChange(4, e.target.value)}
                        placeholder="ឧ. 11.06.1987"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃខែឆ្នាំចូលបម្រើការងារ
                      </label>
                      <input
                        type="text"
                        value={formValues[9] || ''}
                        onChange={(e) => handleFieldChange(9, e.target.value)}
                        placeholder="ឧ. 01.10.2015"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        នាមសព្ទ (ងារ / ឋានៈ)
                      </label>
                      <input
                        type="text"
                        value={formProfile.honorific || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, honorific: e.target.value }))
                        }
                        placeholder="ឧ. លោក / លោកស្រី / កញ្ញា"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខកូដ GEIP
                      </label>
                      <input
                        type="text"
                        value={formProfile.geipId || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, geipId: e.target.value }))
                        }
                        placeholder="GEIP-ID"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខកូដមន្ត្រីរាជការ (HRMIS)
                      </label>
                      <input
                        type="text"
                        value={formProfile.civilServiceId || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, civilServiceId: e.target.value }))
                        }
                        placeholder="អត្តលេខមន្ត្រី"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">សញ្ជាតិ</label>
                      <input
                        type="text"
                        value={formProfile.nationality || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, nationality: e.target.value }))
                        }
                        placeholder="ខ្មែរ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ជនជាតិ</label>
                      <input
                        type="text"
                        value={formProfile.ethnicity || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, ethnicity: e.target.value }))
                        }
                        placeholder="ខ្មែរ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃចូលបម្រើការងារនៅសាលាបច្ចុប្បន្ន
                      </label>
                      <input
                        type="text"
                        value={formProfile.currentSchoolStartDate || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, currentSchoolStartDate: e.target.value }))
                        }
                        placeholder="ឧ. 01.10.2020"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                  </div>

                  {/* ទីកន្លែងកំណើត (ភូមិ / ឃុំ / ស្រុក / ខេត្ត) */}
                  <div className="bg-sky-50/50 border border-sky-200 rounded-xl p-3 space-y-2">
                    <div className="font-bold text-sky-950 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-sky-700" />
                      <span>ទីកន្លែងកំណើត (ភូមិ · ឃុំ · ស្រុក · ខេត្ត)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ភូមិ
                        </label>
                        <input
                          type="text"
                          value={formProfile.birthPlace?.village || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              birthPlace: { ...(p.birthPlace || emptyStructuredAddress()), village: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះភូមិ"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ឃុំ / សង្កាត់
                        </label>
                        <input
                          type="text"
                          value={formProfile.birthPlace?.commune || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              birthPlace: { ...(p.birthPlace || emptyStructuredAddress()), commune: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះឃុំ/សង្កាត់"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ស្រុក / ក្រុង / ខណ្ឌ
                        </label>
                        <input
                          type="text"
                          value={formProfile.birthPlace?.district || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              birthPlace: { ...(p.birthPlace || emptyStructuredAddress()), district: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះស្រុក/ក្រុង"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ខេត្ត / រាជធានី
                        </label>
                        <select
                          value={formProfile.birthPlace?.province || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              birthPlace: { ...(p.birthPlace || emptyStructuredAddress()), province: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value="">-- ជ្រើសរើសខេត្ត --</option>
                          {Array.from(
                            new Set([
                              ...CAMBODIA_PROVINCES,
                              ...(formProfile.birthPlace?.province ? [formProfile.birthPlace.province] : []),
                            ])
                          ).map((prov) => (
                            <option key={prov} value={prov}>
                              {prov}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ២. ព័ត៌មានវិជ្ជាជីវៈ កម្រិតវប្បធម៌ និងកាំប្រាក់ */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5 text-xs">
                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-2">
                    ២. ព័ត៌មានវិជ្ជាជីវៈ កម្រិតវប្បធម៌ និងកាំប្រាក់
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        តួនាទីភារកិច្ច
                      </label>
                      <select
                        disabled={!user.isAdmin}
                        value={formValues[7] || 'គ្រូបង្រៀន'}
                        onChange={(e) => handleFieldChange(7, e.target.value)}
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        {STAFF_DUTY_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ជាគ្រូកម្រិត (ប្រភេទក្របខ័ណ្ឌ)
                      </label>
                      <select
                        value={formProfile.teacherFramework || 'ក្របខ័ណ្ឌ'}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teacherFramework: e.target.value }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      >
                        {TEACHER_FRAMEWORKS.map((fw) => (
                          <option key={fw} value={fw}>
                            {fw}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ជាគ្រូកម្រិត (កម្រិតបង្រៀន)
                      </label>
                      <select
                        value={formProfile.teacherTier || 'ឧត្តមសិក្សា'}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teacherTier: e.target.value }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      >
                        {TEACHER_TIERS.map((tier) => (
                          <option key={tier} value={tier}>
                            {tier}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ឯកទេស</label>
                      <input
                        type="text"
                        value={formValues[6] || ''}
                        onChange={(e) => handleFieldChange(6, e.target.value)}
                        placeholder="ឧ. គណិតវិទ្យា, រូបវិទ្យា..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        កម្រិតវប្បធម៌ចុងក្រោយ
                      </label>
                      <select
                        value={formProfile.eduLevel || 'សញ្ញាបត្របរិញ្ញាបត្រ'}
                        onChange={(e) =>
                          updateProfileState((p) => ({
                            ...p,
                            eduLevel: e.target.value,
                            ...(e.target.value !== 'ផ្សេងៗ' ? { eduOther: '' } : {}),
                          }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      >
                        {EDU_LEVEL_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    {formProfile.eduLevel === 'ផ្សេងៗ' && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          បញ្ជាក់កម្រិតវប្បធម៌ផ្សេងៗ
                        </label>
                        <input
                          type="text"
                          value={formProfile.eduOther || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({ ...p, eduOther: e.target.value }))
                          }
                          placeholder="បញ្ចូលកម្រិតវប្បធម៌..."
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ឯកទេសមុខវិជ្ជានៃកម្រិតវប្បធម៌ចុងក្រោយ
                      </label>
                      <input
                        type="text"
                        value={formProfile.eduExamDate || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, eduExamDate: e.target.value }))
                        }
                        placeholder="ឧ. គ្រប់គ្រងអប់រំ, គីមីវិទ្យា..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃប្រឡងបញ្ចប់
                      </label>
                      <input
                        type="text"
                        value={formProfile.eduGradDate || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, eduGradDate: e.target.value }))
                        }
                        placeholder="ឧ. 23/06/2026"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        មុខវិជ្ជាបង្រៀនទី១
                      </label>
                      <input
                        type="text"
                        value={formProfile.teachingSubject1 || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teachingSubject1: e.target.value }))
                        }
                        placeholder="មុខវិជ្ជាបង្រៀនចម្បង..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        មុខវិជ្ជាបង្រៀនទី២
                      </label>
                      <input
                        type="text"
                        value={formProfile.teachingSubject2 || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teachingSubject2: e.target.value }))
                        }
                        placeholder="មុខវិជ្ជាបង្រៀនបន្ថែម..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្នាក់បង្រៀន (Link/GEIP)
                      </label>
                      <input
                        type="text"
                        value={formProfile.teachingClasses || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teachingClasses: e.target.value }))
                        }
                        placeholder="ឧ. 10A, 11B, 12C"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ម៉ោងបង្រៀន / សប្ដាហ៍
                      </label>
                      <input
                        type="text"
                        value={formProfile.teachingHoursPerWeek || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, teachingHoursPerWeek: e.target.value }))
                        }
                        placeholder="ឧ. ១៨ ម៉ោង"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        កម្រិតគរុកោសល្យ
                      </label>
                      <input
                        type="text"
                        value={formProfile.pedagogyLevel || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, pedagogyLevel: e.target.value }))
                        }
                        placeholder="ឧ. ១២+២, បរិញ្ញា+១"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        សាលា / វិទ្យាស្ថានគរុកោសល្យ
                      </label>
                      <input
                        type="text"
                        value={formProfile.pedagogySchool || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, pedagogySchool: e.target.value }))
                        }
                        placeholder="ឧ. វិទ្យាស្ថានជាតិអប់រំ (NIE)"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        គ្រឹះស្ថានសិក្សាបញ្ចប់
                      </label>
                      <input
                        type="text"
                        value={formProfile.graduatedSchool || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, graduatedSchool: e.target.value }))
                        }
                        placeholder="សាកលវិទ្យាល័យ / វិទ្យាល័យ..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខប្រកាសតាំងស៊ប់ / ផ្ទេរ
                      </label>
                      <input
                        type="text"
                        value={formProfile.prakasNo || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, prakasNo: e.target.value }))
                        }
                        placeholder="លេខប្រកាស"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃខែឆ្នាំប្រកាស
                      </label>
                      <input
                        type="text"
                        value={formProfile.prakasDate || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, prakasDate: e.target.value }))
                        }
                        placeholder="ថ្ងៃខែឆ្នាំប្រកាស"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ភាសាបរទេស
                      </label>
                      <input
                        type="text"
                        value={formProfile.foreignLanguages || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, foreignLanguages: e.target.value }))
                        }
                        placeholder="ឧ. អង់គ្លេស, បារាំង..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  {/* កម្រិតកាំប្រាក់ + ថ្ងៃខែឆ្នាំទទួលបាន */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        កម្រិតកាំប្រាក់ (ក្របខ័ណ្ឌ)
                      </label>
                      <select
                        value={formProfile.salaryGroup || 'មិនមាន'}
                        onChange={(e) =>
                          updateProfileState((p) => ({
                            ...p,
                            salaryGroup: e.target.value,
                            ...(e.target.value === 'មិនមាន' ? { salarySubTier: '', salaryStep: '១' } : {}),
                          }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                      >
                        {SALARY_GROUP_OPTIONS.map((grp) => (
                          <option key={grp} value={grp}>
                            {grp}
                          </option>
                        ))}
                      </select>
                    </div>
                    {formProfile.salaryGroup && formProfile.salaryGroup !== 'មិនមាន' && (
                      <>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            ថ្នាក់ (បើមាន)
                          </label>
                          <select
                            value={formProfile.salarySubTier || ''}
                            onChange={(e) =>
                              updateProfileState((p) => ({ ...p, salarySubTier: e.target.value }))
                            }
                            className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                          >
                            <option value="">-- គ្មាន --</option>
                            {SALARY_SUB_TIER_OPTIONS.filter(Boolean).map((st) => (
                              <option key={st} value={st}>
                                ថ្នាក់ {st}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            កាំទី (១–១០)
                          </label>
                          <select
                            value={formProfile.salaryStep || '១'}
                            onChange={(e) =>
                              updateProfileState((p) => ({ ...p, salaryStep: e.target.value }))
                            }
                            className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                          >
                            {SALARY_STEP_OPTIONS.map((step) => (
                              <option key={step} value={step}>
                                {step}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ថ្ងៃខែឆ្នាំទទួលបានកាំប្រាក់
                      </label>
                      <input
                        type="text"
                        value={formProfile.salaryGradeDate || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, salaryGradeDate: e.target.value }))
                        }
                        placeholder="ឧ. 13 មេសា 2026"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  {/* ជាគ្រូបន្ទុកថ្នាក់ */}
                  <div className="bg-indigo-50/40 border border-indigo-200 rounded-xl p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ជាគ្រូបន្ទុកថ្នាក់ (កម្រិតថ្នាក់)
                      </label>
                      <select
                        disabled={!user.isAdmin}
                        value={formProfile.homeroomGrade || 'មិនមាន'}
                        onChange={(e) =>
                          updateProfileState((p) => ({
                            ...p,
                            homeroomGrade: e.target.value,
                            homeroomSection: e.target.value === 'មិនមាន' ? 'A' : p.homeroomSection || 'A',
                          }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="មិនមាន">មិនមាន</option>
                        {HOMEROOM_GRADES.map((g) => (
                          <option key={g} value={g}>
                            ថ្នាក់ទី {toKhmerNum(g)} ({g})
                          </option>
                        ))}
                      </select>
                    </div>
                    {formProfile.homeroomGrade && formProfile.homeroomGrade !== 'មិនមាន' && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          បន្ទប់ / អក្សរ (A–H)
                        </label>
                        <select
                          disabled={!user.isAdmin}
                          value={formProfile.homeroomSection || 'A'}
                          onChange={(e) =>
                            updateProfileState((p) => ({ ...p, homeroomSection: e.target.value }))
                          }
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          {HOMEROOM_SECTIONS.map((sec) => (
                            <option key={sec} value={sec}>
                              {sec}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ក្រុមបច្ចេកទេស (Q)
                      </label>
                      <input
                        type="text"
                        value={formValues[16] || ''}
                        onChange={(e) => handleFieldChange(16, e.target.value)}
                        placeholder="ឧ. ក្រុមគណិតវិទ្យា"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                  </div>

                  {/* តួនាទីបន្ថែម */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        តួនាទីបន្ថែម (ជ្រើសរើសបានច្រើន)
                      </span>
                      {user.isAdmin && (formProfile.additionalRoles || []).length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateProfileState((p) => ({
                              ...p,
                              additionalRoles: [],
                              additionalRoleOther: '',
                            }))
                          }
                          className="text-[11px] font-semibold text-slate-600 hover:text-red-700 underline"
                        >
                          សម្អាត (មិនមាន)
                        </button>
                      )}
                    </div>
                    {!user.isAdmin && (
                      <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        មានតែអ្នកគ្រប់គ្រង (Admin) ប៉ុណ្ណោះដែលអាចកំណត់ ឬកែប្រែតួនាទីបន្ថែម និងសិទ្ធិប្រើប្រាស់មុខងារបាន។
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                      {dynamicAdditionalRoleOptions.map((roleOpt) => {
                        const checked = (formProfile.additionalRoles || []).includes(roleOpt);
                        const grantedFeatures = rolePermissionsMap[roleOpt] || [];
                        return (
                          <label
                            key={roleOpt}
                            className={`flex items-start gap-2 px-2.5 py-1.5 rounded-lg border transition-colors ${
                              user.isAdmin ? 'cursor-pointer' : 'cursor-not-allowed opacity-85'
                            } ${
                              checked
                                ? 'bg-indigo-50 border-indigo-300 text-indigo-950 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!user.isAdmin}
                              onChange={(e) => {
                                if (!user.isAdmin) return;
                                const isChecked = e.target.checked;
                                updateProfileState((p) => {
                                  const curr = p.additionalRoles || [];
                                  const next = isChecked
                                    ? Array.from(new Set([...curr, roleOpt]))
                                    : curr.filter((r) => r !== roleOpt);
                                  return {
                                    ...p,
                                    additionalRoles: next,
                                    ...(roleOpt === 'ផ្សេងៗ' && !isChecked
                                      ? { additionalRoleOther: '' }
                                      : {}),
                                  };
                                });
                              }}
                              className="mt-0.5 rounded border-slate-300 text-indigo-700 focus:ring-indigo-500"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="text-[11px] leading-snug block">{roleOpt}</span>
                              {grantedFeatures.length > 0 && (
                                <span className="text-[10px] text-emerald-700 font-medium block truncate mt-0.5">
                                  មុខងារ៖ {grantedFeatures.map((fid) => getFeatureLabelById(fid)).join(', ')}
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {user.isAdmin && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <input
                          type="text"
                          value={newRoleDraft}
                          onChange={(e) => setNewRoleDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddInlineCustomRole();
                            }
                          }}
                          placeholder="បន្ថែមឈ្មោះតួនាទីថ្មី (ឧ. ទទួលបន្ទុក...)"
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                        />
                        <button
                          type="button"
                          disabled={addingCustomRole || !newRoleDraft.trim()}
                          onClick={handleAddInlineCustomRole}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{addingCustomRole ? 'កំពុងបន្ថែម...' : 'បន្ថែមតួនាទីថ្មី'}</span>
                        </button>
                      </div>
                    )}

                    {(formProfile.additionalRoles || []).includes('ផ្សេងៗ') && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          បំពេញតួនាទីបន្ថែមផ្សេងៗ
                        </label>
                        <input
                          type="text"
                          disabled={!user.isAdmin}
                          value={formProfile.additionalRoleOther || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({ ...p, additionalRoleOther: e.target.value }))
                          }
                          placeholder="បញ្ចូលតួនាទីបន្ថែមផ្សេងៗ..."
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    )}

                    {(() => {
                      const unlockedTabs = resolveAllowedTabsForRoles(
                        formProfile.additionalRoles,
                        settings,
                        formProfile.additionalRoleOther
                      );
                      if (unlockedTabs.length === 0) return null;
                      return (
                        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 space-y-1">
                          <div className="text-[11px] font-bold text-emerald-900">
                            មុខងារពិសេសដែលគណនីនេះនឹងបង្ហាញតាមតួនាទីបន្ថែម ({toKhmerNum(unlockedTabs.length)})៖
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {unlockedTabs.map((tid) => (
                              <span
                                key={tid}
                                className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-emerald-800 text-[10px] font-bold"
                              >
                                {getFeatureLabelById(tid)}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* ៣. ទីលំនៅបច្ចុប្បន្ន និងព័ត៌មានទំនាក់ទំនង */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-2">
                    ៣. ទីលំនៅបច្ចុប្បន្ន និងព័ត៌មានទំនាក់ទំនង
                  </div>

                  {/* ទីលំនៅបច្ចុប្បន្ន (ភូមិ / ឃុំ / ស្រុក / ខេត្ត) */}
                  <div className="bg-emerald-50/40 border border-emerald-200 rounded-xl p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                        <span>ទីលំនៅបច្ចុប្បន្ន (ភូមិ · ឃុំ · ស្រុក · ខេត្ត)</span>
                      </span>
                      {hasAnyAddressPart(formProfile.birthPlace) && (
                        <button
                          type="button"
                          onClick={() =>
                            updateProfileState((p) => ({
                              ...p,
                              currentAddress: { ...(p.birthPlace || emptyStructuredAddress()) },
                            }))
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-[11px] font-semibold text-emerald-900"
                        >
                          <Copy className="w-3 h-3" />
                          <span>ដូចទីកន្លែងកំណើត</span>
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ភូមិ
                        </label>
                        <input
                          type="text"
                          value={formProfile.currentAddress?.village || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              currentAddress: { ...(p.currentAddress || emptyStructuredAddress()), village: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះភូមិ"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ឃុំ / សង្កាត់
                        </label>
                        <input
                          type="text"
                          value={formProfile.currentAddress?.commune || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              currentAddress: { ...(p.currentAddress || emptyStructuredAddress()), commune: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះឃុំ/សង្កាត់"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ស្រុក / ក្រុង / ខណ្ឌ
                        </label>
                        <input
                          type="text"
                          value={formProfile.currentAddress?.district || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              currentAddress: { ...(p.currentAddress || emptyStructuredAddress()), district: e.target.value },
                            }))
                          }
                          placeholder="បញ្ចូលឈ្មោះស្រុក/ក្រុង"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ខេត្ត / រាជធានី
                        </label>
                        <select
                          value={formProfile.currentAddress?.province || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({
                              ...p,
                              currentAddress: { ...(p.currentAddress || emptyStructuredAddress()), province: e.target.value },
                            }))
                          }
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                        >
                          <option value="">-- ជ្រើសរើសខេត្ត --</option>
                          {Array.from(
                            new Set([
                              ...CAMBODIA_PROVINCES,
                              ...(formProfile.currentAddress?.province
                                ? [formProfile.currentAddress.province]
                                : []),
                            ])
                          ).map((prov) => (
                            <option key={prov} value={prov}>
                              {prov}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខទូរស័ព្ទ
                      </label>
                      <input
                        type="text"
                        value={formValues[8] || ''}
                        onChange={(e) => handleFieldChange(8, e.target.value)}
                        placeholder="0xx xxx xxx"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        អ៊ីម៉ែលដែលប្រើប្រាស់ប្រចាំថ្ងៃ
                      </label>
                      <input
                        type="email"
                        value={formValues[14] || ''}
                        onChange={(e) => handleFieldChange(14, e.target.value)}
                        placeholder="example@moeys.gov.kh"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខអត្តសញ្ញាណប័ណ្ណ
                      </label>
                      <input
                        type="text"
                        value={formValues[10] || ''}
                        onChange={(e) => handleFieldChange(10, e.target.value)}
                        placeholder="លេខអត្តសញ្ញាណប័ណ្ណ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខ Telegram / ទូរស័ព្ទទី២
                      </label>
                      <input
                        type="text"
                        value={formProfile.telegramPhone || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, telegramPhone: e.target.value }))
                        }
                        placeholder="0xx xxx xxx"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                  </div>
                </div>

                {/* ៤. គណនីធនាគារ ប័ណ្ណ ប.ស.ស និងស្ថានភាពការងារ */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-2">
                    ៤. គណនីធនាគារ ប័ណ្ណ ប.ស.ស និងស្ថានភាពការងារ
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខគណនីធនាគារ៖ ប្រាក់បៀវត្ស
                      </label>
                      <input
                        type="text"
                        value={formValues[20] || ''}
                        onChange={(e) => handleFieldChange(20, e.target.value)}
                        placeholder="លេខគណនីធនាគារ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ឈ្មោះធនាគារ
                      </label>
                      <input
                        type="text"
                        value={formValues[21] || ''}
                        onChange={(e) => handleFieldChange(21, e.target.value)}
                        placeholder="ឧ. ACLEDA, ABA..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខប័ណ្ណបសស
                      </label>
                      <input
                        type="text"
                        value={formProfile.nssfCardNo || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, nssfCardNo: e.target.value }))
                        }
                        placeholder="លេខប័ណ្ណ ប.ស.ស"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        លេខប័ណ្ណសបសខ
                      </label>
                      <input
                        type="text"
                        value={formProfile.csNssfCardNo || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, csNssfCardNo: e.target.value }))
                        }
                        placeholder="លេខប័ណ្ណ ស.ប.ស.ខ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ស្ថានភាព
                      </label>
                      <select
                        value={formProfile.workStatus || 'កំពុងបម្រើការងារ'}
                        onChange={(e) =>
                          updateProfileState((p) => ({
                            ...p,
                            workStatus: e.target.value,
                            ...(e.target.value !== 'ទៅបម្រើការងារកន្លែងផ្សេង' &&
                            e.target.value !== 'ទៅរៀនបន្ដ'
                              ? { workStatusDetail: '' }
                              : {}),
                          }))
                        }
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-semibold"
                      >
                        {WORK_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    {(formProfile.workStatus === 'ទៅបម្រើការងារកន្លែងផ្សេង' ||
                      formProfile.workStatus === 'ទៅរៀនបន្ដ') && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {formProfile.workStatus === 'ទៅរៀនបន្ដ'
                            ? 'នៅ (ឈ្មោះសាលា/ជំនាញ)'
                            : 'បញ្ជាក់កន្លែងផ្សេង'}
                        </label>
                        <input
                          type="text"
                          value={formProfile.workStatusDetail || ''}
                          onChange={(e) =>
                            updateProfileState((p) => ({ ...p, workStatusDetail: e.target.value }))
                          }
                          placeholder={
                            formProfile.workStatus === 'ទៅរៀនបន្ដ'
                              ? 'នៅ...'
                              : 'បញ្ជាក់ឈ្មោះអង្គភាព/សាលាថ្មី...'
                          }
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    )}
                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block font-semibold text-slate-700 mb-1">ផ្សេងៗ</label>
                      <input
                        type="text"
                        value={formProfile.otherNote || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, otherNote: e.target.value }))
                        }
                        placeholder="ប្រកាស ឬកំណត់សម្គាល់ផ្សេងៗ..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ស្ថានភាពគ្រួសារ (L)
                      </label>
                      <input
                        type="text"
                        value={formValues[11] || ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          handleFieldChange(11, v);
                          updateProfileState((p) => ({ ...p, familyStatus: v }));
                        }}
                        placeholder="ឧ. រៀបការរួច, នៅលីវ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ឈ្មោះប្ដី / ប្រពន្ធ
                      </label>
                      <input
                        type="text"
                        value={formProfile.spouseName || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, spouseName: e.target.value }))
                        }
                        placeholder="ឈ្មោះសហព័ន្ធ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        មុខរបរប្ដី / ប្រពន្ធ
                      </label>
                      <input
                        type="text"
                        value={formProfile.spouseJob || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, spouseJob: e.target.value }))
                        }
                        placeholder="មុខរបរសហព័ន្ធ"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ចំនួនកូន
                      </label>
                      <input
                        type="text"
                        value={formProfile.childrenCount || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, childrenCount: e.target.value }))
                        }
                        placeholder="ឧ. ២"
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        វគ្គបណ្ដុះបណ្ដាលបន្ថែម
                      </label>
                      <input
                        type="text"
                        value={formProfile.trainingCourses || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, trainingCourses: e.target.value }))
                        }
                        placeholder="វគ្គសុក្រឹតការ / វគ្គខ្លី..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        ប័ណ្ណសរសើរ / មេដាយ
                      </label>
                      <input
                        type="text"
                        value={formProfile.honorsAwards || ''}
                        onChange={(e) =>
                          updateProfileState((p) => ({ ...p, honorsAwards: e.target.value }))
                        }
                        placeholder="ប័ណ្ណសរសើរ ឬគ្រឿងឥស្សរិយយស..."
                        className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white"
                      />
                    </div>
                    {user.isAdmin && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          លេខសម្ងាត់គណនី (N)
                        </label>
                        <input
                          type="text"
                          value={formValues[13] || ''}
                          onChange={(e) => handleFieldChange(13, e.target.value)}
                          placeholder="លេខសម្ងាត់ចូលប្រព័ន្ធ"
                          className="w-full px-2.5 py-2 min-h-[38px] rounded-lg border border-slate-300 bg-white font-mono-num"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Signature (AA) */}
                <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-slate-800">ហត្ថលេខាឌីជីថល (ជួរឈរ AA)</div>
                      <p className="text-[11px] text-slate-500">
                        ប្រើប្រាស់លើទម្រង់ច្បាប់ ស្វ័យវាយតម្លៃ ៨៩ សូចនាករ និងរបាយការណ៍ PDF
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {formValues[26] && (
                        <img
                          src={formValues[26]}
                          alt="ហត្ថលេខាបុគ្គលិក"
                          referrerPolicy="no-referrer"
                          className="h-12 max-w-[140px] object-contain border border-slate-200 rounded-lg p-1 bg-slate-50"
                        />
                      )}
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 cursor-pointer font-semibold no-print whitespace-nowrap shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>បញ្ចូលរូបហត្ថលេខា</span>
                        <input type="file" accept="image/*" onChange={handleSignatureUpload} className="hidden" />
                      </label>
                      {formValues[26] && (
                        <button
                          type="button"
                          onClick={() => handleFieldChange(26, '')}
                          className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[38px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold no-print whitespace-nowrap shrink-0"
                          title="លុបហត្ថលេខា"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>លុប</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-slate-100 no-print">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="url"
                        value={sigLinkUrl}
                        onChange={(e) => setSigLinkUrl(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleFetchSignatureFromLink();
                          }
                        }}
                        placeholder="ដាក់ Link រូបហត្ថលេខា (Google Drive, Dropbox ឬ Link រូបភាព PNG/JPG)..."
                        className="w-full pl-8 pr-3 py-2 min-h-[38px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs text-slate-900"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleFetchSignatureFromLink}
                      disabled={fetchingSigLink || !sigLinkUrl.trim()}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${fetchingSigLink ? 'animate-spin' : ''}`} />
                      <span>{fetchingSigLink ? 'កំពុងទាញ...' : 'ទាញហត្ថលេខាពី Link'}</span>
                    </button>
                  </div>
                </div>

                {/* Print-Only Khmer Lunar Date Footer */}
                <div className="hidden print:flex justify-end pt-3 pr-4 text-[11px] leading-relaxed text-slate-900">
                  <div className="text-center min-w-[240px] space-y-0.5">
                    <div>{officialDtFmt.lunarLine}</div>
                    <div>{officialDtFmt.solarLine}</div>
                    <div className="font-bold mt-1">នាយកសាលា</div>
                  </div>
                </div>
              </form>
            )}
          </>
        )}
        </>
        )}
      </section>
      )}

      {/* ================= VIEW STAFF DETAIL MODAL ================= */}
      {viewingRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setViewingRecord(null)}
        >
          <div
            className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-3 min-w-0">
                <StaffAvatar
                  photoUrl={viewingRecord.photoUrl}
                  name={viewingRecord.nameKh}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="font-muol text-sm text-slate-900 truncate">
                    ព័ត៌មានលម្អិត៖ {viewingRecord.nameKh}
                  </h3>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 tabular-nums">
                    <span className="font-mono-num">{viewingRecord.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{viewingRecord.values[7] || 'បុគ្គលិក'}</span>
                    {viewingRecord.values[6] && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{viewingRecord.values[6]}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <ExportActionBar
                  printRef={detailPrintRef}
                  fileName={`ព័ត៌មានបុគ្គលិក_${viewingRecord.nameKh}`}
                  orientation="portrait"
                  shareTitle={`ព័ត៌មានបុគ្គលិក — ${viewingRecord.nameKh}`}
                  shareText={`${viewingRecord.id} • ${viewingRecord.values[7] || ''}`}
                  compact
                />
                <button
                  type="button"
                  onClick={() => setViewingRecord(null)}
                  aria-label="បិទផ្ទាំងព័ត៌មាន"
                  className="p-2 min-h-[38px] min-w-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Printable Body */}
            <div className="overflow-y-auto p-4 md:p-5 space-y-4">
              <div ref={detailPrintRef} className="bg-white space-y-4 p-1">
                <div className="hidden print:block text-center pb-2 border-b border-slate-300 space-y-0.5">
                  <div className="font-muol text-xs text-slate-900">
                    ព្រះរាជាណាចក្រកម្ពុជា — ជាតិ សាសនា ព្រះមហាក្សត្រ
                  </div>
                  <div className="font-muol text-xs text-slate-800">
                    {orgInfo?.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
                  </div>
                  <div className="font-bold text-xs text-slate-900 pt-1">
                    ព័ត៌មានលម្អិតបុគ្គលិក (INFOR)
                  </div>
                </div>

                {(() => {
                  const prof = hydrateStaffProfile(viewingRecord);
                  const v = padInforValues(viewingRecord.values);
                  const rolesStr = [
                    ...(prof.additionalRoles || []).filter((r) => r !== 'ផ្សេងៗ'),
                    prof.additionalRoleOther || '',
                  ]
                    .filter(Boolean)
                    .join(', ');
                  const detailItems: Array<{ label: string; val: string; mono?: boolean }> = [
                    { label: 'អត្តលេខមន្ដ្រីរាជការ', val: v[0] || '-', mono: true },
                    { label: 'លេខកូដ GEIP / HRMIS', val: [prof.geipId, prof.civilServiceId].filter(Boolean).join(' · ') || '-', mono: true },
                    { label: 'គោត្តនាម-នាម', val: [prof.honorific, v[1]].filter(Boolean).join(' ') || '-' },
                    { label: 'អក្សរឡាតាំង', val: v[2] || '-' },
                    { label: 'ភេទ', val: v[3] || '-' },
                    { label: 'សញ្ជាតិ / ជនជាតិ', val: [prof.nationality, prof.ethnicity].filter(Boolean).join(' · ') || '-' },
                    { label: 'ថ្ងៃខែឆ្នាំកំណើត', val: v[4] || '-', mono: true },
                    { label: 'ទីកន្លែងកំណើត', val: formatCambodiaAddress(prof.birthPlace) || v[23] || '-' },
                    { label: 'ថ្ងៃខែឆ្នាំចូលបម្រើការងារ', val: v[9] || '-', mono: true },
                    { label: 'ថ្ងៃចូលសាលាបច្ចុប្បន្ន', val: prof.currentSchoolStartDate || '-', mono: true },
                    { label: 'តួនាទីភារកិច្ច', val: v[7] || '-' },
                    {
                      label: 'ជាគ្រូកម្រិត',
                      val: `${prof.teacherFramework || 'ក្របខ័ណ្ឌ'} · ${prof.teacherTier || 'ឧត្តមសិក្សា'}`,
                    },
                    {
                      label: 'ឯកទេស / មុខវិជ្ជាបង្រៀន',
                      val: [v[6], prof.teachingSubject1, prof.teachingSubject2].filter(Boolean).join(' · ') || '-',
                    },
                    {
                      label: 'ថ្នាក់បង្រៀន / ម៉ោងបង្រៀន',
                      val: [prof.teachingClasses, prof.teachingHoursPerWeek].filter(Boolean).join(' · ') || '-',
                    },
                    {
                      label: 'កម្រិតវប្បធម៌ចុងក្រោយ',
                      val:
                        prof.eduLevel === 'ផ្សេងៗ'
                          ? prof.eduOther || 'ផ្សេងៗ'
                          : prof.eduLevel || v[18] || '-',
                    },
                    { label: 'ឯកទេសកម្រិតវប្បធម៌ចុងក្រោយ / ថ្ងៃប្រឡងបញ្ចប់', val: v[22] || '-' },
                    {
                      label: 'គរុកោសល្យ / គ្រឹះស្ថានបញ្ចប់',
                      val: [prof.pedagogyLevel, prof.pedagogySchool, prof.graduatedSchool].filter(Boolean).join(' · ') || '-',
                    },
                    {
                      label: 'កម្រិតកាំប្រាក់',
                      val:
                        prof.salaryGroup && prof.salaryGroup !== 'មិនមាន'
                          ? `${formatSalaryGrade(prof.salaryGroup, prof.salarySubTier || '', prof.salaryStep || '១')}${
                              prof.salaryGradeDate ? ` (${prof.salaryGradeDate})` : ''
                            }`
                          : 'មិនមាន',
                    },
                    {
                      label: 'លេខ និងថ្ងៃប្រកាស',
                      val: [prof.prakasNo, prof.prakasDate].filter(Boolean).join(' · ') || '-',
                      mono: true,
                    },
                    { label: 'តួនាទីបន្ថែម', val: rolesStr || 'មិនមាន' },
                    {
                      label: 'ជាគ្រូបន្ទុកថ្នាក់',
                      val:
                        prof.homeroomGrade && prof.homeroomGrade !== 'មិនមាន'
                          ? `${prof.homeroomGrade}${prof.homeroomSection || 'A'}`
                          : 'មិនមាន',
                    },
                    {
                      label: 'ទីលំនៅបច្ចុប្បន្ន',
                      val: formatCambodiaAddress(prof.currentAddress) || v[12] || '-',
                    },
                    {
                      label: 'លេខទូរស័ព្ទ / Telegram',
                      val: [v[8], prof.telegramPhone].filter(Boolean).join(' · ') || '-',
                      mono: true,
                    },
                    { label: 'អ៊ីម៉ែលដែលប្រើប្រាស់ប្រចាំថ្ងៃ', val: v[14] || '-' },
                    { label: 'លេខអត្តសញ្ញាណប័ណ្ណ', val: v[10] || '-', mono: true },
                    {
                      label: 'ស្ថានភាពគ្រួសារ / សហព័ន្ធ / កូន',
                      val:
                        [
                          prof.familyStatus || v[11],
                          prof.spouseName,
                          prof.spouseJob,
                          prof.childrenCount ? `កូន ${prof.childrenCount}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || '-',
                    },
                    {
                      label: 'លេខគណនីធនាគារ៖ប្រាក់បៀវត្ស',
                      val: v[20] ? `${v[20]}${v[21] ? ` (${v[21]})` : ''}` : '-',
                      mono: true,
                    },
                    { label: 'លេខប័ណ្ណបសស', val: prof.nssfCardNo || '-', mono: true },
                    { label: 'លេខប័ណ្ណសបសខ', val: prof.csNssfCardNo || '-', mono: true },
                    { label: 'ភាសាបរទេស', val: prof.foreignLanguages || '-' },
                    { label: 'វគ្គបណ្ដុះបណ្ដាល', val: prof.trainingCourses || '-' },
                    { label: 'ប័ណ្ណសរសើរ / មេដាយ', val: prof.honorsAwards || '-' },
                    { label: 'ស្ថានភាព', val: v[24] || 'កំពុងបម្រើការងារ' },
                    { label: 'ផ្សេងៗ', val: prof.otherNote || '-' },
                  ];
                  return (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                        {detailItems.map((item) => (
                          <div
                            key={item.label}
                            className="flex items-baseline justify-between gap-3 py-1.5 border-b border-slate-100"
                          >
                            <span className="text-slate-500 shrink-0">{item.label}</span>
                            <span
                              className={`font-semibold text-slate-900 text-right break-words ${
                                item.mono ? 'font-mono-num' : ''
                              }`}
                            >
                              {item.val}
                            </span>
                          </div>
                        ))}
                      </div>

                      {Array.isArray(prof.linkFields) && prof.linkFields.length > 0 && (
                        <div className="pt-2 space-y-2 text-xs">
                          <div className="font-bold text-indigo-950 border-b border-indigo-200 pb-1">
                            ទិន្នន័យគ្រប់ជួរឈរដែលទាញបានពី Link ({toKhmerNum(prof.linkFields.length)} ជួរឈរ)
                          </div>
                          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                            {prof.linkFields.map((lf, idx) => (
                              <div
                                key={`${lf.label}-${idx}`}
                                className="grid grid-cols-12 gap-2 px-3 py-1.5 odd:bg-slate-50/60"
                              >
                                <div className="col-span-5 text-slate-600 font-medium break-words">
                                  {lf.label}
                                </div>
                                <div className="col-span-7 text-slate-900 font-semibold break-words">
                                  {lf.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {viewingRecord.values[26] && (
                  <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-200 text-xs">
                    <span className="font-semibold text-slate-700">ហត្ថលេខាឌីជីថល (AA)</span>
                    <img
                      src={viewingRecord.values[26]}
                      alt="ហត្ថលេខា"
                      referrerPolicy="no-referrer"
                      className="h-14 max-w-[160px] object-contain border border-slate-200 rounded-lg p-1 bg-slate-50"
                    />
                  </div>
                )}

                <div className="hidden print:flex justify-end pt-4 pr-2 text-[11px] leading-relaxed text-slate-900">
                  <div className="text-center min-w-[240px] space-y-0.5">
                    <div>{officialDtFmt.lunarLine}</div>
                    <div>{officialDtFmt.solarLine}</div>
                    <div className="font-bold mt-1">នាយកសាលា</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-slate-200 bg-slate-50">
              <div>
                {user.isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleDelete(viewingRecord)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>លុបបុគ្គលិក</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBadgeModalRecord(viewingRecord)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  <IdCard className="w-3.5 h-3.5" />
                  <span>កាតបុគ្គលិក (QR)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCameraTarget({ mode: 'record', record: viewingRecord })}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>ថតរូបប្រវត្តិរូប</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingRecord(null)}
                  className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap"
                >
                  បិទ
                </button>
                <button
                  type="button"
                  onClick={() => openEditorForRecord(viewingRecord)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>ចូលកែប្រែទិន្នន័យ</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= LIVE CAMERA PROFILE PICTURE MODAL ================= */}
      <CameraProfileModal
        open={cameraTarget !== null}
        staffName={
          cameraTarget?.mode === 'record'
            ? cameraTarget.record.nameKh
            : formValues[1] || user.nameKh
        }
        currentPhotoUrl={
          cameraTarget?.mode === 'record' ? cameraTarget.record.photoUrl : formPhotoUrl
        }
        subjectType="staff"
        subjectGender={
          cameraTarget?.mode === 'record' ? cameraTarget.record.values?.[3] : formValues[3]
        }
        saving={savingPhoto}
        onClose={() => {
          if (!savingPhoto) setCameraTarget(null);
        }}
        onSavePhoto={handleCameraPhotoConfirmed}
      />

      {/* ================= STAFF ID CARD + QR MODALS ================= */}
      <SingleStaffBadgeModal
        staff={badgeModalRecord}
        orgInfo={
          orgInfo || {
            province: 'ខេត្តសៀមរាប',
            parentOrg: 'ការិយាល័យអប់រំ យុវជន និងកីឡា',
            district: 'ស្រុកវ៉ារិន',
            orgName: 'វិទ្យាល័យ ស្រែណូយ',
            placeShort: 'ស្រែណូយ',
          }
        }
        onClose={() => setBadgeModalRecord(null)}
      />
      <BatchStaffBadgesModal
        open={batchBadgesOpen}
        records={records}
        orgInfo={
          orgInfo || {
            province: 'ខេត្តសៀមរាប',
            parentOrg: 'ការិយាល័យអប់រំ យុវជន និងកីឡា',
            district: 'ស្រុកវ៉ារិន',
            orgName: 'វិទ្យាល័យ ស្រែណូយ',
            placeShort: 'ស្រែណូយ',
          }
        }
        onClose={() => setBatchBadgesOpen(false)}
      />
    </div>
  );
}
