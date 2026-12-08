import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  History,
  MessageSquare,
  Printer,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  Employee,
  OrgInfo,
  StaffMonthlySelfInspection,
  StaffSelfInspectionCriterionScore,
  UserSession,
} from '../types';
import { apiDelete, apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import {
  TI_89_SECTIONS,
  getSectionCommentKey,
  getSectionsForTeacher,
  isHomeroomTeacherFromEmp,
} from '../utils/inspectionTool89';
import {
  KH_MONTHS,
  getKhmerFormattedDates,
  getParentOrgWithDistrict,
  getTodayYMDLocal,
  toKhmerNum,
} from '../utils/khmer';
import {
  STAFF_MONTHLY_SELF_INSPECTION_CRITERIA,
  STAFF_SELF_INSPECTION_MAX_SCORE,
  TEACHER_SELF_EVAL_81_MAX_SCORE,
  TEACHER_SELF_EVAL_89_INDICATORS,
  TEACHER_SELF_EVAL_89_MAX_SCORE,
  computeTeacherSelf89Summary,
  createDefaultTeacherSelf89Scores,
  getTeacherSelfEval89Indicators,
  isTeacherSelfEval89Record,
  levelToKhmerLabel,
  levelToScorePoints,
} from '../utils/staffMonthlySelfInspection';
import { ExportActionBar } from './ExportActionBar';
import { KhmerDateInput } from './KhmerDateInput';
import { StaffSignatureBlock } from './StaffSignatureBlock';
import { useUi } from './UiFeedback';

interface StaffMonthlySelfInspectionSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  staffList?: Employee[];
  items: StaffMonthlySelfInspection[];
  isReviewer: boolean;
  defaultTab?: 'mine' | 'all';
  onReload: () => void | Promise<void>;
}

function normNameKey(val?: string | null): string {
  return String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export const StaffMonthlySelfInspectionSection: React.FC<
  StaffMonthlySelfInspectionSectionProps
> = ({ user, orgInfo, staffList = [], items, isReviewer, defaultTab, onReload }) => {
  const { notify, confirmAction } = useUi();

  const [modeTab, setModeTab] = useState<'mine' | 'all'>(() =>
    defaultTab || (isReviewer ? 'all' : 'mine')
  );

  const nowDate = useMemo(() => new Date(), []);
  const [selectedMonth, setSelectedMonth] = useState<number>(nowDate.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState<number>(nowDate.getFullYear());
  const [targetStaffName, setTargetStaffName] = useState<string>(user.nameKh || '');
  const targetEmp = useMemo(
    () =>
      staffList.find(
        (s) => normNameKey(s.nameKh) === normNameKey(targetStaffName || user.nameKh)
      ),
    [staffList, targetStaffName, user.nameKh]
  );
  const [isHomeroomTeacher, setIsHomeroomTeacher] = useState<boolean>(() =>
    isHomeroomTeacherFromEmp(targetEmp)
  );
  const [date, setDate] = useState<string>(getTodayYMDLocal);
  const [scores, setScores] = useState<StaffSelfInspectionCriterionScore[]>(() =>
    createDefaultTeacherSelf89Scores('GOOD')
  );
  const [sectionComments, setSectionComments] = useState<Record<string, string>>({});
  const [activeSectionFilter, setActiveSectionFilter] = useState<'ALL' | number>('ALL');
  const [completedHighlights, setCompletedHighlights] = useState('');
  const [challenges, setChallenges] = useState('');
  const [selfImprovementPlan, setSelfImprovementPlan] = useState('');
  const [needsInspectionSupport, setNeedsInspectionSupport] = useState(false);
  const [supportTopic, setSupportTopic] = useState('');
  const [saving, setSaving] = useState(false);

  // All-staff oversight filters
  const [allFilterStatus, setAllFilterStatus] = useState<
    'ALL' | 'SUBMITTED' | 'MISSING' | 'SUPPORT'
  >('ALL');
  const [allSearch, setAllSearch] = useState('');

  // Detail + Acknowledge / Print Modal
  const [detailRec, setDetailRec] = useState<StaffMonthlySelfInspection | null>(null);
  const [ackDraft, setAckDraft] = useState('');
  const [ackSaving, setAckSaving] = useState(false);
  const [printRec, setPrintRec] = useState<StaffMonthlySelfInspection | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const parentOrgLine = useMemo(() => getParentOrgWithDistrict(orgInfo), [orgInfo]);

  const activeSections = useMemo(
    () => getSectionsForTeacher(isHomeroomTeacher),
    [isHomeroomTeacher]
  );
  const activeIndicators = useMemo(
    () => getTeacherSelfEval89Indicators(isHomeroomTeacher),
    [isHomeroomTeacher]
  );

  // Flat index lookup helpers by section / step
  const indicatorsBySection = useMemo(() => {
    const map = new Map<number, typeof TEACHER_SELF_EVAL_89_INDICATORS>();
    for (const ind of activeIndicators) {
      const list = map.get(ind.section) || [];
      list.push(ind);
      map.set(ind.section, list);
    }
    return map;
  }, [activeIndicators]);

  // Load existing submission into the form whenever (targetStaffName, selectedMonth, selectedYear) changes
  const matchedFormRecord = useMemo(() => {
    const key = normNameKey(targetStaffName || user.nameKh);
    return items.find(
      (it) =>
        Number(it.month) === Number(selectedMonth) &&
        Number(it.year) === Number(selectedYear) &&
        normNameKey(it.staffName) === key
    );
  }, [items, targetStaffName, user.nameKh, selectedMonth, selectedYear]);

  useEffect(() => {
    if (matchedFormRecord) {
      const recHomeroom =
        typeof matchedFormRecord.isHomeroomTeacher === 'boolean'
          ? matchedFormRecord.isHomeroomTeacher
          : Number(matchedFormRecord.maxScore) === TEACHER_SELF_EVAL_81_MAX_SCORE
          ? false
          : isHomeroomTeacherFromEmp(targetEmp);
      setIsHomeroomTeacher(recHomeroom);
      if (!recHomeroom && activeSectionFilter === 1) {
        setActiveSectionFilter('ALL');
      }
      setDate(matchedFormRecord.date || getTodayYMDLocal());
      if (isTeacherSelfEval89Record(matchedFormRecord)) {
        const byIdx = new Map((matchedFormRecord.scores || []).map((s) => [s.index, s]));
        setScores(
          TEACHER_SELF_EVAL_89_INDICATORS.map((ind) => ({
            index: ind.index,
            level: byIdx.get(ind.index)?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
            note: byIdx.get(ind.index)?.note || '',
          }))
        );
        setSectionComments(
          matchedFormRecord.sectionComments && typeof matchedFormRecord.sectionComments === 'object'
            ? { ...matchedFormRecord.sectionComments }
            : {}
        );
      } else {
        // Legacy 10-item record: upgrade form into full 89/81-indicator form keeping reflections
        setScores(createDefaultTeacherSelf89Scores('GOOD', true));
        setSectionComments({});
      }
      setCompletedHighlights(matchedFormRecord.completedHighlights || '');
      setChallenges(matchedFormRecord.challenges || '');
      setSelfImprovementPlan(matchedFormRecord.selfImprovementPlan || '');
      setNeedsInspectionSupport(Boolean(matchedFormRecord.needsInspectionSupport));
      setSupportTopic(matchedFormRecord.supportTopic || '');
    } else {
      const empHomeroom = isHomeroomTeacherFromEmp(targetEmp);
      setIsHomeroomTeacher(empHomeroom);
      if (!empHomeroom && activeSectionFilter === 1) {
        setActiveSectionFilter('ALL');
      }
      setDate(getTodayYMDLocal());
      setScores(createDefaultTeacherSelf89Scores('GOOD', true));
      setSectionComments({});
      setCompletedHighlights('');
      setChallenges('');
      setSelfImprovementPlan('');
      setNeedsInspectionSupport(false);
      setSupportTopic('');
    }
  }, [matchedFormRecord, targetEmp]);

  const liveSummary = useMemo(
    () => computeTeacherSelf89Summary(scores, isHomeroomTeacher),
    [scores, isHomeroomTeacher]
  );

  const scoreByIdxMap = useMemo(() => {
    const m = new Map<number, StaffSelfInspectionCriterionScore>();
    scores.forEach((s) => m.set(s.index, s));
    return m;
  }, [scores]);

  const updateIndicatorLevel = (index: number, level: 'GOOD' | 'IMPROVE') => {
    setScores((prev) => prev.map((s) => (s.index === index ? { ...s, level } : s)));
  };

  const updateIndicatorNote = (index: number, note: string) => {
    setScores((prev) => prev.map((s) => (s.index === index ? { ...s, note } : s)));
  };

  const setSectionLevelAll = (secNum: number, level: 'GOOD' | 'IMPROVE') => {
    const secInds = indicatorsBySection.get(secNum) || [];
    const idxSet = new Set(secInds.map((i) => i.index));
    setScores((prev) => prev.map((s) => (idxSet.has(s.index) ? { ...s, level } : s)));
  };

  const handleAutoFillFromHistory = () => {
    const key = normNameKey(targetStaffName || user.nameKh);
    const candidates = items
      .filter((it) => normNameKey(it.staffName) === key && it.id !== matchedFormRecord?.id)
      .sort((a, b) => Number(b.year) * 100 + Number(b.month) - (Number(a.year) * 100 + Number(a.month)));

    const latest = candidates[0];
    if (!latest) {
      notify('មិនទាន់មានទិន្នន័យស្វ័យអធិការកិច្ចចាស់សម្រាប់គ្រូ/បុគ្គលិកនេះទេ!', 'warning');
      return;
    }

    if (isTeacherSelfEval89Record(latest)) {
      const byIdx = new Map((latest.scores || []).map((s) => [s.index, s]));
      setScores(
        TEACHER_SELF_EVAL_89_INDICATORS.map((ind) => ({
          index: ind.index,
          level: byIdx.get(ind.index)?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
          note: byIdx.get(ind.index)?.note || '',
        }))
      );
      setSectionComments(
        latest.sectionComments && typeof latest.sectionComments === 'object'
          ? { ...latest.sectionComments }
          : {}
      );
    } else {
      // Legacy 10-criteria self-inspection mapping
      const legacyNotes = (latest.scores || [])
        .map((s) => (s.note ? `${s.note}` : ''))
        .filter(Boolean);
      const hasLegacyImprove = (latest.scores || []).some((s) => s.level === 'IMPROVE');
      setScores(createDefaultTeacherSelf89Scores('GOOD', true));
      const mergedComments: Record<string, string> = {};
      if (legacyNotes.length > 0) {
        mergedComments[getSectionCommentKey(9)] = `ពីស្វ័យអធិការកិច្ចចាស់៖ ${legacyNotes.join('; ')}`;
      }
      if (hasLegacyImprove) {
        mergedComments[getSectionCommentKey(7, 1)] = 'មានចំណុចត្រូវកែលម្អពីខែមុន';
      }
      setSectionComments(mergedComments);
    }

    if (latest.completedHighlights) setCompletedHighlights(latest.completedHighlights);
    if (latest.challenges) setChallenges(latest.challenges);
    if (latest.selfImprovementPlan) setSelfImprovementPlan(latest.selfImprovementPlan);
    setNeedsInspectionSupport(Boolean(latest.needsInspectionSupport));
    if (latest.supportTopic) setSupportTopic(latest.supportTopic);

    const mLabel = KH_MONTHS[(latest.month || 1) - 1] || String(latest.month);
    notify(
      `បានទាញទិន្នន័យចាស់ពីស្វ័យអធិការកិច្ចខែ ${mLabel} ${toKhmerNum(latest.year)} បំពេញជូនរួចរាល់! សូមពិនិត្យ និងចុចរក្សាទុក។`,
      'success'
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payloadScores = activeIndicators.map((ind) => {
        const cur = scoreByIdxMap.get(ind.index);
        return {
          index: ind.index,
          level: cur?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
          note: cur?.note || '',
        };
      });
      const res = await apiPost<{
        success: boolean;
        message?: string;
        record?: StaffMonthlySelfInspection;
      }>('/api/tech-inspect/staff-self-inspections', {
        id: matchedFormRecord?.id || undefined,
        month: selectedMonth,
        year: selectedYear,
        date,
        staffName: isReviewer ? targetStaffName || user.nameKh : user.nameKh,
        evaluationMode: '89',
        isHomeroomTeacher,
        scores: payloadScores,
        sectionComments,
        completedHighlights: completedHighlights.trim(),
        challenges: challenges.trim(),
        selfImprovementPlan: selfImprovementPlan.trim(),
        needsInspectionSupport,
        supportTopic: needsInspectionSupport ? supportTopic.trim() : '',
      });
      if (res?.success) {
        notify(
          res.message || 'បានរក្សាទុកស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ៨៩ ជោគជ័យ!',
          'success'
        );
        await onReload();
      } else {
        notify(res?.message || 'មិនអាចរក្សាទុកស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការរក្សាទុក!', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rec: StaffMonthlySelfInspection) => {
    if (
      !(await confirmAction(
        `តើអ្នកពិតជាចង់លុបប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនខែ ${
          KH_MONTHS[(rec.month || 1) - 1]
        } ${toKhmerNum(rec.year)} របស់ ${rec.staffName} មែនទេ?`
      ))
    ) {
      return;
    }
    try {
      const res = await apiDelete<{ success: boolean; message?: string }>(
        `/api/tech-inspect/staff-self-inspections/${rec.id}`
      );
      if (res?.success) {
        if (detailRec?.id === rec.id) setDetailRec(null);
        notify(res.message || 'បានលុបជោគជ័យ!', 'info');
        await onReload();
      } else {
        notify(res?.message || 'មិនអាចលុបបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មិនអាចលុបបានទេ!', 'error');
    }
  };

  const handleSaveAcknowledge = async () => {
    if (!detailRec) return;
    setAckSaving(true);
    try {
      const res = await apiPost<{
        success: boolean;
        message?: string;
        record?: StaffMonthlySelfInspection;
      }>(`/api/tech-inspect/staff-self-inspections/${detailRec.id}/acknowledge`, {
        reviewerAcknowledgeNote: ackDraft.trim(),
      });
      if (res?.success && res.record) {
        setDetailRec(res.record);
        notify(res.message || 'បានរក្សាទុកមតិទទួលស្គាល់ជោគជ័យ!', 'success');
        await onReload();
      } else {
        notify(res?.message || 'មិនអាចរក្សាទុកមតិបានទេ!', 'error');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'មិនអាចរក្សាទុកមតិបានទេ!', 'error');
    } finally {
      setAckSaving(false);
    }
  };

  // My history records
  const myRecords = useMemo(() => {
    const key = normNameKey(user.nameKh);
    return items
      .filter((r) => normNameKey(r.staffName) === key)
      .sort((a, b) => b.year * 100 + b.month - (a.year * 100 + a.month));
  }, [items, user.nameKh]);

  // All-staff compliance rows for selected (selectedMonth, selectedYear)
  const monthlyAllStaffRows = useMemo(() => {
    const monthItems = items.filter(
      (r) => Number(r.month) === Number(selectedMonth) && Number(r.year) === Number(selectedYear)
    );
    const byStaffKey = new Map<string, StaffMonthlySelfInspection>();
    monthItems.forEach((it) => {
      byStaffKey.set(normNameKey(it.staffName), it);
    });

    const rosterRows: {
      staffName: string;
      staffGender: string;
      staffDuty: string;
      staffSubject: string;
      record?: StaffMonthlySelfInspection;
    }[] = [];

    const seenKeys = new Set<string>();
    (staffList || []).forEach((emp) => {
      const k = normNameKey(emp.nameKh);
      if (!k || seenKeys.has(k)) return;
      seenKeys.add(k);
      rosterRows.push({
        staffName: emp.nameKh,
        staffGender: emp.gender || '',
        staffDuty: emp.duty || 'បុគ្គលិក',
        staffSubject: emp.subject || '',
        record: byStaffKey.get(k),
      });
    });

    monthItems.forEach((it) => {
      const k = normNameKey(it.staffName);
      if (k && !seenKeys.has(k)) {
        seenKeys.add(k);
        rosterRows.push({
          staffName: it.staffName,
          staffGender: it.staffGender || '',
          staffDuty: it.staffDuty || 'បុគ្គលិក',
          staffSubject: it.staffSubject || '',
          record: it,
        });
      }
    });

    return rosterRows;
  }, [items, staffList, selectedMonth, selectedYear]);

  const allStats = useMemo(() => {
    const totalStaff = monthlyAllStaffRows.length;
    const submittedRows = monthlyAllStaffRows.filter((r) => Boolean(r.record));
    const submittedCount = submittedRows.length;
    const missingCount = Math.max(0, totalStaff - submittedCount);
    const supportCount = submittedRows.filter((r) => r.record?.needsInspectionSupport).length;
    const avgPct =
      submittedCount > 0
        ? Math.round(
            submittedRows.reduce((s, r) => {
              const rec = r.record!;
              const max = Number(rec.maxScore) || TEACHER_SELF_EVAL_89_MAX_SCORE;
              return s + (max > 0 ? (Number(rec.totalScore || 0) / max) * 100 : 0);
            }, 0) / submittedCount
          )
        : 0;
    const eval89Rows = submittedRows.filter((r) => isTeacherSelfEval89Record(r.record));
    const avgScore89 =
      eval89Rows.length > 0
        ? Math.round(
            (eval89Rows.reduce((s, r) => s + Number(r.record?.totalScore || 0), 0) /
              eval89Rows.length) *
              10
          ) / 10
        : 0;
    return { totalStaff, submittedCount, missingCount, supportCount, avgPct, avgScore89 };
  }, [monthlyAllStaffRows]);

  const filteredAllStaffRows = useMemo(() => {
    const q = allSearch.trim().toLowerCase();
    return monthlyAllStaffRows.filter((row) => {
      if (allFilterStatus === 'SUBMITTED' && !row.record) return false;
      if (allFilterStatus === 'MISSING' && row.record) return false;
      if (allFilterStatus === 'SUPPORT' && !row.record?.needsInspectionSupport) return false;
      if (q) {
        const hay = [
          row.staffName,
          row.staffDuty,
          row.staffSubject,
          row.record?.ratingLabel,
          row.record?.supportTopic,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monthlyAllStaffRows, allFilterStatus, allSearch]);

  const buildPreviewRecordFromForm = (): StaffMonthlySelfInspection => {
    const emp = staffList.find(
      (s) => normNameKey(s.nameKh) === normNameKey(targetStaffName || user.nameKh)
    );
    return {
      id: matchedFormRecord?.id || 'PREVIEW',
      month: selectedMonth,
      year: selectedYear,
      date,
      staffName: emp?.nameKh || targetStaffName || user.nameKh,
      staffGender: emp?.gender || user.gender || '',
      staffDuty: emp?.duty || user.duty || 'បុគ្គលិក',
      staffSubject: emp?.subject || '',
      evaluationMode: '89',
      isHomeroomTeacher,
      scores: activeIndicators.map((ind) => {
        const cur = scoreByIdxMap.get(ind.index);
        return {
          index: ind.index,
          level: cur?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD',
          note: cur?.note || '',
        };
      }),
      sectionComments,
      totalScore: liveSummary.totalScore,
      maxScore: liveSummary.maxScore,
      ratingLabel: liveSummary.ratingLabel,
      completedHighlights,
      challenges,
      selfImprovementPlan,
      needsInspectionSupport,
      supportTopic,
      reviewerAcknowledgeNote: matchedFormRecord?.reviewerAcknowledgeNote,
      acknowledgedBy: matchedFormRecord?.acknowledgedBy,
      acknowledgedAt: matchedFormRecord?.acknowledgedAt,
      submittedAt: matchedFormRecord?.submittedAt || date,
      updatedAt: date,
    };
  };

  const handleExportAllExcel = () => {
    if (!filteredAllStaffRows.length) {
      notify('គ្មានទិន្នន័យសម្រាប់ទាញចេញទេ!', 'warning');
      return;
    }
    const mName = KH_MONTHS[(selectedMonth || 1) - 1] || String(selectedMonth);
    exportObjectsToExcel(
      filteredAllStaffRows.map((row, idx) => ({
        'ល.រ': idx + 1,
        ឈ្មោះបុគ្គលិក: row.staffName,
        ភេទ: row.staffGender,
        តួនាទី: row.staffDuty,
        មុខវិជ្ជា: row.staffSubject,
        ប្រចាំខែ: `${mName} ${selectedYear}`,
        ទម្រង់: row.record
          ? isTeacherSelfEval89Record(row.record)
            ? '៨៩ សូចនាករ'
            : '១០ សូចនាករ (ចាស់)'
          : '',
        ស្ថានភាព: row.record ? 'បានដាក់ស្នើ' : 'មិនទាន់ដាក់ស្នើ',
        ពិន្ទុ: row.record ? `${row.record.totalScore}/${row.record.maxScore}` : '',
        កម្រិតវាយតម្លៃ: row.record?.ratingLabel || '',
        ចំណុចខ្លាំងប្រចាំខែ: row.record?.completedHighlights || '',
        បញ្ហាប្រឈម: row.record?.challenges || '',
        ផែនការកែលម្អ: row.record?.selfImprovementPlan || '',
        ស្នើសុំជំនួយបច្ចេកទេស: row.record?.needsInspectionSupport
          ? `បាទ/ចាស (${row.record.supportTopic || ''})`
          : 'ទេ',
        មតិទទួលស្គាល់: row.record?.reviewerAcknowledgeNote || '',
      })),
      'TeacherWorkSelfEval89',
      `ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន_${mName}_${selectedYear}.xlsx`
    );
  };

  const handleExportSingleExcel = (rec: StaffMonthlySelfInspection) => {
    const byIdx = new Map((rec.scores || []).map((s) => [s.index, s]));
    const mName = KH_MONTHS[(rec.month || 1) - 1] || String(rec.month);
    const is89 = isTeacherSelfEval89Record(rec);

    if (!is89) {
      const rows = STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.map((c) => {
        const sc = byIdx.get(c.index);
        const lv = sc?.level || 'GOOD';
        return {
          'ល.រ': c.khNo,
          ផ្នែក: c.category,
          សូចនាករវាយតម្លៃ: c.title,
          កម្រិតវាយតម្លៃ: levelToKhmerLabel(lv, false),
          ពិន្ទុ: levelToScorePoints(lv, false),
          កំណត់សម្គាល់: sc?.note || '',
        };
      });
      rows.push({
        'ល.រ': '',
        ផ្នែក: 'សរុប',
        សូចនាករវាយតម្លៃ: `${rec.staffName} — ខែ${mName} ${rec.year}`,
        កម្រិតវាយតម្លៃ: rec.ratingLabel,
        ពិន្ទុ: rec.totalScore,
        កំណត់សម្គាល់: `/${rec.maxScore} ពិន្ទុ`,
      });
      exportObjectsToExcel(
        rows,
        'TeacherSelfEval',
        `ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន_${rec.staffName}_${mName}_${rec.year}.xlsx`
      );
      return;
    }

    const recIsHomeroom =
      rec.isHomeroomTeacher !== false && Number(rec.maxScore) !== TEACHER_SELF_EVAL_81_MAX_SCORE;
    const rows = getTeacherSelfEval89Indicators(recIsHomeroom).map((ind) => {
      const sc = byIdx.get(ind.index);
      const lv = sc?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD';
      const secComment = rec.sectionComments?.[ind.commentKey] || '';
      return {
        'ល.រ': ind.index,
        ផ្នែកវាយតម្លៃ: ind.sectionTitle,
        ជំហាន: ind.stepTitle || '—',
        សូចនាករវាយតម្លៃ: `${ind.itemNumInGroup}. ${ind.label}`,
        លទ្ធផលវាយតម្លៃ: lv === 'GOOD' ? 'ល្អ (១)' : 'ត្រូវកែលម្អ (០)',
        ពិន្ទុ: levelToScorePoints(lv, true),
        កំណត់សម្គាល់: sc?.note || secComment,
      };
    });
    rows.push({
      'ល.រ': 0,
      ផ្នែកវាយតម្លៃ: 'សរុប',
      ជំហាន: '',
      សូចនាករវាយតម្លៃ: `${rec.staffName} — ខែ${mName} ${rec.year}`,
      លទ្ធផលវាយតម្លៃ: rec.ratingLabel,
      ពិន្ទុ: rec.totalScore,
      កំណត់សម្គាល់: `/${rec.maxScore || (recIsHomeroom ? TEACHER_SELF_EVAL_89_MAX_SCORE : TEACHER_SELF_EVAL_81_MAX_SCORE)} ពិន្ទុ`,
    });
    exportObjectsToExcel(
      rows,
      'TeacherSelfEval89',
      `ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន_${recIsHomeroom ? '89' : '81'}សូចនាករ_${rec.staffName}_${mName}_${rec.year}.xlsx`
    );
  };

  const resolveStaffSignatureUrl = (staffName?: string): string => {
    const key = normNameKey(staffName);
    if (!key) return '';
    const emp = staffList.find((e) => normNameKey(e.nameKh) === key);
    if (emp?.signatureUrl) return emp.signatureUrl;
    if (normNameKey(user.nameKh) === key && user.signatureUrl) return user.signatureUrl;
    return '';
  };

  const visibleSections = useMemo(
    () =>
      activeSectionFilter === 'ALL'
        ? activeSections
        : activeSections.filter((s) => s.sec === activeSectionFilter),
    [activeSectionFilter, activeSections]
  );

  // Compute flat index base for Section VII steps
  const sec7StartIndex = useMemo(() => {
    let idx = 1;
    for (const sec of TI_89_SECTIONS) {
      if (sec.sec === 7) return idx;
      idx += sec.items.length;
    }
    return idx;
  }, []);

  const sectionStartIndices = useMemo(() => {
    const map = new Map<number, number>();
    let idx = 1;
    for (const sec of TI_89_SECTIONS) {
      map.set(sec.sec, idx);
      idx += sec.items.length;
    }
    return map;
  }, []);

  const renderDetail89OrLegacyTable = (rec: StaffMonthlySelfInspection) => {
    const byIdx = new Map((rec.scores || []).map((s) => [s.index, s]));
    if (!isTeacherSelfEval89Record(rec)) {
      return (
        <table className="official-table text-xs">
          <thead>
            <tr>
              <th className="w-10">ល.រ</th>
              <th>លក្ខណៈវិនិច្ឆ័យ</th>
              <th className="w-28">លទ្ធផល</th>
              <th className="w-48">កំណត់សម្គាល់</th>
            </tr>
          </thead>
          <tbody>
            {STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.map((c) => {
              const sc = byIdx.get(c.index);
              const lv = sc?.level || 'GOOD';
              return (
                <tr key={c.index}>
                  <td className="text-center font-bold">{c.khNo}</td>
                  <td>{c.title}</td>
                  <td className="text-center font-bold">{levelToKhmerLabel(lv, false)}</td>
                  <td>{sc?.note || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      );
    }

    const recIsHomeroom =
      rec.isHomeroomTeacher !== false && Number(rec.maxScore) !== TEACHER_SELF_EVAL_81_MAX_SCORE;
    const recIndicators = getTeacherSelfEval89Indicators(recIsHomeroom);

    return (
      <table className="official-table text-xs">
        <thead>
          <tr>
            <th className="w-10">ល.រ</th>
            <th className="w-40">ផ្នែក / ជំហាន</th>
            <th>
              សូចនាករវាយតម្លៃ ({toKhmerNum(recIndicators.length)} សូចនាករ)
            </th>
            <th className="w-28">លទ្ធផល</th>
            <th className="w-40">កំណត់សម្គាល់</th>
          </tr>
        </thead>
        <tbody>
          {recIndicators.map((ind) => {
            const sc = byIdx.get(ind.index);
            const lv = sc?.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD';
            return (
              <tr key={ind.index}>
                <td className="text-center font-bold tabular-nums">{toKhmerNum(ind.index)}</td>
                <td className="font-semibold text-slate-800">
                  <div>{ind.sectionTitle}</div>
                  {ind.stepTitle && <div className="text-[11px] text-slate-500">{ind.stepTitle}</div>}
                </td>
                <td>
                  {toKhmerNum(ind.itemNumInGroup)}. {ind.label}
                </td>
                <td
                  className={`text-center font-bold ${
                    lv === 'GOOD' ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {lv === 'GOOD' ? 'ល្អ (១)' : 'កែលម្អ (០)'}
                </td>
                <td>{sc?.note || rec.sectionComments?.[ind.commentKey] || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  return (
    <div className="space-y-4">
      {/* Mode Switcher when Reviewer */}
      {isReviewer && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 p-1.5 rounded-xl text-xs">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setModeTab('all')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-bold transition-colors ${
                modeTab === 'all'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                តាមដានបុគ្គលិកទាំងអស់ប្រចាំខែ ({toKhmerNum(allStats.submittedCount)}/
                {toKhmerNum(allStats.totalStaff)})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setModeTab('mine')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-bold transition-colors ${
                modeTab === 'mine'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>បំពេញស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន (៨៩ សូចនាករ)</span>
            </button>
          </div>
        </div>
      )}

      {/* ============================================================
          VIEW A: ALL-STAFF MONTHLY COMPLIANCE DASHBOARD (Reviewers)
         ============================================================ */}
      {isReviewer && modeTab === 'all' && (
        <div className="space-y-4 text-xs">
          {/* Month / Year & Toolbar */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ប្រចាំខែ</label>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(Number(e.target.value))}
                    className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
                  >
                    {KH_MONTHS.map((m, idx) => (
                      <option key={m} value={idx + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ឆ្នាំ</label>
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(Number(e.target.value))}
                    className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold tabular-nums"
                  >
                    <option value={2025}>២០២៥</option>
                    <option value={2026}>២០២៦</option>
                    <option value={2027}>២០២៧</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ស្ថានភាព</label>
                  <select
                    value={allFilterStatus}
                    onChange={(e) => setAllFilterStatus(e.target.value as any)}
                    className="px-3 py-1.5 border border-slate-300 rounded-xl bg-white font-semibold"
                  >
                    <option value="ALL">បុគ្គលិកទាំងអស់ ({toKhmerNum(allStats.totalStaff)})</option>
                    <option value="SUBMITTED">
                      ✅ បានធ្វើស្វ័យវាយតម្លៃ ({toKhmerNum(allStats.submittedCount)})
                    </option>
                    <option value="MISSING">
                      ⏳ មិនទាន់ធ្វើ ({toKhmerNum(allStats.missingCount)})
                    </option>
                    <option value="SUPPORT">
                      🧭 ស្នើសុំជំនួយបច្ចេកទេស ({toKhmerNum(allStats.supportCount)})
                    </option>
                  </select>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={allSearch}
                    onChange={(e) => setAllSearch(e.target.value)}
                    placeholder="ស្វែងរកឈ្មោះបុគ្គលិក..."
                    className="pl-8 pr-3 py-1.5 border border-slate-300 rounded-xl bg-white w-48 sm:w-56"
                  />
                </div>
              </div>

              <ExportActionBar
                compact
                onExportExcel={handleExportAllExcel}
                fileName={`ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន_${KH_MONTHS[selectedMonth - 1]}_${selectedYear}`}
                clearModuleKey="tech_inspect_staff_self"
                clearModuleLabel="ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន"
                userForClear={user}
                clearAuth={{
                  isAdmin: user.isAdmin,
                  canTechInspect: user.canTechInspect,
                  canInspect: user.canInspect,
                  canManage: isReviewer,
                }}
                canClearOnExport={isReviewer}
                onAfterClear={onReload}
              />
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-[11px] font-semibold text-slate-500">បុគ្គលិកសរុប</div>
                <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                  {toKhmerNum(allStats.totalStaff)} នាក់
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3">
                <div className="text-[11px] font-semibold text-emerald-700">បានដាក់ស្នើ</div>
                <div className="text-lg font-extrabold text-emerald-800 tabular-nums">
                  {toKhmerNum(allStats.submittedCount)} នាក់
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3">
                <div className="text-[11px] font-semibold text-amber-700">មិនទាន់បានធ្វើ</div>
                <div className="text-lg font-extrabold text-amber-800 tabular-nums">
                  {toKhmerNum(allStats.missingCount)} នាក់
                </div>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3">
                <div className="text-[11px] font-semibold text-sky-700">ពិន្ទុមធ្យម (/៨៩)</div>
                <div className="text-lg font-extrabold text-sky-800 tabular-nums">
                  {allStats.avgScore89 > 0
                    ? `${toKhmerNum(allStats.avgScore89)}`
                    : allStats.submittedCount > 0
                    ? `${toKhmerNum(allStats.avgPct)}%`
                    : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-purple-200 bg-purple-50/80 p-3 col-span-2 sm:col-span-1">
                <div className="text-[11px] font-semibold text-purple-700">ស្នើសុំជំនួយ</div>
                <div className="text-lg font-extrabold text-purple-800 tabular-nums">
                  {toKhmerNum(allStats.supportCount)} នាក់
                </div>
              </div>
            </div>
          </div>

          {/* All-Staff Roster Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="p-2.5 text-center w-10">ល.រ</th>
                  <th className="p-2.5">ឈ្មោះបុគ្គលិក / គ្រូបង្រៀន</th>
                  <th className="p-2.5">តួនាទី / មុខវិជ្ជា</th>
                  <th className="p-2.5 text-center">ស្ថានភាព</th>
                  <th className="p-2.5 text-center">ពិន្ទុ (/៨៩)</th>
                  <th className="p-2.5 text-center">កម្រិត</th>
                  <th className="p-2.5">ចំណុចខ្លាំង / ជំនួយ</th>
                  <th className="p-2.5 text-center w-44">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAllStaffRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      មិនមានទិន្នន័យបុគ្គលិកតាមលក្ខខណ្ឌនេះទេ
                    </td>
                  </tr>
                ) : (
                  filteredAllStaffRows.map((row, idx) => {
                    const rec = row.record;
                    return (
                      <tr key={row.staffName} className="hover:bg-slate-50">
                        <td className="p-2.5 text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900">{row.staffName}</div>
                          {row.staffGender && (
                            <div className="text-[11px] text-slate-500">{row.staffGender}</div>
                          )}
                        </td>
                        <td className="p-2.5 text-slate-700">
                          <div>{row.staffDuty}</div>
                          {row.staffSubject && (
                            <div className="text-[11px] text-slate-500">{row.staffSubject}</div>
                          )}
                        </td>
                        <td className="p-2.5 text-center">
                          {rec ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              {isTeacherSelfEval89Record(rec) ? '៨៩ សូចនាករ' : '១០ សូចនាករ'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold">
                              <Clock className="w-3 h-3" />
                              មិនទាន់ធ្វើ
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-center font-extrabold tabular-nums text-teal-800">
                          {rec ? `${toKhmerNum(rec.totalScore)}/${toKhmerNum(rec.maxScore)}` : '—'}
                        </td>
                        <td className="p-2.5 text-center font-semibold">
                          {rec ? rec.ratingLabel : '—'}
                        </td>
                        <td className="p-2.5 max-w-xs">
                          {rec ? (
                            <div className="space-y-0.5">
                              {rec.needsInspectionSupport && (
                                <div className="text-[11px] font-bold text-purple-700">
                                  🧭 ស្នើសុំជំនួយ៖ {rec.supportTopic || 'បច្ចេកទេស'}
                                </div>
                              )}
                              {rec.completedHighlights && (
                                <div className="line-clamp-2 text-slate-600">
                                  {rec.completedHighlights}
                                </div>
                              )}
                              {rec.acknowledgedBy && (
                                <div className="text-[11px] text-emerald-700 font-semibold">
                                  ✓ ទទួលស្គាល់ដោយ {rec.acknowledgedBy}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">រង់ចាំបុគ្គលិកបំពេញ...</span>
                          )}
                        </td>
                        <td className="p-2.5 text-center space-x-1 whitespace-nowrap">
                          {rec ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailRec(rec);
                                  setAckDraft(rec.reviewerAcknowledgeNote || '');
                                }}
                                className="inline-flex items-center gap-1 bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                              >
                                <Eye className="w-3 h-3" />
                                <span>មើល / មតិ</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPrintRec(rec)}
                                className="inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-800 text-white px-2 py-1 rounded-lg text-[11px] font-semibold"
                              >
                                <Printer className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(rec)}
                                className="inline-flex items-center gap-1 bg-red-500 hover:bg-red-600 text-white px-2 py-1 rounded-lg text-[11px] font-semibold"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setTargetStaffName(row.staffName);
                                setModeTab('mine');
                              }}
                              className="inline-flex items-center gap-1 bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                            >
                              បំពេញជំនួស
                            </button>
                          )}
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

      {/* ============================================================
          VIEW B: TEACHER WORK SELF-EVALUATION (89 INDICATORS) FORM
         ============================================================ */}
      {(!isReviewer || modeTab === 'mine') && (
        <div className="space-y-4">
          <form
            onSubmit={handleSave}
            className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង{' '}
                  {toKhmerNum(liveSummary.maxScore)}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isHomeroomTeacher
                    ? 'គ្រូបន្ទុកថ្នាក់បំពេញទាំង ៩ ផ្នែក (៨៩ សូចនាករ) មុនពេលស្នើសុំអធិការកិច្ច។'
                    : 'គ្រូបង្រៀនមិនមែនគ្រូបន្ទុកថ្នាក់៖ កាត់ចេញផ្នែកទី I (ការរៀបចំថ្នាក់រៀន ៨ ចំណុច) គិតត្រឹម ៨១ សូចនាករ។'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoFillFromHistory}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-300 text-sky-800 hover:bg-sky-100 font-bold whitespace-nowrap shrink-0"
                  title="ទាញពិន្ទុ និងកំណត់សម្គាល់ពីប័ណ្ណស្វ័យអធិការកិច្ចចាស់មកបំពេញស្វ័យប្រវត្តិ"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>ទាញទិន្នន័យចាស់ស្វ័យអធិការកិច្ច</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScores(createDefaultTeacherSelf89Scores('GOOD', true))}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold whitespace-nowrap shrink-0"
                >
                  កំណត់ «ល្អ» ទាំង {toKhmerNum(liveSummary.maxScore)} សូចនាករ
                </button>
                <div className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-900 font-extrabold border border-emerald-300 tabular-nums whitespace-nowrap shrink-0">
                  ពិន្ទុ៖ {toKhmerNum(liveSummary.totalScore)} / {toKhmerNum(liveSummary.maxScore)} ({toKhmerNum(liveSummary.pct)}% · {liveSummary.ratingLabel})
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-start">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">គ្រូបង្រៀន / បុគ្គលិក</label>
                {isReviewer && staffList.length > 0 ? (
                  <select
                    value={targetStaffName}
                    onChange={(e) => setTargetStaffName(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    {!staffList.some((s) => s.nameKh === user.nameKh) && (
                      <option value={user.nameKh}>{user.nameKh}</option>
                    )}
                    {staffList.map((s) => (
                      <option key={s.id} value={s.nameKh}>
                        {s.nameKh}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    readOnly
                    value={user.nameKh}
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-100 font-semibold"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">ប្រចាំខែ</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold"
                >
                  {KH_MONTHS.map((m, idx) => (
                    <option key={m} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">ឆ្នាំ</label>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-semibold tabular-nums"
                >
                  <option value={2025}>២០២៥</option>
                  <option value={2026}>២០២៦</option>
                  <option value={2027}>២០២៧</option>
                </select>
              </div>

              <div>
                <KhmerDateInput
                  dateLabel="កាលបរិច្ឆេទវាយតម្លៃ"
                  dateValue={date}
                  showLunarAndSolarInputs={false}
                  onChange={(next) => setDate(next.date)}
                  placeShort={orgInfo.placeShort}
                  compact
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={isHomeroomTeacher}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIsHomeroomTeacher(checked);
                    if (!checked && activeSectionFilter === 1) {
                      setActiveSectionFilter('ALL');
                    }
                  }}
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span>
                  គ្រូបន្ទុកថ្នាក់ (បង្ហាញផ្នែក I ការរៀបចំថ្នាក់រៀន ៨ ចំណុច → សរុប ៨៩ ពិន្ទុ)
                </span>
              </label>
              <span
                className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                  isHomeroomTeacher
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-sky-100 text-sky-800'
                }`}
              >
                {isHomeroomTeacher ? 'របៀប៖ ៨៩ សូចនាករ' : 'មិនមែនគ្រូបន្ទុកថ្នាក់៖ ៨១ សូចនាករ'}
              </span>
            </div>

            {matchedFormRecord && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  ✅ បានដាក់ស្នើសម្រាប់ខែ <b>{KH_MONTHS[selectedMonth - 1]} {toKhmerNum(selectedYear)}</b> រួចហើយ (កែប្រែចុងក្រោយ៖ {matchedFormRecord.updatedAt})
                  {!isTeacherSelfEval89Record(matchedFormRecord) &&
                    ' · កំណត់ត្រាចាស់ ១០ សូចនាករ — សូមចុចរក្សាទុកដើម្បីបម្លែងទៅ ៨៩/៨១ សូចនាករ'}
                </span>
                {matchedFormRecord.reviewerAcknowledgeNote && (
                  <span className="font-semibold">
                    💬 មតិគណៈអធិការកិច្ច៖ {matchedFormRecord.reviewerAcknowledgeNote}
                  </span>
                )}
              </div>
            )}

            {/* Quick Section Jump Filter */}
            <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-2">
              <button
                type="button"
                onClick={() => setActiveSectionFilter('ALL')}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                  activeSectionFilter === 'ALL'
                    ? 'bg-teal-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                ទាំង {toKhmerNum(activeSections.length)} ផ្នែក ({toKhmerNum(liveSummary.goodCount)}/
                {toKhmerNum(liveSummary.maxScore)})
              </button>
              {activeSections.map((sec) => {
                const secInds = indicatorsBySection.get(sec.sec) || [];
                const secGood = secInds.filter(
                  (ind) => scoreByIdxMap.get(ind.index)?.level !== 'IMPROVE'
                ).length;
                return (
                  <button
                    key={sec.sec}
                    type="button"
                    onClick={() => setActiveSectionFilter(sec.sec)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      activeSectionFilter === sec.sec
                        ? 'bg-teal-700 text-white font-bold'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {sec.title.split(' ')[0]} ({toKhmerNum(secGood)}/{toKhmerNum(secInds.length)})
                  </button>
                );
              })}
            </div>

            {/* 89 Indicators grouped by Section (and Section VII 5 Steps) */}
            <div className="space-y-3">
              {visibleSections.map((sec) => {
                const secInds = indicatorsBySection.get(sec.sec) || [];
                const secGood = secInds.filter(
                  (ind) => scoreByIdxMap.get(ind.index)?.level !== 'IMPROVE'
                ).length;
                const secBaseIdx = sectionStartIndices.get(sec.sec) || 1;

                if (sec.sec === 7 && sec.steps?.length) {
                  let runningIdx = sec7StartIndex;
                  return (
                    <div
                      key={sec.sec}
                      className="rounded-xl border border-slate-300 bg-white overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50/90 border-b border-slate-200">
                        <div className="font-extrabold text-slate-900">
                          {sec.title}{' '}
                          <span className="text-slate-600 font-bold">{sec.pointsLabel}</span>
                          <span className="ml-2 text-emerald-800 tabular-nums">
                            ({toKhmerNum(secGood)}/{toKhmerNum(secInds.length)})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSectionLevelAll(7, 'GOOD')}
                            className="px-2 py-1 rounded-md border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 text-[11px] font-bold"
                          >
                            ល្អទាំងអស់
                          </button>
                          <button
                            type="button"
                            onClick={() => setSectionLevelAll(7, 'IMPROVE')}
                            className="px-2 py-1 rounded-md border border-amber-300 bg-white text-amber-800 hover:bg-amber-50 text-[11px] font-bold"
                          >
                            កែលម្អទាំងអស់
                          </button>
                        </div>
                      </div>

                      <div className="divide-y divide-slate-200">
                        {sec.steps.map((st) => {
                          const stepKey = getSectionCommentKey(7, st.stepNum);
                          const stepItems = st.items.map((lbl, idx) => ({
                            flatIndex: runningIdx++,
                            itemNum: idx + 1,
                            label: lbl,
                          }));
                          return (
                            <div key={stepKey} className="p-3 space-y-2">
                              <div className="font-bold text-slate-900 bg-slate-100 px-2.5 py-1.5 rounded-lg">
                                {st.title} ({toKhmerNum(st.items.length)} ពិន្ទុ)
                              </div>
                              <div className="overflow-x-auto">
                                <table className="official-table text-xs">
                                  <thead>
                                    <tr>
                                      <th className="w-10">ល.រ</th>
                                      <th>សូចនាករវាយតម្លៃ</th>
                                      <th className="w-36">លទ្ធផល</th>
                                      <th className="w-48">កំណត់សម្គាល់</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {stepItems.map((it) => {
                                      const cur = scoreByIdxMap.get(it.flatIndex);
                                      const isImprove = cur?.level === 'IMPROVE';
                                      return (
                                        <tr key={it.flatIndex}>
                                          <td className="text-center font-bold tabular-nums">
                                            {toKhmerNum(it.itemNum)}
                                          </td>
                                          <td>{it.label}</td>
                                          <td className="text-center">
                                            <div className="inline-flex gap-1">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateIndicatorLevel(it.flatIndex, 'GOOD')
                                                }
                                                className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                                                  !isImprove
                                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                                }`}
                                              >
                                                ល្អ (១)
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  updateIndicatorLevel(it.flatIndex, 'IMPROVE')
                                                }
                                                className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                                                  isImprove
                                                    ? 'bg-amber-500 text-white border-amber-600'
                                                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                                }`}
                                              >
                                                កែលម្អ (០)
                                              </button>
                                            </div>
                                          </td>
                                          <td>
                                            <input
                                              type="text"
                                              value={cur?.note || ''}
                                              onChange={(e) =>
                                                updateIndicatorNote(it.flatIndex, e.target.value)
                                              }
                                              placeholder="បញ្ជាក់បន្ថែម..."
                                              className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] bg-slate-50/70"
                                            />
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  យោបល់សម្រាប់ {st.title}
                                </label>
                                <input
                                  type="text"
                                  value={sectionComments[stepKey] || ''}
                                  onChange={(e) =>
                                    setSectionComments((prev) => ({
                                      ...prev,
                                      [stepKey]: e.target.value,
                                    }))
                                  }
                                  placeholder={`យោបល់ឬភ័ស្តុតាងសម្រាប់ ${st.title}...`}
                                  className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50/60"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                const secKey = getSectionCommentKey(sec.sec);
                return (
                  <div
                    key={sec.sec}
                    className="rounded-xl border border-slate-300 bg-white overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50/90 border-b border-slate-200">
                      <div className="font-extrabold text-slate-900">
                        {sec.title}{' '}
                        <span className="text-slate-600 font-bold">{sec.pointsLabel}</span>
                        <span className="ml-2 text-emerald-800 tabular-nums">
                          ({toKhmerNum(secGood)}/{toKhmerNum(sec.items.length)})
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSectionLevelAll(sec.sec, 'GOOD')}
                          className="px-2 py-1 rounded-md border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 text-[11px] font-bold"
                        >
                          ល្អទាំងអស់
                        </button>
                        <button
                          type="button"
                          onClick={() => setSectionLevelAll(sec.sec, 'IMPROVE')}
                          className="px-2 py-1 rounded-md border border-amber-300 bg-white text-amber-800 hover:bg-amber-50 text-[11px] font-bold"
                        >
                          កែលម្អទាំងអស់
                        </button>
                      </div>
                    </div>

                    <div className="p-3 space-y-2">
                      <div className="overflow-x-auto">
                        <table className="official-table text-xs">
                          <thead>
                            <tr>
                              <th className="w-10">ល.រ</th>
                              <th>សូចនាករវាយតម្លៃ</th>
                              <th className="w-36">លទ្ធផល</th>
                              <th className="w-48">កំណត់សម្គាល់</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sec.items.map((lbl, idx) => {
                              const flatIndex = secBaseIdx + idx;
                              const cur = scoreByIdxMap.get(flatIndex);
                              const isImprove = cur?.level === 'IMPROVE';
                              return (
                                <tr key={flatIndex}>
                                  <td className="text-center font-bold tabular-nums">
                                    {toKhmerNum(idx + 1)}
                                  </td>
                                  <td>{lbl}</td>
                                  <td className="text-center">
                                    <div className="inline-flex gap-1">
                                      <button
                                        type="button"
                                        onClick={() => updateIndicatorLevel(flatIndex, 'GOOD')}
                                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                                          !isImprove
                                            ? 'bg-emerald-600 text-white border-emerald-700'
                                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                        }`}
                                      >
                                        ល្អ (១)
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => updateIndicatorLevel(flatIndex, 'IMPROVE')}
                                        className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                                          isImprove
                                            ? 'bg-amber-500 text-white border-amber-600'
                                            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                                        }`}
                                      >
                                        កែលម្អ (០)
                                      </button>
                                    </div>
                                  </td>
                                  <td>
                                    <input
                                      type="text"
                                      value={cur?.note || ''}
                                      onChange={(e) =>
                                        updateIndicatorNote(flatIndex, e.target.value)
                                      }
                                      placeholder="បញ្ជាក់បន្ថែម..."
                                      className="w-full px-2 py-1 border border-slate-200 rounded text-[11px] bg-slate-50/70"
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          យោបល់សម្រាប់ {sec.title}
                        </label>
                        <input
                          type="text"
                          value={sectionComments[secKey] || ''}
                          onChange={(e) =>
                            setSectionComments((prev) => ({
                              ...prev,
                              [secKey]: e.target.value,
                            }))
                          }
                          placeholder={`យោបល់ឬភ័ស្តុតាងសម្រាប់ ${sec.title}...`}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50/60"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Reflection Fields */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  សមិទ្ធផល និងចំណុចខ្លាំងប្រចាំខែ
                </label>
                <textarea
                  rows={3}
                  value={completedHighlights}
                  onChange={(e) => setCompletedHighlights(e.target.value)}
                  placeholder="កិច្ចការសំខាន់ៗដែលសម្រេចបានល្អក្នុងខែនេះ..."
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  បញ្ហាប្រឈម / ចំណុចខ្វះខាត
                </label>
                <textarea
                  rows={3}
                  value={challenges}
                  onChange={(e) => setChallenges(e.target.value)}
                  placeholder="ឧបសគ្គ ឬចំណុចដែលនៅខ្វះខាត..."
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ផែនការកែលម្អខ្លួនឯងសម្រាប់ខែបន្ទាប់
                </label>
                <textarea
                  rows={3}
                  value={selfImprovementPlan}
                  onChange={(e) => setSelfImprovementPlan(e.target.value)}
                  placeholder="សកម្មភាពកែលម្អខ្លួនឯងនៅខែបន្ទាប់..."
                  className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
              <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={needsInspectionSupport}
                  onChange={(e) => setNeedsInspectionSupport(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>ត្រូវការជំនួយប្រឹក្សាបច្ចេកទេស ឬការចុះគាំទ្រពីក្រុមអធិការកិច្ច</span>
              </label>
              {needsInspectionSupport && (
                <input
                  type="text"
                  value={supportTopic}
                  onChange={(e) => setSupportTopic(e.target.value)}
                  placeholder="បញ្ជាក់ប្រធានបទ ឬផ្នែកដែលត្រូវការជំនួយ..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white px-4 py-2 rounded-xl font-bold"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'កំពុងរក្សាទុក...'
                      : matchedFormRecord
                      ? 'កែប្រែស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន'
                      : 'រក្សាទុកស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScores(createDefaultTeacherSelf89Scores('GOOD'));
                    setSectionComments({});
                    setCompletedHighlights('');
                    setChallenges('');
                    setSelfImprovementPlan('');
                    setNeedsInspectionSupport(false);
                    setSupportTopic('');
                  }}
                  className="inline-flex items-center gap-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 px-3 py-2 rounded-xl font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>កំណត់ឡើងវិញ</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportSingleExcel(buildPreviewRecordFromForm())}
                  className="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl font-bold"
                >
                  <span>ទាញចេញ Excel (៨៩ សូចនាករ)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintRec(buildPreviewRecordFromForm())}
                  className="inline-flex items-center gap-1.5 bg-slate-700 hover:bg-slate-800 text-white px-3.5 py-2 rounded-xl font-bold"
                >
                  <Printer className="w-4 h-4" />
                  <span>ទម្រង់បោះពុម្ព A4</span>
                </button>
              </div>
            </div>
          </form>

          {/* My Past Monthly Submissions */}
          <div className="overflow-x-auto border border-slate-200 rounded-2xl bg-white">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-extrabold text-slate-800">
              ប្រវត្តិស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនរបស់ខ្ញុំ ({toKhmerNum(myRecords.length)} ខែ)
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-200 text-slate-700">
                <tr>
                  <th className="p-2.5 text-center w-12">ល.រ</th>
                  <th className="p-2.5">ខែ / ឆ្នាំ</th>
                  <th className="p-2.5">ថ្ងៃវាយតម្លៃ</th>
                  <th className="p-2.5 text-center">ទម្រង់</th>
                  <th className="p-2.5 text-center">ពិន្ទុ (/៨៩)</th>
                  <th className="p-2.5 text-center">កម្រិត</th>
                  <th className="p-2.5">មតិគណៈអធិការកិច្ច</th>
                  <th className="p-2.5 text-center w-40">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myRecords.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-5 text-center text-slate-400">
                      មិនទាន់មានកំណត់ត្រាស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនរបស់អ្នកនៅឡើយទេ
                    </td>
                  </tr>
                ) : (
                  myRecords.map((rec, idx) => (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="p-2.5 text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                      <td className="p-2.5 font-bold">
                        ខែ{KH_MONTHS[(rec.month || 1) - 1]} {toKhmerNum(rec.year)}
                      </td>
                      <td className="p-2.5 font-mono-num">{rec.date}</td>
                      <td className="p-2.5 text-center">
                        <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                          {isTeacherSelfEval89Record(rec) ? '៨៩ សូចនាករ' : '១០ សូចនាករ'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center font-extrabold text-teal-800 tabular-nums">
                        {toKhmerNum(rec.totalScore)}/{toKhmerNum(rec.maxScore)}
                      </td>
                      <td className="p-2.5 text-center font-semibold">{rec.ratingLabel}</td>
                      <td className="p-2.5 text-slate-600">
                        {rec.reviewerAcknowledgeNote ? (
                          <span>
                            {rec.reviewerAcknowledgeNote}
                            {rec.acknowledgedBy ? ` — (${rec.acknowledgedBy})` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">មិនទាន់មានមតិ</span>
                        )}
                      </td>
                      <td className="p-2.5 text-center space-x-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMonth(rec.month);
                            setSelectedYear(rec.year);
                            setTargetStaffName(rec.staffName);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1 rounded-lg text-[11px] font-semibold"
                        >
                          មើល/កែ
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintRec(rec)}
                          className="bg-slate-700 hover:bg-slate-800 text-white px-2 py-1 rounded-lg text-[11px] font-semibold"
                        >
                          A4
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detail + Acknowledge Modal (for Reviewers) */}
      {detailRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden text-xs">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900">
                  ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន — {detailRec.staffName}
                </h4>
                <div className="text-[11px] text-slate-500">
                  ខែ{KH_MONTHS[(detailRec.month || 1) - 1]} {toKhmerNum(detailRec.year)} · ពិន្ទុ{' '}
                  {toKhmerNum(detailRec.totalScore)}/{toKhmerNum(detailRec.maxScore)} ({detailRec.ratingLabel})
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExportSingleExcel(detailRec)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = detailRec;
                    setDetailRec(null);
                    setPrintRec(target);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-800 text-white font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>ទម្រង់ A4</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailRec(null)}
                  className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-5 space-y-4">
              {renderDetail89OrLegacyTable(detailRec)}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="font-bold text-slate-900 mb-1">សមិទ្ធផល / ចំណុចខ្លាំង</div>
                  <div className="text-slate-700 whitespace-pre-wrap">
                    {detailRec.completedHighlights || '—'}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="font-bold text-slate-900 mb-1">បញ្ហាប្រឈម</div>
                  <div className="text-slate-700 whitespace-pre-wrap">
                    {detailRec.challenges || '—'}
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <div className="font-bold text-slate-900 mb-1">ផែនការកែលម្អ</div>
                  <div className="text-slate-700 whitespace-pre-wrap">
                    {detailRec.selfImprovementPlan || '—'}
                  </div>
                </div>
              </div>

              {detailRec.needsInspectionSupport && (
                <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 text-purple-900">
                  <b>🧭 ស្នើសុំជំនួយបច្ចេកទេស៖ </b>
                  {detailRec.supportTopic || 'បុគ្គលិកស្នើសុំការណែនាំបន្ថែម'}
                </div>
              )}

              {isReviewer && (
                <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-1.5 font-extrabold text-teal-900">
                    <MessageSquare className="w-4 h-4" />
                    <span>មតិទទួលស្គាល់ និងអនុសាសន៍របស់គណៈអធិការកិច្ច</span>
                  </div>
                  <textarea
                    rows={2}
                    value={ackDraft}
                    onChange={(e) => setAckDraft(e.target.value)}
                    placeholder="បញ្ចូលមតិទទួលស្គាល់ ឬការណែនាំបន្ថែម..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={ackSaving}
                      onClick={handleSaveAcknowledge}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-bold"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{ackSaving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកមតិទទួលស្គាល់'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* A4 Official Print Modal */}
      {printRec && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-slate-50">
              <div className="font-bold text-sm text-slate-900">
                ប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន (A4) — {printRec.staffName}
              </div>
              <div className="flex items-center gap-2">
                <ExportActionBar
                  compact
                  onExportExcel={() => handleExportSingleExcel(printRec)}
                  printRef={printRef}
                  fileName={`ស្វ័យវាយតម្លៃការងារគ្រូបង្រៀន_${printRec.staffName}`}
                  orientation="portrait"
                />
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 bg-slate-700 hover:bg-slate-800 text-white px-3 py-1.5 rounded-lg text-xs font-bold"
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
                ref={printRef}
                className="print-target bg-white border border-slate-300 rounded-xl p-6 text-slate-900 text-xs leading-relaxed"
              >
                <div className="text-center font-muol space-y-0.5 text-sm">
                  <div>ព្រះរាជាណាចក្រកម្ពុជា</div>
                  <div>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
                </div>
                <div className="text-[11.5px] font-semibold mt-2 mb-2">
                  <div>មន្ទីរអប់រំ យុវជន និងកីឡា {orgInfo.province}</div>
                  <div>{parentOrgLine}</div>
                  <div>{orgInfo.orgName}</div>
                </div>
                <div className="text-center font-muol text-sm my-3">
                  {isTeacherSelfEval89Record(printRec)
                    ? `ប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនតាមសូចនាករទាំង ${toKhmerNum(
                        printRec.isHomeroomTeacher !== false &&
                          Number(printRec.maxScore) !== TEACHER_SELF_EVAL_81_MAX_SCORE
                          ? TEACHER_SELF_EVAL_89_MAX_SCORE
                          : TEACHER_SELF_EVAL_81_MAX_SCORE
                      )} ប្រចាំខែ ${KH_MONTHS[(printRec.month || 1) - 1]} ឆ្នាំ${toKhmerNum(printRec.year)}`
                    : `ប័ណ្ណស្វ័យវាយតម្លៃការងារគ្រូបង្រៀនប្រចាំខែ ${KH_MONTHS[(printRec.month || 1) - 1]} ឆ្នាំ${toKhmerNum(printRec.year)}`}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-[11.5px]">
                  <div>
                    គោត្តនាម-នាម៖ <b>{printRec.staffName}</b>
                  </div>
                  <div>
                    ភេទ៖ <b>{printRec.staffGender || '—'}</b>
                  </div>
                  <div>
                    តួនាទី៖ <b>{printRec.staffDuty || 'បុគ្គលិក'}</b>
                  </div>
                  <div>
                    ពិន្ទុសរុប៖{' '}
                    <b>
                      {toKhmerNum(printRec.totalScore)}/
                      {toKhmerNum(
                        printRec.maxScore ||
                          (isTeacherSelfEval89Record(printRec)
                            ? TEACHER_SELF_EVAL_89_MAX_SCORE
                            : STAFF_SELF_INSPECTION_MAX_SCORE)
                      )}{' '}
                      ({printRec.ratingLabel})
                    </b>
                  </div>
                </div>

                {isTeacherSelfEval89Record(printRec) ? (
                  (() => {
                    const byIdx = new Map((printRec.scores || []).map((s) => [s.index, s]));
                    const secComments = printRec.sectionComments || {};
                    const printIsHomeroom =
                      printRec.isHomeroomTeacher !== false &&
                      Number(printRec.maxScore) !== TEACHER_SELF_EVAL_81_MAX_SCORE;
                    const printSections = getSectionsForTeacher(printIsHomeroom);
                    let runningFlat = printIsHomeroom ? 1 : 9;
                    const renderBox = (checked: boolean) => (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '12px',
                          height: '12px',
                          border: '1.2px solid #000000',
                          backgroundColor: '#ffffff',
                          fontSize: '10px',
                          fontWeight: 700,
                          lineHeight: 1,
                        }}
                      >
                        {checked ? '✓' : ''}
                      </span>
                    );
                    const cellBase: React.CSSProperties = {
                      border: '1px solid #000000',
                      padding: '2.5px 5px',
                      verticalAlign: 'top',
                    };
                    const headerCell: React.CSSProperties = {
                      border: '1px solid #000000',
                      backgroundColor: '#C5E0B3',
                      textAlign: 'center',
                      verticalAlign: 'middle',
                      padding: '4px',
                      fontWeight: 700,
                    };

                    return (
                      <table
                        style={{
                          width: '100%',
                          borderCollapse: 'collapse',
                          tableLayout: 'fixed',
                          fontSize: '9pt',
                        }}
                      >
                        <colgroup>
                          <col style={{ width: '20%' }} />
                          <col style={{ width: '47%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '8%' }} />
                          <col style={{ width: '17%' }} />
                        </colgroup>
                        <thead>
                          <tr>
                            <th rowSpan={2} style={headerCell}>
                              ផ្នែកវាយតម្លៃ
                            </th>
                            <th rowSpan={2} style={headerCell}>
                              សូចនាករវាយតម្លៃ
                            </th>
                            <th colSpan={2} style={headerCell}>
                              លទ្ធផលវាយតម្លៃ
                            </th>
                            <th rowSpan={2} style={headerCell}>
                              យោបល់
                            </th>
                          </tr>
                          <tr>
                            <th style={headerCell}>ល្អ</th>
                            <th style={headerCell}>កែលម្អ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {printSections.map((sec) => {
                            if (sec.sec === 7 && sec.steps?.length) {
                              const totalSec7Rows = sec.steps.reduce(
                                (acc, st) => acc + 1 + st.items.length,
                                0
                              );
                              return (
                                <React.Fragment key={sec.sec}>
                                  {sec.steps.map((st, sIdx) => {
                                    const stepKey = getSectionCommentKey(7, st.stepNum);
                                    const stepNote =
                                      secComments[stepKey]?.trim() ||
                                      st.items
                                        .map((_, idx) => byIdx.get(runningFlat + idx)?.note?.trim())
                                        .filter(Boolean)
                                        .join('; ');
                                    return (
                                      <React.Fragment key={stepKey}>
                                        <tr>
                                          {sIdx === 0 && (
                                            <td
                                              rowSpan={totalSec7Rows}
                                              style={{ ...cellBase, fontWeight: 700 }}
                                            >
                                              <div>{sec.title}</div>
                                              <div style={{ textAlign: 'center' }}>
                                                {sec.pointsLabel}
                                              </div>
                                            </td>
                                          )}
                                          <td
                                            style={{
                                              ...cellBase,
                                              fontWeight: 700,
                                              borderBottom: 'none',
                                            }}
                                          >
                                            {st.title}
                                          </td>
                                          <td style={{ ...cellBase, borderBottom: 'none' }} />
                                          <td style={{ ...cellBase, borderBottom: 'none' }} />
                                          <td
                                            rowSpan={st.items.length + 1}
                                            style={{
                                              ...cellBase,
                                              whiteSpace: 'pre-line',
                                              fontSize: '8.5pt',
                                            }}
                                          >
                                            {stepNote}
                                          </td>
                                        </tr>
                                        {st.items.map((lbl, itemIdx) => {
                                          const idxNum = runningFlat++;
                                          const isImprove = byIdx.get(idxNum)?.level === 'IMPROVE';
                                          const isLast = itemIdx === st.items.length - 1;
                                          return (
                                            <tr key={idxNum}>
                                              <td
                                                style={{
                                                  ...cellBase,
                                                  borderTop: 'none',
                                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                                }}
                                              >
                                                {itemIdx + 1}. {lbl}
                                              </td>
                                              <td
                                                style={{
                                                  ...cellBase,
                                                  borderTop: 'none',
                                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                                  textAlign: 'center',
                                                }}
                                              >
                                                {renderBox(!isImprove)}
                                              </td>
                                              <td
                                                style={{
                                                  ...cellBase,
                                                  borderTop: 'none',
                                                  borderBottom: isLast ? '1px solid #000000' : 'none',
                                                  textAlign: 'center',
                                                }}
                                              >
                                                {renderBox(isImprove)}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </React.Fragment>
                                    );
                                  })}
                                </React.Fragment>
                              );
                            }

                            const secKey = getSectionCommentKey(sec.sec);
                            const secStartFlat = runningFlat;
                            const secNote =
                              secComments[secKey]?.trim() ||
                              sec.items
                                .map((_, idx) => byIdx.get(secStartFlat + idx)?.note?.trim())
                                .filter(Boolean)
                                .join('; ');

                            return (
                              <React.Fragment key={sec.sec}>
                                {sec.items.map((lbl, itemIdx) => {
                                  const idxNum = runningFlat++;
                                  const isImprove = byIdx.get(idxNum)?.level === 'IMPROVE';
                                  const isFirst = itemIdx === 0;
                                  const isLast = itemIdx === sec.items.length - 1;
                                  return (
                                    <tr key={idxNum}>
                                      {isFirst && (
                                        <td
                                          rowSpan={sec.items.length}
                                          style={{ ...cellBase, fontWeight: 700 }}
                                        >
                                          <div>{sec.title}</div>
                                          <div style={{ textAlign: 'center' }}>{sec.pointsLabel}</div>
                                        </td>
                                      )}
                                      <td
                                        style={{
                                          ...cellBase,
                                          borderTop: isFirst ? '1px solid #000000' : 'none',
                                          borderBottom: isLast ? '1px solid #000000' : 'none',
                                        }}
                                      >
                                        {itemIdx + 1}. {lbl}
                                      </td>
                                      <td
                                        style={{
                                          ...cellBase,
                                          borderTop: isFirst ? '1px solid #000000' : 'none',
                                          borderBottom: isLast ? '1px solid #000000' : 'none',
                                          textAlign: 'center',
                                        }}
                                      >
                                        {renderBox(!isImprove)}
                                      </td>
                                      <td
                                        style={{
                                          ...cellBase,
                                          borderTop: isFirst ? '1px solid #000000' : 'none',
                                          borderBottom: isLast ? '1px solid #000000' : 'none',
                                          textAlign: 'center',
                                        }}
                                      >
                                        {renderBox(isImprove)}
                                      </td>
                                      {isFirst && (
                                        <td
                                          rowSpan={sec.items.length}
                                          style={{
                                            ...cellBase,
                                            whiteSpace: 'pre-line',
                                            fontSize: '8.5pt',
                                          }}
                                        >
                                          {secNote}
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })}
                              </React.Fragment>
                            );
                          })}
                          <tr style={{ fontWeight: 700, backgroundColor: '#f8fafc' }}>
                            <td colSpan={2} style={{ ...cellBase, textAlign: 'right' }}>
                              ពិន្ទុសរុប ({printRec.ratingLabel})
                            </td>
                            <td colSpan={3} style={{ ...cellBase, textAlign: 'center' }}>
                              {toKhmerNum(printRec.totalScore)}/{toKhmerNum(printRec.maxScore || 89)}{' '}
                              ពិន្ទុ
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    );
                  })()
                ) : (
                  <table className="official-table text-[11px]">
                    <thead>
                      <tr>
                        <th className="w-10">ល.រ</th>
                        <th className="w-32">ផ្នែក</th>
                        <th>លក្ខណៈវិនិច្ឆ័យ</th>
                        <th className="w-24">លទ្ធផល</th>
                        <th className="w-16">ពិន្ទុ</th>
                        <th className="w-40">កំណត់សម្គាល់</th>
                      </tr>
                    </thead>
                    <tbody>
                      {STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.map((c) => {
                        const sc = (printRec.scores || []).find((s) => s.index === c.index);
                        const lv = sc?.level || 'GOOD';
                        return (
                          <tr key={c.index}>
                            <td className="text-center">{c.khNo}</td>
                            <td className="font-semibold">{c.category}</td>
                            <td>{c.title}</td>
                            <td className="text-center font-bold">{levelToKhmerLabel(lv, false)}</td>
                            <td className="text-center font-bold">
                              {toKhmerNum(levelToScorePoints(lv, false))}
                            </td>
                            <td>{sc?.note || ''}</td>
                          </tr>
                        );
                      })}
                      <tr className="font-bold bg-slate-50">
                        <td colSpan={4} className="text-right pr-2">
                          ពិន្ទុសរុប
                        </td>
                        <td className="text-center">
                          {toKhmerNum(printRec.totalScore)}/{toKhmerNum(printRec.maxScore)}
                        </td>
                        <td>{printRec.ratingLabel}</td>
                      </tr>
                    </tbody>
                  </table>
                )}

                <div className="mt-3 space-y-1.5 text-[11.5px]">
                  <div>
                    <b>១. សមិទ្ធផល និងចំណុចខ្លាំង៖ </b>
                    {printRec.completedHighlights || '—'}
                  </div>
                  <div>
                    <b>២. បញ្ហាប្រឈម / ចំណុចខ្វះខាត៖ </b>
                    {printRec.challenges || '—'}
                  </div>
                  <div>
                    <b>៣. ផែនការកែលម្អសម្រាប់ខែបន្ទាប់៖ </b>
                    {printRec.selfImprovementPlan || '—'}
                  </div>
                  {printRec.needsInspectionSupport && (
                    <div>
                      <b>៤. សំណើសុំជំនួយបច្ចេកទេស៖ </b>
                      {printRec.supportTopic || 'បាទ/ចាស'}
                    </div>
                  )}
                  {printRec.reviewerAcknowledgeNote && (
                    <div>
                      <b>៥. មតិទទួលស្គាល់គណៈអធិការកិច្ច៖ </b>
                      {printRec.reviewerAcknowledgeNote} ({printRec.acknowledgedBy || ''})
                    </div>
                  )}
                </div>

                {(() => {
                  const dtFmt = getKhmerFormattedDates(
                    printRec.date || getTodayYMDLocal(),
                    orgInfo.placeShort
                  );
                  return (
                    <div className="flex justify-between items-start mt-6 text-[11.5px] gap-6">
                      <div className="text-center min-w-[220px]">
                        <div>បានពិនិត្យ និងឯកភាព</div>
                        <div className="font-bold">ប្រធានក្រុមអធិការកិច្ច / នាយក</div>
                        <StaffSignatureBlock
                          signerName={
                            printRec.acknowledgedBy ||
                            staffList.find((e) => /នាយក(?!រង)/.test(e.duty || ''))?.nameKh ||
                            ''
                          }
                          staffList={staffList}
                          compact
                          align="center"
                        />
                        {printRec.acknowledgedBy && (
                          <div className="font-bold">{printRec.acknowledgedBy}</div>
                        )}
                      </div>
                      <div className="text-center min-w-[240px]">
                        <div>{dtFmt.lunarLine}</div>
                        <div>{dtFmt.solarLine}</div>
                        <div className="mt-1">
                          <div className="font-bold">ហត្ថលេខាសាមីខ្លួន</div>
                          <StaffSignatureBlock
                            signerName={printRec.staffName}
                            staffList={staffList}
                            explicitSignatureUrl={resolveStaffSignatureUrl(printRec.staffName)}
                            compact
                            align="center"
                          />
                          <div className="font-bold">{printRec.staffName}</div>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
