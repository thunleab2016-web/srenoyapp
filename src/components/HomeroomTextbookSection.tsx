import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookCheck,
  BookOpen,
  Check,
  CheckCircle2,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  HomeroomTextbookCondition,
  HomeroomTextbookRow,
  HomeroomTextbookSheet,
  HomeroomTextbookStatus,
  LibraryClassLoan,
  OrgInfo,
  StudentRecord,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportAoAToExcel } from '../utils/export';
import { confirmClearModuleAfterExport } from '../utils/exportClear';
import { getKhmerFormattedDates, getTodayYMDLocal, isFemStr, isLeadershipOrAdmin, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';

interface HomeroomTextbookSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
}

interface TextbookClassSummary {
  className: string;
  studentCount: number;
  totalBorrowed: number;
  totalReturned: number;
  updatedAt?: string;
  updatedBy?: string;
}

const DEFAULT_CORE_SUBJECTS = [
  'ភាសាខ្មែរ',
  'គណិតវិទ្យា',
  'រូបវិទ្យា',
  'គីមីវិទ្យា',
  'ជីវវិទ្យា',
  'ផែនដីវិទ្យា',
  'ប្រវត្តិវិទ្យា',
  'ភូមិវិទ្យា',
  'សីលធម៌-ពលរដ្ឋ',
  'អង់គ្លេស',
];

const SHORT_SUBJECT_LABELS: Record<string, string> = {
  ភាសាខ្មែរ: 'ខ្មែរ',
  គណិតវិទ្យា: 'គណិត',
  រូបវិទ្យា: 'រូប',
  គីមីវិទ្យា: 'គីមី',
  ជីវវិទ្យា: 'ជីវៈ',
  ផែនដីវិទ្យា: 'ផែនដី',
  ប្រវត្តិវិទ្យា: 'ប្រវត្តិ',
  ភូមិវិទ្យា: 'ភូមិ',
  'សីលធម៌-ពលរដ្ឋ': 'ពលរដ្ឋ',
  អង់គ្លេស: 'អង់គ្លេស',
  ភាសាអង់គ្លេស: 'អង់គ្លេស',
  ព័ត៌មានវិទ្យា: 'ICT',
  សេដ្ឋកិច្ច: 'សេដ្ឋកិច្ច',
};

const CONDITION_OPTIONS: Array<{ value: HomeroomTextbookCondition; label: string }> = [
  { value: '', label: '-' },
  { value: 'ល្អ', label: 'ល្អ' },
  { value: 'មធ្យម', label: 'មធ្យម' },
  { value: 'រហែក/ចាស់', label: 'រហែក/ចាស់' },
  { value: 'បាត់', label: 'បាត់' },
];

const STATUS_OPTIONS: HomeroomTextbookStatus[] = [
  'កំពុងខ្ចី',
  'បានសងគ្រប់',
  'សងមិនទាន់គ្រប់',
  'ខូចខាត/បាត់',
];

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

function getShortSubjectLabel(name: string): string {
  const clean = name.trim();
  if (SHORT_SUBJECT_LABELS[clean]) return SHORT_SUBJECT_LABELS[clean];
  return clean.length > 8 ? `${clean.slice(0, 7)}…` : clean;
}

function sumSubjectCounts(counts: Record<string, number>, subjectColumns: string[]): number {
  let total = 0;
  for (const sub of subjectColumns) {
    const val = Number(counts[sub] || 0);
    if (val > 0) total += val;
  }
  return total;
}

function computeStatusFromRow(row: HomeroomTextbookRow): HomeroomTextbookStatus {
  const borrowed = Math.max(0, Number(row.borrowedQty) || 0);
  const returned = Math.max(0, Number(row.returnedQty) || 0);
  if (row.conditionReturn === 'បាត់' || row.conditionBorrow === 'បាត់') {
    return 'ខូចខាត/បាត់';
  }
  if (borrowed > 0 && returned >= borrowed) {
    return 'បានសងគ្រប់';
  }
  if (borrowed > 0 && returned > 0 && returned < borrowed) {
    return 'សងមិនទាន់គ្រប់';
  }
  return 'កំពុងខ្ចី';
}

function createEmptyRow(idx: number, defaultBorrowDate: string): HomeroomTextbookRow {
  return {
    id: `HTB-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    studentId: '',
    studentName: '',
    gender: '',
    borrowDate: defaultBorrowDate,
    subjectCounts: {},
    bookCodes: '',
    borrowedQty: '0',
    conditionBorrow: 'ល្អ',
    returnDate: '',
    returnedQty: '0',
    conditionReturn: '',
    status: 'កំពុងខ្ចី',
    borrowerSign: '',
    note: '',
  };
}

function createInitialSheet(
  className: string,
  principalName: string,
  librarianName: string,
  teacherName: string,
  classStudents: StudentRecord[]
): HomeroomTextbookSheet {
  const today = getTodayYMDLocal();
  const rows: HomeroomTextbookRow[] =
    classStudents.length > 0
      ? classStudents.map((stu, idx) => ({
          id: `HTB-${stu.id || idx}-${Date.now()}`,
          studentId: stu.studentId || '',
          studentName: stu.studentName || '',
          gender: stu.gender || '',
          borrowDate: today,
          subjectCounts: {},
          bookCodes: '',
          borrowedQty: '0',
          conditionBorrow: 'ល្អ',
          returnDate: '',
          returnedQty: '0',
          conditionReturn: '',
          status: 'កំពុងខ្ចី',
          borrowerSign: '',
          note: '',
        }))
      : Array.from({ length: 5 }, (_, idx) => createEmptyRow(idx + 1, today));

  return {
    className,
    docNumber: '',
    subjectColumns: [...DEFAULT_CORE_SUBJECTS],
    defaultBorrowDate: today,
    defaultReturnDueDate: '',
    principalName,
    librarianName,
    teacherName,
    signDay: '',
    signMonth: '',
    signYear: String(new Date().getFullYear()),
    rows,
  };
}

async function printHtmlViaIframe(htmlDoc: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '297mm';
  iframe.style.height = '210mm';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument || win?.document;
  if (!doc || !win) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(htmlDoc);
  doc.close();
  await new Promise((r) => setTimeout(r, 220));
  win.focus();
  win.print();
  setTimeout(() => {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
  }, 4000);
}

export function HomeroomTextbookSection({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  selectedClass,
  onChangeClass,
}: HomeroomTextbookSectionProps) {
  const { notify, confirmAction } = useUi();
  const isLeader = isLeadershipOrAdmin(user);
  const printAreaRef = useRef<HTMLDivElement | null>(null);

  const activeClass = useMemo(() => {
    if (selectedClass && selectedClass !== 'ALL' && classes.includes(selectedClass)) {
      return selectedClass;
    }
    return classes[0] || '';
  }, [selectedClass, classes]);

  const classStudents = useMemo(() => {
    if (!activeClass) return [];
    const normCls = activeClass.trim().toUpperCase();
    return students
      .filter((s) => (s.className || '').trim().toUpperCase() === normCls)
      .filter((s) => {
        const st = String(s.profile?.studentStatus || '').replace(/\s+/g, '');
        return !st.includes('បោះបង់') && !st.includes('ផ្ទេរចេញ');
      });
  }, [students, activeClass]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | HomeroomTextbookStatus>('ALL');
  const [summaries, setSummaries] = useState<TextbookClassSummary[]>([]);
  const [libraryLoans, setLibraryLoans] = useState<LibraryClassLoan[]>([]);
  const [subjectConfigOpen, setSubjectConfigOpen] = useState(false);
  const [newSubjectInput, setNewSubjectInput] = useState('');

  const [sheet, setSheet] = useState<HomeroomTextbookSheet>(() =>
    createInitialSheet(activeClass, '', '', user.nameKh, classStudents)
  );

  const classStudentsRef = useRef(classStudents);
  classStudentsRef.current = classStudents;

  const loadClassTextbooks = useCallback(
    async (cls: string) => {
      if (!cls) {
        setSheet(createInitialSheet('', '', '', user.nameKh, []));
        setDirty(false);
        return;
      }
      setLoading(true);
      try {
        const res = await apiGet<{
          success: boolean;
          sheet: HomeroomTextbookSheet | null;
          summaries?: TextbookClassSummary[];
          libraryClassLoans?: LibraryClassLoan[];
          defaultPrincipalName?: string;
          defaultLibrarianName?: string;
          defaultTeacherName?: string;
        }>(`/api/homeroom/textbooks?className=${encodeURIComponent(cls)}`);
        if (res.success) {
          setSummaries(Array.isArray(res.summaries) ? res.summaries : []);
          setLibraryLoans(Array.isArray(res.libraryClassLoans) ? res.libraryClassLoans : []);
          const fallbackPrincipal = res.defaultPrincipalName || '';
          const fallbackLibrarian = res.defaultLibrarianName || '';
          const fallbackTeacher = res.defaultTeacherName || user.nameKh || '';
          const currentRoster = classStudentsRef.current;

          if (res.sheet) {
            const cols =
              Array.isArray(res.sheet.subjectColumns) && res.sheet.subjectColumns.length > 0
                ? res.sheet.subjectColumns
                : [...DEFAULT_CORE_SUBJECTS];
            const existingRows =
              Array.isArray(res.sheet.rows) && res.sheet.rows.length > 0
                ? res.sheet.rows
                : createInitialSheet(
                    cls,
                    fallbackPrincipal,
                    fallbackLibrarian,
                    fallbackTeacher,
                    currentRoster
                  ).rows;
            setSheet({
              ...res.sheet,
              className: cls,
              subjectColumns: cols,
              defaultBorrowDate: res.sheet.defaultBorrowDate || getTodayYMDLocal(),
              principalName: res.sheet.principalName || fallbackPrincipal,
              librarianName: res.sheet.librarianName || fallbackLibrarian,
              teacherName: res.sheet.teacherName || fallbackTeacher,
              signYear: res.sheet.signYear || String(new Date().getFullYear()),
              rows: existingRows,
            });
          } else {
            setSheet(
              createInitialSheet(
                cls,
                fallbackPrincipal,
                fallbackLibrarian,
                fallbackTeacher,
                currentRoster
              )
            );
          }
          setDirty(false);
        }
      } catch (err: any) {
        notify(err?.message || 'មិនអាចទាញទិន្នន័យបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលបានទេ!', 'error');
      } finally {
        setLoading(false);
      }
    },
    [notify, user.nameKh]
  );

  useEffect(() => {
    void loadClassTextbooks(activeClass);
  }, [activeClass, academicYear, loadClassTextbooks]);

  const updateMeta = <K extends keyof HomeroomTextbookSheet>(
    field: K,
    value: HomeroomTextbookSheet[K]
  ) => {
    setSheet((prev) => ({ ...prev, [field]: value }));
    setDirty(true);
  };

  const updateRowField = <K extends keyof HomeroomTextbookRow>(
    rowId: string,
    field: K,
    value: HomeroomTextbookRow[K]
  ) => {
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const next: HomeroomTextbookRow = { ...r, [field]: value };
        if (
          field === 'borrowedQty' ||
          field === 'returnedQty' ||
          field === 'conditionReturn' ||
          field === 'conditionBorrow'
        ) {
          next.status = computeStatusFromRow(next);
        }
        return next;
      }),
    }));
    setDirty(true);
  };

  const handleToggleSubjectCell = (rowId: string, subject: string) => {
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const cur = Number(r.subjectCounts?.[subject] || 0);
        const nextCounts = { ...(r.subjectCounts || {}) };
        if (cur > 0) {
          delete nextCounts[subject];
        } else {
          nextCounts[subject] = 1;
        }
        const newBorrowed = sumSubjectCounts(nextCounts, prev.subjectColumns);
        const nextRow: HomeroomTextbookRow = {
          ...r,
          subjectCounts: nextCounts,
          borrowedQty: String(newBorrowed),
          borrowDate: r.borrowDate || prev.defaultBorrowDate || getTodayYMDLocal(),
        };
        nextRow.status = computeStatusFromRow(nextRow);
        return nextRow;
      }),
    }));
    setDirty(true);
  };

  const handleSyncStudentsFromRoster = () => {
    if (!activeClass) return;
    if (classStudents.length === 0) {
      notify(`មិនទាន់មានបញ្ជីសិស្សក្នុងថ្នាក់ទី ${activeClass} ទេ!`, 'warning');
      return;
    }
    const today = sheet.defaultBorrowDate || getTodayYMDLocal();
    let added = 0;
    setSheet((prev) => {
      const existingNonEmpty = prev.rows.filter(
        (r) => r.studentName.trim() || r.studentId.trim()
      );
      const existingById = new Set(
        existingNonEmpty.map((r) => r.studentId.trim().toUpperCase()).filter(Boolean)
      );
      const existingByName = new Set(
        existingNonEmpty.map((r) => r.studentName.trim()).filter(Boolean)
      );

      const additions: HomeroomTextbookRow[] = [];
      classStudents.forEach((stu, idx) => {
        const sid = (stu.studentId || '').trim().toUpperCase();
        const sname = (stu.studentName || '').trim();
        if ((sid && existingById.has(sid)) || (sname && existingByName.has(sname))) {
          return;
        }
        added++;
        additions.push({
          id: `HTB-${stu.id || idx}-${Date.now()}`,
          studentId: stu.studentId || '',
          studentName: stu.studentName || '',
          gender: stu.gender || '',
          borrowDate: today,
          subjectCounts: {},
          bookCodes: '',
          borrowedQty: '0',
          conditionBorrow: 'ល្អ',
          returnDate: '',
          returnedQty: '0',
          conditionReturn: '',
          status: 'កំពុងខ្ចី',
          borrowerSign: '',
          note: '',
        });
      });

      const merged = [...existingNonEmpty, ...additions];
      return {
        ...prev,
        rows: merged.length > 0 ? merged : [createEmptyRow(1, today)],
      };
    });
    setDirty(true);
    if (added > 0) {
      notify(`បានទាញបន្ថែមសិស្សថ្មីចំនួន ${toKhmerNum(added)} នាក់ចូលបញ្ជី!`, 'success');
    } else {
      notify('សិស្សទាំងអស់ក្នុងថ្នាក់មានក្នុងបញ្ជីរួចហើយ!', 'info');
    }
  };

  const handleAssignAllSubjectsToClass = async () => {
    if (sheet.subjectColumns.length === 0) {
      notify('សូមកំណត់មុខវិជ្ជាសៀវភៅសិក្សាគោលយ៉ាងតិច ១ មុខវិជ្ជា!', 'warning');
      return;
    }
    const ok = await confirmAction(
      `បំពេញខ្ចីសៀវភៅសិក្សាគោលទាំង ${toKhmerNum(sheet.subjectColumns.length)} មុខវិជ្ជា ជូនសិស្សទាំងអស់ក្នុងថ្នាក់ទី ${activeClass}?`,
      'ចែកសៀវភៅរួមទាំងថ្នាក់',
      false
    );
    if (!ok) return;

    const bDate = sheet.defaultBorrowDate || getTodayYMDLocal();
    setSheet((prev) => {
      const fullCounts: Record<string, number> = {};
      prev.subjectColumns.forEach((s) => {
        fullCounts[s] = 1;
      });
      const qtyStr = String(prev.subjectColumns.length);
      return {
        ...prev,
        rows: prev.rows.map((r) => {
          if (!r.studentName.trim()) return r;
          const nextRow: HomeroomTextbookRow = {
            ...r,
            borrowDate: r.borrowDate || bDate,
            subjectCounts: { ...fullCounts },
            borrowedQty: qtyStr,
            conditionBorrow: r.conditionBorrow || 'ល្អ',
          };
          nextRow.status = computeStatusFromRow(nextRow);
          return nextRow;
        }),
      };
    });
    setDirty(true);
    notify('បានកំណត់ខ្ចីសៀវភៅគ្រប់មុខវិជ្ជាជូនសិស្សទាំងអស់រួចរាល់!', 'success');
  };

  const handleMarkRowReturned = (rowId: string) => {
    const today = getTodayYMDLocal();
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== rowId) return r;
        const bQty = Number(r.borrowedQty) || sumSubjectCounts(r.subjectCounts || {}, prev.subjectColumns);
        return {
          ...r,
          borrowedQty: String(bQty),
          returnDate: r.returnDate || today,
          returnedQty: String(bQty),
          conditionReturn: r.conditionReturn || 'ល្អ',
          status: bQty > 0 ? 'បានសងគ្រប់' : r.status,
        };
      }),
    }));
    setDirty(true);
  };

  const handleMarkAllReturned = async () => {
    const ok = await confirmAction(
      `កត់ត្រាថាសិស្សក្នុងថ្នាក់ទី ${activeClass} បានសងសៀវភៅសិក្សាគោលគ្រប់ចំនួនទាំងអស់នៅថ្ងៃនេះ?`,
      'កត់ត្រាសងគ្រប់ទាំងអស់',
      false
    );
    if (!ok) return;

    const today = getTodayYMDLocal();
    setSheet((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        const bQty = Number(r.borrowedQty) || 0;
        if (!r.studentName.trim() || bQty <= 0) return r;
        return {
          ...r,
          returnDate: r.returnDate || today,
          returnedQty: String(bQty),
          conditionReturn: r.conditionReturn || 'ល្អ',
          status: 'បានសងគ្រប់',
        };
      }),
    }));
    setDirty(true);
    notify('បានកត់ត្រាសងគ្រប់ទាំងអស់រួចរាល់ — សូមចុច «រក្សាទុក»!', 'success');
  };

  const handleImportSubjectsFromLibrary = () => {
    if (libraryLoans.length === 0) return;
    const titles = Array.from(
      new Set(
        libraryLoans
          .flatMap((l) => (l.items || []).map((it) => String(it.title || '').trim()))
          .filter(Boolean)
      )
    );
    if (titles.length === 0) return;
    setSheet((prev) => {
      const merged = Array.from(new Set([...prev.subjectColumns, ...titles])).slice(0, 20);
      return { ...prev, subjectColumns: merged };
    });
    setDirty(true);
    notify(`បានបន្ថែមមុខវិជ្ជាពីបណ្ណាល័យចំនួន ${toKhmerNum(titles.length)} មុខវិជ្ជា!`, 'success');
  };

  const handleAddSubjectColumn = () => {
    const clean = newSubjectInput.trim();
    if (!clean) return;
    if (sheet.subjectColumns.includes(clean)) {
      notify('មុខវិជ្ជានេះមានរួចហើយ!', 'warning');
      return;
    }
    if (sheet.subjectColumns.length >= 16) {
      notify('អាចបន្ថែមមុខវិជ្ជាបានអតិបរមា ១៦ មុខវិជ្ជា ដើម្បីងាយស្រួលបោះពុម្ព A4!', 'warning');
      return;
    }
    setSheet((prev) => ({
      ...prev,
      subjectColumns: [...prev.subjectColumns, clean],
    }));
    setNewSubjectInput('');
    setDirty(true);
  };

  const handleRemoveSubjectColumn = (sub: string) => {
    if (sheet.subjectColumns.length <= 1) {
      notify('ត្រូវរក្សាយ៉ាងតិច ១ មុខវិជ្ជា!', 'warning');
      return;
    }
    setSheet((prev) => {
      const nextCols = prev.subjectColumns.filter((c) => c !== sub);
      return {
        ...prev,
        subjectColumns: nextCols,
        rows: prev.rows.map((r) => {
          const nextCounts = { ...(r.subjectCounts || {}) };
          delete nextCounts[sub];
          const newBorrowed = sumSubjectCounts(nextCounts, nextCols);
          const nextRow = {
            ...r,
            subjectCounts: nextCounts,
            borrowedQty: String(newBorrowed),
          };
          nextRow.status = computeStatusFromRow(nextRow);
          return nextRow;
        }),
      };
    });
    setDirty(true);
  };

  const handleAddRow = () => {
    setSheet((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        createEmptyRow(prev.rows.length + 1, prev.defaultBorrowDate || getTodayYMDLocal()),
      ],
    }));
    setDirty(true);
  };

  const handleDeleteRow = async (row: HomeroomTextbookRow, idx: number) => {
    if (row.studentName.trim() || Number(row.borrowedQty) > 0) {
      const ok = await confirmAction(
        `តើអ្នកពិតជាចង់លុបឈ្មោះទី ${toKhmerNum(idx + 1)} (${row.studentName || 'ទទេ'}) ចេញពីបញ្ជីមែនទេ?`,
        'លុបជួរសិស្ស',
        true
      );
      if (!ok) return;
    }
    setSheet((prev) => {
      const filtered = prev.rows.filter((r) => r.id !== row.id);
      return {
        ...prev,
        rows:
          filtered.length > 0
            ? filtered
            : [createEmptyRow(1, prev.defaultBorrowDate || getTodayYMDLocal())],
      };
    });
    setDirty(true);
  };

  const totals = useMemo(() => {
    const subjectTotals: Record<string, number> = {};
    sheet.subjectColumns.forEach((s) => {
      subjectTotals[s] = 0;
    });
    let activeStudents = 0;
    let femaleStudents = 0;
    let totalBorrowed = 0;
    let totalReturned = 0;
    let returnedFullCount = 0;
    let unreturnedCount = 0;

    sheet.rows.forEach((r) => {
      if (r.studentName.trim()) {
        activeStudents++;
        if (isFemStr(r.gender)) femaleStudents++;
      }
      sheet.subjectColumns.forEach((sub) => {
        subjectTotals[sub] += Number(r.subjectCounts?.[sub] || 0);
      });
      const b = Number(r.borrowedQty) || 0;
      const ret = Number(r.returnedQty) || 0;
      totalBorrowed += b;
      totalReturned += ret;
      if (b > 0) {
        if (r.status === 'បានសងគ្រប់' || ret >= b) returnedFullCount++;
        else unreturnedCount++;
      }
    });

    return {
      subjectTotals,
      activeStudents,
      femaleStudents,
      totalBorrowed,
      totalReturned,
      outstanding: Math.max(0, totalBorrowed - totalReturned),
      returnedFullCount,
      unreturnedCount,
    };
  }, [sheet.rows, sheet.subjectColumns]);

  const visibleRows = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return sheet.rows
      .map((row, idx) => ({ row, idx }))
      .filter(({ row }) => {
        if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
        if (!q) return true;
        return [
          row.studentId,
          row.studentName,
          row.bookCodes,
          row.borrowDate,
          row.returnDate,
          row.status,
          row.note,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
  }, [sheet.rows, searchQ, statusFilter]);

  const saveSheetToServer = async (): Promise<boolean> => {
    if (!activeClass) {
      notify('សូមជ្រើសរើសថ្នាក់ទីជាមុនសិន!', 'warning');
      return false;
    }
    setSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        sheet?: HomeroomTextbookSheet;
        message?: string;
      }>('/api/homeroom/textbooks/save', {
        className: activeClass,
        isAdmin: user.isAdmin,
        isLeader,
        userName: user.nameKh,
        sheet,
      });
      if (res.success) {
        if (res.sheet) setSheet(res.sheet);
        setDirty(false);
        setSummaries((prev) => {
          const nextSummary: TextbookClassSummary = {
            className: activeClass,
            studentCount: totals.activeStudents,
            totalBorrowed: totals.totalBorrowed,
            totalReturned: totals.totalReturned,
            updatedAt: res.sheet?.updatedAt || '',
            updatedBy: user.nameKh,
          };
          const idx = prev.findIndex((s) => s.className.toUpperCase() === activeClass.toUpperCase());
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = nextSummary;
            return copy;
          }
          return [...prev, nextSummary];
        });
        notify(res.message || 'បានរក្សាទុកបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលជោគជ័យ!', 'success');
        return true;
      }
      notify(res.message || 'មិនអាចរក្សាទុកបានទេ!', 'error');
      return false;
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    const provClean = (orgInfo.province || 'ខេត្តសៀមរាប').trim();
    const distClean = (orgInfo.district || 'ស្រុកវ៉ារិន').trim();
    const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
    const parentOrg = (orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា').trim();
    const subCols = sheet.subjectColumns;
    const totalCols = 4 + subCols.length + 7;

    const headerRow = [
      'ល.រ',
      'អត្តលេខ',
      'គោត្តនាម និងនាម',
      'ភេទ',
      ...subCols,
      'ចំនួនខ្ចីសរុប',
      'ថ្ងៃខែឆ្នាំខ្ចី',
      'ស្ថានភាពពេលខ្ចី',
      'ចំនួនបានសង',
      'ថ្ងៃខែឆ្នាំសង',
      'ស្ថានភាពពេលសង',
      'ស្ថានភាព / សម្គាល់',
    ];

    const bodyRows = sheet.rows.map((r, i) => [
      toKhmerNum(i + 1),
      r.studentId,
      r.studentName,
      r.gender,
      ...subCols.map((sub) => (r.subjectCounts?.[sub] ? r.subjectCounts[sub] : '')),
      Number(r.borrowedQty) || 0,
      r.borrowDate,
      r.conditionBorrow || 'ល្អ',
      Number(r.returnedQty) || 0,
      r.returnDate,
      r.conditionReturn || '',
      [r.status, r.note].filter(Boolean).join(' · '),
    ]);

    const footerRow = [
      'សរុបរួម',
      '',
      `${toKhmerNum(totals.activeStudents)} នាក់ (ស្រី ${toKhmerNum(totals.femaleStudents)})`,
      '',
      ...subCols.map((sub) => totals.subjectTotals[sub] || 0),
      totals.totalBorrowed,
      '',
      '',
      totals.totalReturned,
      '',
      '',
      `ជំពាក់៖ ${totals.outstanding} ក្បាល`,
    ];

    const aoa: (string | number)[][] = [
      ['ព្រះរាជាណាចក្រកម្ពុជា'],
      ['ជាតិ សាសនា ព្រះមហាក្សត្រ'],
      [`មន្ទីរអប់រំ យុវជន និងកីឡា ${provClean} · ${parentOrg} ${distClean}`],
      [`${schoolName} — បញ្ជីខ្ចី និងសងសៀវភៅសិក្សាគោល (ថ្នាក់ទី ${activeClass} · ឆ្នាំសិក្សា ${academicYear})`],
      [`លេខឯកសារ៖ ${sheet.docNumber || '.........'}`, '', '', '', `គ្រូបន្ទុកថ្នាក់៖ ${sheet.teacherName || user.nameKh}`],
      [],
      headerRow,
      ...bodyRows,
      footerRow,
    ];

    exportAoAToExcel(
      aoa,
      `សៀវភៅសិក្សាគោល_${activeClass || 'ថ្នាក់'}`,
      `បញ្ជីខ្ចី_សង_សៀវភៅសិក្សាគោល_ថ្នាក់_${activeClass || 'class'}.xlsx`,
      {
        merges: [
          { s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } },
          { s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } },
          { s: { r: 2, c: 0 }, e: { r: 2, c: totalCols - 1 } },
          { s: { r: 3, c: 0 }, e: { r: 3, c: totalCols - 1 } },
        ],
        cols: [
          { wch: 6 },
          { wch: 12 },
          { wch: 24 },
          { wch: 7 },
          ...subCols.map(() => ({ wch: 9 })),
          { wch: 11 },
          { wch: 12 },
          { wch: 12 },
          { wch: 11 },
          { wch: 12 },
          { wch: 12 },
          { wch: 20 },
        ],
      }
    );

    void confirmClearModuleAfterExport({
      moduleKey: 'homeroom_textbooks',
      moduleLabel: 'បញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោល',
      user,
      auth: { isAdmin: user.isAdmin, canManage: isLeader || user.isAdmin },
      confirmAction,
      notify,
      onCleared: () => {
        setDirty(false);
        void loadClassTextbooks(activeClass);
      },
    });
  };

  const handlePrintOfficialA4 = async () => {
    const provClean = (orgInfo.province || 'ខេត្តសៀមរាប').trim();
    const distClean = (orgInfo.district || 'ស្រុកវ៉ារិន').trim();
    const parentOrg = (orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា').trim();
    const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const subCols = sheet.subjectColumns;

    const rowsHtml = sheet.rows
      .map((r, i) => {
        const subCells = subCols
          .map((sub) => {
            const c = Number(r.subjectCounts?.[sub] || 0);
            return `<td class="tc">${c > 0 ? (c === 1 ? '✓' : toKhmerNum(c)) : ''}</td>`;
          })
          .join('');
        return `<tr>
          <td class="tc">${toKhmerNum(i + 1)}</td>
          <td class="tc mono">${escapeHtml(r.studentId)}</td>
          <td class="name-col">${escapeHtml(r.studentName)}</td>
          <td class="tc">${escapeHtml(r.gender)}</td>
          ${subCells}
          <td class="tc bold">${Number(r.borrowedQty) ? toKhmerNum(r.borrowedQty) : '0'}</td>
          <td class="tc mono">${escapeHtml(r.borrowDate)}</td>
          <td class="tc">${escapeHtml(r.conditionBorrow || 'ល្អ')}</td>
          <td class="tc bold">${Number(r.returnedQty) ? toKhmerNum(r.returnedQty) : '0'}</td>
          <td class="tc mono">${escapeHtml(r.returnDate)}</td>
          <td class="tc">${escapeHtml(r.conditionReturn || '')}</td>
          <td class="tc">${escapeHtml(r.status)}</td>
          <td>${escapeHtml(r.borrowerSign || r.note)}</td>
        </tr>`;
      })
      .join('');

    const subFootCells = subCols
      .map((sub) => `<td class="tc">${toKhmerNum(totals.subjectTotals[sub] || 0)}</td>`)
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>បញ្ជីខ្ចី និងសងសៀវភៅសិក្សាគោល - ថ្នាក់ទី ${escapeHtml(activeClass)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet">
  <style>
    @page { size: A4 landscape; margin: 9mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; font-size: 10.5px; color: #0f172a; margin: 0; background: #fff; }
    .top-grid { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px; }
    .org-left { text-align: left; line-height: 1.55; font-size: 11px; }
    .org-left .moul { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; font-size: 11.5px; }
    .kingdom-right { text-align: center; font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; line-height: 1.7; min-width: 240px; }
    .kingdom-right .l1 { font-size: 13px; }
    .kingdom-right .l2 { font-size: 12px; }
    .doc-title { text-align: center; font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; font-size: 14.5px; margin: 6px 0 3px; }
    .doc-sub { text-align: center; font-size: 11.5px; font-weight: 700; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; table-layout: auto; font-size: 10px; font-variant-numeric: tabular-nums; }
    th, td { border: 1px solid #1e293b; padding: 4px 3.5px; vertical-align: middle; line-height: 1.35; }
    thead th { background: #e2e8f0; font-weight: 700; text-align: center; line-height: 1.3; font-size: 9.8px; }
    tbody td { height: 24px; }
    tfoot td { background: #f1f5f9; font-weight: 700; }
    .tc { text-align: center; white-space: nowrap; }
    .bold { font-weight: 700; }
    .mono { font-family: monospace; font-size: 9.5px; white-space: nowrap; }
    .name-col { white-space: nowrap; font-weight: 600; min-width: 135px; }
    .sig-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; margin-top: 14px; text-align: center; font-size: 11px; line-height: 1.65; break-inside: avoid; }
    .moul-sm { font-family: 'Khmer OS Muol Light', 'Moul', serif; font-weight: normal; font-size: 11px; }
    .sig-gap { height: 46px; }
  </style>
</head>
<body>
  <div class="top-grid">
    <div class="org-left">
      <div class="moul">មន្ទីរអប់រំ យុវជន និងកីឡា ${escapeHtml(provClean)}</div>
      <div>${escapeHtml(parentOrg)} ${escapeHtml(distClean)}</div>
      <div class="bold">${escapeHtml(schoolName)}</div>
      <div>លេខ៖ ${escapeHtml(sheet.docNumber || '................')}</div>
    </div>
    <div class="kingdom-right">
      <div class="l1">ព្រះរាជាណាចក្រកម្ពុជា</div>
      <div class="l2">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
    </div>
  </div>

  <div class="doc-title">បញ្ជីខ្ចី និងសងសៀវភៅសិក្សាគោល</div>
  <div class="doc-sub">ថ្នាក់ទី ${escapeHtml(activeClass)} · ឆ្នាំសិក្សា ${escapeHtml(academicYear)} · គ្រូបន្ទុកថ្នាក់៖ ${escapeHtml(sheet.teacherName || user.nameKh)}</div>

  <table>
    <thead>
      <tr>
        <th rowspan="2" style="width:28px;">ល.រ</th>
        <th rowspan="2" style="min-width:68px;">អត្តលេខ</th>
        <th rowspan="2" style="min-width:135px;">គោត្តនាម និងនាម</th>
        <th rowspan="2" style="width:36px;">ភេទ</th>
        <th colspan="${subCols.length}">មុខវិជ្ជាសៀវភៅសិក្សាគោលដែលបានខ្ចី</th>
        <th colspan="3">ព័ត៌មានការខ្ចី</th>
        <th colspan="3">ព័ត៌មានការសង</th>
        <th rowspan="2" style="min-width:84px;">លទ្ធផល</th>
        <th rowspan="2" style="min-width:84px;">ហត្ថលេខា / សម្គាល់</th>
      </tr>
      <tr>
        ${subCols.map((s) => `<th style="min-width:34px;">${escapeHtml(getShortSubjectLabel(s))}</th>`).join('')}
        <th style="width:36px;">សរុប</th>
        <th style="min-width:66px;">ថ្ងៃខ្ចី</th>
        <th style="min-width:56px;">ស្ថានភាព</th>
        <th style="width:40px;">បានសង</th>
        <th style="min-width:66px;">ថ្ងៃសង</th>
        <th style="min-width:56px;">ស្ថានភាព</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot>
      <tr>
        <td colspan="4" class="tc">សរុប (${toKhmerNum(totals.activeStudents)} នាក់ · ស្រី ${toKhmerNum(totals.femaleStudents)})</td>
        ${subFootCells}
        <td class="tc">${toKhmerNum(totals.totalBorrowed)}</td>
        <td colspan="2"></td>
        <td class="tc">${toKhmerNum(totals.totalReturned)}</td>
        <td colspan="2"></td>
        <td colspan="2" class="tc">នៅជំពាក់៖ ${toKhmerNum(totals.outstanding)} ក្បាល</td>
      </tr>
    </tfoot>
  </table>

  <div class="sig-grid">
    <div>
      <div class="bold">បានឃើញ និងត្រួតពិនិត្យ</div>
      <div class="moul-sm">បណ្ណារក្ស</div>
      <div class="sig-gap"></div>
      <div>${escapeHtml(sheet.librarianName || '....................................')}</div>
    </div>
    <div>
      <div class="bold">បានឃើញ និងឯកភាព</div>
      <div class="moul-sm">នាយក${escapeHtml(schoolName)}</div>
      <div class="sig-gap"></div>
      <div>${escapeHtml(sheet.principalName || '....................................')}</div>
    </div>
    <div>
      <div>${escapeHtml(dt.lunarLine)}</div>
      <div>${escapeHtml(
        sheet.signDay && sheet.signMonth
          ? `ថ្ងៃទី ${sheet.signDay} ខែ ${sheet.signMonth} ឆ្នាំ${sheet.signYear || '២០២៦'}`
          : dt.solarLine
      )}</div>
      <div class="moul-sm">គ្រូបន្ទុកថ្នាក់ទី ${escapeHtml(activeClass)}</div>
      <div class="sig-gap"></div>
      <div>${escapeHtml(sheet.teacherName || user.nameKh)}</div>
    </div>
  </div>
</body>
</html>`;
    await printHtmlViaIframe(htmlDoc);
  };

  const provClean = (orgInfo.province || 'ខេត្តសៀមរាប').trim();
  const distClean = (orgInfo.district || 'ស្រុកវ៉ារិន').trim();
  const parentOrg = (orgInfo.parentOrg || 'ការិយាល័យអប់រំ យុវជន និងកីឡា').trim();
  const schoolName = (orgInfo.orgName || 'វិទ្យាល័យ ស្រែណូយ').trim();
  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);

  if (classes.length === 0) {
    return (
      <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center space-y-2">
        <BookOpen className="w-10 h-10 text-slate-400 mx-auto" />
        <h3 className="font-bold text-slate-800 dark:text-slate-100 text-sm">
          មិនទាន់មានថ្នាក់បន្ទុកសម្រាប់កត់ត្រាបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលទេ
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          សូមទាក់ទង Admin ដើម្បីកំណត់ថ្នាក់បន្ទុក (ជួរឈរ P ក្នុង INFOR) ជាមុនសិន។
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                ជ្រើសរើសថ្នាក់ទី៖
              </label>
              <select
                value={activeClass}
                onChange={(e) => onChangeClass(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-slate-100"
              >
                {classes.map((c) => {
                  const sum = summaries.find((s) => s.className.toUpperCase() === c.toUpperCase());
                  return (
                    <option key={c} value={c}>
                      ថ្នាក់ទី {c} {sum && sum.totalBorrowed > 0 ? `(${toKhmerNum(sum.totalBorrowed)} ក្បាល)` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="ស្វែងរកឈ្មោះ អត្តលេខ..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 w-48 max-w-full"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | HomeroomTextbookStatus)}
              aria-label="ច្រោះតាមស្ថានភាពសៀវភៅ"
              className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              <option value="ALL">គ្រប់ស្ថានភាព</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2 tabular-nums">
              <span>
                សិស្ស៖ <strong className="text-slate-900 dark:text-slate-100">{toKhmerNum(totals.activeStudents)}</strong> នាក់
              </span>
              <span aria-hidden="true">·</span>
              <span>
                ខ្ចីសរុប៖ <strong className="text-blue-700 dark:text-sky-400">{toKhmerNum(totals.totalBorrowed)}</strong> ក្បាល
              </span>
              <span aria-hidden="true">·</span>
              <span>
                បានសង៖ <strong className="text-emerald-700 dark:text-emerald-400">{toKhmerNum(totals.totalReturned)}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                នៅជំពាក់៖ <strong className="text-rose-700 dark:text-rose-400">{toKhmerNum(totals.outstanding)}</strong>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {dirty ? (
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                មានការកែប្រែមិនទាន់រក្សាទុក
              </span>
            ) : sheet.updatedAt ? (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>រក្សាទុក៖ {sheet.updatedAt}</span>
              </span>
            ) : null}

            <button
              type="button"
              onClick={handleSyncStudentsFromRoster}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/40 hover:bg-violet-100 text-violet-900 dark:text-violet-200 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5" />
              <span>ទាញឈ្មោះសិស្សថ្នាក់</span>
            </button>

            <button
              type="button"
              onClick={handleAssignAllSubjectsToClass}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 text-sky-900 dark:text-sky-200 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>ចែកគ្រប់មុខវិជ្ជា</span>
            </button>

            <button
              type="button"
              onClick={handleMarkAllReturned}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-900 dark:text-emerald-200 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <BookCheck className="w-3.5 h-3.5" />
              <span>សងគ្រប់ទាំងអស់</span>
            </button>

            <button
              type="button"
              onClick={() => setSubjectConfigOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold whitespace-nowrap shrink-0 ${
                subjectConfigOpen
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>មុខវិជ្ជា ({toKhmerNum(sheet.subjectColumns.length)})</span>
            </button>

            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>បន្ថែមជួរ</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={saveSheetToServer}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintOfficialA4}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>បោះពុម្ពទម្រង់ A4</span>
            </button>

            <ExportActionBar
              onExportExcel={handleExportExcel}
              showImport={false}
              printRef={printAreaRef}
              fileName={`បញ្ជីខ្ចី_សង_សៀវភៅសិក្សាគោល_${activeClass}`}
              orientation="landscape"
              shareTitle={`បញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោល ថ្នាក់ទី ${activeClass}`}
              shareText={`${schoolName} · ឆ្នាំសិក្សា ${academicYear} · សិស្សខ្ចី ${toKhmerNum(totals.activeStudents)} នាក់ (${toKhmerNum(totals.totalBorrowed)} ក្បាល)`}
              compact
            />
          </div>
        </div>

        {/* Subject Columns Config Panel */}
        {subjectConfigOpen && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                កំណត់ជួរឈរមុខវិជ្ជាសៀវភៅសិក្សាគោលសម្រាប់ថ្នាក់ទី {activeClass}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {libraryLoans.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportSubjectsFromLibrary}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-300 dark:border-teal-700 text-teal-800 dark:text-teal-200 font-bold"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>ទាញមុខវិជ្ជាពីបណ្ណាល័យ ({toKhmerNum(libraryLoans.length)})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    updateMeta('subjectColumns', [...DEFAULT_CORE_SUBJECTS]);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>ស្ដារមុខវិជ្ជាលំនាំដើម</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {sheet.subjectColumns.map((sub) => (
                <div
                  key={sub}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold"
                >
                  <span>{sub}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSubjectColumn(sub)}
                    title={`ដក ${sub}`}
                    className="text-slate-400 hover:text-rose-600"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="inline-flex items-center gap-1">
                <input
                  type="text"
                  value={newSubjectInput}
                  onChange={(e) => setNewSubjectInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSubjectColumn();
                    }
                  }}
                  placeholder="បន្ថែមមុខវិជ្ជា..."
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 w-36"
                />
                <button
                  type="button"
                  onClick={handleAddSubjectColumn}
                  className="px-2.5 py-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-bold"
                >
                  បន្ថែម
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Official Cambodian Administrative Document Container */}
      <div
        ref={printAreaRef}
        className="bg-white border border-slate-300 rounded-xl p-4 md:p-6 shadow-xs overflow-x-auto text-slate-900"
      >
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-slate-500 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            <span>កំពុងទាញយកបញ្ជីខ្ចី-សងសៀវភៅសិក្សាគោលថ្នាក់ទី {activeClass}...</span>
          </div>
        ) : (
          <div
            style={{ minWidth: `${Math.max(1380, 960 + sheet.subjectColumns.length * 56)}px` }}
            className="space-y-3"
          >
            {/* Official Administrative Header */}
            <div className="flex items-start justify-between gap-6">
              <div className="text-[12px] leading-[1.65] space-y-0.5">
                <div className="font-muol text-[12.5px] text-slate-900">
                  មន្ទីរអប់រំ យុវជន និងកីឡា {provClean}
                </div>
                <div>
                  {parentOrg} {distClean}
                </div>
                <div className="font-bold text-slate-900">{schoolName}</div>
                <div className="flex items-center gap-1.5">
                  <span>លេខ៖</span>
                  <input
                    type="text"
                    value={sheet.docNumber}
                    onChange={(e) => updateMeta('docNumber', e.target.value)}
                    placeholder="................."
                    aria-label="លេខឯកសារ"
                    className="w-32 border-b border-dotted border-slate-500 focus:border-blue-600 focus:bg-blue-50 outline-none px-1 bg-transparent text-xs font-semibold"
                  />
                </div>
              </div>

              <div className="text-center font-muol leading-[1.85] min-w-[260px]">
                <div className="text-[14.5px]">ព្រះរាជាណាចក្រកម្ពុជា</div>
                <div className="text-[13.5px]">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
              </div>
            </div>

            <div className="text-center space-y-1">
              <div className="font-muol text-[15.5px] text-slate-900">
                បញ្ជីខ្ចី និងសងសៀវភៅសិក្សាគោល
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 text-[12.5px] font-semibold text-slate-800">
                <span>ថ្នាក់ទី {activeClass}</span>
                <span aria-hidden="true">·</span>
                <span>ឆ្នាំសិក្សា {academicYear}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 no-print">
                  ថ្ងៃចែករួម៖
                  <input
                    type="date"
                    value={sheet.defaultBorrowDate}
                    onChange={(e) => updateMeta('defaultBorrowDate', e.target.value)}
                    className="px-2 py-0.5 rounded border border-slate-300 text-xs font-mono tabular-nums"
                  />
                </span>
              </div>
            </div>

            {/* Official Bordered Table */}
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-2 text-center w-11 min-w-[42px]">
                    ល.រ
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-2 text-center min-w-[106px] w-28">
                    អត្តលេខ
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-2.5 py-2 text-left min-w-[195px]">
                    គោត្តនាម និងនាម
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-2 text-center min-w-[60px] w-16">
                    ភេទ
                  </th>
                  <th
                    colSpan={sheet.subjectColumns.length}
                    className="border border-slate-800 px-2 py-1.5 text-center"
                  >
                    មុខវិជ្ជាសៀវភៅសិក្សាគោលដែលបានខ្ចី (ចុចធីក ✓)
                  </th>
                  <th colSpan={3} className="border border-slate-800 px-2 py-1.5 text-center bg-sky-50">
                    ព័ត៌មានការខ្ចី
                  </th>
                  <th colSpan={3} className="border border-slate-800 px-2 py-1.5 text-center bg-emerald-50">
                    ព័ត៌មានការសង
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-2 py-2 text-center min-w-[140px]">
                    លទ្ធផល
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-2 py-2 text-center min-w-[145px]">
                    ហត្ថលេខា / សម្គាល់
                  </th>
                  <th rowSpan={2} className="border border-slate-800 px-1.5 py-2 text-center min-w-[74px] w-20 no-print">
                    សកម្មភាព
                  </th>
                </tr>
                <tr className="bg-slate-100 text-slate-900 text-[11px]">
                  {sheet.subjectColumns.map((sub) => (
                    <th
                      key={sub}
                      title={sub}
                      className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[54px] whitespace-nowrap"
                    >
                      {getShortSubjectLabel(sub)}
                    </th>
                  ))}
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[60px] w-16 bg-sky-50 whitespace-nowrap">
                    សរុប
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[126px] w-32 bg-sky-50 whitespace-nowrap">
                    ថ្ងៃខ្ចី
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[96px] w-24 bg-sky-50 whitespace-nowrap">
                    ស្ថានភាព
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[64px] w-16 bg-emerald-50 whitespace-nowrap">
                    បានសង
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[126px] w-32 bg-emerald-50 whitespace-nowrap">
                    ថ្ងៃសង
                  </th>
                  <th className="border border-slate-800 px-1.5 py-1.5 text-center min-w-[96px] w-24 bg-emerald-50 whitespace-nowrap">
                    ស្ថានភាព
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={14 + sheet.subjectColumns.length}
                      className="border border-slate-800 py-8 text-center text-slate-500"
                    >
                      មិនមានទិន្នន័យសិស្សត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(({ row, idx }) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="border border-slate-800 px-1.5 py-1.5 text-center font-semibold tabular-nums">
                        {toKhmerNum(idx + 1)}
                      </td>
                      <td className="border border-slate-800 p-1">
                        <input
                          type="text"
                          value={row.studentId}
                          onChange={(e) => updateRowField(row.id, 'studentId', e.target.value)}
                          className="w-full px-1 py-1 text-center font-mono text-[11.5px] tabular-nums bg-transparent outline-none focus:bg-blue-50 rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1">
                        <input
                          type="text"
                          value={row.studentName}
                          onChange={(e) => updateRowField(row.id, 'studentName', e.target.value)}
                          placeholder="ឈ្មោះសិស្ស..."
                          className="w-full px-1.5 py-1 text-xs font-semibold text-slate-900 bg-transparent outline-none focus:bg-blue-50 rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1">
                        <select
                          value={row.gender}
                          onChange={(e) => updateRowField(row.id, 'gender', e.target.value)}
                          aria-label="ភេទ"
                          className="w-full px-1 py-1 text-center text-xs bg-transparent outline-none focus:bg-blue-50 rounded"
                        >
                          <option value="">-</option>
                          <option value="ប្រុស">ប្រុស</option>
                          <option value="ស្រី">ស្រី</option>
                        </select>
                      </td>

                      {sheet.subjectColumns.map((sub) => {
                        const checked = Number(row.subjectCounts?.[sub] || 0) > 0;
                        return (
                          <td
                            key={sub}
                            className="border border-slate-800 p-0 text-center align-middle"
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleSubjectCell(row.id, sub)}
                              aria-label={`${row.studentName || 'សិស្ស'} - ${sub}`}
                              className={`w-full h-8 flex items-center justify-center transition-colors ${
                                checked
                                  ? 'bg-sky-50 text-blue-800 font-bold hover:bg-sky-100'
                                  : 'text-slate-300 hover:bg-slate-100 hover:text-slate-600'
                              }`}
                            >
                              {checked ? <Check className="w-4 h-4" /> : '·'}
                            </button>
                          </td>
                        );
                      })}

                      <td className="border border-slate-800 p-1 bg-sky-50/40">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={row.borrowedQty}
                          onChange={(e) => updateRowField(row.id, 'borrowedQty', e.target.value)}
                          className="w-full px-1 py-1 text-center text-xs font-bold text-blue-900 bg-transparent outline-none focus:bg-blue-50 font-mono tabular-nums rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1 bg-sky-50/40">
                        <input
                          type="date"
                          value={row.borrowDate}
                          onChange={(e) => updateRowField(row.id, 'borrowDate', e.target.value)}
                          className="w-full min-w-[118px] px-1 py-1 text-[11px] font-mono tabular-nums bg-transparent outline-none focus:bg-blue-50 rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1 bg-sky-50/40">
                        <select
                          value={row.conditionBorrow}
                          onChange={(e) =>
                            updateRowField(
                              row.id,
                              'conditionBorrow',
                              e.target.value as HomeroomTextbookCondition
                            )
                          }
                          aria-label="ស្ថានភាពពេលខ្ចី"
                          className="w-full px-1 py-1 text-center text-xs bg-transparent outline-none focus:bg-blue-50 rounded"
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="border border-slate-800 p-1 bg-emerald-50/40">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          value={row.returnedQty}
                          onChange={(e) => updateRowField(row.id, 'returnedQty', e.target.value)}
                          className="w-full px-1 py-1 text-center text-xs font-bold text-emerald-900 bg-transparent outline-none focus:bg-emerald-50 font-mono tabular-nums rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1 bg-emerald-50/40">
                        <input
                          type="date"
                          value={row.returnDate}
                          onChange={(e) => updateRowField(row.id, 'returnDate', e.target.value)}
                          className="w-full min-w-[118px] px-1 py-1 text-[11px] font-mono tabular-nums bg-transparent outline-none focus:bg-emerald-50 rounded"
                        />
                      </td>
                      <td className="border border-slate-800 p-1 bg-emerald-50/40">
                        <select
                          value={row.conditionReturn}
                          onChange={(e) =>
                            updateRowField(
                              row.id,
                              'conditionReturn',
                              e.target.value as HomeroomTextbookCondition
                            )
                          }
                          aria-label="ស្ថានភាពពេលសង"
                          className="w-full px-1 py-1 text-center text-xs bg-transparent outline-none focus:bg-emerald-50 rounded"
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="border border-slate-800 p-1">
                        <select
                          value={row.status}
                          onChange={(e) =>
                            updateRowField(
                              row.id,
                              'status',
                              e.target.value as HomeroomTextbookStatus
                            )
                          }
                          aria-label="លទ្ធផលខ្ចី-សង"
                          className={`w-full px-1 py-1 text-center text-xs font-bold bg-transparent outline-none rounded ${
                            row.status === 'បានសងគ្រប់'
                              ? 'text-emerald-700'
                              : row.status === 'ខូចខាត/បាត់'
                                ? 'text-rose-700'
                                : row.status === 'សងមិនទាន់គ្រប់'
                                  ? 'text-amber-700'
                                  : 'text-blue-800'
                          }`}
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="border border-slate-800 p-1">
                        <input
                          type="text"
                          value={row.note}
                          onChange={(e) => updateRowField(row.id, 'note', e.target.value)}
                          placeholder="សម្គាល់..."
                          className="w-full px-1.5 py-1 text-xs bg-transparent outline-none focus:bg-blue-50 rounded"
                        />
                      </td>
                      <td className="border border-slate-800 px-1 py-0.5 text-center no-print">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMarkRowReturned(row.id)}
                            title="កត់ត្រាថាសងគ្រប់"
                            className="p-1 rounded hover:bg-emerald-100 text-emerald-700"
                          >
                            <BookCheck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row, idx)}
                            title="លុបជួរ"
                            className="p-1 rounded hover:bg-rose-100 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td colSpan={4} className="border border-slate-800 px-2 py-1.5 text-center">
                    សរុបរួម ({toKhmerNum(totals.activeStudents)} នាក់ · ស្រី{' '}
                    {toKhmerNum(totals.femaleStudents)})
                  </td>
                  {sheet.subjectColumns.map((sub) => (
                    <td key={sub} className="border border-slate-800 px-1 py-1.5 text-center">
                      {toKhmerNum(totals.subjectTotals[sub] || 0)}
                    </td>
                  ))}
                  <td className="border border-slate-800 px-1 py-1.5 text-center text-blue-900">
                    {toKhmerNum(totals.totalBorrowed)}
                  </td>
                  <td colSpan={2} className="border border-slate-800 px-1 py-1.5 text-center" />
                  <td className="border border-slate-800 px-1 py-1.5 text-center text-emerald-800">
                    {toKhmerNum(totals.totalReturned)}
                  </td>
                  <td colSpan={2} className="border border-slate-800 px-1 py-1.5 text-center" />
                  <td colSpan={2} className="border border-slate-800 px-2 py-1.5 text-center text-rose-700">
                    នៅជំពាក់៖ {toKhmerNum(totals.outstanding)} ក្បាល
                  </td>
                  <td className="border border-slate-800 no-print" />
                </tr>
              </tfoot>
            </table>

            {/* Three-party Administrative Signature Footer */}
            <div className="grid grid-cols-3 gap-6 pt-4 text-center text-[12px] leading-relaxed">
              <div className="space-y-1">
                <div className="font-bold">បានឃើញ និងត្រួតពិនិត្យ</div>
                <div className="font-muol text-[11.5px]">បណ្ណារក្ស</div>
                <div className="h-12" />
                <div className="flex items-center justify-center gap-1">
                  <span>ឈ្មោះ៖</span>
                  <input
                    type="text"
                    value={sheet.librarianName}
                    onChange={(e) => updateMeta('librarianName', e.target.value)}
                    placeholder="................................"
                    className="w-40 text-center border-b border-dotted border-slate-400 focus:border-blue-600 outline-none bg-transparent"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="font-bold">បានឃើញ និងឯកភាព</div>
                <div className="font-muol text-[11.5px]">នាយក{schoolName}</div>
                <div className="h-12" />
                <div className="flex items-center justify-center gap-1">
                  <span>ឈ្មោះ៖</span>
                  <input
                    type="text"
                    value={sheet.principalName}
                    onChange={(e) => updateMeta('principalName', e.target.value)}
                    placeholder="................................"
                    className="w-40 text-center border-b border-dotted border-slate-400 focus:border-blue-600 outline-none bg-transparent"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <div className="text-[11px]">{dt.lunarLine}</div>
                <div className="flex items-center justify-center gap-1 flex-wrap text-[11.5px]">
                  <span>ថ្ងៃទី</span>
                  <input
                    type="text"
                    value={sheet.signDay}
                    onChange={(e) => updateMeta('signDay', e.target.value)}
                    placeholder="..."
                    className="w-8 text-center border-b border-dotted border-slate-400 outline-none bg-transparent"
                  />
                  <span>ខែ</span>
                  <input
                    type="text"
                    value={sheet.signMonth}
                    onChange={(e) => updateMeta('signMonth', e.target.value)}
                    placeholder="........"
                    className="w-16 text-center border-b border-dotted border-slate-400 outline-none bg-transparent"
                  />
                  <span>ឆ្នាំ</span>
                  <input
                    type="text"
                    value={sheet.signYear}
                    onChange={(e) => updateMeta('signYear', e.target.value)}
                    placeholder="២០២៦"
                    className="w-12 text-center border-b border-dotted border-slate-400 outline-none bg-transparent"
                  />
                </div>
                <div className="font-muol text-[11.5px]">គ្រូបន្ទុកថ្នាក់ទី {activeClass}</div>
                <div className="h-9" />
                <div className="flex items-center justify-center gap-1">
                  <span>ឈ្មោះ៖</span>
                  <input
                    type="text"
                    value={sheet.teacherName}
                    onChange={(e) => updateMeta('teacherName', e.target.value)}
                    placeholder="................................"
                    className="w-40 text-center border-b border-dotted border-slate-400 focus:border-blue-600 outline-none bg-transparent"
                  />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
