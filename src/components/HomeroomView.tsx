import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  Save,
  X,
  Search,
  Upload,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  BarChart3,
  ArrowLeft,
  Table2,
  ArrowUpDown,
  ArrowUpNarrowWide,
  ArrowDownWideNarrow,
  QrCode,
  MapPin,
  Copy,
  Award,
  BookOpen,
  CalendarCheck,
  Camera,
  FileBarChart2,
  Package,
  ClipboardCheck,
  HeartPulse,
  BookOpenCheck,
  Link2,
  RefreshCw,
  Unlink,
  CheckCircle2,
  AlertCircle,
  Download,
  Eye,
} from 'lucide-react';
import type {
  ExamLiveSheetConfig,
  HomeroomExamSheet,
  HomeroomSemesterConfig,
  OrgInfo,
  StudentDailyAttendanceRecord,
  StudentHealthProfile,
  StudentLiveSheetConfig,
  StudentMonthlyEntry,
  StudentProfile,
  StudentRecord,
  StructuredAddress,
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
import {
  exportObjectsToExcel,
  exportTableToExcel,
  matrixToTsv,
  readExcelFileToMatrix,
} from '../utils/export';
import {
  HM_FAM_TYPES,
  HM_GRADES,
  KH_MONTHS,
  getKhmerFormattedDates,
  isFemStr,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import {
  DEFAULT_ACADEMIC_YEAR,
  SCHOLARSHIP_PRESET_TYPES,
  getStudentScholarshipLabel,
  type AcademicYear,
} from '../utils/academicYear';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { BatchStudentBadgesPanel, SingleStudentBadgeModal } from './StudentBadgeModal';
import { ScholarshipView } from './ScholarshipView';
import { HomeroomExamSection } from './HomeroomExamSection';
import { HomeroomReportsSection } from './HomeroomReportsSection';
import { HomeroomAttendanceSection } from './HomeroomAttendanceSection';
import { CameraProfileModal } from './CameraProfileModal';
import { HomeroomDisciplineAndCertsPanel } from './StudentDisciplineCertModal';
import { HomeroomStudentCouncilSection } from './HomeroomStudentCouncilSection';
import { HomeroomInventorySection } from './HomeroomInventorySection';
import { HomeroomTextbookSection } from './HomeroomTextbookSection';
import {
  BLOOD_TYPES,
  DENTAL_OPTIONS,
  HEARING_OPTIONS,
  HomeroomHealthSection,
  IRON_FOLIC_OPTIONS,
  NUTRITION_OPTIONS,
  VACCINE_OPTIONS,
  computeBmiAndNutrition,
} from './HomeroomHealthSection';
import { HomeroomLessonProgressSection } from './HomeroomLessonProgressSection';
import { TeacherInspectionRecordsPanel } from './TeacherInspectionRecordsPanel';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface HomeroomViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  activeAcademicYear?: AcademicYear;
  onDataChanged?: () => void;
  onPreviewStudentPortal?: (studentCode: string) => void;
  onOpenScholarship?: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type HomeroomMainSection =
  | 'studentInfo'
  | 'exams'
  | 'reports'
  | 'attendance'
  | 'scholarship'
  | 'discipline'
  | 'council'
  | 'inventory'
  | 'textbooks'
  | 'health'
  | 'lessonProgress'
  | 'inspection';

type HomeroomSubTab =
  | 'students'
  | 'badges'
  | 'age'
  | 'ageSummary'
  | 'vuln'
  | 'family'
  | 'special'
  | 'monthly'
  | 'gradeSummary'
  | 'scholarship';

function makeMonthlyKey(className: string, studentName: string, month: string | number): string {
  return `${String(className || '').trim().toUpperCase()}|${String(studentName || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()}|${String(month || '').trim()}`;
}

const STUDENT_STATUSES = [
  'សិស្សថ្មី',
  'សិស្សឡើងថ្នាក់',
  'សិស្សផ្ទេរចូល',
  'សិស្សផ្ទេរចេញ',
  'សិស្សចូលរៀនឡើងវិញ',
  'សិស្សត្រួតថ្នាក់',
  'សិស្សបោះបង់',
] as const;
type StudentStatusKey = (typeof STUDENT_STATUSES)[number];
const STUDENT_STATUS_SHORT: Record<StudentStatusKey, string> = {
  សិស្សថ្មី: 'សិស្សថ្មី',
  សិស្សឡើងថ្នាក់: 'សិស្សឡើងថ្នាក់',
  សិស្សផ្ទេរចូល: 'សិស្សផ្ទេរចូល',
  សិស្សផ្ទេរចេញ: 'សិស្សផ្ទេរចេញ',
  សិស្សចូលរៀនឡើងវិញ: 'សិស្សចូលរៀនឡើងវិញ',
  សិស្សត្រួតថ្នាក់: 'សិស្សត្រួតថ្នាក់',
  សិស្សបោះបង់: 'សិស្សបោះបង់',
};

function normalizeStudentStatus(raw?: string): StudentStatusKey {
  const v = String(raw || '').replace(/[\s\u200B-\u200D\uFEFF]+/g, '').trim();
  if (!v) return 'សិស្សឡើងថ្នាក់';
  if (v.includes('ផ្ទេរចេញ') || v.includes('ផ្លាស់ចេញ') || v.includes('ដូរចេញ')) return 'សិស្សផ្ទេរចេញ';
  if (v.includes('បោះបង់') || v.includes('ឈប់រៀន') || v.includes('លាឈប់')) return 'សិស្សបោះបង់';
  if (v.includes('ផ្ទេរចូល') || v.includes('ផ្លាស់ចូល') || v.includes('ដូរចូល')) return 'សិស្សផ្ទេរចូល';
  if (v.includes('ចូលរៀនឡើងវិញ') || v.includes('រៀនឡើងវិញ') || v.includes('ឡើងវិញ')) return 'សិស្សចូលរៀនឡើងវិញ';
  if (v.includes('ត្រួតថ្នាក់') || v.includes('ត្រួត')) return 'សិស្សត្រួតថ្នាក់';
  if (v.includes('សិស្សថ្មី') || v.includes('ចូលថ្មី') || v === 'ថ្មី') return 'សិស្សថ្មី';
  return 'សិស្សឡើងថ្នាក់';
}

const STUDENT_CLASS_TRACKS = ['មិនមាន', 'ថ្នាក់សង្គម', 'ថ្នាក់វិទ្យាសាស្ត្រ', 'ថ្នាក់វិជ្ជាជីវៈ'] as const;

function normalizeClassTrack(raw?: string): string {
  const v = String(raw || '').trim();
  if (!v || v === 'មិនមាន') return 'មិនមាន';
  if (
    v.includes('វិទ្យាស្រ្ដ') ||
    v.includes('វិទ្យាសាស្ត្រ') ||
    v.includes('វិទ្យាសាស្រ្ត') ||
    v.includes('វិទ្យាសាស្រ្ដ')
  ) {
    return 'ថ្នាក់វិទ្យាសាស្ត្រ';
  }
  if (v.includes('សង្គម')) return 'ថ្នាក់សង្គម';
  if (v.includes('វិជ្ជាជីវ') || v.includes('វិជ្ជាជិវ')) return 'ថ្នាក់វិជ្ជាជីវៈ';
  return v;
}

const AGE_SUMMARY_GROUPS = [
  { key: 'u12', label: 'ក្រោម 12', match: (a: number) => a < 12, maxAge: 11 },
  { key: '12', label: '12', match: (a: number) => a === 12, maxAge: 12 },
  { key: '13', label: '13', match: (a: number) => a === 13, maxAge: 13 },
  { key: '14', label: '14', match: (a: number) => a === 14, maxAge: 14 },
  { key: '15', label: '15', match: (a: number) => a === 15, maxAge: 15 },
  { key: '16', label: '16', match: (a: number) => a === 16, maxAge: 16 },
  { key: '17', label: '17', match: (a: number) => a === 17, maxAge: 17 },
  { key: '18', label: '18', match: (a: number) => a === 18, maxAge: 18 },
  { key: '19', label: '19', match: (a: number) => a === 19, maxAge: 19 },
  { key: '20', label: '20', match: (a: number) => a === 20, maxAge: 20 },
  { key: '21p', label: '21 ឡើង', match: (a: number) => a >= 21, maxAge: 21 },
] as const;

const POVERTY_TYPES = ['ក្រីក្រ១', 'ក្រីក្រ២', 'ងាយរងហានិភ័យ', 'ក្រីក្រជាក់ស្ដែង'] as const;
const ORPHAN_TYPES = ['ឪពុក', 'ម្ដាយ', 'ទាំងពីរ'] as const;
const DISABILITY_TYPES = ['ពិការភ្នែក', 'ពិការត្រចៀក', 'ពិការនិយាយ', 'ពិការដៃជើង', 'ពិការបញ្ញា/ផ្សេងៗ'] as const;
const HEALTH_TYPES = [
  'ជំងឺភ្នែក',
  'ជំងឺត្រចៀក',
  'ជំងឺមាត់ធ្មេញ',
  'ជំងឺផ្លូវដង្ហើម',
  'ជំងឺបេះដូង',
  'ជំងឺសើស្បែក',
  'ជំងឺផ្សេងៗ',
] as const;

// Academic year month order: Nov (11) -> Oct (10)
const ACADEMIC_MONTH_ORDER = ['11', '12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];

function extractGradeNumber(cls: string): number | null {
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const norm = String(cls || '').replace(/[០-៩]/g, (c) => {
    const i = kh.indexOf(c);
    return i >= 0 ? String(i) : c;
  });
  const m = norm.match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}

function getStudentAge(dob: string): number | null {
  if (!dob) return null;
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const norm = String(dob).replace(/[០-៩]/g, (c) => {
    const i = kh.indexOf(c);
    return i >= 0 ? String(i) : c;
  });
  const match = norm.match(/(19|20)\d{2}/);
  if (!match) return null;
  const y = parseInt(match[0], 10);
  if (Number.isNaN(y)) return null;
  return new Date().getFullYear() - y;
}

type StudentSortField =
  | 'default'
  | 'studentId'
  | 'studentName'
  | 'gender'
  | 'dob'
  | 'age'
  | 'className'
  | 'classTrack'
  | 'studentStatus'
  | 'parentPhone'
  | 'birthPlace'
  | 'address'
  | 'fatherName'
  | 'fatherJob'
  | 'motherName'
  | 'motherJob'
  | 'orphan'
  | 'poverty'
  | 'disability'
  | 'health'
  | 'familyDiff'
  | 'note';

const STUDENT_SORT_OPTIONS: Array<{ value: StudentSortField; label: string; extraCol?: boolean }> = [
  { value: 'default', label: 'លំនាំដើម' },
  { value: 'studentName', label: 'គោត្តនាម និងនាម' },
  { value: 'studentId', label: 'អត្តលេខ' },
  { value: 'className', label: 'ថ្នាក់ទី' },
  { value: 'classTrack', label: 'ជម្រើសថ្នាក់ (១០-១២)' },
  { value: 'gender', label: 'ភេទ' },
  { value: 'dob', label: 'ថ្ងៃខែឆ្នាំកំណើត' },
  { value: 'age', label: 'អាយុ', extraCol: true },
  { value: 'studentStatus', label: 'ស្ថានភាពសិស្ស' },
  { value: 'birthPlace', label: 'ទីកន្លែងកំណើត', extraCol: true },
  { value: 'address', label: 'អាសយដ្ឋានបច្ចុប្បន្ន', extraCol: true },
  { value: 'parentPhone', label: 'ទូរសព្ទអាណាព្យាបាល', extraCol: true },
  { value: 'fatherName', label: 'ឈ្មោះឪពុក', extraCol: true },
  { value: 'fatherJob', label: 'មុខរបរឪពុក', extraCol: true },
  { value: 'motherName', label: 'ឈ្មោះម្ដាយ', extraCol: true },
  { value: 'motherJob', label: 'មុខរបរម្ដាយ', extraCol: true },
  { value: 'orphan', label: 'ស្ថានភាពកំព្រា' },
  { value: 'poverty', label: 'បណ្ណក្រីក្រ' },
  { value: 'disability', label: 'ពិការភាព' },
  { value: 'health', label: 'បញ្ហាសុខភាព' },
  { value: 'familyDiff', label: 'គ្រួសារជួបការលំបាក (P)' },
  { value: 'note', label: 'ផ្សេងៗ (សម្គាល់)', extraCol: true },
];

const PISA_MONTH_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function parseStudentDobIso(dob: string): string | null {
  if (!dob) return null;
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const norm = String(dob)
    .replace(/[០-៩]/g, (c) => {
      const i = kh.indexOf(c);
      return i >= 0 ? String(i) : c;
    })
    .trim();
  const iso = norm.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = norm.match(/^(\d{1,2})[/.-]+(\d{1,2})[/.-]+(\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const dmmmy = norm.match(/^(\d{1,2})[-/\s]+([A-Za-z]{3,9})[-/\s]+(\d{4})$/);
  if (dmmmy) {
    const m = PISA_MONTH_MAP[dmmmy[2].toLowerCase()];
    if (m) return `${dmmmy[3]}-${m}-${dmmmy[1].padStart(2, '0')}`;
  }
  return null;
}

function isStudentPisaEligible(dob: string, startIso: string, endIso: string): boolean {
  const iso = parseStudentDobIso(dob);
  if (!iso || !startIso || !endIso) return false;
  return iso >= startIso && iso <= endIso;
}

function hasStudentSupportNeeds(s: StudentRecord): boolean {
  const fields = [
    s.values?.[11] || s.profile?.orphan,
    s.values?.[12] || s.profile?.poverty,
    s.values?.[13] || s.profile?.disability,
    s.values?.[14] || s.profile?.health,
    s.values?.[15] || s.profile?.familyDiff,
  ];
  if (fields.some((f) => Boolean(String(f || '').trim()))) return true;
  const note = String(s.profile?.note || '').trim();
  return /រៀនយឺត|ពិការ/.test(note);
}

function parseDobSortKey(dob: string): number | null {
  if (!dob) return null;
  const iso = parseStudentDobIso(dob);
  if (iso) {
    return parseInt(iso.replace(/-/g, ''), 10);
  }
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const norm = String(dob)
    .replace(/[០-៩]/g, (c) => {
      const i = kh.indexOf(c);
      return i >= 0 ? String(i) : c;
    })
    .trim();
  const yr = norm.match(/(19|20)\d{2}/);
  return yr ? parseInt(yr[0], 10) * 10000 : null;
}

function getStudentSortRawValue(s: StudentRecord, field: StudentSortField): string {
  switch (field) {
    case 'studentId':
      return (s.studentId || s.values?.[0] || '').trim();
    case 'studentName':
      return (s.studentName || s.values?.[1] || '').trim();
    case 'gender':
      return (s.gender || s.values?.[2] || '').trim();
    case 'dob':
      return (s.dob || s.values?.[3] || '').trim();
    case 'age': {
      const a = getStudentAge(s.dob || s.values?.[3] || '');
      return a !== null ? `${toKhmerNum(a)} ឆ្នាំ` : '';
    }
    case 'className':
      return (s.className || s.values?.[4] || '').trim();
    case 'classTrack':
      return normalizeClassTrack(s.profile?.classTrack);
    case 'studentStatus':
      return normalizeStudentStatus(s.profile?.studentStatus);
    case 'parentPhone':
      return (s.parentPhone || s.values?.[5] || '').trim();
    case 'birthPlace':
      return formatCambodiaAddress(s.profile?.birthPlace).trim();
    case 'address':
      return (
        formatCambodiaAddress(s.profile?.currentAddress) ||
        s.address ||
        s.values?.[6] ||
        ''
      ).trim();
    case 'fatherName':
      return (s.values?.[7] || '').trim();
    case 'fatherJob':
      return (s.values?.[8] || '').trim();
    case 'motherName':
      return (s.values?.[9] || '').trim();
    case 'motherJob':
      return (s.values?.[10] || '').trim();
    case 'orphan':
      return (s.values?.[11] || s.profile?.orphan || '').trim();
    case 'poverty':
      return (s.values?.[12] || s.profile?.poverty || '').trim();
    case 'disability':
      return (s.values?.[13] || s.profile?.disability || '').trim();
    case 'health':
      return (s.values?.[14] || s.profile?.health || '').trim();
    case 'familyDiff':
      return (s.values?.[15] || s.profile?.familyDiff || '').trim();
    case 'note':
      return (s.profile?.note || '').trim();
    default:
      return '';
  }
}

function matchCategory(raw: string, list: readonly string[]): string | null {
  const v = String(raw || '').trim();
  if (!v) return null;
  const compact = v.replace(/\s+/g, '');
  const exact = list.find((item) => v === item || compact === item.replace(/\s+/g, '') || v.includes(item));
  if (exact) return exact;
  // Keyword fallback for Khmer variants (handles real card strings like "ក្រីក្រ ១ (8114548385)")
  if (list === POVERTY_TYPES) {
    if (/ក្រីក្រ\s*(?:កម្រិត\s*)?[១1](?!\d)/.test(v)) return 'ក្រីក្រ១';
    if (/ក្រីក្រ\s*(?:កម្រិត\s*)?[២2](?!\d)/.test(v)) return 'ក្រីក្រ២';
    if (/ហានិភ័យ/.test(v)) return 'ងាយរងហានិភ័យ';
    if (/ជាក់ស្ដែង|ជាក់ស្តែង|គ្មានបណ្ណ|គ្មានប័ណ្ណ/.test(v)) return 'ក្រីក្រជាក់ស្ដែង';
    return 'ក្រីក្រជាក់ស្ដែង';
  }
  if (list === ORPHAN_TYPES) {
    if (/ទាំងពីរ|ឪពុក.*ម្ដាយ|ឪពុក.*ម្តាយ/.test(v)) return 'ទាំងពីរ';
    if (/ឪពុក/.test(v)) return 'ឪពុក';
    if (/ម្ដាយ|ម្តាយ/.test(v)) return 'ម្ដាយ';
    return 'ទាំងពីរ';
  }
  if (list === DISABILITY_TYPES) {
    if (/ភ្នែក|មើល/.test(v)) return 'ពិការភ្នែក';
    if (/ត្រចៀក|ថ្លង់|ស្ដាប់|ស្តាប់/.test(v)) return 'ពិការត្រចៀក';
    if (/និយាយ|គ/.test(v)) return 'ពិការនិយាយ';
    if (/ដៃ|ជើង|កាយ|ចលនា/.test(v)) return 'ពិការដៃជើង';
    return 'ពិការបញ្ញា/ផ្សេងៗ';
  }
  if (list === HEALTH_TYPES) {
    if (/ភ្នែក/.test(v)) return 'ជំងឺភ្នែក';
    if (/ត្រចៀក/.test(v)) return 'ជំងឺត្រចៀក';
    if (/មាត់|ធ្មេញ/.test(v)) return 'ជំងឺមាត់ធ្មេញ';
    if (/ដង្ហើម|ហឺត|សួត/.test(v)) return 'ជំងឺផ្លូវដង្ហើម';
    if (/បេះដូង/.test(v)) return 'ជំងឺបេះដូង';
    if (/សើស្បែក|ស្បែក/.test(v)) return 'ជំងឺសើស្បែក';
    return 'ជំងឺផ្សេងៗ';
  }
  return null;
}

export function HomeroomView({
  user,
  orgInfo,
  activeAcademicYear,
  onDataChanged,
  onPreviewStudentPortal,
  onOpenScholarship,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: HomeroomViewProps) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<HomeroomSubTab>('students');
  const [headers, setHeaders] = useState<string[]>([]);
  const [assignedClasses, setAssignedClasses] = useState<string[]>(() => user.assignedClasses || []);
  const [teachingClasses, setTeachingClasses] = useState<string[]>(() => user.teachingClasses || []);
  const [classTracks, setClassTracks] = useState<Record<string, string>>({});
  const [records, setRecords] = useState<StudentRecord[]>([]);
  const [teachingStudents, setTeachingStudents] = useState<StudentRecord[]>([]);
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<'ALL' | 'ប្រុស' | 'ស្រី'>('ALL');
  const [quickRosterFilter, setQuickRosterFilter] = useState<'ALL' | 'PISA' | 'SUPPORT'>('ALL');
  const [pisaStart, setPisaStart] = useState<string>('2009-05-10');
  const [pisaEnd, setPisaEnd] = useState<string>('2010-06-28');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StudentStatusKey>('ALL');
  const [trackFilter, setTrackFilter] = useState<string>('ALL');
  const [sortField, setSortField] = useState<StudentSortField>('default');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [updatingTrackId, setUpdatingTrackId] = useState<string | null>(null);
  const [selectedTrackClass, setSelectedTrackClass] = useState<string>('');
  const [selectedTrackDraft, setSelectedTrackDraft] = useState<string>('មិនមាន');
  const [applyTrackToStudents, setApplyTrackToStudents] = useState<boolean>(true);
  const [savingClassTrack, setSavingClassTrack] = useState<boolean>(false);
  const [showClassTrackPanel, setShowClassTrackPanel] = useState<boolean>(false);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);
  const [searchQ, setSearchQ] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 100;

  // Named Special List Filter (Subtab 5) + Specific Sub-Filters
  const [specialFilter, setSpecialFilter] = useState<'ALL' | 'ORPHAN' | 'POOR' | 'FAMILY' | 'DISABILITY' | 'HEALTH'>('ALL');
  const [orphanSubFilter, setOrphanSubFilter] = useState<string>('ALL');
  const [poorSubFilter, setPoorSubFilter] = useState<string>('ALL');
  const [disabilitySubFilter, setDisabilitySubFilter] = useState<string>('ALL');
  const [healthSubFilter, setHealthSubFilter] = useState<string>('ALL');

  // Bulk TSV/CSV Import & Live Link Auto-Sync (Admin)
  const [importOpen, setImportOpen] = useState(false);
  const [importPanelTab, setImportPanelTab] = useState<'link' | 'paste'>('link');
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('replace');
  const [importing, setImporting] = useState(false);
  const [liveSheetConfig, setLiveSheetConfig] = useState<StudentLiveSheetConfig | null>(null);
  const [liveLinkUrl, setLiveLinkUrl] = useState('');
  const [liveLinkSheetName, setLiveLinkSheetName] = useState('');
  const [liveLinkGid, setLiveLinkGid] = useState('');
  const [liveLinkMode, setLiveLinkMode] = useState<'replace' | 'merge'>('replace');
  const [liveLinkInterval, setLiveLinkInterval] = useState<number>(5);
  const [liveLinkAutoSync, setLiveLinkAutoSync] = useState<boolean>(true);
  const [savingLiveLink, setSavingLiveLink] = useState(false);
  const [syncingLiveLink, setSyncingLiveLink] = useState(false);
  const [discoveringTabs, setDiscoveringTabs] = useState(false);
  const [discoveredTabs, setDiscoveredTabs] = useState<Array<{ gid: string; name: string }>>([]);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const liveFormSeededRef = useRef(false);

  // Student Modal & Detail View Modal
  const [viewingStudent, setViewingStudent] = useState<StudentRecord | null>(null);
  const [editingStu, setEditingStu] = useState<StudentRecord | null>(null);
  const [stuModalOpen, setStuModalOpen] = useState(false);
  const [stuValues, setStuValues] = useState<string[]>(() => new Array(16).fill(''));
  const [stuStatus, setStuStatus] = useState<string>('ឡើងថ្នាក់');
  const [stuClassTrack, setStuClassTrack] = useState<string>('មិនមាន');
  const [stuNote, setStuNote] = useState<string>('');
  const [stuScholarshipType, setStuScholarshipType] = useState<string>('');
  const [stuScholarshipCustom, setStuScholarshipCustom] = useState<string>('');
  const [stuBirthPlace, setStuBirthPlace] = useState<StructuredAddress>(emptyStructuredAddress);
  const [stuCurrentAddress, setStuCurrentAddress] = useState<StructuredAddress>(emptyStructuredAddress);
  const [stuPhoto, setStuPhoto] = useState<string>('');
  const [stuHealthProfile, setStuHealthProfile] = useState<StudentHealthProfile>({});
  const [stuExtraProfile, setStuExtraProfile] = useState<Partial<StudentProfile>>({});
  const [selectedHealthStudentId, setSelectedHealthStudentId] = useState<string | null>(null);
  const [savingStu, setSavingStu] = useState(false);

  // Student ID Photo Camera / AI Modal (from table row OR inside Add/Edit form)
  const [stuPhotoTarget, setStuPhotoTarget] = useState<
    { mode: 'row'; student: StudentRecord } | { mode: 'form' } | null
  >(null);
  const [savingStuPhoto, setSavingStuPhoto] = useState(false);

  // Single Student QR Badge Modal
  const [badgeStu, setBadgeStu] = useState<StudentRecord | null>(null);

  const hasFullHomeroomAccess = Boolean(user.isAdmin || hasGrantedTab(user, 'homeroom'));

  const isTeachingOnly = useMemo(
    () =>
      !hasFullHomeroomAccess &&
      assignedClasses.length === 0 &&
      (user.assignedClasses?.length ?? 0) === 0 &&
      teachingClasses.length > 0,
    [hasFullHomeroomAccess, assignedClasses.length, user.assignedClasses, teachingClasses.length]
  );

  // Monthly Report state
  const [mainSection, setMainSection] = useState<HomeroomMainSection>(() => {
    const valid: HomeroomMainSection[] = [
      'studentInfo',
      'exams',
      'reports',
      'attendance',
      'scholarship',
      'discipline',
      'council',
      'inventory',
      'textbooks',
      'health',
      'lessonProgress',
      'inspection',
    ];
    const teachingOnlyInit =
      !user.isAdmin &&
      !hasGrantedTab(user, 'homeroom') &&
      (user.assignedClasses?.length ?? 0) === 0 &&
      (user.teachingClasses?.length ?? 0) > 0;
    if (teachingOnlyInit) {
      if (externalSubTab === 'inspection') return 'inspection';
      if (externalSubTab === 'lessonProgress') return 'lessonProgress';
      return 'attendance';
    }
    return valid.includes(externalSubTab as HomeroomMainSection)
      ? (externalSubTab as HomeroomMainSection)
      : 'studentInfo';
  });

  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);

  useEffect(() => {
    if (
      isTeachingOnly &&
      mainSection !== 'attendance' &&
      mainSection !== 'inspection' &&
      mainSection !== 'lessonProgress'
    ) {
      setMainSection('attendance');
    }
  }, [isTeachingOnly, mainSection]);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (cur === 0) {
      setShowLauncher(true);
      return;
    }
    if (!externalSubTab) return;
    if (isTeachingOnly) {
      setMainSection(
        externalSubTab === 'inspection'
          ? 'inspection'
          : externalSubTab === 'lessonProgress'
          ? 'lessonProgress'
          : 'attendance'
      );
      setShowLauncher(false);
      return;
    }
    const valid: HomeroomMainSection[] = [
      'studentInfo',
      'exams',
      'reports',
      'attendance',
      'scholarship',
      'discipline',
      'council',
      'inventory',
      'textbooks',
      'health',
      'lessonProgress',
      'inspection',
    ];
    if (valid.includes(externalSubTab as HomeroomMainSection)) {
      setMainSection(externalSubTab as HomeroomMainSection);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab, isTeachingOnly]);

  useEffect(() => {
    onSubTabChange?.(mainSection);
  }, [mainSection, onSubTabChange]);
  const [academicYear, setAcademicYear] = useState<string>(activeAcademicYear || DEFAULT_ACADEMIC_YEAR);
  useEffect(() => {
    if (activeAcademicYear) setAcademicYear(activeAcademicYear);
  }, [activeAcademicYear]);
  const [activeMonth, setActiveMonth] = useState(String(new Date().getMonth() + 1));
  const [selectedMonths, setSelectedMonths] = useState<string[]>([String(new Date().getMonth() + 1)]);
  const [monthlyEntries, setMonthlyEntries] = useState<StudentMonthlyEntry[]>([]);
  const [dirtyMonthlyKeys, setDirtyMonthlyKeys] = useState<Record<string, boolean>>({});
  const [savingMonthly, setSavingMonthly] = useState(false);

  // Section 2 (Exams), Section 3 (Reports), Section 4 (Attendance) state
  const [examSheets, setExamSheets] = useState<HomeroomExamSheet[]>([]);
  const [semesterConfigs, setSemesterConfigs] = useState<HomeroomSemesterConfig[]>([]);
  const [timetableSubjectsByClass, setTimetableSubjectsByClass] = useState<Record<string, string[]>>({});
  const [examLiveSheetConfig, setExamLiveSheetConfig] = useState<ExamLiveSheetConfig | null>(null);
  const [studentAttendanceRecords, setStudentAttendanceRecords] = useState<StudentDailyAttendanceRecord[]>([]);

  const studentsWrapRef = useRef<HTMLDivElement>(null);
  const ageTableRef = useRef<HTMLTableElement>(null);
  const ageWrapRef = useRef<HTMLDivElement>(null);
  const ageSummaryTableRef = useRef<HTMLTableElement>(null);
  const ageSummaryWrapRef = useRef<HTMLDivElement>(null);
  const vulnTableRef = useRef<HTMLTableElement>(null);
  const vulnWrapRef = useRef<HTMLDivElement>(null);
  const famTableRef = useRef<HTMLTableElement>(null);
  const famWrapRef = useRef<HTMLDivElement>(null);
  const specialWrapRef = useRef<HTMLDivElement>(null);
  const monthlyWrapRef = useRef<HTMLDivElement>(null);
  const gradeSummaryTableRef = useRef<HTMLTableElement>(null);
  const gradeSummaryWrapRef = useRef<HTMLDivElement>(null);

  const loadHomeroom = useCallback(async () => {
    try {
      const res = await apiGet<{
        success: boolean;
        headers: string[];
        assignedClasses: string[];
        teachingClasses?: string[];
        records: StudentRecord[];
        teachingStudents?: StudentRecord[];
        classTracks?: Record<string, string>;
        liveSheetConfig?: StudentLiveSheetConfig | null;
      }>(`/api/homeroom?isAdmin=${user.isAdmin}&userName=${encodeURIComponent(user.nameKh)}`);
      if (res.success) {
        setHeaders(res.headers || []);
        setAssignedClasses(res.assignedClasses || []);
        setTeachingClasses(res.teachingClasses || []);
        setRecords(res.records || []);
        setTeachingStudents(res.teachingStudents || []);
        setClassTracks(res.classTracks || {});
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
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញទិន្នន័យសិស្សបានទេ!', 'error');
    }
  }, [user.isAdmin, user.nameKh, notify]);

  const loadMonthly = useCallback(async () => {
    try {
      const res = await apiGet<{ success: boolean; entries: StudentMonthlyEntry[] }>(
        `/api/homeroom/monthly?academicYear=${encodeURIComponent(academicYear.trim())}`
      );
      if (res.success) {
        setMonthlyEntries(res.entries || []);
        setDirtyMonthlyKeys({});
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញទិន្នន័យរបាយការណ៍ប្រចាំខែបានទេ!', 'error');
    }
  }, [academicYear, notify]);

  const loadExamsAndAttendance = useCallback(async () => {
    try {
      const [examRes, attRes] = await Promise.all([
        apiGet<{
          success: boolean;
          exams: HomeroomExamSheet[];
          semesterConfigs: HomeroomSemesterConfig[];
          timetableSubjectsByClass: Record<string, string[]>;
          examLiveSheetConfig?: ExamLiveSheetConfig | null;
        }>(`/api/homeroom/exams?academicYear=${encodeURIComponent(academicYear.trim())}`),
        apiGet<{
          success: boolean;
          records: StudentDailyAttendanceRecord[];
        }>(`/api/homeroom/attendance?academicYear=${encodeURIComponent(academicYear.trim())}`),
      ]);
      if (examRes.success) {
        setExamSheets(examRes.exams || []);
        setSemesterConfigs(examRes.semesterConfigs || []);
        setTimetableSubjectsByClass(examRes.timetableSubjectsByClass || {});
        if (examRes.examLiveSheetConfig !== undefined) {
          setExamLiveSheetConfig(examRes.examLiveSheetConfig || null);
        }
      }
      if (attRes.success) {
        setStudentAttendanceRecords(attRes.records || []);
      }
    } catch {
      // Non-fatal initial load fallback
    }
  }, [academicYear]);

  useEffect(() => {
    loadHomeroom();
    loadMonthly();
    loadExamsAndAttendance();
  }, [loadHomeroom, loadMonthly, loadExamsAndAttendance]);

  // Auto-poll live student Google Sheet link while Student Info is active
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
        }>('/api/homeroom/live-sheet/poll', {});
        if (cancelled) return;
        if (res.config !== undefined) {
          setLiveSheetConfig(res.config);
        }
        if (res.changed) {
          await loadHomeroom();
          onDataChanged?.();
          if (res.message) notify(res.message, 'success');
        }
      } catch {
        // Silent background check fallback
      }
    };

    const initialTimer = setTimeout(() => {
      void pollNow();
    }, 2500);
    const intervalHandle = setInterval(() => {
      void pollNow();
    }, 60_000);

    return () => {
      cancelled = true;
      clearTimeout(initialTimer);
      clearInterval(intervalHandle);
    };
  }, [liveSheetConfig?.enabled, liveSheetConfig?.url, loadHomeroom, onDataChanged, notify]);

  const allClassesInScope = useMemo(() => {
    const set = new Set<string>(assignedClasses);
    records.forEach((r) => {
      if (r.className) set.add(r.className);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [assignedClasses, records]);

  const attendanceClasses = useMemo(() => {
    if (hasFullHomeroomAccess) return allClassesInScope;
    const map = new Map<string, string>();
    [...assignedClasses, ...teachingClasses, ...records.map((r) => r.className), ...teachingStudents.map((s) => s.className)].forEach(
      (c) => {
        const clean = String(c || '').trim();
        const key = normalizeClassCode(clean);
        if (key && !map.has(key)) map.set(key, clean);
      }
    );
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [hasFullHomeroomAccess, allClassesInScope, assignedClasses, teachingClasses, records, teachingStudents]);

  const attendanceStudents = useMemo(() => {
    if (hasFullHomeroomAccess) return records;
    const seen = new Set<string>();
    const combined: StudentRecord[] = [];
    for (const s of [...records, ...teachingStudents]) {
      const key = `${normalizeClassCode(s.className)}__${String(s.id || s.studentId || s.studentName || '').trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(s);
    }
    return combined;
  }, [hasFullHomeroomAccess, records, teachingStudents]);

  useEffect(() => {
    if (classFilter === 'ALL') return;
    const targetList = mainSection === 'attendance' ? attendanceClasses : allClassesInScope;
    const normFilter = normalizeClassCode(classFilter);
    if (!targetList.some((c) => normalizeClassCode(c) === normFilter)) {
      setClassFilter('ALL');
    }
  }, [mainSection, classFilter, attendanceClasses, allClassesInScope]);

  const highSchoolClassesInScope = useMemo(
    () =>
      allClassesInScope.filter((c) => {
        const g = extractGradeNumber(c);
        return g !== null && g >= 10 && g <= 12;
      }),
    [allClassesInScope]
  );

  useEffect(() => {
    if (highSchoolClassesInScope.length === 0) {
      setSelectedTrackClass('');
      return;
    }
    const filterUpper = classFilter !== 'ALL' ? classFilter.trim().toUpperCase() : '';
    const matchedFromFilter = filterUpper
      ? highSchoolClassesInScope.find((c) => c.trim().toUpperCase() === filterUpper)
      : undefined;
    if (matchedFromFilter) {
      if (matchedFromFilter !== selectedTrackClass) {
        setSelectedTrackClass(matchedFromFilter);
      }
      return;
    }
    if (
      !selectedTrackClass ||
      !highSchoolClassesInScope.some(
        (c) => c.trim().toUpperCase() === selectedTrackClass.trim().toUpperCase()
      )
    ) {
      setSelectedTrackClass(highSchoolClassesInScope[0]);
    }
  }, [highSchoolClassesInScope, classFilter, selectedTrackClass]);

  useEffect(() => {
    if (!selectedTrackClass) {
      setSelectedTrackDraft('មិនមាន');
      return;
    }
    const clsUpper = selectedTrackClass.trim().toUpperCase();
    const savedClassTrack = classTracks[clsUpper];
    if (savedClassTrack) {
      setSelectedTrackDraft(normalizeClassTrack(savedClassTrack));
      return;
    }
    const classStudents = records.filter((r) => r.className.trim().toUpperCase() === clsUpper);
    const firstAssigned = classStudents.find(
      (r) => normalizeClassTrack(r.profile?.classTrack) !== 'មិនមាន'
    )?.profile?.classTrack;
    setSelectedTrackDraft(normalizeClassTrack(firstAssigned));
  }, [selectedTrackClass, classTracks, records]);

  const classTrackSummaries = useMemo(
    () =>
      highSchoolClassesInScope.map((cls) => {
        const clsUpper = cls.trim().toUpperCase();
        const classStudents = records.filter((r) => r.className.trim().toUpperCase() === clsUpper);
        const trackCounts = new Map<string, number>();
        classStudents.forEach((s) => {
          const t = normalizeClassTrack(s.profile?.classTrack);
          if (t !== 'មិនមាន') {
            trackCounts.set(t, (trackCounts.get(t) || 0) + 1);
          }
        });
        const configuredTrack = classTracks[clsUpper]
          ? normalizeClassTrack(classTracks[clsUpper])
          : 'មិនមាន';
        const activeTracks = Array.from(trackCounts.entries()).sort((a, b) => b[1] - a[1]);
        const effectiveTrack =
          configuredTrack !== 'មិនមាន'
            ? configuredTrack
            : activeTracks.length === 1 && activeTracks[0][1] > 0
            ? activeTracks[0][0]
            : 'មិនមាន';
        return {
          className: cls,
          totalStudents: classStudents.length,
          configuredTrack,
          effectiveTrack,
          mixedCount: activeTracks.length,
        };
      }),
    [highSchoolClassesInScope, records, classTracks]
  );

  const topClassOptions = mainSection === 'attendance' ? attendanceClasses : allClassesInScope;

  const scopedByClassRecords = useMemo(() => {
    const base = isTeachingOnly ? attendanceStudents : records;
    if (classFilter === 'ALL') return base;
    return base.filter((r) => normalizeClassCode(r.className) === normalizeClassCode(classFilter));
  }, [isTeachingOnly, attendanceStudents, records, classFilter]);

  const ownerStudentCounts = useMemo(() => {
    const base = isTeachingOnly ? attendanceStudents : records;
    let female = 0;
    base.forEach((r) => {
      if (isFemStr(r.gender)) female++;
    });
    return { total: base.length, female, male: Math.max(0, base.length - female) };
  }, [isTeachingOnly, attendanceStudents, records]);

  const scopedStudentCounts = useMemo(() => {
    let female = 0;
    let pisa = 0;
    let support = 0;
    scopedByClassRecords.forEach((r) => {
      if (isFemStr(r.gender)) female++;
      if (isStudentPisaEligible(r.dob || r.values?.[3] || '', pisaStart, pisaEnd)) pisa++;
      if (hasStudentSupportNeeds(r)) support++;
    });
    return { total: scopedByClassRecords.length, female, pisa, support };
  }, [scopedByClassRecords, pisaStart, pisaEnd]);

  // Distinct existing Disability & Health values present in the student dataset
  const availableDisabilityOptions = useMemo(() => {
    const map = new Map<string, number>();
    records.forEach((s) => {
      const val = (s.values?.[13] || s.profile?.disability || '').trim();
      if (val) map.set(val, (map.get(val) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, count }));
  }, [records]);

  const availableHealthOptions = useMemo(() => {
    const map = new Map<string, number>();
    records.forEach((s) => {
      const val = (s.values?.[14] || s.profile?.health || '').trim();
      if (val) map.set(val, (map.get(val) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ value, count }));
  }, [records]);

  const filteredStudents = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const list = scopedByClassRecords.filter((r) => {
      if (genderFilter === 'ស្រី' && !isFemStr(r.gender)) return false;
      if (genderFilter === 'ប្រុស' && isFemStr(r.gender)) return false;
      if (quickRosterFilter === 'PISA' && !isStudentPisaEligible(r.dob || r.values?.[3] || '', pisaStart, pisaEnd)) {
        return false;
      }
      if (quickRosterFilter === 'SUPPORT' && !hasStudentSupportNeeds(r)) {
        return false;
      }
      if (statusFilter !== 'ALL' && normalizeStudentStatus(r.profile?.studentStatus) !== statusFilter) {
        return false;
      }
      if (trackFilter !== 'ALL') {
        const gNum = extractGradeNumber(r.className);
        if (gNum === null || gNum < 10 || gNum > 12) return false;
        if (normalizeClassTrack(r.profile?.classTrack) !== trackFilter) return false;
      }
      if (!q) return true;
      const bpText = formatCambodiaAddress(r.profile?.birthPlace);
      const schText = getStudentScholarshipLabel(r.profile);
      const linkText = (r.profile?.linkFields || []).map((f) => `${f.label} ${f.value}`).join(' ');
      return `${r.studentId} ${r.studentName} ${r.profile?.nameLatin || ''} ${r.profile?.geipId || ''} ${r.className} ${r.dob} ${bpText} ${r.address} ${r.parentPhone} ${r.profile?.studentPhone || ''} ${r.profile?.fatherPhone || ''} ${r.profile?.motherPhone || ''} ${r.profile?.guardianName || ''} ${r.profile?.guardianPhone || ''} ${r.profile?.poorCardNo || ''} ${r.profile?.previousSchool || ''} ${r.values?.[7] || ''} ${r.values?.[9] || ''} ${r.values?.[11] || ''} ${r.values?.[12] || ''} ${r.values?.[13] || ''} ${r.values?.[14] || ''} ${r.values?.[15] || ''} ${r.profile?.studentStatus || ''} ${r.profile?.classTrack || ''} ${schText} ${r.profile?.note || ''} ${linkText}`
        .toLowerCase()
        .includes(q);
    });

    if (sortField === 'default') return list;

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortField === 'dob') {
        const ka = parseDobSortKey(a.dob || a.values?.[3] || '');
        const kb = parseDobSortKey(b.dob || b.values?.[3] || '');
        if (ka === null && kb === null) return 0;
        if (ka === null) return 1;
        if (kb === null) return -1;
        return (ka - kb) * dir;
      }
      if (sortField === 'age') {
        const aa = getStudentAge(a.dob || a.values?.[3] || '');
        const ab = getStudentAge(b.dob || b.values?.[3] || '');
        if (aa === null && ab === null) return 0;
        if (aa === null) return 1;
        if (ab === null) return -1;
        return (aa - ab) * dir;
      }
      const va = getStudentSortRawValue(a, sortField);
      const vb = getStudentSortRawValue(b, sortField);
      if (!va && !vb) return 0;
      if (!va) return 1;
      if (!vb) return -1;
      const cmp = va.localeCompare(vb, ['km', 'en'], { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp * dir;
      return (a.studentName || '').localeCompare(b.studentName || '', ['km', 'en']);
    });
  }, [
    scopedByClassRecords,
    searchQ,
    genderFilter,
    quickRosterFilter,
    pisaStart,
    pisaEnd,
    statusFilter,
    trackFilter,
    sortField,
    sortDir,
  ]);

  const handleHeaderSort = (field: StudentSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const activeExtraSortCol = useMemo(
    () => STUDENT_SORT_OPTIONS.find((o) => o.value === sortField && o.extraCol) || null,
    [sortField]
  );

  useEffect(() => {
    setPage(1);
  }, [
    classFilter,
    genderFilter,
    quickRosterFilter,
    pisaStart,
    pisaEnd,
    statusFilter,
    trackFilter,
    sortField,
    sortDir,
    searchQ,
    subTab,
    specialFilter,
    orphanSubFilter,
    poorSubFilter,
    disabilitySubFilter,
    healthSubFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedStudents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, safePage]);

  // Helper to produce ordered class rows + Grade 7..12 & Lower/Upper Secondary subtotals
  const buildGroupedBuckets = useCallback(
    (source: StudentRecord[]) => {
      const classes = allClassesInScope.filter(
        (c) => classFilter === 'ALL' || c.toUpperCase() === classFilter.toUpperCase()
      );
      const buckets: Array<{
        label: string;
        shortLabel: string;
        gradeNum: number | null;
        subset: StudentRecord[];
        tier: 'class' | 'grade' | 'level' | 'grand';
      }> = [];

      if (classFilter !== 'ALL') {
        classes.forEach((cls) => {
          buckets.push({
            label: `ថ្នាក់ ${cls}`,
            shortLabel: cls,
            gradeNum: extractGradeNumber(cls),
            subset: source.filter((r) => r.className.toUpperCase() === cls.toUpperCase()),
            tier: 'class',
          });
        });
        return buckets;
      }

      const gradesPresent = [7, 8, 9, 10, 11, 12];
      const addedClasses = new Set<string>();
      gradesPresent.forEach((g) => {
        const gClasses = classes.filter((c) => extractGradeNumber(c) === g);
        if (gClasses.length === 0) return;
        gClasses.forEach((cls) => {
          addedClasses.add(cls);
          buckets.push({
            label: `ថ្នាក់ ${cls}`,
            shortLabel: cls,
            gradeNum: g,
            subset: source.filter((r) => r.className.toUpperCase() === cls.toUpperCase()),
            tier: 'class',
          });
        });
        buckets.push({
          label: `សរុបថ្នាក់ទី ${toKhmerNum(g)}`,
          shortLabel: String(g),
          gradeNum: g,
          subset: source.filter((r) => extractGradeNumber(r.className) === g),
          tier: 'grade',
        });
        if (g === 9) {
          const lower = source.filter((r) => {
            const gn = extractGradeNumber(r.className);
            return gn !== null && gn >= 7 && gn <= 9;
          });
          if (lower.length > 0) {
            buckets.push({
              label: 'សរុបមធ្យមសិក្សាបឋមភូមិ (៧-៩)',
              shortLabel: '7-9',
              gradeNum: null,
              subset: lower,
              tier: 'level',
            });
          }
        }
        if (g === 12) {
          const upper = source.filter((r) => {
            const gn = extractGradeNumber(r.className);
            return gn !== null && gn >= 10 && gn <= 12;
          });
          if (upper.length > 0) {
            buckets.push({
              label: 'សរុបមធ្យមសិក្សាទុតិយភូមិ (១០-១២)',
              shortLabel: '10-12',
              gradeNum: null,
              subset: upper,
              tier: 'level',
            });
          }
        }
      });

      // Any classes not matching 7..12
      classes
        .filter((c) => !addedClasses.has(c))
        .forEach((cls) => {
          buckets.push({
            label: `ថ្នាក់ ${cls}`,
            shortLabel: cls,
            gradeNum: extractGradeNumber(cls),
            subset: source.filter((r) => r.className.toUpperCase() === cls.toUpperCase()),
            tier: 'class',
          });
        });

      if (classes.length > 1) {
        buckets.push({
          label: 'សរុបរួមទូទាំងសាលា (៧-១២)',
          shortLabel: '7-12',
          gradeNum: null,
          subset: source,
          tier: 'grand',
        });
      }
      return buckets;
    },
    [allClassesInScope, classFilter]
  );

  // Subtab 2: MoEYS Screenshot Matrix — Age 9..23, each with 4 Student Statuses x (Total, Female)
  // Plus right-side Status Totals across ages 9..23 (ឡើងថ្នាក់, ផ្ទេរចូល, ចូលរៀនឡើងវិញ, ត្រួតថ្នាក់) + Grand Total
  const ageList = useMemo(() => Array.from({ length: 15 }, (_, i) => 9 + i), []); // 9..23
  const ageMatrixRows = useMemo(() => {
    const buckets = buildGroupedBuckets(records);
    return buckets.map((b) => {
      const makeStatusCounts = () =>
        STUDENT_STATUSES.reduce((acc, st) => {
          acc[st] = { t: 0, f: 0 };
          return acc;
        }, {} as Record<StudentStatusKey, { t: number; f: number }>);
      const cells: Record<number, Record<StudentStatusKey, { t: number; f: number }>> = {};
      ageList.forEach((a) => {
        cells[a] = makeStatusCounts();
      });
      const statusTotals: Record<StudentStatusKey, { t: number; f: number }> = makeStatusCounts();

      let fem = 0;
      let countedAges = 0;
      let countedAgesFem = 0;
      b.subset.forEach((s) => {
        const isF = isFemStr(s.gender);
        if (isF) fem++;
        const stKey = normalizeStudentStatus(s.profile?.studentStatus);
        const age = getStudentAge(s.dob);
        if (age !== null && cells[age]) {
          cells[age][stKey].t++;
          statusTotals[stKey].t++;
          countedAges++;
          if (isF) {
            cells[age][stKey].f++;
            statusTotals[stKey].f++;
            countedAgesFem++;
          }
        }
      });

      const verified = countedAges === b.subset.length;
      return {
        label: b.label,
        shortLabel: b.shortLabel,
        gradeNum: b.gradeNum,
        tier: b.tier,
        total: b.subset.length,
        fem,
        cells,
        statusTotals,
        grandTotal: { t: countedAges, f: countedAgesFem },
        countedAges,
        verified,
      };
    });
  }, [buildGroupedBuckets, records, ageList]);

  // Subtab 2B: Age Summary Table (<12, 12..20, 21+)
  // Under each age group: Promoted (ឡើងថ្នាក់ + ផ្ទេរចូល) [Total/Female] & Repeat (ចូលរៀនឡើងវិញ + ត្រួតថ្នាក់) [Total/Female]
  // Plus right summary columns: Total Promoted (T/F), Total Repeat (T/F), Grand Total = Promoted + Repeat (T/F)
  const ageSummaryRows = useMemo(() => {
    const buckets = buildGroupedBuckets(records);
    return buckets.map((b) => {
      const groups: Record<
        string,
        { promoted: { t: number; f: number }; repeat: { t: number; f: number } }
      > = {};
      AGE_SUMMARY_GROUPS.forEach((g) => {
        groups[g.key] = { promoted: { t: 0, f: 0 }, repeat: { t: 0, f: 0 } };
      });
      const totalPromoted = { t: 0, f: 0 };
      const totalRepeat = { t: 0, f: 0 };
      let fem = 0;

      b.subset.forEach((s) => {
        const isF = isFemStr(s.gender);
        if (isF) fem++;
        const stKey = normalizeStudentStatus(s.profile?.studentStatus);
        const isRepeatGroup = stKey === 'សិស្សត្រួតថ្នាក់' || stKey === 'សិស្សចូលរៀនឡើងវិញ';

        const age = getStudentAge(s.dob);
        if (age !== null) {
          const grp = AGE_SUMMARY_GROUPS.find((g) => g.match(age));
          if (grp) {
            const target = isRepeatGroup ? groups[grp.key].repeat : groups[grp.key].promoted;
            target.t++;
            if (isF) target.f++;
            if (isRepeatGroup) {
              totalRepeat.t++;
              if (isF) totalRepeat.f++;
            } else {
              totalPromoted.t++;
              if (isF) totalPromoted.f++;
            }
          }
        }
      });

      const grandTotal = {
        t: totalPromoted.t + totalRepeat.t,
        f: totalPromoted.f + totalRepeat.f,
      };

      return {
        label: b.label,
        shortLabel: b.shortLabel,
        gradeNum: b.gradeNum,
        tier: b.tier,
        total: b.subset.length,
        fem,
        groups,
        totalPromoted,
        totalRepeat,
        grandTotal,
        verified: grandTotal.t === b.subset.length,
      };
    });
  }, [buildGroupedBuckets, records]);

  // Subtab 3: Vulnerable Students Breakdown (Poverty 4 + Orphan 3 + Disability 5 + Health 7)
  const vulnRows = useMemo(() => {
    const buckets = buildGroupedBuckets(records);
    return buckets.map((b) => {
      const initMap = (keys: readonly string[]) => {
        const m: Record<string, { t: number; f: number }> = {};
        keys.forEach((k) => (m[k] = { t: 0, f: 0 }));
        return m;
      };
      const pov = initMap(POVERTY_TYPES);
      const orp = initMap(ORPHAN_TYPES);
      const dis = initMap(DISABILITY_TYPES);
      const hlt = initMap(HEALTH_TYPES);
      let fem = 0;

      b.subset.forEach((s) => {
        const isF = isFemStr(s.gender);
        if (isF) fem++;
        const pKey = matchCategory(s.values?.[12] || s.profile?.poverty || '', POVERTY_TYPES);
        if (pKey) {
          pov[pKey].t++;
          if (isF) pov[pKey].f++;
        }
        const oKey = matchCategory(s.values?.[11] || s.profile?.orphan || '', ORPHAN_TYPES);
        if (oKey) {
          orp[oKey].t++;
          if (isF) orp[oKey].f++;
        }
        const dKey = matchCategory(s.values?.[13] || s.profile?.disability || '', DISABILITY_TYPES);
        if (dKey) {
          dis[dKey].t++;
          if (isF) dis[dKey].f++;
        }
        const hKey = matchCategory(s.values?.[14] || s.profile?.health || '', HEALTH_TYPES);
        if (hKey) {
          hlt[hKey].t++;
          if (isF) hlt[hKey].f++;
        }
      });

      return { label: b.label, tier: b.tier, total: b.subset.length, fem, pov, orp, dis, hlt };
    });
  }, [buildGroupedBuckets, records]);

  // Subtab 4: Difficult Family Table (Column P)
  const famStatsRows = useMemo(() => {
    const buckets = buildGroupedBuckets(records);
    return buckets.map((b) => {
      const counts: Record<string, { t: number; f: number }> = {};
      HM_FAM_TYPES.forEach((k) => {
        counts[k] = { t: 0, f: 0 };
      });
      let femTotal = 0;
      let famSumT = 0;
      let famSumF = 0;
      b.subset.forEach((s) => {
        const fem = isFemStr(s.gender);
        if (fem) femTotal++;
        const rawColP = (s.values?.[15] || s.profile?.familyDiff || '').trim();
        if (!rawColP) return;
        const matchedHeader = HM_FAM_TYPES.find(
          (hdr) => hdr.trim() === rawColP || rawColP.includes(hdr.trim())
        );
        if (matchedHeader) {
          counts[matchedHeader].t++;
          if (fem) counts[matchedHeader].f++;
          famSumT++;
          if (fem) famSumF++;
        }
      });
      return {
        label: b.label,
        tier: b.tier,
        initT: b.subset.length,
        initF: femTotal,
        counts,
        famSumT,
        famSumF,
      };
    });
  }, [buildGroupedBuckets, records]);

  // Subtab 5: Filterable Named Special Students List (Orphan / Poor / Family / Disability / Health + Sub-options)
  const specialNamedList = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return scopedByClassRecords.filter((s) => {
      const orphanVal = (s.values?.[11] || s.profile?.orphan || '').trim();
      const poorVal = (s.values?.[12] || s.profile?.poverty || '').trim();
      const disVal = (s.values?.[13] || s.profile?.disability || '').trim();
      const healthVal = (s.values?.[14] || s.profile?.health || '').trim();
      const famVal = (s.values?.[15] || s.profile?.familyDiff || '').trim();

      const hasOrphan = Boolean(orphanVal);
      const hasPoor = Boolean(poorVal);
      const hasDis = Boolean(disVal);
      const hasHealth = Boolean(healthVal);
      const hasFam = Boolean(famVal);

      const matchType =
        specialFilter === 'ALL'
          ? hasOrphan || hasPoor || hasDis || hasHealth || hasFam
          : specialFilter === 'ORPHAN'
          ? hasOrphan
          : specialFilter === 'POOR'
          ? hasPoor
          : specialFilter === 'FAMILY'
          ? hasFam
          : specialFilter === 'DISABILITY'
          ? hasDis
          : hasHealth;

      if (!matchType) return false;

      if (orphanSubFilter !== 'ALL') {
        const matchedOrp = matchCategory(orphanVal, ORPHAN_TYPES);
        if (matchedOrp !== orphanSubFilter) return false;
      }
      if (poorSubFilter !== 'ALL') {
        const matchedPoor = matchCategory(poorVal, POVERTY_TYPES);
        if (matchedPoor !== poorSubFilter) return false;
      }
      if (disabilitySubFilter !== 'ALL') {
        if (disVal !== disabilitySubFilter) return false;
      }
      if (healthSubFilter !== 'ALL') {
        if (healthVal !== healthSubFilter) return false;
      }

      if (!q) return true;
      return `${s.studentId} ${s.studentName} ${s.dob} ${s.className} ${s.address} ${s.values?.[6] || ''} ${s.profile?.note || ''} ${orphanVal} ${poorVal} ${disVal} ${healthVal} ${famVal}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    scopedByClassRecords,
    specialFilter,
    orphanSubFilter,
    poorSubFilter,
    disabilitySubFilter,
    healthSubFilter,
    searchQ,
  ]);

  const specialFemaleCount = useMemo(
    () => specialNamedList.filter((s) => isFemStr(s.gender)).length,
    [specialNamedList]
  );

  const handleBulkImportStudents = async () => {
    if (!importText.trim()) {
      notify('សូមបិទភ្ជាប់ទិន្នន័យសិស្ស (TSV/Excel) ជាមុនសិន!', 'warning');
      return;
    }
    if (importMode === 'replace') {
      const ok = await confirmReplaceOnImport(confirmAction, 'បញ្ជីឈ្មោះសិស្ស');
      if (!ok) return;
    }
    setImporting(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/import', {
        isAdmin: user.isAdmin,
        rawText: importText,
        mode: importMode,
      });
      if (res.success) {
        notify(res.message, 'success');
        setImportText('');
        setImportOpen(false);
        await loadHomeroom();
        onDataChanged?.();
      } else {
        notify(res.message || 'នាំចូលបញ្ជីសិស្សមិនជោគជ័យ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការនាំចូលបញ្ជីសិស្ស!', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleLoadStudentFileToImport = async (file: File | null) => {
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const text = await file.text();
        setImportText(text);
        notify(`បានអានឯកសារ «${file.name}» រួចរាល់ — ចុច «ចាប់ផ្ដើមនាំចូល»!`, 'success');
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
      }>('/api/homeroom/live-sheet/discover', { url: cleanUrl });
      const tabs = Array.isArray(res.tabs) ? res.tabs : [];
      setDiscoveredTabs(tabs);
      if (res.success && tabs.length > 0) {
        if (!liveLinkGid.trim() && !liveLinkSheetName.trim()) {
          const preferred =
            tabs.find((t) =>
              /student|infor|សិស្ស|បញ្ជីឈ្មោះ|បញ្ជីសិស្ស/i.test(t.name)
            ) || tabs[0];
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
        'ការភ្ជាប់ Link ក្នុងរបៀប Mirror (Replace) នឹងធ្វើបច្ចុប្បន្នភាពបញ្ជីសិស្សឱ្យដូចក្នុង Link (រក្សាទុករូបភាព និងប្រវត្តិពិនិត្យសុខភាពសិស្សដែលមានស្រាប់)។\n\nតើអ្នកយល់ព្រមភ្ជាប់ និងទាញយកឥឡូវដែរឬទេ?',
        'បញ្ជាក់ការភ្ជាប់ Link ទិន្នន័យសិស្ស'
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
      }>('/api/homeroom/live-sheet/config', {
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
        notify(res.message || 'បានភ្ជាប់ Link ទិន្នន័យសិស្សជោគជ័យ!', 'success');
        await loadHomeroom();
        onDataChanged?.();
      } else {
        notify(res.message || 'មិនអាចទាញយកទិន្នន័យពី Link បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការភ្ជាប់ Link!', 'error');
    } finally {
      setSavingLiveLink(false);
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
      }>('/api/homeroom/live-sheet/sync', { force: true });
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
        await loadHomeroom();
        onDataChanged?.();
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
      'តើអ្នកពិតជាចង់ផ្ដាច់តំណ Link ទិន្នន័យសិស្សមែនទេ? (ទិន្នន័យសិស្សដែលមានក្នុងប្រព័ន្ធស្រាប់នឹងមិនត្រូវបានលុបឡើយ)',
      'បញ្ជាក់ការផ្ដាច់ Link'
    );
    if (!ok) return;
    setSavingLiveLink(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        config?: StudentLiveSheetConfig | null;
      }>('/api/homeroom/live-sheet/config', { disconnect: true });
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

  const handleExportStudentsCsv = () => {
    const csvHeaders = [
      'អត្តលេខ',
      'លេខកូដ GEIP',
      'គោត្តនាម និងនាម',
      'អក្សរឡាតាំង',
      'ភេទ',
      'ថ្ងៃខែឆ្នាំកំណើត',
      'ថ្នាក់',
      'ជម្រើសថ្នាក់',
      'សញ្ជាតិ',
      'ជនជាតិ',
      'ទីកន្លែងកំណើត',
      'អាសយដ្ឋានបច្ចុប្បន្ន',
      'ទូរសព្ទសិស្ស',
      'ឈ្មោះឪពុក',
      'មុខរបរឪពុក',
      'ទូរសព្ទឪពុក',
      'ឈ្មោះម្ដាយ',
      'មុខរបរម្ដាយ',
      'ទូរសព្ទម្ដាយ',
      'អាណាព្យាបាល',
      'ទូរសព្ទអាណាព្យាបាល',
      'លេខប័ណ្ណក្រីក្រ',
      'ស្ថានភាព',
      'កម្មវិធីជួយ / លំបាកពិសេស',
      'សាលាចាស់',
      'ការស្នាក់នៅ',
      'ចម្ងាយពីសាលា',
      'វេនសិក្សា',
      'ថ្ងៃចូលរៀន',
      'កំណត់សម្គាល់',
    ];
    const esc = (v: string) => {
      const s = String(v || '');
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const lines = [csvHeaders.map(esc).join(',')].concat(
      filteredStudents.map((s) => {
        const guardianName =
          s.profile?.guardianName || [s.values?.[7], s.values?.[9]].find((x) => Boolean(x?.trim())) || '';
        const addr =
          formatCambodiaAddress(s.profile?.currentAddress) || s.address || s.values?.[6] || '';
        const supportSummary = [
          s.values?.[11] || s.profile?.orphan || '',
          s.values?.[12] || s.profile?.poverty || '',
          s.values?.[13] || s.profile?.disability || '',
          s.values?.[14] || s.profile?.health || '',
          s.values?.[15] || s.profile?.familyDiff || '',
        ]
          .filter(Boolean)
          .join(' • ');
        return [
          s.studentId,
          s.profile?.geipId || '',
          s.studentName,
          s.profile?.nameLatin || '',
          s.gender,
          s.dob,
          s.className,
          normalizeClassTrack(s.profile?.classTrack),
          s.profile?.nationality || '',
          s.profile?.ethnicity || '',
          formatCambodiaAddress(s.profile?.birthPlace),
          addr,
          s.profile?.studentPhone || '',
          s.values?.[7] || '',
          s.values?.[8] || '',
          s.profile?.fatherPhone || '',
          s.values?.[9] || '',
          s.values?.[10] || '',
          s.profile?.motherPhone || '',
          guardianName,
          s.profile?.guardianPhone || s.parentPhone || s.values?.[5] || '',
          s.profile?.poorCardNo || '',
          normalizeStudentStatus(s.profile?.studentStatus),
          supportSummary || 'ធម្មតា',
          s.profile?.previousSchool || '',
          s.profile?.residenceType || '',
          s.profile?.distanceToSchool || '',
          s.profile?.shift || '',
          s.profile?.enrollmentDate || '',
          s.profile?.note || '',
        ]
          .map(esc)
          .join(',');
      })
    );
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `students_${classFilter === 'ALL' ? 'all' : classFilter}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openNewStudent = () => {
    setEditingStu(null);
    const blank = new Array(16).fill('');
    const defaultCls = classFilter !== 'ALL' ? classFilter : allClassesInScope[0] || '7A';
    const defaultGrade = extractGradeNumber(defaultCls);
    const defaultTrack =
      defaultGrade !== null && defaultGrade >= 10 && defaultGrade <= 12
        ? normalizeClassTrack(classTracks[defaultCls.trim().toUpperCase()] || '')
        : 'មិនមាន';
    blank[2] = 'ប្រុស';
    blank[4] = defaultCls;
    setStuValues(blank);
    setStuStatus('សិស្សឡើងថ្នាក់');
    setStuClassTrack(defaultTrack);
    setStuNote('');
    setStuScholarshipType('');
    setStuScholarshipCustom('');
    setStuBirthPlace(emptyStructuredAddress());
    setStuCurrentAddress(emptyStructuredAddress());
    setStuPhoto('');
    setStuHealthProfile({});
    setStuExtraProfile({});
    setStuModalOpen(true);
  };

  const openEditStudent = (stu: StudentRecord) => {
    setViewingStudent(null);
    setEditingStu(stu);
    const padded = [...(stu.values || [])];
    while (padded.length < 16) padded.push('');
    padded[0] = padded[0] || stu.studentId;
    padded[1] = padded[1] || stu.studentName;
    padded[2] = padded[2] || stu.gender;
    padded[3] = padded[3] || stu.dob;
    padded[4] = padded[4] || stu.className;
    padded[5] = padded[5] || stu.parentPhone;
    padded[6] = padded[6] || stu.address;
    padded[11] = padded[11] || stu.profile?.orphan || '';
    padded[12] = padded[12] || stu.profile?.poverty || '';
    padded[13] = padded[13] || stu.profile?.disability || '';
    padded[14] = padded[14] || stu.profile?.health || '';
    padded[15] = padded[15] || stu.profile?.familyDiff || '';
    setStuValues(padded);
    setStuStatus(normalizeStudentStatus(stu.profile?.studentStatus));
    setStuClassTrack(normalizeClassTrack(stu.profile?.classTrack));
    setStuNote(stu.profile?.note || '');
    const savedType = (stu.profile?.scholarshipType || '').trim();
    const savedCustom = (stu.profile?.scholarshipCustom || '').trim();
    if (savedType && !(SCHOLARSHIP_PRESET_TYPES as readonly string[]).includes(savedType)) {
      setStuScholarshipType('ផ្សេងៗ');
      setStuScholarshipCustom(savedType);
    } else {
      setStuScholarshipType(savedType);
      setStuScholarshipCustom(savedCustom);
    }
    setStuBirthPlace(
      hasAnyAddressPart(stu.profile?.birthPlace)
        ? sanitizeStructuredAddress(stu.profile?.birthPlace)
        : emptyStructuredAddress()
    );
    setStuCurrentAddress(
      hasAnyAddressPart(stu.profile?.currentAddress)
        ? sanitizeStructuredAddress(stu.profile?.currentAddress)
        : parseCambodiaAddress(padded[6] || stu.address || '')
    );
    setStuPhoto(stu.profile?.photo || '');
    setStuHealthProfile(
      stu.profile?.healthProfile
        ? {
            ...stu.profile.healthProfile,
            checkups: [...(stu.profile.healthProfile.checkups || [])],
          }
        : {}
    );
    setStuExtraProfile({
      geipId: stu.profile?.geipId || '',
      nameLatin: stu.profile?.nameLatin || '',
      nationality: stu.profile?.nationality || '',
      ethnicity: stu.profile?.ethnicity || '',
      religion: stu.profile?.religion || '',
      studentPhone: stu.profile?.studentPhone || '',
      fatherPhone: stu.profile?.fatherPhone || '',
      motherPhone: stu.profile?.motherPhone || '',
      guardianName: stu.profile?.guardianName || '',
      guardianJob: stu.profile?.guardianJob || '',
      guardianPhone: stu.profile?.guardianPhone || '',
      guardianRelation: stu.profile?.guardianRelation || '',
      poorCardNo: stu.profile?.poorCardNo || '',
      previousSchool: stu.profile?.previousSchool || '',
      previousClass: stu.profile?.previousClass || '',
      residenceType: stu.profile?.residenceType || '',
      distanceToSchool: stu.profile?.distanceToSchool || '',
      shift: stu.profile?.shift || '',
      enrollmentDate: stu.profile?.enrollmentDate || '',
      slowLearnerSupport: stu.profile?.slowLearnerSupport || '',
      pisaEligibleNote: stu.profile?.pisaEligibleNote || '',
      linkFields: stu.profile?.linkFields,
    });
    setStuModalOpen(true);
  };

  const handleStudentPhotoConfirmed = async (dataUrl: string) => {
    if (!stuPhotoTarget) return;
    if (stuPhotoTarget.mode === 'form') {
      setStuPhoto(dataUrl);
      setStuPhotoTarget(null);
      notify('បានភ្ជាប់រូបថតកាតសិស្សរួចរាល់ — សូមចុច «រក្សាទុកសិស្ស» ដើម្បីរក្សាទុក!', 'success');
      return;
    }

    const targetStu = stuPhotoTarget.student;
    setSavingStuPhoto(true);
    try {
      const res = await apiPost<{ success: boolean; message?: string; record?: StudentRecord; photo?: string }>(
        '/api/homeroom/student/photo',
        { id: targetStu.id, photoUrl: dataUrl }
      );
      if (res.success) {
        const savedPhoto = res.photo || dataUrl;
        setRecords((prev) =>
          prev.map((r) =>
            r.id === targetStu.id
              ? { ...r, profile: { ...(r.profile || {}), photo: savedPhoto } }
              : r
          )
        );
        if (editingStu?.id === targetStu.id) {
          setStuPhoto(savedPhoto);
        }
        setStuPhotoTarget(null);
        notify(res.message || 'បានរក្សាទុករូបថតកាតសិស្សជោគជ័យ!', 'success');
        onDataChanged?.();
      } else {
        notify(res.message || 'មិនអាចរក្សាទុករូបថតកាតសិស្សបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុករូបថតកាតសិស្ស!', 'error');
    } finally {
      setSavingStuPhoto(false);
    }
  };

  const buildPaddedStudentValues = (stu: StudentRecord): string[] => {
    const padded = [...(stu.values || [])];
    while (padded.length < 16) padded.push('');
    padded[0] = padded[0] || stu.studentId;
    padded[1] = padded[1] || stu.studentName;
    padded[2] = padded[2] || stu.gender;
    padded[3] = padded[3] || stu.dob;
    padded[4] = padded[4] || stu.className;
    padded[5] = padded[5] || stu.parentPhone;
    padded[6] = padded[6] || stu.address;
    padded[11] = padded[11] || stu.profile?.orphan || '';
    padded[12] = padded[12] || stu.profile?.poverty || '';
    padded[13] = padded[13] || stu.profile?.disability || '';
    padded[14] = padded[14] || stu.profile?.health || '';
    padded[15] = padded[15] || stu.profile?.familyDiff || '';
    return padded;
  };

  const handleQuickStatusChange = async (stu: StudentRecord, nextStatus: StudentStatusKey) => {
    const prevStatus = normalizeStudentStatus(stu.profile?.studentStatus);
    if (prevStatus === nextStatus) return;

    const padded = buildPaddedStudentValues(stu);
    setUpdatingStatusId(stu.id);
    setRecords((prev) =>
      prev.map((r) =>
        r.id === stu.id ? { ...r, profile: { ...r.profile, studentStatus: nextStatus } } : r
      )
    );
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/student', {
        id: stu.id,
        values: padded,
        profile: {
          orphan: padded[11] || '',
          poverty: padded[12] || '',
          disability: padded[13] || '',
          health: padded[14] || '',
          familyDiff: padded[15] || '',
          studentStatus: nextStatus,
          note: stu.profile?.note || '',
        },
      });
      if (!res.success) {
        setRecords((prev) =>
          prev.map((r) =>
            r.id === stu.id ? { ...r, profile: { ...r.profile, studentStatus: prevStatus } } : r
          )
        );
        notify(res.message || 'មិនអាចប្ដូរស្ថានភាពសិស្សបានទេ!', 'error');
      } else {
        onDataChanged?.();
      }
    } catch (err: any) {
      setRecords((prev) =>
        prev.map((r) =>
          r.id === stu.id ? { ...r, profile: { ...r.profile, studentStatus: prevStatus } } : r
        )
      );
      notify(err?.message || 'មានបញ្ហាក្នុងការប្ដូរស្ថានភាពសិស្ស!', 'error');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleQuickClassTrackChange = async (stu: StudentRecord, rawNextTrack: string) => {
    const nextTrack = normalizeClassTrack(rawNextTrack);
    const prevTrack = normalizeClassTrack(stu.profile?.classTrack);
    if (prevTrack === nextTrack) return;

    const padded = buildPaddedStudentValues(stu);
    const savedValue = nextTrack === 'មិនមាន' ? '' : nextTrack;
    setUpdatingTrackId(stu.id);
    setRecords((prev) =>
      prev.map((r) =>
        r.id === stu.id
          ? {
              ...r,
              profile: {
                ...(r.profile || {}),
                classTrack: savedValue || undefined,
              },
            }
          : r
      )
    );
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/student', {
        id: stu.id,
        values: padded,
        profile: {
          orphan: padded[11] || '',
          poverty: padded[12] || '',
          disability: padded[13] || '',
          health: padded[14] || '',
          familyDiff: padded[15] || '',
          studentStatus: normalizeStudentStatus(stu.profile?.studentStatus),
          classTrack: savedValue,
          note: stu.profile?.note || '',
        },
      });
      if (!res.success) {
        setRecords((prev) =>
          prev.map((r) =>
            r.id === stu.id
              ? {
                  ...r,
                  profile: {
                    ...(r.profile || {}),
                    classTrack: prevTrack === 'មិនមាន' ? undefined : prevTrack,
                  },
                }
              : r
          )
        );
        notify(res.message || 'មិនអាចប្ដូរជម្រើសថ្នាក់សិស្សបានទេ!', 'error');
      } else {
        onDataChanged?.();
      }
    } catch (err: any) {
      setRecords((prev) =>
        prev.map((r) =>
          r.id === stu.id
            ? {
                ...r,
                profile: {
                  ...(r.profile || {}),
                  classTrack: prevTrack === 'មិនមាន' ? undefined : prevTrack,
                },
              }
            : r
        )
      );
      notify(err?.message || 'មានបញ្ហាក្នុងការប្ដូរជម្រើសថ្នាក់សិស្ស!', 'error');
    } finally {
      setUpdatingTrackId(null);
    }
  };

  const handleSaveClassTrack = async () => {
    if (!selectedTrackClass) {
      notify('សូមជ្រើសរើសថ្នាក់ទី ១០ ដល់ ១២ ជាមុនសិន!', 'warning');
      return;
    }
    setSavingClassTrack(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message: string;
        classTracks?: Record<string, string>;
      }>('/api/homeroom/class-track', {
        className: selectedTrackClass,
        classTrack: selectedTrackDraft,
        applyToStudents: applyTrackToStudents,
        userName: user.nameKh,
      });
      if (res.success) {
        notify(res.message, 'success');
        if (res.classTracks) {
          setClassTracks(res.classTracks);
        }
        await loadHomeroom();
        onDataChanged?.();
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកជម្រើសថ្នាក់បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកជម្រើសថ្នាក់!', 'error');
    } finally {
      setSavingClassTrack(false);
    }
  };

  const handleQuickNoteSave = async (stu: StudentRecord, rawNote: string) => {
    const nextNote = rawNote.trim();
    const prevNote = (stu.profile?.note || '').trim();
    if (nextNote === prevNote) return;

    const padded = buildPaddedStudentValues(stu);
    setSavingNoteId(stu.id);
    setRecords((prev) =>
      prev.map((r) =>
        r.id === stu.id ? { ...r, profile: { ...r.profile, note: nextNote } } : r
      )
    );
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/student', {
        id: stu.id,
        values: padded,
        profile: {
          orphan: padded[11] || '',
          poverty: padded[12] || '',
          disability: padded[13] || '',
          health: padded[14] || '',
          familyDiff: padded[15] || '',
          studentStatus: normalizeStudentStatus(stu.profile?.studentStatus),
          note: nextNote,
        },
      });
      if (!res.success) {
        setRecords((prev) =>
          prev.map((r) =>
            r.id === stu.id ? { ...r, profile: { ...r.profile, note: prevNote } } : r
          )
        );
        notify(res.message || 'មិនអាចរក្សាទុកកំណត់សម្គាល់បានទេ!', 'error');
      } else {
        onDataChanged?.();
      }
    } catch (err: any) {
      setRecords((prev) =>
        prev.map((r) =>
          r.id === stu.id ? { ...r, profile: { ...r.profile, note: prevNote } } : r
        )
      );
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកកំណត់សម្គាល់!', 'error');
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stuValues[1]?.trim() || !stuValues[4]?.trim()) {
      notify('សូមបញ្ចូលឈ្មោះសិស្ស និងថ្នាក់ទី!', 'warning');
      return;
    }
    const cleanBirthPlace = sanitizeStructuredAddress(stuBirthPlace);
    const cleanCurrentAddr = sanitizeStructuredAddress(stuCurrentAddress);
    const formattedCurrentAddr = formatCambodiaAddress(cleanCurrentAddr);
    const nextValues = [...stuValues];
    nextValues[6] = formattedCurrentAddr;

    const gradeNumForSave = extractGradeNumber(nextValues[4] || '');
    const isHighSchoolSave = gradeNumForSave !== null && gradeNumForSave >= 10 && gradeNumForSave <= 12;

    setSavingStu(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/student', {
        id: editingStu?.id || null,
        values: nextValues,
        profile: {
          orphan: nextValues[11] || '',
          poverty: nextValues[12] || '',
          disability: nextValues[13] || '',
          health: nextValues[14] || '',
          healthProfile: stuHealthProfile,
          familyDiff: nextValues[15] || '',
          studentStatus: stuStatus,
          classTrack: isHighSchoolSave ? (stuClassTrack === 'មិនមាន' ? '' : stuClassTrack) : '',
          note: stuNote.trim(),
          photo: stuPhoto,
          scholarshipType: stuScholarshipType.trim(),
          scholarshipCustom: stuScholarshipType === 'ផ្សេងៗ' ? stuScholarshipCustom.trim() : '',
          birthPlace: hasAnyAddressPart(cleanBirthPlace) ? cleanBirthPlace : emptyStructuredAddress(),
          currentAddress: hasAnyAddressPart(cleanCurrentAddr) ? cleanCurrentAddr : emptyStructuredAddress(),
          geipId: (stuExtraProfile.geipId || '').trim(),
          nameLatin: (stuExtraProfile.nameLatin || '').trim(),
          nationality: (stuExtraProfile.nationality || '').trim(),
          ethnicity: (stuExtraProfile.ethnicity || '').trim(),
          religion: (stuExtraProfile.religion || '').trim(),
          studentPhone: (stuExtraProfile.studentPhone || '').trim(),
          fatherPhone: (stuExtraProfile.fatherPhone || '').trim(),
          motherPhone: (stuExtraProfile.motherPhone || '').trim(),
          guardianName: (stuExtraProfile.guardianName || '').trim(),
          guardianJob: (stuExtraProfile.guardianJob || '').trim(),
          guardianPhone: (stuExtraProfile.guardianPhone || '').trim(),
          guardianRelation: (stuExtraProfile.guardianRelation || '').trim(),
          poorCardNo: (stuExtraProfile.poorCardNo || '').trim(),
          previousSchool: (stuExtraProfile.previousSchool || '').trim(),
          previousClass: (stuExtraProfile.previousClass || '').trim(),
          residenceType: (stuExtraProfile.residenceType || '').trim(),
          distanceToSchool: (stuExtraProfile.distanceToSchool || '').trim(),
          shift: (stuExtraProfile.shift || '').trim(),
          enrollmentDate: (stuExtraProfile.enrollmentDate || '').trim(),
          slowLearnerSupport: (stuExtraProfile.slowLearnerSupport || '').trim(),
          pisaEligibleNote: (stuExtraProfile.pisaEligibleNote || '').trim(),
          ...(stuExtraProfile.linkFields ? { linkFields: stuExtraProfile.linkFields } : {}),
        },
      });
      if (res.success) {
        notify(res.message, 'success');
        setStuModalOpen(false);
        await loadHomeroom();
        onDataChanged?.();
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកព័ត៌មានសិស្សបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកព័ត៌មានសិស្ស!', 'error');
    } finally {
      setSavingStu(false);
    }
  };

  const handleDeleteStudent = async (stu: StudentRecord) => {
    const ok = await confirmAction(`តើអ្នកចង់លុបឈ្មោះសិស្ស «${stu.studentName}» មែនទេ?`);
    if (!ok) return;
    try {
      const res = await apiDelete<{ success: boolean; message: string }>(`/api/homeroom/student/${stu.id}`);
      if (res.success) {
        notify(res.message || 'បានលុបឈ្មោះសិស្សរួចរាល់!', 'success');
        await loadHomeroom();
        onDataChanged?.();
      } else {
        notify(res.message || 'មិនអាចលុបឈ្មោះសិស្សបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការលុបឈ្មោះសិស្ស!', 'error');
    }
  };

  // Unified normalized lookup map for monthly entries
  const monthlyMap = useMemo(() => {
    const map = new Map<string, StudentMonthlyEntry>();
    monthlyEntries.forEach((e) => {
      map.set(makeMonthlyKey(e.className, e.studentName, e.month), e);
    });
    return map;
  }, [monthlyEntries]);

  const dirtyCountForActiveMonth = useMemo(() => {
    const suffix = `|${activeMonth}`;
    return Object.keys(dirtyMonthlyKeys).filter((k) => dirtyMonthlyKeys[k] && k.endsWith(suffix)).length;
  }, [dirtyMonthlyKeys, activeMonth]);

  const updateMonthlyCell = (stu: StudentRecord, field: 'grade' | 'absent', val: string | number) => {
    const normKey = makeMonthlyKey(stu.className, stu.studentName, activeMonth);
    setDirtyMonthlyKeys((prev) => ({ ...prev, [normKey]: true }));
    setMonthlyEntries((prev) => {
      const idx = prev.findIndex(
        (e) => makeMonthlyKey(e.className, e.studentName, e.month) === normKey
      );
      const nextAbsent = field === 'absent' ? Math.max(0, Number(val) || 0) : undefined;
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          studentId: stu.studentId || next[idx].studentId || '',
          [field]: field === 'absent' ? nextAbsent : String(val),
        };
        return next;
      }
      return [
        ...prev,
        {
          academicYear: academicYear.trim(),
          month: activeMonth,
          className: stu.className,
          studentId: stu.studentId || '',
          studentName: stu.studentName,
          grade: field === 'grade' ? String(val) : '',
          absent: field === 'absent' ? nextAbsent || 0 : 0,
        },
      ];
    });
  };

  // Toggle multi-month selection
  const toggleMonthCheck = (m: string) => {
    setSelectedMonths((prev) => {
      if (prev.includes(m)) {
        const next = prev.filter((x) => x !== m);
        return next.length > 0 ? next : [m];
      }
      return [...prev, m];
    });
  };

  // Multi-month Grade-by-Class Summary Panel (including grade/level/school subtotals)
  const monthsForSummary = selectedMonths.length > 0 ? selectedMonths : [activeMonth];
  const monthsSummaryLabel = useMemo(
    () => monthsForSummary.map((m) => KH_MONTHS[Number(m) - 1] || m).join(', '),
    [monthsForSummary]
  );

  const classGradeSummary = useMemo(() => {
    const buckets = buildGroupedBuckets(records);
    return buckets.map((b) => {
      const gradeCounts: Record<string, { t: number; f: number }> = {};
      HM_GRADES.forEach((g) => {
        gradeCounts[g] = { t: 0, f: 0 };
      });
      let femTotal = 0;
      let absTotal = 0;
      let gradedCount = 0;
      b.subset.forEach((s) => {
        const fem = isFemStr(s.gender);
        if (fem) femTotal++;
        monthsForSummary.forEach((mCode) => {
          const entry = monthlyMap.get(makeMonthlyKey(s.className, s.studentName, mCode));
          if (entry?.grade && gradeCounts[entry.grade]) {
            gradeCounts[entry.grade].t++;
            gradedCount++;
            if (fem) gradeCounts[entry.grade].f++;
          }
          absTotal += Number(entry?.absent) || 0;
        });
      });
      return {
        label: b.label,
        tier: b.tier,
        total: b.subset.length,
        female: femTotal,
        gradedCount,
        gradeCounts,
        absTotal,
      };
    });
  }, [buildGroupedBuckets, records, monthlyMap, monthsForSummary]);

  const activeMonthStats = useMemo(() => {
    let graded = 0;
    let absents = 0;
    scopedByClassRecords.forEach((s) => {
      const entry = monthlyMap.get(makeMonthlyKey(s.className, s.studentName, activeMonth));
      if (entry?.grade) graded++;
      absents += Number(entry?.absent) || 0;
    });
    return { graded, total: scopedByClassRecords.length, absents };
  }, [scopedByClassRecords, monthlyMap, activeMonth]);

  const handleSaveMonthly = async () => {
    setSavingMonthly(true);
    try {
      // Include all students in scope that have data OR were edited/cleared in activeMonth
      const items = records
        .map((s) => {
          const key = makeMonthlyKey(s.className, s.studentName, activeMonth);
          const entry = monthlyMap.get(key);
          const isDirty = Boolean(dirtyMonthlyKeys[key]);
          if (!isDirty && (!entry || (!entry.grade && (Number(entry.absent) || 0) === 0))) {
            return null;
          }
          return {
            className: s.className,
            studentId: s.studentId || '',
            studentName: s.studentName,
            grade: entry?.grade || '',
            absent: Number(entry?.absent) || 0,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (items.length === 0) {
        notify('មិនមានទិន្នន័យនិទ្ទេស ឬអវត្តមានត្រូវរក្សាទុកសម្រាប់ខែនេះទេ!', 'info');
        return;
      }

      const res = await apiPost<{
        success: boolean;
        message: string;
        entries?: StudentMonthlyEntry[];
      }>('/api/homeroom/monthly', {
        academicYear: academicYear.trim(),
        month: activeMonth,
        items,
      });
      if (res.success) {
        if (Array.isArray(res.entries)) {
          setMonthlyEntries(res.entries);
        } else {
          await loadMonthly();
        }
        setDirtyMonthlyKeys((prev) => {
          const next = { ...prev };
          const suffix = `|${activeMonth}`;
          Object.keys(next).forEach((k) => {
            if (k.endsWith(suffix)) delete next[k];
          });
          return next;
        });
        notify(res.message, 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុករបាយការណ៍ប្រចាំខែបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុករបាយការណ៍ប្រចាំខែ!', 'error');
    } finally {
      setSavingMonthly(false);
    }
  };

  const tierRowClass = (tier: 'class' | 'grade' | 'level' | 'grand') => {
    if (tier === 'grand') return 'bg-indigo-100 font-extrabold text-indigo-950';
    if (tier === 'level') return 'bg-blue-50 font-bold text-blue-950';
    if (tier === 'grade') return 'bg-amber-50/70 font-bold text-slate-900';
    return '';
  };

  const homeroomSectionsRaw = [
    {
      id: 'studentInfo' as HomeroomMainSection,
      num: '១',
      label: 'ព័ត៌មានសិស្ស',
      desc: 'បញ្ជីសិស្ស ស្ថិតិតាមអាយុ គ្រួសារក្រីក្រ និទ្ទេសប្រចាំខែ និងកាតសិស្ស QR',
      colorKey: 'violet',
      icon: Users,
    },
    {
      id: 'exams' as HomeroomMainSection,
      num: '២',
      label: 'ការប្រឡង',
      desc: 'បញ្ចូលពិន្ទុប្រឡងប្រចាំខែ និងឆមាស រៀបចំចំណាត់ថ្នាក់',
      colorKey: 'indigo',
      icon: BookOpen,
    },
    {
      id: 'reports' as HomeroomMainSection,
      num: '៣',
      label: 'របាយការណ៍',
      desc: 'របាយការណ៍លទ្ធផលសិក្សា តារាងប្រៀបធៀប និងទម្រង់ផ្លូវការ A4',
      colorKey: 'emerald',
      icon: FileBarChart2,
    },
    {
      id: 'attendance' as HomeroomMainSection,
      num: '៤',
      label: 'ការស្រង់វត្តមានសិស្ស',
      desc: 'ស្រង់វត្តមានសិស្សប្រចាំថ្ងៃតាមថ្នាក់ និងរបាយការណ៍អវត្តមាន',
      colorKey: 'cyan',
      icon: CalendarCheck,
    },
    {
      id: 'scholarship' as HomeroomMainSection,
      num: '៥',
      label: 'អាហារូបករណ៍សិស្ស',
      desc: 'គ្រប់គ្រងបញ្ជីសិស្សទទួលអាហារូបករណ៍ និងប័ណ្ណសម្គាល់',
      colorKey: 'amber',
      icon: Award,
    },
    {
      id: 'discipline' as HomeroomMainSection,
      num: '៦',
      label: 'វិន័យ ប័ណ្ណសរសើរ & Report Card',
      desc: 'កត់ត្រាវិន័យ អំពើល្អ ចេញប័ណ្ណសរសើរ និងសៀវភៅតាមដានសិស្ស',
      colorKey: 'rose',
      icon: Award,
    },
    {
      id: 'council' as HomeroomMainSection,
      num: '៧',
      label: 'ក្រុមប្រឹក្សាសិស្ស (១៥+៥)',
      desc: 'រចនាសម្ព័ន្ធក្រុមប្រឹក្សាថ្នាក់រៀន ១៥+៥ និងសមាជិកក្រុម',
      colorKey: 'teal',
      icon: Users,
    },
    {
      id: 'inventory' as HomeroomMainSection,
      num: '៨',
      label: 'បញ្ជីសារពើភណ្ឌ',
      desc: 'សម្ភារៈ និងតុ កៅអីក្នុងបន្ទប់រៀនប្រចាំថ្នាក់',
      colorKey: 'cyan',
      icon: Package,
    },
    {
      id: 'inspection' as HomeroomMainSection,
      num: '៩',
      label: 'កំណត់ត្រាអធិការកិច្ច',
      desc: 'តាមដានលទ្ធផលអធិការកិច្ច ផែនការ សំណើ និងស្វ័យវាយតម្លៃ',
      colorKey: 'teal',
      icon: ClipboardCheck,
    },
    {
      id: 'textbooks' as HomeroomMainSection,
      num: '១០',
      label: 'បញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោល',
      desc: 'គ្រប់គ្រងការខ្ចី និងសងសៀវភៅសិក្សាគោលរបស់សិស្ស',
      colorKey: 'blue',
      icon: BookOpen,
    },
    {
      id: 'health' as HomeroomMainSection,
      num: '១១',
      label: 'តាមដានសុខភាពសិស្ស',
      desc: 'ទម្ងន់ កម្ពស់ BMI វ៉ាក់សាំង និងការថែទាំសុខភាពសិស្ស',
      colorKey: 'rose',
      icon: HeartPulse,
    },
    {
      id: 'lessonProgress' as HomeroomMainSection,
      num: '១២',
      label: 'ស្រង់ភាគរយមេរៀនតាមមុខវិជ្ជា',
      desc: 'តាមដានវឌ្ឍនភាពបង្រៀន និងភាគរយមេរៀនតាមមុខវិជ្ជា',
      colorKey: 'indigo',
      icon: BookOpenCheck,
    },
  ].filter(
    (sec) =>
      !isTeachingOnly ||
      sec.id === 'attendance' ||
      sec.id === 'inspection' ||
      sec.id === 'lessonProgress'
  );

  const homeroomLauncherItems: LauncherItem[] = homeroomSectionsRaw.map((sec) => ({
    id: sec.id,
    label: `${sec.num}. ${sec.label}`,
    desc: sec.desc,
    icon: sec.icon,
    colorKey: sec.colorKey,
  }));

  const activeHomeroomLabel =
    homeroomLauncherItems.find((x) => x.id === mainSection)?.label || 'គ្រប់គ្រងគ្រូបន្ទុកថ្នាក់';

  const homeroomClassControls = (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={classFilter}
        onChange={(e) => setClassFilter(e.target.value)}
        className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold"
      >
        <option value="ALL">
          {user.isAdmin
            ? `គ្រប់ថ្នាក់ (${toKhmerNum(records.length)} នាក់)`
            : isTeachingOnly
            ? `គ្រប់ថ្នាក់បង្រៀន (${toKhmerNum(attendanceClasses.length)})`
            : mainSection === 'attendance' && teachingClasses.length > 0
            ? `គ្រប់ថ្នាក់បន្ទុក & បង្រៀន (${toKhmerNum(attendanceClasses.length)})`
            : `គ្រប់ថ្នាក់បន្ទុក (${toKhmerNum(assignedClasses.length)})`}
        </option>
        {topClassOptions.map((c) => (
          <option key={c} value={c}>
            ថ្នាក់ទី {c}
          </option>
        ))}
      </select>
      {!isTeachingOnly && (
        <button
          type="button"
          onClick={() => {
            setMainSection('studentInfo');
            setSubTab('ageSummary');
            setShowLauncher(false);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 ${
            !showLauncher && mainSection === 'studentInfo' && subTab === 'ageSummary'
              ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
              : 'bg-blue-50 hover:bg-blue-100 text-blue-900 border-blue-300'
          }`}
        >
          <Table2 className="w-3.5 h-3.5 shrink-0" />
          <span>ចំនួនសិស្សតាមអាយុ</span>
        </button>
      )}
      {!isTeachingOnly && user.isAdmin && (
        <>
          <button
            type="button"
            onClick={() => {
              setMainSection('studentInfo');
              setImportPanelTab('link');
              setImportOpen((v) => (importPanelTab === 'link' ? !v : true));
              setShowLauncher(false);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              liveSheetConfig?.enabled
                ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                : 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>{liveSheetConfig?.enabled ? 'Link Auto-Sync' : 'ភ្ជាប់ Link សិស្ស'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMainSection('studentInfo');
              setImportPanelTab('paste');
              setImportOpen((v) => (importPanelTab === 'paste' ? !v : true));
              setShowLauncher(false);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>នាំចូល (CSV/TSV)</span>
          </button>
        </>
      )}
      {!isTeachingOnly && (
        <button
          type="button"
          onClick={openNewStudent}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>បន្ថែមសិស្ស</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="គ្រប់គ្រងគ្រូបន្ទុកថ្នាក់ & ស្ថិតិសិស្ស"
          subtitle={`សិស្សសរុប ${toKhmerNum(ownerStudentCounts.total)} នាក់ (ស្រី ${toKhmerNum(ownerStudentCounts.female)} នាក់) · ចុចប៊ូតុងមុខងារដើម្បីបើកទម្រង់ការងារ`}
          headerIcon={<Users className="w-6 h-6" />}
          headerColorKey="emerald"
          columns={isTeachingOnly ? 2 : 3}
          items={homeroomLauncherItems}
          topRightExtra={homeroomClassControls}
          onSelect={(id) => {
            setMainSection(id as HomeroomMainSection);
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="គ្រូបន្ទុកថ្នាក់"
            activeLabel={activeHomeroomLabel}
            rightExtra={homeroomClassControls}
          />
          <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pb-2 border-b border-slate-100">
              <span>
                {user.isAdmin
                  ? `គណនី ${user.nameKh} (${toKhmerNum(allClassesInScope.length)} ថ្នាក់)`
                  : isTeachingOnly
                  ? `គ្រូបង្រៀន ${user.nameKh} · ថ្នាក់បង្រៀន (ស្រង់វត្តមាន)៖ ${teachingClasses.join(', ') || 'មិនទាន់មានកាលវិភាគ'}`
                  : `ថ្នាក់បន្ទុករបស់ ${user.nameKh}៖ ${assignedClasses.join(', ') || 'មិនទាន់កំណត់ក្នុង INFOR (ជួរឈរ P)'}${
                      teachingClasses.length > 0
                        ? ` · ថ្នាក់បង្រៀន (ស្រង់វត្តមាន)៖ ${teachingClasses.join(', ')}`
                        : ''
                    }`}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-violet-50 border border-violet-200 text-violet-900 font-bold tabular-nums">
                  <span>សិស្សសរុប៖ {toKhmerNum(ownerStudentCounts.total)} នាក់</span>
                  <span aria-hidden="true" className="text-violet-300">|</span>
                  <span className="text-rose-700">ស្រី៖ {toKhmerNum(ownerStudentCounts.female)} នាក់</span>
                </span>
                {classFilter !== 'ALL' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 font-semibold tabular-nums">
                    ថ្នាក់ {classFilter}៖ {toKhmerNum(scopedStudentCounts.total)} (ស្រី {toKhmerNum(scopedStudentCounts.female)})
                  </span>
                )}
              </div>
            </div>

        {!isTeachingOnly && (
          <>
        {mainSection === 'studentInfo' && liveSheetConfig?.enabled && liveSheetConfig?.url && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-slate-700 min-w-0">
              {liveSheetConfig.lastStatus === 'error' ? (
                <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              )}
              <span className="font-bold text-slate-900 whitespace-nowrap">
                ទាញយកស្វ័យប្រវត្តិពី Link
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
              <div className="flex items-center gap-1.5 shrink-0">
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

        {mainSection === 'studentInfo' && user.isAdmin && importOpen && (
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
                  បិទភ្ជាប់ Link Google Sheet ឬ Link CSV ទិន្នន័យសិស្ស — រាល់ពេលទិន្នន័យក្នុង Google Sheet ត្រូវបានកែប្រែ បន្ថែម ឬលុប ប្រព័ន្ធនឹងទាញយក និងធ្វើបច្ចុប្បន្នភាពបញ្ជីសិស្សដោយស្វ័យប្រវត្តិ (ដោយរក្សាទុករូបភាព និងកំណត់ត្រាសុខភាពសិស្សដែលមានស្រាប់)។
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
                      placeholder="ឧ. Students ឬ បញ្ជីសិស្ស"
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
                      ជ្រើសរើស Tab ទិន្នន័យសិស្ស ({toKhmerNum(discoveredTabs.length)})៖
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
                      <option value="">-- ស្វែងរក Tab សិស្សដោយស្វ័យប្រវត្តិ --</option>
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
                    នាំចូលទិន្នន័យសិស្សច្រើននាក់ (CSV / Excel / Copy ពី Google Sheet)
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,.tsv,.txt,.xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        void handleLoadStudentFileToImport(f);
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
                      <option value="merge">បន្ថែម / ធ្វើបច្ចុប្បន្នភាព (Merge)</option>
                      <option value="replace">ជំនួសបញ្ជីសិស្សទាំងអស់ (Replace)</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="បិទភ្ជាប់ជួរឈ្មោះសិស្ស (CSV ឬ Tab-separated ២៣ ជួរឈរ / ១៦ ជួរឈរ / តារាងមានក្បាលជួរឈរ) នៅទីនេះ..."
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 font-mono text-[11px]"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleBulkImportStudents}
                    className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-violet-700 hover:bg-violet-800 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{importing ? 'កំពុងនាំចូល...' : 'ចាប់ផ្ដើមនាំចូល'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION 1 SUB-NAVIGATION: Student Info Subtabs */}
        {mainSection === 'studentInfo' && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-slate-100 p-1 rounded-xl">
            {[
              { id: 'students', label: 'បញ្ជីឈ្មោះសិស្ស' },
              { id: 'badges', label: 'ផ្លាកឈ្មោះសិស្ស (QR)' },
              { id: 'age', label: 'តាមអាយុ (៩-២៣)' },
              { id: 'ageSummary', label: 'ចំនួនសិស្សតាមអាយុ' },
              { id: 'vuln', label: 'សិស្សលំបាក' },
              { id: 'family', label: 'គ្រួសារលំបាក (P)' },
              { id: 'special', label: 'បញ្ជីកំព្រា/ក្រីក្រ/សុខភាព' },
              { id: 'monthly', label: 'បញ្ចូលនិទ្ទេសរហ័ស' },
              { id: 'gradeSummary', label: 'សរុបនិទ្ទេសចាស់' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id as HomeroomSubTab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  subTab === t.id
                    ? t.id === 'gradeSummary'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : t.id === 'ageSummary' || t.id === 'badges'
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'bg-violet-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {/* SECTION 2: EXAMS & GRADING */}
        {mainSection === 'exams' && (
          <HomeroomExamSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
            exams={examSheets}
            semesterConfigs={semesterConfigs}
            timetableSubjectsByClass={timetableSubjectsByClass}
            onSavedSheet={(sheet) => {
              setExamSheets((prev) => {
                const idx = prev.findIndex((s) => s.id === sheet.id);
                if (idx !== -1) {
                  const next = [...prev];
                  next[idx] = sheet;
                  return next;
                }
                return [...prev, sheet];
              });
              loadMonthly();
            }}
            onSavedSemesterConfig={(cfg) => {
              setSemesterConfigs((prev) => {
                const idx = prev.findIndex((c) => c.id === cfg.id);
                if (idx !== -1) {
                  const next = [...prev];
                  next[idx] = cfg;
                  return next;
                }
                return [...prev, cfg];
              });
            }}
            examLiveSheetConfig={examLiveSheetConfig}
            onExamLiveSheetConfigChange={setExamLiveSheetConfig}
            onSyncedSheets={(synced) => {
              if (!synced?.length) return;
              setExamSheets((prev) => {
                const next = [...prev];
                for (const sheet of synced) {
                  const idx = next.findIndex((s) => s.id === sheet.id);
                  if (idx !== -1) next[idx] = sheet;
                  else next.push(sheet);
                }
                return next;
              });
              loadMonthly();
            }}
          />
        )}

        {/* SECTION 3: REPORTS (Grade Distribution & Dropouts) */}
        {mainSection === 'reports' && (
          <HomeroomReportsSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
            exams={examSheets}
            semesterConfigs={semesterConfigs}
            monthlyEntries={monthlyEntries}
            dailyAttendance={studentAttendanceRecords}
            timetableSubjectsByClass={timetableSubjectsByClass}
          />
        )}
          </>
        )}

        {/* SECTION 4: STUDENT ATTENDANCE */}
        {((isTeachingOnly && mainSection !== 'inspection' && mainSection !== 'lessonProgress') ||
          mainSection === 'attendance') && (
          <HomeroomAttendanceSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={attendanceStudents}
            classes={attendanceClasses}
            homeroomClasses={user.isAdmin ? attendanceClasses : assignedClasses}
            teachingClasses={teachingClasses}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
            records={studentAttendanceRecords}
            onSavedRecords={(nextRecs) => {
              setStudentAttendanceRecords(nextRecs);
              loadMonthly();
            }}
          />
        )}

        {/* SECTION 9: INSPECTION RECORDS FOR TEACHING-ONLY STAFF */}
        {isTeachingOnly && mainSection === 'inspection' && (
          <TeacherInspectionRecordsPanel
            user={user}
            orgInfo={orgInfo}
            mode="teacher"
            assignedClasses={assignedClasses}
            teachingClasses={teachingClasses}
          />
        )}

        {/* SECTION 12: LESSON PROGRESS PERCENTAGE FOR TEACHING-ONLY STAFF */}
        {isTeachingOnly && mainSection === 'lessonProgress' && (
          <HomeroomLessonProgressSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            classes={attendanceClasses}
            selectedClass={classFilter}
          />
        )}

        {!isTeachingOnly && (
          <>
        {/* SECTION 5: STUDENT SCHOLARSHIPS */}
        {mainSection === 'scholarship' && (
          <div className="pt-1">
            <ScholarshipView
              user={user}
              orgInfo={orgInfo}
              activeAcademicYear={activeAcademicYear}
            />
          </div>
        )}

        {/* SECTION 6: DISCIPLINE, MERIT, HONOR CERTIFICATES & REPORT CARD PDF */}
        {mainSection === 'discipline' && (
          <HomeroomDisciplineAndCertsPanel
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
            monthlyEntries={monthlyEntries}
            examSheets={examSheets}
            dailyAttendance={studentAttendanceRecords}
          />
        )}

        {/* SECTION 7: MOEYS STUDENT COUNCIL (ក្រុមប្រឹក្សាសិស្ស ១៥+៥) */}
        {mainSection === 'council' && (
          <HomeroomStudentCouncilSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
          />
        )}

        {/* SECTION 8: CLASSROOM INVENTORY (បញ្ជីសារពើភណ្ឌ / តារាងសម្ភារៈ និងសង្ហារិម) */}
        {mainSection === 'inventory' && (
          <HomeroomInventorySection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
          />
        )}

        {/* SECTION 9: INSPECTION RECORDS (កំណត់ត្រាអធិការកិច្ច) */}
        {mainSection === 'inspection' && (
          <TeacherInspectionRecordsPanel
            user={user}
            orgInfo={orgInfo}
            mode="homeroom"
            assignedClasses={user.isAdmin ? allClassesInScope : assignedClasses}
            teachingClasses={teachingClasses}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
          />
        )}

        {/* SECTION 10: CORE TEXTBOOK BORROWING & RETURN REGISTER */}
        {mainSection === 'textbooks' && (
          <HomeroomTextbookSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
          />
        )}

        {/* SECTION 11: STUDENT HEALTH MONITORING TABLE & INDIVIDUAL HEALTH BOOK */}
        {mainSection === 'health' && (
          <HomeroomHealthSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            students={records}
            classes={allClassesInScope}
            selectedClass={classFilter}
            onChangeClass={(cls) => setClassFilter(cls)}
            initialStudentId={selectedHealthStudentId}
            onClearInitialStudent={() => setSelectedHealthStudentId(null)}
            onStudentUpdated={(updated) => {
              setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
            }}
            onRefreshStudents={loadHomeroom}
          />
        )}

        {/* SECTION 12: LESSON TEACHING PERCENTAGE BY SUBJECT FROM SCHEDULE */}
        {mainSection === 'lessonProgress' && (
          <HomeroomLessonProgressSection
            user={user}
            orgInfo={orgInfo}
            academicYear={academicYear}
            classes={allClassesInScope}
            selectedClass={classFilter}
          />
        )}

        {/* SECTION 1 SUBTAB CONTENT: Student List */}
        {mainSection === 'studentInfo' && subTab === 'students' && (
          <div className="space-y-3">
            {/* Inline Quick Google Sheet / CSV Link Bar for Admin (when Link drawer is closed and not yet linked) */}
            {!isTeachingOnly && user.isAdmin && !importOpen && !liveSheetConfig?.enabled && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 flex flex-wrap items-center gap-2">
                <Link2 className="w-4 h-4 text-indigo-700 shrink-0 ml-1" />
                <input
                  type="url"
                  value={liveLinkUrl}
                  onChange={(e) => setLiveLinkUrl(e.target.value)}
                  placeholder="បិទភ្ជាប់ Link Google Sheet ឬ CSV URL ដើម្បីទាញយកទិន្នន័យសិស្ស..."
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>{savingLiveLink ? 'កំពុងទាញយក...' : 'ទាញយកពី Link'}</span>
                </button>
              </div>
            )}

            {/* 4-Metric Student Summary Strip (Total, Female, PISA Eligible, Support Programs) */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => {
                  setGenderFilter('ALL');
                  setQuickRosterFilter('ALL');
                }}
                className={`text-left px-4 py-3 transition-colors ${
                  genderFilter === 'ALL' && quickRosterFilter === 'ALL'
                    ? 'bg-slate-50/90'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500">
                  សិស្សសរុប {classFilter !== 'ALL' ? `(ថ្នាក់ ${classFilter})` : '(ក្នុងដែនសមត្ថកិច្ច)'}
                </div>
                <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {toKhmerNum(scopedStudentCounts.total)} <span className="text-xs font-semibold text-slate-500">នាក់</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setGenderFilter((prev) => (prev === 'ស្រី' ? 'ALL' : 'ស្រី'))
                }
                className={`text-left px-4 py-3 transition-colors ${
                  genderFilter === 'ស្រី' ? 'bg-rose-50' : 'hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between gap-2">
                  <span>សិស្សស្រី</span>
                  <span className="tabular-nums text-rose-700 font-bold">
                    {scopedStudentCounts.total > 0
                      ? `${toKhmerNum(Math.round((scopedStudentCounts.female / scopedStudentCounts.total) * 100))}%`
                      : '០%'}
                  </span>
                </div>
                <div className="text-xl font-bold text-rose-700 tabular-nums mt-0.5">
                  {toKhmerNum(scopedStudentCounts.female)} <span className="text-xs font-semibold text-rose-500">នាក់</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickRosterFilter((prev) => (prev === 'PISA' ? 'ALL' : 'PISA'))
                }
                className={`text-left px-4 py-3 transition-colors ${
                  quickRosterFilter === 'PISA' ? 'bg-indigo-50' : 'hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500 flex items-center justify-between gap-2">
                  <span>មានលក្ខណៈសម្បត្តិ PISA</span>
                  <span className="font-mono text-[10px] text-indigo-700 tabular-nums">
                    {pisaStart.slice(0, 4)}–{pisaEnd.slice(0, 4)}
                  </span>
                </div>
                <div className="text-xl font-bold text-indigo-700 tabular-nums mt-0.5">
                  {toKhmerNum(scopedStudentCounts.pisa)} <span className="text-xs font-semibold text-indigo-500">នាក់</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickRosterFilter((prev) => (prev === 'SUPPORT' ? 'ALL' : 'SUPPORT'))
                }
                className={`text-left px-4 py-3 transition-colors ${
                  quickRosterFilter === 'SUPPORT' ? 'bg-amber-50' : 'hover:bg-slate-50'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500">
                  កម្មវិធីជួយសិស្ស / លំបាកពិសេស
                </div>
                <div className="text-xl font-bold text-amber-700 tabular-nums mt-0.5">
                  {toKhmerNum(scopedStudentCounts.support)} <span className="text-xs font-semibold text-amber-600">នាក់</span>
                </div>
              </button>
            </div>

            {quickRosterFilter === 'PISA' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 text-xs">
                <div className="font-bold text-indigo-950">
                  លក្ខខណ្ឌថ្ងៃខែឆ្នាំកំណើតសិស្សធ្វើតេស្ត PISA៖
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 font-semibold">
                    <span>ចាប់ពី</span>
                    <input
                      type="date"
                      value={pisaStart}
                      onChange={(e) => setPisaStart(e.target.value)}
                      className="px-2 py-1 rounded-lg border border-indigo-300 bg-white font-mono text-xs tabular-nums"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-700 font-semibold">
                    <span>ដល់</span>
                    <input
                      type="date"
                      value={pisaEnd}
                      onChange={(e) => setPisaEnd(e.target.value)}
                      className="px-2 py-1 rounded-lg border border-indigo-300 bg-white font-mono text-xs tabular-nums"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setQuickRosterFilter('ALL')}
                    className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-100 text-indigo-900 font-bold whitespace-nowrap"
                  >
                    បង្ហាញសិស្សទាំងអស់
                  </button>
                </div>
              </div>
            )}

            {highSchoolClassesInScope.length > 0 && showClassTrackPanel && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs md:text-sm font-bold text-slate-900">
                      កំណត់ជម្រើសថ្នាក់ (សម្រាប់ថ្នាក់ទី ១០ ដល់ ១២)
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {user.isAdmin
                        ? 'គណនី Admin អាចកំណត់ជម្រើសថ្នាក់ប្រចាំថ្នាក់ និងកែប្រែតាមសិស្សម្នាក់ៗសម្រាប់គ្រប់ថ្នាក់ទី ១០–១២។'
                        : 'គ្រូបន្ទុកថ្នាក់អាចកំណត់ជម្រើសថ្នាក់សម្រាប់ថ្នាក់ទី ១០–១២ ដែលខ្លួនទទួលបន្ទុក។'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                      ថ្នាក់កម្រិតវិទ្យាល័យក្នុងដែនសមត្ថកិច្ច៖ {toKhmerNum(highSchoolClassesInScope.length)} ថ្នាក់
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowClassTrackPanel(false)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 transition-colors whitespace-nowrap"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>លាក់</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <label className="text-xs font-bold text-slate-700 whitespace-nowrap">ថ្នាក់ទី៖</label>
                    <select
                      value={selectedTrackClass}
                      onChange={(e) => {
                        const nextCls = e.target.value;
                        setSelectedTrackClass(nextCls);
                        setClassFilter(nextCls);
                      }}
                      aria-label="ជ្រើសរើសថ្នាក់ទី ១០ ដល់ ១២"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 min-w-[100px]"
                    >
                      {highSchoolClassesInScope.map((cls) => (
                        <option key={cls} value={cls}>
                          ថ្នាក់ទី {cls}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white border border-slate-200"
                    role="group"
                    aria-label="ជម្រើសថ្នាក់សម្រាប់ថ្នាក់ទី ១០ ដល់ ១២"
                  >
                    {STUDENT_CLASS_TRACKS.map((tr) => {
                      const active = selectedTrackDraft === tr;
                      return (
                        <button
                          key={tr}
                          type="button"
                          onClick={() => setSelectedTrackDraft(tr)}
                          className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? tr === 'ថ្នាក់វិទ្យាសាស្ត្រ'
                                ? 'bg-indigo-700 text-white'
                                : tr === 'ថ្នាក់សង្គម'
                                ? 'bg-emerald-700 text-white'
                                : tr === 'ថ្នាក់វិជ្ជាជីវៈ'
                                ? 'bg-amber-600 text-white'
                                : 'bg-slate-800 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {tr}
                        </button>
                      );
                    })}
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={applyTrackToStudents}
                      onChange={(e) => setApplyTrackToStudents(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-700 focus:ring-indigo-600"
                    />
                    <span>អនុវត្តទៅសិស្សទាំងអស់ក្នុងថ្នាក់</span>
                  </label>

                  <button
                    type="button"
                    disabled={savingClassTrack || !selectedTrackClass}
                    onClick={handleSaveClassTrack}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5 shrink-0" />
                    <span>{savingClassTrack ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកជម្រើសថ្នាក់'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200">
                  {classTrackSummaries.map((item) => {
                    const isSelected =
                      selectedTrackClass.trim().toUpperCase() === item.className.trim().toUpperCase();
                    return (
                      <button
                        key={item.className}
                        type="button"
                        onClick={() => {
                          setSelectedTrackClass(item.className);
                          setClassFilter(item.className);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-indigo-700 text-white border-indigo-700 font-bold'
                            : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-200 font-semibold'
                        }`}
                      >
                        <span>{item.className}</span>
                        <span
                          aria-hidden="true"
                          className={isSelected ? 'text-indigo-200' : 'text-slate-300'}
                        >
                          ·
                        </span>
                        <span className={isSelected ? 'text-indigo-100' : 'text-slate-600'}>
                          {item.effectiveTrack}
                        </span>
                        <span
                          aria-hidden="true"
                          className={isSelected ? 'text-indigo-200' : 'text-slate-300'}
                        >
                          ·
                        </span>
                        <span className={`tabular-nums ${isSelected ? 'text-indigo-100' : 'text-slate-500'}`}>
                          {toKhmerNum(item.totalStudents)} នាក់
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះ អត្តលេខ ភូមិ លេខទូរសព្ទ..."
                    className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs w-64 max-w-full"
                  />
                </div>
                <select
                  value={genderFilter}
                  onChange={(e) => setGenderFilter(e.target.value as 'ALL' | 'ប្រុស' | 'ស្រី')}
                  aria-label="ច្រោះតាមភេទ"
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">ភេទទាំងអស់</option>
                  <option value="ប្រុស">ប្រុស</option>
                  <option value="ស្រី">ស្រី</option>
                </select>
                <select
                  value={quickRosterFilter}
                  onChange={(e) => setQuickRosterFilter(e.target.value as 'ALL' | 'PISA' | 'SUPPORT')}
                  aria-label="ច្រោះតាមក្រុមពិសេស ឬ PISA"
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">គ្រប់ក្រុមសិស្ស</option>
                  <option value="PISA">មានលក្ខណៈសម្បត្តិ PISA</option>
                  <option value="SUPPORT">កម្មវិធីជួយ / លំបាកពិសេស</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StudentStatusKey)}
                  aria-label="ច្រោះតាមស្ថានភាពសិស្ស"
                  className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">គ្រប់ស្ថានភាព</option>
                  {STUDENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {STUDENT_STATUS_SHORT[st]}
                    </option>
                  ))}
                </select>
                {highSchoolClassesInScope.length > 0 && (
                  <>
                    <select
                      value={trackFilter}
                      onChange={(e) => setTrackFilter(e.target.value)}
                      aria-label="ច្រោះតាមជម្រើសថ្នាក់ទី ១០ ដល់ ១២"
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                    >
                      <option value="ALL">គ្រប់ជម្រើសថ្នាក់ (១០-១២)</option>
                      {STUDENT_CLASS_TRACKS.map((tr) => (
                        <option key={tr} value={tr}>
                          {tr}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowClassTrackPanel((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        showClassTrackPanel
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>កំណត់ជម្រើសថ្នាក់ (១០-១២)</span>
                      {showClassTrackPanel ? (
                        <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      )}
                    </button>
                  </>
                )}
                <div className="inline-flex items-center gap-1">
                  <div className="relative inline-flex items-center">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                    <select
                      value={sortField}
                      onChange={(e) => setSortField(e.target.value as StudentSortField)}
                      aria-label="តម្រៀបទិន្នន័យសិស្សតាម"
                      className="pl-7 pr-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                    >
                      {STUDENT_SORT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          តម្រៀប៖ {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {sortField !== 'default' && (
                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                      title={sortDir === 'asc' ? 'កំពុងតម្រៀបពីតូចទៅធំ (A→Z) — ចុចដើម្បីប្ដូរ' : 'កំពុងតម្រៀបពីធំទៅតូច (Z→A) — ចុចដើម្បីប្ដូរ'}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-800 text-xs font-bold whitespace-nowrap"
                    >
                      {sortDir === 'asc' ? (
                        <>
                          <ArrowUpNarrowWide className="w-3.5 h-3.5" />
                          <span>កើន</span>
                        </>
                      ) : (
                        <>
                          <ArrowDownWideNarrow className="w-3.5 h-3.5" />
                          <span>ថយ</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  បង្ហាញ {toKhmerNum(filteredStudents.length)} / {toKhmerNum(scopedStudentCounts.total)} នាក់
                  {totalPages > 1 && ` • ទំព័រ ${toKhmerNum(safePage)}/${toKhmerNum(totalPages)}`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportStudentsCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap shrink-0"
                  title="ទាញយកជាឯកសារ CSV (UTF-8)"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>ទាញយក CSV</span>
                </button>
                <ExportActionBar
                  onExportExcel={() => {
                    const rows = filteredStudents.map((r, i) => ({
                      'ល.រ': i + 1,
                      អត្តលេខ: r.studentId,
                      'លេខកូដ GEIP': r.profile?.geipId || '',
                      'គោត្តនាម-នាម': r.studentName,
                      អក្សរឡាតាំង: r.profile?.nameLatin || '',
                      ភេទ: r.gender,
                      ថ្ងៃខែឆ្នាំកំណើត: r.dob,
                      ថ្នាក់ទី: r.className,
                      ជម្រើសថ្នាក់: r.profile?.classTrack || '',
                      ស្ថានភាពសិស្ស: normalizeStudentStatus(r.profile?.studentStatus),
                      សញ្ជាតិ: r.profile?.nationality || '',
                      ជនជាតិ: r.profile?.ethnicity || '',
                      អាហារូបករណ៍: getStudentScholarshipLabel(r.profile),
                      'លេខប័ណ្ណក្រីក្រ': r.profile?.poorCardNo || '',
                      'គ្រួសារជួបការលំបាក (P)': r.values?.[15] || r.profile?.familyDiff || '',
                      ទូរសព្ទសិស្ស: r.profile?.studentPhone || '',
                      ឈ្មោះឪពុក: r.values?.[7] || '',
                      ទូរសព្ទឪពុក: r.profile?.fatherPhone || '',
                      ឈ្មោះម្ដាយ: r.values?.[9] || '',
                      ទូរសព្ទម្ដាយ: r.profile?.motherPhone || '',
                      អាណាព្យាបាល: r.profile?.guardianName || '',
                      ទូរសព្ទអាណាព្យាបាល: r.profile?.guardianPhone || r.parentPhone || '',
                      ទីកន្លែងកំណើត: formatCambodiaAddress(r.profile?.birthPlace),
                      អាសយដ្ឋានបច្ចុប្បន្ន:
                        formatCambodiaAddress(r.profile?.currentAddress) || r.address || r.values?.[6] || '',
                      សាលាចាស់: r.profile?.previousSchool || '',
                      ការស្នាក់នៅ: r.profile?.residenceType || '',
                      ចម្ងាយពីសាលា: r.profile?.distanceToSchool || '',
                      វេនសិក្សា: r.profile?.shift || '',
                      ថ្ងៃចូលរៀន: r.profile?.enrollmentDate || '',
                      ផ្សេងៗ: r.profile?.note || '',
                    }));
                    exportObjectsToExcel(rows, 'Students', 'បញ្ជីឈ្មោះសិស្ស.xlsx');
                  }}
                  onImportExcelFile={
                    user.isAdmin
                      ? async (file) => {
                          const matrix = await readExcelFileToMatrix(file);
                          const rawText = matrixToTsv(matrix);
                          if (!rawText.trim()) {
                            notify('មិនមានទិន្នន័យសិស្សក្នុងឯកសារ Excel ទេ!', 'warning');
                            return;
                          }
                          const confirmed = await confirmReplaceOnImport(confirmAction, 'បញ្ជីឈ្មោះសិស្ស');
                          if (!confirmed) return;
                          const res = await apiPost<{ success: boolean; message: string }>('/api/homeroom/import', {
                            isAdmin: true,
                            rawText,
                            mode: 'replace',
                          });
                          notify(res.message, res.success ? 'success' : 'error');
                          if (res.success) {
                            loadHomeroom();
                            onDataChanged?.();
                          }
                        }
                      : undefined
                  }
                  showImport={user.isAdmin}
                  printRef={studentsWrapRef}
                  fileName="បញ្ជីឈ្មោះសិស្ស"
                  orientation="landscape"
                  shareTitle="បញ្ជីឈ្មោះសិស្ស — វិទ្យាល័យ ស្រែណូយ"
                  shareText={`សិស្សសរុប ${filteredStudents.length} នាក់`}
                  clearModuleKey="students"
                  clearModuleLabel="បញ្ជីឈ្មោះសិស្ស"
                  userForClear={user}
                  canClearOnExport={user.isAdmin}
                  onAfterClear={() => {
                    loadHomeroom();
                    onDataChanged?.();
                  }}
                  compact
                />
              </div>
            </div>
            <div ref={studentsWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200 p-1">
              <table className="official-table">
                <thead>
                  <tr>
                    <th className="w-10">ល.រ</th>
                    {(
                      [
                        { field: 'studentId', label: 'អត្តលេខ' },
                        { field: 'studentName', label: 'គោត្តនាម និងនាម' },
                        { field: 'gender', label: 'ភេទ' },
                        { field: 'dob', label: 'ថ្ងៃខែឆ្នាំកំណើត' },
                        { field: 'className', label: 'ថ្នាក់ទី' },
                        { field: 'studentStatus', label: 'ស្ថានភាព' },
                        { field: 'address', label: 'អាសយដ្ឋាន / ទូរសព្ទ' },
                        { field: 'familyDiff', label: 'គ្រួសារលំបាក (P)' },
                      ] as Array<{ field: StudentSortField; label: string }>
                    ).map((col) => {
                      const active = sortField === col.field;
                      return (
                        <th
                          key={col.field}
                          onClick={() => handleHeaderSort(col.field)}
                          title={`ចុចដើម្បីតម្រៀបតាម ${col.label}`}
                          className={`cursor-pointer select-none hover:bg-slate-200/70 transition-colors ${
                            active ? 'text-violet-800' : ''
                          }`}
                        >
                          <span className="inline-flex items-center justify-center gap-1">
                            <span>{col.label}</span>
                            {active ? (
                              sortDir === 'asc' ? (
                                <ArrowUpNarrowWide className="w-3 h-3 shrink-0" />
                              ) : (
                                <ArrowDownWideNarrow className="w-3 h-3 shrink-0" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3 h-3 opacity-35 shrink-0 no-print" />
                            )}
                          </span>
                        </th>
                      );
                    })}
                    <th>កំព្រា/ក្រីក្រ/សុខភាព</th>
                    {activeExtraSortCol && (
                      <th
                        onClick={() => handleHeaderSort(activeExtraSortCol.value)}
                        className="cursor-pointer select-none text-violet-800"
                      >
                        <span className="inline-flex items-center justify-center gap-1">
                          <span>{activeExtraSortCol.label}</span>
                          {sortDir === 'asc' ? (
                            <ArrowUpNarrowWide className="w-3 h-3 shrink-0" />
                          ) : (
                            <ArrowDownWideNarrow className="w-3 h-3 shrink-0" />
                          )}
                        </span>
                      </th>
                    )}
                    <th className="no-print">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedStudents.length === 0 ? (
                    <tr>
                      <td colSpan={activeExtraSortCol ? 12 : 11} className="text-center py-6 text-slate-400">
                        មិនមានទិន្នន័យសិស្សទេ
                      </td>
                    </tr>
                  ) : (
                    pagedStudents.map((s, idx) => {
                      const rowNum = (safePage - 1) * pageSize + idx + 1;
                      const schLabel = getStudentScholarshipLabel(s.profile);
                      const tags = [
                        schLabel ? `អាហារូបករណ៍៖ ${schLabel}` : '',
                        s.values?.[11] ? `កំព្រា៖ ${s.values[11]}` : '',
                        s.values?.[12] || '',
                        s.values?.[13] || '',
                        s.values?.[14] || '',
                      ].filter(Boolean);
                      const statusLabel = normalizeStudentStatus(s.profile?.studentStatus);
                      return (
                        <tr key={s.id}>
                          <td className="text-center tabular-nums">{toKhmerNum(rowNum)}</td>
                          <td className="text-center font-mono-num">{s.studentId}</td>
                          <td className="font-bold text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              {s.profile?.photo ? (
                                <img
                                  src={s.profile.photo}
                                  alt={s.studentName}
                                  referrerPolicy="no-referrer"
                                  className="w-7 h-9 rounded object-cover border border-slate-300 bg-[#1b69c9] shrink-0"
                                />
                              ) : (
                                <button
                                  type="button"
                                  title="បញ្ចូលរូបថតកាតសិស្ស (អាវស · ផ្ទៃខៀវ)"
                                  onClick={() => setStuPhotoTarget({ mode: 'row', student: s })}
                                  className="w-7 h-9 rounded bg-slate-100 hover:bg-blue-50 border border-dashed border-slate-300 hover:border-blue-400 flex items-center justify-center text-slate-400 hover:text-blue-700 shrink-0 no-print"
                                >
                                  <Camera className="w-3 h-3" />
                                </button>
                              )}
                               <div>
                                 <div className="flex items-center gap-1.5">
                                   <span>{s.studentName}</span>
                                   {s.profile?.geipId && (
                                     <span className="font-mono text-[10px] font-medium text-slate-400">
                                       {s.profile.geipId}
                                     </span>
                                   )}
                                 </div>
                                 {s.profile?.nameLatin && (
                                   <div className="text-[10px] font-normal text-slate-500 uppercase">
                                     {s.profile.nameLatin}
                                   </div>
                                 )}
                                 {schLabel && (
                                   <span className="inline-flex items-center gap-0.5 mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                                     <Award className="w-2.5 h-2.5" />
                                     {schLabel}
                                   </span>
                                 )}
                               </div>
                             </div>
                           </td>
                           <td className="text-center">{s.gender}</td>
                           <td className="text-center font-mono-num">
                             <div>{s.dob || '—'}</div>
                             {isStudentPisaEligible(s.dob || s.values?.[3] || '', pisaStart, pisaEnd) && (
                               <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-indigo-50 border border-indigo-200 text-indigo-800 text-[10px] font-bold">
                                 PISA
                               </span>
                             )}
                           </td>
                           <td className="text-center font-bold">
                             <div>{s.className}</div>
                             {(() => {
                               const gNum = extractGradeNumber(s.className);
                               if (gNum === null || gNum < 10 || gNum > 12) return null;
                               const trackLabel = normalizeClassTrack(s.profile?.classTrack);
                               return (
                                 <div className="mt-1">
                                   <select
                                     value={trackLabel}
                                     disabled={updatingTrackId === s.id}
                                     onChange={(e) => handleQuickClassTrackChange(s, e.target.value)}
                                     aria-label={`ជម្រើសថ្នាក់សម្រាប់ ${s.studentName}`}
                                     className={`no-print text-[10px] font-bold px-1.5 py-0.5 rounded border cursor-pointer disabled:opacity-50 ${
                                       trackLabel === 'ថ្នាក់វិទ្យាសាស្ត្រ'
                                         ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                         : trackLabel === 'ថ្នាក់សង្គម'
                                         ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                         : trackLabel === 'ថ្នាក់វិជ្ជាជីវៈ'
                                         ? 'bg-amber-50 text-amber-800 border-amber-200'
                                         : 'bg-slate-50 text-slate-600 border-slate-200'
                                     }`}
                                   >
                                     {STUDENT_CLASS_TRACKS.map((tr) => (
                                       <option key={tr} value={tr} className="bg-white text-slate-900">
                                         {tr}
                                       </option>
                                     ))}
                                   </select>
                                   {trackLabel !== 'មិនមាន' && (
                                     <div className="hidden print:block text-[10px] font-semibold text-indigo-800 whitespace-nowrap">
                                       {trackLabel}
                                     </div>
                                   )}
                                 </div>
                               );
                             })()}
                           </td>
                           <td className="text-center">
                             <select
                               value={statusLabel}
                               disabled={updatingStatusId === s.id}
                               onChange={(e) => handleQuickStatusChange(s, e.target.value as StudentStatusKey)}
                               className={`text-[10px] font-bold px-1.5 py-0.5 rounded border cursor-pointer disabled:opacity-50 ${
                                 statusLabel === 'សិស្សត្រួតថ្នាក់'
                                   ? 'bg-red-50 text-red-700 border-red-200'
                                   : statusLabel === 'សិស្សបោះបង់'
                                   ? 'bg-slate-100 text-slate-700 border-slate-300'
                                   : statusLabel === 'សិស្សផ្ទេរចេញ'
                                   ? 'bg-orange-50 text-orange-800 border-orange-200'
                                   : statusLabel === 'សិស្សផ្ទេរចូល'
                                   ? 'bg-sky-50 text-sky-800 border-sky-200'
                                   : statusLabel === 'សិស្សចូលរៀនឡើងវិញ'
                                   ? 'bg-amber-50 text-amber-800 border-amber-200'
                                   : statusLabel === 'សិស្សថ្មី'
                                   ? 'bg-violet-50 text-violet-800 border-violet-200'
                                   : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                               }`}
                             >
                               {STUDENT_STATUSES.map((st) => (
                                 <option key={st} value={st} className="bg-white text-slate-900">
                                   {st}
                                 </option>
                               ))}
                             </select>
                           </td>
                           <td className="text-[11px] text-slate-700 max-w-[200px]">
                             <div className="truncate" title={formatCambodiaAddress(s.profile?.currentAddress) || s.address || s.values?.[6] || ''}>
                               {formatCambodiaAddress(s.profile?.currentAddress) || s.address || s.values?.[6] || '—'}
                             </div>
                             {(s.parentPhone || s.values?.[5] || s.profile?.studentPhone || s.profile?.fatherPhone || s.profile?.motherPhone) && (
                               <div className="font-mono text-[10px] text-slate-500 tabular-nums truncate">
                                 {s.parentPhone || s.values?.[5] || s.profile?.fatherPhone || s.profile?.motherPhone || s.profile?.studentPhone}
                               </div>
                             )}
                           </td>
                           <td className="text-xs text-rose-800 font-semibold">
                             {s.values?.[15] || s.profile?.familyDiff || '-'}
                           </td>
                           <td className="text-[11px] text-slate-600">{tags.join(' • ') || '-'}</td>
                           {activeExtraSortCol && (
                             <td className="text-[11px] font-medium text-violet-900">
                               {getStudentSortRawValue(s, activeExtraSortCol.value) || '-'}
                             </td>
                           )}
                           <td className="text-center whitespace-nowrap space-x-1 no-print">
                             <button
                               type="button"
                               title="មើលព័ត៌មានលម្អិតសិស្សទាំងអស់ (រួមទាំងទិន្នន័យពី Link)"
                               onClick={() => setViewingStudent(s)}
                               className="p-1 text-slate-700 hover:bg-slate-100 rounded"
                             >
                               <Eye className="w-3.5 h-3.5 inline" />
                             </button>
                             <button
                               type="button"
                               title="ថត ឬបញ្ចូលរូបថតកាតសិស្ស (AI អាវស · ផ្ទៃខៀវ)"
                               onClick={() => setStuPhotoTarget({ mode: 'row', student: s })}
                               className="p-1 text-emerald-700 hover:bg-emerald-50 rounded"
                             >
                               <Camera className="w-3.5 h-3.5 inline" />
                             </button>
                             <button
                               type="button"
                               title="ផ្លាកឈ្មោះសិស្ស (QR)"
                               onClick={() => setBadgeStu(s)}
                               className="p-1 text-indigo-700 hover:bg-indigo-50 rounded"
                             >
                               <QrCode className="w-3.5 h-3.5 inline" />
                             </button>
                             <button
                               type="button"
                               title="សៀវភៅតាមដានសុខភាពសិស្ស"
                               onClick={() => {
                                 setSelectedHealthStudentId(s.id);
                                 setMainSection('health');
                               }}
                               className="p-1 text-rose-700 hover:bg-rose-50 rounded"
                             >
                               <HeartPulse className="w-3.5 h-3.5 inline" />
                             </button>
                             <button
                               type="button"
                               title="កែប្រែព័ត៌មានសិស្ស"
                               onClick={() => openEditStudent(s)}
                               className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                             >
                               <Edit2 className="w-3.5 h-3.5 inline" />
                             </button>
                             <button
                               type="button"
                               title="លុបឈ្មោះសិស្ស"
                               onClick={() => handleDeleteStudent(s)}
                               className="p-1 text-red-600 hover:bg-red-50 rounded"
                             >
                               <Trash2 className="w-3.5 h-3.5 inline" />
                             </button>
                           </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 text-xs pt-1">
                <span className="text-slate-600 tabular-nums">
                  បង្ហាញជួរទី {toKhmerNum((safePage - 1) * pageSize + 1)}–
                  {toKhmerNum(Math.min(safePage * pageSize, filteredStudents.length))} ក្នុងចំណោម{' '}
                  {toKhmerNum(filteredStudents.length)} នាក់
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>មុន</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40"
                  >
                    <span>បន្ទាប់</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUBTAB 1B: Batch Student ID Badges (ផ្លាកឈ្មោះសិស្ស QR) */}
        {mainSection === 'studentInfo' && subTab === 'badges' && (
          <BatchStudentBadgesPanel
            students={scopedByClassRecords}
            orgInfo={orgInfo}
            academicYear={academicYear}
            onAcademicYearChange={setAcademicYear}
            onOpenPreviewPortal={(stu) => onPreviewStudentPortal?.(stu.id)}
          />
        )}

        {/* SUBTAB 2: MoEYS Screenshot Matrix — Age 9-23 x 4 Student Statuses + Status Summary Totals */}
        {mainSection === 'studentInfo' && subTab === 'age' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-bold text-sm text-blue-950">
                  តារាងស្ថិតិសិស្សតាមអាយុ (៩–២៣ ឆ្នាំ) តាមស្ថានភាពសិស្ស — {orgInfo.orgName}
                </h3>
                <p className="text-[11px] text-slate-600">
                  រាប់សិស្សតាមអាយុ ៩ ដល់ ២៣ ឆ្នាំ (ឡើងថ្នាក់ / ផ្ទេរចូល / ផ្ទេរចេញ / ចូលរៀនឡើងវិញ / ត្រួតថ្នាក់ / បោះបង់) និងសរុប/ស្រីតាមស្ថានភាពនៅផ្នែកខាងស្ដាំ
                </p>
              </div>
              <ExportActionBar
                onExportExcel={() => exportTableToExcel(ageTableRef.current, 'Age9_23', 'ស្ថិតិសិស្សតាមអាយុ_៩-២៣.xlsx')}
                printRef={ageWrapRef}
                fileName="ស្ថិតិសិស្សតាមអាយុ_៩-២៣"
                orientation="landscape"
                shareTitle="ស្ថិតិសិស្សតាមអាយុ (៩–២៣ ឆ្នាំ)"
                shareText={`${orgInfo.orgName} • សរុប ${ownerStudentCounts.total} នាក់ (ស្រី ${ownerStudentCounts.female})`}
                clearModuleKey="students"
                clearModuleLabel="ព័ត៌មានសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={() => {
                  loadHomeroom();
                  onDataChanged?.();
                }}
                compact
              />
            </div>

            {(() => {
              const summaryRow = ageMatrixRows[ageMatrixRows.length - 1];
              if (!summaryRow) return null;
              return (
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
                  {STUDENT_STATUSES.map((st) => {
                    const tot = summaryRow.statusTotals[st];
                    const tone =
                      st === 'សិស្សថ្មី'
                        ? 'bg-violet-50 border-violet-200 text-violet-900'
                        : st === 'សិស្សឡើងថ្នាក់'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : st === 'សិស្សផ្ទេរចូល'
                        ? 'bg-sky-50 border-sky-200 text-sky-900'
                        : st === 'សិស្សផ្ទេរចេញ'
                        ? 'bg-orange-50 border-orange-200 text-orange-900'
                        : st === 'សិស្សចូលរៀនឡើងវិញ'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : st === 'សិស្សបោះបង់'
                        ? 'bg-slate-100 border-slate-300 text-slate-800'
                        : 'bg-rose-50 border-rose-200 text-rose-900';
                    return (
                      <div key={st} className={`rounded-xl border px-3 py-2 ${tone}`}>
                        <div className="text-[11px] font-semibold opacity-85">{STUDENT_STATUS_SHORT[st]}</div>
                        <div className="font-bold tabular-nums mt-0.5">
                          សរុប {toKhmerNum(tot.t)} <span className="font-semibold opacity-80">(ស្រី {toKhmerNum(tot.f)})</span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-950 px-3 py-2 col-span-2 sm:col-span-1">
                    <div className="text-[11px] font-semibold opacity-85">សរុបរួម (៩–២៣)</div>
                    <div className="font-bold tabular-nums mt-0.5">
                      សរុប {toKhmerNum(summaryRow.grandTotal.t)}{' '}
                      <span className="font-semibold opacity-80">(ស្រី {toKhmerNum(summaryRow.grandTotal.f)})</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div ref={ageWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-300 p-1">
              <table ref={ageTableRef} className="w-full border-collapse text-[11px] leading-tight">
                <thead>
                  <tr className="bg-[#2f65c4] text-white font-bold">
                    <th
                      rowSpan={3}
                      className="sticky left-0 z-20 bg-[#2f65c4] border border-slate-900 px-2.5 py-2 text-center min-w-[58px] text-sm"
                    >
                      ថ្នាក់
                    </th>
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="sticky left-[58px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1.5 text-center whitespace-nowrap min-w-[100px]"
                    >
                      សិស្សដើមឆ្នាំ
                    </th>
                    {ageList.map((a) => (
                      <th
                        key={a}
                        colSpan={STUDENT_STATUSES.length * 2}
                        className="border border-slate-900 px-1 py-1 text-center font-bold text-xs tabular-nums"
                      >
                        {a}
                      </th>
                    ))}
                    <th
                      colSpan={STUDENT_STATUSES.length * 2}
                      className="border border-slate-900 px-2 py-1 text-center font-bold text-xs whitespace-nowrap bg-[#1e4da1]"
                    >
                      សរុបតាមស្ថានភាព (៩–២៣)
                    </th>
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="border border-slate-900 px-2 py-1 text-center whitespace-nowrap bg-[#163a7c]"
                    >
                      សរុបរួម
                    </th>
                    <th
                      rowSpan={3}
                      className="border border-slate-900 px-2 py-1 text-center whitespace-nowrap min-w-[68px] bg-[#163a7c]"
                    >
                      ផ្ទៀងផ្ទាត់
                    </th>
                  </tr>
                  <tr className="bg-[#2f65c4] text-white font-bold text-[10px]">
                    {ageList.map((a) => (
                      <React.Fragment key={`age-st-${a}`}>
                        {STUDENT_STATUSES.map((st) => (
                          <th
                            key={`age-${a}-${st}`}
                            colSpan={2}
                            className="border border-slate-900 px-1 py-1 text-center whitespace-nowrap"
                          >
                            {STUDENT_STATUS_SHORT[st]}
                          </th>
                        ))}
                      </React.Fragment>
                    ))}
                    {STUDENT_STATUSES.map((st) => (
                      <th
                        key={`age-tot-st-${st}`}
                        colSpan={2}
                        className="border border-slate-900 px-1.5 py-1 text-center whitespace-nowrap bg-[#1e4da1]"
                      >
                        {STUDENT_STATUS_SHORT[st]}
                      </th>
                    ))}
                  </tr>
                  <tr className="bg-[#2f65c4] text-white font-bold text-[10px]">
                    <th className="sticky left-[58px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1 text-center min-w-[50px]">
                      សរុប
                    </th>
                    <th className="sticky left-[108px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1 text-center min-w-[50px]">
                      ស្រី
                    </th>
                    {ageList.map((a) => (
                      <React.Fragment key={`age-sub-${a}`}>
                        {STUDENT_STATUSES.map((st) => (
                          <React.Fragment key={`age-${a}-${st}-tf`}>
                            <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[30px]">សរុប</th>
                            <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[30px]">ស្រី</th>
                          </React.Fragment>
                        ))}
                      </React.Fragment>
                    ))}
                    {STUDENT_STATUSES.map((st) => (
                      <React.Fragment key={`age-tot-${st}-tf`}>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[36px] bg-[#1e4da1]">សរុប</th>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[36px] bg-[#1e4da1]">ស្រី</th>
                      </React.Fragment>
                    ))}
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#163a7c]">សរុប</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#163a7c]">ស្រី</th>
                  </tr>
                </thead>
                <tbody>
                  {ageMatrixRows.map((r) => {
                    const rowBg =
                      r.tier === 'grade'
                        ? 'bg-[#cbe3d5] font-bold text-slate-950'
                        : r.tier === 'level'
                        ? 'bg-[#ffff00] font-bold text-slate-950'
                        : r.tier === 'grand'
                        ? 'bg-[#eef4ff] font-bold text-slate-950'
                        : 'bg-[#f4f8ff] text-slate-900';
                    const stickyBg =
                      r.tier === 'grade'
                        ? 'bg-[#cbe3d5]'
                        : r.tier === 'level'
                        ? 'bg-[#ffff00]'
                        : r.tier === 'grand'
                        ? 'bg-[#eef4ff]'
                        : 'bg-[#f4f8ff]';
                    return (
                      <tr key={r.label} className={rowBg}>
                        <td
                          className={`sticky left-0 z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center whitespace-nowrap ${
                            r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.shortLabel}
                        </td>
                        <td
                          className={`sticky left-[58px] z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center tabular-nums ${
                            r.tier === 'grand' ? 'italic font-bold' : r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.total || ''}
                        </td>
                        <td
                          className={`sticky left-[108px] z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center tabular-nums ${
                            r.tier === 'grand' ? 'italic font-bold' : r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.fem || ''}
                        </td>
                        {ageList.map((a) => {
                          const isUnderage =
                            r.tier === 'class' && r.gradeNum !== null && a <= r.gradeNum + 3;
                          const cellTextClass =
                            r.tier === 'grand'
                              ? 'text-[#d90429] italic font-bold'
                              : isUnderage
                              ? 'text-[#d90429] font-bold'
                              : '';
                          return (
                            <React.Fragment key={`${r.label}-a-${a}`}>
                              {STUDENT_STATUSES.map((st) => {
                                const c = r.cells[a][st];
                                return (
                                  <React.Fragment key={`${r.label}-a-${a}-${st}`}>
                                    <td
                                      className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}
                                    >
                                      {c.t ? c.t : ''}
                                    </td>
                                    <td
                                      className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}
                                    >
                                      {c.f ? c.f : ''}
                                    </td>
                                  </React.Fragment>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                        {STUDENT_STATUSES.map((st) => {
                          const tot = r.statusTotals[st];
                          const totClass =
                            r.tier === 'grand'
                              ? 'text-[#d90429] italic font-bold'
                              : r.tier === 'class'
                              ? 'bg-blue-50/70 font-bold'
                              : 'font-bold';
                          return (
                            <React.Fragment key={`${r.label}-tot-${st}`}>
                              <td className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums ${totClass}`}>
                                {tot.t ? tot.t : ''}
                              </td>
                              <td className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums ${totClass}`}>
                                {tot.f ? tot.f : ''}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'italic' : r.tier === 'class' ? 'bg-indigo-50/70' : ''
                          }`}
                        >
                          {r.grandTotal.t || ''}
                        </td>
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'italic' : r.tier === 'class' ? 'bg-indigo-50/70' : ''
                          }`}
                        >
                          {r.grandTotal.f || ''}
                        </td>
                        <td className="border border-slate-800 px-1.5 py-1 text-center font-bold whitespace-nowrap">
                          {r.verified ? (
                            <span className="text-emerald-700">ត្រូវ</span>
                          ) : (
                            <span className="text-red-600" title={`រាប់អាយុបាន ${r.countedAges}/${r.total}`}>
                              {r.countedAges}/{r.total}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBTAB 2B: ចំនួនសិស្សតាមអាយុ (<12, 12..20, 21+ -> Promoted [ឡើង+ផ្ទេរចូល] & Repeat [ចូលរៀនឡើងវិញ+ត្រួតថ្នាក់] + Totals) */}
        {mainSection === 'studentInfo' && subTab === 'ageSummary' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="font-bold text-sm text-blue-950">
                  តារាងចំនួនសិស្សតាមអាយុ (ក្រោម ១២ ដល់ ២១ ឡើង) — {orgInfo.orgName}
                </h3>
                <p className="text-[11px] text-slate-600">
                  សិស្សឡើងថ្នាក់ = ឡើងថ្នាក់ + ផ្ទេរចូល &nbsp;·&nbsp; សិស្សត្រួតថ្នាក់ = ចូលរៀនឡើងវិញ + ត្រួតថ្នាក់ &nbsp;·&nbsp; សរុបរួម = សិស្សឡើងថ្នាក់ + សិស្សត្រួតថ្នាក់
                </p>
              </div>
              <ExportActionBar
                onExportExcel={() =>
                  exportTableToExcel(
                    ageSummaryTableRef.current,
                    'AgeSummary',
                    `ចំនួនសិស្សតាមអាយុ_${orgInfo.placeShort || 'School'}.xlsx`
                  )
                }
                printRef={ageSummaryWrapRef}
                fileName="ចំនួនសិស្សតាមអាយុ"
                orientation="landscape"
                shareTitle={`ចំនួនសិស្សតាមអាយុ — ${orgInfo.orgName}`}
                shareText={`សិស្សសរុប ${ownerStudentCounts.total} នាក់ (ស្រី ${ownerStudentCounts.female} នាក់)`}
                clearModuleKey="students"
                clearModuleLabel="ព័ត៌មានសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={() => {
                  loadHomeroom();
                  onDataChanged?.();
                }}
                compact
              />
            </div>

            {(() => {
              const summaryRow = ageSummaryRows[ageSummaryRows.length - 1];
              if (!summaryRow) return null;
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-950 px-3 py-2">
                    <div className="text-[11px] font-semibold opacity-85">សិស្សឡើងថ្នាក់ (ឡើងថ្នាក់ + ផ្ទេរចូល)</div>
                    <div className="font-bold tabular-nums mt-0.5">
                      សរុប {toKhmerNum(summaryRow.totalPromoted.t)}{' '}
                      <span className="font-semibold opacity-80">(ស្រី {toKhmerNum(summaryRow.totalPromoted.f)})</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 text-amber-950 px-3 py-2">
                    <div className="text-[11px] font-semibold opacity-85">សិស្សត្រួតថ្នាក់ (ចូលរៀនឡើងវិញ + ត្រួតថ្នាក់)</div>
                    <div className="font-bold tabular-nums mt-0.5">
                      សរុប {toKhmerNum(summaryRow.totalRepeat.t)}{' '}
                      <span className="font-semibold opacity-80">(ស្រី {toKhmerNum(summaryRow.totalRepeat.f)})</span>
                    </div>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-950 px-3 py-2">
                    <div className="text-[11px] font-semibold opacity-85">សរុបរួម (សិស្សឡើងថ្នាក់ + សិស្សត្រួតថ្នាក់)</div>
                    <div className="font-bold tabular-nums mt-0.5">
                      សរុប {toKhmerNum(summaryRow.grandTotal.t)}{' '}
                      <span className="font-semibold opacity-80">(ស្រី {toKhmerNum(summaryRow.grandTotal.f)})</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div ref={ageSummaryWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-300 p-1">
              <table ref={ageSummaryTableRef} className="w-full border-collapse text-[11px] leading-tight">
                <thead>
                  <tr className="bg-[#2f65c4] text-white font-bold">
                    <th
                      rowSpan={3}
                      className="sticky left-0 z-20 bg-[#2f65c4] border border-slate-900 px-2.5 py-2 text-center min-w-[58px] text-sm"
                    >
                      ថ្នាក់
                    </th>
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="sticky left-[58px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1.5 text-center whitespace-nowrap min-w-[100px]"
                    >
                      សិស្សដើមឆ្នាំ
                    </th>
                    {AGE_SUMMARY_GROUPS.map((g) => (
                      <th
                        key={g.key}
                        colSpan={4}
                        className="border border-slate-900 px-1.5 py-1 text-center font-bold text-xs whitespace-nowrap"
                      >
                        {g.label}
                      </th>
                    ))}
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="border border-slate-900 px-2 py-1 text-center whitespace-nowrap bg-[#1e4da1]"
                    >
                      សិស្សឡើងថ្នាក់{' '}
                      <span className="block text-[9px] font-normal opacity-90">(ឡើង+ផ្ទេរចូល)</span>
                    </th>
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="border border-slate-900 px-2 py-1 text-center whitespace-nowrap bg-[#1e4da1]"
                    >
                      សិស្សត្រួតថ្នាក់{' '}
                      <span className="block text-[9px] font-normal opacity-90">(ចូលរៀនឡើងវិញ+ត្រួត)</span>
                    </th>
                    <th
                      rowSpan={2}
                      colSpan={2}
                      className="border border-slate-900 px-2 py-1 text-center whitespace-nowrap bg-[#163a7c]"
                    >
                      សរុបរួម{' '}
                      <span className="block text-[9px] font-normal opacity-90">(ឡើង+ត្រួត)</span>
                    </th>
                  </tr>
                  <tr className="bg-[#2f65c4] text-white font-bold text-[10px]">
                    {AGE_SUMMARY_GROUPS.map((g) => (
                      <React.Fragment key={`sum-grp-${g.key}`}>
                        <th colSpan={2} className="border border-slate-900 px-1 py-1 text-center whitespace-nowrap">
                          សិស្សឡើងថ្នាក់
                        </th>
                        <th colSpan={2} className="border border-slate-900 px-1 py-1 text-center whitespace-nowrap">
                          សិស្សត្រួតថ្នាក់
                        </th>
                      </React.Fragment>
                    ))}
                  </tr>
                  <tr className="bg-[#2f65c4] text-white font-bold text-[10px]">
                    <th className="sticky left-[58px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1 text-center min-w-[50px]">
                      សរុប
                    </th>
                    <th className="sticky left-[108px] z-20 bg-[#2f65c4] border border-slate-900 px-2 py-1 text-center min-w-[50px]">
                      ស្រី
                    </th>
                    {AGE_SUMMARY_GROUPS.map((g) => (
                      <React.Fragment key={`sum-tf-${g.key}`}>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[32px]">សរុប</th>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[32px]">ស្រី</th>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[32px]">សរុប</th>
                        <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[32px]">ស្រី</th>
                      </React.Fragment>
                    ))}
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#1e4da1]">សរុប</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#1e4da1]">ស្រី</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#1e4da1]">សរុប</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[38px] bg-[#1e4da1]">ស្រី</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[40px] bg-[#163a7c]">សរុប</th>
                    <th className="border border-slate-900 px-1.5 py-1 text-center min-w-[40px] bg-[#163a7c]">ស្រី</th>
                  </tr>
                </thead>
                <tbody>
                  {ageSummaryRows.map((r) => {
                    const rowBg =
                      r.tier === 'grade'
                        ? 'bg-[#cbe3d5] font-bold text-slate-950'
                        : r.tier === 'level'
                        ? 'bg-[#ffff00] font-bold text-slate-950'
                        : r.tier === 'grand'
                        ? 'bg-[#eef4ff] font-bold text-slate-950'
                        : 'bg-[#f4f8ff] text-slate-900';
                    const stickyBg =
                      r.tier === 'grade'
                        ? 'bg-[#cbe3d5]'
                        : r.tier === 'level'
                        ? 'bg-[#ffff00]'
                        : r.tier === 'grand'
                        ? 'bg-[#eef4ff]'
                        : 'bg-[#f4f8ff]';
                    return (
                      <tr key={r.label} className={rowBg}>
                        <td
                          className={`sticky left-0 z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center whitespace-nowrap ${
                            r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.shortLabel}
                        </td>
                        <td
                          className={`sticky left-[58px] z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center tabular-nums ${
                            r.tier === 'grand' ? 'italic font-bold' : r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.total || ''}
                        </td>
                        <td
                          className={`sticky left-[108px] z-10 ${stickyBg} border border-slate-800 px-2 py-1 text-center tabular-nums ${
                            r.tier === 'grand' ? 'italic font-bold' : r.tier !== 'class' ? 'font-bold' : ''
                          }`}
                        >
                          {r.fem || ''}
                        </td>
                        {AGE_SUMMARY_GROUPS.map((g) => {
                          const cell = r.groups[g.key];
                          const isUnderage =
                            r.tier === 'class' && r.gradeNum !== null && g.maxAge <= r.gradeNum + 3;
                          const cellTextClass =
                            r.tier === 'grand'
                              ? 'text-[#d90429] italic font-bold'
                              : isUnderage
                              ? 'text-[#d90429] font-bold'
                              : '';
                          return (
                            <React.Fragment key={`${r.label}-g-${g.key}`}>
                              <td className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}>
                                {cell.promoted.t ? cell.promoted.t : ''}
                              </td>
                              <td className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}>
                                {cell.promoted.f ? cell.promoted.f : ''}
                              </td>
                              <td className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}>
                                {cell.repeat.t ? cell.repeat.t : ''}
                              </td>
                              <td className={`border border-slate-800 px-1 py-1 text-center tabular-nums ${cellTextClass}`}>
                                {cell.repeat.f ? cell.repeat.f : ''}
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'text-[#d90429] italic' : r.tier === 'class' ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          {r.totalPromoted.t || ''}
                        </td>
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'text-[#d90429] italic' : r.tier === 'class' ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          {r.totalPromoted.f || ''}
                        </td>
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'text-[#d90429] italic' : r.tier === 'class' ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          {r.totalRepeat.t || ''}
                        </td>
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'text-[#d90429] italic' : r.tier === 'class' ? 'bg-blue-50/70' : ''
                          }`}
                        >
                          {r.totalRepeat.f || ''}
                        </td>
                        <td
                          title={r.verified ? undefined : `រាប់អាយុបាន ${r.grandTotal.t}/${r.total}`}
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'italic' : r.tier === 'class' ? 'bg-indigo-50/70' : ''
                          } ${!r.verified ? 'text-red-600' : ''}`}
                        >
                          {r.grandTotal.t || ''}
                        </td>
                        <td
                          className={`border border-slate-800 px-1.5 py-1 text-center tabular-nums font-bold ${
                            r.tier === 'grand' ? 'italic' : r.tier === 'class' ? 'bg-indigo-50/70' : ''
                          }`}
                        >
                          {r.grandTotal.f || ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBTAB 3: Vulnerable Students Breakdown (Poverty 4 + Orphan 3 + Disability 5 + Health 7) */}
        {mainSection === 'studentInfo' && subTab === 'vuln' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-600">
                ស្ថិតិសិស្សលំបាក៖ ភាពក្រីក្រ (៤) • កំព្រា (៣) • ពិការភាព (៥) • បញ្ហាសុខភាព (៧)
              </div>
              <ExportActionBar
                onExportExcel={() => exportTableToExcel(vulnTableRef.current, 'VulnerableStudents', 'ស្ថិតិសិស្សលំបាក.xlsx')}
                printRef={vulnWrapRef}
                fileName="ស្ថិតិសិស្សលំបាក"
                orientation="landscape"
                shareTitle="ស្ថិតិសិស្សលំបាក — កំព្រា ក្រីក្រ ពិការភាព សុខភាព"
                shareText={orgInfo.orgName}
                clearModuleKey="students"
                clearModuleLabel="ព័ត៌មានសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={() => {
                  loadHomeroom();
                  onDataChanged?.();
                }}
                compact
              />
            </div>

            <div ref={vulnWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200 p-1">
              <table ref={vulnTableRef} className="official-table text-[10px]">
                <thead>
                  <tr>
                    <th rowSpan={3} className="sticky left-0 z-10 bg-slate-100 min-w-[115px]">
                      ថ្នាក់ / កម្រិត
                    </th>
                    <th rowSpan={2} colSpan={2}>
                      សិស្សសរុប
                    </th>
                    <th colSpan={POVERTY_TYPES.length * 2} className="bg-amber-50">
                      ភាពក្រីក្រ ({toKhmerNum(POVERTY_TYPES.length)})
                    </th>
                    <th colSpan={ORPHAN_TYPES.length * 2} className="bg-purple-50">
                      សិស្សកំព្រា ({toKhmerNum(ORPHAN_TYPES.length)})
                    </th>
                    <th colSpan={DISABILITY_TYPES.length * 2} className="bg-sky-50">
                      ពិការភាព ({toKhmerNum(DISABILITY_TYPES.length)})
                    </th>
                    <th colSpan={HEALTH_TYPES.length * 2} className="bg-rose-50">
                      បញ្ហាសុខភាព ({toKhmerNum(HEALTH_TYPES.length)})
                    </th>
                  </tr>
                  <tr>
                    {[...POVERTY_TYPES, ...ORPHAN_TYPES, ...DISABILITY_TYPES, ...HEALTH_TYPES].map((lbl) => (
                      <th key={lbl} colSpan={2} className="min-w-[68px]">
                        {lbl}
                      </th>
                    ))}
                  </tr>
                  <tr>
                    <th>រួម</th>
                    <th>ស្រី</th>
                    {[...POVERTY_TYPES, ...ORPHAN_TYPES, ...DISABILITY_TYPES, ...HEALTH_TYPES].map((lbl) => (
                      <React.Fragment key={`${lbl}-sub`}>
                        <th>រួម</th>
                        <th>ស្រី</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {vulnRows.map((r) => (
                    <tr key={r.label} className={tierRowClass(r.tier)}>
                      <td className="sticky left-0 bg-slate-50 font-bold whitespace-nowrap">{r.label}</td>
                      <td className="text-center font-bold tabular-nums">{toKhmerNum(r.total)}</td>
                      <td className="text-center tabular-nums text-rose-700">{toKhmerNum(r.fem)}</td>
                      {POVERTY_TYPES.map((k) => (
                        <React.Fragment key={`${r.label}-p-${k}`}>
                          <td className="text-center tabular-nums">{r.pov[k].t ? toKhmerNum(r.pov[k].t) : ''}</td>
                          <td className="text-center tabular-nums text-rose-600">{r.pov[k].f ? toKhmerNum(r.pov[k].f) : ''}</td>
                        </React.Fragment>
                      ))}
                      {ORPHAN_TYPES.map((k) => (
                        <React.Fragment key={`${r.label}-o-${k}`}>
                          <td className="text-center tabular-nums">{r.orp[k].t ? toKhmerNum(r.orp[k].t) : ''}</td>
                          <td className="text-center tabular-nums text-rose-600">{r.orp[k].f ? toKhmerNum(r.orp[k].f) : ''}</td>
                        </React.Fragment>
                      ))}
                      {DISABILITY_TYPES.map((k) => (
                        <React.Fragment key={`${r.label}-d-${k}`}>
                          <td className="text-center tabular-nums">{r.dis[k].t ? toKhmerNum(r.dis[k].t) : ''}</td>
                          <td className="text-center tabular-nums text-rose-600">{r.dis[k].f ? toKhmerNum(r.dis[k].f) : ''}</td>
                        </React.Fragment>
                      ))}
                      {HEALTH_TYPES.map((k) => (
                        <React.Fragment key={`${r.label}-h-${k}`}>
                          <td className="text-center tabular-nums">{r.hlt[k].t ? toKhmerNum(r.hlt[k].t) : ''}</td>
                          <td className="text-center tabular-nums text-rose-600">{r.hlt[k].f ? toKhmerNum(r.hlt[k].f) : ''}</td>
                        </React.Fragment>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBTAB 4: Difficult Family Table (Column P) */}
        {mainSection === 'studentInfo' && subTab === 'family' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-600">
                រាប់ដោយផ្ទាល់ពីជួរឈរ P ក្នុង Students Infor ធៀបនឹងក្បាលតារាងប្រភេទគ្រួសារជួបការលំបាកទាំង ៩
              </div>
              <ExportActionBar
                onExportExcel={() => exportTableToExcel(famTableRef.current, 'FamilyDifficulty', 'គ្រួសារជួបការលំបាក.xlsx')}
                printRef={famWrapRef}
                fileName="គ្រួសារជួបការលំបាក"
                orientation="landscape"
                shareTitle="ស្ថិតិសិស្សមកពីគ្រួសារជួបការលំបាក (ជួរឈរ P)"
                shareText={`${orgInfo.orgName} • ទិន្នន័យ Students Infor`}
                clearModuleKey="students"
                clearModuleLabel="ព័ត៌មានសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={() => {
                  loadHomeroom();
                  onDataChanged?.();
                }}
                compact
              />
            </div>

            <div ref={famWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200">
              <table ref={famTableRef} className="official-table text-[11px]">
                <thead>
                  <tr>
                    <th rowSpan={3} className="sticky left-0 z-10 bg-slate-100">
                      ថ្នាក់ / កម្រិត
                    </th>
                    <th rowSpan={2} colSpan={2}>
                      សិស្សដើមឆ្នាំ
                    </th>
                    <th colSpan={20}>ចំនួនសិស្សមកពីគ្រួសារជួបការលំបាក (ជួរឈរ P)</th>
                  </tr>
                  <tr>
                    {HM_FAM_TYPES.map((ft) => (
                      <th key={ft} colSpan={2} className="min-w-[88px]">
                        {ft}
                      </th>
                    ))}
                    <th colSpan={2}>សរុប</th>
                  </tr>
                  <tr>
                    <th>សរុប</th>
                    <th>ស្រី</th>
                    {HM_FAM_TYPES.map((ft) => (
                      <React.Fragment key={`${ft}-sub`}>
                        <th>សរុប</th>
                        <th>ស្រី</th>
                      </React.Fragment>
                    ))}
                    <th>សរុប</th>
                    <th>ស្រី</th>
                  </tr>
                </thead>
                <tbody>
                  {famStatsRows.map((row) => (
                    <tr key={row.label} className={tierRowClass(row.tier)}>
                      <td className="sticky left-0 bg-slate-50 font-bold whitespace-nowrap">{row.label}</td>
                      <td className="text-center tabular-nums">{toKhmerNum(row.initT)}</td>
                      <td className="text-center tabular-nums">{toKhmerNum(row.initF)}</td>
                      {HM_FAM_TYPES.map((ft) => (
                        <React.Fragment key={`${row.label}-${ft}`}>
                          <td className="text-center tabular-nums">
                            {row.counts[ft].t ? toKhmerNum(row.counts[ft].t) : ''}
                          </td>
                          <td className="text-center tabular-nums">
                            {row.counts[ft].f ? toKhmerNum(row.counts[ft].f) : ''}
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="text-center font-bold tabular-nums text-rose-700">
                        {toKhmerNum(row.famSumT)}
                      </td>
                      <td className="text-center font-bold tabular-nums text-rose-700">
                        {toKhmerNum(row.famSumF)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBTAB 5: Named Special List (Orphan / Poor / Family / Disability / Health + Sub-options) */}
        {mainSection === 'studentInfo' && subTab === 'special' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'ALL', label: 'ទាំងអស់' },
                  { id: 'ORPHAN', label: 'កំព្រា' },
                  { id: 'POOR', label: 'បណ្ណក្រីក្រ' },
                  { id: 'FAMILY', label: 'គ្រួសារលំបាក (P)' },
                  { id: 'DISABILITY', label: 'ពិការភាព' },
                  { id: 'HEALTH', label: 'បញ្ហាសុខភាព' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSpecialFilter(f.id as any)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                      specialFilter === f.id
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
                <span className="text-xs font-bold text-slate-700 ml-1 tabular-nums">
                  (សរុប {toKhmerNum(specialNamedList.length)} នាក់ · ស្រី {toKhmerNum(specialFemaleCount)} នាក់)
                </span>
              </div>

              <ExportActionBar
                onExportExcel={() => {
                  exportObjectsToExcel(
                    specialNamedList.map((s, idx) => ({
                      'ល.រ': idx + 1,
                      អត្តលេខ: s.studentId,
                      'គោត្តនាម-នាម': s.studentName,
                      ភេទ: s.gender,
                      ថ្ងៃខែឆ្នាំកំណើត: s.dob || s.values?.[3] || '',
                      ថ្នាក់: s.className,
                      កំព្រា: s.values?.[11] || s.profile?.orphan || '',
                      ក្រីក្រ: s.values?.[12] || s.profile?.poverty || '',
                      ពិការភាព: s.values?.[13] || s.profile?.disability || '',
                      សុខភាព: s.values?.[14] || s.profile?.health || '',
                      'គ្រួសារលំបាក (P)': s.values?.[15] || s.profile?.familyDiff || '',
                      ទូរសព្ទអាណាព្យាបាល: s.parentPhone,
                      អាសយដ្ឋានបច្ចុប្បន្ន: s.address || s.values?.[6] || '',
                      ផ្សេងៗ: s.profile?.note || '',
                    })),
                    'SpecialStudents',
                    `បញ្ជីឈ្មោះសិស្សលំបាក_${specialFilter}.xlsx`
                  );
                }}
                printRef={specialWrapRef}
                fileName={`បញ្ជីឈ្មោះសិស្សលំបាក_${specialFilter}`}
                orientation="landscape"
                shareTitle="បញ្ជីឈ្មោះសិស្សកំព្រា / ក្រីក្រ / សុខភាព / គ្រួសារលំបាក"
                shareText={`${orgInfo.orgName} • សរុប ${specialNamedList.length} នាក់ (ស្រី ${specialFemaleCount} នាក់)`}
                clearModuleKey="students"
                clearModuleLabel="ព័ត៌មានសិស្ស"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={() => {
                  loadHomeroom();
                  onDataChanged?.();
                }}
                compact
              />
            </div>

            {/* Detailed Sub-Filter Options: Orphan, Poverty, Dynamic Disability, Dynamic Health */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-purple-900 mb-1">កំព្រា</label>
                <select
                  value={orphanSubFilter}
                  onChange={(e) => {
                    setOrphanSubFilter(e.target.value);
                    if (e.target.value !== 'ALL' && specialFilter !== 'ALL' && specialFilter !== 'ORPHAN') {
                      setSpecialFilter('ORPHAN');
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">-- ទាំងអស់ --</option>
                  {ORPHAN_TYPES.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-amber-900 mb-1">បណ្ណក្រីក្រ</label>
                <select
                  value={poorSubFilter}
                  onChange={(e) => {
                    setPoorSubFilter(e.target.value);
                    if (e.target.value !== 'ALL' && specialFilter !== 'ALL' && specialFilter !== 'POOR') {
                      setSpecialFilter('POOR');
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">-- ទាំងអស់ --</option>
                  {POVERTY_TYPES.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-sky-900 mb-1">
                  ពិការភាព (ជម្រើសដែលមាន)
                </label>
                <select
                  value={disabilitySubFilter}
                  onChange={(e) => {
                    setDisabilitySubFilter(e.target.value);
                    if (e.target.value !== 'ALL' && specialFilter !== 'ALL' && specialFilter !== 'DISABILITY') {
                      setSpecialFilter('DISABILITY');
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">-- ទាំងអស់ ({toKhmerNum(availableDisabilityOptions.length)}) --</option>
                  {availableDisabilityOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value} ({toKhmerNum(opt.count)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-rose-900 mb-1">
                  សុខភាព (ជម្រើសដែលមាន)
                </label>
                <select
                  value={healthSubFilter}
                  onChange={(e) => {
                    setHealthSubFilter(e.target.value);
                    if (e.target.value !== 'ALL' && specialFilter !== 'ALL' && specialFilter !== 'HEALTH') {
                      setSpecialFilter('HEALTH');
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                >
                  <option value="ALL">-- ទាំងអស់ ({toKhmerNum(availableHealthOptions.length)}) --</option>
                  {availableHealthOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value} ({toKhmerNum(opt.count)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col justify-end">
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះ..."
                      className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  {(orphanSubFilter !== 'ALL' ||
                    poorSubFilter !== 'ALL' ||
                    disabilitySubFilter !== 'ALL' ||
                    healthSubFilter !== 'ALL' ||
                    specialFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSpecialFilter('ALL');
                        setOrphanSubFilter('ALL');
                        setPoorSubFilter('ALL');
                        setDisabilitySubFilter('ALL');
                        setHealthSubFilter('ALL');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold whitespace-nowrap"
                    >
                      សម្អាត
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div ref={specialWrapRef} className="overflow-x-auto bg-white rounded-xl border border-slate-200 p-1">
              <table className="official-table text-xs">
                <thead>
                  <tr>
                    <th className="w-10">ល.រ</th>
                    <th>គោត្តនាម និងនាម</th>
                    <th>ភេទ</th>
                    <th className="whitespace-nowrap">ថ្ងៃខែឆ្នាំកំណើត</th>
                    <th>ថ្នាក់</th>
                    <th>កំព្រា</th>
                    <th>ក្រីក្រ</th>
                    <th>ពិការភាព</th>
                    <th>សុខភាព</th>
                    <th>គ្រួសារលំបាក (P)</th>
                    <th>ទូរសព្ទអាណាព្យាបាល</th>
                    <th className="min-w-[160px]">អាសយដ្ឋានបច្ចុប្បន្ន</th>
                    <th className="min-w-[130px]">ផ្សេងៗ</th>
                  </tr>
                </thead>
                <tbody>
                  {specialNamedList.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="text-center py-6 text-slate-400">
                        មិនមានសិស្សក្នុងប្រភេទដែលបានជ្រើសរើសទេ
                      </td>
                    </tr>
                  ) : (
                    specialNamedList.map((s, idx) => {
                      const noteValue =
                        noteDrafts[s.id] !== undefined ? noteDrafts[s.id] : s.profile?.note || '';
                      return (
                        <tr key={s.id}>
                          <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                          <td className="font-bold text-slate-900 whitespace-nowrap">{s.studentName}</td>
                          <td className="text-center">{s.gender}</td>
                          <td className="text-center font-mono-num whitespace-nowrap">
                            {s.dob || s.values?.[3] || '-'}
                          </td>
                          <td className="text-center font-bold">{s.className}</td>
                          <td className="text-purple-800">{s.values?.[11] || s.profile?.orphan || '-'}</td>
                          <td className="text-amber-800">{s.values?.[12] || s.profile?.poverty || '-'}</td>
                          <td className="text-sky-800">{s.values?.[13] || s.profile?.disability || '-'}</td>
                          <td className="text-rose-800">{s.values?.[14] || s.profile?.health || '-'}</td>
                          <td className="text-red-800 font-semibold">{s.values?.[15] || s.profile?.familyDiff || '-'}</td>
                          <td className="font-mono-num text-center whitespace-nowrap">{s.parentPhone || '-'}</td>
                          <td className="text-[11px] text-slate-700 leading-snug">
                            {s.address || s.values?.[6] || '-'}
                          </td>
                          <td className="text-[11px]">
                            <span className="hidden print:inline">{noteValue}</span>
                            <input
                              type="text"
                              value={noteValue}
                              disabled={savingNoteId === s.id}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))
                              }
                              onBlur={(e) => handleQuickNoteSave(s, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              placeholder="សម្គាល់..."
                              className="print:hidden w-full min-w-[110px] px-2 py-1 rounded border border-slate-200 bg-white text-[11px] focus:border-violet-400 outline-none disabled:opacity-50"
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBTAB 6: Clean Monthly Grade & Absence Entry */}
        {mainSection === 'studentInfo' && subTab === 'monthly' && (
          <div className="space-y-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="font-bold text-slate-700">ឆ្នាំសិក្សា៖</label>
                  <input
                    type="text"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num w-28"
                  />
                  <label className="font-bold text-slate-700 ml-1">ខែ៖</label>
                  <select
                    value={activeMonth}
                    onChange={(e) => {
                      setActiveMonth(e.target.value);
                      if (!selectedMonths.includes(e.target.value)) {
                        setSelectedMonths([e.target.value]);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                  >
                    {ACADEMIC_MONTH_ORDER.map((mCode) => (
                      <option key={mCode} value={mCode}>
                        ខែ{KH_MONTHS[Number(mCode) - 1]}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQ}
                      onChange={(e) => setSearchQ(e.target.value)}
                      placeholder="ស្វែងរកឈ្មោះសិស្ស..."
                      className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs w-44"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveMonthly}
                    disabled={savingMonthly}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold disabled:opacity-60 shadow-xs"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {savingMonthly
                        ? 'កំពុងរក្សាទុក...'
                        : dirtyCountForActiveMonth > 0
                        ? `រក្សាទុក (${toKhmerNum(dirtyCountForActiveMonth)} ការកែប្រែ)`
                        : 'រក្សាទុករបាយការណ៍ខែ'}
                    </span>
                  </button>
                  <ExportActionBar
                    onExportExcel={() => {
                      const monthRows = monthlyEntries
                        .filter((m) => String(m.month) === String(activeMonth))
                        .map((m, i) => ({
                          'ល.រ': i + 1,
                          ឆ្នាំសិក្សា: m.academicYear,
                          ខែ: KH_MONTHS[Number(m.month) - 1] || m.month,
                          ថ្នាក់: m.className,
                          អត្តលេខ: m.studentId,
                          ឈ្មោះសិស្ស: m.studentName,
                          និទ្ទេស: m.grade,
                          អវត្តមាន: m.absent,
                        }));
                      exportObjectsToExcel(monthRows, 'MonthlyGrades', `របាយការណ៍និទ្ទេស_${academicYear}.xlsx`);
                    }}
                    printRef={monthlyWrapRef}
                    fileName={`របាយការណ៍ប្រចាំខែ_${activeMonth}`}
                    orientation="landscape"
                    shareTitle={`របាយការណ៍ប្រចាំខែ (និទ្ទេស) — ${academicYear}`}
                    shareText={`${orgInfo.orgName} • ឆ្នាំសិក្សា ${academicYear}`}
                    clearModuleKey="students"
                    clearModuleLabel="របាយការណ៍ប្រចាំខែ និងព័ត៌មានសិស្ស"
                    userForClear={user}
                    canClearOnExport={user.isAdmin}
                    onAfterClear={() => {
                      loadHomeroom();
                      loadMonthly();
                      onDataChanged?.();
                    }}
                    compact
                  />
                </div>
              </div>

              {/* Clean Status Bar + Dedicated Button to Open Grade Summary Panel */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600 tabular-nums">
                  <span>
                    បានបញ្ចូលនិទ្ទេសខែ{KH_MONTHS[Number(activeMonth) - 1]}៖{' '}
                    <strong className="text-slate-900">
                      {toKhmerNum(activeMonthStats.graded)}/{toKhmerNum(activeMonthStats.total)}
                    </strong>{' '}
                    នាក់
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>
                    អវត្តមានសរុប៖ <strong className="text-red-700">{toKhmerNum(activeMonthStats.absents)}</strong>
                  </span>
                  {dirtyCountForActiveMonth > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-bold text-amber-700">
                        មាន {toKhmerNum(dirtyCountForActiveMonth)} ការកែប្រែមិនទាន់រក្សាទុក
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMonths([activeMonth]);
                    setSubTab('gradeSummary');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition-colors"
                >
                  <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    📊 សរុបចំនួនសិស្សតាមនិទ្ទេស ({KH_MONTHS[Number(activeMonth) - 1]}) — {orgInfo.orgName}
                  </span>
                </button>
              </div>
            </div>

            <div ref={monthlyWrapRef} className="space-y-3 bg-white">
              {/* Monthly Editable Student Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="official-table">
                  <thead>
                    <tr>
                      <th className="w-10">ល.រ</th>
                      <th>គោត្តនាម-នាម</th>
                      <th>ភេទ</th>
                      <th>ថ្នាក់ទី</th>
                      <th>និទ្ទេសខែ{KH_MONTHS[Number(activeMonth) - 1]}</th>
                      <th>ចំនួនអវត្តមាន</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedStudents.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="text-center py-6 text-slate-400">
                          មិនមានទិន្នន័យសិស្សទេ
                        </td>
                      </tr>
                    ) : (
                      pagedStudents.map((s, idx) => {
                        const rowNum = (safePage - 1) * pageSize + idx + 1;
                        const normKey = makeMonthlyKey(s.className, s.studentName, activeMonth);
                        const entry = monthlyMap.get(normKey);
                        const isDirty = Boolean(dirtyMonthlyKeys[normKey]);
                        return (
                          <tr key={s.id} className={isDirty ? 'bg-amber-50/50' : ''}>
                            <td className="text-center tabular-nums">{toKhmerNum(rowNum)}</td>
                            <td className="font-bold text-slate-900">{s.studentName}</td>
                            <td className="text-center">{s.gender}</td>
                            <td className="text-center font-bold">{s.className}</td>
                            <td className="text-center">
                              <select
                                value={entry?.grade || ''}
                                onChange={(e) => updateMonthlyCell(s, 'grade', e.target.value)}
                                className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                              >
                                <option value="">--</option>
                                {HM_GRADES.map((g) => (
                                  <option key={g} value={g}>
                                    {g}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="text-center">
                              <input
                                type="number"
                                min={0}
                                value={entry?.absent ?? 0}
                                onChange={(e) => updateMonthlyCell(s, 'absent', e.target.value)}
                                className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-center font-mono-num text-xs"
                              />
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 text-xs pt-1">
                  <span className="text-slate-600 tabular-nums">
                    ទំព័រទី {toKhmerNum(safePage)}/{toKhmerNum(totalPages)} ({toKhmerNum(filteredStudents.length)} នាក់)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>មុន</span>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-semibold disabled:opacity-40"
                    >
                      <span>បន្ទាប់</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUBTAB 7: Dedicated Grade Summary View — 📊 សរុបចំនួនសិស្សតាមនិទ្ទេស */}
        {mainSection === 'studentInfo' && subTab === 'gradeSummary' && (
          <div className="space-y-4">
            <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSubTab('monthly')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-bold"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>បញ្ចូលនិទ្ទេស</span>
                  </button>
                  <h3 className="font-bold text-sm md:text-base text-emerald-950">
                    📊 សរុបចំនួនសិស្សតាមនិទ្ទេស ({monthsSummaryLabel}) — {orgInfo.orgName}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="font-bold text-slate-700">ឆ្នាំសិក្សា៖</label>
                  <input
                    type="text"
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono-num w-28"
                  />
                  <ExportActionBar
                    onExportExcel={() =>
                      exportTableToExcel(
                        gradeSummaryTableRef.current,
                        'GradeSummary',
                        `សរុបចំនួនសិស្សតាមនិទ្ទេស_${monthsSummaryLabel}_${academicYear}.xlsx`
                      )
                    }
                    printRef={gradeSummaryWrapRef}
                    fileName={`សរុបចំនួនសិស្សតាមនិទ្ទេស_${monthsSummaryLabel}`}
                    orientation="landscape"
                    shareTitle={`សរុបចំនួនសិស្សតាមនិទ្ទេស (${monthsSummaryLabel}) — ${orgInfo.orgName}`}
                    shareText={`ឆ្នាំសិក្សា ${academicYear} • សិស្សសរុប ${records.length} នាក់`}
                    clearModuleKey="students"
                    clearModuleLabel="របាយការណ៍ប្រចាំខែ និងព័ត៌មានសិស្ស"
                    userForClear={user}
                    canClearOnExport={user.isAdmin}
                    onAfterClear={() => {
                      loadHomeroom();
                      loadMonthly();
                      onDataChanged?.();
                    }}
                    compact
                  />
                </div>
              </div>

              {/* Multi-Month Selector (Nov -> Oct) */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-emerald-200/80 text-[11px]">
                <span className="font-bold text-slate-700 mr-1">ជ្រើសរើសខែ៖</span>
                {ACADEMIC_MONTH_ORDER.map((mCode) => {
                  const checked = selectedMonths.includes(mCode);
                  return (
                    <label
                      key={mCode}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border cursor-pointer font-semibold transition-colors ${
                        checked
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMonthCheck(mCode)}
                        className="sr-only"
                      />
                      <span>{KH_MONTHS[Number(mCode) - 1]}</span>
                    </label>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSelectedMonths([...ACADEMIC_MONTH_ORDER])}
                  className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold"
                >
                  ទាំង ១២ ខែ
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMonths([activeMonth])}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold"
                >
                  តែខែ{KH_MONTHS[Number(activeMonth) - 1]}
                </button>
              </div>
            </div>

            <div ref={gradeSummaryWrapRef} className="bg-white rounded-xl border border-slate-200 p-2 space-y-2">
              <div className="text-center font-bold text-xs text-slate-900 py-1">
                📊 សរុបចំនួនសិស្សតាមនិទ្ទេស ({monthsSummaryLabel}) — {orgInfo.orgName} • ឆ្នាំសិក្សា {academicYear}
              </div>
              <div className="overflow-x-auto">
                <table ref={gradeSummaryTableRef} className="official-table text-[11px]">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 bg-slate-100 min-w-[140px]">ថ្នាក់ / កម្រិត</th>
                      <th>សិស្សសរុប</th>
                      <th>ស្រី</th>
                      {HM_GRADES.map((g) => (
                        <th key={g}>
                          និទ្ទេស {g}
                          {g === 'X' ? ' (បោះបង់)' : ''}
                        </th>
                      ))}
                      <th>អវត្តមានសរុប</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classGradeSummary.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="text-center py-6 text-slate-400">
                          មិនមានថ្នាក់សម្រាប់បង្ហាញទេ
                        </td>
                      </tr>
                    ) : (
                      classGradeSummary.map((row) => (
                        <tr key={row.label} className={tierRowClass(row.tier)}>
                          <td className="sticky left-0 bg-inherit font-bold whitespace-nowrap text-slate-900">
                            {row.label}
                          </td>
                          <td className="text-center font-bold tabular-nums">{toKhmerNum(row.total)}</td>
                          <td className="text-center tabular-nums">{toKhmerNum(row.female)}</td>
                          {HM_GRADES.map((g) => (
                            <td key={g} className="text-center tabular-nums whitespace-nowrap">
                              <span className="font-bold">{toKhmerNum(row.gradeCounts[g].t)}</span>{' '}
                              <span className="text-rose-600 text-[10px]">
                                (ស:{toKhmerNum(row.gradeCounts[g].f)})
                              </span>
                            </td>
                          ))}
                          <td className="text-center font-bold text-red-700 tabular-nums">
                            {toKhmerNum(row.absTotal)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {(() => {
                const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
                return (
                  <div className="hidden print:flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
                    <div className="text-center min-w-[240px] space-y-0.5">
                      <div>{dt.lunarLine}</div>
                      <div>{dt.solarLine}</div>
                      <div className="font-bold mt-1">នាយកសាលា</div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}
          </>
        )}

      </section>
        </>
      )}

      {/* Add/Edit Student Modal (including Student Status + Column P Difficult Family) */}
      {stuModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-violet-800 text-white px-5 py-3 flex items-center justify-between">
              <span className="font-bold text-sm">
                {editingStu ? `កែប្រែព័ត៌មានសិស្ស៖ ${editingStu.studentName}` : 'បន្ថែមសិស្សថ្មី'}
              </span>
              <button type="button" onClick={() => setStuModalOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* Student Official ID Card Photo (3:4 White Shirt + Blue Background with AI Check) */}
              <div className="sm:col-span-2 bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {stuPhoto ? (
                    <img
                      src={stuPhoto}
                      alt={stuValues[1] || 'រូបកាតសិស្ស'}
                      referrerPolicy="no-referrer"
                      className="w-12 h-16 rounded-lg object-cover border border-blue-300 bg-[#1b69c9] shrink-0 shadow-2xs"
                    />
                  ) : (
                    <div className="w-12 h-16 rounded-lg bg-white border border-dashed border-blue-300 flex items-center justify-center text-blue-500 shrink-0">
                      <Camera className="w-5 h-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-bold text-blue-950">
                      រូបថតកាតសិស្ស (ស្តង់ដារ 3×4 · អាវពណ៌ស · ផ្ទៃខៀវ)
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                      ថតតាមកាមេរ៉ា ឬជ្រើសរូបពីឯកសារ — ប្រព័ន្ធ AI នឹងត្រួតពិនិត្យផ្ទៃមុខ និងជួយកែសម្រួលអាវស ផ្ទៃខៀវស្វ័យប្រវត្តិ។
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setStuPhotoTarget({ mode: 'form' })}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{stuPhoto ? 'ប្ដូររូបថត' : 'បន្ថែមរូបថត'}</span>
                  </button>
                  {stuPhoto && (
                    <button
                      type="button"
                      onClick={() => setStuPhoto('')}
                      className="px-2.5 py-2 min-h-[38px] rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold whitespace-nowrap"
                    >
                      លុបរូប
                    </button>
                  )}
                </div>
              </div>

              <div className="sm:col-span-2 bg-violet-50 border border-violet-200 rounded-xl p-2.5">
                <label className="block font-bold text-violet-900 mb-1">
                  ស្ថានភាពសិស្សប្រចាំឆ្នាំ (សិស្សថ្មី / សិស្សឡើងថ្នាក់ / សិស្សផ្ទេរចូល / សិស្សផ្ទេរចេញ / សិស្សចូលរៀនឡើងវិញ / សិស្សត្រួតថ្នាក់ / សិស្សបោះបង់)
                </label>
                <select
                  value={stuStatus}
                  onChange={(e) => setStuStatus(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-violet-300 bg-white font-bold"
                >
                  {STUDENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              {headers.map((lbl, idx) => (
                <React.Fragment key={idx}>
                  {idx === 6 ? (
                    /* Structured Current Address (G) — ភូមិ / ឃុំ / ស្រុក / ខេត្ត */
                    <div className="sm:col-span-2 bg-emerald-50/50 border border-emerald-200 rounded-xl p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>អាសយដ្ឋានបច្ចុប្បន្ន (G)</span>
                        </label>
                        {hasAnyAddressPart(stuBirthPlace) && (
                          <button
                            type="button"
                            onClick={() => setStuCurrentAddress({ ...stuBirthPlace })}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-300 bg-white hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800"
                          >
                            <Copy className="w-3 h-3" />
                            <span>ដូចទីកន្លែងកំណើត</span>
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ភូមិ</label>
                          <input
                            type="text"
                            value={stuCurrentAddress.village}
                            onChange={(e) =>
                              setStuCurrentAddress((prev) => ({ ...prev, village: e.target.value }))
                            }
                            placeholder="ឧ. ដៃអាវ"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ឃុំ / សង្កាត់</label>
                          <input
                            type="text"
                            value={stuCurrentAddress.commune}
                            onChange={(e) =>
                              setStuCurrentAddress((prev) => ({ ...prev, commune: e.target.value }))
                            }
                            placeholder="ឧ. ស្រែណូយ"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ស្រុក / ក្រុង / ខណ្ឌ</label>
                          <input
                            type="text"
                            value={stuCurrentAddress.district}
                            onChange={(e) =>
                              setStuCurrentAddress((prev) => ({ ...prev, district: e.target.value }))
                            }
                            placeholder="ឧ. វ៉ារិន"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ខេត្ត / រាជធានី</label>
                          <select
                            value={stuCurrentAddress.province}
                            onChange={(e) =>
                              setStuCurrentAddress((prev) => ({ ...prev, province: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                          >
                            <option value="">-- ជ្រើសរើសខេត្ត --</option>
                            {Array.from(
                              new Set([
                                ...CAMBODIA_PROVINCES,
                                ...(stuCurrentAddress.province ? [stuCurrentAddress.province] : []),
                              ])
                            ).map((prov) => (
                              <option key={prov} value={prov}>
                                {prov}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {hasAnyAddressPart(stuCurrentAddress) && (
                        <div className="text-[11px] text-emerald-800">
                          អាសយដ្ឋានពេញ៖ <strong>{formatCambodiaAddress(stuCurrentAddress)}</strong>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className={idx === 15 ? 'sm:col-span-2' : ''}>
                      <label className="block font-semibold text-slate-700 mb-1">{lbl}</label>
                      {idx === 2 ? (
                        <select
                          value={stuValues[idx] || 'ប្រុស'}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[idx] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="ប្រុស">ប្រុស</option>
                          <option value="ស្រី">ស្រី</option>
                        </select>
                      ) : idx === 11 ? (
                        <select
                          value={stuValues[11] || ''}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[11] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- គ្មាន --</option>
                          {Array.from(
                            new Set([...ORPHAN_TYPES, ...(stuValues[11] ? [stuValues[11]] : [])])
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : idx === 12 ? (
                        <select
                          value={stuValues[12] || ''}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[12] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- គ្មាន --</option>
                          {Array.from(
                            new Set([...POVERTY_TYPES, ...(stuValues[12] ? [stuValues[12]] : [])])
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : idx === 13 ? (
                        <select
                          value={stuValues[13] || ''}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[13] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- គ្មាន --</option>
                          {Array.from(
                            new Set([
                              ...availableDisabilityOptions.map((o) => o.value),
                              ...DISABILITY_TYPES,
                              ...(stuValues[13] ? [stuValues[13]] : []),
                            ])
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : idx === 14 ? (
                        <select
                          value={stuValues[14] || ''}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[14] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- គ្មាន --</option>
                          {Array.from(
                            new Set([
                              ...availableHealthOptions.map((o) => o.value),
                              ...HEALTH_TYPES,
                              ...(stuValues[14] ? [stuValues[14]] : []),
                            ])
                          ).map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      ) : idx === 15 ? (
                        <select
                          value={stuValues[15] || ''}
                          onChange={(e) => {
                            const next = [...stuValues];
                            next[15] = e.target.value;
                            setStuValues(next);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50/40 font-semibold"
                        >
                          <option value="">-- គ្មាន / ធម្មតា --</option>
                          {HM_FAM_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {ft}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={idx === 3 ? 'date' : 'text'}
                          value={stuValues[idx] || ''}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            const next = [...stuValues];
                            next[idx] = nextVal;
                            setStuValues(next);
                            if (idx === 4 && !editingStu) {
                              const g = extractGradeNumber(nextVal);
                              if (g !== null && g >= 10 && g <= 12) {
                                const defTrack = classTracks[nextVal.trim().toUpperCase()] || '';
                                setStuClassTrack(normalizeClassTrack(defTrack));
                              } else {
                                setStuClassTrack('មិនមាន');
                              }
                            }
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      )}
                    </div>
                  )}

                  {/* High School Stream / Class Track Selector for Grades 10–12 right after ថ្នាក់ទី (idx === 4) */}
                  {idx === 4 && (() => {
                    const gNum = extractGradeNumber(stuValues[4] || '');
                    if (gNum === null || gNum < 10 || gNum > 12) return null;
                    return (
                      <div className="sm:col-span-2 bg-indigo-50/70 border border-indigo-200 rounded-xl p-3">
                        <label className="block font-bold text-indigo-950 mb-1">
                          ជម្រើសថ្នាក់ (សម្រាប់ថ្នាក់ទី ១០ ដល់ ១២)
                        </label>
                        <select
                          value={stuClassTrack}
                          onChange={(e) => setStuClassTrack(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white font-semibold text-slate-900"
                        >
                          {STUDENT_CLASS_TRACKS.map((tr) => (
                            <option key={tr} value={tr}>
                              {tr}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })()}

                  {/* Place of Birth structured form right after Date of Birth (idx === 3) */}
                  {idx === 3 && (
                    <div className="sm:col-span-2 bg-sky-50/60 border border-sky-200 rounded-xl p-3 space-y-2">
                      <label className="font-bold text-sky-900 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>ទីកន្លែងកំណើត</span>
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ភូមិ</label>
                          <input
                            type="text"
                            value={stuBirthPlace.village}
                            onChange={(e) =>
                              setStuBirthPlace((prev) => ({ ...prev, village: e.target.value }))
                            }
                            placeholder="ឧ. ដៃអាវ"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ឃុំ / សង្កាត់</label>
                          <input
                            type="text"
                            value={stuBirthPlace.commune}
                            onChange={(e) =>
                              setStuBirthPlace((prev) => ({ ...prev, commune: e.target.value }))
                            }
                            placeholder="ឧ. ស្រែណូយ"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ស្រុក / ក្រុង / ខណ្ឌ</label>
                          <input
                            type="text"
                            value={stuBirthPlace.district}
                            onChange={(e) =>
                              setStuBirthPlace((prev) => ({ ...prev, district: e.target.value }))
                            }
                            placeholder="ឧ. វ៉ារិន"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ខេត្ត / រាជធានី</label>
                          <select
                            value={stuBirthPlace.province}
                            onChange={(e) =>
                              setStuBirthPlace((prev) => ({ ...prev, province: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                          >
                            <option value="">-- ជ្រើសរើសខេត្ត --</option>
                            {Array.from(
                              new Set([
                                ...CAMBODIA_PROVINCES,
                                ...(stuBirthPlace.province ? [stuBirthPlace.province] : []),
                              ])
                            ).map((prov) => (
                              <option key={prov} value={prov}>
                                {prov}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      {hasAnyAddressPart(stuBirthPlace) && (
                        <div className="text-[11px] text-sky-800">
                          ទីកន្លែងកំណើតពេញ៖ <strong>{formatCambodiaAddress(stuBirthPlace)}</strong>
                        </div>
                      )}
                    </div>
                  )}
                </React.Fragment>
              ))}
              {/* Scholarship Type Section */}
              <div className="sm:col-span-2 p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-900 text-xs">
                  <Award className="w-4 h-4 text-amber-600" />
                  <span>ប្រភេទអាហារូបករណ៍</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      ជ្រើសរើសប្រភេទអាហារូបករណ៍
                    </label>
                    <select
                      value={stuScholarshipType}
                      onChange={(e) => {
                        setStuScholarshipType(e.target.value);
                        if (e.target.value !== 'ផ្សេងៗ') {
                          setStuScholarshipCustom('');
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white font-semibold text-slate-900"
                    >
                      <option value="">-- គ្មានអាហារូបករណ៍ --</option>
                      <option value="មជជ">មជជ</option>
                      <option value="PB">PB</option>
                      <option value="Peach Foundation">Peach Foundation</option>
                      <option value="ផ្សេងៗ">ផ្សេងៗ (បញ្ចូលឈ្មោះអាហារូបករណ៍)</option>
                    </select>
                  </div>
                  {stuScholarshipType === 'ផ្សេងៗ' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        បញ្ចូលឈ្មោះអាហារូបករណ៍ផ្សេងៗ
                      </label>
                      <input
                        type="text"
                        value={stuScholarshipCustom}
                        onChange={(e) => setStuScholarshipCustom(e.target.value)}
                        placeholder="ឧ. អង្គការ..., ក្រសួងអប់រំ..."
                        className="w-full px-2.5 py-1.5 rounded-lg border border-amber-300 bg-white"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Student Health Tracking Section inside Individual Student Edit Form */}
              <div className="sm:col-span-2 p-3 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-rose-900 text-xs">
                    <HeartPulse className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>ការតាមដានសុខភាពសិស្ស (សម្រាប់តារាង និងសៀវភៅតាមដានសុខភាព)</span>
                  </div>
                  {editingStu && (
                    <button
                      type="button"
                      onClick={() => {
                        setStuModalOpen(false);
                        setSelectedHealthStudentId(editingStu.id);
                        setMainSection('health');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-300 bg-white hover:bg-rose-100 text-rose-800 text-[11px] font-bold whitespace-nowrap"
                    >
                      <HeartPulse className="w-3 h-3 shrink-0" />
                      <span>បើកសៀវភៅសុខភាព</span>
                    </button>
                  )}
                </div>

                {(() => {
                  const bmiCalc = computeBmiAndNutrition(
                    stuHealthProfile.heightCm,
                    stuHealthProfile.weightKg
                  );
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ក្រុមឈាម
                        </label>
                        <select
                          value={stuHealthProfile.bloodType || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, bloodType: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- មិនទាន់កំណត់ --</option>
                          {BLOOD_TYPES.map((bt) => (
                            <option key={bt} value={bt}>
                              {bt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          កម្ពស់ (cm)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="40"
                          max="250"
                          value={stuHealthProfile.heightCm ?? ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({
                              ...p,
                              heightCm: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          placeholder="ឧ. 156"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ទម្ងន់ (kg) {bmiCalc.bmi ? `· BMI ${bmiCalc.bmi}` : ''}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          min="5"
                          max="250"
                          value={stuHealthProfile.weightKg ?? ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({
                              ...p,
                              weightKg: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          placeholder="ឧ. 45.5"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ស្ថានភាពអាហារូបត្ថម្ភ
                        </label>
                        <select
                          value={stuHealthProfile.nutritionStatus || bmiCalc.nutrition || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, nutritionStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- គណនាស្វ័យប្រវត្តិ --</option>
                          {NUTRITION_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ភ្នែកឆ្វេង / ភ្នែកស្ដាំ
                        </label>
                        <div className="grid grid-cols-2 gap-1">
                          <input
                            type="text"
                            value={stuHealthProfile.visionLeft || ''}
                            onChange={(e) =>
                              setStuHealthProfile((p) => ({ ...p, visionLeft: e.target.value }))
                            }
                            placeholder="10/10"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                          <input
                            type="text"
                            value={stuHealthProfile.visionRight || ''}
                            onChange={(e) =>
                              setStuHealthProfile((p) => ({ ...p, visionRight: e.target.value }))
                            }
                            placeholder="10/10"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          សុខភាពត្រចៀក
                        </label>
                        <select
                          value={stuHealthProfile.hearingStatus || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, hearingStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- ជ្រើសរើស --</option>
                          {HEARING_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          សុខភាពមាត់ធ្មេញ
                        </label>
                        <select
                          value={stuHealthProfile.dentalStatus || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, dentalStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- ជ្រើសរើស --</option>
                          {DENTAL_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          វ៉ាក់សាំង
                        </label>
                        <select
                          value={stuHealthProfile.vaccinationStatus || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({
                              ...p,
                              vaccinationStatus: e.target.value,
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- ជ្រើសរើស --</option>
                          {VACCINE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ថ្ងៃលេបថ្នាំទម្លាក់សត្វល្អិត
                        </label>
                        <input
                          type="date"
                          value={stuHealthProfile.dewormingDate || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, dewormingDate: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ថ្នាំជាតិដែក (សិស្សស្រី)
                        </label>
                        <select
                          value={stuHealthProfile.ironFolicStatus || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, ironFolicStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- ជ្រើសរើស --</option>
                          {IRON_FOLIC_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ប្រតិកម្មអាហារ/ថ្នាំ
                        </label>
                        <input
                          type="text"
                          value={stuHealthProfile.allergies || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, allergies: e.target.value }))
                          }
                          placeholder="ឧ. គ្មាន / អាលែហ្ស៊ីថ្នាំ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ជំងឺប្រចាំកាយ
                        </label>
                        <input
                          type="text"
                          value={stuHealthProfile.chronicConditions || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({
                              ...p,
                              chronicConditions: e.target.value,
                            }))
                          }
                          placeholder="ឧ. ហឺត / ឈឺក្រពះ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ទំនាក់ទំនងបន្ទាន់
                        </label>
                        <input
                          type="text"
                          value={stuHealthProfile.emergencyContact || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({
                              ...p,
                              emergencyContact: e.target.value,
                            }))
                          }
                          placeholder={stuValues[5] || 'លេខទូរសព្ទអាណាព្យាបាល'}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          ថ្ងៃពិនិត្យសុខភាពចុងក្រោយ
                        </label>
                        <input
                          type="date"
                          value={stuHealthProfile.lastCheckDate || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, lastCheckDate: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">
                          កំណត់សម្គាល់សុខភាព / អនុសាសន៍គ្រូពេទ្យ-គ្រូបន្ទុកថ្នាក់
                        </label>
                        <input
                          type="text"
                          value={stuHealthProfile.doctorNotes || ''}
                          onChange={(e) =>
                            setStuHealthProfile((p) => ({ ...p, doctorNotes: e.target.value }))
                          }
                          placeholder="បញ្ចូលកំណត់សម្គាល់សុខភាពបន្ថែម..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* GEIP / Link Extended Student Info Section */}
              <div className="sm:col-span-2 p-3 rounded-xl bg-indigo-50/50 border border-indigo-200 space-y-2.5">
                <div className="font-bold text-indigo-950 text-xs">
                  ព័ត៌មានលម្អិតបន្ថែម (ទម្រង់ GEIP / Google Sheet Link)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">អក្សរឡាតាំង</label>
                    <input
                      type="text"
                      value={stuExtraProfile.nameLatin || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, nameLatin: e.target.value.toUpperCase() }))}
                      placeholder="NAME IN LATIN"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">លេខកូដ GEIP</label>
                    <input
                      type="text"
                      value={stuExtraProfile.geipId || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, geipId: e.target.value }))}
                      placeholder="GEIP-ID"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">លេខទូរសព្ទសិស្ស</label>
                    <input
                      type="text"
                      value={stuExtraProfile.studentPhone || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, studentPhone: e.target.value }))}
                      placeholder="0xx xxx xxx"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">សញ្ជាតិ</label>
                    <input
                      type="text"
                      value={stuExtraProfile.nationality || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, nationality: e.target.value }))}
                      placeholder="ខ្មែរ"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ជនជាតិ</label>
                    <input
                      type="text"
                      value={stuExtraProfile.ethnicity || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, ethnicity: e.target.value }))}
                      placeholder="ខ្មែរ"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">សាសនា</label>
                    <input
                      type="text"
                      value={stuExtraProfile.religion || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, religion: e.target.value }))}
                      placeholder="ព្រះពុទ្ធសាសនា"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ទូរសព្ទឪពុក</label>
                    <input
                      type="text"
                      value={stuExtraProfile.fatherPhone || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, fatherPhone: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ទូរសព្ទម្ដាយ</label>
                    <input
                      type="text"
                      value={stuExtraProfile.motherPhone || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, motherPhone: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">លេខប័ណ្ណក្រីក្រ</label>
                    <input
                      type="text"
                      value={stuExtraProfile.poorCardNo || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, poorCardNo: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ឈ្មោះអាណាព្យាបាល</label>
                    <input
                      type="text"
                      value={stuExtraProfile.guardianName || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, guardianName: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ត្រូវជា (ទំនាក់ទំនង)</label>
                    <input
                      type="text"
                      value={stuExtraProfile.guardianRelation || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, guardianRelation: e.target.value }))}
                      placeholder="ឪពុក / ម្ដាយ / ជីដូន..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ទូរសព្ទអាណាព្យាបាល (បន្ថែម)</label>
                    <input
                      type="text"
                      value={stuExtraProfile.guardianPhone || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, guardianPhone: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">មុខរបរអាណាព្យាបាល</label>
                    <input
                      type="text"
                      value={stuExtraProfile.guardianJob || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, guardianJob: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">គ្រឹះស្ថានសិក្សាមុន</label>
                    <input
                      type="text"
                      value={stuExtraProfile.previousSchool || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, previousSchool: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ថ្នាក់មុន</label>
                    <input
                      type="text"
                      value={stuExtraProfile.previousClass || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, previousClass: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ការស្នាក់នៅ</label>
                    <input
                      type="text"
                      value={stuExtraProfile.residenceType || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, residenceType: e.target.value }))}
                      placeholder="ផ្ទះខ្លួនឯង / អន្តេវាសិកដ្ឋាន..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ចម្ងាយពីផ្ទះទៅសាលា</label>
                    <input
                      type="text"
                      value={stuExtraProfile.distanceToSchool || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, distanceToSchool: e.target.value }))}
                      placeholder="ឧ. 2 km"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">វេនសិក្សា</label>
                    <input
                      type="text"
                      value={stuExtraProfile.shift || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, shift: e.target.value }))}
                      placeholder="ព្រឹក / រសៀល / ពេញម៉ោង"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ថ្ងៃចូលរៀន</label>
                    <input
                      type="text"
                      value={stuExtraProfile.enrollmentDate || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, enrollmentDate: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">ការជួយសិស្សរៀនយឺត / គាំពារពិសេស</label>
                    <input
                      type="text"
                      value={stuExtraProfile.slowLearnerSupport || ''}
                      onChange={(e) => setStuExtraProfile((p) => ({ ...p, slowLearnerSupport: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">ផ្សេងៗ (សម្គាល់)</label>
                <input
                  type="text"
                  value={stuNote}
                  onChange={(e) => setStuNote(e.target.value)}
                  placeholder="បញ្ចូលកំណត់សម្គាល់ផ្សេងៗ..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStuModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  disabled={savingStu}
                  className="px-4 py-2 rounded-xl bg-violet-700 hover:bg-violet-800 text-white font-bold disabled:opacity-60"
                >
                  {savingStu ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកសិស្ស'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Full Student Detail Modal (displays all fields + all Link columns) */}
      {viewingStudent && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setViewingStudent(null)}
        >
          <div
            className="bg-white w-full sm:max-w-3xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-3 min-w-0">
                {viewingStudent.profile?.photo ? (
                  <img
                    src={viewingStudent.profile.photo}
                    alt={viewingStudent.studentName}
                    referrerPolicy="no-referrer"
                    className="w-12 h-14 rounded-lg object-cover border border-slate-300 bg-[#1b69c9] shrink-0"
                  />
                ) : (
                  <div className="w-12 h-14 rounded-lg bg-violet-50 border border-violet-200 text-violet-800 font-bold flex items-center justify-center shrink-0">
                    {viewingStudent.studentName.slice(0, 2)}
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-muol text-sm text-slate-900 truncate">
                    ព័ត៌មានលម្អិតសិស្ស៖ {viewingStudent.studentName}
                  </h3>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 tabular-nums">
                    <span className="font-mono">{viewingStudent.studentId}</span>
                    {viewingStudent.profile?.geipId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">GEIP: {viewingStudent.profile.geipId}</span>
                      </>
                    )}
                    {viewingStudent.profile?.nameLatin && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase">{viewingStudent.profile.nameLatin}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-slate-700">ថ្នាក់ {viewingStudent.className}</span>
                    <span aria-hidden="true">·</span>
                    <span>{viewingStudent.gender}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingStudent(null)}
                aria-label="បិទផ្ទាំងព័ត៌មានសិស្ស"
                className="p-2 min-h-[38px] min-w-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 md:p-5 space-y-4 text-xs">
              {(() => {
                const s = viewingStudent;
                const p = s.profile || {};
                const age = getStudentAge(s.dob || s.values?.[3] || '');
                const schLabel = getStudentScholarshipLabel(p);
                const detailItems: Array<{ label: string; val: string; mono?: boolean }> = [
                  { label: 'អត្តលេខសិស្ស', val: s.studentId || '-', mono: true },
                  { label: 'លេខកូដ GEIP', val: p.geipId || '-', mono: true },
                  { label: 'គោត្តនាម និងនាម', val: s.studentName || '-' },
                  { label: 'អក្សរឡាតាំង', val: p.nameLatin || '-' },
                  { label: 'ភេទ', val: s.gender || '-' },
                  {
                    label: 'ថ្ងៃខែឆ្នាំកំណើត / អាយុ',
                    val: `${s.dob || '-'}${age !== null ? ` (${toKhmerNum(age)} ឆ្នាំ)` : ''}`,
                    mono: true,
                  },
                  { label: 'សញ្ជាតិ / ជនជាតិ', val: [p.nationality, p.ethnicity].filter(Boolean).join(' · ') || '-' },
                  { label: 'សាសនា', val: p.religion || '-' },
                  {
                    label: 'ថ្នាក់ទី / ជម្រើសថ្នាក់',
                    val: `${s.className || '-'}${p.classTrack ? ` (${p.classTrack})` : ''}`,
                  },
                  { label: 'ស្ថានភាពសិស្ស', val: normalizeStudentStatus(p.studentStatus) },
                  { label: 'វេនសិក្សា / ថ្ងៃចូលរៀន', val: [p.shift, p.enrollmentDate].filter(Boolean).join(' · ') || '-' },
                  { label: 'គ្រឹះស្ថានសិក្សាមុន', val: [p.previousSchool, p.previousClass].filter(Boolean).join(' · ') || '-' },
                  { label: 'ទីកន្លែងកំណើត', val: formatCambodiaAddress(p.birthPlace) || '-' },
                  { label: 'អាសយដ្ឋានបច្ចុប្បន្ន', val: formatCambodiaAddress(p.currentAddress) || s.address || s.values?.[6] || '-' },
                  { label: 'ការស្នាក់នៅ / ចម្ងាយពីសាលា', val: [p.residenceType, p.distanceToSchool].filter(Boolean).join(' · ') || '-' },
                  { label: 'លេខទូរសព្ទសិស្ស', val: p.studentPhone || '-', mono: true },
                  { label: 'ទូរសព្ទអាណាព្យាបាល', val: s.parentPhone || s.values?.[5] || p.guardianPhone || '-', mono: true },
                  { label: 'ឈ្មោះ និងមុខរបរឪពុក', val: [s.values?.[7], s.values?.[8], p.fatherPhone].filter(Boolean).join(' · ') || '-' },
                  { label: 'ឈ្មោះ និងមុខរបរម្ដាយ', val: [s.values?.[9], s.values?.[10], p.motherPhone].filter(Boolean).join(' · ') || '-' },
                  { label: 'អាណាព្យាបាល (ត្រូវជា)', val: [p.guardianName, p.guardianRelation, p.guardianJob, p.guardianPhone].filter(Boolean).join(' · ') || '-' },
                  { label: 'អាហារូបករណ៍', val: schLabel || '-' },
                  { label: 'ប័ណ្ណក្រីក្រ / លេខប័ណ្ណ', val: [s.values?.[12] || p.poverty, p.poorCardNo].filter(Boolean).join(' · ') || '-' },
                  { label: 'ស្ថានភាពកំព្រា', val: s.values?.[11] || p.orphan || '-' },
                  { label: 'ពិការភាព / សុខភាព', val: [s.values?.[13] || p.disability, s.values?.[14] || p.health].filter(Boolean).join(' · ') || '-' },
                  { label: 'គ្រួសារជួបការលំបាក (P)', val: s.values?.[15] || p.familyDiff || '-' },
                  { label: 'ការជួយសិស្សរៀនយឺត', val: p.slowLearnerSupport || '-' },
                  { label: 'កំណត់សម្គាល់ផ្សេងៗ', val: p.note || '-' },
                ];

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
                      {detailItems.map((item) => (
                        <div
                          key={item.label}
                          className="flex items-baseline justify-between gap-3 py-1.5 border-b border-slate-100"
                        >
                          <span className="text-slate-500 shrink-0">{item.label}</span>
                          <span className={`font-semibold text-slate-900 text-right break-words ${item.mono ? 'font-mono-num' : ''}`}>
                            {item.val}
                          </span>
                        </div>
                      ))}
                    </div>

                    {Array.isArray(p.linkFields) && p.linkFields.length > 0 && (
                      <div className="pt-2 space-y-2">
                        <div className="font-bold text-indigo-950 border-b border-indigo-200 pb-1">
                          ទិន្នន័យគ្រប់ជួរឈរដែលទាញបានពី Link ({toKhmerNum(p.linkFields.length)} ជួរឈរ)
                        </div>
                        <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                          {p.linkFields.map((lf, idx) => (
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
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setViewingStudent(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                បិទ
              </button>
              <button
                type="button"
                onClick={() => openEditStudent(viewingStudent)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>កែប្រែព័ត៌មានសិស្ស</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Student QR Badge Modal */}
      <SingleStudentBadgeModal
        student={badgeStu}
        orgInfo={orgInfo}
        academicYear={academicYear}
        onClose={() => setBadgeStu(null)}
        onOpenPreviewPortal={(stu) => {
          setBadgeStu(null);
          onPreviewStudentPortal?.(stu.id);
        }}
      />

      {/* Student Official ID Photo Camera & AI Check Modal */}
      <CameraProfileModal
        open={stuPhotoTarget !== null}
        staffName={
          stuPhotoTarget?.mode === 'row'
            ? stuPhotoTarget.student.studentName
            : stuValues[1] || editingStu?.studentName || 'សិស្សថ្មី'
        }
        currentPhotoUrl={
          stuPhotoTarget?.mode === 'row' ? stuPhotoTarget.student.profile?.photo : stuPhoto
        }
        subjectType="student"
        subjectGender={
          stuPhotoTarget?.mode === 'row'
            ? stuPhotoTarget.student.gender
            : stuValues[2] || editingStu?.gender
        }
        saving={savingStuPhoto}
        onClose={() => {
          if (!savingStuPhoto) setStuPhotoTarget(null);
        }}
        onSavePhoto={handleStudentPhotoConfirmed}
      />
    </div>
  );
}
