import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpenCheck,
  CalendarClock,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type { OrgInfo, SubjectLessonProgressRecord, UserSession } from '../types';
import { apiDelete, apiGet, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import {
  getKhmerFormattedDates,
  isLeadershipOrAdmin,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';

interface HomeroomLessonProgressSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  classes: string[];
  selectedClass: string;
}

interface ScheduleSubjectGroup {
  subject: string;
  classes: string[];
  teachers: string[];
  periodsCount: number;
}

interface DraftSubjectProgressRow {
  id: string;
  subject: string;
  teacherName: string;
  scheduledClasses: string[];
  totalLessons: number | '';
  classTaughtInputs: Record<string, string>; // '' if unentered, numeric string if entered
  note: string;
  fromSchedule: boolean;
  savedOnServer: boolean;
  dirty: boolean;
  updatedAt?: string;
  updatedBy?: string;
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

function computeRowStats(row: DraftSubjectProgressRow) {
  const totalLessons = Number(row.totalLessons) || 0;
  const entered: Array<{ className: string; count: number }> = [];

  row.scheduledClasses.forEach((cls) => {
    const raw = row.classTaughtInputs[cls];
    if (raw !== undefined && raw !== '') {
      const num = Math.max(0, Math.floor(Number(raw) || 0));
      entered.push({ className: cls, count: num });
    }
  });

  if (entered.length === 0) {
    return {
      hasData: false,
      maxCount: null as number | null,
      maxClasses: [] as string[],
      maxPercent: null as number | null,
      minCount: null as number | null,
      minClasses: [] as string[],
      minPercent: null as number | null,
      filledClassCount: 0,
    };
  }

  let maxCount = -Infinity;
  let minCount = Infinity;
  entered.forEach((e) => {
    if (e.count > maxCount) maxCount = e.count;
    if (e.count < minCount) minCount = e.count;
  });

  const maxClasses = entered.filter((e) => e.count === maxCount).map((e) => e.className);
  const minClasses = entered.filter((e) => e.count === minCount).map((e) => e.className);

  const maxPercent =
    totalLessons > 0 ? Math.min(100, Math.round((maxCount / totalLessons) * 1000) / 10) : null;
  const minPercent =
    totalLessons > 0 ? Math.min(100, Math.round((minCount / totalLessons) * 1000) / 10) : null;

  return {
    hasData: true,
    maxCount,
    maxClasses,
    maxPercent,
    minCount,
    minClasses,
    minPercent,
    filledClassCount: entered.length,
  };
}

function formatPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '-';
  return `${pct.toFixed(1)}%`;
}

export function HomeroomLessonProgressSection({
  user,
  orgInfo,
  academicYear,
  classes,
  selectedClass,
}: HomeroomLessonProgressSectionProps) {
  const { notify, confirmAction } = useUi();
  const isLeader = isLeadershipOrAdmin(user);
  const printWrapRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(true);
  const [savingAll, setSavingAll] = useState(false);
  const [savingRowId, setSavingRowId] = useState<string | null>(null);
  const [rows, setRows] = useState<DraftSubjectProgressRow[]>([]);
  const [scheduleSubjects, setScheduleSubjects] = useState<ScheduleSubjectGroup[]>([]);
  const [myScheduleSubjects, setMyScheduleSubjects] = useState<ScheduleSubjectGroup[]>([]);
  const [serverIsLeader, setServerIsLeader] = useState<boolean>(isLeader);
  const isLeaderEffective = isLeader || serverIsLeader;

  const [scopeMode, setScopeMode] = useState<'ALL' | 'MINE'>(() =>
    isLeader ? 'ALL' : 'MINE'
  );
  const [localClassFilter, setLocalClassFilter] = useState<string>(selectedClass || 'ALL');
  const [searchQ, setSearchQ] = useState('');

  // Add custom subject / extra class modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState('');
  const [newTeacherName, setNewTeacherName] = useState(user.nameKh || '');
  const [newTotalLessons, setNewTotalLessons] = useState('40');
  const [newSelectedClasses, setNewSelectedClasses] = useState<string[]>([]);
  const [extraClassDraftByRow, setExtraClassDraftByRow] = useState<Record<string, string>>({});

  useEffect(() => {
    if (selectedClass && selectedClass !== 'ALL') {
      setLocalClassFilter(selectedClass);
    }
  }, [selectedClass]);

  const mergeScheduleAndSaved = useCallback(
    (
      savedRecords: SubjectLessonProgressRecord[],
      schedList: ScheduleSubjectGroup[],
      restrictToScheduleOnly = false
    ): DraftSubjectProgressRow[] => {
      const schedBySubject = new Map<string, ScheduleSubjectGroup>();
      schedList.forEach((s) => schedBySubject.set(s.subject, s));

      const savedBySubject = new Map<string, SubjectLessonProgressRecord>();
      savedRecords.forEach((r) => savedBySubject.set(r.subject, r));

      const allSubjects = (
        restrictToScheduleOnly
          ? schedList.map((s) => s.subject)
          : Array.from(
              new Set([
                ...schedList.map((s) => s.subject),
                ...savedRecords.map((r) => r.subject),
              ])
            )
      ).sort((a, b) => a.localeCompare(b, 'km'));

      return allSubjects.map((subject, idx) => {
        const sched = schedBySubject.get(subject);
        const saved = savedBySubject.get(subject);

        const classMap = new Map<string, string>();
        for (const c of sched?.classes || []) {
          const k = normalizeClassCode(c);
          if (k && !classMap.has(k)) classMap.set(k, c);
        }
        if (!restrictToScheduleOnly) {
          for (const c of saved?.scheduledClasses || []) {
            const k = normalizeClassCode(c);
            if (k && !classMap.has(k)) classMap.set(k, c);
          }
        }
        const mergedClasses = Array.from(classMap.values()).sort((a, b) =>
          a.localeCompare(b, undefined, { numeric: true })
        );

        const classTaughtInputs: Record<string, string> = {};
        if (saved?.classTaughtCounts) {
          for (const [clsKey, val] of Object.entries(saved.classTaughtCounts)) {
            const matchedCls = mergedClasses.find(
              (c) => normalizeClassCode(c) === normalizeClassCode(clsKey)
            );
            if (matchedCls) {
              classTaughtInputs[matchedCls] = String(val);
            } else if (!restrictToScheduleOnly) {
              classTaughtInputs[clsKey] = String(val);
            }
          }
        }

        return {
          id: saved?.id || `LP-SCHED-${idx}-${subject}`,
          subject,
          teacherName: restrictToScheduleOnly
            ? user.nameKh || saved?.teacherName || (sched?.teachers || []).join(', ')
            : saved?.teacherName || (sched?.teachers || []).join(', '),
          scheduledClasses: mergedClasses,
          totalLessons: saved ? saved.totalLessons : '',
          classTaughtInputs,
          note: saved?.note || '',
          fromSchedule: Boolean(sched),
          savedOnServer: Boolean(saved),
          dirty: false,
          updatedAt: saved?.updatedAt,
          updatedBy: saved?.updatedBy,
        };
      });
    },
    [user.nameKh]
  );

  const loadLessonProgress = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiGet<{
        success: boolean;
        isLeader?: boolean;
        records: SubjectLessonProgressRecord[];
        scheduleSubjects: ScheduleSubjectGroup[];
        myScheduleSubjects: ScheduleSubjectGroup[];
      }>(
        `/api/homeroom/lesson-progress?academicYear=${encodeURIComponent(
          academicYear.trim()
        )}&userName=${encodeURIComponent(user.nameKh)}`
      );
      if (res.success) {
        const leaderFlag = Boolean(res.isLeader ?? isLeader);
        setServerIsLeader(leaderFlag);
        const sched = res.scheduleSubjects || [];
        const mySched = res.myScheduleSubjects || [];
        setScheduleSubjects(sched);
        setMyScheduleSubjects(mySched);
        if (!leaderFlag) {
          setScopeMode('MINE');
        }
        setRows(
          mergeScheduleAndSaved(
            res.records || [],
            leaderFlag ? sched : mySched,
            !leaderFlag
          )
        );
      }
    } catch (err: any) {
      notify(err?.message || 'មិនអាចទាញទិន្នន័យភាគរយមេរៀនបានទេ!', 'error');
    } finally {
      setLoading(false);
    }
  }, [academicYear, user.nameKh, isLeader, mergeScheduleAndSaved, notify]);

  useEffect(() => {
    loadLessonProgress();
  }, [loadLessonProgress]);

  const myScheduleBySubject = useMemo(() => {
    const map = new Map<string, ScheduleSubjectGroup>();
    myScheduleSubjects.forEach((s) => map.set(s.subject, s));
    return map;
  }, [myScheduleSubjects]);

  const mySubjectNames = useMemo(
    () => new Set(myScheduleSubjects.map((s) => s.subject)),
    [myScheduleSubjects]
  );

  const allAvailableClasses = useMemo(() => {
    const map = new Map<string, string>();
    if (isLeaderEffective) {
      classes.forEach((c) => {
        const k = normalizeClassCode(c);
        if (k && !map.has(k)) map.set(k, c);
      });
    }
    rows.forEach((r) =>
      r.scheduledClasses.forEach((c) => {
        const k = normalizeClassCode(c);
        if (k && !map.has(k)) map.set(k, c);
      })
    );
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [classes, rows, isLeaderEffective]);

  const visibleRows = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    const effectiveMine = !isLeaderEffective || scopeMode === 'MINE';
    return rows
      .filter((r) => {
        if (effectiveMine && !mySubjectNames.has(r.subject)) {
          return false;
        }
        return true;
      })
      .map((r) => {
        if (!effectiveMine) return r;
        const mySched = myScheduleBySubject.get(r.subject);
        if (!mySched) return r;
        const myAllowedKeys = new Set(
          mySched.classes.map((c) => normalizeClassCode(c)).filter(Boolean)
        );
        return {
          ...r,
          scheduledClasses: r.scheduledClasses.filter((c) =>
            myAllowedKeys.has(normalizeClassCode(c))
          ),
        };
      })
      .filter((r) => {
        if (r.scheduledClasses.length === 0 && !isLeaderEffective) return false;
        if (localClassFilter !== 'ALL') {
          const targetKey = normalizeClassCode(localClassFilter);
          if (!r.scheduledClasses.some((c) => normalizeClassCode(c) === targetKey)) {
            return false;
          }
        }
        if (!q) return true;
        return `${r.subject} ${r.teacherName} ${r.scheduledClasses.join(' ')} ${r.note}`
          .toLowerCase()
          .includes(q);
      });
  }, [rows, scopeMode, isLeaderEffective, mySubjectNames, myScheduleBySubject, localClassFilter, searchQ]);

  const summaryKpis = useMemo(() => {
    let subjectsWithData = 0;
    let totalMaxPct = 0;
    let totalMinPct = 0;
    let pctCount = 0;
    visibleRows.forEach((r) => {
      const st = computeRowStats(r);
      if (st.hasData) subjectsWithData++;
      if (st.maxPercent !== null && st.minPercent !== null) {
        totalMaxPct += st.maxPercent;
        totalMinPct += st.minPercent;
        pctCount++;
      }
    });
    return {
      totalSubjects: visibleRows.length,
      subjectsWithData,
      avgMaxPct: pctCount > 0 ? totalMaxPct / pctCount : null,
      avgMinPct: pctCount > 0 ? totalMinPct / pctCount : null,
    };
  }, [visibleRows]);

  const updateRowField = (
    rowId: string,
    updater: (row: DraftSubjectProgressRow) => DraftSubjectProgressRow
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...updater(r), dirty: true } : r))
    );
  };

  const buildPayloadForRow = (row: DraftSubjectProgressRow) => {
    const counts: Record<string, number> = {};
    row.scheduledClasses.forEach((cls) => {
      const raw = row.classTaughtInputs[cls];
      if (raw !== undefined && raw !== '') {
        counts[cls] = Math.max(0, Math.floor(Number(raw) || 0));
      }
    });
    return {
      id: row.savedOnServer ? row.id : '',
      subject: row.subject,
      teacherName: row.teacherName,
      scheduledClasses: row.scheduledClasses,
      totalLessons: Math.max(0, Math.floor(Number(row.totalLessons) || 0)),
      classTaughtCounts: counts,
      note: row.note,
    };
  };

  const handleSaveSingleRow = async (row: DraftSubjectProgressRow) => {
    setSavingRowId(row.id);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        records?: SubjectLessonProgressRecord[];
      }>('/api/homeroom/lesson-progress/save', {
        academicYear: academicYear.trim(),
        userName: user.nameKh,
        record: buildPayloadForRow(row),
      });
      if (res.success && res.records) {
        setRows(
          mergeScheduleAndSaved(
            res.records,
            isLeaderEffective ? scheduleSubjects : myScheduleSubjects,
            !isLeaderEffective
          )
        );
        notify(res.message || `បានរក្សាទុកមុខវិជ្ជា «${row.subject}» ជោគជ័យ!`, 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកទិន្នន័យបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យមេរៀន!', 'error');
    } finally {
      setSavingRowId(null);
    }
  };

  const handleSaveAllRows = async () => {
    const toSave = visibleRows.filter(
      (r) =>
        r.dirty ||
        !r.savedOnServer ||
        Number(r.totalLessons) > 0 ||
        Object.values(r.classTaughtInputs).some((v) => v !== '')
    );
    if (toSave.length === 0) {
      notify('មិនមានទិន្នន័យត្រូវរក្សាទុកទេ!', 'info');
      return;
    }
    setSavingAll(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        records?: SubjectLessonProgressRecord[];
      }>('/api/homeroom/lesson-progress/save', {
        academicYear: academicYear.trim(),
        userName: user.nameKh,
        records: toSave.map(buildPayloadForRow),
      });
      if (res.success && res.records) {
        setRows(
          mergeScheduleAndSaved(
            res.records,
            isLeaderEffective ? scheduleSubjects : myScheduleSubjects,
            !isLeaderEffective
          )
        );
        notify(res.message || 'បានរក្សាទុកតារាងភាគរយមេរៀនទាំងអស់ជោគជ័យ!', 'success');
      } else {
        notify(res.message || 'មិនអាចរក្សាទុកទាំងអស់បានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
    } finally {
      setSavingAll(false);
    }
  };

  const handleDeleteRow = async (row: DraftSubjectProgressRow) => {
    if (!row.savedOnServer) {
      if (row.fromSchedule) {
        notify('មុខវិជ្ជានេះត្រូវបានទាញយកដោយស្វ័យប្រវត្តិពីកាលវិភាគ!', 'info');
        return;
      }
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      return;
    }
    const ok = await confirmAction(`តើអ្នកចង់លុបកំណត់ត្រាមុខវិជ្ជា «${row.subject}» មែនទេ?`);
    if (!ok) return;
    try {
      const res = await apiDelete<{ success: boolean; message?: string }>(
        `/api/homeroom/lesson-progress/${encodeURIComponent(row.id)}?userName=${encodeURIComponent(
          user.nameKh
        )}`
      );
      if (res.success) {
        notify(res.message || 'បានលុបរួចរាល់!', 'success');
        await loadLessonProgress();
      } else {
        notify(res.message || 'មិនអាចលុបបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការលុប!', 'error');
    }
  };

  const handleAddSubjectRow = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSubj = newSubjectName.trim();
    if (!cleanSubj) {
      notify('សូមបញ្ចូលឈ្មោះមុខវិជ្ជា!', 'warning');
      return;
    }
    if (rows.some((r) => r.subject === cleanSubj)) {
      notify(`មុខវិជ្ជា «${cleanSubj}» មានក្នុងតារាងរួចហើយ!`, 'warning');
      return;
    }
    const created: DraftSubjectProgressRow = {
      id: `LP-NEW-${Date.now()}`,
      subject: cleanSubj,
      teacherName: newTeacherName.trim(),
      scheduledClasses: [...newSelectedClasses].sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true })
      ),
      totalLessons: Math.max(0, Math.floor(Number(newTotalLessons) || 0)),
      classTaughtInputs: {},
      note: '',
      fromSchedule: false,
      savedOnServer: false,
      dirty: true,
    };
    setRows((prev) =>
      [...prev, created].sort((a, b) => a.subject.localeCompare(b.subject, 'km'))
    );
    setAddModalOpen(false);
    setNewSubjectName('');
    setNewSelectedClasses([]);
    await handleSaveSingleRow(created);
  };

  const handleSyncClassesFromSchedule = () => {
    void loadLessonProgress().then(() => {
      notify('បានទាញយកមុខវិជ្ជា និងថ្នាក់ទីដែលបង្រៀនពីកាលវិភាគឡើងវិញរួចរាល់!', 'success');
    });
  };

  const handleExportExcel = () => {
    const exportRows = visibleRows.map((row, idx) => {
      const st = computeRowStats(row);
      const classDetail = row.scheduledClasses
        .map((cls) => `${cls}: ${row.classTaughtInputs[cls] ?? '-'}`)
        .join(', ');
      return {
        'ល.រ': idx + 1,
        មុខវិជ្ជា: row.subject,
        'ថ្នាក់ទីដែលបង្រៀន (ទាញយកពីកាលវិភាគ)': row.scheduledClasses.join(', '),
        'លម្អិតមេរៀនតាមថ្នាក់': classDetail,
        ចំនួនមេរៀនសរុប: row.totalLessons === '' ? '' : Number(row.totalLessons),
        ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់នីមួយៗបានច្រើនបំផុត:
          st.maxCount !== null ? `${st.maxCount} (${st.maxClasses.join(', ')})` : '-',
        'ភាគរយ (ច្រើនបំផុត)': formatPct(st.maxPercent),
        ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់បានទាបបំផុត:
          st.minCount !== null ? `${st.minCount} (${st.minClasses.join(', ')})` : '-',
        'ភាគរយ (ទាបបំផុត)': formatPct(st.minPercent),
        គ្រូបង្រៀន: row.teacherName || '',
        សម្គាល់: row.note || '',
      };
    });
    exportObjectsToExcel(
      exportRows,
      'Lesson_Progress',
      `ស្រង់ភាគរយមេរៀនតាមមុខវិជ្ជា_${academicYear}.xlsx`
    );
  };

  const handlePrintOfficialReport = async () => {
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const bodyHtml = visibleRows
      .map((row, idx) => {
        const st = computeRowStats(row);
        const classBreakdown = row.scheduledClasses
          .map((cls) => {
            const val = row.classTaughtInputs[cls];
            return val !== undefined && val !== '' ? `${cls}(${val})` : cls;
          })
          .join(', ');
        return `
          <tr>
            <td class="c">${toKhmerNum(idx + 1)}</td>
            <td class="l b">${escapeHtml(row.subject)}</td>
            <td class="l">${escapeHtml(classBreakdown || '-')}</td>
            <td class="c b">${row.totalLessons !== '' ? toKhmerNum(row.totalLessons) : '-'}</td>
            <td class="c b">${st.maxCount !== null ? `${toKhmerNum(st.maxCount)} (${escapeHtml(st.maxClasses.join(', '))})` : '-'}</td>
            <td class="c b">${escapeHtml(formatPct(st.maxPercent))}</td>
            <td class="c b">${st.minCount !== null ? `${toKhmerNum(st.minCount)} (${escapeHtml(st.minClasses.join(', '))})` : '-'}</td>
            <td class="c b">${escapeHtml(formatPct(st.minPercent))}</td>
          </tr>
        `;
      })
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
<meta charset="utf-8" />
<title>តារាងស្រង់ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: "Khmer OS Siemreap", "Battambang", sans-serif; font-size: 11px; color: #0f172a; margin: 0; }
  .center { text-align: center; }
  .muol { font-family: "Khmer OS Muol Light", "Moul", serif; }
  table { width: 100%; border-collapse: collapse; margin-top: 10px; }
  th, td { border: 1px solid #334155; padding: 5px 6px; font-size: 10.5px; }
  th { background: #f1f5f9; font-weight: bold; text-align: center; }
  .c { text-align: center; }
  .l { text-align: left; }
  .b { font-weight: bold; }
  .sign-grid { display: flex; justify-content: space-between; margin-top: 20px; page-break-inside: avoid; }
  .sign-box { width: 32%; text-align: center; line-height: 1.6; }
</style>
</head>
<body>
  <div class="center muol" style="font-size:12px;">ព្រះរាជាណាចក្រកម្ពុជា<br/>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
  <div style="display:flex; justify-content:space-between; margin-top:6px;">
    <div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div style="text-align:right;">ឆ្នាំសិក្សា ${escapeHtml(academicYear)}</div>
  </div>
  <div class="center muol" style="font-size:13px; margin-top:8px;">
    តារាងស្រង់ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:36px;">ល.រ</th>
        <th>មុខវិជ្ជា</th>
        <th>ថ្នាក់ទីដែលបង្រៀន (ទាញយកពីកាលវិភាគ)</th>
        <th>ចំនួនមេរៀនសរុប</th>
        <th>ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់នីមួយៗបានច្រើនបំផុត</th>
        <th>ភាគរយ</th>
        <th>ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់បានទាបបំផុត</th>
        <th>ភាគរយ</th>
      </tr>
    </thead>
    <tbody>
      ${bodyHtml || '<tr><td colspan="8" class="c">មិនមានទិន្នន័យ</td></tr>'}
    </tbody>
  </table>
  <div class="sign-grid">
    <div class="sign-box">
      <div style="font-weight:bold; margin-top:16px;">បានឃើញ និងឯកភាព</div>
      <div style="font-weight:bold;">នាយកសាលា</div>
    </div>
    <div class="sign-box"></div>
    <div class="sign-box">
      <div>${escapeHtml(dt.lunarLine)}</div>
      <div>${escapeHtml(dt.solarLine)}</div>
      <div style="font-weight:bold;">អ្នករៀបចំរបាយការណ៍ / ប្រធានក្រុមបច្ចេកទេស</div>
      <div style="margin-top:34px; font-weight:bold;">${escapeHtml(user.nameKh)}</div>
    </div>
  </div>
</body>
</html>`;
    await printHtmlViaIframe(htmlDoc);
  };

  return (
    <div className="space-y-4">
      {/* Section Header */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-muol text-xs md:text-sm text-slate-900 flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-indigo-700 shrink-0" />
            <span>ស្រង់ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា (ទាញយកពីកាលវិភាគ)</span>
          </h3>
          <p className="text-[11px] text-slate-600 mt-0.5">
            {isLeaderEffective
              ? 'ថ្នាក់ទីដែលបង្រៀនតាមមុខវិជ្ជានីមួយៗត្រូវបានទាញយកពីកាលវិភាគដោយស្វ័យប្រវត្តិ · បញ្ចូលចំនួនមេរៀនសរុប និងមេរៀនបង្រៀនបានតាមថ្នាក់នីមួយៗ ដើម្បីគណនាភាគរយច្រើនបំផុត និងទាបបំផុត។'
              : 'សម្រាប់គណនីគ្រូបង្រៀន បង្ហាញតែមុខវិជ្ជា និងថ្នាក់ទីដែលអ្នកបានបង្រៀននៅក្នុងកាលវិភាគតែប៉ុណ្ណោះ។'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncClassesFromSchedule}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-800 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>ទាញយកពីកាលវិភាគ</span>
          </button>
          {isLeaderEffective && (
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>បន្ថែមមុខវិជ្ជា</span>
            </button>
          )}
          <button
            type="button"
            disabled={savingAll}
            onClick={handleSaveAllRows}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5 shrink-0" />
            <span>{savingAll ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកទាំងអស់'}</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">មុខវិជ្ជាសរុប</div>
          <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
            {toKhmerNum(summaryKpis.totalSubjects)} មុខវិជ្ជា
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">បានបញ្ចូលទិន្នន័យ</div>
          <div className="text-lg font-extrabold text-indigo-700 tabular-nums mt-0.5">
            {toKhmerNum(summaryKpis.subjectsWithData)} មុខវិជ្ជា
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">មធ្យមភាគរយខ្ពស់បំផុត</div>
          <div className="text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
            {formatPct(summaryKpis.avgMaxPct)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">មធ្យមភាគរយទាបបំផុត</div>
          <div className="text-lg font-extrabold text-amber-700 tabular-nums mt-0.5">
            {formatPct(summaryKpis.avgMinPct)}
          </div>
        </div>
      </div>

      {/* Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="ស្វែងរកមុខវិជ្ជា ថ្នាក់ទី ឬឈ្មោះគ្រូ..."
              className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs w-60 max-w-full"
            />
          </div>

          {isLeaderEffective && myScheduleSubjects.length > 0 && (
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setScopeMode('MINE')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap ${
                  scopeMode === 'MINE' ? 'bg-indigo-700 text-white' : 'text-slate-700'
                }`}
              >
                មុខវិជ្ជាខ្ញុំ ({toKhmerNum(myScheduleSubjects.length)})
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('ALL')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold whitespace-nowrap ${
                  scopeMode === 'ALL' ? 'bg-indigo-700 text-white' : 'text-slate-700'
                }`}
              >
                គ្រប់មុខវិជ្ជា
              </button>
            </div>
          )}

          <select
            value={localClassFilter}
            onChange={(e) => setLocalClassFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
          >
            <option value="ALL">គ្រប់ថ្នាក់ក្នុងកាលវិភាគ</option>
            {allAvailableClasses.map((c) => (
              <option key={c} value={c}>
                ថ្នាក់ទី {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportActionBar
            onExportExcel={handleExportExcel}
            printRef={printWrapRef}
            fileName="ស្រង់ភាគរយមេរៀនតាមមុខវិជ្ជា"
            orientation="landscape"
            shareTitle="ស្រង់ភាគរយមេរៀនដែលបង្រៀនបានតាមមុខវិជ្ជា"
            shareText={`ឆ្នាំសិក្សា ${academicYear}`}
            clearModuleKey={isLeader ? 'lesson_progress' : undefined}
            clearModuleLabel="ភាគរយមេរៀនតាមមុខវិជ្ជា"
            userForClear={user}
            canClearOnExport={user.isAdmin}
            onAfterClear={() => loadLessonProgress()}
            compact
          />
          <button
            type="button"
            onClick={handlePrintOfficialReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            <span>បោះពុម្ពតារាងផ្លូវការ (A4)</span>
          </button>
        </div>
      </div>

      {/* Main Matrix Table */}
      <div ref={printWrapRef} className="bg-white border border-slate-200 rounded-xl p-1 overflow-x-auto">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-700" />
            <span>កំពុងទាញយកកាលវិភាគ និងទិន្នន័យមេរៀន...</span>
          </div>
        ) : (
          <table className="official-table text-[11px]">
            <thead>
              <tr>
                <th className="w-9">ល.រ</th>
                <th className="min-w-[130px]">មុខវិជ្ជា</th>
                <th className="min-w-[260px]">ថ្នាក់ទីដែលបង្រៀន (ទាញយកពីកាលវិភាគ)</th>
                <th className="w-24">ចំនួនមេរៀនសរុប</th>
                <th className="min-w-[125px]">ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់នីមួយៗបានច្រើនបំផុត</th>
                <th className="w-20">ភាគរយ</th>
                <th className="min-w-[125px]">ចំនួនមេរៀនដែលបង្រៀនតាមថ្នាក់បានទាបបំផុត</th>
                <th className="w-20">ភាគរយ</th>
                <th className="no-print w-20">សកម្មភាព</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8 text-slate-500">
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-1.5 text-slate-600 font-semibold">
                        <CalendarClock className="w-4 h-4 text-slate-400" />
                        <span>
                          {isLeaderEffective
                            ? 'មិនទាន់មានមុខវិជ្ជា ឬកាលវិភាគបង្រៀនសម្រាប់បង្ហាញទេ'
                            : 'មិនទាន់មានមុខវិជ្ជា និងថ្នាក់បង្រៀនក្នុងកាលវិភាគរបស់អ្នកនៅឡើយទេ'}
                        </span>
                      </div>
                      {isLeaderEffective && (
                        <button
                          type="button"
                          onClick={() => setAddModalOpen(true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-bold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>បន្ថែមមុខវិជ្ជាដំបូង</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                visibleRows.map((row, idx) => {
                  const st = computeRowStats(row);
                  const totalNum = Number(row.totalLessons) || 0;
                  const extraInputVal = extraClassDraftByRow[row.id] || '';
                  return (
                    <tr key={row.id} className={row.dirty ? 'bg-indigo-50/30' : ''}>
                      <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="align-top">
                        <div className="font-bold text-slate-900 text-xs">{row.subject}</div>
                        {row.teacherName && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{row.teacherName}</div>
                        )}
                      </td>
                      <td className="align-top">
                        {row.scheduledClasses.length === 0 ? (
                          <span className="text-[10.5px] text-slate-400">មិនទាន់មានថ្នាក់ក្នុងកាលវិភាគ</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {row.scheduledClasses.map((cls) => {
                              const val = row.classTaughtInputs[cls] ?? '';
                              return (
                                <div
                                  key={cls}
                                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md border border-slate-200 bg-slate-50"
                                >
                                  <span className="text-[10.5px] font-bold text-slate-800 whitespace-nowrap">
                                    {cls}
                                  </span>
                                  <input
                                    type="number"
                                    min={0}
                                    max={totalNum > 0 ? totalNum : 500}
                                    value={val}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      updateRowField(row.id, (prev) => ({
                                        ...prev,
                                        classTaughtInputs: {
                                          ...prev.classTaughtInputs,
                                          [cls]: v,
                                        },
                                      }));
                                    }}
                                    placeholder="0"
                                    title={`ចំនួនមេរៀនដែលបង្រៀនបានក្នុងថ្នាក់ ${cls}`}
                                    className="w-12 px-1 py-0.5 rounded border border-slate-300 bg-white text-center text-[11px] font-bold tabular-nums no-print"
                                  />
                                  <span className="hidden print:inline text-[10.5px] tabular-nums">
                                    ({val !== '' ? val : '0'})
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        {/* Quick add extra class not yet in timetable (Admin/Leadership only) */}
                        {isLeaderEffective && (
                          <div className="flex items-center gap-1 mt-1.5 no-print">
                            <select
                              value={extraInputVal}
                              onChange={(e) =>
                                setExtraClassDraftByRow((prev) => ({
                                  ...prev,
                                  [row.id]: e.target.value,
                                }))
                              }
                              className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] text-slate-600"
                            >
                              <option value="">+ បន្ថែមថ្នាក់...</option>
                              {allAvailableClasses
                                .filter(
                                  (c) =>
                                    !row.scheduledClasses.some(
                                      (sc) => normalizeClassCode(sc) === normalizeClassCode(c)
                                    )
                                )
                                .map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                            </select>
                            {extraInputVal && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateRowField(row.id, (prev) => ({
                                    ...prev,
                                    scheduledClasses: [...prev.scheduledClasses, extraInputVal].sort(
                                      (a, b) => a.localeCompare(b, undefined, { numeric: true })
                                    ),
                                  }));
                                  setExtraClassDraftByRow((prev) => ({ ...prev, [row.id]: '' }));
                                }}
                                className="px-1.5 py-0.5 rounded bg-slate-800 text-white text-[10px] font-bold"
                              >
                                ថែម
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="text-center align-top">
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={row.totalLessons}
                          onChange={(e) => {
                            const rawVal = e.target.value;
                            updateRowField(row.id, (prev) => ({
                              ...prev,
                              totalLessons:
                                rawVal === '' ? '' : Math.max(0, Math.floor(Number(rawVal) || 0)),
                            }));
                          }}
                          placeholder="0"
                          className="w-16 px-1.5 py-1 rounded-lg border border-slate-300 bg-white text-center font-bold tabular-nums no-print"
                        />
                        <span className="hidden print:inline font-bold tabular-nums">
                          {row.totalLessons !== '' ? toKhmerNum(row.totalLessons) : '-'}
                        </span>
                      </td>
                      <td className="text-center align-top tabular-nums">
                        {st.maxCount !== null ? (
                          <div>
                            <div className="font-extrabold text-emerald-800 text-xs">
                              {toKhmerNum(st.maxCount)} មេរៀន
                            </div>
                            <div className="text-[10px] text-slate-600">
                              ថ្នាក់៖ {st.maxClasses.join(', ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="text-center align-top tabular-nums">
                        {st.maxPercent !== null ? (
                          <div className="space-y-1">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-extrabold text-[11px]">
                              {formatPct(st.maxPercent)}
                            </span>
                            <div className="h-1.5 bg-slate-100 rounded overflow-hidden no-print">
                              <div
                                className="h-full bg-emerald-600"
                                style={{ width: `${Math.min(100, st.maxPercent)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="text-center align-top tabular-nums">
                        {st.minCount !== null ? (
                          <div>
                            <div className="font-extrabold text-amber-800 text-xs">
                              {toKhmerNum(st.minCount)} មេរៀន
                            </div>
                            <div className="text-[10px] text-slate-600">
                              ថ្នាក់៖ {st.minClasses.join(', ')}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="text-center align-top tabular-nums">
                        {st.minPercent !== null ? (
                          <div className="space-y-1">
                            <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-extrabold text-[11px]">
                              {formatPct(st.minPercent)}
                            </span>
                            <div className="h-1.5 bg-slate-100 rounded overflow-hidden no-print">
                              <div
                                className="h-full bg-amber-500"
                                style={{ width: `${Math.min(100, st.minPercent)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="text-center align-top whitespace-nowrap no-print space-x-1">
                        <button
                          type="button"
                          disabled={savingRowId === row.id}
                          onClick={() => handleSaveSingleRow(row)}
                          title="រក្សាទុកមុខវិជ្ជានេះ"
                          className={`p-1.5 rounded-lg font-bold inline-flex items-center justify-center ${
                            row.dirty
                              ? 'bg-indigo-700 text-white hover:bg-indigo-800'
                              : 'text-indigo-700 hover:bg-indigo-50'
                          }`}
                        >
                          {savingRowId === row.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {isLeaderEffective && row.savedOnServer && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row)}
                            title="លុបកំណត់ត្រា"
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Modal: Add Custom Subject */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddSubjectRow}
            className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="bg-indigo-800 text-white px-5 py-3 flex items-center justify-between">
              <span className="font-bold text-sm">បន្ថែមមុខវិជ្ជាថ្មីសម្រាប់ស្រង់ភាគរយមេរៀន</span>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-white/80 hover:text-white text-xs font-bold"
              >
                បិទ
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ឈ្មោះមុខវិជ្ជា</label>
                <input
                  type="text"
                  required
                  value={newSubjectName}
                  onChange={(e) => setNewSubjectName(e.target.value)}
                  placeholder="ឧ. គណិតវិទ្យា, ភាសាខ្មែរ, រូបវិទ្យា..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ចំនួនមេរៀនសរុប
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={newTotalLessons}
                    onChange={(e) => setNewTotalLessons(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">គ្រូបង្រៀន</label>
                  <input
                    type="text"
                    value={newTeacherName}
                    onChange={(e) => setNewTeacherName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ជ្រើសរើសថ្នាក់ទីដែលបង្រៀន
                </label>
                <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg p-2 grid grid-cols-3 gap-1.5">
                  {allAvailableClasses.map((c) => {
                    const checked = newSelectedClasses.includes(c);
                    return (
                      <label
                        key={c}
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setNewSelectedClasses((p) => [...p, c]);
                            } else {
                              setNewSelectedClasses((p) => p.filter((x) => x !== c));
                            }
                          }}
                          className="rounded border-slate-300 text-indigo-700"
                        />
                        <span>{c}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-bold"
                >
                  បន្ថែម និងរក្សាទុក
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
