import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Eye,
  FileText,
  Filter,
  Inbox,
  MessageSquare,
  Printer,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Employee,
  InspectionEvaluation,
  InspectionPlan,
  InspectionRequest,
  OrgInfo,
  StaffMonthlySelfInspection,
  UserSession,
} from '../types';
import { apiGet, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import {
  KH_MONTHS,
  getParentOrgWithDistrict,
  normalizeClassCode,
  toKhmerNum,
} from '../utils/khmer';
import {
  TI_89_NON_HOMEROOM_MAX_SCORE,
  getEvalMaxScore,
  getSectionCommentKey,
  getSectionsForTeacher,
} from '../utils/inspectionTool89';
import { ExportActionBar } from './ExportActionBar';
import { InspectionRequestsSection } from './InspectionRequestsSection';
import { InspectionTool89PrintSheet } from './InspectionTool89PrintSheet';
import { StaffMonthlySelfInspectionSection } from './StaffMonthlySelfInspectionSection';
import { ModuleBackBar, ModuleLauncherGrid, type LauncherItem } from './ModuleLauncher';
import { useUi } from './UiFeedback';

export type TeacherInspectionSubTab = 'records' | 'plans' | 'requests' | 'staffself';
export type HomeroomInspectionScope = 'class' | 'mine';

interface TeacherInspectionRecordsPanelProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList?: Employee[];
  mode: 'teacher' | 'homeroom';
  assignedClasses?: string[];
  teachingClasses?: string[];
  selectedClass?: string;
  onChangeClass?: (cls: string) => void;
  externalSubTab?: string;
  externalSubTabSignal?: number;
  onSubTabChange?: (subTabId: string) => void;
}

function normalizeNameKey(val?: string | null): string {
  return String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function parseYmdParts(dateStr?: string): { year: string; month: string } {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-/);
  if (!m) return { year: '', month: '' };
  return { year: m[1], month: String(parseInt(m[2], 10)) };
}

function formatKhmerDateShort(dateStr?: string): string {
  if (!dateStr) return '—';
  const m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  const monthIdx = parseInt(m[2], 10) - 1;
  const monthName = KH_MONTHS[monthIdx] || m[2];
  return `${toKhmerNum(parseInt(m[3], 10))} ${monthName} ${toKhmerNum(parseInt(m[1], 10))}`;
}

export const TeacherInspectionRecordsPanel: React.FC<TeacherInspectionRecordsPanelProps> = ({
  user,
  orgInfo,
  staffList = [],
  mode,
  assignedClasses = [],
  teachingClasses = [],
  selectedClass = '',
  onChangeClass,
  externalSubTab,
  externalSubTabSignal,
  onSubTabChange,
}) => {
  const { notify } = useUi();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [plans, setPlans] = useState<InspectionPlan[]>([]);
  const [inspections, setInspections] = useState<InspectionEvaluation[]>([]);
  const [inspectionRequests, setInspectionRequests] = useState<InspectionRequest[]>([]);
  const [staffSelfInspections, setStaffSelfInspections] = useState<StaffMonthlySelfInspection[]>([]);

  const [activeSubTab, setActiveSubTab] = useState<TeacherInspectionSubTab>(() =>
    externalSubTab === 'plans' ||
    externalSubTab === 'requests' ||
    externalSubTab === 'staffself'
      ? externalSubTab
      : 'records'
  );
  const [showLauncher, setShowLauncher] = useState<boolean>(
    () => !(externalSubTabSignal && externalSubTabSignal > 0)
  );
  const prevExtSignalRef = useRef<number>(externalSubTabSignal || 0);
  const [homeroomScope, setHomeroomScope] = useState<HomeroomInspectionScope>(
    mode === 'homeroom' ? 'class' : 'mine'
  );
  const [localClassFilter, setLocalClassFilter] = useState<string>(selectedClass || 'ALL');
  const [teacherFilter, setTeacherFilter] = useState<string>('MINE');
  const [filterMonth, setFilterMonth] = useState<string>('ALL');
  const [filterYear, setFilterYear] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [detailRec, setDetailRec] = useState<InspectionEvaluation | null>(null);
  const [showAllIndicators, setShowAllIndicators] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [savingComment, setSavingComment] = useState(false);

  const [printRec, setPrintRec] = useState<InspectionEvaluation | null>(null);
  const printSheetRef = useRef<HTMLDivElement>(null);

  const isPrivileged = Boolean(user.isAdmin || user.canTechInspect || user.canInspect);
  const userNameKey = useMemo(() => normalizeNameKey(user.nameKh), [user.nameKh]);
  const parentOrgLine = useMemo(() => getParentOrgWithDistrict(orgInfo), [orgInfo]);

  useEffect(() => {
    if (selectedClass) {
      setLocalClassFilter(selectedClass);
    }
  }, [selectedClass]);

  useEffect(() => {
    const cur = externalSubTabSignal || 0;
    if (cur === prevExtSignalRef.current) return;
    prevExtSignalRef.current = cur;
    if (
      cur > 0 &&
      (externalSubTab === 'plans' ||
        externalSubTab === 'records' ||
        externalSubTab === 'requests' ||
        externalSubTab === 'staffself')
    ) {
      setActiveSubTab(externalSubTab);
      setShowLauncher(false);
    } else if (cur === 0) {
      setShowLauncher(true);
    }
  }, [externalSubTabSignal, externalSubTab]);

  useEffect(() => {
    onSubTabChange?.(activeSubTab);
  }, [activeSubTab, onSubTabChange]);

  const effectiveClassScope = useMemo(() => {
    const raw =
      assignedClasses.length > 0
        ? assignedClasses
        : user.assignedClasses?.length
        ? user.assignedClasses
        : teachingClasses;
    return Array.from(new Set(raw.filter(Boolean)));
  }, [assignedClasses, user.assignedClasses, teachingClasses]);

  const effectiveClassKeySet = useMemo(
    () => new Set(effectiveClassScope.map((c) => normalizeClassCode(c)).filter(Boolean)),
    [effectiveClassScope]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [res, reqRes, selfRes] = await Promise.all([
        apiGet<{
          success: boolean;
          plans?: InspectionPlan[];
          inspections?: InspectionEvaluation[];
          message?: string;
        }>('/api/tech-inspect'),
        apiGet<{
          success: boolean;
          items?: InspectionRequest[];
        }>('/api/tech-inspect/requests').catch(() => ({ success: false, items: [] })),
        apiGet<{
          success: boolean;
          items?: StaffMonthlySelfInspection[];
        }>('/api/tech-inspect/staff-self-inspections').catch(() => ({ success: false, items: [] })),
      ]);
      if (!res?.success) {
        setLoadError(res?.message || 'មិនអាចទាញយកទិន្នន័យអធិការកិច្ចបានទេ!');
      } else {
        setPlans(Array.isArray(res.plans) ? res.plans : []);
        setInspections(Array.isArray(res.inspections) ? res.inspections : []);
      }
      if (reqRes?.success) {
        setInspectionRequests(Array.isArray(reqRes.items) ? reqRes.items : []);
      }
      if (selfRes?.success) {
        setStaffSelfInspections(Array.isArray(selfRes.items) ? selfRes.items : []);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការតភ្ជាប់ម៉ាស៊ីនមេ!');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Distinct teachers present in inspection data (only shown to admin/inspectors in teacher mode)
  const availableTeacherNames = useMemo(() => {
    const set = new Set<string>();
    inspections.forEach((i) => {
      if (i.teacherName?.trim()) set.add(i.teacherName.trim());
    });
    plans.forEach((p) => {
      if (p.teacherName?.trim()) set.add(p.teacherName.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [inspections, plans]);

  // If root Admin has no direct teaching inspections under "Admin", let privileged users inspect all teachers by default
  useEffect(() => {
    if (!isPrivileged || mode !== 'teacher') return;
    const hasOwn =
      inspections.some((i) => normalizeNameKey(i.teacherName) === userNameKey) ||
      plans.some((p) => normalizeNameKey(p.teacherName) === userNameKey);
    if (!hasOwn && teacherFilter === 'MINE' && (inspections.length > 0 || plans.length > 0)) {
      setTeacherFilter('ALL');
    }
  }, [isPrivileged, mode, inspections, plans, userNameKey, teacherFilter]);

  const availableYears = useMemo(() => {
    const yrs = new Set<string>();
    inspections.forEach((i) => {
      const y = parseYmdParts(i.date).year;
      if (y) yrs.add(y);
    });
    plans.forEach((p) => {
      if (p.year) yrs.add(String(p.year));
      const y = parseYmdParts(p.date).year;
      if (y) yrs.add(y);
    });
    return Array.from(yrs).sort((a, b) => b.localeCompare(a));
  }, [inspections, plans]);

  const classFilterOptions = useMemo(() => {
    const set = new Set<string>(effectiveClassScope);
    if (user.isAdmin) {
      inspections.forEach((i) => {
        if (i.gradeClass?.trim()) set.add(i.gradeClass.trim());
      });
      plans.forEach((p) => {
        if (p.gradeClass?.trim()) set.add(p.gradeClass.trim());
      });
    }
    return Array.from(set);
  }, [effectiveClassScope, user.isAdmin, inspections, plans]);

  const matchesScope = useCallback(
    (itemTeacher?: string, itemClass?: string): boolean => {
      if (mode === 'teacher') {
        if (isPrivileged) {
          if (teacherFilter === 'ALL') return true;
          if (teacherFilter === 'MINE') return normalizeNameKey(itemTeacher) === userNameKey;
          return normalizeNameKey(itemTeacher) === normalizeNameKey(teacherFilter);
        }
        return Boolean(userNameKey) && normalizeNameKey(itemTeacher) === userNameKey;
      }

      // Homeroom mode
      if (homeroomScope === 'mine') {
        return Boolean(userNameKey) && normalizeNameKey(itemTeacher) === userNameKey;
      }

      // 'class' scope
      const clsKey = normalizeClassCode(itemClass || '');
      const selectedKey =
        localClassFilter && localClassFilter !== 'ALL'
          ? normalizeClassCode(localClassFilter)
          : '';

      if (selectedKey) {
        return clsKey === selectedKey;
      }
      if (user.isAdmin) return true;
      return Boolean(clsKey && effectiveClassKeySet.has(clsKey));
    },
    [
      mode,
      isPrivileged,
      teacherFilter,
      userNameKey,
      homeroomScope,
      localClassFilter,
      user.isAdmin,
      effectiveClassKeySet,
    ]
  );

  const scopedInspections = useMemo(() => {
    return inspections
      .filter((rec) => matchesScope(rec.teacherName, rec.gradeClass))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [inspections, matchesScope]);

  const scopedPlans = useMemo(() => {
    return plans
      .filter((p) => matchesScope(p.teacherName, p.gradeClass))
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }, [plans, matchesScope]);

  const filteredInspections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedInspections.filter((rec) => {
      const { year, month } = parseYmdParts(rec.date);
      if (filterYear !== 'ALL' && year !== filterYear) return false;
      if (filterMonth !== 'ALL' && month !== filterMonth) return false;
      if (q) {
        const hay = [
          rec.teacherName,
          rec.subject,
          rec.gradeClass,
          rec.inspectorName,
          rec.inspectGroup,
          rec.chapter,
          rec.lessonNum,
          rec.lessonTitle,
          rec.recommendations,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedInspections, filterYear, filterMonth, searchQuery]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPlans.filter((p) => {
      const parsed = parseYmdParts(p.date);
      const yr = String(p.year || parsed.year || '');
      const mo = String(p.month || parsed.month || '');
      if (filterYear !== 'ALL' && yr !== filterYear) return false;
      if (filterMonth !== 'ALL' && mo !== filterMonth) return false;
      if (q) {
        const hay = [p.teacherName, p.subject, p.gradeClass, p.inspectGroup, p.note]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedPlans, filterYear, filterMonth, searchQuery]);

  const stats = useMemo(() => {
    const count = scopedInspections.length;
    const avgPct =
      count > 0
        ? Math.round(
            scopedInspections.reduce((sum, rec) => {
              const max = getEvalMaxScore(rec) || 89;
              return sum + (Number(rec.totalScore || 0) / max) * 100;
            }, 0) / count
          )
        : 0;
    const avgScore =
      count > 0
        ? Math.round(
            (scopedInspections.reduce((sum, rec) => sum + Number(rec.totalScore || 0), 0) / count) *
              10
          ) / 10
        : 0;
    const pendingCommentCount = scopedInspections.filter(
      (rec) => !String(rec.teacherComment || '').trim()
    ).length;
    return {
      evalCount: count,
      avgScore,
      avgPct,
      planCount: scopedPlans.length,
      pendingCommentCount,
    };
  }, [scopedInspections, scopedPlans]);

  const openDetailModal = (rec: InspectionEvaluation) => {
    setDetailRec(rec);
    setCommentDraft(rec.teacherComment || '');
    setShowAllIndicators(false);
  };

  const canEditCommentFor = (rec: InspectionEvaluation | null): boolean => {
    if (!rec) return false;
    if (isPrivileged) return true;
    return Boolean(userNameKey) && normalizeNameKey(rec.teacherName) === userNameKey;
  };

  const handleSaveTeacherComment = async () => {
    if (!detailRec) return;
    setSavingComment(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        inspection?: InspectionEvaluation;
      }>('/api/tech-inspect/teacher-comment', {
        id: detailRec.id,
        teacherComment: commentDraft.trim(),
        updatedBy: user.nameKh,
      });
      if (res?.success && res.inspection) {
        const updated = res.inspection;
        setInspections((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        setDetailRec(updated);
        if (printRec?.id === updated.id) setPrintRec(updated);
        notify(res.message || 'បានរក្សាទុកយោបល់គ្រូបង្រៀនជោគជ័យ!', 'success');
      } else {
        notify(res?.message || 'មិនអាចរក្សាទុកយោបល់គ្រូបង្រៀនបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការរក្សាទុកយោបល់!', 'error');
    } finally {
      setSavingComment(false);
    }
  };

  const exportEvaluationExcel = (rec: InspectionEvaluation) => {
    const isHr =
      rec.isHomeroomTeacher !== false && getEvalMaxScore(rec) !== TI_89_NON_HOMEROOM_MAX_SCORE;
    const rows = getSectionsForTeacher(isHr).flatMap((sec) => {
      if (sec.sec === 7 && sec.steps) {
        let rIdx = 0;
        return sec.steps.flatMap((st) =>
          st.items.map((lbl, i) => {
            const globalIdx = rIdx++;
            const m = (rec.indicators || []).find(
              (x) => x.section === 7 && x.index === globalIdx
            );
            const cKey = getSectionCommentKey(7, st.stepNum);
            return {
              ផ្នែក: `${sec.title} (${st.title})`,
              សូចនាករ: `${i + 1}. ${lbl}`,
              លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
              យោបល់: rec.sectionComments?.[cKey] || m?.comment || '',
            };
          })
        );
      }
      const cKey = getSectionCommentKey(sec.sec);
      return sec.items.map((lbl, idx) => {
        const m = (rec.indicators || []).find((x) => x.section === sec.sec && x.index === idx);
        return {
          ផ្នែក: sec.title,
          សូចនាករ: `${idx + 1}. ${lbl}`,
          លទ្ធផល: m?.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ',
          យោបល់: rec.sectionComments?.[cKey] || m?.comment || '',
        };
      });
    });
    exportObjectsToExcel(
      rows,
      'Evaluation89',
      `កំណត់ត្រាអធិការកិច្ច_${rec.teacherName || 'គ្រូបង្រៀន'}_${rec.gradeClass || ''}.xlsx`
    );
  };

  const buildSectionBreakdown = (rec: InspectionEvaluation) => {
    const isHr =
      rec.isHomeroomTeacher !== false && getEvalMaxScore(rec) !== TI_89_NON_HOMEROOM_MAX_SCORE;
    return getSectionsForTeacher(isHr).map((sec) => {
      const improveItems: { num: number; label: string; stepTitle?: string }[] = [];
      const allItems: { num: number; label: string; score: 'GOOD' | 'IMPROVE'; stepTitle?: string }[] = [];
      let goodCount = 0;
      let totalCount = 0;

      if (sec.sec === 7 && sec.steps) {
        let gIdx = 0;
        sec.steps.forEach((st) => {
          st.items.forEach((lbl, idxInStep) => {
            const m = (rec.indicators || []).find((x) => x.section === 7 && x.index === gIdx);
            const isImprove = m?.score === 'IMPROVE';
            totalCount++;
            if (!isImprove) goodCount++;
            else improveItems.push({ num: idxInStep + 1, label: lbl, stepTitle: st.title });
            allItems.push({
              num: idxInStep + 1,
              label: lbl,
              score: isImprove ? 'IMPROVE' : 'GOOD',
              stepTitle: st.title,
            });
            gIdx++;
          });
        });
        const stepComments = sec.steps
          .map((st) => {
            const c = rec.sectionComments?.[getSectionCommentKey(7, st.stepNum)];
            return c ? `${st.title}: ${c}` : '';
          })
          .filter(Boolean);
        return {
          sec: sec.sec,
          title: sec.title,
          pointsLabel: sec.pointsLabel,
          goodCount,
          totalCount,
          improveItems,
          allItems,
          commentText: stepComments.join(' · '),
        };
      }

      sec.items.forEach((lbl, idx) => {
        const m = (rec.indicators || []).find((x) => x.section === sec.sec && x.index === idx);
        const isImprove = m?.score === 'IMPROVE';
        totalCount++;
        if (!isImprove) goodCount++;
        else improveItems.push({ num: idx + 1, label: lbl });
        allItems.push({ num: idx + 1, label: lbl, score: isImprove ? 'IMPROVE' : 'GOOD' });
      });

      return {
        sec: sec.sec,
        title: sec.title,
        pointsLabel: sec.pointsLabel,
        goodCount,
        totalCount,
        improveItems,
        allItems,
        commentText: rec.sectionComments?.[getSectionCommentKey(sec.sec)] || '',
      };
    });
  };

  const scopeHeadline =
    mode === 'homeroom' && homeroomScope === 'class'
      ? localClassFilter && localClassFilter !== 'ALL'
        ? `កំណត់ត្រាអធិការកិច្ចថ្នាក់ទី ${localClassFilter}`
        : 'កំណត់ត្រាអធិការកិច្ចតាមថ្នាក់បន្ទុក'
      : `កំណត់ត្រាអធិការកិច្ចគ្រូបង្រៀន — ${
          mode === 'teacher' && isPrivileged && teacherFilter !== 'MINE'
            ? teacherFilter === 'ALL'
              ? 'គ្រូបង្រៀនទាំងអស់'
              : teacherFilter
            : user.nameKh
        }`;

  const launcherItems: LauncherItem[] = [
    {
      id: 'records',
      label: '១. លទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ',
      desc: 'ពិនិត្យពិន្ទុ អនុសាសន៍កែលម្អ កត់ត្រាយោបល់គ្រូ និងបោះពុម្ពទម្រង់ A4',
      icon: FileText,
      colorKey: 'teal',
      badge: `${toKhmerNum(filteredInspections.length)} កំណត់ត្រា`,
    },
    {
      id: 'plans',
      label: '២. ផែនការត្រៀមចុះអធិការកិច្ច',
      desc: 'តាមដានកាលវិភាគចុះអធិការកិច្ចប្រចាំខែ និងស្ថានភាពអនុវត្ត',
      icon: Calendar,
      colorKey: 'blue',
      badge: `${toKhmerNum(filteredPlans.length)} កាលវិភាគ`,
    },
    {
      id: 'requests',
      label: '៣. ស្នើសុំអធិការកិច្ច',
      desc: 'ដាក់សំណើសុំក្រុមអធិការកិច្ចចុះសង្កេតការបង្រៀន និងតាមដានលទ្ធផល',
      icon: Inbox,
      colorKey: 'rose',
      badge: `${toKhmerNum(inspectionRequests.length)} សំណើ`,
    },
    {
      id: 'staffself',
      label: '៤. ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន',
      desc: 'បំពេញស្វ័យវាយតម្លៃ ៨៩ សូចនាករ និងបោះពុម្ពរបាយការណ៍ប្រចាំខែ',
      icon: Compass,
      colorKey: 'indigo',
      badge: `${toKhmerNum(staffSelfInspections.length)} កំណត់ត្រា`,
    },
  ];
  const activeTabLabel =
    launcherItems.find((it) => it.id === activeSubTab)?.label || scopeHeadline;

  const scopeAndRefreshActions = (
    <div className="flex flex-wrap items-center gap-2">
      {mode === 'homeroom' && (
        <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
          <button
            type="button"
            onClick={() => setHomeroomScope('class')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              homeroomScope === 'class'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            តាមថ្នាក់បន្ទុក
          </button>
          <button
            type="button"
            onClick={() => setHomeroomScope('mine')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
              homeroomScope === 'mine'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            ផ្ទាល់ខ្លួនរបស់ខ្ញុំ
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={loadData}
        disabled={loading}
        className="nav-btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 disabled:opacity-60"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        <span>ធ្វើបច្ចុប្បន្នភាព</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {showLauncher ? (
        <ModuleLauncherGrid
          title={scopeHeadline}
          subtitle="ពិនិត្យលទ្ធផលអធិការកិច្ច ៨៩ សូចនាករ កាលវិភាគចុះអធិការកិច្ច សំណើសុំអធិការកិច្ច និងស្វ័យវាយតម្លៃគ្រូបង្រៀន"
          headerIcon={<ClipboardCheck className="w-6 h-6" />}
          headerColorKey="teal"
          columns={2}
          items={launcherItems}
          topRightExtra={scopeAndRefreshActions}
          onSelect={(id) => {
            setActiveSubTab(id as TeacherInspectionSubTab);
            setShowLauncher(false);
          }}
        />
      ) : (
        <>
          <ModuleBackBar
            onBack={() => setShowLauncher(true)}
            moduleTitle="អធិការកិច្ចគ្រូបង្រៀន"
            activeLabel={activeTabLabel}
            rightExtra={scopeAndRefreshActions}
          />

          {/* Compact Filter & Metrics Toolbar */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  ចំនួនដងចុះអធិការកិច្ច
                </div>
                <div className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {toKhmerNum(stats.evalCount)} <span className="text-xs font-semibold text-slate-500">ដង</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  ពិន្ទុមធ្យមសរុប
                </div>
                <div className="mt-0.5 text-lg font-extrabold text-teal-700 dark:text-teal-400 tabular-nums">
                  {stats.evalCount > 0 ? `${toKhmerNum(stats.avgScore)} (${toKhmerNum(stats.avgPct)}%)` : '—'}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  ផែនការត្រៀមចុះអធិការកិច្ច
                </div>
                <div className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums">
                  {toKhmerNum(stats.planCount)} <span className="text-xs font-semibold text-slate-500">កាលវិភាគ</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3.5 py-2.5">
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  មិនទាន់មានយោបល់គ្រូ
                </div>
                <div className="mt-0.5 text-lg font-extrabold text-amber-700 dark:text-amber-400 tabular-nums">
                  {toKhmerNum(stats.pendingCommentCount)} <span className="text-xs font-semibold text-slate-500">កំណត់ត្រា</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {mode === 'homeroom' && homeroomScope === 'class' && classFilterOptions.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <select
                    value={localClassFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLocalClassFilter(val);
                      if (val !== 'ALL') onChangeClass?.(val);
                    }}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="ALL">គ្រប់ថ្នាក់ក្នុងបន្ទុក</option>
                    {classFilterOptions.map((cls) => (
                      <option key={cls} value={cls}>
                        ថ្នាក់ទី {cls}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {mode === 'teacher' && isPrivileged && availableTeacherNames.length > 0 && (
                <select
                  value={teacherFilter}
                  onChange={(e) => setTeacherFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 max-w-[200px]"
                >
                  <option value="MINE">ផ្ទាល់ខ្លួន ({user.nameKh})</option>
                  <option value="ALL">គ្រូបង្រៀនទាំងអស់</option>
                  {availableTeacherNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                <option value="ALL">គ្រប់ខែ</option>
                {KH_MONTHS.map((mName, idx) => (
                  <option key={mName} value={String(idx + 1)}>
                    ខែ{mName}
                  </option>
                ))}
              </select>

              {availableYears.length > 0 && (
                <select
                  value={filterYear}
                  onChange={(e) => setFilterYear(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  <option value="ALL">គ្រប់ឆ្នាំ</option>
                  {availableYears.map((yr) => (
                    <option key={yr} value={yr}>
                      ឆ្នាំ {toKhmerNum(yr)}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ស្វែងរកមុខវិជ្ជា គ្រូ ឬមេរៀន..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 w-44 sm:w-52"
                />
              </div>
            </div>
          </div>

      {/* Error State */}
      {loadError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
          >
            សាកល្បងម្ដងទៀត
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      )}

      {/* TAB 1: COMPLETED EVALUATIONS */}
      {!loading && activeSubTab === 'records' && (
        <>
          {filteredInspections.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
              <ClipboardCheck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                មិនទាន់មានកំណត់ត្រាអធិការកិច្ចនៅឡើយទេ
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                នៅពេលគណៈកម្មការបច្ចេកទេស ឬគណៈអធិការកិច្ចចុះវាយតម្លៃថ្នាក់រៀន លទ្ធផល ៨៩ សូចនាករ និងអនុសាសន៍នឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredInspections.map((rec) => {
                const maxScore = getEvalMaxScore(rec);
                const scoreVal = Number(rec.totalScore || 0);
                const pct = maxScore > 0 ? Math.round((scoreVal / maxScore) * 100) : 0;
                const improveCount = (rec.indicators || []).filter(
                  (ind) => ind.score === 'IMPROVE'
                ).length;
                const hasTeacherComment = Boolean(String(rec.teacherComment || '').trim());

                return (
                  <article
                    key={rec.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 transition-colors hover:border-teal-300 dark:hover:border-teal-700"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                            {rec.subject || 'មុខវិជ្ជាទូទៅ'} · ថ្នាក់ទី {rec.gradeClass || '—'}
                          </span>
                          <span className="text-xs text-slate-400">·</span>
                          <span className="text-xs font-bold text-teal-700 dark:text-teal-400">
                            គ្រូបង្រៀន៖ {rec.teacherName || '—'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          <span>កាលបរិច្ឆេទ៖ {formatKhmerDateShort(rec.date)}</span>
                          {rec.inspectGroup && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{rec.inspectGroup}</span>
                            </>
                          )}
                          {rec.inspectorName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>អ្នកចុះអធិការកិច្ច៖ {rec.inspectorName}</span>
                            </>
                          )}
                          {(rec.chapter || rec.lessonNum || rec.lessonTitle) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-md">
                                {[rec.chapter, rec.lessonNum, rec.lessonTitle]
                                  .filter(Boolean)
                                  .join(' — ')}
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-0.5">
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                pct >= 80
                                  ? 'bg-emerald-500'
                                  : pct >= 60
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              }`}
                            />
                            ពិន្ទុ៖ {toKhmerNum(scoreVal)}/{toKhmerNum(maxScore)} ({toKhmerNum(pct)}%)
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="text-amber-700 dark:text-amber-400 font-semibold tabular-nums">
                            ចំណុចត្រូវកែលម្អ៖ {toKhmerNum(improveCount)}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              hasTeacherComment
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <MessageSquare className="w-3 h-3" />
                            {hasTeacherComment ? 'មានយោបល់គ្រូរួចហើយ' : 'មិនទាន់មានយោបល់គ្រូ'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openDetailModal(rec)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>ពិនិត្យ & យោបល់គ្រូ</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintRec(rec)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold whitespace-nowrap shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>ទម្រង់ A4</span>
                        </button>
                      </div>
                    </div>

                    {rec.recommendations && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          អនុសាសន៍គណៈអធិការកិច្ច៖{' '}
                        </span>
                        <span className="line-clamp-2">{rec.recommendations}</span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: UPCOMING / PLANNED INSPECTIONS */}
      {!loading && activeSubTab === 'plans' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          {filteredPlans.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <Calendar className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
                មិនមានកាលវិភាគត្រៀមចុះអធិការកិច្ចទេ
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                នៅពេលគណៈកម្មការកំណត់ផែនការចុះអធិការកិច្ចប្រចាំខែ កាលវិភាគនឹងបង្ហាញនៅទីនេះ។
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">សប្ដាហ៍</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">កាលបរិច្ឆេទ & ម៉ោង</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">គ្រូបង្រៀន</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ថ្នាក់</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">មុខវិជ្ជា</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ក្រុមអធិការកិច្ច</th>
                    <th className="py-2.5 px-3 text-left font-bold whitespace-nowrap">ស្ថានភាព</th>
                    <th className="py-2.5 px-3 text-left font-bold">កំណត់សម្គាល់</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredPlans.map((plan) => {
                    const matchedEval = scopedInspections.find(
                      (ev) =>
                        normalizeNameKey(ev.teacherName) === normalizeNameKey(plan.teacherName) &&
                        normalizeClassCode(ev.gradeClass) === normalizeClassCode(plan.gradeClass) &&
                        ev.date === plan.date
                    );
                    return (
                      <tr
                        key={plan.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
                          សប្ដាហ៍ទី {toKhmerNum(plan.weekNum || 1)}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900 dark:text-slate-100">
                            {formatKhmerDateShort(plan.date)}
                          </div>
                          {plan.timeSlot && (
                            <div className="text-[11px] text-slate-500">{plan.timeSlot}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {plan.teacherName || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {plan.gradeClass || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {plan.subject || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {plan.inspectGroup || '—'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {matchedEval ? (
                            <button
                              type="button"
                              onClick={() => openDetailModal(matchedEval)}
                              className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold hover:underline"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>បានចុះរួច ({toKhmerNum(matchedEval.totalScore)}ពិន្ទុ)</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              ត្រៀមចុះអធិការកិច្ច
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
                          {plan.note || '—'}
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

      {/* TAB 3: STAFF INSPECTION REQUESTS */}
      {!loading && activeSubTab === 'requests' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 md:p-5">
          <InspectionRequestsSection
            user={user}
            staffList={staffList}
            requests={inspectionRequests}
            staffSelfInspections={staffSelfInspections}
            isReviewer={isPrivileged}
            onReload={loadData}
            onOpenSelfEval={() => setActiveSubTab('staffself')}
            onPulledToPlan={() => {
              setActiveSubTab('plans');
            }}
          />
        </div>
      )}

      {/* TAB 4: TEACHER WORK SELF-EVALUATION (89 INDICATORS) */}
      {!loading && activeSubTab === 'staffself' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 md:p-5">
          <StaffMonthlySelfInspectionSection
            user={user}
            orgInfo={orgInfo}
            staffList={staffList}
            items={staffSelfInspections}
            isReviewer={isPrivileged}
            defaultTab="mine"
            onReload={loadData}
          />
        </div>
      )}
        </>
      )}

      {/* DETAIL & TEACHER COMMENT MODAL */}
      {detailRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
              <div>
                <h3 className="text-sm md:text-base font-extrabold text-slate-900 dark:text-slate-100">
                  កំណត់ត្រាអធិការកិច្ចលម្អិត — {detailRec.teacherName || 'គ្រូបង្រៀន'}
                </h3>
                <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                  {detailRec.subject || '—'} · ថ្នាក់ទី {detailRec.gradeClass || '—'} ·{' '}
                  {formatKhmerDateShort(detailRec.date)} · អ្នកចុះអធិការកិច្ច៖{' '}
                  {detailRec.inspectorName || '—'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = detailRec;
                    setDetailRec(null);
                    setPrintRec(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>ទម្រង់ផ្លូវការ (A4)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRec(null)}
                  className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-5 space-y-4">
              {/* Score & Attendance Overview */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">ពិន្ទុសរុប</div>
                  <div className="text-lg font-extrabold text-teal-700 dark:text-teal-400 tabular-nums mt-0.5">
                    {toKhmerNum(detailRec.totalScore)}/{toKhmerNum(getEvalMaxScore(detailRec))}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">រយៈពេលបង្រៀន</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                    {detailRec.duration || '៥០ នាទី'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">សិស្សសរុប / ស្រី</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                    {toKhmerNum(detailRec.totalStudents ?? 0)} / {toKhmerNum(detailRec.femaleStudents ?? 0)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-800/50">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">សិស្សអវត្តមាន</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                    {toKhmerNum(detailRec.absentStudents ?? 0)} (ស្រី{' '}
                    {toKhmerNum(detailRec.absentFemale ?? 0)})
                  </div>
                </div>
              </div>

              {(detailRec.chapter || detailRec.lessonNum || detailRec.lessonTitle) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 bg-slate-50/40 dark:bg-slate-800/30">
                  <span className="font-bold text-slate-900 dark:text-slate-100">មេរៀនបង្រៀន៖ </span>
                  {[detailRec.chapter, detailRec.lessonNum, detailRec.lessonTitle]
                    .filter(Boolean)
                    .join(' — ')}
                </div>
              )}

              {/* Recommendations */}
              {detailRec.recommendations && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>អនុសាសន៍រួមរបស់គណៈអធិការកិច្ច</span>
                  </div>
                  <p className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {detailRec.recommendations}
                  </p>
                </div>
              )}

              {/* 9-Section Breakdown */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs md:text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    លទ្ធផលលម្អិតតាមផ្នែក ({toKhmerNum(getEvalMaxScore(detailRec))} សូចនាករ)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowAllIndicators((v) => !v)}
                    className="text-xs font-bold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    {showAllIndicators
                      ? 'បង្ហាញតែចំណុចកែលម្អ'
                      : `បង្ហាញសូចនាករទាំង ${toKhmerNum(getEvalMaxScore(detailRec))}`}
                  </button>
                </div>

                <div className="space-y-2">
                  {buildSectionBreakdown(detailRec).map((sec) => (
                    <div
                      key={sec.sec}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {sec.title}{' '}
                          <span className="font-normal text-slate-500">{sec.pointsLabel}</span>
                        </div>
                        <div className="text-xs font-bold tabular-nums">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            ល្អ {toKhmerNum(sec.goodCount)}/{toKhmerNum(sec.totalCount)}
                          </span>
                          {sec.improveItems.length > 0 && (
                            <span className="text-amber-700 dark:text-amber-400 ml-2">
                              · កែលម្អ {toKhmerNum(sec.improveItems.length)}
                            </span>
                          )}
                        </div>
                      </div>

                      {sec.commentText && (
                        <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-lg px-2.5 py-1.5">
                          <span className="font-semibold">យោបល់តាមផ្នែក៖ </span>
                          {sec.commentText}
                        </div>
                      )}

                      {showAllIndicators ? (
                        <ul className="space-y-1 text-xs">
                          {sec.allItems.map((it, i) => (
                            <li
                              key={`${sec.sec}-${i}`}
                              className={`flex items-start justify-between gap-2 px-2 py-1 rounded-lg ${
                                it.score === 'IMPROVE'
                                  ? 'bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <span>
                                {it.stepTitle ? `[${it.stepTitle}] ` : ''}
                                {toKhmerNum(it.num)}. {it.label}
                              </span>
                              <span
                                className={`font-bold whitespace-nowrap shrink-0 ${
                                  it.score === 'IMPROVE'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {it.score === 'IMPROVE' ? 'កែលម្អ' : 'ល្អ'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        sec.improveItems.length > 0 && (
                          <ul className="space-y-1 text-xs">
                            {sec.improveItems.map((it, i) => (
                              <li
                                key={`${sec.sec}-imp-${i}`}
                                className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200"
                              >
                                <span className="font-bold shrink-0">កែលម្អ៖</span>
                                <span>
                                  {it.stepTitle ? `[${it.stepTitle}] ` : ''}
                                  {toKhmerNum(it.num)}. {it.label}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Teacher Comment Editor */}
              <div className="rounded-xl border border-teal-200 dark:border-teal-900/50 bg-teal-50/40 dark:bg-teal-950/20 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-teal-900 dark:text-teal-200">
                    <UserCheck className="w-4 h-4" />
                    <span>យោបល់គ្រូបង្រៀន (បង្ហាញលើទម្រង់ផ្លូវការ A4)</span>
                  </div>
                  {!canEditCommentFor(detailRec) && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      កែប្រែបានតែដោយគ្រូបង្រៀនម្ចាស់កំណត់ត្រា ឬគណៈអធិការកិច្ច
                    </span>
                  )}
                </div>

                <textarea
                  rows={3}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  disabled={!canEditCommentFor(detailRec) || savingComment}
                  placeholder="បញ្ចូលមតិឆ្លើយតប ការទទួលស្គាល់ ឬផែនការកែលម្អរបស់គ្រូបង្រៀន..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-70"
                />

                {canEditCommentFor(detailRec) && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveTeacherComment}
                      disabled={savingComment}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingComment ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកយោបល់គ្រូបង្រៀន'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* OFFICIAL A4 PRINT & EXPORT MODAL */}
      {printRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50">
              <div className="font-bold text-sm text-slate-900">
                ទម្រង់ឧបករណ៍អធិការកិច្ចថ្នាក់រៀន (A4) — {printRec.teacherName || 'គ្រូបង្រៀន'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ExportActionBar
                  compact
                  onExportExcel={() => exportEvaluationExcel(printRec)}
                  printRef={printSheetRef}
                  fileName={`ឧបករណ៍អធិការកិច្ច_${printRec.teacherName || 'Evaluation'}`}
                  orientation="portrait"
                  shareTitle={`ឧបករណ៍អធិការកិច្ច — ${printRec.teacherName || 'គ្រូបង្រៀន'}`}
                  shareText={`ពិន្ទុសរុប ${toKhmerNum(printRec.totalScore)}/${toKhmerNum(
                    getEvalMaxScore(printRec)
                  )} • ${printRec.gradeClass} (${printRec.subject})`}
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>បោះពុម្ព</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintRec(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-5 bg-slate-100">
              <div
                ref={printSheetRef}
                className="print-target bg-white border border-slate-300 rounded-xl p-6 text-slate-900"
              >
                <InspectionTool89PrintSheet
                  record={printRec}
                  orgInfo={orgInfo}
                  parentOrgLine={parentOrgLine}
                  staffList={staffList}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
