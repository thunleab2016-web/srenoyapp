import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Save,
  FileText,
  FileSpreadsheet,
  RefreshCw,
  Clock,
  Users,
  Lock,
  Pencil,
} from 'lucide-react';
import type {
  DailyScheduleRule,
  OrgInfo,
  TimetableEntry,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import {
  exportAoAToExcel,
  exportElementToPdf,
  exportObjectsToExcel,
  readExcelFileToObjects,
} from '../utils/export';
import {
  HOUR_SLOTS,
  KH_DAYS,
  TT_CLASSES,
  TT_DAYS,
  TT_SUBJECTS,
  formatClassKhDisplay,
  getKhmerFormattedDates,
  getTodayYMDLocal,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import { useUi } from './UiFeedback';
import { ExportActionBar } from './ExportActionBar';
import { confirmReplaceOnImport } from '../utils/exportClear';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';

interface ScheduleEmployeeItem {
  id: string;
  nameKh: string;
  duty: string;
  subject: string;
  homeroomClass: string;
  morningIn: string;
  morningOut: string;
  afternoonIn: string;
  afternoonOut: string;
  offDates: string;
  isDenied: boolean;
  days: Record<string, DailyScheduleRule>;
}

interface ScheduleViewProps {
  user: UserSession;
  orgInfo: OrgInfo;
  onChanged?: () => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

type SubTab = 'emp' | 'class' | 'all' | 'time';

function normalizeEntryDay(rawDay: string): string {
  const s = String(rawDay || '').trim();
  const byIdx = TT_DAYS.find((d) => d.dayIdx === s);
  if (byIdx) return byIdx.k;
  return s;
}

function emptyDayRule(): DailyScheduleRule {
  return {
    isOff: false,
    morningOff: false,
    morningIn: '07:00',
    morningOut: '11:30',
    afternoonOff: false,
    afternoonIn: '13:30',
    afternoonOut: '17:00',
  };
}

export function ScheduleView({
  user,
  orgInfo,
  onChanged,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}: ScheduleViewProps) {
  const { notify, confirmAction } = useUi();
  const [subTab, setSubTab] = useState<SubTab>(() => {
    if (
      externalSubTab === 'emp' ||
      externalSubTab === 'class' ||
      (externalSubTab === 'all' && user.isAdmin) ||
      externalSubTab === 'time'
    ) {
      return externalSubTab;
    }
    return 'emp';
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
      externalSubTab === 'emp' ||
      externalSubTab === 'class' ||
      (externalSubTab === 'all' && user.isAdmin) ||
      externalSubTab === 'time'
    ) {
      setSubTab(externalSubTab);
      setShowLauncher(false);
    }
  }, [externalSubTabSignal, externalSubTab, user.isAdmin]);

  useEffect(() => {
    onSubTabChange?.(subTab);
  }, [subTab, onSubTabChange]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [employees, setEmployees] = useState<ScheduleEmployeeItem[]>([]);
  const [globalDays, setGlobalDays] = useState<Record<string, DailyScheduleRule>>({});
  const [allowEmpScheduleEdit, setAllowEmpScheduleEdit] = useState(true);

  // Subtab 1: Employee timetable
  const [selectedEmp, setSelectedEmp] = useState<string>(user.nameKh);
  // Subtab 2: Class timetable
  const [selectedClass, setSelectedClass] = useState<string>(
    user.assignedClasses?.[0] ? normalizeClassCode(user.assignedClasses[0]) : '7A'
  );
  // Subtab 4: Daily time editor
  const [timeTarget, setTimeTarget] = useState<string>(
    user.nameKh === 'Admin' ? 'ALL' : user.nameKh
  );
  const [editDays, setEditDays] = useState<Record<string, DailyScheduleRule>>({});
  const [editOffDates, setEditOffDates] = useState('');
  const [editDenied, setEditDenied] = useState(false);

  const empPdfRef = useRef<HTMLDivElement>(null);
  const classPdfRef = useRef<HTMLDivElement>(null);
  const allPdfRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        success: boolean;
        entries: TimetableEntry[];
        employees: ScheduleEmployeeItem[];
        globalDays: Record<string, DailyScheduleRule>;
        allowEmpScheduleEdit: boolean;
      }>('/api/timetable');

      if (res.success) {
        const normalizedEntries = (res.entries || []).map((e) => ({
          ...e,
          day: normalizeEntryDay(e.day),
          gradeClass: normalizeClassCode(e.gradeClass),
        }));
        setEntries(normalizedEntries);
        setEmployees(res.employees || []);
        setGlobalDays(res.globalDays || {});
        setAllowEmpScheduleEdit(res.allowEmpScheduleEdit !== false);

        if (res.employees?.length) {
          setSelectedEmp((prev) => {
            if (prev && res.employees.some((x) => x.nameKh === prev)) return prev;
            if (res.employees.some((x) => x.nameKh === user.nameKh)) return user.nameKh;
            return res.employees[0].nameKh;
          });
          setTimeTarget((prev) => {
            if (user.isAdmin) {
              if (prev === 'ALL' || res.employees.some((x) => x.nameKh === prev)) return prev;
              return res.employees.some((x) => x.nameKh === user.nameKh) ? user.nameKh : 'ALL';
            }
            return user.nameKh;
          });
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user.isAdmin, user.nameKh]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sync Subtab 4 daily schedule editor when target or loaded employees change
  useEffect(() => {
    if (timeTarget === 'ALL') {
      const next: Record<string, DailyScheduleRule> = {};
      for (let d = 0; d <= 6; d++) {
        const k = String(d);
        next[k] = { ...emptyDayRule(), isOff: d === 0, ...(globalDays[k] || {}) };
      }
      setEditDays(next);
      setEditOffDates('');
      setEditDenied(false);
    } else {
      const emp = employees.find((e) => e.nameKh === timeTarget);
      const next: Record<string, DailyScheduleRule> = {};
      for (let d = 0; d <= 6; d++) {
        const k = String(d);
        next[k] = {
          ...emptyDayRule(),
          isOff: d === 0,
          ...(globalDays[k] || {}),
          ...(emp?.days?.[k] || {}),
        };
      }
      setEditDays(next);
      setEditOffDates(emp?.offDates || '');
      setEditDenied(Boolean(emp?.isDenied));
    }
  }, [timeTarget, employees, globalDays]);

  const canEditEmpTimetable =
    user.isAdmin || (allowEmpScheduleEdit && selectedEmp === user.nameKh);
  const canEditDailyTime =
    user.isAdmin || (allowEmpScheduleEdit && timeTarget === user.nameKh);

  // ---------------- SUBTAB 1: EMPLOYEE TIMETABLE GRID ----------------
  const empCellMap = useMemo(() => {
    const map: Record<string, { subject: string; gradeClass: string }> = {};
    entries
      .filter((e) => e.employee === selectedEmp)
      .forEach((e) => {
        map[`${e.day}|${e.hourSlot}`] = {
          subject: e.subject || '',
          gradeClass: normalizeClassCode(e.gradeClass),
        };
      });
    return map;
  }, [entries, selectedEmp]);

  const empStats = useMemo(() => {
    const dayHours: Record<string, number> = {};
    const dayClasses: Record<string, Set<string>> = {};
    const weekDays = new Set<string>();
    const weekClasses = new Set<string>();
    let grandHours = 0;

    TT_DAYS.forEach((d) => {
      dayHours[d.k] = 0;
      dayClasses[d.k] = new Set();
    });

    HOUR_SLOTS.forEach((slot) => {
      TT_DAYS.forEach((d) => {
        const cur = empCellMap[`${d.k}|${slot}`];
        if (cur && (cur.subject || cur.gradeClass)) {
          dayHours[d.k]++;
          grandHours++;
          weekDays.add(d.k);
          if (cur.gradeClass) {
            dayClasses[d.k].add(cur.gradeClass);
            weekClasses.add(cur.gradeClass);
          }
        }
      });
    });

    return { dayHours, dayClasses, weekDays, weekClasses, grandHours };
  }, [empCellMap]);

  const handleEmpCellChange = (
    dayKey: string,
    slot: string,
    field: 'subject' | 'gradeClass',
    value: string
  ) => {
    if (!canEditEmpTimetable) return;
    setEntries((prev) => {
      const next = [...prev];
      const idx = next.findIndex(
        (e) => e.employee === selectedEmp && e.day === dayKey && e.hourSlot === slot
      );
      const val = field === 'gradeClass' ? normalizeClassCode(value) : value;
      if (idx === -1) {
        if (!val) return prev;
        next.push({
          id: `TT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          employee: selectedEmp,
          day: dayKey,
          hourSlot: slot,
          subject: field === 'subject' ? val : '',
          gradeClass: field === 'gradeClass' ? val : '',
        });
      } else {
        const updated = { ...next[idx], [field]: val };
        if (!updated.subject && !updated.gradeClass) {
          next.splice(idx, 1);
        } else {
          next[idx] = updated;
        }
      }
      return next;
    });
  };

  const handleSaveEmpTimetable = async () => {
    setSaving(true);
    try {
      const myEntries = entries.filter(
        (e) => e.employee === selectedEmp && (e.subject || e.gradeClass)
      );
      const res = await apiPost<{ success: boolean; message: string }>(
        '/api/timetable/employee',
        {
          empName: selectedEmp,
          entries: myEntries,
          isAdmin: user.isAdmin,
          currentUserName: user.nameKh,
        }
      );
      if (res.success) {
        notify(res.message, 'success');
        await loadData();
        onChanged?.();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportEmpExcel = () => {
    const aoa: (string | number)[][] = [
      [`កាលវិភាគរបស់លោក/លោកស្រី៖ ${selectedEmp}`],
      ['ម៉ោង/ថ្ងៃ', ...TT_DAYS.flatMap((d) => [d.n, '']), 'ចំនួនថ្ងៃមកធ្វើការ/ចំនួនថ្នាក់'],
      ['', ...TT_DAYS.flatMap(() => ['មុខវិជ្ជា', 'ថ្នាក់']), ''],
    ];
    HOUR_SLOTS.forEach((slot) => {
      let rowDays = 0;
      const rowCls = new Set<string>();
      const row: (string | number)[] = [slot];
      TT_DAYS.forEach((d) => {
        const cur = empCellMap[`${d.k}|${slot}`];
        if (cur && (cur.subject || cur.gradeClass)) {
          rowDays++;
          if (cur.gradeClass) rowCls.add(cur.gradeClass);
        }
        row.push(cur?.subject || '', cur?.gradeClass ? formatClassKhDisplay(cur.gradeClass) : '');
      });
      row.push(rowDays ? `${rowDays} ថ្ងៃ / ${rowCls.size} ថ្នាក់` : '');
      aoa.push(row);
    });
    aoa.push([
      'សរុបម៉ោង/ថ្នាក់សរុប',
      ...TT_DAYS.flatMap((d) => [`${empStats.dayHours[d.k]} ម៉`, `${empStats.dayClasses[d.k].size} ថ្នាក់`]),
      `${empStats.weekDays.size} ថ្ងៃ / ${empStats.grandHours} ម៉ / ${empStats.weekClasses.size} ថ្នាក់`,
    ]);
    exportAoAToExcel(aoa, 'Timetable', `កាលវិភាគ_${selectedEmp}_${getTodayYMDLocal()}.xlsx`);
  };

  // ---------------- SUBTAB 2: CLASS TIMETABLE GRID ----------------
  const classCellMap = useMemo(() => {
    const normTarget = normalizeClassCode(selectedClass);
    const map: Record<string, { subject: string; employee: string }> = {};
    entries
      .filter((e) => normalizeClassCode(e.gradeClass) === normTarget)
      .forEach((e) => {
        map[`${e.day}|${e.hourSlot}`] = {
          subject: e.subject || '',
          employee: e.employee || '',
        };
      });
    return map;
  }, [entries, selectedClass]);

  const classStats = useMemo(() => {
    const dayHours: Record<string, number> = {};
    const dayTeachers: Record<string, Set<string>> = {};
    const weekDays = new Set<string>();
    const weekTeachers = new Set<string>();
    let grandHours = 0;

    TT_DAYS.forEach((d) => {
      dayHours[d.k] = 0;
      dayTeachers[d.k] = new Set();
    });

    HOUR_SLOTS.forEach((slot) => {
      TT_DAYS.forEach((d) => {
        const cur = classCellMap[`${d.k}|${slot}`];
        if (cur && (cur.subject || cur.employee)) {
          dayHours[d.k]++;
          grandHours++;
          weekDays.add(d.k);
          if (cur.employee) {
            dayTeachers[d.k].add(cur.employee);
            weekTeachers.add(cur.employee);
          }
        }
      });
    });

    return { dayHours, dayTeachers, weekDays, weekTeachers, grandHours };
  }, [classCellMap]);

  const handleClassCellChange = (
    dayKey: string,
    slot: string,
    field: 'subject' | 'employee',
    value: string
  ) => {
    if (!user.isAdmin) return;
    const normCls = normalizeClassCode(selectedClass);
    setEntries((prev) => {
      const next = [...prev];
      const idx = next.findIndex(
        (e) =>
          normalizeClassCode(e.gradeClass) === normCls &&
          e.day === dayKey &&
          e.hourSlot === slot
      );
      if (idx === -1) {
        if (!value) return prev;
        next.push({
          id: `TTC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          employee: field === 'employee' ? value : '',
          day: dayKey,
          hourSlot: slot,
          subject: field === 'subject' ? value : '',
          gradeClass: normCls,
        });
      } else {
        const updated = { ...next[idx], [field]: value };
        if (!updated.subject && !updated.employee) {
          next.splice(idx, 1);
        } else {
          next[idx] = updated;
        }
      }
      return next;
    });
  };

  const handleSaveClassTimetable = async () => {
    if (!user.isAdmin) return;
    setSaving(true);
    try {
      const normCls = normalizeClassCode(selectedClass);
      const clsEntries = entries.filter(
        (e) => normalizeClassCode(e.gradeClass) === normCls && (e.employee || e.subject)
      );
      const res = await apiPost<{ success: boolean; message: string }>(
        '/api/timetable/class',
        {
          gradeClass: normCls,
          entries: clsEntries,
          isAdmin: user.isAdmin,
        }
      );
      if (res.success) {
        notify(res.message, 'success');
        await loadData();
        onChanged?.();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportClassExcel = () => {
    const clsKh = formatClassKhDisplay(selectedClass);
    const aoa: (string | number)[][] = [
      [`កាលវិភាគប្រចាំសប្ដាហ៍ថ្នាក់៖ ${clsKh}`],
      ['ម៉ោង/ថ្ងៃ', ...TT_DAYS.flatMap((d) => [d.n, '']), 'ចំនួនថ្ងៃមកធ្វើការ/ចំនួនគ្រូ'],
      ['', ...TT_DAYS.flatMap(() => ['មុខវិជ្ជា', 'ឈ្មោះគ្រូ']), ''],
    ];
    HOUR_SLOTS.forEach((slot) => {
      let rowDays = 0;
      const rowTea = new Set<string>();
      const row: (string | number)[] = [slot];
      TT_DAYS.forEach((d) => {
        const cur = classCellMap[`${d.k}|${slot}`];
        if (cur && (cur.subject || cur.employee)) {
          rowDays++;
          if (cur.employee) rowTea.add(cur.employee);
        }
        row.push(cur?.subject || '', cur?.employee || '');
      });
      row.push(rowDays ? `${rowDays} ថ្ងៃ / ${rowTea.size} គ្រូ` : '');
      aoa.push(row);
    });
    aoa.push([
      'សរុបមុខវិជ្ជា/ចំនួនគ្រូ',
      ...TT_DAYS.flatMap((d) => [`${classStats.dayHours[d.k]} ម៉`, `${classStats.dayTeachers[d.k].size} គ្រូ`]),
      `${classStats.weekDays.size} ថ្ងៃ / ${classStats.grandHours} ម៉ / ${classStats.weekTeachers.size} គ្រូ`,
    ]);
    exportAoAToExcel(aoa, selectedClass, `កាលវិភាគថ្នាក់_${selectedClass}_${getTodayYMDLocal()}.xlsx`);
  };

  // ---------------- SUBTAB 3: ADMIN ALL SUMMARY ----------------
  const allEmpSummaries = useMemo(() => {
    return employees.map((emp, idx) => {
      const my = entries.filter((e) => e.employee === emp.nameKh && (e.subject || e.gradeClass));
      const days = new Set(my.map((x) => x.day));
      const classes = new Set(my.map((x) => formatClassKhDisplay(x.gradeClass)).filter(Boolean));
      return {
        no: idx + 1,
        nameKh: emp.nameKh,
        duty: emp.duty,
        dayCount: days.size,
        hourCount: my.length,
        classesText: Array.from(classes).join(', ') || '-',
      };
    });
  }, [employees, entries]);

  const allClassSummaries = useMemo(() => {
    return TT_CLASSES.map((c) => {
      const my = entries.filter(
        (e) => normalizeClassCode(e.gradeClass) === c && (e.employee || e.subject)
      );
      const teachers = new Set(my.map((x) => x.employee).filter(Boolean));
      const subjects = new Set(my.map((x) => x.subject).filter(Boolean));
      return {
        code: c,
        display: formatClassKhDisplay(c),
        hourCount: my.length,
        teacherCount: teachers.size,
        subjectsText: Array.from(subjects).join(', ') || '-',
      };
    });
  }, [entries]);

  // ---------------- SUBTAB 4: DAILY CHECK-IN/OUT TIMES ----------------
  const updateDayRule = (dayIdx: string, patch: Partial<DailyScheduleRule>) => {
    setEditDays((prev) => ({
      ...prev,
      [dayIdx]: {
        ...(prev[dayIdx] || emptyDayRule()),
        ...patch,
      },
    }));
  };

  const handleSaveDailyTimes = async () => {
    setSaving(true);
    try {
      const res = await apiPost<{ success: boolean; message: string }>('/api/schedules/save', {
        targetName: timeTarget,
        offDates: editOffDates.trim(),
        days: editDays,
        isDenied: user.isAdmin && timeTarget !== 'ALL' ? editDenied : undefined,
        isAdmin: user.isAdmin,
        currentUserName: user.nameKh,
      });
      if (res.success) {
        notify(res.message, 'success');
        await loadData();
        onChanged?.();
      } else {
        notify(res.message, 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const subjectOptions = useMemo(() => {
    const set = new Set(TT_SUBJECTS);
    entries.forEach((e) => {
      if (e.subject) set.add(e.subject);
    });
    return Array.from(set);
  }, [entries]);

  const launcherItems: LauncherItem[] = [
    {
      id: 'emp',
      label: 'កាលវិភាគបុគ្គលិក',
      desc: 'មើល និងកែប្រែកាលវិភាគបង្រៀនប្រចាំសប្ដាហ៍របស់បុគ្គលិកម្នាក់ៗ',
      icon: Users,
      colorKey: 'blue',
      badge: toKhmerNum(employees.length),
    },
    {
      id: 'class',
      label: 'កាលវិភាគតាមថ្នាក់',
      desc: 'មើល និងរៀបចំកាលវិភាគសិក្សាតាមថ្នាក់ (៧A - ១២C)',
      icon: Calendar,
      colorKey: 'indigo',
      badge: formatClassKhDisplay(selectedClass),
    },
    ...(user.isAdmin
      ? [
          {
            id: 'all',
            label: 'សរុបរួម (Admin)',
            desc: 'តារាងសង្ខេបម៉ោងបង្រៀនសរុបតាមបុគ្គលិក និងតាមថ្នាក់រៀន',
            icon: FileSpreadsheet,
            colorKey: 'emerald',
          } satisfies LauncherItem,
        ]
      : []),
    {
      id: 'time',
      label: 'ម៉ោងចូល-ចេញប្រចាំថ្ងៃ',
      desc: 'កំណត់ម៉ោងចូល-ចេញវេនព្រឹក/រសៀល និងថ្ងៃឈប់សម្រាកប្រចាំថ្ងៃ',
      icon: Clock,
      colorKey: 'teal',
    },
  ];

  const activeLauncherLabel =
    launcherItems.find((item) => item.id === subTab)?.label || launcherItems[0].label;

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title="កាលវិភាគចូលធ្វើការ និង កាលវិភាគតាមថ្នាក់"
          subtitle="កាលវិភាគតាមម៉ោង (៧-១៧) • ទាញជាកាលវិភាគតាមថ្នាក់ • ភ្ជាប់ផ្ទាល់ជាមួយមុខងារម៉ោងធ្វើការ និងវត្តមាន"
          headerIcon={<Calendar className="w-6 h-6" />}
          headerColorKey="indigo"
          columns={2}
          items={launcherItems}
          onSelect={(id) => {
            if (id === 'emp' || id === 'class' || id === 'time' || (id === 'all' && user.isAdmin)) {
              setSubTab(id);
              setShowLauncher(false);
            }
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            activeLabel={activeLauncherLabel}
            moduleTitle="កាលវិភាគ"
          />

          <section className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 shadow-xs space-y-4">

        {/* Locked Notice */}
        {((subTab === 'emp' && !canEditEmpTimetable) ||
          (subTab === 'time' && !canEditDailyTime)) && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs font-semibold">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Admin មិនទាន់បើកសិទ្ធិឱ្យបុគ្គលិកកែប្រែកាលវិភាគដោយខ្លួនឯងទេ (អាចមើល និងទាញយកកាលវិភាគជា PDF/Excel បាន)។
            </span>
          </div>
        )}

        {/* ================= SUBTAB 1: EMPLOYEE TIMETABLE ================= */}
        {subTab === 'emp' && (
          <div className="space-y-3">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-end justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-end gap-2.5 flex-1">
                <div className="min-w-[220px] flex-1 max-w-xs">
                  <label className="block font-bold text-slate-700 mb-1">
                    កាលវិភាគរបស់លោក/លោកស្រី៖
                  </label>
                  <select
                    value={selectedEmp}
                    disabled={!user.isAdmin}
                    onChange={(e) => setSelectedEmp(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-bold text-blue-900 disabled:bg-slate-100"
                  >
                    {user.isAdmin ? (
                      employees.map((e) => (
                        <option key={e.id} value={e.nameKh}>
                          {e.nameKh} {e.duty ? `(${e.duty})` : ''}
                        </option>
                      ))
                    ) : (
                      <option value={user.nameKh}>{user.nameKh}</option>
                    )}
                  </select>
                </div>

                {canEditEmpTimetable && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveEmpTimetable}
                    className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold shadow-xs"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'កំពុងរក្សាទុក...' : '💾 រក្សាទុកកាលវិភាគ'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <ExportActionBar
                  onExportExcel={handleExportEmpExcel}
                  onImportExcelFile={
                    user.isAdmin
                      ? async (file) => {
                          const rows = await readExcelFileToObjects(file);
                          if (!rows.length) {
                            notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                            return;
                          }
                          const res = await apiPost<{ success: boolean; message: string }>('/api/timetable/import', {
                            isAdmin: true,
                            rows,
                          });
                          notify(res.message, res.success ? 'success' : 'error');
                          if (res.success) loadData();
                        }
                      : undefined
                  }
                  showImport={user.isAdmin}
                  printRef={empPdfRef}
                  fileName={`កាលវិភាគ_${selectedEmp}_${getTodayYMDLocal()}`}
                  orientation="landscape"
                  shareTitle={`កាលវិភាគបង្រៀន — ${selectedEmp}`}
                  shareText={`${orgInfo.orgName} • កាលវិភាគបង្រៀនប្រចាំសប្ដាហ៍`}
                  compact
                />
                <button
                  type="button"
                  onClick={loadData}
                  disabled={loading}
                  className="inline-flex items-center gap-1 bg-slate-200 hover:bg-slate-300 text-slate-800 px-3 py-1.5 rounded-xl font-semibold text-[11px]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>ទាញថ្មី</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-300 rounded-xl">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr>
                    <th
                      rowSpan={2}
                      className="border border-slate-300 bg-slate-200 px-2 py-1.5 text-center font-bold min-w-[66px]"
                    >
                      ម៉ោង/ថ្ងៃ
                    </th>
                    {TT_DAYS.map((d) => (
                      <th
                        key={d.k}
                        colSpan={2}
                        className="border border-slate-300 bg-slate-200 px-1 py-1 text-center font-bold"
                      >
                        {d.n}
                      </th>
                    ))}
                    <th
                      rowSpan={2}
                      className="border border-slate-300 bg-blue-100 px-2 py-1 text-center font-bold min-w-[115px] text-blue-950"
                    >
                      ចំនួនថ្ងៃមកធ្វើការ/
                      <br />
                      ចំនួនថ្នាក់
                    </th>
                  </tr>
                  <tr>
                    {TT_DAYS.map((d) => (
                      <React.Fragment key={d.k}>
                        <th className="border border-slate-300 bg-slate-100 px-1 py-1 text-center font-semibold">
                          មុខវិជ្ជា
                        </th>
                        <th className="border border-slate-300 bg-slate-100 px-1 py-1 text-center font-semibold">
                          ថ្នាក់
                        </th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {HOUR_SLOTS.map((slot) => {
                    let rowDays = 0;
                    const rowCls = new Set<string>();
                    TT_DAYS.forEach((d) => {
                      const cur = empCellMap[`${d.k}|${slot}`];
                      if (cur && (cur.subject || cur.gradeClass)) {
                        rowDays++;
                        if (cur.gradeClass) rowCls.add(cur.gradeClass);
                      }
                    });
                    return (
                      <tr key={slot} className="hover:bg-slate-50/70">
                        <td className="border border-slate-300 bg-slate-50 px-1.5 py-1 text-center font-bold font-mono-num whitespace-nowrap">
                          {slot}
                        </td>
                        {TT_DAYS.map((d) => {
                          const cur = empCellMap[`${d.k}|${slot}`] || {
                            subject: '',
                            gradeClass: '',
                          };
                          return (
                            <React.Fragment key={d.k}>
                              <td className="border border-slate-300 p-0.5">
                                <select
                                  disabled={!canEditEmpTimetable}
                                  value={cur.subject}
                                  onChange={(e) =>
                                    handleEmpCellChange(d.k, slot, 'subject', e.target.value)
                                  }
                                  className="w-full min-w-[78px] px-1 py-0.5 border border-slate-200 rounded bg-white text-[10px] disabled:bg-slate-50"
                                >
                                  <option value="">-</option>
                                  {subjectOptions.map((s) => (
                                    <option key={s} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="border border-slate-300 p-0.5">
                                <select
                                  disabled={!canEditEmpTimetable}
                                  value={cur.gradeClass}
                                  onChange={(e) =>
                                    handleEmpCellChange(d.k, slot, 'gradeClass', e.target.value)
                                  }
                                  className="w-full min-w-[54px] px-1 py-0.5 border border-slate-200 rounded bg-white text-[10px] font-bold text-blue-900 disabled:bg-slate-50"
                                >
                                  <option value="">-</option>
                                  {TT_CLASSES.map((c) => (
                                    <option key={c} value={c}>
                                      {formatClassKhDisplay(c)}
                                    </option>
                                  ))}
                                </select>
                              </td>
                            </React.Fragment>
                          );
                        })}
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1 text-center font-bold whitespace-nowrap tabular-nums">
                          {rowDays
                            ? `${toKhmerNum(rowDays)} ថ្ងៃ / ${toKhmerNum(rowCls.size)} ថ្នាក់`
                            : '-'}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-blue-100/80 font-bold text-blue-950">
                    <td className="border border-slate-300 px-2 py-1.5 text-center">
                      សរុបម៉ោង/
                      <br />
                      ថ្នាក់សរុប
                    </td>
                    {TT_DAYS.map((d) => (
                      <React.Fragment key={d.k}>
                        <td className="border border-slate-300 px-1 py-1 text-center tabular-nums">
                          {toKhmerNum(empStats.dayHours[d.k])} ម៉
                        </td>
                        <td className="border border-slate-300 px-1 py-1 text-center tabular-nums">
                          {toKhmerNum(empStats.dayClasses[d.k].size)} ថ្ន
                        </td>
                      </React.Fragment>
                    ))}
                    <td className="border border-slate-300 px-2 py-1 text-center whitespace-nowrap tabular-nums">
                      {toKhmerNum(empStats.weekDays.size)} ថ្ងៃ /{' '}
                      {toKhmerNum(empStats.grandHours)} ម៉ /{' '}
                      {toKhmerNum(empStats.weekClasses.size)} ថ្នាក់
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Clean Printable Target for Employee PDF */}
            <div
              style={{ position: 'fixed', left: '-99999px', top: 0, width: '1120px' }}
              aria-hidden="true"
            >
              <div ref={empPdfRef} className="bg-white p-6 text-slate-900">
                <div className="text-center font-muol text-sm mb-1">{orgInfo.orgName}</div>
                <div className="text-center font-bold text-xs mb-3">
                  កាលវិភាគបង្រៀន/ធ្វើការរបស់លោក/លោកស្រី៖ {selectedEmp}
                </div>
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                        ម៉ោង/ថ្ងៃ
                      </th>
                      {TT_DAYS.map((d) => (
                        <th key={d.k} colSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                          {d.n}
                        </th>
                      ))}
                      <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                        ថ្ងៃ/ថ្នាក់
                      </th>
                    </tr>
                    <tr>
                      {TT_DAYS.map((d) => (
                        <React.Fragment key={d.k}>
                          <th className="border border-slate-700 bg-slate-50 p-1">មុខវិជ្ជា</th>
                          <th className="border border-slate-700 bg-slate-50 p-1">ថ្នាក់</th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {HOUR_SLOTS.map((slot) => {
                      let rowDays = 0;
                      const rowCls = new Set<string>();
                      TT_DAYS.forEach((d) => {
                        const cur = empCellMap[`${d.k}|${slot}`];
                        if (cur && (cur.subject || cur.gradeClass)) {
                          rowDays++;
                          if (cur.gradeClass) rowCls.add(cur.gradeClass);
                        }
                      });
                      return (
                        <tr key={slot}>
                          <td className="border border-slate-700 p-1 text-center font-bold">{slot}</td>
                          {TT_DAYS.map((d) => {
                            const cur = empCellMap[`${d.k}|${slot}`];
                            return (
                              <React.Fragment key={d.k}>
                                <td className="border border-slate-700 p-1 text-center">
                                  {cur?.subject || ''}
                                </td>
                                <td className="border border-slate-700 p-1 text-center font-bold">
                                  {cur?.gradeClass ? formatClassKhDisplay(cur.gradeClass) : ''}
                                </td>
                              </React.Fragment>
                            );
                          })}
                          <td className="border border-slate-700 p-1 text-center font-bold">
                            {rowDays
                              ? `${toKhmerNum(rowDays)} ថ្ងៃ / ${toKhmerNum(rowCls.size)} ថ្នាក់`
                              : ''}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-100 font-bold">
                      <td className="border border-slate-700 p-1 text-center">សរុប</td>
                      {TT_DAYS.map((d) => (
                        <React.Fragment key={d.k}>
                          <td className="border border-slate-700 p-1 text-center">
                            {toKhmerNum(empStats.dayHours[d.k])}
                          </td>
                          <td className="border border-slate-700 p-1 text-center">
                            {toKhmerNum(empStats.dayClasses[d.k].size)}
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="border border-slate-700 p-1 text-center">
                        {toKhmerNum(empStats.weekDays.size)} ថ្ងៃ / {toKhmerNum(empStats.grandHours)} ម៉ /{' '}
                        {toKhmerNum(empStats.weekClasses.size)} ថ្នាក់
                      </td>
                    </tr>
                  </tbody>
                </table>
                {(() => {
                  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
                  return (
                    <div className="flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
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
          </div>
        )}

        {/* ================= SUBTAB 2: CLASS TIMETABLE ================= */}
        {subTab === 'class' && (
          <div className="space-y-3">
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex flex-wrap items-end justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-end gap-2.5 flex-1">
                <div className="min-w-[210px]">
                  <label className="block font-bold text-blue-900 mb-1">
                    កាលវិភាគប្រចាំសប្ដាហ៍ថ្នាក់៖
                  </label>
                  <select
                    value={selectedClass}
                    onChange={(e) => setSelectedClass(e.target.value)}
                    className="w-full px-3 py-2 border border-blue-300 rounded-xl bg-white font-bold text-blue-900"
                  >
                    {TT_CLASSES.map((c) => (
                      <option key={c} value={c}>
                        ថ្នាក់ {formatClassKhDisplay(c)} ({c})
                      </option>
                    ))}
                  </select>
                </div>

                {user.isAdmin && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveClassTimetable}
                    className="inline-flex items-center gap-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold shadow-xs"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'កំពុងរក្សាទុក...' : '💾 រក្សាទុកការកែប្រែថ្នាក់នេះ (Admin)'}</span>
                  </button>
                )}
              </div>

              <ExportActionBar
                onExportExcel={handleExportClassExcel}
                onImportExcelFile={
                  user.isAdmin
                    ? async (file) => {
                        const rows = await readExcelFileToObjects(file);
                        if (!rows.length) {
                          notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                          return;
                        }
                        const confirmed = await confirmReplaceOnImport(confirmAction, 'កាលវិភាគបង្រៀន');
                        if (!confirmed) return;
                        const res = await apiPost<{ success: boolean; message: string }>('/api/timetable/import', {
                          isAdmin: true,
                          rows,
                          mode: 'replace',
                        });
                        notify(res.message, res.success ? 'success' : 'error');
                        if (res.success) loadData();
                      }
                    : undefined
                }
                showImport={user.isAdmin}
                printRef={classPdfRef}
                fileName={`កាលវិភាគថ្នាក់_${selectedClass}_${getTodayYMDLocal()}`}
                orientation="landscape"
                shareTitle={`កាលវិភាគថ្នាក់ ${formatClassKhDisplay(selectedClass)}`}
                shareText={`${orgInfo.orgName} • កាលវិភាគបង្រៀនតាមថ្នាក់`}
                clearModuleKey="timetable"
                clearModuleLabel="កាលវិភាគបង្រៀន"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={loadData}
                compact
              />
            </div>

            <div className="overflow-x-auto border border-slate-300 rounded-xl">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr>
                    <th
                      rowSpan={2}
                      className="border border-slate-300 bg-slate-200 px-2 py-1.5 text-center font-bold min-w-[66px]"
                    >
                      ម៉ោង/ថ្ងៃ
                    </th>
                    {TT_DAYS.map((d) => (
                      <th
                        key={d.k}
                        colSpan={2}
                        className="border border-slate-300 bg-slate-200 px-1 py-1 text-center font-bold"
                      >
                        {d.n}
                      </th>
                    ))}
                    <th
                      rowSpan={2}
                      className="border border-slate-300 bg-blue-100 px-2 py-1 text-center font-bold min-w-[115px] text-blue-950"
                    >
                      ចំនួនថ្ងៃមកធ្វើការ/
                      <br />
                      ចំនួនគ្រូ
                    </th>
                  </tr>
                  <tr>
                    {TT_DAYS.map((d) => (
                      <React.Fragment key={d.k}>
                        <th className="border border-slate-300 bg-slate-100 px-1 py-1 text-center font-semibold">
                          មុខវិជ្ជា
                        </th>
                        <th className="border border-slate-300 bg-slate-100 px-1 py-1 text-center font-semibold">
                          ឈ្មោះគ្រូ
                        </th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {HOUR_SLOTS.map((slot) => {
                    let rowDays = 0;
                    const rowTea = new Set<string>();
                    TT_DAYS.forEach((d) => {
                      const cur = classCellMap[`${d.k}|${slot}`];
                      if (cur && (cur.subject || cur.employee)) {
                        rowDays++;
                        if (cur.employee) rowTea.add(cur.employee);
                      }
                    });
                    return (
                      <tr key={slot} className="hover:bg-slate-50/70">
                        <td className="border border-slate-300 bg-slate-50 px-1.5 py-1 text-center font-bold font-mono-num whitespace-nowrap">
                          {slot}
                        </td>
                        {TT_DAYS.map((d) => {
                          const cur = classCellMap[`${d.k}|${slot}`] || {
                            subject: '',
                            employee: '',
                          };
                          return (
                            <React.Fragment key={d.k}>
                              {user.isAdmin ? (
                                <>
                                  <td className="border border-slate-300 p-0.5">
                                    <select
                                      value={cur.subject}
                                      onChange={(e) =>
                                        handleClassCellChange(d.k, slot, 'subject', e.target.value)
                                      }
                                      className="w-full min-w-[78px] px-1 py-0.5 border border-slate-200 rounded bg-white text-[10px]"
                                    >
                                      <option value="">-</option>
                                      {subjectOptions.map((s) => (
                                        <option key={s} value={s}>
                                          {s}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="border border-slate-300 p-0.5">
                                    <select
                                      value={cur.employee}
                                      onChange={(e) =>
                                        handleClassCellChange(d.k, slot, 'employee', e.target.value)
                                      }
                                      className="w-full min-w-[88px] px-1 py-0.5 border border-slate-200 rounded bg-white text-[10px] font-semibold text-slate-900"
                                    >
                                      <option value="">-</option>
                                      {employees.map((emp) => (
                                        <option key={emp.id} value={emp.nameKh}>
                                          {emp.nameKh}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="border border-slate-300 px-1.5 py-1 text-center">
                                    {cur.subject || '-'}
                                  </td>
                                  <td className="border border-slate-300 px-1.5 py-1 text-center font-bold text-slate-900 whitespace-nowrap">
                                    {cur.employee || '-'}
                                  </td>
                                </>
                              )}
                            </React.Fragment>
                          );
                        })}
                        <td className="border border-slate-300 bg-slate-50 px-2 py-1 text-center font-bold whitespace-nowrap tabular-nums">
                          {rowDays
                            ? `${toKhmerNum(rowDays)} ថ្ងៃ / ${toKhmerNum(rowTea.size)} គ្រូ`
                            : '-'}
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-blue-100/80 font-bold text-blue-950">
                    <td className="border border-slate-300 px-2 py-1.5 text-center">
                      សរុបមុខវិជ្ជា/
                      <br />
                      ចំនួនគ្រូ
                    </td>
                    {TT_DAYS.map((d) => (
                      <React.Fragment key={d.k}>
                        <td className="border border-slate-300 px-1 py-1 text-center tabular-nums">
                          {toKhmerNum(classStats.dayHours[d.k])} ម៉
                        </td>
                        <td className="border border-slate-300 px-1 py-1 text-center tabular-nums">
                          {toKhmerNum(classStats.dayTeachers[d.k].size)} គ្រូ
                        </td>
                      </React.Fragment>
                    ))}
                    <td className="border border-slate-300 px-2 py-1 text-center whitespace-nowrap tabular-nums">
                      {toKhmerNum(classStats.weekDays.size)} ថ្ងៃ /{' '}
                      {toKhmerNum(classStats.grandHours)} ម៉ /{' '}
                      {toKhmerNum(classStats.weekTeachers.size)} គ្រូ
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Clean Printable Target for Class PDF */}
            <div
              style={{ position: 'fixed', left: '-99999px', top: 0, width: '1120px' }}
              aria-hidden="true"
            >
              <div ref={classPdfRef} className="bg-white p-6 text-slate-900">
                <div className="text-center font-muol text-sm mb-1">{orgInfo.orgName}</div>
                <div className="text-center font-bold text-xs mb-3">
                  កាលវិភាគប្រចាំសប្ដាហ៍ថ្នាក់៖ {formatClassKhDisplay(selectedClass)} ({selectedClass})
                </div>
                <table className="w-full border-collapse text-[10px]">
                  <thead>
                    <tr>
                      <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                        ម៉ោង/ថ្ងៃ
                      </th>
                      {TT_DAYS.map((d) => (
                        <th key={d.k} colSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                          {d.n}
                        </th>
                      ))}
                      <th rowSpan={2} className="border border-slate-700 bg-slate-100 p-1">
                        ថ្ងៃ/គ្រូ
                      </th>
                    </tr>
                    <tr>
                      {TT_DAYS.map((d) => (
                        <React.Fragment key={d.k}>
                          <th className="border border-slate-700 bg-slate-50 p-1">មុខវិជ្ជា</th>
                          <th className="border border-slate-700 bg-slate-50 p-1">ឈ្មោះគ្រូ</th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {HOUR_SLOTS.map((slot) => {
                      let rowDays = 0;
                      const rowTea = new Set<string>();
                      TT_DAYS.forEach((d) => {
                        const cur = classCellMap[`${d.k}|${slot}`];
                        if (cur && (cur.subject || cur.employee)) {
                          rowDays++;
                          if (cur.employee) rowTea.add(cur.employee);
                        }
                      });
                      return (
                        <tr key={slot}>
                          <td className="border border-slate-700 p-1 text-center font-bold">{slot}</td>
                          {TT_DAYS.map((d) => {
                            const cur = classCellMap[`${d.k}|${slot}`];
                            return (
                              <React.Fragment key={d.k}>
                                <td className="border border-slate-700 p-1 text-center">
                                  {cur?.subject || ''}
                                </td>
                                <td className="border border-slate-700 p-1 text-center font-bold">
                                  {cur?.employee || ''}
                                </td>
                              </React.Fragment>
                            );
                          })}
                          <td className="border border-slate-700 p-1 text-center font-bold">
                            {rowDays
                              ? `${toKhmerNum(rowDays)} ថ្ងៃ / ${toKhmerNum(rowTea.size)} គ្រូ`
                              : ''}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-slate-100 font-bold">
                      <td className="border border-slate-700 p-1 text-center">សរុប</td>
                      {TT_DAYS.map((d) => (
                        <React.Fragment key={d.k}>
                          <td className="border border-slate-700 p-1 text-center">
                            {toKhmerNum(classStats.dayHours[d.k])}
                          </td>
                          <td className="border border-slate-700 p-1 text-center">
                            {toKhmerNum(classStats.dayTeachers[d.k].size)}
                          </td>
                        </React.Fragment>
                      ))}
                      <td className="border border-slate-700 p-1 text-center">
                        {toKhmerNum(classStats.weekDays.size)} ថ្ងៃ / {toKhmerNum(classStats.grandHours)} ម៉ /{' '}
                        {toKhmerNum(classStats.weekTeachers.size)} គ្រូ
                      </td>
                    </tr>
                  </tbody>
                </table>
                {(() => {
                  const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
                  return (
                    <div className="flex justify-end pt-4 pr-4 text-[11px] leading-relaxed text-slate-900">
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
          </div>
        )}

        {/* ================= SUBTAB 3: ADMIN ALL SUMMARY ================= */}
        {subTab === 'all' && user.isAdmin && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-blue-900 text-sm">
                📊 តារាងសរុបរួមកាលវិភាគបង្រៀនទូទាំងសាលា
              </h3>
              <ExportActionBar
                onExportExcel={() => {
                  const rows = entries.map((e, i) => ({
                    'ល.រ': i + 1,
                    បុគ្គលិក: e.employee,
                    ថ្ងៃ: e.day,
                    ម៉ោង: e.hourSlot,
                    មុខវិជ្ជា: e.subject,
                    ថ្នាក់: formatClassKhDisplay(e.gradeClass),
                  }));
                  exportObjectsToExcel(rows, 'AllTimetables', `កាលវិភាគសរុបរួម_${getTodayYMDLocal()}.xlsx`);
                }}
                onImportExcelFile={async (file) => {
                  const rows = await readExcelFileToObjects(file);
                  if (!rows.length) {
                    notify('មិនមានទិន្នន័យក្នុងឯកសារ Excel ទេ!', 'warning');
                    return;
                  }
                  const confirmed = await confirmReplaceOnImport(confirmAction, 'កាលវិភាគបង្រៀន');
                  if (!confirmed) return;
                  const res = await apiPost<{ success: boolean; message: string }>('/api/timetable/import', {
                    isAdmin: true,
                    rows,
                    mode: 'replace',
                  });
                  notify(res.message, res.success ? 'success' : 'error');
                  if (res.success) loadData();
                }}
                showImport={user.isAdmin}
                printRef={allPdfRef}
                fileName={`កាលវិភាគសរុបរួម_${getTodayYMDLocal()}`}
                orientation="landscape"
                shareTitle="កាលវិភាគបង្រៀនសរុបរួម — វិទ្យាល័យ ស្រែណូយ"
                shareText={`ម៉ោងបង្រៀនសរុប ${entries.length} ម៉ោង`}
                clearModuleKey="timetable"
                clearModuleLabel="កាលវិភាគបង្រៀន"
                userForClear={user}
                canClearOnExport={user.isAdmin}
                onAfterClear={loadData}
                compact
              />
            </div>

            <div ref={allPdfRef} className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-white">
              {/* Summary by Employee */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-blue-50 px-3 py-2 font-bold text-xs text-blue-900 border-b border-slate-200">
                  👨‍🏫 សង្ខេបតាមបុគ្គលិក ({toKhmerNum(allEmpSummaries.length)} នាក់)
                </div>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="official-table">
                    <thead className="sticky top-0">
                      <tr>
                        <th className="w-10">ល.រ</th>
                        <th>ឈ្មោះបុគ្គលិក</th>
                        <th>ថ្ងៃមកធ្វើការ</th>
                        <th>ម៉ោង/សប្ដាហ៍</th>
                        <th>ថ្នាក់បង្រៀន</th>
                        <th className="w-20">មើល/កែ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allEmpSummaries.map((item) => (
                        <tr key={item.nameKh}>
                          <td className="text-center tabular-nums">{toKhmerNum(item.no)}</td>
                          <td className="font-bold whitespace-nowrap">{item.nameKh}</td>
                          <td className="text-center tabular-nums">{toKhmerNum(item.dayCount)}</td>
                          <td className="text-center font-bold text-blue-700 tabular-nums">
                            {toKhmerNum(item.hourCount)} ម៉
                          </td>
                          <td className="text-[11px]">{item.classesText}</td>
                          <td className="text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedEmp(item.nameKh);
                                setSubTab('emp');
                              }}
                              className="bg-blue-700 hover:bg-blue-800 text-white px-2 py-0.5 rounded text-[10px] font-bold"
                            >
                              កែ/មើល
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Summary by Class */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-indigo-50 px-3 py-2 font-bold text-xs text-indigo-900 border-b border-slate-200">
                  🏫 សង្ខេបតាមថ្នាក់រៀន ({toKhmerNum(allClassSummaries.length)} ថ្នាក់)
                </div>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="official-table">
                    <thead className="sticky top-0">
                      <tr>
                        <th>ថ្នាក់</th>
                        <th>ម៉ោងសរុប</th>
                        <th>ចំនួនគ្រូ</th>
                        <th>មុខវិជ្ជា</th>
                        <th className="w-20">មើល/កែ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allClassSummaries.map((item) => (
                        <tr key={item.code}>
                          <td className="font-bold text-center whitespace-nowrap">
                            {item.display}
                          </td>
                          <td className="text-center font-bold text-indigo-700 tabular-nums">
                            {toKhmerNum(item.hourCount)} ម៉
                          </td>
                          <td className="text-center tabular-nums">
                            {toKhmerNum(item.teacherCount)} គ្រូ
                          </td>
                          <td className="text-[11px]">{item.subjectsText}</td>
                          <td className="text-center">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClass(item.code);
                                setSubTab('class');
                              }}
                              className="bg-indigo-700 hover:bg-indigo-800 text-white px-2 py-0.5 rounded text-[10px] font-bold"
                            >
                              កែ/មើល
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {(() => {
                const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
                return (
                  <div className="hidden print:flex lg:col-span-2 justify-end pt-3 pr-4 text-[11px] leading-relaxed text-slate-900">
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

        {/* ================= SUBTAB 4: DAILY CHECK-IN / CHECK-OUT TIMES ================= */}
        {subTab === 'time' && (
          <div className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3 text-xs">
              <div className="flex-1 min-w-[220px]">
                <label className="block font-bold text-slate-700 mb-1">
                  ជ្រើសរើសបុគ្គលិកដើម្បីមើល / កែប្រែម៉ោងចូល-ចេញ
                </label>
                <select
                  value={timeTarget}
                  disabled={!user.isAdmin}
                  onChange={(e) => setTimeTarget(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold disabled:bg-slate-100"
                >
                  {user.isAdmin ? (
                    <>
                      <option value="ALL">🌐 កាលវិភាគរួម (ALL)</option>
                      {employees.map((e) => (
                        <option key={e.id} value={e.nameKh}>
                          👤 {e.nameKh} {e.duty ? `(${e.duty})` : ''}
                        </option>
                      ))}
                    </>
                  ) : (
                    <option value={user.nameKh}>👤 {user.nameKh}</option>
                  )}
                </select>
              </div>

              {timeTarget !== 'ALL' && (
                <div className="flex-1 min-w-[220px]">
                  <label className="block font-bold text-slate-700 mb-1">
                    ថ្ងៃឈប់ពិសេស (YYYY-MM-DD, បំបែកដោយក្បៀស)
                  </label>
                  <input
                    type="text"
                    disabled={!canEditDailyTime}
                    value={editOffDates}
                    onChange={(e) => setEditOffDates(e.target.value)}
                    placeholder="ឧ. 2026-11-28, 2026-12-05"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono-num disabled:bg-slate-100"
                  />
                </div>
              )}

              {user.isAdmin && timeTarget !== 'ALL' && (
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-red-200 font-semibold text-red-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDenied}
                    onChange={(e) => setEditDenied(e.target.checked)}
                    className="w-4 h-4 accent-red-600"
                  />
                  <span>បិទសិទ្ធិចុះវត្តមាន</span>
                </label>
              )}

              {canEditDailyTime && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveDailyTimes}
                  className="inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white px-5 py-2 rounded-xl font-bold shadow-xs"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{saving ? 'កំពុងរក្សាទុក...' : '💾 រក្សាទុកម៉ោងវត្តមាន'}</span>
                </button>
              )}
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="official-table">
                <thead>
                  <tr>
                    <th>ថ្ងៃ</th>
                    <th className="text-center">ឈប់ពេញថ្ងៃ</th>
                    <th className="text-center">ឈប់ព្រឹក</th>
                    <th>ចូលព្រឹក</th>
                    <th>ចេញព្រឹក</th>
                    <th className="text-center">ឈប់រសៀល</th>
                    <th>ចូលរសៀល</th>
                    <th>ចេញរសៀល</th>
                  </tr>
                </thead>
                <tbody>
                  {KH_DAYS.map((dayName, dIdx) => {
                    const ds = String(dIdx);
                    const row = editDays[ds] || emptyDayRule();
                    const disM = !canEditDailyTime || Boolean(row.isOff) || Boolean(row.morningOff);
                    const disA = !canEditDailyTime || Boolean(row.isOff) || Boolean(row.afternoonOff);
                    return (
                      <tr key={ds} className={row.isOff ? 'bg-red-50/60' : ''}>
                        <td className="font-bold whitespace-nowrap">ថ្ងៃ{dayName}</td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            disabled={!canEditDailyTime}
                            checked={Boolean(row.isOff)}
                            onChange={(e) => updateDayRule(ds, { isOff: e.target.checked })}
                            className="w-4 h-4 accent-red-600"
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            disabled={!canEditDailyTime || Boolean(row.isOff)}
                            checked={Boolean(row.morningOff)}
                            onChange={(e) => updateDayRule(ds, { morningOff: e.target.checked })}
                            className="w-4 h-4"
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            disabled={disM}
                            value={row.morningIn || '07:00'}
                            onChange={(e) => updateDayRule(ds, { morningIn: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded-lg bg-white font-mono-num text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            disabled={disM}
                            value={row.morningOut || '11:30'}
                            onChange={(e) => updateDayRule(ds, { morningOut: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded-lg bg-white font-mono-num text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td className="text-center">
                          <input
                            type="checkbox"
                            disabled={!canEditDailyTime || Boolean(row.isOff)}
                            checked={Boolean(row.afternoonOff)}
                            onChange={(e) => updateDayRule(ds, { afternoonOff: e.target.checked })}
                            className="w-4 h-4"
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            disabled={disA}
                            value={row.afternoonIn || '13:30'}
                            onChange={(e) => updateDayRule(ds, { afternoonIn: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded-lg bg-white font-mono-num text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td>
                          <input
                            type="time"
                            disabled={disA}
                            value={row.afternoonOut || '17:00'}
                            onChange={(e) => updateDayRule(ds, { afternoonOut: e.target.value })}
                            className="px-2 py-1 border border-slate-300 rounded-lg bg-white font-mono-num text-xs disabled:bg-slate-100"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Admin Summary of All Employee Daily Schedules */}
            {user.isAdmin && (
              <div className="space-y-2 pt-3 border-t border-slate-200">
                <h3 className="font-bold text-slate-800 text-xs md:text-sm flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-blue-700" />
                  <span>👥 តារាងសង្ខេបម៉ោងចូល-ចេញបុគ្គលិកទាំងអស់ (Admin)</span>
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-80 overflow-y-auto">
                  <table className="official-table text-[11px]">
                    <thead className="sticky top-0">
                      <tr>
                        <th>បុគ្គលិក</th>
                        {KH_DAYS.map((dn) => (
                          <th key={dn}>{dn}</th>
                        ))}
                        <th className="w-16">កែ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {employees.map((emp) => (
                        <tr key={emp.id}>
                          <td className="font-bold whitespace-nowrap">
                            {emp.nameKh}
                            {emp.isDenied && (
                              <span className="ml-1 px-1 py-0.5 bg-red-100 text-red-700 rounded text-[9px]">
                                បិទ
                              </span>
                            )}
                          </td>
                          {KH_DAYS.map((_, dIdx) => {
                            const r = emp.days?.[String(dIdx)];
                            if (!r || r.isOff) {
                              return (
                                <td key={dIdx} className="text-center text-red-600 font-bold">
                                  OFF
                                </td>
                              );
                            }
                            return (
                              <td key={dIdx} className="font-mono-num text-[10px] leading-tight whitespace-nowrap text-center">
                                <div>
                                  {r.morningOff ? 'ព្រឹក:OFF' : `${r.morningIn || '-'}-${r.morningOut || '-'}`}
                                </div>
                                <div>
                                  {r.afternoonOff
                                    ? 'រសៀល:OFF'
                                    : `${r.afternoonIn || '-'}-${r.afternoonOut || '-'}`}
                                </div>
                              </td>
                            );
                          })}
                          <td className="text-center">
                            <button
                              type="button"
                              onClick={() => setTimeTarget(emp.nameKh)}
                              className="inline-flex items-center gap-0.5 bg-blue-700 hover:bg-blue-800 text-white px-2 py-1 rounded text-[10px] font-semibold"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>កែ</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
