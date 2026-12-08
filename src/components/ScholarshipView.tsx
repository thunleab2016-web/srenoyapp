import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  Award,
  Banknote,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Image as ImageIcon,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { OrgInfo, ScholarshipStudentRecord, UserSession } from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { toKhmerNum } from '../utils/khmer';
import { hasGrantedTab } from '../utils/rolePermissions';
import {
  DEFAULT_ACADEMIC_YEAR as DEFAULT_YEAR_CODE,
  toKhmerAcademicYear,
  type AcademicYear,
} from '../utils/academicYear';
import { DEFAULT_MJJ_SHEET1_DATA, DEFAULT_MJJ_SHEET2_DATA } from '../data/mjjPortalDefaults';
import { MjjPortalPanel } from './MjjPortalPanel';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface PoorPoolSummary {
  total: number;
  female: number;
  byCategory: Record<string, number>;
  classes: string[];
  byProgram?: {
    poor: number;
    mjj: number;
    pb: number;
    peach: number;
    otherTotal: number;
    otherPrograms: Array<{ name: string; count: number }>;
  };
}

interface ScholarshipApiResponse {
  success: boolean;
  message?: string;
  academicYear?: string;
  students?: ScholarshipStudentRecord[];
  poorPoolSummary?: PoorPoolSummary;
  importedCount?: number;
  updatedCount?: number;
  totalCount?: number;
}

interface ScholarshipViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  activeAcademicYear?: AcademicYear;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type ScholarshipProgramTab = 'ALL' | 'POOR' | 'MJJ' | 'PB' | 'PEACH' | 'OTHER';

const DEFAULT_ACADEMIC_YEAR = '២០២៦-២០២៧';
const DEFAULT_LUNAR_DATE = 'ថ្ងៃពុធ ៩រោច ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០';
const DEFAULT_SOLAR_DATE = 'ធ្វើនៅ ស្រែណូយ, ថ្ងៃទី០៤ ខែវិច្ឆិកា ឆ្នាំ២០២៦';

const POOR_CATEGORY_OPTIONS = [
  { value: 'ALL', label: 'ទាំងអស់ (គ្រប់ប្រភេទបណ្ណក្រីក្រ)' },
  { value: 'POOR_1_2', label: 'ក្រីក្រ ១ និង ក្រីក្រ ២' },
  { value: 'ក្រីក្រ ១', label: 'ក្រីក្រ ១' },
  { value: 'ក្រីក្រ ២', label: 'ក្រីក្រ ២' },
  { value: 'ងាយរងហានិភ័យ', label: 'ងាយរងហានិភ័យ' },
  { value: 'ក្រីក្រជាក់ស្ដែង', label: 'ក្រីក្រជាក់ស្ដែង' },
];

const KH_TO_ARABIC_DIGITS: Record<string, string> = {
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

function extractGradeNumber(className?: string, grade?: string): string {
  const raw = `${className || ''} ${grade || ''}`.replace(
    /[០-៩]/g,
    (ch) => KH_TO_ARABIC_DIGITS[ch] ?? ch
  );
  const match = raw.match(/(\d{1,2})/);
  return match ? match[1] : '';
}

function getRecordPrograms(s: ScholarshipStudentRecord): string[] {
  const set = new Set<string>(Array.isArray(s.scholarshipPrograms) ? s.scholarshipPrograms : []);
  if (s.hasPoorCard) set.add('សិស្សក្រីក្រ');
  if (s.scholarshipType && s.scholarshipType.trim()) set.add(s.scholarshipType.trim());
  return Array.from(set);
}

function recordMatchesProgramTab(
  s: ScholarshipStudentRecord,
  tab: ScholarshipProgramTab,
  customProgramFilter: string
): boolean {
  const progs = getRecordPrograms(s);
  if (tab === 'ALL') return true;
  if (tab === 'POOR') return Boolean(s.hasPoorCard || progs.includes('សិស្សក្រីក្រ'));
  if (tab === 'MJJ') return progs.includes('មជជ');
  if (tab === 'PB') return progs.includes('PB');
  if (tab === 'PEACH') return progs.includes('Peach Foundation');
  if (tab === 'OTHER') {
    const others = progs.filter(
      (p) => p !== 'សិស្សក្រីក្រ' && p !== 'មជជ' && p !== 'PB' && p !== 'Peach Foundation'
    );
    if (others.length === 0) return false;
    if (customProgramFilter && customProgramFilter !== 'ALL') {
      return others.some((p) => p.toLowerCase() === customProgramFilter.toLowerCase());
    }
    return true;
  }
  return true;
}

function createBlankRecord(
  orgInfo: OrgInfo,
  academicYearKh = DEFAULT_ACADEMIC_YEAR
): ScholarshipStudentRecord {
  return {
    id: '',
    studentId: '',
    studentName: '',
    gender: '',
    dobDay: '',
    dobMonth: '',
    dobYear: '',
    pobVillage: '',
    pobCommune: '',
    pobDistrict: '',
    pobProvince: '',
    fatherName: '',
    fatherJob: '',
    motherName: '',
    motherJob: '',
    curVillage: '',
    curCommune: '',
    curDistrict: '',
    curProvince: '',
    guardianName: '',
    guardianJob: '',
    guardianRelation: '',
    grade: '',
    gradeSection: '',
    className: '',
    schoolName: orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ',
    hasPoorCard: true,
    poorCardType: '',
    poorCardCode: '',
    poorCardRaw: '',
    scholarshipPrograms: ['សិស្សក្រីក្រ'],
    scholarshipType: 'សិស្សក្រីក្រ',
    academicYear: academicYearKh,
    lunarDate: DEFAULT_LUNAR_DATE,
    solarDate: DEFAULT_SOLAR_DATE,
    photo: '',
  };
}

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

function buildPrintableCertificateHtml(records: ScholarshipStudentRecord[], orgInfo: OrgInfo): string {
  const districtLine = `រដ្ឋបាល${orgInfo.district || 'ស្រុក វ៉ារិន'}`;
  const schoolHeader = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

  const pagesHtml = records
    .map((r) => {
      const val = (v?: string) => (v && v.trim() ? escapeHtml(v.trim()) : '&nbsp;');
      const photoHtml = r.photo
        ? `<img src="${escapeHtml(r.photo)}" alt="រូបថតសិស្ស" style="width:100%;height:100%;object-fit:cover;display:block;" />`
        : `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;font-size:10pt;line-height:1.5;"><div>រូបថត</div><div>៤ x ៦</div></div>`;

      return `
      <div class="page">
        <div class="top-motto moul">
          <div class="kingdom">ព្រះរាជាណាចក្រកម្ពុជា</div>
          <div class="nation">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
        </div>
        <div class="header-grid">
          <div class="org-info">
            <div>${escapeHtml(districtLine)}</div>
            <div>${escapeHtml(r.schoolName || schoolHeader)}</div>
          </div>
          <div class="photo-box">${photoHtml}</div>
        </div>
        <div class="title-section">
          <h1 class="moul">លិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន</h1>
          <div class="kbach-divider">
            <svg width="150" height="14" viewBox="0 0 150 14" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M5 7 Q35 7 58 7" stroke="#000" stroke-width="1"/>
              <circle cx="62" cy="7" r="1.6" fill="#000"/>
              <path d="M75 1.5 L81 7 L75 12.5 L69 7 Z" fill="#000"/>
              <circle cx="88" cy="7" r="1.6" fill="#000"/>
              <path d="M92 7 Q115 7 145 7" stroke="#000" stroke-width="1"/>
            </svg>
          </div>
        </div>
        <div class="sub-authority">
          <div class="moul" style="font-size:11pt;">នាយក ${escapeHtml(r.schoolName || schoolHeader)}</div>
          <div>សូមបញ្ជាក់ថា៖</div>
        </div>

        <div class="form-row">
          <span>សិស្សឈ្មោះ៖</span>
          <span class="fill-val w-lg">${val(r.studentName)}</span>
          <span>ភេទ៖</span>
          <span class="fill-val w-sm">${val(r.gender)}</span>
        </div>

        <div class="form-row">
          <span>ថ្ងៃខែឆ្នាំកំណើត៖ ថ្ងៃទី</span>
          <span class="fill-val w-xs">${val(r.dobDay)}</span>
          <span>ខែ</span>
          <span class="fill-val w-md">${val(r.dobMonth)}</span>
          <span>ឆ្នាំ</span>
          <span class="fill-val w-sm">${val(r.dobYear)}</span>
        </div>

        <div class="form-row">
          <span>ទីលំនៅ &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;៖ ភូមិ</span>
          <span class="fill-val">${val(r.pobVillage)}</span>
          <span>ឃុំ/សង្កាត់</span>
          <span class="fill-val">${val(r.pobCommune)}</span>
          <span>ក្រុង/ស្រុក/ខណ្ឌ</span>
          <span class="fill-val">${val(r.pobDistrict)}</span>
        </div>

        <div class="form-row indent-address">
          <span>រាជធានី/ខេត្ត</span>
          <span class="fill-val w-md">${val(r.pobProvince)}</span>
          <span>។</span>
        </div>

        <div class="form-row">
          <span>ឪពុកឈ្មោះ៖</span>
          <span class="fill-val w-lg">${val(r.fatherName)}</span>
          <span>មុខរបរ</span>
          <span class="fill-val">${val(r.fatherJob)}</span>
        </div>

        <div class="form-row">
          <span>ម្តាយឈ្មោះ៖</span>
          <span class="fill-val w-lg">${val(r.motherName)}</span>
          <span>មុខរបរ</span>
          <span class="fill-val">${val(r.motherJob)}</span>
        </div>

        <div class="form-row">
          <span>ទីលំនៅបច្ចុប្បន្ន៖ ភូមិ</span>
          <span class="fill-val">${val(r.curVillage)}</span>
          <span>ឃុំ/សង្កាត់</span>
          <span class="fill-val">${val(r.curCommune)}</span>
        </div>

        <div class="form-row">
          <span>ក្រុង/ស្រុក/ខណ្ឌ</span>
          <span class="fill-val">${val(r.curDistrict)}</span>
          <span>រាជធានី/ខេត្ត</span>
          <span class="fill-val">${val(r.curProvince)}</span>
        </div>

        <div class="form-row">
          <span>អ្នកអាណាព្យាបាលឈ្មោះ៖</span>
          <span class="fill-val w-md">${val(r.guardianName)}</span>
          <span>មុខរបរ</span>
          <span class="fill-val w-sm">${val(r.guardianJob)}</span>
          <span>ត្រូវជា</span>
          <span class="fill-val w-sm">${val(r.guardianRelation)}</span>
        </div>

        <div class="form-row">
          <span>ពិតជាសិស្សរៀនថ្នាក់ទី</span>
          <span class="fill-val w-xs">${val(r.grade)}</span>
          <span>(</span>
          <span class="fill-val w-xs">${val(r.gradeSection)}</span>
          <span>)</span>
          <span>នៃ</span>
          <span class="fill-val">${val(r.schoolName || schoolHeader)}</span>
        </div>

        <div class="form-row">
          <span>ក្នុងឆ្នាំសិក្សា${escapeHtml(r.academicYear || DEFAULT_ACADEMIC_YEAR)} បានចុះឈ្មោះចូលរៀនពិតប្រាកដមែន ដែលមាន៖</span>
          <span class="chk-box">${r.hasPoorCard ? '☑' : '☐'}</span>
          <span>បណ្ណសមធម៌ក្រីក្រ${r.poorCardRaw ? ` (${escapeHtml(r.poorCardRaw)})` : ''}</span>
        </div>

        <div class="closing-sentence">
          លិខិតបញ្ជាក់នេះ ផ្តល់ជូនសាមីខ្លួនយកទៅប្រើប្រាស់ផ្លូវការ តាមដែលអាចប្រើបាន។
        </div>

        <div class="signature-block">
          <div class="signature-inner">
            <div>${escapeHtml(r.lunarDate || DEFAULT_LUNAR_DATE)}</div>
            <div>${escapeHtml(r.solarDate || DEFAULT_SOLAR_DATE)}</div>
            <div class="director-title">នាយកសាលា</div>
          </div>
        </div>

        <div class="notes-section">
          <div class="notes-title">កំណត់សម្គាល់</div>
          <ul class="notes-list">
            <li>លិខិតនេះប្រើបាន ល្គឹកណា គ្មានការកោសលុប</li>
            <li>លិខិតនេះ ពុំចេញជូនជាលើកទី២ទេ</li>
            <li>សាមីជនអាចថតចម្លងតាមច្បាប់ដើម សម្រាប់ប្រើប្រាស់ផ្ទាល់ខ្លួន។</li>
          </ul>
        </div>
      </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>លិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; background: #fff; color: #000; font-family: 'Khmer OS Siemreap', 'Siemreap', sans-serif; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Muol', 'Moul', serif; font-weight: normal; }
    .page {
      width: 210mm;
      min-height: 297mm;
      padding: 15mm 18mm;
      font-size: 11pt;
      line-height: 2.0;
      position: relative;
      page-break-after: always;
      break-after: page;
    }
    .page:last-child { page-break-after: auto; break-after: auto; }
    .top-motto { text-align: center; line-height: 1.85; }
    .top-motto .kingdom { font-size: 12pt; }
    .top-motto .nation { font-size: 11pt; }
    .header-grid { display: flex; justify-content: space-between; align-items: flex-start; margin-top: 6px; }
    .org-info { font-size: 11pt; line-height: 1.85; width: 65%; }
    .photo-box { width: 30mm; height: 38mm; border: 1px solid #000; overflow: hidden; background: #fff; }
    .title-section { text-align: center; margin-top: -12px; margin-bottom: 10px; }
    .title-section h1 { font-size: 12pt; margin: 0; line-height: 1.8; }
    .kbach-divider { display: flex; justify-content: center; margin: 2px 0 6px; }
    .sub-authority { text-align: center; font-size: 11pt; line-height: 1.9; margin-bottom: 8px; }
    .form-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; margin-bottom: 2px; }
    .indent-address { padding-left: 65px; }
    .fill-val {
      display: inline-block;
      flex: 1;
      min-width: 65px;
      border-bottom: 1px dotted #000;
      padding: 0 5px;
      text-align: center;
      color: #000;
      line-height: 1.85;
    }
    .fill-val.w-xs { flex: 0 0 55px; min-width: 55px; }
    .fill-val.w-sm { flex: 0 0 95px; min-width: 95px; }
    .fill-val.w-md { flex: 0 0 155px; min-width: 155px; }
    .fill-val.w-lg { flex: 1.5; min-width: 180px; text-align: left; }
    .chk-box { font-size: 13pt; line-height: 1; }
    .closing-sentence { text-indent: 45px; margin-top: 10px; margin-bottom: 12px; text-align: justify; }
    .signature-block { display: flex; justify-content: flex-end; margin-top: 8px; margin-bottom: 20px; }
    .signature-inner { text-align: center; width: 64%; font-size: 11pt; line-height: 1.9; }
    .director-title { font-family: 'Khmer OS Muol Light', 'Khmer OS Muol', 'Moul', serif; font-weight: normal; font-size: 11pt; margin-top: 4px; margin-bottom: 58px; }
    .notes-section { margin-top: 15px; font-size: 10pt; line-height: 1.85; }
    .notes-title { font-weight: bold; text-decoration: underline; margin-bottom: 2px; }
    .notes-list { list-style: none; padding: 0; margin: 0; }
    .notes-list li { padding-left: 14px; position: relative; }
    .notes-list li::before { content: "-"; position: absolute; left: 0; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`;
}

export function ScholarshipView({
  user,
  orgInfo,
  activeAcademicYear,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: ScholarshipViewProps) {
  const { notify, confirmAction } = useUi();
  const certRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const formTopRef = useRef<HTMLDivElement | null>(null);
  const mjjRosterExcelInputRef = useRef<HTMLInputElement | null>(null);
  const mjjFundExcelInputRef = useRef<HTMLInputElement | null>(null);

  const yearCode = activeAcademicYear || DEFAULT_YEAR_CODE;
  const yearKh = toKhmerAcademicYear(yearCode);

  const [students, setStudents] = useState<ScholarshipStudentRecord[]>([]);
  const [poorPool, setPoorPool] = useState<PoorPoolSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingRosterPdf, setExportingRosterPdf] = useState(false);
  const [exportMode, setExportMode] = useState(false);

  const [form, setForm] = useState<ScholarshipStudentRecord>(() =>
    createBlankRecord(orgInfo, yearKh)
  );

  // Two main sections: 1) Scholarship Roster List, 2) A4 Enrollment Certificate Form
  const [activeSection, setActiveSection] = useState<'ROSTER' | 'CERTIFICATE'>(() =>
    externalSubTab === 'CERTIFICATE' ? 'CERTIFICATE' : 'ROSTER'
  );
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
    if (externalSubTab === 'ROSTER' || externalSubTab === 'CERTIFICATE') {
      setActiveSection(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(activeSection);
  }, [activeSection, onSubTabChange]);

  // Section 1 (Roster): Scholarship program tabs & MJJ sub-view
  const [programTab, setProgramTab] = useState<ScholarshipProgramTab>('ALL');
  const [mjjSubTab, setMjjSubTab] = useState<'REG' | 'COND'>('REG');
  const [mjjPortalCounts, setMjjPortalCounts] = useState<{ reg: number; cond: number }>({
    reg: DEFAULT_MJJ_SHEET1_DATA.length,
    cond: DEFAULT_MJJ_SHEET2_DATA.length,
  });
  const [customProgramFilter, setCustomProgramFilter] = useState<string>('ALL');
  const [mjjFundFilter, setMjjFundFilter] = useState<'ALL' | 'RECEIVED' | 'PENDING'>('ALL');

  // MJJ Fund Quick-Edit Modal
  const [fundEditStu, setFundEditStu] = useState<ScholarshipStudentRecord | null>(null);
  const [fundReceivedDraft, setFundReceivedDraft] = useState(true);
  const [fundAmountDraft, setFundAmountDraft] = useState('');
  const [fundRoundDraft, setFundRoundDraft] = useState('');
  const [fundDateDraft, setFundDateDraft] = useState('');
  const [fundNoteDraft, setFundNoteDraft] = useState('');
  const [savingFund, setSavingFund] = useState(false);

  // Auto-pull poor-card / student-info import controls
  const [importCategory, setImportCategory] = useState('ALL');
  const [importClass, setImportClass] = useState('ALL');
  const [importSearchName, setImportSearchName] = useState('');

  // Section 1 (Roster): Filter controls (Class + Name + Program + Category)
  const [searchQuery, setSearchQuery] = useState('');
  const [filterGrade, setFilterGrade] = useState('ALL');
  const [filterClass, setFilterClass] = useState('ALL');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);

  // Section 2 (Certificate A4): Dedicated Class, Name & Program selector
  const [certProgram, setCertProgram] = useState<ScholarshipProgramTab>('ALL');
  const [certGrade, setCertGrade] = useState('ALL');
  const [certClass, setCertClass] = useState('ALL');
  const [certSearchName, setCertSearchName] = useState('');
  const isManualBlankRef = useRef(false);

  const loadScholarshipData = useCallback(
    async (selectFirstIfEmpty = true) => {
      setLoading(true);
      try {
        const hasFullScope = Boolean(user.isAdmin || hasGrantedTab(user, 'scholarship'));
        const qs = new URLSearchParams({
          isAdmin: String(hasFullScope),
          assignedClasses: (user.assignedClasses || []).join(','),
        });
        const res = await apiGet<ScholarshipApiResponse>(`/api/scholarship?${qs.toString()}`);
        if (res.success) {
          const list = res.students || [];
          setStudents(list);
          setPoorPool(res.poorPoolSummary || null);
          if (selectFirstIfEmpty && list.length > 0) {
            setForm((prev) => (prev.studentName ? prev : { ...createBlankRecord(orgInfo, yearKh), ...list[0] }));
          }
        }
      } catch {
        notify('មិនអាចទាញទិន្នន័យសិស្សអាហារូបករណ៍បានទេ!', 'error');
      } finally {
        setLoading(false);
      }
    },
    [user.isAdmin, user.allowedTabs, user.assignedClasses, orgInfo, yearKh, notify]
  );

  useEffect(() => {
    loadScholarshipData(true);
  }, [loadScholarshipData]);

  // All custom ("ផ្សេងៗ") scholarship names across saved records & student info pool
  const otherProgramNames = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      for (const p of getRecordPrograms(s)) {
        if (p !== 'សិស្សក្រីក្រ' && p !== 'មជជ' && p !== 'PB' && p !== 'Peach Foundation') {
          map.set(p, (map.get(p) || 0) + 1);
        }
      }
    }
    for (const item of poorPool?.byProgram?.otherPrograms || []) {
      if (!map.has(item.name)) map.set(item.name, 0);
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [students, poorPool?.byProgram?.otherPrograms]);

  const programCounts = useMemo(() => {
    let poor = 0;
    let mjj = 0;
    let mjjFund = 0;
    let pb = 0;
    let peach = 0;
    let other = 0;
    for (const s of students) {
      const progs = getRecordPrograms(s);
      if (s.hasPoorCard || progs.includes('សិស្សក្រីក្រ')) poor += 1;
      if (progs.includes('មជជ')) {
        mjj += 1;
        if (s.mjjFundReceived) mjjFund += 1;
      }
      if (progs.includes('PB')) pb += 1;
      if (progs.includes('Peach Foundation')) peach += 1;
      if (
        progs.some(
          (p) => p !== 'សិស្សក្រីក្រ' && p !== 'មជជ' && p !== 'PB' && p !== 'Peach Foundation'
        )
      ) {
        other += 1;
      }
    }
    return { all: students.length, poor, mjj, mjjFund, pb, peach, other };
  }, [students]);

  const studentsInProgramTab = useMemo(() => {
    return students.filter((s) => recordMatchesProgramTab(s, programTab, customProgramFilter));
  }, [students, programTab, customProgramFilter]);

  const availableClasses = useMemo(() => {
    const set = new Set<string>(poorPool?.classes || []);
    students.forEach((s) => {
      if (s.className) set.add(s.className.trim());
    });
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [poorPool?.classes, students]);

  const availableGrades = useMemo(() => {
    const set = new Set<string>();
    availableClasses.forEach((cls) => {
      const g = extractGradeNumber(cls);
      if (g) set.add(g);
    });
    students.forEach((s) => {
      const g = extractGradeNumber(s.className, s.grade);
      if (g) set.add(g);
    });
    return Array.from(set).sort((a, b) => Number(a) - Number(b));
  }, [availableClasses, students]);

  const classesForSelectedGrade = useMemo(() => {
    if (filterGrade === 'ALL') return availableClasses;
    return availableClasses.filter((cls) => extractGradeNumber(cls) === filterGrade);
  }, [availableClasses, filterGrade]);

  const classStudentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of studentsInProgramTab) {
      const cls = (s.className || '').trim().toUpperCase();
      if (!cls) continue;
      map.set(cls, (map.get(cls) || 0) + 1);
    }
    return map;
  }, [studentsInProgramTab]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentsInProgramTab.filter((s) => {
      if (filterGrade !== 'ALL') {
        const g = extractGradeNumber(s.className, s.grade);
        if (g !== filterGrade) return false;
      }
      if (filterClass !== 'ALL' && (s.className || '').trim().toUpperCase() !== filterClass.toUpperCase()) {
        return false;
      }
      if (programTab === 'POOR' || programTab === 'ALL') {
        if (filterCategory === 'POOR_1_2') {
          if (s.poorCardType !== 'ក្រីក្រ ១' && s.poorCardType !== 'ក្រីក្រ ២') return false;
        } else if (filterCategory !== 'ALL') {
          if ((s.poorCardType || '') !== filterCategory) return false;
        }
      }
      if (!q) return true;
      const hay = [
        s.studentName,
        s.studentId,
        s.className,
        s.grade,
        s.fatherName,
        s.motherName,
        s.curVillage,
        s.curCommune,
        s.poorCardRaw,
        s.poorCardCode,
        s.scholarshipType,
        ...(s.scholarshipPrograms || []),
        s.mjjFundAmount,
        s.mjjFundRound,
        s.mjjNote,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [studentsInProgramTab, searchQuery, filterGrade, filterClass, filterCategory, programTab]);

  const filteredStats = useMemo(() => {
    let female = 0;
    for (const s of filteredStudents) {
      if ((s.gender || '').includes('ស្រី')) female += 1;
    }
    return { total: filteredStudents.length, female };
  }, [filteredStudents]);

  const hasActiveFilter =
    filterGrade !== 'ALL' ||
    filterClass !== 'ALL' ||
    filterCategory !== 'ALL' ||
    mjjFundFilter !== 'ALL' ||
    customProgramFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const handleGradeFilterChange = (nextGrade: string) => {
    isManualBlankRef.current = false;
    setFilterGrade(nextGrade);
    if (nextGrade !== 'ALL' && filterClass !== 'ALL' && extractGradeNumber(filterClass) !== nextGrade) {
      setFilterClass('ALL');
    }
  };

  const handleClassFilterChange = (nextClass: string) => {
    isManualBlankRef.current = false;
    setFilterClass(nextClass);
    if (nextClass !== 'ALL') {
      const g = extractGradeNumber(nextClass);
      if (g && filterGrade !== 'ALL' && filterGrade !== g) {
        setFilterGrade(g);
      }
    }
  };

  const handleSearchQueryChange = (nextQuery: string) => {
    isManualBlankRef.current = false;
    setSearchQuery(nextQuery);
  };

  const handleCategoryFilterChange = (nextCategory: string) => {
    isManualBlankRef.current = false;
    setFilterCategory(nextCategory);
  };

  const handleClearFilters = () => {
    isManualBlankRef.current = false;
    setFilterGrade('ALL');
    setFilterClass('ALL');
    setFilterCategory('ALL');
    setMjjFundFilter('ALL');
    setCustomProgramFilter('ALL');
    setSearchQuery('');
  };

  // Section 2 (Certificate A4): Independent Class + Name + Program filtering
  const certStudentsInProgram = useMemo(() => {
    return students.filter((s) => recordMatchesProgramTab(s, certProgram, 'ALL'));
  }, [students, certProgram]);

  const certClassesForGrade = useMemo(() => {
    if (certGrade === 'ALL') return availableClasses;
    return availableClasses.filter((cls) => extractGradeNumber(cls) === certGrade);
  }, [availableClasses, certGrade]);

  const certClassCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of certStudentsInProgram) {
      const cls = (s.className || '').trim().toUpperCase();
      if (!cls) continue;
      map.set(cls, (map.get(cls) || 0) + 1);
    }
    return map;
  }, [certStudentsInProgram]);

  const certFilteredStudents = useMemo(() => {
    const q = certSearchName.trim().toLowerCase();
    return certStudentsInProgram.filter((s) => {
      if (certGrade !== 'ALL') {
        const g = extractGradeNumber(s.className, s.grade);
        if (g !== certGrade) return false;
      }
      if (certClass !== 'ALL' && (s.className || '').trim().toUpperCase() !== certClass.toUpperCase()) {
        return false;
      }
      if (!q) return true;
      const hay = [
        s.studentName,
        s.studentId,
        s.className,
        s.grade,
        s.poorCardRaw,
        s.poorCardCode,
        ...(s.scholarshipPrograms || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [certStudentsInProgram, certGrade, certClass, certSearchName]);

  const handleCertGradeChange = (nextGrade: string) => {
    isManualBlankRef.current = false;
    setCertGrade(nextGrade);
    if (nextGrade !== 'ALL' && certClass !== 'ALL' && extractGradeNumber(certClass) !== nextGrade) {
      setCertClass('ALL');
    }
  };

  const handleCertClassChange = (nextClass: string) => {
    isManualBlankRef.current = false;
    setCertClass(nextClass);
    if (nextClass !== 'ALL') {
      const g = extractGradeNumber(nextClass);
      if (g && certGrade !== 'ALL' && certGrade !== g) {
        setCertGrade(g);
      }
    }
  };

  const handleClearCertFilters = () => {
    isManualBlankRef.current = false;
    setCertProgram('ALL');
    setCertGrade('ALL');
    setCertClass('ALL');
    setCertSearchName('');
  };

  const hasActiveCertFilter =
    certProgram !== 'ALL' ||
    certGrade !== 'ALL' ||
    certClass !== 'ALL' ||
    certSearchName.trim() !== '';

  // Automatically sync A4 certificate preview to the first matching student when Certificate filters change
  useEffect(() => {
    if (isManualBlankRef.current) return;
    if (certFilteredStudents.length === 0) return;
    const stillVisible = form.id && certFilteredStudents.some((s) => s.id === form.id);
    if (!stillVisible) {
      setForm({ ...createBlankRecord(orgInfo, yearKh), ...certFilteredStudents[0] });
    }
  }, [certFilteredStudents, form.id, orgInfo, yearKh]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, filterGrade, filterClass, filterCategory, programTab, mjjSubTab, mjjFundFilter, customProgramFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / pageSize));
  const paginatedStudents = useMemo(() => {
    if (pageSize >= 9999) return filteredStudents;
    const start = (page - 1) * pageSize;
    return filteredStudents.slice(start, start + pageSize);
  }, [filteredStudents, page, pageSize]);

  const stats = useMemo(() => {
    let female = 0;
    let poor1 = 0;
    let poor2 = 0;
    let atRisk = 0;
    let actualPoor = 0;
    for (const s of students) {
      if ((s.gender || '').includes('ស្រី')) female += 1;
      if (s.poorCardType === 'ក្រីក្រ ១') poor1 += 1;
      else if (s.poorCardType === 'ក្រីក្រ ២') poor2 += 1;
      else if (s.poorCardType === 'ងាយរងហានិភ័យ') atRisk += 1;
      else if (s.poorCardType === 'ក្រីក្រជាក់ស្ដែង') actualPoor += 1;
    }
    return { total: students.length, female, poor1, poor2, atRisk, actualPoor };
  }, [students]);

  const certActiveIndex = useMemo(() => {
    if (!form.id) return -1;
    return certFilteredStudents.findIndex((s) => s.id === form.id);
  }, [certFilteredStudents, form.id]);

  const updateField = <K extends keyof ScholarshipStudentRecord>(
    key: K,
    value: ScholarshipStudentRecord[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleCopyAddress = () => {
    setForm((prev) => ({
      ...prev,
      curVillage: prev.pobVillage,
      curCommune: prev.pobCommune,
      curDistrict: prev.pobDistrict,
      curProvince: prev.pobProvince,
    }));
    notify('បានចម្លងទីលំនៅកំណើតទៅទីលំនៅបច្ចុប្បន្នរួចរាល់!', 'success');
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 300;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          updateField('photo', dataUrl);
          notify('បានបញ្ចូលរូបថត ៤x៦ រួចរាល់! សូមចុច «រក្សាទុក» ដើម្បីរក្សាទុក។', 'info');
        }
      };
      img.src = String(ev.target?.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleImportFromStudents = async (
    program: string,
    mode: 'merge' | 'replace' = 'replace'
  ) => {
    if (mode === 'replace') {
      const ok = await confirmReplaceOnImport(confirmAction, 'បញ្ជីសិស្សអាហារូបករណ៍');
      if (!ok) return;
    }

    setImporting(true);
    try {
      const categories =
        program !== 'POOR' && program !== 'ALL'
          ? []
          : importCategory === 'ALL'
            ? []
            : importCategory === 'POOR_1_2'
              ? ['ក្រីក្រ ១', 'ក្រីក្រ ២']
              : [importCategory];

      const res = await apiPost<ScholarshipApiResponse>('/api/scholarship/import-from-students', {
        isAdmin: user.isAdmin || hasGrantedTab(user, 'scholarship'),
        assignedClasses: user.assignedClasses,
        program,
        categories,
        className: importClass,
        searchName: importSearchName.trim(),
        mode,
      });

      if (res.success) {
        const list = res.students || [];
        setStudents(list);
        if (res.poorPoolSummary) setPoorPool(res.poorPoolSummary);
        if (importClass !== 'ALL') {
          isManualBlankRef.current = false;
          setFilterClass(importClass);
          const g = extractGradeNumber(importClass);
          if (g) setFilterGrade(g);
        }
        if (importSearchName.trim()) {
          isManualBlankRef.current = false;
          setSearchQuery(importSearchName.trim());
        }
        if (list.length > 0 && (!form.studentName || mode === 'replace')) {
          isManualBlankRef.current = false;
          setForm({ ...createBlankRecord(orgInfo, yearKh), ...list[0] });
        }
        notify(res.message || 'បានទាញយកទិន្នន័យសិស្សជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចទាញយកទិន្នន័យសិស្សបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការទាញទិន្នន័យសិស្សពីព័ត៌មានសិស្ស!', 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadMjjTemplate = () => {
    const rosterSample = [
      {
        'ល.រ': 1,
        'អត្តលេខសិស្ស': '2026001',
        'ឈ្មោះសិស្ស': 'សុខ ចាន់ណា',
        'ភេទ': 'ស្រី',
        'ថ្ងៃខែឆ្នាំកំណើត': '15/05/2012',
        'ថ្នាក់': '7A',
        'ឈ្មោះឪពុក': 'សុខ ដារ៉ា',
        'ឈ្មោះម្ដាយ': 'ចាន់ សុភា',
        'អាសយដ្ឋាន': 'ភូមិ ដៃអាវ ឃុំ ស្រែណូយ ស្រុក វ៉ារិន ខេត្ត សៀមរាប',
        'បណ្ណក្រីក្រ': 'ក្រីក្រ ១',
        'ផ្សេងៗ': 'អាហារូបករណ៍ មជជ',
      },
    ];
    const fundSample = [
      {
        'ល.រ': 1,
        'អត្តលេខសិស្ស': '2026001',
        'ឈ្មោះសិស្ស': 'សុខ ចាន់ណា',
        'ភេទ': 'ស្រី',
        'ថ្នាក់': '7A',
        'ស្ថានភាពទទួលថវិកា': 'បានទទួល',
        'ទឹកប្រាក់': '១២០,០០០ រៀល',
        'ដំណាក់កាល/លើកទី': 'លើកទី ១',
        'ថ្ងៃទទួលថវិកា': '2026-11-20',
        'ផ្សេងៗ': 'បើកជូនផ្ទាល់',
      },
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rosterSample), 'បញ្ជីឈ្មោះសិស្ស_មជជ');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fundSample), 'សិស្សទទួលបានថវិកា_មជជ');
    XLSX.writeFile(wb, `ទម្រង់គំរូ_អាហារូបករណ៍_មជជ_${yearKh}.xlsx`);
    notify('បានទាញយកទម្រង់គំរូ Excel អាហារូបករណ៍ មជជ (២ សន្លឹក) រួចរាល់!', 'success');
  };

  const handleMjjExcelUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'ROSTER' | 'FUND'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });

      // Pick best matching sheet when workbook has multiple sheets
      let sheetName = wb.SheetNames[0];
      if (wb.SheetNames.length > 1) {
        const preferred = wb.SheetNames.find((n) =>
          target === 'FUND'
            ? /ថវិកា|fund|money|paid|ទទួល/i.test(n)
            : /បញ្ជី|ឈ្មោះ|roster|student|សិស្ស/i.test(n) && !/ថវិកា|fund/i.test(n)
        );
        if (preferred) sheetName = preferred;
      }

      const sheet = wb.Sheets[sheetName];
      const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      const pickVal = (row: Record<string, unknown>, patterns: RegExp[]): string => {
        for (const [k, v] of Object.entries(row)) {
          const cleanKey = k.trim();
          if (patterns.some((rx) => rx.test(cleanKey))) {
            const s = String(v ?? '').trim();
            if (s) return s;
          }
        }
        return '';
      };

      const parsedRows = rawObjects
        .map((row) => {
          const studentName = pickVal(row, [
            /ឈ្មោះសិស្ស|គោត្តនាម|នាមត្រកូល|student.?name|^name$/i,
            /^ឈ្មោះ$/,
          ]);
          if (!studentName) return null;
          const statusRaw = pickVal(row, [/ស្ថានភាព.*ថវិកា|ទទួលថវិកា|fund.?status|received|paid/i]);
          const amountRaw = pickVal(row, [/ទឹកប្រាក់|ចំនួនប្រាក់|ថវិកា|amount/i]);
          const roundRaw = pickVal(row, [/ដំណាក់កាល|លើកទី|ឆមាស|round|phase|installment/i]);
          const dateRaw = pickVal(row, [/ថ្ងៃទទួល|កាលបរិច្ឆេទ|date/i]);

          let fundReceived: boolean | undefined = undefined;
          if (statusRaw) {
            fundReceived = !/មិនទាន់|គ្មាន|ទេ|no|false|pending|unpaid|0/i.test(statusRaw);
          } else if (target === 'FUND' || amountRaw) {
            fundReceived = true;
          }

          return {
            studentId: pickVal(row, [/អត្តលេខ|student.?id|^id$|លេខសម្គាល់/i]),
            studentName,
            gender: pickVal(row, [/ភេទ|gender|sex/i]),
            dob: pickVal(row, [/ថ្ងៃ.*កំណើត|dob|birth/i]),
            className: pickVal(row, [/ថ្នាក់|class|grade/i]),
            fatherName: pickVal(row, [/ឪពុក|father/i]),
            motherName: pickVal(row, [/ម្ដាយ|ម្តាយ|mother/i]),
            address: pickVal(row, [/អាសយដ្ឋាន|ទីលំនៅ|ភូមិ|address/i]),
            poorCard: pickVal(row, [/បណ្ណក្រីក្រ|ក្រីក្រ|poor/i]),
            fundReceived,
            fundAmount: amountRaw,
            fundRound: roundRaw,
            fundDate: dateRaw,
            note: pickVal(row, [/ផ្សេងៗ|សម្គាល់|note|remark/i]),
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      if (parsedRows.length === 0) {
        notify(
          'រកមិនឃើញជួរឈរ «ឈ្មោះសិស្ស» ក្នុងឯកសារ Excel ទេ! សូមទាញយក «ទម្រង់គំរូ Excel» ដើម្បីមើលឈ្មោះជួរឈរ។',
          'warning'
        );
        return;
      }

      const confirmedReplace = await confirmReplaceOnImport(confirmAction, 'អាហារូបករណ៍ មជជ');
      if (!confirmedReplace) return;

      const res = await apiPost<ScholarshipApiResponse>('/api/scholarship/import-mjj-excel', {
        isAdmin: user.isAdmin || hasGrantedTab(user, 'scholarship'),
        assignedClasses: user.assignedClasses,
        target,
        mode: 'replace',
        rows: parsedRows,
      });

      if (res.success) {
        setStudents(res.students || []);
        if (res.poorPoolSummary) setPoorPool(res.poorPoolSummary);
        setProgramTab('MJJ');
        notify(res.message || 'បានទាញយកពី Excel អាហារូបករណ៍ មជជ ជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចនាំចូលទិន្នន័យ Excel បានទេ!', 'error');
      }
    } catch {
      notify('មិនអាចអានឯកសារ Excel នេះបានទេ! សូមពិនិត្យទម្រង់ .xlsx ឬ .xls', 'error');
    } finally {
      setImporting(false);
    }
  };

  const openMjjFundModal = (rec: ScholarshipStudentRecord) => {
    setFundEditStu(rec);
    setFundReceivedDraft(Boolean(rec.mjjFundReceived));
    setFundAmountDraft(rec.mjjFundAmount || '');
    setFundRoundDraft(rec.mjjFundRound || '');
    setFundDateDraft(rec.mjjFundDate || new Date().toISOString().slice(0, 10));
    setFundNoteDraft(rec.mjjNote || '');
  };

  const handleSaveMjjFund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fundEditStu) return;
    setSavingFund(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        record?: ScholarshipStudentRecord;
      }>('/api/scholarship/update-mjj-fund', {
        id: fundEditStu.id,
        mjjFundReceived: fundReceivedDraft,
        mjjFundAmount: fundAmountDraft,
        mjjFundRound: fundRoundDraft,
        mjjFundDate: fundDateDraft,
        mjjNote: fundNoteDraft,
      });
      if (res.success && res.record) {
        const updated = res.record;
        setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        setFundEditStu(null);
        notify(res.message || 'បានរក្សាទុកព័ត៌មានថវិកា មជជ រួចរាល់!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកព័ត៌មានថវិកាបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការរក្សាទុកព័ត៌មានថវិកា!', 'error');
    } finally {
      setSavingFund(false);
    }
  };

  const handleSaveStudent = async () => {
    if (!form.studentName.trim()) {
      notify('សូមបញ្ចូលឈ្មោះសិស្សជាមុនសិន!', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        record?: ScholarshipStudentRecord;
      }>('/api/scholarship/save', { record: form });
      if (res.success && res.record) {
        const saved = res.record;
        setForm(saved);
        setStudents((prev) => {
          const idx = prev.findIndex((s) => s.id === saved.id);
          if (idx !== -1) {
            const copy = [...prev];
            copy[idx] = saved;
            return copy;
          }
          return [saved, ...prev];
        });
        notify(res.message || 'បានរក្សាទុកទិន្នន័យសិស្សរួចរាល់!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យ!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async (rec: ScholarshipStudentRecord) => {
    const ok = await confirmAction(
      `តើអ្នកពិតជាចង់លុបឈ្មោះសិស្ស «${rec.studentName}» ចេញពីបញ្ជីអាហារូបករណ៍មែនទេ?`,
      'បញ្ជាក់ការលុប',
      true
    );
    if (!ok) return;
    try {
      const res = await apiDelete<{ success: boolean; message?: string }>(
        `/api/scholarship/${encodeURIComponent(rec.id)}`
      );
      if (res.success) {
        setStudents((prev) => prev.filter((s) => s.id !== rec.id));
        if (form.id === rec.id) {
          setForm(createBlankRecord(orgInfo, yearKh));
        }
        notify('បានលុបទិន្នន័យរួចរាល់!', 'success');
      } else {
        notify(res.message || 'មិនអាចលុបទិន្នន័យបានទេ!', 'error');
      }
    } catch {
      notify('មានបញ្ហាក្នុងការលុបទិន្នន័យ!', 'error');
    }
  };

  const handleResetForm = () => {
    isManualBlankRef.current = true;
    setForm(createBlankRecord(orgInfo, yearKh));
    setActiveSection('CERTIFICATE');
    setShowLauncher(false);
    notify('បានសម្អាតទម្រង់សម្រាប់បង្កើតសិស្សថ្មី!', 'info');
  };

  const handleSelectStudent = (
    rec: ScholarshipStudentRecord,
    openCertificateTab = true
  ) => {
    isManualBlankRef.current = false;
    setForm({
      ...createBlankRecord(orgInfo, yearKh),
      ...rec,
    });
    if (openCertificateTab) {
      setCertProgram('ALL');
      setCertGrade('ALL');
      setCertClass('ALL');
      setCertSearchName('');
      setActiveSection('CERTIFICATE');
      setShowLauncher(false);
      setTimeout(() => {
        formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const printViaHiddenIframe = (recordsToPrint: ScholarshipStudentRecord[]) => {
    if (recordsToPrint.length === 0) {
      notify('មិនមានទិន្នន័យសិស្សសម្រាប់បោះពុម្ពទេ!', 'warning');
      return;
    }
    const html = buildPrintableCertificateHtml(recordsToPrint, orgInfo);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      notify('មិនអាចបើកទំព័របោះពុម្ពបានទេ!', 'error');
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    };

    iframe.onload = () => {
      const fontsReady = (iframe.contentWindow?.document as any)?.fonts?.ready;
      if (fontsReady && typeof fontsReady.then === 'function') {
        fontsReady.then(() => setTimeout(triggerPrint, 250));
      } else {
        setTimeout(triggerPrint, 500);
      }
    };
  };

  const handleBatchPrint = async (targetList?: ScholarshipStudentRecord[]) => {
    const list = targetList || (activeSection === 'CERTIFICATE' ? certFilteredStudents : filteredStudents);
    if (list.length === 0) {
      notify('មិនមានសិស្សក្នុងតម្រងសម្រាប់បោះពុម្ពទេ!', 'warning');
      return;
    }
    if (list.length > 30) {
      const ok = await confirmAction(
        `អ្នកកំពុងបោះពុម្ពលិខិតបញ្ជាក់សរុប ${toKhmerNum(list.length)} សន្លឹក (A4)។ អ្នកអាចជ្រើសតម្រងតាមថ្នាក់ជាមុនដើម្បីបោះពុម្ពតាមថ្នាក់ ឬបន្តបោះពុម្ពទាំងអស់។`,
        `បោះពុម្ពលិខិតទាំង ${toKhmerNum(list.length)} សន្លឹក?`,
        false
      );
      if (!ok) return;
    }
    printViaHiddenIframe(list);
  };

  const captureCertificateCanvas = async (): Promise<HTMLCanvasElement> => {
    const el = certRef.current;
    if (!el) throw new Error('រកមិនឃើញទម្រង់លិខិតបញ្ជាក់');
    setExportMode(true);
    await new Promise((r) => setTimeout(r, 80));
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    try {
      const canvas = await html2canvas(el, {
        scale: 2.2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      return canvas;
    } finally {
      setExportMode(false);
    }
  };

  const handleExportJPG = async () => {
    setExporting(true);
    try {
      const canvas = await captureCertificateCanvas();
      const safeName = (form.studentName || 'សិស្ស').replace(/\s+/g, '_');
      const link = document.createElement('a');
      link.download = `លិខិតបញ្ជាក់_${safeName}.jpg`;
      link.href = canvas.toDataURL('image/jpeg', 0.95);
      link.click();
      notify('ទាញយករូបភាព JPG បានជោគជ័យ!', 'success');
    } catch {
      notify('មិនអាចទាញយក JPG បានទេ!', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportPDF = async () => {
    setExporting(true);
    try {
      const canvas = await captureCertificateCanvas();
      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297);
      const safeName = (form.studentName || 'សិស្ស').replace(/\s+/g, '_');
      pdf.save(`លិខិតបញ្ជាក់_${safeName}.pdf`);
      notify('ទាញយកឯកសារ PDF បានជោគជ័យ!', 'success');
    } catch {
      notify('មិនអាចបង្កើតឯកសារ PDF បានទេ!', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = () => {
    const list = filteredStudents.length > 0 ? filteredStudents : form.studentName ? [form] : [];
    if (list.length === 0) {
      notify('មិនទាន់មានទិន្នន័យសិស្សសម្រាប់ទាញយក Excel ទេ!', 'warning');
      return;
    }

    const isMjjFundExport = false;
    const rows = isMjjFundExport
      ? list.map((s, idx) => ({
          'ល.រ': idx + 1,
          'អត្តលេខសិស្ស': s.studentId || '',
          'ឈ្មោះសិស្ស': s.studentName,
          'ភេទ': s.gender,
          'ថ្ងៃខែឆ្នាំកំណើត': [s.dobDay, s.dobMonth, s.dobYear].filter(Boolean).join(' '),
          'ថ្នាក់': s.className || `${s.grade}${s.gradeSection}`,
          'ប្រភេទអាហារូបករណ៍': 'មជជ',
          'ស្ថានភាពទទួលថវិកា': s.mjjFundReceived ? 'បានទទួលថវិកា' : 'មិនទាន់ទទួល',
          'ទឹកប្រាក់': s.mjjFundAmount || '',
          'ដំណាក់កាល/លើកទី': s.mjjFundRound || '',
          'ថ្ងៃទទួលថវិកា': s.mjjFundDate || '',
          'ផ្សេងៗ': s.mjjNote || '',
        }))
      : list.map((s, idx) => ({
          'ល.រ': idx + 1,
          'អត្តលេខសិស្ស': s.studentId || '',
          'ឈ្មោះសិស្ស': s.studentName,
          'ភេទ': s.gender,
          'ថ្ងៃកំណើត': s.dobDay,
          'ខែកំណើត': s.dobMonth,
          'ឆ្នាំកំណើត': s.dobYear,
          'ភូមិ (កំណើត)': s.pobVillage,
          'ឃុំ/សង្កាត់ (កំណើត)': s.pobCommune,
          'ស្រុក/ខណ្ឌ (កំណើត)': s.pobDistrict,
          'ខេត្ត/រាជធានី (កំណើត)': s.pobProvince,
          'ឈ្មោះឪពុក': s.fatherName,
          'មុខរបរឪពុក': s.fatherJob,
          'ឈ្មោះម្ដាយ': s.motherName,
          'មុខរបរម្ដាយ': s.motherJob,
          'ភូមិ (បច្ចុប្បន្ន)': s.curVillage,
          'ឃុំ/សង្កាត់ (បច្ចុប្បន្ន)': s.curCommune,
          'ស្រុក/ខណ្ឌ (បច្ចុប្បន្ន)': s.curDistrict,
          'ខេត្ត/រាជធានី (បច្ចុប្បន្ន)': s.curProvince,
          'អ្នកអាណាព្យាបាល': s.guardianName,
          'មុខរបរអ្នកអាណាព្យាបាល': s.guardianJob,
          'ត្រូវជា': s.guardianRelation,
          'ថ្នាក់ទី': s.grade,
          'ក្រុម/អក្សរ': s.gradeSection,
          'សាលារៀន': s.schoolName,
          'ប្រភេទអាហារូបករណ៍': getRecordPrograms(s).join(', '),
          'បណ្ណសមធម៌ក្រីក្រ': s.hasPoorCard ? 'មាន' : 'គ្មាន',
          'ប្រភេទបណ្ណក្រីក្រ': s.poorCardType || '',
          'លេខបណ្ណក្រីក្រ': s.poorCardCode || '',
          ...(programTab === 'MJJ'
            ? {
                'ស្ថានភាពថវិកា មជជ': s.mjjFundReceived ? 'បានទទួល' : 'មិនទាន់ទទួល',
                'ទឹកប្រាក់': s.mjjFundAmount || '',
                'ដំណាក់កាល': s.mjjFundRound || '',
                'ថ្ងៃទទួល': s.mjjFundDate || '',
              }
            : {}),
        }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    const progNameMap: Record<ScholarshipProgramTab, string> = {
      ALL: 'ទាំងអស់',
      POOR: 'សិស្សក្រីក្រ',
      MJJ: isMjjFundExport ? 'មជជ_ទទួលថវិកា' : 'មជជ_បញ្ជីឈ្មោះ',
      PB: 'PB',
      PEACH: 'Peach_Foundation',
      OTHER: customProgramFilter !== 'ALL' ? customProgramFilter : 'អាហារូបករណ៍ផ្សេងៗ',
    };
    XLSX.utils.book_append_sheet(wb, ws, isMjjFundExport ? 'សិស្សទទួលថវិកា_មជជ' : 'សិស្សអាហារូបករណ៍');
    const suffixParts: string[] = [progNameMap[programTab]];
    if (filterClass !== 'ALL') suffixParts.push(`ថ្នាក់_${filterClass}`);
    else if (filterGrade !== 'ALL') suffixParts.push(`ថ្នាក់ទី${toKhmerNum(filterGrade)}`);
    if (searchQuery.trim()) suffixParts.push(searchQuery.trim().replace(/\s+/g, '_'));
    const fileSuffix = suffixParts.length > 0 ? `_${suffixParts.join('_')}` : '';
    XLSX.writeFile(wb, `បញ្ជីសិស្សអាហារូបករណ៍${fileSuffix}_${yearKh}.xlsx`);
    notify(`បានទាញយក Excel (${toKhmerNum(rows.length)} នាក់) ជោគជ័យ!`, 'success');
    void confirmClearModuleAfterExport({
      moduleKey: 'scholarship',
      moduleLabel: 'សិស្សអាហារូបករណ៍',
      user,
      auth: { isAdmin: user.isAdmin, canManage: true },
      confirmAction,
      notify,
      onCleared: () => {
        void loadScholarshipData(false);
      },
    });
  };

  const handleExportRosterPDF = async () => {
    const list = filteredStudents.length > 0 ? filteredStudents : form.studentName ? [form] : [];
    if (list.length === 0) {
      notify('មិនទាន់មានទិន្នន័យសិស្សសម្រាប់ទាញយក PDF ទេ!', 'warning');
      return;
    }

    setExportingRosterPdf(true);
    let container: HTMLDivElement | null = null;
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const isMjjTab = programTab === 'MJJ';
      const isMjjFundExport = false;
      const femaleCount = list.filter((s) => (s.gender || '').includes('ស្រី')).length;
      const maleCount = list.length - femaleCount;

      const progLabelMap: Record<ScholarshipProgramTab, string> = {
        ALL: 'គ្រប់ប្រភេទអាហារូបករណ៍',
        POOR: 'សិស្សក្រីក្រ (មានបណ្ណក្រីក្រ)',
        MJJ: isMjjFundExport
          ? 'អាហារូបករណ៍ មជជ — សិស្សដែលទទួលបានថវិកា'
          : 'អាហារូបករណ៍ មជជ — បញ្ជីឈ្មោះសិស្ស',
        PB: 'អាហារូបករណ៍ PB',
        PEACH: 'អាហារូបករណ៍ Peach Foundation',
        OTHER:
          customProgramFilter !== 'ALL'
            ? `អាហារូបករណ៍ ${customProgramFilter}`
            : 'អាហារូបករណ៍ផ្សេងៗ',
      };

      const subtitleParts: string[] = [
        `ប្រភេទ៖ ${progLabelMap[programTab]}`,
        `ឆ្នាំសិក្សា ${yearKh}`,
      ];
      if (filterClass !== 'ALL') subtitleParts.push(`ថ្នាក់ ${filterClass}`);
      else if (filterGrade !== 'ALL') subtitleParts.push(`ថ្នាក់ទី ${toKhmerNum(filterGrade)}`);
      if (searchQuery.trim()) subtitleParts.push(`ស្វែងរក៖ «${searchQuery.trim()}»`);

      const districtLine = `ការិយាល័យអប់រំ យុវជន និងកីឡា ${orgInfo.district || 'ស្រុកវ៉ារិន'}`;
      const schoolHeader = orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ';

      // Split rows cleanly across A4 landscape pages so no table row is ever cut in half
      const firstPageCap = 14;
      const nextPageCap = 19;
      const chunks: Array<{ startIdx: number; items: ScholarshipStudentRecord[] }> = [];
      let cursor = 0;
      while (cursor < list.length) {
        const cap = chunks.length === 0 ? firstPageCap : nextPageCap;
        chunks.push({
          startIdx: cursor,
          items: list.slice(cursor, cursor + cap),
        });
        cursor += cap;
      }

      // Check if last page has enough vertical room for totals + signature block
      const lastChunk = chunks[chunks.length - 1];
      const lastCap = chunks.length === 1 ? firstPageCap : nextPageCap;
      const needsExtraSignaturePage = lastChunk.items.length > lastCap - 4;
      const totalPdfPages = chunks.length + (needsExtraSignaturePage ? 1 : 0);

      const renderThead = () =>
        isMjjTab
          ? `<thead>
              <tr>
                <th style="width:4%;">ល.រ</th>
                <th style="width:9%;">អត្តលេខ</th>
                <th style="width:17%;text-align:left;padding-left:6px;">គោត្តនាម និងនាម</th>
                <th style="width:6%;">ភេទ</th>
                <th style="width:12%;">ថ្ងៃខែឆ្នាំកំណើត</th>
                <th style="width:7%;">ថ្នាក់</th>
                <th style="width:11%;">ស្ថានភាពថវិកា</th>
                <th style="width:11%;">ទឹកប្រាក់</th>
                <th style="width:10%;">ដំណាក់កាល/ថ្ងៃ</th>
                <th style="width:13%;text-align:left;padding-left:6px;">ផ្សេងៗ</th>
              </tr>
            </thead>`
          : `<thead>
              <tr>
                <th style="width:4%;">ល.រ</th>
                <th style="width:9%;">អត្តលេខ</th>
                <th style="width:16%;text-align:left;padding-left:6px;">គោត្តនាម និងនាម</th>
                <th style="width:5.5%;">ភេទ</th>
                <th style="width:11.5%;">ថ្ងៃខែឆ្នាំកំណើត</th>
                <th style="width:6.5%;">ថ្នាក់</th>
                <th style="width:15%;text-align:left;padding-left:6px;">ប្រភេទអាហារូបករណ៍ / បណ្ណក្រីក្រ</th>
                <th style="width:15%;text-align:left;padding-left:6px;">ឈ្មោះឪពុក / ម្ដាយ</th>
                <th style="width:17.5%;text-align:left;padding-left:6px;">ទីលំនៅបច្ចុប្បន្ន</th>
              </tr>
            </thead>`;

      const renderRows = (items: ScholarshipStudentRecord[], startIdx: number) =>
        items
          .map((s, idx) => {
            const num = startIdx + idx + 1;
            const dob = [s.dobDay, s.dobMonth, s.dobYear].filter(Boolean).join(' ') || '-';
            const gradeText =
              s.className ||
              (s.grade ? `ទី ${s.grade}${s.gradeSection ? `(${s.gradeSection})` : ''}` : '-');
            const bg = idx % 2 === 1 ? 'background:#f8fafc;' : '';

            if (isMjjTab) {
              const statusText = s.mjjFundReceived ? 'បានទទួលថវិកា' : 'មិនទាន់ទទួល';
              const statusColor = s.mjjFundReceived ? '#047857' : '#b45309';
              const roundDate = [s.mjjFundRound, s.mjjFundDate].filter(Boolean).join(' · ') || '-';
              return `<tr style="${bg}">
                <td style="text-align:center;">${toKhmerNum(num)}</td>
                <td style="text-align:center;">${escapeHtml(s.studentId || '-')}</td>
                <td style="font-weight:700;text-align:left;padding-left:6px;">${escapeHtml(s.studentName)}</td>
                <td style="text-align:center;">${escapeHtml(s.gender || '-')}</td>
                <td style="text-align:center;">${escapeHtml(dob)}</td>
                <td style="text-align:center;font-weight:700;">${escapeHtml(gradeText)}</td>
                <td style="text-align:center;font-weight:700;color:${statusColor};">${statusText}</td>
                <td style="text-align:center;">${escapeHtml(s.mjjFundAmount || '-')}</td>
                <td style="text-align:center;">${escapeHtml(roundDate)}</td>
                <td style="text-align:left;padding-left:6px;">${escapeHtml(s.mjjNote || s.poorCardRaw || '-')}</td>
              </tr>`;
            }

            const progs = getRecordPrograms(s);
            const progAndPoor = [
              progs.join(', '),
              s.poorCardRaw || [s.poorCardType, s.poorCardCode].filter(Boolean).join(' '),
            ]
              .filter(Boolean)
              .join(' · ');
            const parents = [s.fatherName, s.motherName].filter(Boolean).join(' / ') || '-';
            const addr =
              [s.curVillage, s.curCommune, s.curDistrict, s.curProvince]
                .filter(Boolean)
                .join(', ') || '-';

            return `<tr style="${bg}">
              <td style="text-align:center;">${toKhmerNum(num)}</td>
              <td style="text-align:center;">${escapeHtml(s.studentId || '-')}</td>
              <td style="font-weight:700;text-align:left;padding-left:6px;">${escapeHtml(s.studentName)}</td>
              <td style="text-align:center;">${escapeHtml(s.gender || '-')}</td>
              <td style="text-align:center;">${escapeHtml(dob)}</td>
              <td style="text-align:center;font-weight:700;">${escapeHtml(gradeText)}</td>
              <td style="text-align:left;padding-left:6px;">${escapeHtml(progAndPoor || '-')}</td>
              <td style="text-align:left;padding-left:6px;">${escapeHtml(parents)}</td>
              <td style="text-align:left;padding-left:6px;">${escapeHtml(addr)}</td>
            </tr>`;
          })
          .join('');

      const summaryAndSignatureHtml = `
        <div style="margin-top:10px;display:flex;justify-content:space-between;align-items:flex-start;font-size:11px;line-height:1.8;">
          <div style="font-weight:700;color:#0f172a;">
            បញ្ឈប់បញ្ជីត្រឹមចំនួនសរុប៖ ${toKhmerNum(list.length)} នាក់ (ស្រី ${toKhmerNum(femaleCount)} នាក់ · ប្រុស ${toKhmerNum(maleCount)} នាក់)
          </div>
          <div style="text-align:right;color:#334155;">
            ${escapeHtml(DEFAULT_SOLAR_DATE)}
          </div>
        </div>
        <div style="margin-top:10px;display:grid;grid-template-columns:1fr 1fr;gap:40px;text-align:center;font-size:11px;line-height:1.85;">
          <div>
            <div>បានឃើញ និងឯកភាព</div>
            <div style="font-family:'Khmer OS Muol Light','Khmer OS Moul','Moul',serif;font-weight:normal;font-size:11.5px;margin-top:2px;">នាយកសាលា</div>
          </div>
          <div>
            <div>អ្នកធ្វើតារាង</div>
            <div style="font-weight:700;margin-top:2px;">${escapeHtml(user.nameKh || '')}</div>
          </div>
        </div>`;

      // Build hidden off-screen container sized to exact A4 landscape aspect ratio (1123 x 794 px @ 96dpi)
      container = document.createElement('div');
      container.style.position = 'fixed';
      container.style.left = '-10000px';
      container.style.top = '0';
      container.style.width = '1123px';
      container.style.background = '#ffffff';
      container.style.zIndex = '-1';
      container.innerHTML = `
        <style>
          .sch-pdf-page {
            width: 1123px;
            height: 794px;
            padding: 32px 38px 26px 38px;
            box-sizing: border-box;
            background: #ffffff;
            color: #000000;
            font-family: 'Khmer OS Siemreap', 'Siemreap', serif;
            display: flex;
            flex-direction: column;
            position: relative;
          }
          .sch-pdf-moul {
            font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif;
            font-weight: normal;
          }
          .sch-pdf-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            font-size: 10.5px;
            line-height: 1.45;
          }
          .sch-pdf-table th, .sch-pdf-table td {
            border: 1px solid #334155;
            padding: 5px 4px;
            vertical-align: middle;
            word-wrap: break-word;
            overflow-wrap: break-word;
          }
          .sch-pdf-table th {
            background: #e2e8f0;
            font-weight: 700;
            text-align: center;
            color: #0f172a;
            font-size: 10.5px;
          }
        </style>
      `;

      chunks.forEach((chunk, pageIdx) => {
        const pageDiv = document.createElement('div');
        pageDiv.className = 'sch-pdf-page';
        const isFirst = pageIdx === 0;
        const isLastContentPage = pageIdx === chunks.length - 1;
        const headerHtml = isFirst
          ? `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">
              <div style="font-size:11px;line-height:1.7;width:44%;">
                <div>${escapeHtml(districtLine)}</div>
                <div style="font-weight:700;">${escapeHtml(schoolHeader)}</div>
              </div>
              <div style="text-align:center;width:42%;line-height:1.7;">
                <div class="sch-pdf-moul" style="font-size:12.5px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div class="sch-pdf-moul" style="font-size:11.5px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              </div>
              <div style="width:14%;text-align:right;font-size:10px;color:#475569;">
                ទំព័រ ${toKhmerNum(pageIdx + 1)} / ${toKhmerNum(totalPdfPages)}
              </div>
            </div>
            <div style="text-align:center;margin:2px 0 8px 0;">
              <div class="sch-pdf-moul" style="font-size:14px;">តារាងបញ្ជីឈ្មោះសិស្សអាហារូបករណ៍</div>
              <div style="font-size:11px;color:#1e293b;margin-top:2px;">${escapeHtml(subtitleParts.join(' · '))}</div>
            </div>`
          : `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;padding-bottom:4px;border-bottom:1px solid #cbd5e1;font-size:11px;">
              <div style="font-weight:700;">${escapeHtml(schoolHeader)} — តារាងបញ្ជីឈ្មោះសិស្សអាហារូបករណ៍ (${escapeHtml(progLabelMap[programTab])})</div>
              <div style="color:#475569;">ទំព័រ ${toKhmerNum(pageIdx + 1)} / ${toKhmerNum(totalPdfPages)}</div>
            </div>`;

        pageDiv.innerHTML = `
          ${headerHtml}
          <table class="sch-pdf-table">
            ${renderThead()}
            <tbody>${renderRows(chunk.items, chunk.startIdx)}</tbody>
          </table>
          ${isLastContentPage && !needsExtraSignaturePage ? summaryAndSignatureHtml : ''}
        `;
        container!.appendChild(pageDiv);
      });

      if (needsExtraSignaturePage) {
        const sigPage = document.createElement('div');
        sigPage.className = 'sch-pdf-page';
        sigPage.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;padding-bottom:4px;border-bottom:1px solid #cbd5e1;font-size:11px;">
            <div style="font-weight:700;">${escapeHtml(schoolHeader)} — សេចក្ដីបញ្ឈប់បញ្ជីសិស្សអាហារូបករណ៍</div>
            <div style="color:#475569;">ទំព័រ ${toKhmerNum(totalPdfPages)} / ${toKhmerNum(totalPdfPages)}</div>
          </div>
          ${summaryAndSignatureHtml}
        `;
        container.appendChild(sigPage);
      }

      document.body.appendChild(container);
      await new Promise((r) => setTimeout(r, 80));

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });
      const pageNodes = Array.from(container.querySelectorAll('.sch-pdf-page')) as HTMLElement[];

      for (let i = 0; i < pageNodes.length; i++) {
        const canvas = await html2canvas(pageNodes[i], {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        const imgData = canvas.toDataURL('image/jpeg', 0.94);
        if (i > 0) pdf.addPage('a4', 'landscape');
        pdf.addImage(imgData, 'JPEG', 0, 0, 297, 210);
      }

      const progFileMap: Record<ScholarshipProgramTab, string> = {
        ALL: 'ទាំងអស់',
        POOR: 'សិស្សក្រីក្រ',
        MJJ: isMjjFundExport ? 'មជជ_ទទួលថវិកា' : 'មជជ_បញ្ជីឈ្មោះ',
        PB: 'PB',
        PEACH: 'Peach_Foundation',
        OTHER: customProgramFilter !== 'ALL' ? customProgramFilter : 'អាហារូបករណ៍ផ្សេងៗ',
      };
      const suffixParts: string[] = [progFileMap[programTab]];
      if (filterClass !== 'ALL') suffixParts.push(`ថ្នាក់_${filterClass}`);
      else if (filterGrade !== 'ALL') suffixParts.push(`ថ្នាក់ទី${toKhmerNum(filterGrade)}`);
      if (searchQuery.trim()) suffixParts.push(searchQuery.trim().replace(/\s+/g, '_'));
      const fileSuffix = suffixParts.length > 0 ? `_${suffixParts.join('_')}` : '';

      pdf.save(`តារាងសិស្សអាហារូបករណ៍${fileSuffix}_${yearKh}.pdf`);
      notify(
        `បានទាញយកតារាង PDF (${toKhmerNum(list.length)} នាក់ · ${toKhmerNum(pageNodes.length)} ទំព័រ A4) ជោគជ័យ!`,
        'success'
      );
    } catch {
      notify('មិនអាចបង្កើតតារាង PDF បានទេ!', 'error');
    } finally {
      if (container && container.parentNode) {
        container.parentNode.removeChild(container);
      }
      setExportingRosterPdf(false);
    }
  };

  const renderInlineField = (
    fieldKey: keyof ScholarshipStudentRecord,
    placeholder = '',
    widthClass = 'flex-1 min-w-[75px]',
    centerText = false
  ) => {
    const val = String(form[fieldKey] ?? '');
    return (
      <span className={`inline-flex relative ${widthClass}`}>
        {exportMode ? (
          <span
            className={`w-full min-h-[26px] border-b border-dotted border-black px-1 text-black leading-[1.85] ${
              centerText ? 'text-center' : 'text-left'
            }`}
          >
            {val || '\u00A0'}
          </span>
        ) : (
          <input
            type="text"
            value={val}
            placeholder={placeholder}
            onChange={(e) => updateField(fieldKey, e.target.value as any)}
            className={`w-full h-[28px] leading-[28px] px-1 text-[11pt] text-[#00008b] bg-blue-50/55 focus:bg-blue-100/80 border-0 border-b border-dotted border-black focus:border-b-2 focus:border-blue-700 outline-none rounded-t-[2px] placeholder:text-slate-400 placeholder:text-[9.5pt] ${
              centerText ? 'text-center' : ''
            }`}
          />
        )}
      </span>
    );
  };

  const launcherItems: LauncherItem[] = [
    {
      id: 'ROSTER',
      label: '១. បញ្ជីឈ្មោះសិស្សអាហារូបករណ៍',
      desc: 'បង្ហាញតារាងសិស្សអាហារូបករណ៍ទាំងអស់ · ច្រោះតាមថ្នាក់ ឈ្មោះ និងប្រភេទ',
      icon: Users,
      colorKey: 'blue',
      badge: `${toKhmerNum(students.length)} នាក់`,
    },
    {
      id: 'CERTIFICATE',
      label: '២. ទម្រង់លិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន (A4)',
      desc: form.studentName
        ? `កំពុងបង្ហាញ៖ ${form.studentName}${form.className ? ` (ថ្នាក់ ${form.className})` : ''}`
        : 'ជ្រើសរើសតាមថ្នាក់ ឈ្មោះសិស្ស · បោះពុម្ព ឬទាញយក PDF / JPG',
      icon: FileText,
      colorKey: 'amber',
      badge: 'A4',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === activeSection)?.label || launcherItems[0].label;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="មុខងារសិស្សអាហារូបករណ៍ និងលិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន"
          subtitle={`${orgInfo.orgName} · ឆ្នាំសិក្សា ${yearKh} · សិស្សក្រីក្រ អាហារូបករណ៍ មជជ (Excel) PB Peach Foundation និងអាហារូបករណ៍ផ្សេងៗ`}
          headerIcon={<Award className="w-6 h-6" />}
          headerColorKey="amber"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            setActiveSection(id === 'CERTIFICATE' ? 'CERTIFICATE' : 'ROSTER');
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="សិស្សអាហារូបករណ៍"
            rightExtra={
              activeSection === 'ROSTER' ? (
                <>
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>ទាញយក Excel ({toKhmerNum(filteredStudents.length)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRosterPDF}
                    disabled={exportingRosterPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
                  >
                    {exportingRosterPdf ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                    <span>ទាញយក PDF ({toKhmerNum(filteredStudents.length)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBatchPrint(filteredStudents)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs transition"
                  >
                    <Printer className="w-4 h-4" />
                    <span>បោះពុម្ពលិខិតតាមតម្រង ({toKhmerNum(filteredStudents.length)})</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleBatchPrint(certFilteredStudents)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold shadow-xs transition"
                >
                  <Printer className="w-4 h-4" />
                  <span>បោះពុម្ពទាំងអស់តាមតម្រង ({toKhmerNum(certFilteredStudents.length)})</span>
                </button>
              )
            }
          />

      {/* ===================================================================== */}
      {/* SECTION 1: SCHOLARSHIP ROSTER LIST (បញ្ជីឈ្មោះសិស្សអាហារូបករណ៍)      */}
      {/* ===================================================================== */}
      {activeSection === 'ROSTER' && (
        <div className="space-y-4">
          {/* KPIs + Program Switcher + Auto-Pull / MJJ Excel Import */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            {/* Summary KPI Strip */}
            <div className="px-4 py-3 md:px-5 bg-slate-50/80 border-b border-slate-200/80 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <Users className="w-3.5 h-3.5 text-amber-600" />
                  <span>សិស្សអាហារូបករណ៍សរុប</span>
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                  {toKhmerNum(stats.total)} នាក់
                  <span className="text-[11px] font-semibold text-pink-600 ml-1">
                    (ស្រី {toKhmerNum(stats.female)})
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="text-[11px] text-slate-500">បណ្ណក្រីក្រ ១</div>
                <div className="mt-0.5 text-sm font-bold text-red-700 tabular-nums">
                  {toKhmerNum(stats.poor1)} នាក់
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="text-[11px] text-slate-500">បណ្ណក្រីក្រ ២</div>
                <div className="mt-0.5 text-sm font-bold text-amber-700 tabular-nums">
                  {toKhmerNum(stats.poor2)} នាក់
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="text-[11px] text-slate-500">អាហារូបករណ៍ មជជ</div>
                <div className="mt-0.5 text-sm font-bold text-blue-700 tabular-nums">
                  {toKhmerNum(programCounts.mjj)} នាក់
                  <span className="text-[10px] font-semibold text-emerald-700 ml-1">
                    (ទទួលថវិកា {toKhmerNum(programCounts.mjjFund)})
                  </span>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="text-[11px] text-slate-500">PB / Peach / ផ្សេងៗ</div>
                <div className="mt-0.5 text-sm font-bold text-indigo-700 tabular-nums">
                  {toKhmerNum(programCounts.pb + programCounts.peach + programCounts.other)} នាក់
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200/80 px-3 py-2">
                <div className="text-[11px] text-slate-500">មានបណ្ណក្រីក្រក្នុងសាលា</div>
                <div className="mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                  {toKhmerNum(poorPool?.total ?? 0)} នាក់
                </div>
              </div>
            </div>

            {/* Scholarship Roster Program Buttons */}
            <div className="px-4 py-3 md:px-5 bg-amber-50/55 border-b border-amber-200/70 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                  <Award className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>ជ្រើសប្រភេទអាហារូបករណ៍៖</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleImportFromStudents('ALL')}
                  disabled={importing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold shadow-xs disabled:opacity-60 transition"
                >
                  {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>ទាញយកគ្រប់ប្រភេទពីព័ត៌មានសិស្ស</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'ALL' as const, label: 'ទាំងអស់', count: programCounts.all },
                  { id: 'POOR' as const, label: 'សិស្សក្រីក្រ', count: programCounts.poor },
                  {
                    id: 'MJJ' as const,
                    label: 'អាហារូបករណ៍ មជជ',
                    count: Math.max(programCounts.mjj, mjjPortalCounts.reg),
                  },
                  { id: 'PB' as const, label: 'PB', count: programCounts.pb },
                  { id: 'PEACH' as const, label: 'Peach Foundation', count: programCounts.peach },
                  { id: 'OTHER' as const, label: 'អាហារូបករណ៍ផ្សេងៗ', count: programCounts.other },
                ].map((btn) => {
                  const active = programTab === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => {
                        isManualBlankRef.current = false;
                        setProgramTab(btn.id);
                        if (btn.id !== 'OTHER') setCustomProgramFilter('ALL');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition ${
                        active
                          ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                          : 'bg-white hover:bg-amber-100/70 text-slate-800 border-amber-200'
                      }`}
                    >
                      <span>{btn.label}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {toKhmerNum(btn.count)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Dynamic Custom Scholarship Names Chips when on OTHER */}
              {programTab === 'OTHER' && otherProgramNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-semibold text-slate-600">ប្រភេទផ្សេងៗ៖</span>
                  <button
                    type="button"
                    onClick={() => setCustomProgramFilter('ALL')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      customProgramFilter === 'ALL'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    ទាំងអស់
                  </button>
                  {otherProgramNames.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => setCustomProgramFilter(p.name)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        customProgramFilter === p.name
                          ? 'bg-amber-700 text-white border-amber-700'
                          : 'bg-white text-slate-800 border-amber-200 hover:bg-amber-50'
                      }`}
                    >
                      {p.name} ({toKhmerNum(p.count)})
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Contextual Auto-Pull & MJJ Excel Import Bar */}
            {programTab === 'MJJ' ? (
              <div className="px-4 py-3.5 md:px-5 bg-indigo-50/60">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-indigo-950">អាហារូបករណ៍ មជជ៖</span>
                  <button
                    type="button"
                    onClick={() => setMjjSubTab('REG')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                      mjjSubTab === 'REG'
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                        : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>ចុះឈ្មោះចូលរៀន ({toKhmerNum(mjjPortalCounts.reg)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMjjSubTab('COND')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                      mjjSubTab === 'COND'
                        ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                        : 'bg-white text-teal-900 border-teal-200 hover:bg-teal-50'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>អនុវត្តលក្ខខណ្ឌ ({toKhmerNum(mjjPortalCounts.cond)})</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="px-4 py-3 md:px-5 bg-emerald-50/60 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <Sparkles className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {programTab === 'POOR'
                      ? 'ទាញយកទិន្នន័យសិស្សក្រីក្រ (មានបណ្ណក្រីក្រ) ពីព័ត៌មានសិស្សដោយស្វ័យប្រវត្តិ៖'
                      : programTab === 'PB'
                        ? 'ទាញយកសិស្សអាហារូបករណ៍ PB ពីព័ត៌មានសិស្ស៖'
                        : programTab === 'PEACH'
                          ? 'ទាញយកសិស្សអាហារូបករណ៍ Peach Foundation ពីព័ត៌មានសិស្ស៖'
                          : programTab === 'OTHER'
                            ? 'ទាញយកសិស្សអាហារូបករណ៍ផ្សេងៗពីព័ត៌មានសិស្ស៖'
                            : 'ទាញយកសិស្សអាហារូបករណ៍ និងសិស្សក្រីក្រទាំងអស់ពីព័ត៌មានសិស្ស៖'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(programTab === 'POOR' || programTab === 'ALL') && (
                    <select
                      value={importCategory}
                      onChange={(e) => setImportCategory(e.target.value)}
                      aria-label="ជ្រើសប្រភេទបណ្ណក្រីក្រសម្រាប់ទាញយក"
                      className="text-xs font-semibold text-slate-800 bg-white border border-emerald-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {POOR_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={importClass}
                    onChange={(e) => setImportClass(e.target.value)}
                    aria-label="ជ្រើសថ្នាក់សម្រាប់ទាញយក"
                    className="text-xs font-semibold text-slate-800 bg-white border border-emerald-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="ALL">គ្រប់ថ្នាក់ទាំងអស់</option>
                    {availableClasses.map((cls) => (
                      <option key={cls} value={cls}>
                        ថ្នាក់ {cls}
                      </option>
                    ))}
                  </select>

                  <div className="relative min-w-[165px]">
                    <Search className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={importSearchName}
                      onChange={(e) => setImportSearchName(e.target.value)}
                      placeholder="ឈ្មោះសិស្ស (ជម្រើស)"
                      aria-label="ស្វែងរកឈ្មោះសិស្សសម្រាប់ទាញយក"
                      className="w-full pl-8 pr-7 py-2 rounded-xl bg-white border border-emerald-300 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    {importSearchName && (
                      <button
                        type="button"
                        onClick={() => setImportSearchName('')}
                        aria-label="សម្អាតឈ្មោះទាញយក"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      handleImportFromStudents(
                        programTab === 'OTHER' && customProgramFilter !== 'ALL'
                          ? customProgramFilter
                          : programTab
                      )
                    }
                    disabled={importing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
                  >
                    {importing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>
                      {programTab === 'POOR'
                        ? 'ទាញយកសិស្សក្រីក្រពីព័ត៌មានសិស្ស'
                        : programTab === 'PB'
                          ? `ទាញយក PB (${toKhmerNum(poorPool?.byProgram?.pb ?? 0)})`
                          : programTab === 'PEACH'
                            ? `ទាញយក Peach Foundation (${toKhmerNum(poorPool?.byProgram?.peach ?? 0)})`
                            : programTab === 'OTHER'
                              ? `ទាញយកអាហារូបករណ៍ផ្សេងៗ (${toKhmerNum(poorPool?.byProgram?.otherTotal ?? 0)})`
                              : 'ទាញយកទាំងអស់ពីព័ត៌មានសិស្ស'}
                    </span>
                  </button>

                  {(programTab === 'POOR' || programTab === 'ALL') && (
                    <button
                      type="button"
                      onClick={() => handleImportFromStudents(programTab, 'replace')}
                      disabled={importing}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-bold transition"
                      title="ជំនួសបញ្ជីទាំងមូលតាមតម្រងដែលបានជ្រើស"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${importing ? 'animate-spin' : ''}`} />
                      <span>ទាញថ្មីតាមតម្រង</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* MJJ 2-Sheet Portal (Registration / Condition Fulfillment) OR Unified Roster Table */}
          {programTab === 'MJJ' ? (
            <MjjPortalPanel
              activeSheet={mjjSubTab}
              orgInfo={orgInfo}
              academicYearKh={yearKh}
              onCountsChange={setMjjPortalCounts}
              onOpenCertificate={(draft) => {
                isManualBlankRef.current = true;
                setForm({ ...createBlankRecord(orgInfo, yearKh), ...draft });
                setActiveSection('CERTIFICATE');
                window.setTimeout(() => {
                  formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 60);
              }}
            />
          ) : (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="px-4 py-3.5 md:px-5 border-b border-slate-200 space-y-3 bg-blue-50/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Filter className="w-4 h-4 text-blue-700 shrink-0" />
                  <h3 className="text-sm md:text-base font-bold text-slate-900">
                    តារាងបញ្ជីឈ្មោះសិស្សអាហារូបករណ៍
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold tabular-nums">
                    រកឃើញ {toKhmerNum(filteredStats.total)} នាក់ • ស្រី {toKhmerNum(filteredStats.female)} នាក់
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportRosterPDF}
                    disabled={exportingRosterPdf}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
                  >
                    {exportingRosterPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5" />
                    )}
                    <span>PDF</span>
                  </button>

                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    aria-label="ចំនួនជួរក្នុង១ទំព័រ"
                    className="text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-1.5"
                  >
                    <option value={25}>២៥ នាក់/ទំព័រ</option>
                    <option value={50}>៥០ នាក់/ទំព័រ</option>
                    <option value={9999}>បង្ហាញទាំងអស់</option>
                  </select>

                  {(hasActiveFilter || programTab !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProgramTab('ALL');
                        handleClearFilters();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>លាងតម្រង</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Filter Controls: Scholarship Type, Grade, Class, Student Name, Poor Card / MJJ Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ប្រភេទអាហារូបករណ៍
                  </label>
                  <select
                    value={programTab}
                    onChange={(e) => {
                      const next = e.target.value as ScholarshipProgramTab;
                      setProgramTab(next);
                      if (next !== 'OTHER') setCustomProgramFilter('ALL');
                    }}
                    aria-label="ច្រោះតាមប្រភេទអាហារូបករណ៍"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">ទាំងអស់ ({toKhmerNum(programCounts.all)})</option>
                    <option value="POOR">សិស្សក្រីក្រ ({toKhmerNum(programCounts.poor)})</option>
                    <option value="MJJ">អាហារូបករណ៍ មជជ ({toKhmerNum(programCounts.mjj)})</option>
                    <option value="PB">PB ({toKhmerNum(programCounts.pb)})</option>
                    <option value="PEACH">Peach Foundation ({toKhmerNum(programCounts.peach)})</option>
                    <option value="OTHER">អាហារូបករណ៍ផ្សេងៗ ({toKhmerNum(programCounts.other)})</option>
                  </select>
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    កម្រិតថ្នាក់
                  </label>
                  <select
                    value={filterGrade}
                    onChange={(e) => handleGradeFilterChange(e.target.value)}
                    aria-label="ច្រោះតាមកម្រិតថ្នាក់"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">គ្រប់កម្រិត</option>
                    {availableGrades.map((g) => (
                      <option key={g} value={g}>
                        ថ្នាក់ទី {toKhmerNum(g)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ថ្នាក់
                  </label>
                  <select
                    value={filterClass}
                    onChange={(e) => handleClassFilterChange(e.target.value)}
                    aria-label="ច្រោះតាមថ្នាក់"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="ALL">
                      {filterGrade === 'ALL' ? 'គ្រប់ថ្នាក់ទាំងអស់' : `គ្រប់ថ្នាក់ទី ${toKhmerNum(filterGrade)}`}
                    </option>
                    {classesForSelectedGrade.map((cls) => {
                      const cnt = classStudentCounts.get(cls.toUpperCase()) || 0;
                      return (
                        <option key={cls} value={cls}>
                          ថ្នាក់ {cls} ({toKhmerNum(cnt)} នាក់)
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="lg:col-span-4">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ឈ្មោះសិស្ស / អត្តលេខ / លេខបណ្ណ
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => handleSearchQueryChange(e.target.value)}
                      placeholder="វាយឈ្មោះសិស្ស អត្តលេខ ឬភូមិ..."
                      aria-label="ស្វែងរកតាមឈ្មោះសិស្ស"
                      className="w-full pl-8 pr-8 py-2 rounded-xl bg-white border border-slate-300 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => handleSearchQueryChange('')}
                        aria-label="សម្អាតពាក្យស្វែងរក"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-2">
                  {false ? (
                    <>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        ស្ថានភាពថវិកា មជជ
                      </label>
                      <select
                        value={mjjFundFilter}
                        onChange={(e) => setMjjFundFilter(e.target.value as 'ALL' | 'RECEIVED' | 'PENDING')}
                        aria-label="ច្រោះតាមស្ថានភាពថវិកា មជជ"
                        className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="ALL">ទាំងអស់</option>
                        <option value="RECEIVED">បានទទួលថវិកា</option>
                        <option value="PENDING">មិនទាន់ទទួលថវិកា</option>
                      </select>
                    </>
                  ) : (
                    <>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        ប្រភេទបណ្ណក្រីក្រ
                      </label>
                      <select
                        value={filterCategory}
                        onChange={(e) => handleCategoryFilterChange(e.target.value)}
                        aria-label="ច្រោះតាមប្រភេទបណ្ណក្រីក្រ"
                        disabled={programTab !== 'POOR' && programTab !== 'ALL'}
                        className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                      >
                        {POOR_CATEGORY_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">ល.រ</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ឈ្មោះសិស្ស</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">ភេទ</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">ថ្ងៃខែឆ្នាំកំណើត</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">ថ្នាក់</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">
                      ប្រភេទអាហារូបករណ៍ & បណ្ណក្រីក្រ
                    </th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ឪពុក / ម្ដាយ</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ទីលំនៅបច្ចុប្បន្ន</th>
                    <th className="py-2.5 px-3 text-center font-bold whitespace-nowrap">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        <div className="inline-flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                          <span>កំពុងផ្ទុកបញ្ជីសិស្សអាហារូបករណ៍...</span>
                        </div>
                      </td>
                    </tr>
                  ) : paginatedStudents.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-500">
                        មិនមានទិន្នន័យសិស្សអាហារូបករណ៍តាមតម្រងនេះទេ — សូមចុចប៊ូតុងទាញយកពីព័ត៌មានសិស្សខាងលើ។
                      </td>
                    </tr>
                  ) : (
                    paginatedStudents.map((s, idx) => {
                      const rowNum = pageSize >= 9999 ? idx + 1 : (page - 1) * pageSize + idx + 1;
                      const dob = [s.dobDay, s.dobMonth, s.dobYear].filter(Boolean).join(' ');
                      const gradeText =
                        s.className ||
                        (s.grade ? `ទី ${s.grade}${s.gradeSection ? `(${s.gradeSection})` : ''}` : '-');
                      const parents = [s.fatherName, s.motherName].filter(Boolean).join(' / ') || '-';
                      const addr =
                        [s.curVillage, s.curCommune, s.curDistrict, s.curProvince]
                          .filter(Boolean)
                          .join(', ') || '-';
                      const isSelected = form.id === s.id;
                      const progs = getRecordPrograms(s);

                      return (
                        <tr
                          key={s.id}
                          onClick={() => handleSelectStudent(s, true)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2.5 px-3 text-center tabular-nums text-slate-500">
                            {toKhmerNum(rowNum)}
                          </td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                            <div>{s.studentName}</div>
                            {s.studentId && (
                              <div className="text-[10px] font-normal text-slate-400 font-mono-num">
                                {s.studentId}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">{s.gender || '-'}</td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">{dob || '-'}</td>
                          <td className="py-2.5 px-3 text-center font-semibold text-blue-700 whitespace-nowrap">
                            {gradeText}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap items-center gap-1">
                              {progs
                                .filter((p) => p !== 'សិស្សក្រីក្រ')
                                .map((p) => (
                                  <span
                                    key={p}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 whitespace-nowrap"
                                  >
                                    {p}
                                  </span>
                                ))}
                              {s.hasPoorCard && (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${
                                    s.poorCardType === 'ក្រីក្រ ១'
                                      ? 'bg-red-50 text-red-700 border-red-200'
                                      : s.poorCardType === 'ក្រីក្រ ២'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : s.poorCardType === 'ងាយរងហានិភ័យ'
                                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  {s.poorCardRaw || s.poorCardType || 'មានបណ្ណក្រីក្រ'}
                                </span>
                              )}
                              {progs.includes('មជជ') && (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${
                                    s.mjjFundReceived
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {s.mjjFundReceived ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      <span>
                                        ទទួលថវិកា
                                        {s.mjjFundAmount ? `: ${s.mjjFundAmount}` : ''}
                                        {s.mjjFundRound ? ` (${s.mjjFundRound})` : ''}
                                      </span>
                                    </>
                                  ) : (
                                    <span>មិនទាន់ទទួលថវិកា</span>
                                  )}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{parents}</td>
                          <td className="py-2.5 px-3 text-slate-600 max-w-[240px] truncate" title={addr}>
                            {addr}
                          </td>
                          <td
                            className="py-2.5 px-3 text-center whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              {progs.includes('មជជ') && (
                                <button
                                  type="button"
                                  onClick={() => openMjjFundModal(s)}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                                  title="កត់ត្រាការទទួលថវិកា មជជ"
                                >
                                  ថវិកា
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleSelectStudent(s, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                                title="បើកទម្រង់លិខិតបញ្ជាក់ (A4)"
                              >
                                <FileText className="w-3 h-3" />
                                <span>លិខិត A4</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => printViaHiddenIframe([s])}
                                aria-label="បោះពុម្ពលិខិត"
                                className="p-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200"
                                title="បោះពុម្ពលិខិតសិស្សនេះ"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStudent(s)}
                                aria-label="លុបសិស្ស"
                                className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200"
                                title="លុបចេញពីបញ្ជី"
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

            {/* Pagination Footer */}
            {pageSize < 9999 && totalPages > 1 && (
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  ទំព័រទី {toKhmerNum(page)} / {toKhmerNum(totalPages)} (សរុប {toKhmerNum(filteredStudents.length)} នាក់)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    មុន
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                  >
                    បន្ទាប់
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 2: OFFICIAL A4 ENROLLMENT CERTIFICATE FORM                    */}
      {/* ===================================================================== */}
      {activeSection === 'CERTIFICATE' && (
        <div ref={formTopRef} className="space-y-4">
          {/* Certificate Creation Selector Bar (Class + Student Name + Program) */}
          <div className="bg-white rounded-2xl border border-amber-200/90 shadow-xs overflow-hidden">
            <div className="px-4 py-3.5 md:px-5 bg-amber-50/60 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <UserCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="text-xs font-bold text-slate-900">
                    ជម្រើសក្នុងការបង្កើតលិខិតបញ្ជាក់ (ជ្រើសតាមថ្នាក់ និងឈ្មោះសិស្ស)
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[11px] font-bold tabular-nums">
                    មានសិស្ស {toKhmerNum(certFilteredStudents.length)} នាក់
                  </span>
                </div>

                {hasActiveCertFilter && (
                  <button
                    type="button"
                    onClick={handleClearCertFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>លាងជម្រើស</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
                {/* Grade Level */}
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    កម្រិតថ្នាក់
                  </label>
                  <select
                    value={certGrade}
                    onChange={(e) => handleCertGradeChange(e.target.value)}
                    aria-label="ជ្រើសកម្រិតថ្នាក់សម្រាប់លិខិត"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="ALL">គ្រប់កម្រិត</option>
                    {availableGrades.map((g) => (
                      <option key={g} value={g}>
                        ថ្នាក់ទី {toKhmerNum(g)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Specific Class */}
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ថ្នាក់
                  </label>
                  <select
                    value={certClass}
                    onChange={(e) => handleCertClassChange(e.target.value)}
                    aria-label="ជ្រើសថ្នាក់សម្រាប់លិខិត"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="ALL">
                      {certGrade === 'ALL' ? 'គ្រប់ថ្នាក់ទាំងអស់' : `គ្រប់ថ្នាក់ទី ${toKhmerNum(certGrade)}`}
                    </option>
                    {certClassesForGrade.map((cls) => {
                      const cnt = certClassCounts.get(cls.toUpperCase()) || 0;
                      return (
                        <option key={cls} value={cls}>
                          ថ្នាក់ {cls} ({toKhmerNum(cnt)} នាក់)
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Search Student Name */}
                <div className="lg:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ស្វែងរកឈ្មោះសិស្ស
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={certSearchName}
                      onChange={(e) => {
                        isManualBlankRef.current = false;
                        setCertSearchName(e.target.value);
                      }}
                      placeholder="វាយឈ្មោះសិស្ស..."
                      aria-label="ស្វែងរកឈ្មោះសិស្សសម្រាប់បង្កើតលិខិត"
                      className="w-full pl-8 pr-8 py-2 rounded-xl bg-white border border-slate-300 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    {certSearchName && (
                      <button
                        type="button"
                        onClick={() => setCertSearchName('')}
                        aria-label="សម្អាតពាក្យស្វែងរក"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Pick Exact Student Name */}
                <div className="lg:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ជ្រើសរើសឈ្មោះសិស្សបង្ហាញលើលិខិត (A4)
                  </label>
                  <select
                    value={certFilteredStudents.some((s) => s.id === form.id) ? form.id : ''}
                    onChange={(e) => {
                      const chosen = certFilteredStudents.find((s) => s.id === e.target.value);
                      if (chosen) handleSelectStudent(chosen, false);
                    }}
                    aria-label="ជ្រើសរើសឈ្មោះសិស្សបង្ហាញលើលិខិត"
                    disabled={certFilteredStudents.length === 0}
                    className="w-full text-xs font-semibold text-slate-900 bg-white border border-amber-400 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
                  >
                    {certFilteredStudents.length === 0 ? (
                      <option value="">-- មិនមានសិស្សតាមតម្រងនេះ --</option>
                    ) : (
                      <>
                        {!certFilteredStudents.some((s) => s.id === form.id) && (
                          <option value="">-- ជ្រើសរើសឈ្មោះសិស្ស --</option>
                        )}
                        {certFilteredStudents.map((s, idx) => (
                          <option key={s.id} value={s.id}>
                            {toKhmerNum(idx + 1)}. {s.studentName}
                            {s.className ? ` — ថ្នាក់ ${s.className}` : ''}
                            {s.poorCardType ? ` (${s.poorCardType})` : ''}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>

                {/* Optional Program Scope */}
                <div className="lg:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    ប្រភេទអាហារូបករណ៍
                  </label>
                  <select
                    value={certProgram}
                    onChange={(e) => {
                      isManualBlankRef.current = false;
                      setCertProgram(e.target.value as ScholarshipProgramTab);
                    }}
                    aria-label="ជ្រើសប្រភេទអាហារូបករណ៍សម្រាប់លិខិត"
                    className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="ALL">ទាំងអស់ ({toKhmerNum(programCounts.all)})</option>
                    <option value="POOR">សិស្សក្រីក្រ ({toKhmerNum(programCounts.poor)})</option>
                    <option value="MJJ">មជជ ({toKhmerNum(programCounts.mjj)})</option>
                    <option value="PB">PB ({toKhmerNum(programCounts.pb)})</option>
                    <option value="PEACH">Peach Foundation ({toKhmerNum(programCounts.peach)})</option>
                    <option value="OTHER">ផ្សេងៗ ({toKhmerNum(programCounts.other)})</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Certificate Editor Toolbar + Official A4 Sheet */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
            <div className="px-4 py-3 md:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-slate-800">
                  ទម្រង់លិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន (A4)
                </span>
                {form.poorCardRaw && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                    {form.poorCardRaw}
                  </span>
                )}
                {certFilteredStudents.length > 0 && (
                  <div className="inline-flex items-center gap-1 ml-1 bg-white border border-slate-200 rounded-xl px-1.5 py-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        isManualBlankRef.current = false;
                        const nextIdx =
                          certActiveIndex <= 0 ? certFilteredStudents.length - 1 : certActiveIndex - 1;
                        setForm({ ...createBlankRecord(orgInfo, yearKh), ...certFilteredStudents[nextIdx] });
                      }}
                      aria-label="សិស្សមុន"
                      className="p-1 rounded-lg hover:bg-slate-100 text-slate-700"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="text-[11px] font-bold text-slate-700 tabular-nums px-1">
                      {certActiveIndex >= 0 ? toKhmerNum(certActiveIndex + 1) : 'ថ្មី'} /{' '}
                      {toKhmerNum(certFilteredStudents.length)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        isManualBlankRef.current = false;
                        const nextIdx =
                          certActiveIndex < 0 || certActiveIndex >= certFilteredStudents.length - 1
                            ? 0
                            : certActiveIndex + 1;
                        setForm({ ...createBlankRecord(orgInfo, yearKh), ...certFilteredStudents[nextIdx] });
                      }}
                      aria-label="សិស្សបន្ទាប់"
                      className="p-1 rounded-lg hover:bg-slate-100 text-slate-700"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSaveStudent}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold shadow-xs disabled:opacity-60 transition"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>រក្សាទុកទិន្នន័យ</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-600 hover:bg-slate-700 text-white text-xs font-bold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>បង្កើតថ្មី</span>
                </button>

                <button
                  type="button"
                  onClick={() => printViaHiddenIframe([form])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>បោះពុម្ព</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportPDF}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-60 transition"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>ទាញយក PDF</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportJPG}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-700 hover:bg-violet-800 text-white text-xs font-bold disabled:opacity-60 transition"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>ទាញយក JPG</span>
                </button>
              </div>
            </div>

            {/* Scrollable Official A4 Paper Preview & Direct Inline Editor */}
            <div className="bg-slate-200/90 p-3 md:p-6 overflow-x-auto flex justify-center">
          <div
            ref={certRef}
            className="w-[210mm] min-w-[210mm] min-h-[297mm] bg-white text-black shadow-lg px-[18mm] py-[15mm] relative text-[11pt] leading-[2.0]"
            style={{
              fontFamily: "'Khmer OS Siemreap', 'Siemreap', serif",
            }}
          >
            {/* Top Motto */}
            <div
              className="text-center leading-[1.85]"
              style={{ fontFamily: "'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif" }}
            >
              <div className="text-[12pt]">ព្រះរាជាណាចក្រកម្ពុជា</div>
              <div className="text-[11pt]">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
            </div>

            {/* Org Info & 4x6 Photo Box */}
            <div className="flex justify-between items-start mt-1.5">
              <div className="text-[11pt] leading-[1.85] w-[65%]">
                <div>រដ្ឋបាល{orgInfo.district || 'ស្រុក វ៉ារិន'}</div>
                <div>{form.schoolName || orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}</div>
              </div>

              <div className="relative">
                <div
                  onClick={() => !exportMode && photoInputRef.current?.click()}
                  title="ចុចដើម្បីជ្រើសរើសរូបថតសិស្ស ៤ x ៦"
                  className="w-[30mm] h-[38mm] border border-black flex flex-col justify-center items-center text-center text-[10pt] cursor-pointer overflow-hidden bg-[#fafafa] hover:bg-blue-50 transition"
                >
                  {form.photo ? (
                    <img
                      src={form.photo}
                      alt="រូបថតសិស្ស"
                      className="w-full h-full object-cover block"
                    />
                  ) : (
                    <div className="leading-[1.45]">
                      <div>រូបថត</div>
                      <div>៤ x ៦</div>
                      {!exportMode && (
                        <div className="text-[9px] text-slate-500 mt-1 flex items-center justify-center gap-0.5">
                          <Camera className="w-3 h-3" />
                          <span>(ចុចបញ្ចូល)</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {form.photo && !exportMode && (
                  <button
                    type="button"
                    onClick={() => updateField('photo', '')}
                    aria-label="លុបរូបថត"
                    className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center shadow hover:bg-red-700"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePhotoUpload}
                />
              </div>
            </div>

            {/* Title & Tacteing Kbach Divider */}
            <div className="text-center -mt-3 mb-2.5">
              <h1
                className="text-[12pt] m-0 leading-[1.8]"
                style={{ fontFamily: "'Khmer OS Muol Light', 'Khmer OS Muol', 'Moul', serif" }}
              >
                លិខិតបញ្ជាក់ការចុះឈ្មោះចូលរៀន
              </h1>
              <div className="flex justify-center items-center my-1">
                <svg
                  width="150"
                  height="14"
                  viewBox="0 0 150 14"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path d="M5 7 Q35 7 58 7" stroke="#000" strokeWidth="1" />
                  <circle cx="62" cy="7" r="1.6" fill="#000" />
                  <path d="M75 1.5 L81 7 L75 12.5 L69 7 Z" fill="#000" />
                  <circle cx="88" cy="7" r="1.6" fill="#000" />
                  <path d="M92 7 Q115 7 145 7" stroke="#000" strokeWidth="1" />
                </svg>
              </div>
            </div>

            <div className="text-center text-[11pt] leading-[1.9] mb-2">
              <div
                className="text-[11pt]"
                style={{ fontFamily: "'Khmer OS Muol Light', 'Khmer OS Muol', 'Moul', serif" }}
              >
                នាយក {form.schoolName || orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ'}
              </div>
              <div>សូមបញ្ជាក់ថា៖</div>
            </div>

            {/* Row 1: Student Name & Gender */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>សិស្សឈ្មោះ៖</span>
              {renderInlineField('studentName', 'នាមត្រកូល និងនាមខ្លួន', 'flex-[1.5] min-w-[180px]')}
              <span>ភេទ៖</span>
              <span className="inline-flex w-[95px] shrink-0">
                {exportMode ? (
                  <span className="w-full min-h-[26px] border-b border-dotted border-black px-1 text-center text-black leading-[1.85]">
                    {form.gender || '\u00A0'}
                  </span>
                ) : (
                  <select
                    value={form.gender}
                    onChange={(e) => updateField('gender', e.target.value)}
                    className="w-full h-[28px] px-1 text-[11pt] text-[#00008b] bg-blue-50/55 focus:bg-blue-100/80 border-0 border-b border-dotted border-black focus:border-b-2 focus:border-blue-700 outline-none rounded-t-[2px]"
                  >
                    <option value=""></option>
                    <option value="ប្រុស">ប្រុស</option>
                    <option value="ស្រី">ស្រី</option>
                  </select>
                )}
              </span>
            </div>

            {/* Row 2: DOB */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ថ្ងៃខែឆ្នាំកំណើត៖ ថ្ងៃទី</span>
              {renderInlineField('dobDay', 'ថ្ងៃ', 'w-[55px] shrink-0', true)}
              <span>ខែ</span>
              {renderInlineField('dobMonth', 'ខែ', 'w-[155px] shrink-0', true)}
              <span>ឆ្នាំ</span>
              {renderInlineField('dobYear', 'ឆ្នាំ', 'w-[95px] shrink-0', true)}
            </div>

            {/* Row 3: Birth Place */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ទីលំនៅ &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;៖ ភូមិ</span>
              {renderInlineField('pobVillage', '', 'flex-1 min-w-[75px]', true)}
              <span>ឃុំ/សង្កាត់</span>
              {renderInlineField('pobCommune', '', 'flex-1 min-w-[75px]', true)}
              <span>ក្រុង/ស្រុក/ខណ្ឌ</span>
              {renderInlineField('pobDistrict', '', 'flex-1 min-w-[75px]', true)}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5 pl-[65px]">
              <span>រាជធានី/ខេត្ត</span>
              {renderInlineField('pobProvince', '', 'w-[155px] shrink-0', true)}
              <span>។</span>
            </div>

            {/* Row 4: Father */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ឪពុកឈ្មោះ៖</span>
              {renderInlineField('fatherName', '', 'flex-[1.5] min-w-[180px]')}
              <span>មុខរបរ</span>
              {renderInlineField('fatherJob', '', 'flex-1 min-w-[90px]')}
            </div>

            {/* Row 5: Mother */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ម្តាយឈ្មោះ៖</span>
              {renderInlineField('motherName', '', 'flex-[1.5] min-w-[180px]')}
              <span>មុខរបរ</span>
              {renderInlineField('motherJob', '', 'flex-1 min-w-[90px]')}
            </div>

            {/* Row 6-7: Current Address */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ទីលំនៅបច្ចុប្បន្ន៖ ភូមិ</span>
              {renderInlineField('curVillage', '', 'flex-1 min-w-[75px]', true)}
              <span>ឃុំ/សង្កាត់</span>
              {renderInlineField('curCommune', '', 'flex-1 min-w-[75px]', true)}
              {!exportMode && (
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  title="ចម្លងទីលំនៅកំណើតដូចខាងលើ"
                  className="inline-flex items-center gap-1 text-[11px] bg-sky-100 hover:bg-sky-200 text-sky-800 border border-sky-200 rounded px-1.5 py-0.5 leading-tight"
                >
                  <Copy className="w-3 h-3" />
                  <span>ដូចខាងលើ</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ក្រុង/ស្រុក/ខណ្ឌ</span>
              {renderInlineField('curDistrict', '', 'flex-1 min-w-[95px]', true)}
              <span>រាជធានី/ខេត្ត</span>
              {renderInlineField('curProvince', '', 'flex-1 min-w-[95px]', true)}
            </div>

            {/* Row 8: Guardian */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>អ្នកអាណាព្យាបាលឈ្មោះ៖</span>
              {renderInlineField('guardianName', '', 'w-[155px] shrink-0')}
              <span>មុខរបរ</span>
              {renderInlineField('guardianJob', '', 'w-[95px] shrink-0')}
              <span>ត្រូវជា</span>
              {renderInlineField('guardianRelation', '', 'w-[95px] shrink-0', true)}
            </div>

            {/* Row 9: Grade & School */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>ពិតជាសិស្សរៀនថ្នាក់ទី</span>
              {renderInlineField('grade', '១២', 'w-[55px] shrink-0', true)}
              <span>(</span>
              {renderInlineField('gradeSection', 'A', 'w-[55px] shrink-0', true)}
              <span>)</span>
              <span>នៃ</span>
              {renderInlineField('schoolName', orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ', 'flex-1 min-w-[140px]')}
            </div>

            {/* Row 10: Academic Year & Poor Card Checkbox */}
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 mb-0.5">
              <span>
                ក្នុងឆ្នាំសិក្សា{form.academicYear || DEFAULT_ACADEMIC_YEAR} បានចុះឈ្មោះចូលរៀនពិតប្រាកដមែន ដែលមាន៖
              </span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                {exportMode ? (
                  <span className="text-[13pt] leading-none">{form.hasPoorCard ? '☑' : '☐'}</span>
                ) : (
                  <input
                    type="checkbox"
                    checked={Boolean(form.hasPoorCard)}
                    onChange={(e) => updateField('hasPoorCard', e.target.checked)}
                    className="w-[15px] h-[15px] accent-black cursor-pointer"
                  />
                )}
                <span>
                  បណ្ណសមធម៌ក្រីក្រ
                  {form.poorCardRaw ? ` (${form.poorCardRaw})` : ''}
                </span>
              </label>
            </div>

            {/* Closing Sentence */}
            <div className="indent-[45px] mt-2.5 mb-3 text-justify">
              លិខិតបញ្ជាក់នេះ ផ្តល់ជូនសាមីខ្លួនយកទៅប្រើប្រាស់ផ្លូវការ តាមដែលអាចប្រើបាន។
            </div>

            {/* Signature Block (Editable Lunar & Solar dates) */}
            <div className="flex justify-end mt-2 mb-5">
              <div className="text-center w-[64%] text-[11pt] leading-[1.9]">
                <div>
                  {exportMode ? (
                    <span>{form.lunarDate || DEFAULT_LUNAR_DATE}</span>
                  ) : (
                    <input
                      type="text"
                      value={form.lunarDate || DEFAULT_LUNAR_DATE}
                      onChange={(e) => updateField('lunarDate', e.target.value)}
                      className="w-full text-center text-[11pt] text-black bg-transparent hover:bg-blue-50/60 focus:bg-blue-50 outline-none rounded px-1"
                    />
                  )}
                </div>
                <div>
                  {exportMode ? (
                    <span>{form.solarDate || DEFAULT_SOLAR_DATE}</span>
                  ) : (
                    <input
                      type="text"
                      value={form.solarDate || DEFAULT_SOLAR_DATE}
                      onChange={(e) => updateField('solarDate', e.target.value)}
                      className="w-full text-center text-[11pt] text-black bg-transparent hover:bg-blue-50/60 focus:bg-blue-50 outline-none rounded px-1"
                    />
                  )}
                </div>
                <div
                  className="text-[11pt] mt-1 mb-[58px]"
                  style={{ fontFamily: "'Khmer OS Muol Light', 'Khmer OS Muol', 'Moul', serif" }}
                >
                  នាយកសាលា
                </div>
              </div>
            </div>

            {/* Notes Section */}
            <div className="mt-4 text-[10pt] leading-[1.85]">
              <div className="font-bold underline mb-0.5">កំណត់សម្គាល់</div>
              <ul className="list-none p-0 m-0">
                <li className="pl-3.5 relative before:content-['-'] before:absolute before:left-0">
                  លិខិតនេះប្រើបាន ល្គឹកណា គ្មានការកោសលុប
                </li>
                <li className="pl-3.5 relative before:content-['-'] before:absolute before:left-0">
                  លិខិតនេះ ពុំចេញជូនជាលើកទី២ទេ
                </li>
                <li className="pl-3.5 relative before:content-['-'] before:absolute before:left-0">
                  សាមីជនអាចថតចម្លងតាមច្បាប់ដើម សម្រាប់ប្រើប្រាស់ផ្ទាល់ខ្លួន។
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
      </div>
      )}
        </>
      )}

      {/* MJJ Fund Recipient Quick-Edit Modal */}
      {fundEditStu && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Banknote className="w-5 h-5 text-emerald-700" />
                <h3 className="font-bold text-slate-900 text-sm">
                  កត់ត្រាថវិកា មជជ៖ {fundEditStu.studentName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFundEditStu(null)}
                aria-label="បិទ"
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMjjFund} className="p-5 space-y-3 text-xs">
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer font-bold text-emerald-950">
                <input
                  type="checkbox"
                  checked={fundReceivedDraft}
                  onChange={(e) => setFundReceivedDraft(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>សិស្សបានទទួលថវិកាអាហារូបករណ៍ មជជ រួចហើយ</span>
              </label>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  ចំនួនទឹកប្រាក់ (រៀល ឬ ដុល្លារ)
                </label>
                <input
                  type="text"
                  value={fundAmountDraft}
                  onChange={(e) => setFundAmountDraft(e.target.value)}
                  placeholder="ឧ. ១២០,០០០ រៀល ឬ 30$"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ដំណាក់កាល / លើកទី
                  </label>
                  <input
                    type="text"
                    value={fundRoundDraft}
                    onChange={(e) => setFundRoundDraft(e.target.value)}
                    placeholder="ឧ. លើកទី ១"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ថ្ងៃទទួលថវិកា
                  </label>
                  <input
                    type="date"
                    value={fundDateDraft}
                    onChange={(e) => setFundDateDraft(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  កំណត់សម្គាល់ផ្សេងៗ
                </label>
                <input
                  type="text"
                  value={fundNoteDraft}
                  onChange={(e) => setFundNoteDraft(e.target.value)}
                  placeholder="ឧ. ឪពុកម្ដាយមកទទួលជំនួស..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFundEditStu(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  disabled={savingFund}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-60"
                >
                  {savingFund ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកថវិកា'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
