import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookHeart,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  HeartPulse,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  OrgInfo,
  StudentHealthCheckupEntry,
  StudentHealthProfile,
  StudentRecord,
  UserSession,
} from '../types';
import { apiPost } from '../utils/api';
import { exportObjectsToExcel } from '../utils/export';
import { getKhmerFormattedDates, getTodayYMDLocal, isFemStr, isLeadershipOrAdmin, normalizeClassCode, toKhmerNum } from '../utils/khmer';
import { ExportActionBar } from './ExportActionBar';
import { useUi } from './UiFeedback';

interface HomeroomHealthSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
  onChangeClass: (cls: string) => void;
  initialStudentId?: string | null;
  onClearInitialStudent?: () => void;
  onStudentUpdated?: (updated: StudentRecord) => void;
  onRefreshStudents?: () => Promise<void> | void;
}

export const HEALTH_PROBLEM_OPTIONS = [
  'ជំងឺភ្នែក',
  'ជំងឺត្រចៀក',
  'ជំងឺមាត់ធ្មេញ',
  'ជំងឺផ្លូវដង្ហើម',
  'ជំងឺបេះដូង',
  'ជំងឺសើស្បែក',
  'ជំងឺផ្សេងៗ',
] as const;

export const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'មិនស្គាល់'] as const;
export const HEARING_OPTIONS = ['ធម្មតា', 'ខ្សោយម្ខាង', 'ខ្សោយទាំងសងខាង', 'មានបញ្ហា'] as const;
export const DENTAL_OPTIONS = ['ល្អ', 'ធ្មេញពុក', 'ឈឺអញ្ចាញ', 'ត្រូវព្យាបាល'] as const;
export const VACCINE_OPTIONS = ['គ្រប់ដូស', 'មិនទាន់គ្រប់', 'មិនទាន់ចាក់', 'ផ្សេងៗ'] as const;
export const IRON_FOLIC_OPTIONS = ['បានលេបទៀងទាត់', 'បានលេបខ្លះ', 'មិនទាន់លេប', 'មិនពាក់ព័ន្ធ'] as const;
export const NUTRITION_OPTIONS = ['ធម្មតា', 'ស្គម', 'ស្គមខ្លាំង', 'លើសទម្ងន់', 'ធាត់'] as const;

export function computeBmiAndNutrition(
  heightCm?: number | '',
  weightKg?: number | ''
): { bmi: string; nutrition: string } {
  const h = Number(heightCm);
  const w = Number(weightKg);
  if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) {
    return { bmi: '', nutrition: '' };
  }
  const hm = h / 100;
  const val = w / (hm * hm);
  if (!Number.isFinite(val)) return { bmi: '', nutrition: '' };
  const bmi = val.toFixed(1);
  let nutrition = 'ធម្មតា';
  if (val < 16) nutrition = 'ស្គមខ្លាំង';
  else if (val < 18.5) nutrition = 'ស្គម';
  else if (val < 25) nutrition = 'ធម្មតា';
  else if (val < 30) nutrition = 'លើសទម្ងន់';
  else nutrition = 'ធាត់';
  return { bmi, nutrition };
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

async function printHtmlViaIframe(htmlDoc: string, landscape = true): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = landscape ? '297mm' : '210mm';
  iframe.style.height = landscape ? '210mm' : '297mm';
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

function getStudentAgeText(dob: string): string {
  if (!dob) return '-';
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  const norm = String(dob).replace(/[០-៩]/g, (c) => {
    const i = kh.indexOf(c);
    return i >= 0 ? String(i) : c;
  });
  const m = norm.match(/(19|20)\d{2}/);
  if (!m) return '-';
  const age = new Date().getFullYear() - parseInt(m[0], 10);
  return age >= 3 && age <= 35 ? `${toKhmerNum(age)} ឆ្នាំ` : '-';
}

function hasAnyHealthTracking(stu: StudentRecord): boolean {
  const hp = stu.profile?.healthProfile;
  const legacyHealth = (stu.values?.[14] || stu.profile?.health || '').trim();
  if (legacyHealth) return true;
  if (!hp) return false;
  return Boolean(
    hp.bloodType ||
      (hp.heightCm !== '' && hp.heightCm !== undefined) ||
      (hp.weightKg !== '' && hp.weightKg !== undefined) ||
      hp.visionLeft ||
      hp.visionRight ||
      hp.hearingStatus ||
      hp.dentalStatus ||
      hp.vaccinationStatus ||
      hp.dewormingDate ||
      hp.allergies ||
      hp.chronicConditions ||
      hp.lastCheckDate ||
      (hp.checkups && hp.checkups.length > 0)
  );
}

function hasHealthAlert(stu: StudentRecord): boolean {
  const hp = stu.profile?.healthProfile;
  const legacyHealth = (stu.values?.[14] || stu.profile?.health || '').trim();
  if (legacyHealth) return true;
  if (!hp) return false;
  const { nutrition } = computeBmiAndNutrition(hp.heightCm, hp.weightKg);
  const nut = hp.nutritionStatus || nutrition;
  return Boolean(
    hp.chronicConditions ||
      hp.allergies ||
      (nut && nut !== 'ធម្មតា') ||
      (hp.dentalStatus && hp.dentalStatus !== 'ល្អ') ||
      (hp.hearingStatus && hp.hearingStatus !== 'ធម្មតា')
  );
}

function emptyCheckupDraft(examinerDefault: string): StudentHealthCheckupEntry {
  return {
    id: `SHC-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    checkDate: getTodayYMDLocal(),
    roundLabel: 'លើកទី ១',
    heightCm: '',
    weightKg: '',
    bmi: '',
    nutritionStatus: '',
    visionLeft: '10/10',
    visionRight: '10/10',
    hearingStatus: 'ធម្មតា',
    dentalStatus: 'ល្អ',
    dewormingGiven: false,
    ironFolicGiven: false,
    vaccinationNote: '',
    illnessSymptoms: '',
    treatmentAdvice: '',
    examinerName: examinerDefault,
  };
}

export function HomeroomHealthSection({
  user,
  orgInfo,
  academicYear,
  students,
  classes,
  selectedClass,
  onChangeClass,
  initialStudentId,
  onClearInitialStudent,
  onStudentUpdated,
  onRefreshStudents,
}: HomeroomHealthSectionProps) {
  const { notify, confirmAction } = useUi();
  const isLeader = isLeadershipOrAdmin(user);
  const tablePrintRef = useRef<HTMLDivElement>(null);

  const [viewMode, setViewMode] = useState<'table' | 'book'>(initialStudentId ? 'book' : 'table');
  const [searchQ, setSearchQ] = useState('');
  const [healthFilter, setHealthFilter] = useState<'ALL' | 'CHECKED' | 'ALERT' | 'UNCHECKED'>('ALL');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(initialStudentId || '');

  // Editable health state for active student in the Individual Health Book OR Quick Health Modal
  const [savingHealth, setSavingHealth] = useState(false);
  const [syncingStudents, setSyncingStudents] = useState(false);
  const [draftHealthLabel, setDraftHealthLabel] = useState('');
  const [draftProfile, setDraftProfile] = useState<StudentHealthProfile>({});
  const [checkupFormOpen, setCheckupFormOpen] = useState(false);
  const [editingCheckupId, setEditingCheckupId] = useState<string | null>(null);
  const [checkupDraft, setCheckupDraft] = useState<StudentHealthCheckupEntry>(() =>
    emptyCheckupDraft(user.nameKh)
  );

  // Sync when triggered from Student List row button
  useEffect(() => {
    if (initialStudentId) {
      setSelectedStudentId(initialStudentId);
      setViewMode('book');
      onClearInitialStudent?.();
    }
  }, [initialStudentId, onClearInitialStudent]);

  const classScopedStudents = useMemo(() => {
    const base =
      selectedClass === 'ALL'
        ? students
        : students.filter((s) => normalizeClassCode(s.className) === normalizeClassCode(selectedClass));
    return base;
  }, [students, selectedClass]);

  const filteredTableStudents = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return classScopedStudents.filter((s) => {
      const checked = hasAnyHealthTracking(s);
      const alert = hasHealthAlert(s);
      if (healthFilter === 'CHECKED' && !checked) return false;
      if (healthFilter === 'ALERT' && !alert) return false;
      if (healthFilter === 'UNCHECKED' && checked) return false;
      if (!q) return true;
      const hp = s.profile?.healthProfile;
      const hay = `${s.studentId} ${s.studentName} ${s.className} ${s.values?.[14] || s.profile?.health || ''} ${hp?.bloodType || ''} ${hp?.allergies || ''} ${hp?.chronicConditions || ''} ${hp?.doctorNotes || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [classScopedStudents, healthFilter, searchQ]);

  const summaryStats = useMemo(() => {
    let checked = 0;
    let alert = 0;
    let dewormed = 0;
    classScopedStudents.forEach((s) => {
      if (hasAnyHealthTracking(s)) checked++;
      if (hasHealthAlert(s)) alert++;
      if (
        s.profile?.healthProfile?.dewormingDate ||
        s.profile?.healthProfile?.checkups?.some((c) => c.dewormingGiven)
      ) {
        dewormed++;
      }
    });
    return {
      total: classScopedStudents.length,
      checked,
      healthy: Math.max(0, checked - alert),
      alert,
      dewormed,
    };
  }, [classScopedStudents]);

  // Keep selectedStudentId valid inside classScopedStudents (or students if picked directly)
  const activeStudent = useMemo(() => {
    if (selectedStudentId) {
      const foundInScope = classScopedStudents.find((s) => s.id === selectedStudentId);
      if (foundInScope) return foundInScope;
      const foundGlobal = students.find((s) => s.id === selectedStudentId);
      if (foundGlobal) return foundGlobal;
    }
    return classScopedStudents[0] || students[0] || null;
  }, [selectedStudentId, classScopedStudents, students]);

  useEffect(() => {
    if (!activeStudent) {
      setDraftHealthLabel('');
      setDraftProfile({});
      return;
    }
    setDraftHealthLabel((activeStudent.values?.[14] || activeStudent.profile?.health || '').trim());
    setDraftProfile({
      ...(activeStudent.profile?.healthProfile || {}),
      checkups: [...(activeStudent.profile?.healthProfile?.checkups || [])],
    });
    setCheckupFormOpen(false);
    setEditingCheckupId(null);
  }, [activeStudent]);

  const activeIndexInScope = useMemo(() => {
    if (!activeStudent) return -1;
    return classScopedStudents.findIndex((s) => s.id === activeStudent.id);
  }, [activeStudent, classScopedStudents]);

  const canEditStudentHealth = (stu: StudentRecord | null): boolean => {
    if (!stu) return false;
    if (isLeader) return true;
    return (user.assignedClasses || []).some(
      (c) => normalizeClassCode(c) === normalizeClassCode(stu.className)
    );
  };

  const persistHealthForStudent = async (
    targetStu: StudentRecord,
    nextHealthLabel: string,
    nextHealthProfile: StudentHealthProfile,
    successMsg?: string
  ) => {
    setSavingHealth(true);
    try {
      const { bmi, nutrition } = computeBmiAndNutrition(
        nextHealthProfile.heightCm,
        nextHealthProfile.weightKg
      );
      const enrichedProfile: StudentHealthProfile = {
        ...nextHealthProfile,
        nutritionStatus: nextHealthProfile.nutritionStatus || nutrition || '',
      };
      if (bmi && !enrichedProfile.lastCheckDate) {
        enrichedProfile.lastCheckDate = getTodayYMDLocal();
      }
      const res = await apiPost<{
        success: boolean;
        message?: string;
        record?: StudentRecord;
      }>('/api/homeroom/student/health', {
        id: targetStu.id,
        health: nextHealthLabel.trim(),
        healthProfile: enrichedProfile,
        userName: user.nameKh,
        isAdmin: user.isAdmin,
      });
      if (res.success && res.record) {
        onStudentUpdated?.(res.record);
        notify(successMsg || res.message || 'បានរក្សាទុកព័ត៌មានសុខភាពសិស្សជោគជ័យ!', 'success');
        return true;
      }
      notify(res.message || 'មិនអាចរក្សាទុកព័ត៌មានសុខភាពសិស្សបានទេ!', 'error');
      return false;
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការរក្សាទុកព័ត៌មានសុខភាពសិស្ស!', 'error');
      return false;
    } finally {
      setSavingHealth(false);
    }
  };

  const handleSaveHealthProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) return;
    await persistHealthForStudent(activeStudent, draftHealthLabel, draftProfile);
  };

  const handleSyncFromStudentInfo = async () => {
    setSyncingStudents(true);
    try {
      const res = await apiPost<{
        success: boolean;
        syncedCount?: number;
        totalScoped?: number;
        message?: string;
      }>('/api/homeroom/health/sync-from-students', {
        className: selectedClass,
        userName: user.nameKh,
        isAdmin: user.isAdmin,
      });
      if (res.success) {
        await onRefreshStudents?.();
        notify(
          res.message || 'បានទាញយកទិន្នន័យសុខភាពសិស្សពីព័ត៌មានសិស្សជោគជ័យ!',
          'success'
        );
      } else {
        notify(res.message || 'មិនអាចទាញយកទិន្នន័យពីព័ត៌មានសិស្សបានទេ!', 'error');
      }
    } catch (err: any) {
      notify(err?.message || 'មានបញ្ហាក្នុងការទាញទិន្នន័យពីព័ត៌មានសិស្ស!', 'error');
    } finally {
      setSyncingStudents(false);
    }
  };

  const openAddCheckup = () => {
    if (!activeStudent) return;
    const count = (draftProfile.checkups || []).length + 1;
    setEditingCheckupId(null);
    setCheckupDraft({
      ...emptyCheckupDraft(user.nameKh),
      roundLabel: `លើកទី ${toKhmerNum(count)}`,
      heightCm: draftProfile.heightCm ?? '',
      weightKg: draftProfile.weightKg ?? '',
      visionLeft: draftProfile.visionLeft || '10/10',
      visionRight: draftProfile.visionRight || '10/10',
      hearingStatus: draftProfile.hearingStatus || 'ធម្មតា',
      dentalStatus: draftProfile.dentalStatus || 'ល្អ',
    });
    setCheckupFormOpen(true);
  };

  const openEditCheckup = (entry: StudentHealthCheckupEntry) => {
    setEditingCheckupId(entry.id);
    setCheckupDraft({ ...entry });
    setCheckupFormOpen(true);
  };

  const handleSaveCheckupEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) return;
    const { bmi, nutrition } = computeBmiAndNutrition(checkupDraft.heightCm, checkupDraft.weightKg);
    const finalizedEntry: StudentHealthCheckupEntry = {
      ...checkupDraft,
      bmi: bmi || checkupDraft.bmi || '',
      nutritionStatus: checkupDraft.nutritionStatus || nutrition || '',
    };

    const existingList = [...(draftProfile.checkups || [])];
    const nextList = editingCheckupId
      ? existingList.map((item) => (item.id === editingCheckupId ? finalizedEntry : item))
      : [...existingList, finalizedEntry];

    // Sort chronologically descending or keep ascending by checkDate
    nextList.sort((a, b) => String(a.checkDate || '').localeCompare(String(b.checkDate || '')));
    const latest = nextList[nextList.length - 1];

    const updatedProfile: StudentHealthProfile = {
      ...draftProfile,
      heightCm: latest?.heightCm !== '' && latest?.heightCm !== undefined ? latest.heightCm : draftProfile.heightCm,
      weightKg: latest?.weightKg !== '' && latest?.weightKg !== undefined ? latest.weightKg : draftProfile.weightKg,
      nutritionStatus: latest?.nutritionStatus || draftProfile.nutritionStatus,
      visionLeft: latest?.visionLeft || draftProfile.visionLeft,
      visionRight: latest?.visionRight || draftProfile.visionRight,
      hearingStatus: latest?.hearingStatus || draftProfile.hearingStatus,
      dentalStatus: latest?.dentalStatus || draftProfile.dentalStatus,
      dewormingDate: latest?.dewormingGiven ? latest.checkDate : draftProfile.dewormingDate,
      ironFolicStatus: latest?.ironFolicGiven
        ? 'បានលេបទៀងទាត់'
        : draftProfile.ironFolicStatus,
      lastCheckDate: latest?.checkDate || draftProfile.lastCheckDate,
      checkups: nextList,
    };

    const ok = await persistHealthForStudent(
      activeStudent,
      draftHealthLabel,
      updatedProfile,
      editingCheckupId
        ? 'បានកែប្រែកំណត់ត្រាពិនិត្យសុខភាពជោគជ័យ!'
        : 'បានបន្ថែមលើកពិនិត្យសុខភាពចូលក្នុងសៀវភៅតាមដានសុខភាពជោគជ័យ!'
    );
    if (ok) {
      setDraftProfile(updatedProfile);
      setCheckupFormOpen(false);
      setEditingCheckupId(null);
    }
  };

  const handleDeleteCheckupEntry = async (entryId: string) => {
    if (!activeStudent) return;
    const okConfirm = await confirmAction('តើអ្នកចង់លុបកំណត់ត្រាពិនិត្យសុខភាពនេះចេញពីសៀវភៅមែនទេ?');
    if (!okConfirm) return;
    const nextList = (draftProfile.checkups || []).filter((c) => c.id !== entryId);
    const updatedProfile: StudentHealthProfile = { ...draftProfile, checkups: nextList };
    const ok = await persistHealthForStudent(
      activeStudent,
      draftHealthLabel,
      updatedProfile,
      'បានលុបកំណត់ត្រាពិនិត្យសុខភាពរួចរាល់!'
    );
    if (ok) setDraftProfile(updatedProfile);
  };

  const handleExportTableExcel = () => {
    const rows = filteredTableStudents.map((s, idx) => {
      const hp = s.profile?.healthProfile;
      const { bmi, nutrition } = computeBmiAndNutrition(hp?.heightCm, hp?.weightKg);
      return {
        'ល.រ': idx + 1,
        អត្តលេខ: s.studentId || '',
        'គោត្តនាម និងនាម': s.studentName || '',
        ភេទ: s.gender || '',
        ថ្នាក់ទី: s.className || '',
        ក្រុមឈាម: hp?.bloodType || '',
        'កម្ពស់ (cm)': hp?.heightCm ?? '',
        'ទម្ងន់ (kg)': hp?.weightKg ?? '',
        BMI: bmi,
        ស្ថានភាពអាហារូបត្ថម្ភ: hp?.nutritionStatus || nutrition || '',
        ភ្នែកឆ្វេង: hp?.visionLeft || '',
        ភ្នែកស្ដាំ: hp?.visionRight || '',
        សុខភាពត្រចៀក: hp?.hearingStatus || '',
        សុខភាពមាត់ធ្មេញ: hp?.dentalStatus || '',
        ថ្ងៃលេបថ្នាំទម្លាក់សត្វល្អិត: hp?.dewormingDate || '',
        ថ្នាំជាតិដែក: hp?.ironFolicStatus || '',
        វ៉ាក់សាំង: hp?.vaccinationStatus || '',
        បញ្ហាសុខភាព: s.values?.[14] || s.profile?.health || '',
        ប្រតិកម្មអាហារឬថ្នាំ: hp?.allergies || '',
        ជំងឺប្រចាំកាយ: hp?.chronicConditions || '',
        ទំនាក់ទំនងបន្ទាន់: hp?.emergencyContact || s.parentPhone || '',
        ថ្ងៃពិនិត្យចុងក្រោយ: hp?.lastCheckDate || '',
        កំណត់សម្គាល់: hp?.doctorNotes || '',
      };
    });
    const clsLabel = selectedClass === 'ALL' ? 'គ្រប់ថ្នាក់' : selectedClass;
    exportObjectsToExcel(
      rows,
      'Health_Monitoring',
      `តារាងតាមដានសុខភាពសិស្ស_${clsLabel}.xlsx`
    );
  };

  const handlePrintHealthTable = async () => {
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const clsTitle =
      selectedClass === 'ALL'
        ? 'គ្រប់ថ្នាក់ក្នុងដែនសមត្ថកិច្ច'
        : `ថ្នាក់ទី ${selectedClass}`;
    const rowsHtml = filteredTableStudents
      .map((s, idx) => {
        const hp = s.profile?.healthProfile;
        const { bmi, nutrition } = computeBmiAndNutrition(hp?.heightCm, hp?.weightKg);
        const vision =
          hp?.visionLeft || hp?.visionRight
            ? `${hp?.visionLeft || '-'}/${hp?.visionRight || '-'}`
            : '-';
        const issue = [
          s.values?.[14] || s.profile?.health || '',
          hp?.chronicConditions || '',
          hp?.allergies ? `ប្រតិកម្ម៖ ${hp.allergies}` : '',
        ]
          .filter(Boolean)
          .join('; ');
        return `
          <tr>
            <td class="c">${toKhmerNum(idx + 1)}</td>
            <td class="c">${escapeHtml(s.studentId || '')}</td>
            <td class="l b">${escapeHtml(s.studentName)}</td>
            <td class="c">${escapeHtml(s.gender)}</td>
            <td class="c">${escapeHtml(s.className)}</td>
            <td class="c">${escapeHtml(hp?.bloodType || '-')}</td>
            <td class="c">${hp?.heightCm ? escapeHtml(String(hp.heightCm)) : '-'}</td>
            <td class="c">${hp?.weightKg ? escapeHtml(String(hp.weightKg)) : '-'}</td>
            <td class="c">${escapeHtml(bmi ? `${bmi} (${hp?.nutritionStatus || nutrition})` : hp?.nutritionStatus || '-')}</td>
            <td class="c">${escapeHtml(vision)}</td>
            <td class="c">${escapeHtml(hp?.dentalStatus || '-')}</td>
            <td class="c">${escapeHtml(hp?.hearingStatus || '-')}</td>
            <td class="c">${escapeHtml(hp?.dewormingDate || '-')}</td>
            <td class="c">${escapeHtml(hp?.vaccinationStatus || '-')}</td>
            <td class="l">${escapeHtml(issue || '-')}</td>
            <td class="c">${escapeHtml(hp?.lastCheckDate || '-')}</td>
          </tr>
        `;
      })
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
<meta charset="utf-8" />
<title>តារាងតាមដានសុខភាពសិស្ស</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  body { font-family: "Khmer OS Siemreap", "Battambang", sans-serif; font-size: 10.5px; color: #0f172a; margin: 0; }
  .center { text-align: center; }
  .muol { font-family: "Khmer OS Muol Light", "Moul", serif; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #334155; padding: 3px 4px; font-size: 9.5px; }
  th { background: #f1f5f9; font-weight: bold; text-align: center; }
  .c { text-align: center; }
  .l { text-align: left; }
  .b { font-weight: bold; }
  .sign-grid { display: flex; justify-content: space-between; margin-top: 18px; page-break-inside: avoid; }
  .sign-box { width: 32%; text-align: center; line-height: 1.6; }
</style>
</head>
<body>
  <div class="center muol" style="font-size:12px;">ព្រះរាជាណាចក្រកម្ពុជា<br/>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
  <div style="display:flex; justify-content:space-between; margin-top:4px;">
    <div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div style="text-align:right;">ឆ្នាំសិក្សា ${escapeHtml(academicYear)}</div>
  </div>
  <div class="center muol" style="font-size:13px; margin-top:6px;">តារាងតាមដានសុខភាពសិស្ស (${escapeHtml(clsTitle)})</div>
  <div class="center" style="font-size:10px; margin-top:2px;">សិស្សសរុប ${toKhmerNum(filteredTableStudents.length)} នាក់ (ស្រី ${toKhmerNum(filteredTableStudents.filter((s) => isFemStr(s.gender)).length)} នាក់)</div>
  <table>
    <thead>
      <tr>
        <th>ល.រ</th>
        <th>អត្តលេខ</th>
        <th>គោត្តនាម-នាម</th>
        <th>ភេទ</th>
        <th>ថ្នាក់</th>
        <th>ឈាម</th>
        <th>កម្ពស់ (cm)</th>
        <th>ទម្ងន់ (kg)</th>
        <th>BMI / អាហារូបត្ថម្ភ</th>
        <th>ភ្នែក (ឆ/ស)</th>
        <th>មាត់ធ្មេញ</th>
        <th>ត្រចៀក</th>
        <th>ទម្លាក់សត្វល្អិត</th>
        <th>វ៉ាក់សាំង</th>
        <th>បញ្ហាសុខភាព/ប្រតិកម្ម</th>
        <th>ថ្ងៃពិនិត្យ</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="16" class="c">មិនមានទិន្នន័យ</td></tr>'}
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
      <div style="font-weight:bold;">គ្រូបន្ទុកថ្នាក់ / អ្នកទទួលបន្ទុកសុខភាព</div>
      <div style="margin-top:34px; font-weight:bold;">${escapeHtml(user.nameKh)}</div>
    </div>
  </div>
</body>
</html>`;
    await printHtmlViaIframe(htmlDoc, true);
  };

  const handlePrintIndividualHealthBook = async () => {
    if (!activeStudent) return;
    const dt = getKhmerFormattedDates(undefined, orgInfo.placeShort);
    const hp = draftProfile;
    const { bmi, nutrition } = computeBmiAndNutrition(hp.heightCm, hp.weightKg);
    const checkups = hp.checkups || [];

    const checkupRows = checkups
      .map(
        (c, i) => `
        <tr>
          <td class="c">${toKhmerNum(i + 1)}</td>
          <td class="c">${escapeHtml(c.roundLabel || '')}</td>
          <td class="c">${escapeHtml(c.checkDate || '')}</td>
          <td class="c">${c.heightCm ? escapeHtml(String(c.heightCm)) : '-'}</td>
          <td class="c">${c.weightKg ? escapeHtml(String(c.weightKg)) : '-'}</td>
          <td class="c">${escapeHtml(c.bmi || '-')}</td>
          <td class="c">${escapeHtml(c.nutritionStatus || '-')}</td>
          <td class="c">${escapeHtml(`${c.visionLeft || '-'}/${c.visionRight || '-'}`)}</td>
          <td class="c">${escapeHtml(c.hearingStatus || '-')}</td>
          <td class="c">${escapeHtml(c.dentalStatus || '-')}</td>
          <td class="c">${c.dewormingGiven ? 'បានលេប' : '-'}</td>
          <td class="c">${c.ironFolicGiven ? 'បានលេប' : '-'}</td>
          <td class="l">${escapeHtml([c.illnessSymptoms, c.treatmentAdvice].filter(Boolean).join(' — ') || '-')}</td>
          <td class="l">${escapeHtml(c.examinerName || '')}</td>
        </tr>
      `
      )
      .join('');

    const htmlDoc = `<!DOCTYPE html>
<html lang="km">
<head>
<meta charset="utf-8" />
<title>សៀវភៅតាមដានសុខភាពសិស្ស - ${escapeHtml(activeStudent.studentName)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: "Khmer OS Siemreap", "Battambang", sans-serif; font-size: 11px; color: #0f172a; margin: 0; line-height: 1.5; }
  .center { text-align: center; }
  .muol { font-family: "Khmer OS Muol Light", "Moul", serif; }
  .box { border: 1px solid #334155; border-radius: 6px; padding: 10px 12px; margin-top: 10px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #334155; padding: 4px 5px; font-size: 9.5px; }
  th { background: #f1f5f9; font-weight: bold; text-align: center; }
  .c { text-align: center; }
  .l { text-align: left; }
  .sign-grid { display: flex; justify-content: space-between; margin-top: 22px; page-break-inside: avoid; }
  .sign-box { width: 32%; text-align: center; line-height: 1.55; }
</style>
</head>
<body>
  <div class="center muol" style="font-size:12.5px;">ព្រះរាជាណាចក្រកម្ពុជា<br/>ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
  <div style="display:flex; justify-content:space-between; margin-top:6px;">
    <div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.parentOrg || 'មន្ទីរអប់រំ យុវជន និងកីឡា')}</div>
      <div style="font-weight:bold;">${escapeHtml(orgInfo.orgName)}</div>
    </div>
    <div style="text-align:right;">ឆ្នាំសិក្សា ${escapeHtml(academicYear)}</div>
  </div>
  <div class="center muol" style="font-size:14px; margin-top:10px; padding:6px; border-top:2px solid #0f172a; border-bottom:2px solid #0f172a;">
    សៀវភៅតាមដានសុខភាពសិស្សម្នាក់ៗ
  </div>

  <div class="box">
    <div style="font-weight:bold; font-size:11.5px; margin-bottom:6px;">១. ព័ត៌មានផ្ទាល់ខ្លួនរបស់សិស្ស</div>
    <div class="grid">
      <div>គោត្តនាម និងនាម៖ <strong>${escapeHtml(activeStudent.studentName)}</strong></div>
      <div>អត្តលេខសិស្ស៖ <strong>${escapeHtml(activeStudent.studentId || '-')}</strong></div>
      <div>ភេទ៖ <strong>${escapeHtml(activeStudent.gender)}</strong> · អាយុ៖ <strong>${escapeHtml(getStudentAgeText(activeStudent.dob))}</strong></div>
      <div>ថ្នាក់ទី៖ <strong>${escapeHtml(activeStudent.className)}</strong></div>
      <div>ថ្ងៃខែឆ្នាំកំណើត៖ <strong>${escapeHtml(activeStudent.dob || '-')}</strong></div>
      <div>ទូរសព្ទអាណាព្យាបាល៖ <strong>${escapeHtml(hp.emergencyContact || activeStudent.parentPhone || '-')}</strong></div>
      <div style="grid-column: span 2;">អាសយដ្ឋានបច្ចុប្បន្ន៖ <strong>${escapeHtml(activeStudent.address || '-')}</strong></div>
    </div>
  </div>

  <div class="box">
    <div style="font-weight:bold; font-size:11.5px; margin-bottom:6px;">២. ព័ត៌មានសុខភាពមូលដ្ឋាន និងស្ថានភាពបច្ចុប្បន្ន</div>
    <div class="grid">
      <div>ក្រុមឈាម៖ <strong>${escapeHtml(hp.bloodType || 'មិនទាន់កំណត់')}</strong></div>
      <div>ថ្ងៃពិនិត្យចុងក្រោយ៖ <strong>${escapeHtml(hp.lastCheckDate || '-')}</strong></div>
      <div>កម្ពស់៖ <strong>${hp.heightCm ? `${escapeHtml(String(hp.heightCm))} cm` : '-'}</strong> · ទម្ងន់៖ <strong>${hp.weightKg ? `${escapeHtml(String(hp.weightKg))} kg` : '-'}</strong></div>
      <div>BMI & អាហារូបត្ថម្ភ៖ <strong>${escapeHtml(bmi ? `${bmi} (${hp.nutritionStatus || nutrition})` : hp.nutritionStatus || '-')}</strong></div>
      <div>គំហើញភ្នែក (ឆ្វេង/ស្ដាំ)៖ <strong>${escapeHtml(`${hp.visionLeft || '-'} / ${hp.visionRight || '-'}`)}</strong></div>
      <div>ត្រចៀក / មាត់ធ្មេញ៖ <strong>${escapeHtml(`${hp.hearingStatus || '-'} / ${hp.dentalStatus || '-'}`)}</strong></div>
      <div>វ៉ាក់សាំង៖ <strong>${escapeHtml(hp.vaccinationStatus || '-')}</strong></div>
      <div>ទម្លាក់សត្វល្អិត / ជាតិដែក៖ <strong>${escapeHtml(`${hp.dewormingDate || '-'} / ${hp.ironFolicStatus || '-'}`)}</strong></div>
      <div>បញ្ហាសុខភាព (តារាង O)៖ <strong>${escapeHtml(draftHealthLabel || 'គ្មាន')}</strong></div>
      <div>ជំងឺប្រចាំកាយ៖ <strong>${escapeHtml(hp.chronicConditions || 'គ្មាន')}</strong></div>
      <div style="grid-column: span 2;">ប្រតិកម្មអាហារ/ថ្នាំ៖ <strong>${escapeHtml(hp.allergies || 'គ្មាន')}</strong></div>
      <div style="grid-column: span 2;">កំណត់សម្គាល់/អនុសាសន៍៖ <strong>${escapeHtml(hp.doctorNotes || '-')}</strong></div>
    </div>
  </div>

  <div style="font-weight:bold; font-size:11.5px; margin-top:12px;">៣. កំណត់ត្រាតាមដានការពិនិត្យសុខភាពតាមដំណាក់កាល</div>
  <table>
    <thead>
      <tr>
        <th>ល.រ</th>
        <th>លើក/ឆមាស</th>
        <th>កាលបរិច្ឆេទ</th>
        <th>កម្ពស់</th>
        <th>ទម្ងន់</th>
        <th>BMI</th>
        <th>អាហារូបត្ថម្ភ</th>
        <th>ភ្នែក (ឆ/ស)</th>
        <th>ត្រចៀក</th>
        <th>ធ្មេញ</th>
        <th>ទម្លាក់សត្វល្អិត</th>
        <th>ជាតិដែក</th>
        <th>អាការៈ និងអនុសាសន៍</th>
        <th>អ្នកពិនិត្យ</th>
      </tr>
    </thead>
    <tbody>
      ${checkupRows || '<tr><td colspan="14" class="c" style="padding:10px;">មិនទាន់មានកំណត់ត្រាពិនិត្យតាមដំណាក់កាលនៅឡើយទេ</td></tr>'}
    </tbody>
  </table>

  <div class="sign-grid">
    <div class="sign-box">
      <div style="font-weight:bold; margin-top:16px;">មតិអាណាព្យាបាលសិស្ស</div>
      <div style="margin-top:34px;">ហត្ថលេខា ឬស្នាមមេដៃ</div>
    </div>
    <div class="sign-box">
      <div style="font-weight:bold; margin-top:16px;">បានឃើញ និងឯកភាព</div>
      <div style="font-weight:bold;">នាយកសាលា</div>
    </div>
    <div class="sign-box">
      <div>${escapeHtml(dt.lunarLine)}</div>
      <div>${escapeHtml(dt.solarLine)}</div>
      <div style="font-weight:bold;">គ្រូបន្ទុកថ្នាក់ / គ្រូពេទ្យពិនិត្យ</div>
      <div style="margin-top:34px; font-weight:bold;">${escapeHtml(user.nameKh)}</div>
    </div>
  </div>
</body>
</html>`;
    await printHtmlViaIframe(htmlDoc, false);
  };

  const handleExportSingleStudentBookExcel = () => {
    if (!activeStudent) return;
    const hp = draftProfile;
    const checkups = hp.checkups || [];
    const rows =
      checkups.length > 0
        ? checkups.map((c, i) => ({
            'ល.រ': i + 1,
            'គោត្តនាម-នាម': activeStudent.studentName,
            ថ្នាក់: activeStudent.className,
            ក្រុមឈាម: hp.bloodType || '',
            'លើក/ឆមាស': c.roundLabel,
            កាលបរិច្ឆេទ: c.checkDate,
            'កម្ពស់ (cm)': c.heightCm ?? '',
            'ទម្ងន់ (kg)': c.weightKg ?? '',
            BMI: c.bmi || '',
            អាហារូបត្ថម្ភ: c.nutritionStatus || '',
            ភ្នែកឆ្វេង: c.visionLeft || '',
            ភ្នែកស្ដាំ: c.visionRight || '',
            ត្រចៀក: c.hearingStatus || '',
            មាត់ធ្មេញ: c.dentalStatus || '',
            ទម្លាក់សត្វល្អិត: c.dewormingGiven ? 'បានលេប' : 'ទេ',
            ជាតិដែក: c.ironFolicGiven ? 'បានលេប' : 'ទេ',
            វ៉ាក់សាំង: c.vaccinationNote || hp.vaccinationStatus || '',
            អាការៈរកឃើញ: c.illnessSymptoms || '',
            អនុសាសន៍ឬការព្យាបាល: c.treatmentAdvice || '',
            អ្នកពិនិត្យ: c.examinerName || '',
          }))
        : [
            {
              'ល.រ': 1,
              'គោត្តនាម-នាម': activeStudent.studentName,
              ថ្នាក់: activeStudent.className,
              ក្រុមឈាម: hp.bloodType || '',
              'លើក/ឆមាស': 'ទិន្នន័យមូលដ្ឋាន',
              កាលបរិច្ឆេទ: hp.lastCheckDate || '',
              'កម្ពស់ (cm)': hp.heightCm ?? '',
              'ទម្ងន់ (kg)': hp.weightKg ?? '',
              BMI: computeBmiAndNutrition(hp.heightCm, hp.weightKg).bmi,
              អាហារូបត្ថម្ភ: hp.nutritionStatus || '',
              ភ្នែកឆ្វេង: hp.visionLeft || '',
              ភ្នែកស្ដាំ: hp.visionRight || '',
              ត្រចៀក: hp.hearingStatus || '',
              មាត់ធ្មេញ: hp.dentalStatus || '',
              ទម្លាក់សត្វល្អិត: hp.dewormingDate || '',
              ជាតិដែក: hp.ironFolicStatus || '',
              វ៉ាក់សាំង: hp.vaccinationStatus || '',
              អាការៈរកឃើញ: draftHealthLabel || hp.chronicConditions || '',
              អនុសាសន៍ឬការព្យាបាល: hp.doctorNotes || '',
              អ្នកពិនិត្យ: user.nameKh,
            },
          ];
    exportObjectsToExcel(
      rows,
      'Student_Health_Book',
      `សៀវភៅតាមដានសុខភាព_${activeStudent.studentName}.xlsx`
    );
  };

  const liveDraftBmi = useMemo(
    () => computeBmiAndNutrition(draftProfile.heightCm, draftProfile.weightKg),
    [draftProfile.heightCm, draftProfile.weightKg]
  );

  const liveCheckupBmi = useMemo(
    () => computeBmiAndNutrition(checkupDraft.heightCm, checkupDraft.weightKg),
    [checkupDraft.heightCm, checkupDraft.weightKg]
  );

  return (
    <div className="space-y-4">
      {/* Header & Mode Switcher */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-muol text-xs md:text-sm text-slate-900 flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-rose-600 shrink-0" />
            <span>តាមដានសុខភាពសិស្ស និងសៀវភៅតាមដានសុខភាពសិស្សម្នាក់ៗ</span>
          </h3>
          <p className="text-[11px] text-slate-600 mt-0.5">
            កត់ត្រាកម្ពស់ ទម្ងន់ BMI ភ្នែក ត្រចៀក មាត់ធ្មេញ ថ្នាំទម្លាក់សត្វល្អិត វ៉ាក់សាំង និងប្រវត្តិពិនិត្យសុខភាពតាមដំណាក់កាល។
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingStudents}
            onClick={handleSyncFromStudentInfo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-300 bg-white hover:bg-sky-50 text-sky-900 text-xs font-bold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncingStudents ? 'animate-spin' : ''}`} />
            <span>{syncingStudents ? 'កំពុងទាញទិន្នន័យ...' : 'ទាញទិន្នន័យពីព័ត៌មានសិស្ស'}</span>
          </button>

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'table'
                  ? 'bg-rose-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>តារាងតាមដានសុខភាពសិស្ស</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('book')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'book'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <BookHeart className="w-3.5 h-3.5 shrink-0" />
              <span>សៀវភៅតាមដានសុខភាពសិស្សម្នាក់ៗ</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">សិស្សក្នុងបញ្ជី</div>
          <div className="text-lg font-extrabold text-slate-900 tabular-nums mt-0.5">
            {toKhmerNum(summaryStats.total)} នាក់
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">បានកត់ត្រាសុខភាព</div>
          <div className="text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
            {toKhmerNum(summaryStats.checked)} នាក់
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">ត្រូវតាមដាន / មានបញ្ហា</div>
          <div className="text-lg font-extrabold text-rose-700 tabular-nums mt-0.5">
            {toKhmerNum(summaryStats.alert)} នាក់
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3">
          <div className="text-[11px] font-semibold text-slate-500">ទទួលថ្នាំទម្លាក់សត្វល្អិត</div>
          <div className="text-lg font-extrabold text-sky-700 tabular-nums mt-0.5">
            {toKhmerNum(summaryStats.dewormed)} នាក់
          </div>
        </div>
      </div>

      {/* VIEW 1: CLASS HEALTH MONITORING TABLE */}
      {viewMode === 'table' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="ស្វែងរកឈ្មោះ អត្តលេខ ក្រុមឈាម បញ្ហាសុខភាព..."
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs w-64 max-w-full"
                />
              </div>
              <select
                value={selectedClass}
                onChange={(e) => onChangeClass(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
              >
                <option value="ALL">គ្រប់ថ្នាក់ ({toKhmerNum(students.length)} នាក់)</option>
                {classes.map((c) => (
                  <option key={c} value={c}>
                    ថ្នាក់ទី {c}
                  </option>
                ))}
              </select>
              <select
                value={healthFilter}
                onChange={(e) => setHealthFilter(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                <option value="ALL">គ្រប់ស្ថានភាពសុខភាព</option>
                <option value="CHECKED">បានកត់ត្រាសុខភាព</option>
                <option value="ALERT">មានបញ្ហាសុខភាព / ត្រូវតាមដាន</option>
                <option value="UNCHECKED">មិនទាន់កត់ត្រា</option>
              </select>
              <span className="text-xs font-semibold text-slate-600 tabular-nums">
                បង្ហាញ {toKhmerNum(filteredTableStudents.length)} នាក់
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <ExportActionBar
                onExportExcel={handleExportTableExcel}
                printRef={tablePrintRef}
                fileName="តារាងតាមដានសុខភាពសិស្ស"
                orientation="landscape"
                shareTitle="តារាងតាមដានសុខភាពសិស្ស"
                shareText={`សិស្សសរុប ${filteredTableStudents.length} នាក់`}
                compact
              />
              <button
                type="button"
                onClick={handlePrintHealthTable}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>បោះពុម្ពតារាងផ្លូវការ (A4)</span>
              </button>
            </div>
          </div>

          <div ref={tablePrintRef} className="bg-white border border-slate-200 rounded-xl p-1 overflow-x-auto">
            <table className="official-table text-[11px]">
              <thead>
                <tr>
                  <th className="w-9">ល.រ</th>
                  <th>អត្តលេខ</th>
                  <th>គោត្តនាម-នាម</th>
                  <th>ភេទ</th>
                  <th>ថ្នាក់</th>
                  <th>ក្រុមឈាម</th>
                  <th>កម្ពស់ (cm)</th>
                  <th>ទម្ងន់ (kg)</th>
                  <th>BMI & អាហារូបត្ថម្ភ</th>
                  <th>ភ្នែក (ឆ/ស)</th>
                  <th>ធ្មេញ / ត្រចៀក</th>
                  <th>ទម្លាក់សត្វល្អិត / វ៉ាក់សាំង</th>
                  <th>បញ្ហាសុខភាព / ប្រតិកម្ម</th>
                  <th>ថ្ងៃពិនិត្យ</th>
                  <th className="no-print">សៀវភៅសុខភាព</th>
                </tr>
              </thead>
              <tbody>
                {filteredTableStudents.length === 0 ? (
                  <tr>
                    <td colSpan={15} className="text-center py-8 text-slate-400">
                      មិនមានទិន្នន័យសិស្សសម្រាប់បង្ហាញទេ
                    </td>
                  </tr>
                ) : (
                  filteredTableStudents.map((stu, idx) => {
                    const hp = stu.profile?.healthProfile;
                    const { bmi, nutrition } = computeBmiAndNutrition(hp?.heightCm, hp?.weightKg);
                    const effNutrition = hp?.nutritionStatus || nutrition;
                    const legacyHealth = (stu.values?.[14] || stu.profile?.health || '').trim();
                    const alert = hasHealthAlert(stu);
                    const checkupsCount = hp?.checkups?.length || 0;

                    return (
                      <tr key={stu.id} className={alert ? 'bg-rose-50/40' : ''}>
                        <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                        <td className="text-center font-mono text-[10.5px] tabular-nums">
                          {stu.studentId || '-'}
                        </td>
                        <td className="font-bold text-slate-900 whitespace-nowrap">
                          <div>{stu.studentName}</div>
                          {checkupsCount > 0 && (
                            <div className="text-[10px] font-medium text-emerald-700 tabular-nums">
                              កំណត់ត្រា {toKhmerNum(checkupsCount)} លើក
                            </div>
                          )}
                        </td>
                        <td className="text-center">{stu.gender}</td>
                        <td className="text-center font-bold">{stu.className}</td>
                        <td className="text-center font-bold tabular-nums">
                          {hp?.bloodType || '-'}
                        </td>
                        <td className="text-center tabular-nums">
                          {hp?.heightCm ? hp.heightCm : '-'}
                        </td>
                        <td className="text-center tabular-nums">
                          {hp?.weightKg ? hp.weightKg : '-'}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {bmi ? (
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                                effNutrition === 'ធម្មតា'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {bmi} · {effNutrition}
                            </span>
                          ) : effNutrition ? (
                            effNutrition
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {hp?.visionLeft || hp?.visionRight
                            ? `${hp?.visionLeft || '-'}/${hp?.visionRight || '-'}`
                            : '-'}
                        </td>
                        <td className="text-center whitespace-nowrap">
                          {hp?.dentalStatus || hp?.hearingStatus
                            ? `${hp?.dentalStatus || '-'} · ${hp?.hearingStatus || '-'}`
                            : '-'}
                        </td>
                        <td className="text-center text-[10.5px] whitespace-nowrap">
                          <div>{hp?.dewormingDate ? `ទម្លាក់៖ ${hp.dewormingDate}` : '-'}</div>
                          {hp?.vaccinationStatus && (
                            <div className="text-sky-700">{hp.vaccinationStatus}</div>
                          )}
                        </td>
                        <td className="text-[10.5px] max-w-[210px]">
                          {legacyHealth && (
                            <div className="font-bold text-rose-700">{legacyHealth}</div>
                          )}
                          {(stu.values?.[13] || stu.profile?.disability) &&
                            !['គ្មាន', 'ធម្មតា', 'ទេ', '-'].includes(
                              String(stu.values?.[13] || stu.profile?.disability || '').trim()
                            ) && (
                              <div className="text-sky-800">
                                ពិការភាព៖ {stu.values?.[13] || stu.profile?.disability}
                              </div>
                            )}
                          {hp?.chronicConditions && hp.chronicConditions !== legacyHealth && (
                            <div className="text-rose-800">ប្រចាំកាយ៖ {hp.chronicConditions}</div>
                          )}
                          {hp?.allergies && (
                            <div className="text-amber-800">ប្រតិកម្ម៖ {hp.allergies}</div>
                          )}
                          {!legacyHealth &&
                            !hp?.chronicConditions &&
                            !hp?.allergies &&
                            !stu.values?.[13] &&
                            !stu.profile?.disability && (
                              <span className="text-slate-400">-</span>
                            )}
                        </td>
                        <td className="text-center tabular-nums whitespace-nowrap">
                          {hp?.lastCheckDate || '-'}
                        </td>
                        <td className="text-center no-print whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(stu.id);
                              setViewMode('book');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
                          >
                            <BookHeart className="w-3 h-3 shrink-0" />
                            <span>បើកសៀវភៅ</span>
                          </button>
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

      {/* VIEW 2: INDIVIDUAL STUDENT HEALTH MONITORING BOOK */}
      {viewMode === 'book' && (
        <div className="space-y-4">
          {/* Student Selector Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-slate-700 whitespace-nowrap">
                ជ្រើសរើសសិស្ស៖
              </label>
              <select
                value={activeStudent?.id || ''}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 min-w-[240px] max-w-full"
              >
                {classScopedStudents.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.studentName} — ថ្នាក់ {s.className} ({s.studentId || 'គ្មានអត្តលេខ'})
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={activeIndexInScope <= 0}
                  onClick={() => {
                    if (activeIndexInScope > 0) {
                      setSelectedStudentId(classScopedStudents[activeIndexInScope - 1].id);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>មុន</span>
                </button>
                <button
                  type="button"
                  disabled={
                    activeIndexInScope === -1 ||
                    activeIndexInScope >= classScopedStudents.length - 1
                  }
                  onClick={() => {
                    if (
                      activeIndexInScope !== -1 &&
                      activeIndexInScope < classScopedStudents.length - 1
                    ) {
                      setSelectedStudentId(classScopedStudents[activeIndexInScope + 1].id);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <span>បន្ទាប់</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {activeStudent && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportSingleStudentBookExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>នាំចេញ Excel សៀវភៅ</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintIndividualHealthBook}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5 shrink-0" />
                  <span>បោះពុម្ពសៀវភៅសុខភាព (A4)</span>
                </button>
              </div>
            )}
          </div>

          {!activeStudent ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
              មិនមានទិន្នន័យសិស្សនៅក្នុងថ្នាក់ដែលបានជ្រើសរើសទេ។
            </div>
          ) : (
            <div className="space-y-4">
              {/* Official Book Identity Header + Baseline Health Editor */}
              <form
                onSubmit={handleSaveHealthProfile}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div className="flex items-center gap-3">
                    {activeStudent.profile?.photo ? (
                      <img
                        src={activeStudent.profile.photo}
                        alt={activeStudent.studentName}
                        referrerPolicy="no-referrer"
                        className="w-12 h-16 rounded-lg object-cover border border-slate-300 bg-[#1b69c9] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                        <BookHeart className="w-5 h-5" />
                      </div>
                    )}
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        សៀវភៅតាមដានសុខភាព៖ {activeStudent.studentName}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                        <span>អត្តលេខ៖ {activeStudent.studentId || '-'}</span>
                        <span>ថ្នាក់ទី៖ {activeStudent.className}</span>
                        <span>ភេទ៖ {activeStudent.gender}</span>
                        <span>ថ្ងៃកំណើត៖ {activeStudent.dob || '-'}</span>
                        <span>អាយុ៖ {getStudentAgeText(activeStudent.dob)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        អាណាព្យាបាល៖ {activeStudent.parentPhone || '-'} · អាសយដ្ឋាន៖{' '}
                        {activeStudent.address || '-'}
                      </div>
                    </div>
                  </div>

                  {canEditStudentHealth(activeStudent) && (
                    <button
                      type="submit"
                      disabled={savingHealth}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      <Save className="w-3.5 h-3.5 shrink-0" />
                      <span>{savingHealth ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកសៀវភៅសុខភាព'}</span>
                    </button>
                  )}
                </div>

                {/* Editable Health Profile Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ក្រុមឈាម (Blood Type)
                    </label>
                    <select
                      value={draftProfile.bloodType || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, bloodType: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      កម្ពស់ (cm)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="40"
                      max="250"
                      value={draftProfile.heightCm ?? ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({
                          ...p,
                          heightCm: e.target.value === '' ? '' : Number(e.target.value),
                        }))
                      }
                      placeholder="ឧ. 158.5"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ទម្ងន់ (kg)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="5"
                      max="250"
                      value={draftProfile.weightKg ?? ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({
                          ...p,
                          weightKg: e.target.value === '' ? '' : Number(e.target.value),
                        }))
                      }
                      placeholder="ឧ. 46.5"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ស្ថានភាពអាហារូបត្ថម្ភ (BMI {liveDraftBmi.bmi || '-'})
                    </label>
                    <select
                      value={draftProfile.nutritionStatus || liveDraftBmi.nutrition || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, nutritionStatus: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      គំហើញភ្នែកឆ្វេង (Vision L)
                    </label>
                    <input
                      type="text"
                      value={draftProfile.visionLeft || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, visionLeft: e.target.value }))
                      }
                      placeholder="ឧ. 10/10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      គំហើញភ្នែកស្ដាំ (Vision R)
                    </label>
                    <input
                      type="text"
                      value={draftProfile.visionRight || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, visionRight: e.target.value }))
                      }
                      placeholder="ឧ. 10/10"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      សុខភាពត្រចៀក
                    </label>
                    <select
                      value={draftProfile.hearingStatus || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, hearingStatus: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      សុខភាពមាត់ធ្មេញ
                    </label>
                    <select
                      value={draftProfile.dentalStatus || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, dentalStatus: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      បញ្ហាសុខភាព (តារាង O)
                    </label>
                    <select
                      value={draftHealthLabel}
                      onChange={(e) => setDraftHealthLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    >
                      <option value="">-- គ្មាន --</option>
                      {Array.from(
                        new Set([
                          ...HEALTH_PROBLEM_OPTIONS,
                          ...(draftHealthLabel ? [draftHealthLabel] : []),
                        ])
                      ).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ស្ថានភាពវ៉ាក់សាំង
                    </label>
                    <select
                      value={draftProfile.vaccinationStatus || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, vaccinationStatus: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      ថ្ងៃលេបថ្នាំទម្លាក់សត្វល្អិត
                    </label>
                    <input
                      type="date"
                      value={draftProfile.dewormingDate || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, dewormingDate: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ថ្នាំជាតិដែក (សិស្សស្រី)
                    </label>
                    <select
                      value={draftProfile.ironFolicStatus || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, ironFolicStatus: e.target.value }))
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
                    <label className="block font-semibold text-slate-700 mb-1">
                      ប្រតិកម្មអាហារ/ថ្នាំ (Allergies)
                    </label>
                    <input
                      type="text"
                      value={draftProfile.allergies || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, allergies: e.target.value }))
                      }
                      placeholder="ឧ. អាលែហ្ស៊ីថ្នាំ ប៉េនីស៊ីលីន..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ជំងឺប្រចាំកាយ
                    </label>
                    <input
                      type="text"
                      value={draftProfile.chronicConditions || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, chronicConditions: e.target.value }))
                      }
                      placeholder="ឧ. ហឺត ឈឺក្រពះ..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ទំនាក់ទំនងបន្ទាន់ (ឈ្មោះ-ទូរសព្ទ)
                    </label>
                    <input
                      type="text"
                      value={draftProfile.emergencyContact || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, emergencyContact: e.target.value }))
                      }
                      placeholder={activeStudent.parentPhone || 'លេខទូរសព្ទបន្ទាន់'}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      ថ្ងៃពិនិត្យចុងក្រោយ
                    </label>
                    <input
                      type="date"
                      value={draftProfile.lastCheckDate || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, lastCheckDate: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="block font-semibold text-slate-700 mb-1">
                      កំណត់សម្គាល់ និងអនុសាសន៍របស់គ្រូពេទ្យ ឬគ្រូបន្ទុកថ្នាក់
                    </label>
                    <input
                      type="text"
                      value={draftProfile.doctorNotes || ''}
                      onChange={(e) =>
                        setDraftProfile((p) => ({ ...p, doctorNotes: e.target.value }))
                      }
                      placeholder="បញ្ចូលការណែនាំ ឬកំណត់សម្គាល់សុខភាពបន្ថែម..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>
              </form>

              {/* Chronological Checkups Log inside the Individual Health Book */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-xs md:text-sm text-slate-900 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>កំណត់ត្រាការពិនិត្យសុខភាពតាមដំណាក់កាល (ក្នុងសៀវភៅ)</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      កត់ត្រារៀងរាល់លើកពិនិត្យសុខភាពប្រចាំឆមាស ឬប្រចាំខែ និងធ្វើបច្ចុប្បន្នភាពស្វ័យប្រវត្តិទៅតារាងរួម។
                    </p>
                  </div>
                  {canEditStudentHealth(activeStudent) && (
                    <button
                      type="button"
                      onClick={openAddCheckup}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>កត់ត្រាការពិនិត្យថ្មី</span>
                    </button>
                  )}
                </div>

                {checkupFormOpen && (
                  <form
                    onSubmit={handleSaveCheckupEntry}
                    className="bg-emerald-50/50 border border-emerald-200 rounded-xl p-3.5 space-y-3 text-xs"
                  >
                    <div className="font-bold text-emerald-950 flex items-center justify-between">
                      <span>
                        {editingCheckupId
                          ? 'កែប្រែកំណត់ត្រាពិនិត្យសុខភាព'
                          : 'បន្ថែមការពិនិត្យសុខភាពថ្មីចូលសៀវភៅ'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCheckupFormOpen(false);
                          setEditingCheckupId(null);
                        }}
                        className="text-slate-600 hover:text-slate-900 font-semibold"
                      >
                        បិទ
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          លើកទី / ឆមាស
                        </label>
                        <input
                          type="text"
                          required
                          value={checkupDraft.roundLabel}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, roundLabel: e.target.value }))
                          }
                          placeholder="ឧ. ឆមាសទី ១"
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          ថ្ងៃខែឆ្នាំពិនិត្យ
                        </label>
                        <input
                          type="date"
                          required
                          value={checkupDraft.checkDate}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, checkDate: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          កម្ពស់ (cm)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={checkupDraft.heightCm ?? ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({
                              ...c,
                              heightCm: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          ទម្ងន់ (kg) {liveCheckupBmi.bmi ? `· BMI ${liveCheckupBmi.bmi}` : ''}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={checkupDraft.weightKg ?? ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({
                              ...c,
                              weightKg: e.target.value === '' ? '' : Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          អាហារូបត្ថម្ភ
                        </label>
                        <select
                          value={checkupDraft.nutritionStatus || liveCheckupBmi.nutrition || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, nutritionStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          <option value="">-- ស្វ័យប្រវត្តិ --</option>
                          {NUTRITION_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          ភ្នែកឆ្វេង / ស្ដាំ
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={checkupDraft.visionLeft || ''}
                            onChange={(e) =>
                              setCheckupDraft((c) => ({ ...c, visionLeft: e.target.value }))
                            }
                            placeholder="10/10"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                          <input
                            type="text"
                            value={checkupDraft.visionRight || ''}
                            onChange={(e) =>
                              setCheckupDraft((c) => ({ ...c, visionRight: e.target.value }))
                            }
                            placeholder="10/10"
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white tabular-nums"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">ត្រចៀក</label>
                        <select
                          value={checkupDraft.hearingStatus || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, hearingStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          {HEARING_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          មាត់ធ្មេញ
                        </label>
                        <select
                          value={checkupDraft.dentalStatus || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, dentalStatus: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        >
                          {DENTAL_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          អាការៈ / បញ្ហាសុខភាពដែលរកឃើញ
                        </label>
                        <input
                          type="text"
                          value={checkupDraft.illnessSymptoms || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, illnessSymptoms: e.target.value }))
                          }
                          placeholder="ឧ. ធម្មតា / ក្ដៅខ្លួន / ឈឺភ្នែក..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 mb-1">
                          ការព្យាបាល ឬអនុសាសន៍
                        </label>
                        <input
                          type="text"
                          value={checkupDraft.treatmentAdvice || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, treatmentAdvice: e.target.value }))
                          }
                          placeholder="ឧ. ណែនាំដុសធ្មេញ ឬបញ្ជូនទៅមណ្ឌលសុខភាព..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          អ្នកពិនិត្យ
                        </label>
                        <input
                          type="text"
                          value={checkupDraft.examinerName || ''}
                          onChange={(e) =>
                            setCheckupDraft((c) => ({ ...c, examinerName: e.target.value }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                        />
                      </div>
                      <div className="sm:col-span-3 flex flex-wrap items-end gap-4 pb-1">
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(checkupDraft.dewormingGiven)}
                            onChange={(e) =>
                              setCheckupDraft((c) => ({
                                ...c,
                                dewormingGiven: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-700"
                          />
                          <span>បានលេបថ្នាំទម្លាក់សត្វល្អិត</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(checkupDraft.ironFolicGiven)}
                            onChange={(e) =>
                              setCheckupDraft((c) => ({
                                ...c,
                                ironFolicGiven: e.target.checked,
                              }))
                            }
                            className="rounded border-slate-300 text-emerald-700"
                          />
                          <span>បានលេបថ្នាំជាតិដែក</span>
                        </label>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCheckupFormOpen(false);
                          setEditingCheckupId(null);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold"
                      >
                        បោះបង់
                      </button>
                      <button
                        type="submit"
                        disabled={savingHealth}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{savingHealth ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកលើកពិនិត្យនេះ'}</span>
                      </button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="official-table text-[11px]">
                    <thead>
                      <tr>
                        <th>ល.រ</th>
                        <th>លើក/ឆមាស</th>
                        <th>ថ្ងៃពិនិត្យ</th>
                        <th>កម្ពស់</th>
                        <th>ទម្ងន់</th>
                        <th>BMI / អាហារូបត្ថម្ភ</th>
                        <th>ភ្នែក (ឆ/ស)</th>
                        <th>ត្រចៀក / ធ្មេញ</th>
                        <th>ថ្នាំទម្លាក់សត្វល្អិត & ជាតិដែក</th>
                        <th>អាការៈ និងអនុសាសន៍</th>
                        <th>អ្នកពិនិត្យ</th>
                        {canEditStudentHealth(activeStudent) && (
                          <th className="no-print">សកម្មភាព</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {(draftProfile.checkups || []).length === 0 ? (
                        <tr>
                          <td
                            colSpan={canEditStudentHealth(activeStudent) ? 12 : 11}
                            className="text-center py-6 text-slate-400"
                          >
                            មិនទាន់មានកំណត់ត្រាពិនិត្យតាមដំណាក់កាលនៅឡើយទេ — ចុច «កត់ត្រាការពិនិត្យថ្មី»
                          </td>
                        </tr>
                      ) : (
                        (draftProfile.checkups || []).map((c, idx) => (
                          <tr key={c.id}>
                            <td className="text-center tabular-nums">{toKhmerNum(idx + 1)}</td>
                            <td className="text-center font-bold">{c.roundLabel}</td>
                            <td className="text-center tabular-nums whitespace-nowrap">
                              {c.checkDate}
                            </td>
                            <td className="text-center tabular-nums">
                              {c.heightCm ? `${c.heightCm} cm` : '-'}
                            </td>
                            <td className="text-center tabular-nums">
                              {c.weightKg ? `${c.weightKg} kg` : '-'}
                            </td>
                            <td className="text-center tabular-nums">
                              {c.bmi ? `${c.bmi} (${c.nutritionStatus || '-'})` : '-'}
                            </td>
                            <td className="text-center tabular-nums">
                              {`${c.visionLeft || '-'}/${c.visionRight || '-'}`}
                            </td>
                            <td className="text-center">
                              {`${c.hearingStatus || '-'} · ${c.dentalStatus || '-'}`}
                            </td>
                            <td className="text-center text-[10.5px]">
                              {c.dewormingGiven ? 'ទម្លាក់៖ បាទ/ចាស' : 'ទម្លាក់៖ ទេ'}
                              {' · '}
                              {c.ironFolicGiven ? 'ដែក៖ បាទ/ចាស' : 'ដែក៖ ទេ'}
                            </td>
                            <td className="text-[10.5px]">
                              {[c.illnessSymptoms, c.treatmentAdvice].filter(Boolean).join(' — ') ||
                                '-'}
                            </td>
                            <td className="text-center">{c.examinerName || '-'}</td>
                            {canEditStudentHealth(activeStudent) && (
                              <td className="text-center whitespace-nowrap space-x-1 no-print">
                                <button
                                  type="button"
                                  title="កែប្រែ"
                                  onClick={() => openEditCheckup(c)}
                                  className="p-1 text-blue-700 hover:bg-blue-50 rounded"
                                >
                                  <Edit3 className="w-3.5 h-3.5 inline" />
                                </button>
                                <button
                                  type="button"
                                  title="លុប"
                                  onClick={() => handleDeleteCheckupEntry(c.id)}
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5 inline" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
