import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit2,
  FileText,
  GraduationCap,
  ListChecks,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { OrgInfo, StudentRecord, UserSession } from '../types';
import { apiGet, apiPost } from '../utils/api';
import { normalizeClassCode, toKhmerNum } from '../utils/khmer';
import { useUi } from './UiFeedback';
import { confirmClearModuleAfterExport, confirmReplaceOnImport } from '../utils/exportClear';
import { ExportActionBar } from './ExportActionBar';
import {
  StudentCouncilStructureChart,
  printCouncilBranchStructureA4,
} from './StudentCouncilStructureChart';

const LOCAL_STORAGE_KEY = 'moeys_council_system_v1';

const MONTHS = ['ធ្នូ', 'មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា'] as const;

const DAYS_MON_SAT = [
  { idx: 0, day: 'ថ្ងៃចន្ទ', branch: 'អនុសាខាទី១ (ក្រុមទី១)' },
  { idx: 1, day: 'ថ្ងៃអង្គារ', branch: 'អនុសាខាទី២ (ក្រុមទី២)' },
  { idx: 2, day: 'ថ្ងៃពុធ', branch: 'អនុសាខាទី៣ (ក្រុមទី៣)' },
  { idx: 3, day: 'ថ្ងៃព្រហស្បតិ៍', branch: 'អនុសាខាទី៤ (ក្រុមទី៤)' },
  { idx: 4, day: 'ថ្ងៃសុក្រ', branch: 'អនុសាខាទី៥ (ក្រុមទី៥)' },
  { idx: 5, day: 'ថ្ងៃសៅរ៍', branch: 'អនុសាខាទី៦ (ក្រុមទី៦)' },
] as const;

interface TableDef {
  id: string;
  num: number;
  title: string;
  fields: Array<{ key: string; label: string }>;
}

const STUDENT_TABLES_15: TableDef[] = [
  {
    id: 's1',
    num: 1,
    title: 'ស្វ័យសិក្សាសន្លឹកកិច្ចការទាំង៤កម្រិត និងព័ត៌មានត្រឡប់',
    fields: [
      { key: 'a', label: '(ក) បានស្វ័យសិក្សាសន្លឹកកិច្ចការទាំង៤កម្រិត មុនពេលរៀនជាមួយគ្រូ' },
      { key: 'b', label: '(ខ) បានទទួលព័ត៌មានត្រឡប់ពីគ្រូបង្រៀន' },
    ],
  },
  {
    id: 's2',
    num: 2,
    title: 'ការប្រជុំពិភាក្សាប្រចាំខែជាមួយមាតាបិតាសិស្ស',
    fields: [
      { key: 'a', label: '(ក) បានអនុវត្តការប្រជុំពិភាក្សាប្រចាំខែជាមួយមាតាបិតាសិស្ស' },
      { key: 'b', label: '(ខ) បានព្រមព្រៀងគ្នាជួយសិស្សជួបការលំបាក' },
    ],
  },
  {
    id: 's3',
    num: 3,
    title: 'សិស្សមករៀនយឺត និងអវត្តមាន',
    fields: [
      { key: 'a', label: '(ក) ចំនួនសិស្សមករៀនយឺត (ផ្ទាល់ និងអនឡាញ)' },
      { key: 'b', label: '(ខ) ចំនួនសិស្សអវត្តមាន (ផ្ទាល់ និងអនឡាញ)' },
    ],
  },
  {
    id: 's4',
    num: 4,
    title: 'គ្រូអវត្តមាន និងមកបង្រៀនយឺត',
    fields: [
      { key: 'a', label: '(ក) ចំនួនគ្រូអវត្តមាន (គ្មានគ្រូជំនួស)' },
      { key: 'b', label: '(ខ) ចំនួនគ្រូមកបង្រៀនយឺត' },
    ],
  },
  {
    id: 's5',
    num: 5,
    title: 'ការអនុវត្តវិញ្ញាសាអត្តពលកម្ម និងកីឡា',
    fields: [
      { key: 'a', label: '(ក) សិស្សអនុវត្តវិញ្ញាសាអត្តពលកម្ម' },
      { key: 'b', label: '(ខ) សិស្សអនុវត្តវិញ្ញាសាកីឡា' },
    ],
  },
  {
    id: 's6',
    num: 6,
    title: 'កែលម្អបរិស្ថានផ្ទះ និងដាំដើមឈើ (ភូមិបៃតង)',
    fields: [
      { key: 'a', label: '(ក) សិស្សបានកែលម្អបរិស្ថានផ្ទះ' },
      { key: 'b', label: '(ខ) សិស្សបានដាំដើមឈើនៅផ្ទះ និងសាលារៀន' },
    ],
  },
  {
    id: 's7',
    num: 7,
    title: 'កម្មវិធីវិនិយោគ និងសន្សំលុយប្រចាំថ្ងៃ',
    fields: [
      { key: 'a', label: '(ក) សិស្សមានកម្មវិធីវិនិយោគ (បំណិនកសិកម្ម/បច្ចេកទេស)' },
      { key: 'b', label: '(ខ) សិស្សចូលរួមសន្សំលុយប្រចាំថ្ងៃ' },
    ],
  },
  {
    id: 's8',
    num: 8,
    title: 'សិស្សចេះបច្ចេកវិទ្យារៀន និងធ្វើតេស្តអនឡាញ',
    fields: [
      { key: 'a', label: '(ក) ចេះបច្ចេកវិទ្យាសម្រាប់រៀនអនឡាញ' },
      { key: 'b', label: '(ខ) ចេះបច្ចេកវិទ្យាសម្រាប់ធ្វើតេស្តអនឡាញ' },
    ],
  },
  {
    id: 's9',
    num: 9,
    title: 'សិស្សរៀនភាសាបរទេស និងមុខវិជ្ជាអន្តរជាតិ',
    fields: [
      { key: 'a', label: '(ក) សិស្សរៀនថ្នាក់មានភាសាបរទេស' },
      { key: 'b', label: '(ខ) សិស្សរៀនថ្នាក់មានកម្មវិធីមុខវិជ្ជាអន្តរជាតិ' },
    ],
  },
  {
    id: 's10',
    num: 10,
    title: 'ផែនការរៀនសូត្រ (ខែ/ត្រីមាស/ឆ្នាំ) និងការត្រួតពិនិត្យ',
    fields: [
      { key: 'a', label: '(ក) សិស្សមានផែនការរៀនសូត្រ ខែ ត្រីមាស ឆ្នាំ' },
      { key: 'b', label: '(ខ) បានត្រួតពិនិត្យទៀងទាត់ប្រចាំខែ (មានការដឹងឮពីមាតាបិតា)' },
    ],
  },
  {
    id: 's11',
    num: 11,
    title: 'ពិនិត្យសិស្សខ្សោយគំហើញ/ស្តាប់ និងការទទួលឧបករណ៍',
    fields: [
      { key: 'a', label: '(ក) បានពិនិត្យសិស្សខ្សោយគំហើញ និងខ្សោយស្តាប់' },
      { key: 'b', label: '(ខ) បានទទួលឧបករណ៍សម្រាប់ប្រើប្រាស់' },
    ],
  },
  {
    id: 's12',
    num: 12,
    title: 'ស្ថានភាព និងការសិក្សាសិស្សអាហារូបករណ៍',
    fields: [
      { key: 'a', label: '(ក) លើដំណើរការសិក្សា (ចំនួនកំពុងរៀន)' },
      { key: 'b', label: '(ខ) លទ្ធផលសិក្សា (ចំនួនជាប់)' },
    ],
  },
  {
    id: 's13',
    num: 13,
    title: 'សិស្សរងអំពើហិង្សា (ថ្នាក់រៀន និងសហគមន៍)',
    fields: [
      { key: 'a', label: '(ក) ចំនួនសិស្សរងអំពើហិង្សានៅថ្នាក់រៀន/សាលារៀន' },
      { key: 'b', label: '(ខ) ចំនួនសិស្សរងអំពើហិង្សានៅសហគមន៍/ផ្ទះ' },
    ],
  },
  {
    id: 's14',
    num: 14,
    title: 'មានសន្លឹកកិច្ចការគ្រប់កម្រិត និងស្វ័យសិក្សា',
    fields: [
      { key: 'a', label: '(ក) សិស្សមានសន្លឹកកិច្ចការគ្រប់កម្រិត' },
      { key: 'b', label: '(ខ) សិស្សបានស្វ័យសិក្សា និងស្វ័យហ្វឹកហាត់' },
    ],
  },
  {
    id: 's15',
    num: 15,
    title: 'មាន និងប្រើប្រាស់សៀវភៅសិក្សាគោលគ្រប់ចំនួន',
    fields: [
      { key: 'a', label: '(ក) សិស្សមានសៀវភៅសិក្សាគោលគ្រប់ចំនួន' },
      { key: 'b', label: '(ខ) សិស្សបានប្រើសៀវភៅសិក្សាគោលសម្រាប់សិក្សា' },
    ],
  },
];

const TEACHER_TABLES_5: TableDef[] = [
  {
    id: 't1',
    num: 1,
    title: 'បិទផ្សាយលទ្ធផលតេស្តស្តង់ដាប្រចាំខែ (ជាប់ A-D / ធ្លាក់ E-F)',
    fields: [
      { key: 'a', label: '(ក) ចំនួនសិស្សទទួលលទ្ធផលសិក្សា ជាប់ (A, B, C, D)' },
      { key: 'b', label: '(ខ) ចំនួនសិស្សទទួលលទ្ធផលសិក្សា ធ្លាក់ (E, F)' },
    ],
  },
  {
    id: 't2',
    num: 2,
    title: 'ការប្រកួតល្បឿនអំណានប្រចាំសប្តាហ៍',
    fields: [
      { key: 'a', label: '(ក) ចំនួនក្រុមទទួលលទ្ធផលល្បឿនអំណាន ជាប់' },
      { key: 'b', label: '(ខ) ចំនួនក្រុមទទួលលទ្ធផលល្បឿនអំណាន ធ្លាក់' },
    ],
  },
  {
    id: 't3',
    num: 3,
    title: 'សម្ភារៈសម្រាប់ដំណើរការបង្រៀន (ក-ឃ)',
    fields: [
      { key: 'a', label: '(ក) គ្រូមានផែនការបង្រៀន ១ឆ្នាំ និង ៣ខែ' },
      { key: 'b', label: '(ខ) មានបំណែងចែកកម្មវិធីសិក្សាប្រចាំសប្តាហ៍' },
      { key: 'c', label: '(គ) មានគម្រោងបង្រៀនមួយមេរៀនច្រើនម៉ោងសិក្សា' },
      { key: 'd', label: '(ឃ) បានស្វ័យអនុវត្តសន្លឹកកិច្ចការសិស្សទាំង៤កម្រិត' },
    ],
  },
  {
    id: 't4',
    num: 4,
    title: 'ការបង្រៀនចម្រុះមុខវិជ្ជា និងកិច្ចការគម្រោង (ក-ឃ)',
    fields: [
      { key: 'a', label: '(ក) គ្រូដឹកនាំសិស្សមានកម្មវិធីវិនិយោគ' },
      { key: 'b', label: '(ខ) គ្រូដឹកនាំសិស្សធ្វើកិច្ចការគម្រោង' },
      { key: 'c', label: '(គ) គ្រូដឹកនាំសិស្សសន្សំប្រាក់ប្រចាំថ្ងៃ' },
      { key: 'd', label: '(ឃ) គ្រូដឹកនាំសិស្សកំណត់ឧប្បនិស្ស័យឧត្តមសិក្សា' },
    ],
  },
  {
    id: 't5',
    num: 5,
    title: 'ការប្រជុំបច្ចេកទេស និងថ្នាក់និទស្សន៍',
    fields: [
      { key: 'a', label: '(ក) ចំនួនគ្រូប្រជុំបច្ចេកទេស' },
      { key: 'b', label: '(ខ) ចំនួនគ្រូធ្វើថ្នាក់និទស្សន៍' },
    ],
  },
];

const EIGHT_SECTORS = [
  { id: 'sec1', num: 1, name: 'ផ្នែកវិន័យ សណ្តាប់ធ្នាប់ និងចលនាកុមារបីល្អ' },
  { id: 'sec2', num: 2, name: 'ផ្នែកសិក្សា និងបណ្ណាល័យ' },
  { id: 'sec3', num: 3, name: 'ផ្នែកសង្គ្រោះ និងជួយសង្គម' },
  { id: 'sec4', num: 4, name: 'ផ្នែករដ្ឋបាល និងហិរញ្ញវត្ថុ' },
  { id: 'sec5', num: 5, name: 'ផ្នែកផ្សព្វផ្សាយ' },
  { id: 'sec6', num: 6, name: 'ផ្នែកសិល្បៈ កីឡា និងវប្បធម៌' },
  { id: 'sec7', num: 7, name: 'ផ្នែកសុខភាព អនាម័យ បរិស្ថាន និងបំណិនជីវិត' },
  { id: 'sec8', num: 8, name: 'ផ្នែកក្លឹបសិក្សាតាមផ្ទះ ភូមិ និងសហគមន៍' },
] as const;

interface CouncilBranch {
  branchNum: number;
  leader: string;
  deputy: string;
  members: string[];
  indoorZone: string;
  outdoorZone: string;
}

interface CouncilClass {
  id: string;
  grade: number;
  section: string;
  name: string;
  teacherName: string;
  candidates: Array<{ name: string; votes: number }>;
  president: string;
  vp1: string;
  vp2: string;
  branches: CouncilBranch[];
  agreement: {
    studentToTeacher: string[];
    studentToStudent: string[];
    teacherToStudent: string[];
  };
}

interface CouncilFocalPoint {
  id: string;
  name: string;
  councilRole: string;
  phone: string;
  localRole: string;
  note: string;
}

interface CouncilStudentPlan {
  id: string;
  studentName: string;
  className: string;
  month: string;
  subject: string;
  prevScore: string;
  targetScore: string;
  activity: string;
  helper: string;
  hygieneClean: boolean;
  hygieneHandwash: boolean;
  safetyNoBullying: boolean;
  safetyTeacherSupport: boolean;
}

interface CouncilState {
  settings: {
    department: string;
    schoolName: string;
    academicYear: string;
    principalName: string;
    location: string;
    cluster?: string;
  };
  classes: CouncilClass[];
  data155: Record<string, Record<string, Record<string, any>>>;
  sectorEvaluations: Record<string, Record<string, { rating: '' | 'satisfied' | 'normal' | 'unsatisfied'; note: string }>>;
  focalPoints: CouncilFocalPoint[];
  studentPlans: CouncilStudentPlan[];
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

function parseGradeAndSection(className: string): { grade: number; section: string } {
  const kh = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  let norm = String(className || '').trim();
  kh.forEach((k, i) => {
    norm = norm.split(k).join(String(i));
  });
  const m = norm.match(/^(\d+)\s*(.*)$/);
  if (m) {
    return {
      grade: Math.max(1, Math.min(12, parseInt(m[1], 10) || 7)),
      section: (m[2] || '').trim() || 'ក',
    };
  }
  return { grade: 7, section: norm || 'ក' };
}

function createEmptyClassObject(
  id: string,
  grade: number,
  section: string,
  teacherName: string,
  displayName?: string
): CouncilClass {
  const defaultBranches: CouncilBranch[] = Array.from({ length: 6 }, (_, i) => ({
    branchNum: i + 1,
    leader: '',
    deputy: '',
    members: ['', '', '', '', '', ''],
    indoorZone: `បោសសម្អាតក្ដារខៀន តុគ្រូ និងបន្ទប់រៀន (ជួរទី${toKhmerNum(i + 1)})`,
    outdoorZone: `សម្អាតទីធ្លាមុខអគារ និងស្រោចផ្កាសួនច្បារតំបន់ទី${toKhmerNum(i + 1)}`,
  }));

  return {
    id,
    grade: Number(grade),
    section,
    name: displayName || `${toKhmerNum(grade)}${section}`,
    teacherName: teacherName || 'លោកគ្រូ / អ្នកគ្រូបន្ទុកថ្នាក់',
    candidates: Array.from({ length: 9 }, () => ({ name: '', votes: 0 })),
    president: '',
    vp1: '',
    vp2: '',
    branches: defaultBranches,
    agreement: {
      studentToTeacher: [
        'សូមគ្រូជួយពន្យល់មេរៀនយឺតៗ និងលើកទឹកចិត្តសិស្សឱ្យសួរសំណួរ',
        'សូមគ្រូផ្ដល់ព័ត៌មានត្រឡប់ និងកែលម្អកិច្ចការសិស្សឱ្យបានទៀងទាត់',
      ],
      studentToStudent: [
        'គោរពគ្នាទៅវិញទៅមក មិនប្រើពាក្យសម្ដីអសុរោះ ឬអំពើហិង្សា',
        'ជួយណែនាំ និងចែករំលែកមេរៀនដល់មិត្តរួមថ្នាក់ដែលរៀនយឺត',
      ],
      teacherToStudent: [
        'មករៀនឱ្យបានទៀងទាត់ មុនម៉ោងគោរពទង់ជាតិ និងស្លៀកពាក់ឯកសណ្ឋានត្រឹមត្រូវ',
        'យកចិត្តទុកដាក់ស្ដាប់ការពន្យល់ និងធ្វើកិច្ចការផ្ទះឱ្យបានគ្រប់មុខវិជ្ជា',
      ],
    },
  };
}

function buildInitialCouncilState(
  orgInfo: OrgInfo,
  academicYear: string,
  homeroomClasses: string[],
  teacherName: string
): CouncilState {
  const initialClasses: CouncilClass[] =
    homeroomClasses.length > 0
      ? homeroomClasses.map((clsName, idx) => {
          const parsed = parseGradeAndSection(clsName);
          return createEmptyClassObject(
            `cls_${normalizeClassCode(clsName) || idx}`,
            parsed.grade,
            parsed.section,
            teacherName,
            clsName
          );
        })
      : [
          createEmptyClassObject('cls_7a', 7, 'ក', teacherName, '៧ក'),
          createEmptyClassObject('cls_9a', 9, 'ក', teacherName, '៩ក'),
          createEmptyClassObject('cls_12a', 12, 'ក', teacherName, '១២ក'),
        ];

  return {
    settings: {
      department: `មន្ទីរអប់រំ យុវជន និងកីឡា${orgInfo.province || ''}`,
      schoolName: orgInfo.orgName || 'វិទ្យាល័យ',
      academicYear: toKhmerNum(academicYear || '2025-2026'),
      principalName: 'នាយកសាលា',
      location: orgInfo.district || orgInfo.province || '',
      cluster: '',
    },
    classes: initialClasses,
    data155: {},
    sectorEvaluations: {},
    focalPoints: [
      {
        id: 'fp_1',
        name: 'នាយកសាលា',
        councilRole: 'អនុប្រធានទី១',
        phone: '',
        localRole: 'នាយកសាលារៀន',
        note: 'ទទួលបន្ទុកសុវត្ថិភាពក្នុងសាលា',
      },
      {
        id: 'fp_2',
        name: teacherName || 'គ្រូបន្ទុកថ្នាក់',
        councilRole: 'គ្រូបង្គោលប្រឹក្សាយោបល់',
        phone: '',
        localRole: 'តំណាងគ្រូបង្រៀន',
        note: 'ស្ដាប់ និងផ្ដល់ប្រឹក្សាផ្លូវចិត្តសិស្ស',
      },
    ],
    studentPlans: [],
  };
}

function getCouncilBadge(grade: number): { label: string; isYouth: boolean } {
  if (grade >= 10) {
    return { label: 'ក្រុមប្រឹក្សាយុវជនកម្ពុជា (ថ្នាក់ទី ១០-១២)', isYouth: true };
  }
  return { label: 'ក្រុមប្រឹក្សាកុមារកម្ពុជា (ថ្នាក់ទី ៧-៩)', isYouth: false };
}

function printHtmlViaIframe(title: string, bodyHtml: string) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="km">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
  <link href="https://fonts.googleapis.com/css2?family=Moul&family=Siemreap&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: 'Khmer OS Siemreap', 'Siemreap', serif; font-size: 11px; line-height: 1.55; color: #0f172a; margin: 0; padding: 0; }
    .moul { font-family: 'Khmer OS Muol Light', 'Khmer OS Moul Light', 'Moul', serif; font-weight: normal; }
    .print-table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    .print-table th, .print-table td { border: 1px solid #1e293b; padding: 4px 6px; text-align: left; vertical-align: top; }
    .print-table th { background: #e2e8f0; font-weight: 700; }
    .center { text-align: center !important; }
    .header-grid { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px; }
    .sig-row { display: flex; justify-content: space-between; margin-top: 22px; page-break-inside: avoid; }
    .sig-box { width: 45%; text-align: center; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1500);
  }, 400);
}

interface HomeroomStudentCouncilSectionProps {
  user: UserSession;
  orgInfo: OrgInfo;
  academicYear: string;
  students: StudentRecord[];
  classes: string[];
  selectedClass: string;
}

type CouncilModule = 'dashboard' | 'election' | 'data155' | 'reports' | 'sectors' | 'protection';

export const HomeroomStudentCouncilSection: React.FC<HomeroomStudentCouncilSectionProps> = ({
  user,
  orgInfo,
  academicYear,
  students,
  classes: homeroomClasses,
  selectedClass,
}) => {
  const { notify, confirmAction } = useUi();

  const [state, setState] = useState<CouncilState>(() =>
    buildInitialCouncilState(orgInfo, academicYear, homeroomClasses, user.nameKh)
  );
  const [loadedFromServer, setLoadedFromServer] = useState(false);
  const [saveBadge, setSaveBadge] = useState<'idle' | 'saving' | 'saved'>('saved');

  // Navigation & Filters
  const [activeModule, setActiveModule] = useState<CouncilModule>('dashboard');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [electionTab, setElectionTab] = useState<'voting' | 'structure' | 'cleaning'>('voting');
  const [structureViewMode, setStructureViewMode] = useState<'diagram' | 'edit'>('diagram');
  const [selectedMonth, setSelectedMonth] = useState<string>('មករា');
  const [data155Category, setData155Category] = useState<'student' | 'teacher'>('student');
  const [reportTab, setReportTab] = useState<'class' | 'grade' | 'school'>('class');
  const [reportGrade, setReportGrade] = useState<number>(7);
  const [protectionTab, setProtectionTab] = useState<'focal' | 'plans'>('focal');

  // Modals & local inputs
  const [addClassOpen, setAddClassOpen] = useState(false);
  const [newClassGrade, setNewClassGrade] = useState(7);
  const [newClassSection, setNewClassSection] = useState('ក');
  const [newClassTeacher, setNewClassTeacher] = useState(user.nameKh || '');

  const [focalModalOpen, setFocalModalOpen] = useState(false);
  const [editingFocalId, setEditingFocalId] = useState<string | null>(null);
  const [focalDraft, setFocalDraft] = useState({ name: '', councilRole: '', phone: '', localRole: '', note: '' });

  const [agrInputs, setAgrInputs] = useState({
    studentToTeacher: '',
    studentToStudent: '',
    teacherToStudent: '',
  });

  const [planDraft, setPlanDraft] = useState({
    studentName: '',
    className: '',
    month: 'មករា',
    subject: '',
    prevScore: '',
    targetScore: '',
    activity: '',
    helper: '',
    hygieneClean: true,
    hygieneHandwash: true,
    safetyNoBullying: true,
    safetyTeacherSupport: true,
  });

  const saveTimerRef = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const structureChartRef = useRef<HTMLDivElement | null>(null);

  // Merge homeroom classes into state so teacher's real classes are always selectable
  const ensureHomeroomClasses = useCallback(
    (raw: CouncilState): CouncilState => {
      const existingList = Array.isArray(raw.classes) ? [...raw.classes] : [];
      const existingNorms = new Set(existingList.map((c) => normalizeClassCode(c.name)));
      for (const clsName of homeroomClasses) {
        const norm = normalizeClassCode(clsName);
        if (!norm || existingNorms.has(norm)) continue;
        const parsed = parseGradeAndSection(clsName);
        existingList.push(
          createEmptyClassObject(`cls_${norm}`, parsed.grade, parsed.section, user.nameKh, clsName)
        );
        existingNorms.add(norm);
      }
      return {
        ...raw,
        classes: existingList,
      };
    },
    [homeroomClasses, user.nameKh]
  );

  // Initial load from server (fallback to localStorage)
  useEffect(() => {
    let active = true;
    const load = async () => {
      let localParsed: CouncilState | null = null;
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) localParsed = JSON.parse(raw);
      } catch {
        // ignore bad JSON
      }

      try {
        const res = await apiGet<{ success: boolean; data?: CouncilState | null }>('/api/student-council');
        if (!active) return;
        if (res.success && res.data && Array.isArray(res.data.classes)) {
          const merged = ensureHomeroomClasses(res.data);
          setState(merged);
          try {
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(merged));
          } catch {
            // ignore
          }
          setLoadedFromServer(true);
          return;
        }
      } catch {
        // fallback below
      }

      if (!active) return;
      if (localParsed && Array.isArray(localParsed.classes)) {
        setState(ensureHomeroomClasses(localParsed));
      } else {
        setState(buildInitialCouncilState(orgInfo, academicYear, homeroomClasses, user.nameKh));
      }
      setLoadedFromServer(true);
    };
    void load();
    return () => {
      active = false;
    };
  }, [academicYear, ensureHomeroomClasses, homeroomClasses, orgInfo, user.nameKh]);

  // Keep selectedClassId valid & synced with parent selectedClass when changed
  useEffect(() => {
    if (state.classes.length === 0) return;
    if (selectedClass && selectedClass !== 'ALL') {
      const norm = normalizeClassCode(selectedClass);
      const found = state.classes.find((c) => normalizeClassCode(c.name) === norm);
      if (found) {
        setSelectedClassId(found.id);
        return;
      }
    }
    if (!selectedClassId || !state.classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId(state.classes[0].id);
    }
  }, [state.classes, selectedClass, selectedClassId]);

  const persistCouncil = useCallback(
    async (nextState: CouncilState, showToast = false) => {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        // ignore storage quota
      }
      try {
        const res = await apiPost<{ success: boolean; message?: string }>('/api/student-council/save', {
          data: nextState,
          updatedBy: user.nameKh,
        });
        if (res.success) {
          setSaveBadge('saved');
          if (showToast) notify(res.message || 'បានរក្សាទុកទិន្នន័យក្រុមប្រឹក្សាសិស្សជោគជ័យ!', 'success');
        }
      } catch {
        setSaveBadge('saved');
        if (showToast) notify('បានរក្សាទុកក្នុងឧបករណ៍!', 'warning');
      }
    },
    [notify, user.nameKh]
  );

  const updateState = useCallback(
    (updater: (prev: CouncilState) => CouncilState, immediate = false) => {
      setState((prev) => {
        const next = updater(prev);
        setSaveBadge('saving');
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        if (immediate) {
          void persistCouncil(next, true);
        } else {
          saveTimerRef.current = window.setTimeout(() => {
            void persistCouncil(next, false);
          }, 550);
        }
        return next;
      });
    },
    [persistCouncil]
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const currentClass = useMemo(
    () => state.classes.find((c) => c.id === selectedClassId) || state.classes[0] || null,
    [state.classes, selectedClassId]
  );

  const classStudentNames = useMemo(() => {
    if (!currentClass) return [];
    const norm = normalizeClassCode(currentClass.name);
    return students
      .filter((s) => normalizeClassCode(s.className) === norm)
      .map((s) => s.studentName)
      .sort((a, b) => a.localeCompare(b, 'km'));
  }, [currentClass, students]);

  // Helper to read/write 15+5 metrics
  const getMetricValue = useCallback(
    (classId: string, month: string, tableId: string, fieldKey: string): number => {
      const v = state.data155?.[`${classId}__${month}`]?.[tableId]?.[fieldKey];
      return v === '' || v === undefined || v === null ? 0 : Number(v) || 0;
    },
    [state.data155]
  );

  const get155RawEntry = (classId: string, month: string, tableId: string) => {
    return state.data155?.[`${classId}__${month}`]?.[tableId] || { team: ['', '', ''] };
  };

  const getClassCompletionCount = useCallback(
    (classId: string, month: string) => {
      const rec = state.data155?.[`${classId}__${month}`] || {};
      const allDefs = [...STUDENT_TABLES_15, ...TEACHER_TABLES_5];
      let filled = 0;
      for (const tbl of allDefs) {
        const entry = rec[tbl.id];
        if (entry && tbl.fields.some((f) => entry[f.key] !== '' && entry[f.key] !== undefined)) {
          filled++;
        }
      }
      return filled;
    },
    [state.data155]
  );

  // Dashboard metrics
  const dashboardStats = useMemo(() => {
    const totalClasses = state.classes.length;
    const totalCouncilMembers = totalClasses * 3;
    const completedTotal = state.classes.reduce(
      (sum, c) => sum + getClassCompletionCount(c.id, selectedMonth),
      0
    );
    const maxTables = Math.max(1, totalClasses * 20);
    const pct = Math.round((completedTotal / maxTables) * 100);
    const monthSectors = state.sectorEvaluations?.[selectedMonth] || {};
    let sat = 0;
    let norm = 0;
    let unsat = 0;
    EIGHT_SECTORS.forEach((s) => {
      const r = monthSectors[s.id]?.rating;
      if (r === 'satisfied') sat++;
      else if (r === 'normal') norm++;
      else if (r === 'unsatisfied') unsat++;
    });
    return { totalClasses, totalCouncilMembers, completedTotal, pct, sat, norm, unsat };
  }, [getClassCompletionCount, selectedMonth, state.classes, state.sectorEvaluations]);

  // Actions: Election auto-rank
  const handleAutoRankElection = () => {
    if (!currentClass) return;
    const ranked = [...currentClass.candidates]
      .filter((c) => c.name.trim().length > 0)
      .sort((a, b) => (Number(b.votes) || 0) - (Number(a.votes) || 0));

    if (ranked.length === 0) {
      notify('សូមបញ្ចូលឈ្មោះបេក្ខជន និងសំឡេងឆ្នោតជាមុនសិន!', 'warning');
      return;
    }

    updateState((prev) => ({
      ...prev,
      classes: prev.classes.map((c) => {
        if (c.id !== currentClass.id) return c;
        const nextBranches = c.branches.map((b, i) => ({
          ...b,
          leader: ranked[3 + i]?.name || b.leader,
        }));
        return {
          ...c,
          president: ranked[0]?.name || c.president,
          vp1: ranked[1]?.name || c.vp1,
          vp2: ranked[2]?.name || c.vp2,
          branches: nextBranches,
        };
      }),
    }));
    notify('បានតម្រៀបលទ្ធផលបោះឆ្នោតជ្រើសរើសប្រធាន អនុប្រធាន និងប្រធានអនុសាខាទាំង ៦ ស្វ័យប្រវត្តិ!', 'success');
  };

  // Actions: Add Class
  const handleAddClass = (e: React.FormEvent) => {
    e.preventDefault();
    const sec = newClassSection.trim() || 'ក';
    const name = `${toKhmerNum(newClassGrade)}${sec}`;
    const newId = `cls_${newClassGrade}_${Date.now()}`;
    const obj = createEmptyClassObject(newId, newClassGrade, sec, newClassTeacher.trim() || user.nameKh, name);
    updateState((prev) => ({
      ...prev,
      classes: [...prev.classes, obj],
    }));
    setSelectedClassId(newId);
    setAddClassOpen(false);
    notify(`បានបន្ថែមថ្នាក់ទី ${name} ជោគជ័យ!`, 'success');
  };

  // Actions: JSON Export / Import / Reset
  const handleExportBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `moeys_student_council_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('បានទាញយកឯកសារបម្រុងទុក JSON រួចរាល់!', 'success');
    void confirmClearModuleAfterExport({
      moduleKey: 'student_council',
      moduleLabel: 'ក្រុមប្រឹក្សាសិស្ស (១៥+៥)',
      user,
      auth: { isAdmin: user.isAdmin, canManage: true },
      confirmAction,
      notify,
      onCleared: () => {
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        try {
          localStorage.removeItem(LOCAL_STORAGE_KEY);
        } catch {
          // ignore
        }
        setState(buildInitialCouncilState(orgInfo, academicYear, homeroomClasses, user.nameKh));
        setSaveBadge('saved');
      },
    });
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (!parsed || !Array.isArray(parsed.classes)) {
          notify('ទម្រង់ឯកសារ JSON មិនត្រឹមត្រូវទេ!', 'error');
          return;
        }
        const confirmed = await confirmReplaceOnImport(confirmAction, 'ក្រុមប្រឹក្សាសិស្ស (១៥+៥)');
        if (!confirmed) return;
        updateState(() => ensureHomeroomClasses(parsed), true);
        notify('បាននាំចូលទិន្នន័យក្រុមប្រឹក្សាសិស្សជោគជ័យ!', 'success');
      } catch {
        notify('មិនអាចអានឯកសារ JSON បានទេ!', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetDefaults = async () => {
    const ok = await confirmAction(
      'តើអ្នកពិតជាចង់កំណត់ទិន្នន័យក្រុមប្រឹក្សាសិស្សឡើងវិញតាមថ្នាក់បច្ចុប្បន្នមែនទេ?',
      'កំណត់ទិន្នន័យឡើងវិញ',
      true
    );
    if (!ok) return;
    const fresh = buildInitialCouncilState(orgInfo, academicYear, homeroomClasses, user.nameKh);
    updateState(() => fresh, true);
    notify('បានកំណត់ទិន្នន័យឡើងវិញរួចរាល់!', 'info');
  };

  // Official A4 Print Header Builder
  const buildOfficialHeaderHtml = (title: string, subtitle = '') => `
    <div class="header-grid">
      <div style="font-size:11px;line-height:1.5;">
        <div>${escapeHtml(state.settings.department)}</div>
        <div style="font-weight:700;">${escapeHtml(state.settings.schoolName)}</div>
        <div>ឆ្នាំសិក្សា ${escapeHtml(state.settings.academicYear)}</div>
      </div>
      <div style="text-align:center;">
        <div class="moul" style="font-size:13px;">ព្រះរាជាណាចក្រកម្ពុជា</div>
        <div style="font-weight:700;font-size:11px;">ជាតិ សាសនា ព្រះមហាក្សត្រ</div>
      </div>
    </div>
    <div style="text-align:center;margin:10px 0 12px 0;">
      <div class="moul" style="font-size:14px;">${escapeHtml(title)}</div>
      ${subtitle ? `<div style="font-size:11px;font-weight:700;margin-top:3px;">${escapeHtml(subtitle)}</div>` : ''}
    </div>
  `;

  const buildOfficialSignatureHtml = (leftTitle: string, rightTitle: string, rightName = '') => `
    <div class="sig-row">
      <div class="sig-box">
        <div>បានឃើញ និងឯកភាព</div>
        <div style="font-weight:700;">${escapeHtml(leftTitle)}</div>
        <div style="margin-top:42px;font-weight:700;">${escapeHtml(state.settings.principalName)}</div>
      </div>
      <div class="sig-box">
        <div>${escapeHtml(state.settings.location || '')} ថ្ងៃទី......... ខែ............. ឆ្នាំ២០២.....</div>
        <div style="font-weight:700;">${escapeHtml(rightTitle)}</div>
        <div style="margin-top:42px;font-weight:700;">${escapeHtml(rightName)}</div>
      </div>
    </div>
  `;

  // Print Handlers
  const printStructureA4 = () => {
    if (!currentClass) return;
    printCouncilBranchStructureA4({
      classData: currentClass,
      settings: state.settings,
      orgInfo,
    });
  };

  const printCleaningA4 = () => {
    if (!currentClass) return;
    const body = `
      ${buildOfficialHeaderHtml(
        'តារាងវេនសម្អាតថ្នាក់រៀន និងបរិស្ថានសាលារៀន (ចន្ទ - សៅរ៍)',
        `ថ្នាក់ទី ${currentClass.name} • គ្រូបន្ទុកថ្នាក់៖ ${currentClass.teacherName}`
      )}
      <table class="print-table">
        <thead>
          <tr>
            <th class="center" style="width:12%;">ថ្ងៃប្រចាំសប្ដាហ៍</th>
            <th style="width:18%;">ក្រុមទទួលខុសត្រូវ</th>
            <th style="width:18%;">ប្រធាន / អនុប្រធាន</th>
            <th>តំបន់សម្អាតក្នុងថ្នាក់រៀន</th>
            <th>តំបន់សម្អាតក្រៅថ្នាក់ / បរិស្ថាន</th>
          </tr>
        </thead>
        <tbody>
          ${DAYS_MON_SAT.map((d) => {
            const b = currentClass.branches[d.idx];
            return `
              <tr>
                <td class="center" style="font-weight:700;">${d.day}</td>
                <td>${d.branch}</td>
                <td>${escapeHtml(b?.leader || '—')}<br/>${escapeHtml(b?.deputy || '')}</td>
                <td>${escapeHtml(b?.indoorZone || '')}</td>
                <td>${escapeHtml(b?.outdoorZone || '')}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
      ${buildOfficialSignatureHtml('នាយកសាលា', 'គ្រូបន្ទុកថ្នាក់', currentClass.teacherName)}
    `;
    printHtmlViaIframe(`តារាងវេនសម្អាតថ្នាក់ទី ${currentClass.name}`, body);
  };

  const printActiveReportA4 = () => {
    let columns: Array<{ label: string; getValue: (tid: string, fk: string) => number; isTotal?: boolean }> = [];
    let reportTitle = '';
    if (reportTab === 'class' && currentClass) {
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាលថ្នាក់រៀន ថ្នាក់ទី ${currentClass.name} ប្រចាំខែ${selectedMonth}`;
      columns = [
        {
          label: `ថ្នាក់ ${currentClass.name}`,
          getValue: (tid, fk) => getMetricValue(currentClass.id, selectedMonth, tid, fk),
        },
      ];
    } else if (reportTab === 'grade') {
      const gradeClasses = state.classes.filter((c) => c.grade === reportGrade);
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាល កម្រិតថ្នាក់ទី ${toKhmerNum(reportGrade)} ប្រចាំខែ${selectedMonth}`;
      columns = gradeClasses.map((c) => ({
        label: c.name,
        getValue: (tid, fk) => getMetricValue(c.id, selectedMonth, tid, fk),
      }));
      columns.push({
        label: 'សរុប',
        isTotal: true,
        getValue: (tid, fk) =>
          gradeClasses.reduce((s, c) => s + getMetricValue(c.id, selectedMonth, tid, fk), 0),
      });
    } else {
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាលថ្នាក់ កម្រិតសាលារៀន ប្រចាំខែ${selectedMonth}`;
      columns = [7, 8, 9, 10, 11, 12].map((g) => {
        const gClasses = state.classes.filter((c) => c.grade === g);
        return {
          label: `ទី${toKhmerNum(g)}`,
          getValue: (tid, fk) =>
            gClasses.reduce((s, c) => s + getMetricValue(c.id, selectedMonth, tid, fk), 0),
        };
      });
      columns.push({
        label: 'សរុប',
        isTotal: true,
        getValue: (tid, fk) =>
          state.classes.reduce((s, c) => s + getMetricValue(c.id, selectedMonth, tid, fk), 0),
      });
    }

    const renderPrintRows = (list: TableDef[]) =>
      list
        .map(
          (tbl) => `
        <tr style="background:#f1f5f9;">
          <td colspan="${columns.length + 1}" style="font-weight:700;">${toKhmerNum(tbl.num)}. ${escapeHtml(tbl.title)}</td>
        </tr>
        ${tbl.fields
          .map(
            (f) => `
          <tr>
            <td style="padding-left:14px;">${escapeHtml(f.label)}</td>
            ${columns
              .map(
                (col) =>
                  `<td class="center" style="${col.isTotal ? 'font-weight:700;background:#ecfdf5;' : ''}">${toKhmerNum(
                    col.getValue(tbl.id, f.key)
                  )}</td>`
              )
              .join('')}
          </tr>`
          )
          .join('')}
      `
        )
        .join('');

    const body = `
      ${buildOfficialHeaderHtml(reportTitle, 'រួមមានតារាងសិស្ស ១៥ តារាង និងតារាងគ្រូបង្រៀន ៥ តារាង')}
      <table class="print-table">
        <thead>
          <tr>
            <th>ផ្នែកទី១៖ បញ្ជីកិច្ចការសិស្សានុសិស្ស (១៥ តារាង)</th>
            ${columns.map((c) => `<th class="center">${escapeHtml(c.label)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>${renderPrintRows(STUDENT_TABLES_15)}</tbody>
      </table>
      <table class="print-table" style="margin-top:10px;">
        <thead>
          <tr>
            <th>ផ្នែកទី២៖ បញ្ជីកិច្ចការគ្រូបង្រៀន (៥ តារាង)</th>
            ${columns.map((c) => `<th class="center">${escapeHtml(c.label)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>${renderPrintRows(TEACHER_TABLES_5)}</tbody>
      </table>
      ${buildOfficialSignatureHtml('នាយកសាលា', 'អ្នកធ្វើរបាយការណ៍', user.nameKh)}
    `;
    printHtmlViaIframe(reportTitle, body);
  };

  const printSectorsA4 = () => {
    const monthEval = state.sectorEvaluations?.[selectedMonth] || {};
    const ratingText = (r: string) =>
      r === 'satisfied' ? 'ពេញចិត្ត' : r === 'normal' ? 'ធម្មតា' : r === 'unsatisfied' ? 'មិនពេញចិត្ត' : '—';
    const body = `
      ${buildOfficialHeaderHtml(
        'ឧបករណ៍វាយតម្លៃការងារសកម្មភាពសាលារៀនទាំង ៨ ផ្នែក (ឧបសម្ព័ន្ធទី៧)',
        `ប្រចាំខែ${selectedMonth}`
      )}
      <table class="print-table">
        <thead>
          <tr>
            <th class="center" style="width:8%;">ល.រ</th>
            <th style="width:42%;">ផ្នែកសកម្មភាពសាលារៀន</th>
            <th class="center" style="width:16%;">ការវាយតម្លៃ</th>
            <th>កំណត់សម្គាល់ / លទ្ធផលជាក់ស្ដែង</th>
          </tr>
        </thead>
        <tbody>
          ${EIGHT_SECTORS.map((sec) => {
            const cur = monthEval[sec.id] || { rating: '', note: '' };
            return `
              <tr>
                <td class="center">${toKhmerNum(sec.num)}</td>
                <td style="font-weight:700;">${escapeHtml(sec.name)}</td>
                <td class="center" style="font-weight:700;">${ratingText(cur.rating)}</td>
                <td>${escapeHtml(cur.note || '')}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
      ${buildOfficialSignatureHtml('នាយកសាលា', 'តំណាងក្រុមប្រឹក្សាសិស្ស', user.nameKh)}
    `;
    printHtmlViaIframe(`វាយតម្លៃសកម្មភាព ៨ ផ្នែក ខែ${selectedMonth}`, body);
  };

  const printAgreementA4 = () => {
    if (!currentClass) return;
    const renderList = (items: string[]) =>
      items.map((t, i) => `<div>${toKhmerNum(i + 1)}. ${escapeHtml(t)}</div>`).join('') || '—';
    const body = `
      ${buildOfficialHeaderHtml(
        'គោលការណ៍ឯកភាពរវាងគ្រូ និងសិស្សក្នុងថ្នាក់រៀន (ឧបសម្ព័ន្ធទី៦)',
        `ថ្នាក់ទី ${currentClass.name} • គ្រូបន្ទុកថ្នាក់៖ ${currentClass.teacherName}`
      )}
      <table class="print-table">
        <thead>
          <tr>
            <th style="width:33%;">១. សំណូមពរសិស្សទៅកាន់គ្រូបង្រៀន</th>
            <th style="width:33%;">២. សំណូមពរសិស្សទៅកាន់សិស្សរួមថ្នាក់</th>
            <th style="width:34%;">៣. សំណូមពរគ្រូបង្រៀនទៅកាន់សិស្ស</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>${renderList(currentClass.agreement.studentToTeacher)}</td>
            <td>${renderList(currentClass.agreement.studentToStudent)}</td>
            <td>${renderList(currentClass.agreement.teacherToStudent)}</td>
          </tr>
        </tbody>
      </table>
      ${buildOfficialSignatureHtml('តំណាងសិស្ស (ប្រធានថ្នាក់)', 'គ្រូបន្ទុកថ្នាក់', currentClass.teacherName)}
    `;
    printHtmlViaIframe(`គោលការណ៍ឯកភាពថ្នាក់ទី ${currentClass.name}`, body);
  };

  const printFocalPosterA4 = () => {
    const body = `
      ${buildOfficialHeaderHtml(
        'តារាងយន្តការប្រព័ន្ធរាយការណ៍ និងផ្ដល់សេវាដល់កុមារជួបការលំបាក និងរងគ្រោះ',
        'ឧបសម្ព័ន្ធទី៥ — សម្រាប់បិទផ្សាយនៅតាមថ្នាក់រៀន និងសហគមន៍'
      )}
      <table class="print-table">
        <thead>
          <tr>
            <th class="center" style="width:7%;">ល.រ</th>
            <th style="width:20%;">ឈ្មោះ</th>
            <th style="width:22%;">តួនាទីក្នុងប្រព័ន្ធរាយការណ៍</th>
            <th style="width:16%;">លេខទូរស័ព្ទ</th>
            <th style="width:18%;">តួនាទីក្នុងមូលដ្ឋាន</th>
            <th>ផ្សេងៗ</th>
          </tr>
        </thead>
        <tbody>
          ${state.focalPoints
            .map(
              (fp, i) => `
            <tr>
              <td class="center">${toKhmerNum(i + 1)}</td>
              <td style="font-weight:700;">${escapeHtml(fp.name)}</td>
              <td>${escapeHtml(fp.councilRole)}</td>
              <td style="font-weight:700;">${escapeHtml(fp.phone)}</td>
              <td>${escapeHtml(fp.localRole)}</td>
              <td>${escapeHtml(fp.note || '-')}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
      ${buildOfficialSignatureHtml('នាយកសាលា', 'អ្នករៀបចំ', user.nameKh)}
    `;
    printHtmlViaIframe('ផ្ទាំងប្រកាសប្រព័ន្ធរាយការណ៍កុមារ (ឧបសម្ព័ន្ធទី៥)', body);
  };

  // Report columns computed for React rendering
  const reportData = useMemo(() => {
    let columns: Array<{ label: string; getValue: (tid: string, fk: string) => number; isTotal?: boolean }> = [];
    let reportTitle = '';
    if (reportTab === 'class' && currentClass) {
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាលថ្នាក់រៀន ថ្នាក់ទី ${currentClass.name} ប្រចាំខែ${selectedMonth}`;
      columns = [
        {
          label: `ទិន្នន័យថ្នាក់ ${currentClass.name}`,
          getValue: (tid, fk) => getMetricValue(currentClass.id, selectedMonth, tid, fk),
        },
      ];
    } else if (reportTab === 'grade') {
      const gradeClasses = state.classes.filter((c) => c.grade === reportGrade);
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាល កម្រិតថ្នាក់ទី ${toKhmerNum(reportGrade)} ប្រចាំខែ${selectedMonth}`;
      columns = gradeClasses.map((c) => ({
        label: c.name,
        getValue: (tid, fk) => getMetricValue(c.id, selectedMonth, tid, fk),
      }));
      columns.push({
        label: 'សរុប',
        isTotal: true,
        getValue: (tid, fk) =>
          gradeClasses.reduce((sum, c) => sum + getMetricValue(c.id, selectedMonth, tid, fk), 0),
      });
    } else {
      reportTitle = `តារាងសរុបទិន្នន័យរដ្ឋបាលថ្នាក់ កម្រិតសាលារៀន ប្រចាំខែ${selectedMonth}`;
      columns = [7, 8, 9, 10, 11, 12].map((g) => {
        const gClasses = state.classes.filter((c) => c.grade === g);
        return {
          label: `ទី${toKhmerNum(g)}`,
          getValue: (tid, fk) =>
            gClasses.reduce((sum, c) => sum + getMetricValue(c.id, selectedMonth, tid, fk), 0),
        };
      });
      columns.push({
        label: 'សរុប',
        isTotal: true,
        getValue: (tid, fk) =>
          state.classes.reduce((sum, c) => sum + getMetricValue(c.id, selectedMonth, tid, fk), 0),
      });
    }
    return { columns, reportTitle };
  }, [currentClass, getMetricValue, reportGrade, reportTab, selectedMonth, state.classes]);

  const activeTables155 = data155Category === 'student' ? STUDENT_TABLES_15 : TEACHER_TABLES_5;

  return (
    <div className="space-y-4">
      {/* Shared datalist of real students in active class */}
      <datalist id="council-class-students-list">
        {classStudentNames.map((nm) => (
          <option key={nm} value={nm} />
        ))}
      </datalist>

      {/* Top MoEYS Student Council Banner + 6 Module Navigation */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base truncate">
                ប្រព័ន្ធគ្រប់គ្រងក្រុមប្រឹក្សាសិស្ស (១៥+៥) | MoEYS
              </h3>
              <p className="text-[11px] text-emerald-300 truncate">
                {state.settings.schoolName} · ឆ្នាំសិក្សា {state.settings.academicYear}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 text-emerald-300 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {!loadedFromServer
                  ? 'កំពុងផ្ទុក...'
                  : saveBadge === 'saving'
                  ? 'កំពុងរក្សាទុក...'
                  : 'រក្សាទុកស្វ័យប្រវត្តិ'}
              </span>
            </span>
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">JSON</span>
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">នាំចូល</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json"
              onChange={handleImportBackup}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => void handleResetDefaults()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-600 text-slate-200 hover:text-white font-bold"
              title="កំណត់ទិន្នន័យឡើងវិញ"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 6 Module Tabs */}
        <div className="p-2 bg-slate-50 border-t border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'dashboard', label: '១. ផ្ទាំងគ្រប់គ្រង', icon: BarChart3 },
              { id: 'election', label: '២. បោះឆ្នោត & រចនាសម្ព័ន្ធ', icon: Users },
              { id: 'data155', label: '៣. តារាងទិន្នន័យ (១៥+៥)', icon: ClipboardList },
              { id: 'reports', label: '៤. របាយការណ៍បូកសរុប', icon: FileText },
              { id: 'sectors', label: '៥. សកម្មភាព ៨ ផ្នែក & បទបញ្ជា', icon: ListChecks },
              { id: 'protection', label: '៦. រាយការណ៍ & ស្វ័យវាយតម្លៃ', icon: ShieldCheck },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setActiveModule(m.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* MODULE 1: DASHBOARD                                               */}
      {/* ================================================================= */}
      {activeModule === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">ចំនួនថ្នាក់រៀនសរុប</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {toKhmerNum(dashboardStats.totalClasses)} ថ្នាក់
              </div>
              <div className="text-[11px] text-emerald-700 mt-1">
                តំណាងប្រធាន/អនុប្រធាន {toKhmerNum(dashboardStats.totalCouncilMembers)} នាក់
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">អត្រាបំពេញទិន្នន័យ (១៥+៥) ខែ{selectedMonth}</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {toKhmerNum(dashboardStats.pct)}%
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                បានបំពេញ {toKhmerNum(dashboardStats.completedTotal)} /{' '}
                {toKhmerNum(dashboardStats.totalClasses * 20)} តារាង
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">ការវាយតម្លៃ ៨ ផ្នែក (ខែ{selectedMonth})</div>
              <div className="text-lg font-extrabold text-slate-900 mt-1 flex items-center gap-2">
                <span className="text-emerald-700">ពេញចិត្ត {toKhmerNum(dashboardStats.sat)}</span>
                <span className="text-amber-600">ធម្មតា {toKhmerNum(dashboardStats.norm)}</span>
              </div>
              <div className="text-[11px] text-rose-600 mt-1">
                មិនពេញចិត្ត៖ {toKhmerNum(dashboardStats.unsat)} ផ្នែក
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-slate-500">ប្រព័ន្ធរាយការណ៍ & ផែនការសិស្ស</div>
              <div className="text-2xl font-extrabold text-indigo-800 mt-1 tabular-nums">
                {toKhmerNum(state.focalPoints.length)} / {toKhmerNum(state.studentPlans.length)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                ជនបង្គោល {toKhmerNum(state.focalPoints.length)} · ផែនការសិស្ស{' '}
                {toKhmerNum(state.studentPlans.length)}
              </div>
            </div>
          </div>

          {/* Per-Class 15+5 Progress Bars */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    វឌ្ឍនភាពបំពេញទិន្នន័យ (១៥+៥) តាមថ្នាក់នីមួយៗ
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    ប្រៀបធៀបចំនួនតារាងដែលបានបញ្ចូល (អតិបរមា ២០ តារាង/ថ្នាក់)
                  </p>
                </div>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-emerald-700"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      ខែ{m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5">
                {state.classes.map((cls) => {
                  const filled = getClassCompletionCount(cls.id, selectedMonth);
                  const pct = Math.round((filled / 20) * 100);
                  return (
                    <div key={cls.id} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          ថ្នាក់ទី {cls.name}{' '}
                          <span className="text-[11px] font-normal text-slate-500">
                            ({cls.president || 'មិនទាន់មានប្រធាន'})
                          </span>
                        </span>
                        <span className="font-bold text-emerald-700 tabular-nums">
                          {toKhmerNum(filled)} / ២០ ({toKhmerNum(pct)}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* School Settings Card */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 text-xs">
              <h4 className="font-bold text-sm text-slate-900">
                ព័ត៌មានសាលារៀនសម្រាប់ក្បាលលិខិតបោះពុម្ព (A4)
              </h4>
              <div className="space-y-2.5">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">មន្ទីរអប់រំ យុវជន និងកីឡា</label>
                  <input
                    type="text"
                    value={state.settings.department}
                    onChange={(e) =>
                      updateState((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, department: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">ឈ្មោះសាលារៀន</label>
                  <input
                    type="text"
                    value={state.settings.schoolName}
                    onChange={(e) =>
                      updateState((prev) => ({
                        ...prev,
                        settings: { ...prev.settings, schoolName: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">ឆ្នាំសិក្សា</label>
                    <input
                      type="text"
                      value={state.settings.academicYear}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, academicYear: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">ទីតាំង</label>
                    <input
                      type="text"
                      value={state.settings.location}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, location: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">កម្រងសាលារៀន (បើមាន)</label>
                    <input
                      type="text"
                      placeholder="ឧ. កម្រង..."
                      value={state.settings.cluster || ''}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, cluster: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 mb-1">នាយកសាលា</label>
                    <input
                      type="text"
                      value={state.settings.principalName}
                      onChange={(e) =>
                        updateState((prev) => ({
                          ...prev,
                          settings: { ...prev.settings, principalName: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODULE 2: ELECTION, 6-BRANCH STRUCTURE & CLEANING ROSTER          */}
      {/* ================================================================= */}
      {activeModule === 'election' && currentClass && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-bold text-slate-700">ជ្រើសរើសថ្នាក់៖</label>
              <select
                value={currentClass.id}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-slate-900"
              >
                {state.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    ថ្នាក់ទី {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setAddClassOpen(true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>បន្ថែមថ្នាក់</span>
              </button>
              <span
                className={`px-2.5 py-1 rounded-lg font-bold ${
                  getCouncilBadge(currentClass.grade).isYouth
                    ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                }`}
              >
                {getCouncilBadge(currentClass.grade).label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'voting', label: 'ក. បោះឆ្នោត (៩ បេក្ខជន)' },
                  { id: 'structure', label: 'ខ. រចនាសម្ព័ន្ធ ៦ អនុសាខា' },
                  { id: 'cleaning', label: 'គ. វេនសម្អាត (ចន្ទ-សៅរ៍)' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setElectionTab(t.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold transition ${
                    electionTab === t.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* TAB A: 9-Candidate Voting */}
          {electionTab === 'voting' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    ការបោះឆ្នោតជ្រើសរើសប្រធាន អនុប្រធាន និងប្រធានអនុសាខា (៩ បេក្ខជន) — ថ្នាក់ទី {currentClass.name}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    លំដាប់ទី១=ប្រធាន · ទី២=អនុប្រធានទី១ · ទី៣=អនុប្រធានទី២ · ទី៤-៩=ប្រធានអនុសាខាទី១-៦
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAutoRankElection}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  <Trophy className="w-3.5 h-3.5" />
                  <span>តម្រៀបលទ្ធផលស្វ័យប្រវត្តិ</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                {currentClass.candidates.map((cand, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex items-center gap-2"
                  >
                    <span className="w-6 h-6 rounded-lg bg-slate-900 text-white font-bold flex items-center justify-center shrink-0">
                      {toKhmerNum(idx + 1)}
                    </span>
                    <input
                      type="text"
                      list="council-class-students-list"
                      placeholder={`ឈ្មោះបេក្ខជនទី ${toKhmerNum(idx + 1)}`}
                      value={cand.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateState((prev) => ({
                          ...prev,
                          classes: prev.classes.map((c) => {
                            if (c.id !== currentClass.id) return c;
                            const nextCands = [...c.candidates];
                            nextCands[idx] = { ...nextCands[idx], name: val };
                            return { ...c, candidates: nextCands };
                          }),
                        }));
                      }}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="សំឡេង"
                      value={cand.votes}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        updateState((prev) => ({
                          ...prev,
                          classes: prev.classes.map((c) => {
                            if (c.id !== currentClass.id) return c;
                            const nextCands = [...c.candidates];
                            nextCands[idx] = { ...nextCands[idx], votes: val };
                            return { ...c, candidates: nextCands };
                          }),
                        }));
                      }}
                      className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-bold"
                    />
                  </div>
                ))}
              </div>

              {/* Leadership Result Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
                {[
                  { key: 'president' as const, label: 'ប្រធានក្រុមប្រឹក្សាថ្នាក់', cls: 'border-emerald-300 bg-emerald-50/60' },
                  { key: 'vp1' as const, label: 'អនុប្រធានទី១', cls: 'border-sky-300 bg-sky-50/60' },
                  { key: 'vp2' as const, label: 'អនុប្រធានទី២', cls: 'border-indigo-300 bg-indigo-50/60' },
                ].map((role) => (
                  <div key={role.key} className={`p-3 rounded-xl border ${role.cls}`}>
                    <div className="font-bold text-slate-700 mb-1">{role.label}</div>
                    <input
                      type="text"
                      list="council-class-students-list"
                      value={currentClass[role.key]}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateState((prev) => ({
                          ...prev,
                          classes: prev.classes.map((c) =>
                            c.id === currentClass.id ? { ...c, [role.key]: val } : c
                          ),
                        }));
                      }}
                      placeholder="ឈ្មោះសិស្ស..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-900"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB B: 6-Branch Hierarchy */}
          {electionTab === 'structure' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    រចនាសម្ព័ន្ធក្រុមប្រឹក្សាសិស្សទាំង ៦ អនុសាខា — ថ្នាក់ទី {currentClass.name}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    ទីប្រឹក្សា ⇄ ប្រធាន → អនុប្រធានទី១ & ទី២ → ៦ អនុសាខា (ប្រធាន ១, អនុប្រធាន ១, សមាជិក ៦ នាក់)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setStructureViewMode('diagram')}
                      className={`px-3 py-1 rounded-lg font-bold whitespace-nowrap transition ${
                        structureViewMode === 'diagram'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      ទម្រង់រចនាសម្ព័ន្ធផ្លូវការ
                    </button>
                    <button
                      type="button"
                      onClick={() => setStructureViewMode('edit')}
                      className={`px-3 py-1 rounded-lg font-bold whitespace-nowrap transition ${
                        structureViewMode === 'edit'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      បញ្ចូលឈ្មោះតាមអនុសាខា
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={printStructureA4}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ពរចនាសម្ព័ន្ធ (A4 ផ្ដេក)</span>
                  </button>

                  {structureViewMode === 'diagram' && (
                    <ExportActionBar
                      showPng
                      showJpg
                      showPrint={false}
                      printRef={structureChartRef}
                      orientation="landscape"
                      fileName={`រចនាសម្ព័ន្ធក្រុមប្រឹក្សាសិស្ស_៦អនុសាខា_${currentClass.name}`}
                      shareTitle={`រចនាសម្ព័ន្ធគណៈកម្មាធិការសាខាថ្នាក់ទី ${currentClass.name}`}
                      shareText={`${state.settings.schoolName} · ឆ្នាំសិក្សា ${state.settings.academicYear}`}
                      compact
                    />
                  )}
                </div>
              </div>

              {structureViewMode === 'diagram' ? (
                <StudentCouncilStructureChart
                  classData={currentClass}
                  settings={state.settings}
                  orgInfo={orgInfo}
                  chartRef={structureChartRef}
                  studentDatalistId="council-class-students-list"
                  onUpdateClassField={(field, val) => {
                    updateState((prev) => ({
                      ...prev,
                      classes: prev.classes.map((c) =>
                        c.id === currentClass.id ? { ...c, [field]: val } : c
                      ),
                    }));
                  }}
                  onUpdateBranchSlot={(bIdx, slotType, mIdx, val) => {
                    updateState((prev) => ({
                      ...prev,
                      classes: prev.classes.map((c) => {
                        if (c.id !== currentClass.id) return c;
                        const nextBr = [...c.branches];
                        const cur = nextBr[bIdx];
                        if (!cur) return c;
                        if (slotType === 'leader') {
                          nextBr[bIdx] = { ...cur, leader: val };
                        } else if (slotType === 'deputy') {
                          nextBr[bIdx] = { ...cur, deputy: val };
                        } else {
                          const nextMems = [...cur.members];
                          nextMems[mIdx] = val;
                          nextBr[bIdx] = { ...cur, members: nextMems };
                        }
                        return { ...c, branches: nextBr };
                      }),
                    }));
                  }}
                />
              ) : (
                <div className="space-y-4">
                  {/* Top Leadership Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {[
                      {
                        key: 'teacherName' as const,
                        label: 'ទីប្រឹក្សា (គ្រូបន្ទុកថ្នាក់)',
                        useStudentList: false,
                        cls: 'border-amber-200 bg-amber-50/50',
                      },
                      {
                        key: 'president' as const,
                        label: 'ប្រធានក្រុមប្រឹក្សាថ្នាក់',
                        useStudentList: true,
                        cls: 'border-emerald-200 bg-emerald-50/50',
                      },
                      {
                        key: 'vp1' as const,
                        label: 'អនុប្រធានទី១',
                        useStudentList: true,
                        cls: 'border-sky-200 bg-sky-50/50',
                      },
                      {
                        key: 'vp2' as const,
                        label: 'អនុប្រធានទី២',
                        useStudentList: true,
                        cls: 'border-indigo-200 bg-indigo-50/50',
                      },
                    ].map((item) => (
                      <div key={item.key} className={`p-3 rounded-xl border ${item.cls}`}>
                        <label className="block font-bold text-slate-800 mb-1">{item.label}</label>
                        <input
                          type="text"
                          list={item.useStudentList ? 'council-class-students-list' : undefined}
                          value={currentClass[item.key]}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateState((prev) => ({
                              ...prev,
                              classes: prev.classes.map((c) =>
                                c.id === currentClass.id ? { ...c, [item.key]: val } : c
                              ),
                            }));
                          }}
                          placeholder="បញ្ចូលឈ្មោះ..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-900"
                        />
                      </div>
                    ))}
                  </div>

                  {/* 6-Branch Grid Editor */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                    {currentClass.branches.map((br, bIdx) => (
                      <div key={br.branchNum} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                        <div className="font-bold text-slate-900 pb-1.5 border-b border-slate-200">
                          អនុសាខាទី{toKhmerNum(br.branchNum)} (ក្រុមទី{toKhmerNum(br.branchNum)})
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-emerald-800 mb-0.5">ប្រធាន</label>
                            <input
                              type="text"
                              list="council-class-students-list"
                              value={br.leader}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateState((prev) => ({
                                  ...prev,
                                  classes: prev.classes.map((c) => {
                                    if (c.id !== currentClass.id) return c;
                                    const nextBr = [...c.branches];
                                    nextBr[bIdx] = { ...nextBr[bIdx], leader: val };
                                    return { ...c, branches: nextBr };
                                  }),
                                }));
                              }}
                              className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-sky-800 mb-0.5">អនុប្រធាន</label>
                            <input
                              type="text"
                              list="council-class-students-list"
                              value={br.deputy}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateState((prev) => ({
                                  ...prev,
                                  classes: prev.classes.map((c) => {
                                    if (c.id !== currentClass.id) return c;
                                    const nextBr = [...c.branches];
                                    nextBr[bIdx] = { ...nextBr[bIdx], deputy: val };
                                    return { ...c, branches: nextBr };
                                  }),
                                }));
                              }}
                              className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white"
                            />
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold text-slate-500 mb-1">សមាជិកក្រុម (៦ នាក់)</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {br.members.map((mem, mIdx) => (
                              <input
                                key={mIdx}
                                type="text"
                                list="council-class-students-list"
                                placeholder={`សមាជិក ${toKhmerNum(mIdx + 1)}`}
                                value={mem}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateState((prev) => ({
                                    ...prev,
                                    classes: prev.classes.map((c) => {
                                      if (c.id !== currentClass.id) return c;
                                      const nextBr = [...c.branches];
                                      const nextMems = [...nextBr[bIdx].members];
                                      nextMems[mIdx] = val;
                                      nextBr[bIdx] = { ...nextBr[bIdx], members: nextMems };
                                      return { ...c, branches: nextBr };
                                    }),
                                  }));
                                }}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB C: Mon-Sat Cleaning Roster */}
          {electionTab === 'cleaning' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    តារាងវេនសម្អាតប្រចាំសប្ដាហ៍ (ចន្ទ - សៅរ៍) — ថ្នាក់ទី {currentClass.name}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    អនុសាខាទី ១–៦ ទទួលវេនសម្អាតក្នុងថ្នាក់ និងក្រៅថ្នាក់រៀងរាល់ថ្ងៃចន្ទដល់ថ្ងៃសៅរ៍
                  </p>
                </div>
                <button
                  type="button"
                  onClick={printCleaningA4}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>បោះពុម្ពវេនសម្អាត (A4)</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-slate-900 text-white">
                      <th className="p-2.5 text-left">ថ្ងៃ</th>
                      <th className="p-2.5 text-left">អនុសាខា & ប្រធាន</th>
                      <th className="p-2.5 text-left">តំបន់សម្អាតក្នុងថ្នាក់</th>
                      <th className="p-2.5 text-left">តំបន់សម្អាតក្រៅថ្នាក់ / បរិស្ថាន</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {DAYS_MON_SAT.map((d) => {
                      const br = currentClass.branches[d.idx];
                      return (
                        <tr key={d.idx} className="hover:bg-slate-50">
                          <td className="p-2.5 font-bold text-slate-900 whitespace-nowrap">{d.day}</td>
                          <td className="p-2.5 whitespace-nowrap">
                            <div className="font-bold text-emerald-800">{d.branch}</div>
                            <div className="text-[11px] text-slate-500">{br?.leader || '—'}</div>
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={br?.indoorZone || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateState((prev) => ({
                                  ...prev,
                                  classes: prev.classes.map((c) => {
                                    if (c.id !== currentClass.id) return c;
                                    const nextBr = [...c.branches];
                                    nextBr[d.idx] = { ...nextBr[d.idx], indoorZone: val };
                                    return { ...c, branches: nextBr };
                                  }),
                                }));
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="text"
                              value={br?.outdoorZone || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateState((prev) => ({
                                  ...prev,
                                  classes: prev.classes.map((c) => {
                                    if (c.id !== currentClass.id) return c;
                                    const nextBr = [...c.branches];
                                    nextBr[d.idx] = { ...nextBr[d.idx], outdoorZone: val };
                                    return { ...c, branches: nextBr };
                                  }),
                                }));
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODULE 3: 15+5 DATA LOGGING                                       */}
      {/* ================================================================= */}
      {activeModule === 'data155' && currentClass && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setData155Category('student')}
                className={`px-3.5 py-2 rounded-xl font-bold transition ${
                  data155Category === 'student'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                តារាងសិស្សានុសិស្ស (១៥ តារាង)
              </button>
              <button
                type="button"
                onClick={() => setData155Category('teacher')}
                className={`px-3.5 py-2 rounded-xl font-bold transition ${
                  data155Category === 'teacher'
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                តារាងគ្រូបង្រៀន (៥ តារាង)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={currentClass.id}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
              >
                {state.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    ថ្នាក់ទី {c.name}
                  </option>
                ))}
              </select>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-emerald-700"
              >
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    ខែ{m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeTables155.map((tbl) => {
              const entry = get155RawEntry(currentClass.id, selectedMonth, tbl.id);
              const isFilled = tbl.fields.some((f) => entry[f.key] !== '' && entry[f.key] !== undefined);
              const isStudent = data155Category === 'student';
              const key155 = `${currentClass.id}__${selectedMonth}`;

              return (
                <div
                  key={tbl.id}
                  className={`rounded-2xl border bg-white overflow-hidden flex flex-col ${
                    isFilled ? 'border-emerald-300' : 'border-slate-200'
                  }`}
                >
                  <div
                    className={`px-4 py-3 flex items-start justify-between gap-2 border-b ${
                      isStudent
                        ? 'bg-slate-50 border-slate-200'
                        : 'bg-emerald-50/70 border-emerald-200'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`w-7 h-7 rounded-lg text-white text-xs font-bold flex items-center justify-center shrink-0 ${
                          isStudent ? 'bg-slate-900' : 'bg-emerald-700'
                        }`}
                      >
                        {toKhmerNum(tbl.num)}
                      </span>
                      <div>
                        <h4 className="font-bold text-slate-900 text-xs sm:text-sm leading-snug">
                          តារាងទី{toKhmerNum(tbl.num)}៖ {tbl.title}
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          ថ្នាក់ទី {currentClass.name} • ខែ{selectedMonth}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold shrink-0 ${
                        isFilled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {isFilled ? 'បានបញ្ចូល' : 'មិនទាន់បញ្ចូល'}
                    </span>
                  </div>

                  <div className="p-4 space-y-3 flex-1 text-xs">
                    <div className="space-y-2">
                      {tbl.fields.map((f) => (
                        <div
                          key={f.key}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200"
                        >
                          <label className="text-slate-700 font-medium leading-relaxed">{f.label}</label>
                          <input
                            type="number"
                            min={0}
                            placeholder="0"
                            value={entry[f.key] ?? ''}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              updateState((prev) => {
                                const monthMap = { ...(prev.data155[key155] || {}) };
                                const curTbl = { ...(monthMap[tbl.id] || { team: ['', '', ''] }) };
                                curTbl[f.key] = rawVal === '' ? '' : Number(rawVal);
                                monthMap[tbl.id] = curTbl;
                                return { ...prev, data155: { ...prev.data155, [key155]: monthMap } };
                              });
                            }}
                            className="w-full sm:w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-bold text-slate-900 shrink-0"
                          />
                        </div>
                      ))}
                    </div>

                    {/* 3-Student Responsible Team */}
                    <div className="pt-2.5 border-t border-slate-100">
                      <div className="text-[11px] font-bold text-slate-500 mb-1.5">
                        ក្រុមសិស្សកាន់តារាង (៣ នាក់)៖
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(['១. ប្រធានក្រុម', '២. សមាជិកទី១', '៣. សមាជិកទី២'] as const).map(
                          (ph, mIdx) => (
                            <input
                              key={mIdx}
                              type="text"
                              list="council-class-students-list"
                              placeholder={ph}
                              value={entry.team?.[mIdx] || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateState((prev) => {
                                  const monthMap = { ...(prev.data155[key155] || {}) };
                                  const curTbl = { ...(monthMap[tbl.id] || { team: ['', '', ''] }) };
                                  const nextTeam = Array.isArray(curTbl.team)
                                    ? [...curTbl.team]
                                    : ['', '', ''];
                                  nextTeam[mIdx] = val;
                                  curTbl.team = nextTeam;
                                  monthMap[tbl.id] = curTbl;
                                  return { ...prev, data155: { ...prev.data155, [key155]: monthMap } };
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs"
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODULE 4: MONTHLY AGGREGATION REPORTS (3 LEVELS)                  */}
      {/* ================================================================= */}
      {activeModule === 'reports' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'class', label: '១. កម្រិតថ្នាក់រៀន' },
                  { id: 'grade', label: '២. កម្រិតភូមិសិក្សា/កម្រិតថ្នាក់' },
                  { id: 'school', label: '៣. កម្រិតសាលារៀន (៧-១២)' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setReportTab(t.id)}
                  className={`px-3 py-1.5 rounded-xl font-bold transition ${
                    reportTab === t.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-emerald-700"
              >
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    ខែ{m}
                  </option>
                ))}
              </select>

              {reportTab === 'class' && currentClass && (
                <select
                  value={currentClass.id}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
                >
                  {state.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      ថ្នាក់ទី {c.name}
                    </option>
                  ))}
                </select>
              )}

              {reportTab === 'grade' && (
                <select
                  value={reportGrade}
                  onChange={(e) => setReportGrade(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
                >
                  {[7, 8, 9, 10, 11, 12].map((g) => (
                    <option key={g} value={g}>
                      កម្រិតថ្នាក់ទី {toKhmerNum(g)}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={printActiveReportA4}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>បោះពុម្ពរបាយការណ៍ (A4)</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 overflow-x-auto space-y-5">
            <div>
              <h4 className="font-bold text-sm sm:text-base text-slate-900">{reportData.reportTitle}</h4>
              <p className="text-xs text-slate-500">
                រួមមានទិន្នន័យតារាងសិស្ស ១៥ តារាង និងតារាងគ្រូបង្រៀន ៥ តារាង
              </p>
            </div>

            {[
              { header: 'ផ្នែកទី១៖ បញ្ជីកិច្ចការសិស្សានុសិស្ស (១៥ តារាង)', defs: STUDENT_TABLES_15 },
              { header: 'ផ្នែកទី២៖ បញ្ជីកិច្ចការគ្រូបង្រៀន (៥ តារាង)', defs: TEACHER_TABLES_5 },
            ].map((section) => (
              <table key={section.header} className="w-full text-xs border-collapse border border-slate-300">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="border border-slate-300 p-2 text-left">{section.header}</th>
                    {reportData.columns.map((col) => (
                      <th key={col.label} className="border border-slate-300 p-2 text-center whitespace-nowrap">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {section.defs.map((tbl) => (
                    <React.Fragment key={tbl.id}>
                      <tr className="bg-slate-100 font-bold">
                        <td className="border border-slate-300 p-2" colSpan={reportData.columns.length + 1}>
                          {toKhmerNum(tbl.num)}. {tbl.title}
                        </td>
                      </tr>
                      {tbl.fields.map((f) => (
                        <tr key={`${tbl.id}-${f.key}`} className="hover:bg-slate-50">
                          <td className="border border-slate-300 p-2 pl-5">{f.label}</td>
                          {reportData.columns.map((col) => (
                            <td
                              key={col.label}
                              className={`border border-slate-300 p-2 text-center tabular-nums ${
                                col.isTotal ? 'font-bold bg-emerald-50 text-emerald-900' : ''
                              }`}
                            >
                              {toKhmerNum(col.getValue(tbl.id, f.key))}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODULE 5: 8 SECTORS EVALUATION & CLASSROOM AGREEMENT              */}
      {/* ================================================================= */}
      {activeModule === 'sectors' && (
        <div className="space-y-5">
          {/* 8 Sectors Evaluation */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <h4 className="font-bold text-sm sm:text-base text-slate-900">
                  ឧបករណ៍វាយតម្លៃការងារសកម្មភាពសាលារៀនទាំង ៨ ផ្នែក (ឧបសម្ព័ន្ធទី៧)
                </h4>
                <p className="text-xs text-slate-500">
                  វាយតម្លៃប្រចាំខែដោយក្រុមប្រឹក្សាកុមារ និងយុវជនសាលារៀន
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-emerald-700"
                >
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      ខែ{m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={printSectorsA4}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>បោះពុម្ព (A4)</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              {EIGHT_SECTORS.map((sec) => {
                const cur = state.sectorEvaluations?.[selectedMonth]?.[sec.id] || {
                  rating: '',
                  note: '',
                };
                return (
                  <div
                    key={sec.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 lg:w-2/5">
                      <span className="w-7 h-7 rounded-lg bg-slate-900 text-white font-bold flex items-center justify-center shrink-0">
                        {toKhmerNum(sec.num)}
                      </span>
                      <span className="font-semibold text-slate-800">{sec.name}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'satisfied', label: 'ពេញចិត្ត', activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                          { id: 'normal', label: 'ធម្មតា', activeCls: 'bg-amber-500 text-white border-amber-500' },
                          { id: 'unsatisfied', label: 'មិនពេញចិត្ត', activeCls: 'bg-rose-600 text-white border-rose-600' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateState((prev) => ({
                              ...prev,
                              sectorEvaluations: {
                                ...prev.sectorEvaluations,
                                [selectedMonth]: {
                                  ...(prev.sectorEvaluations[selectedMonth] || {}),
                                  [sec.id]: { ...cur, rating: opt.id },
                                },
                              },
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg border font-bold transition ${
                            cur.rating === opt.id
                              ? opt.activeCls
                              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <input
                      type="text"
                      placeholder="កំណត់សម្គាល់ / លទ្ធផលជាក់ស្ដែង..."
                      value={cur.note}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateState((prev) => ({
                          ...prev,
                          sectorEvaluations: {
                            ...prev.sectorEvaluations,
                            [selectedMonth]: {
                              ...(prev.sectorEvaluations[selectedMonth] || {}),
                              [sec.id]: { ...cur, note: val },
                            },
                          },
                        }));
                      }}
                      className="lg:w-1/3 px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Classroom Agreement */}
          {currentClass && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm sm:text-base text-slate-900">
                    គោលការណ៍ឯកភាពរវាងគ្រូ និងសិស្សក្នុងថ្នាក់រៀន (ឧបសម្ព័ន្ធទី៦)
                  </h4>
                  <p className="text-xs text-slate-500">
                    បទបញ្ជាផ្ទៃក្នុងដែលបង្កើតឡើងដោយការចូលរួមរបស់សិស្ស និងគ្រូបង្រៀន
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <select
                    value={currentClass.id}
                    onChange={(e) => setSelectedClassId(e.target.value)}
                    className="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 font-bold"
                  >
                    {state.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        ថ្នាក់ទី {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={printAgreementA4}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ពគោលការណ៍ (A4)</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                {(
                  [
                    {
                      key: 'studentToTeacher',
                      title: '១. សំណូមពរសិស្សទៅកាន់គ្រូបង្រៀន',
                      boxCls: 'bg-blue-50/70 border-blue-200 text-blue-950',
                    },
                    {
                      key: 'studentToStudent',
                      title: '២. សំណូមពរសិស្សទៅកាន់សិស្សរួមថ្នាក់',
                      boxCls: 'bg-emerald-50/70 border-emerald-200 text-emerald-950',
                    },
                    {
                      key: 'teacherToStudent',
                      title: '៣. សំណូមពរគ្រូបង្រៀនទៅកាន់សិស្ស',
                      boxCls: 'bg-amber-50/70 border-amber-200 text-amber-950',
                    },
                  ] as const
                ).map((col) => {
                  const list = currentClass.agreement[col.key] || [];
                  return (
                    <div key={col.key} className={`rounded-2xl border p-3.5 flex flex-col ${col.boxCls}`}>
                      <h5 className="font-bold text-xs sm:text-sm mb-2.5">{col.title}</h5>
                      <ul className="space-y-2 flex-1 mb-3">
                        {list.map((txt, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 bg-white p-2 rounded-xl border border-slate-200 text-slate-700"
                          >
                            <span className="font-bold text-slate-900 shrink-0">
                              {toKhmerNum(idx + 1)}.
                            </span>
                            <span className="flex-1 leading-relaxed">{txt}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateState((prev) => ({
                                  ...prev,
                                  classes: prev.classes.map((c) => {
                                    if (c.id !== currentClass.id) return c;
                                    return {
                                      ...c,
                                      agreement: {
                                        ...c.agreement,
                                        [col.key]: c.agreement[col.key].filter((_, i) => i !== idx),
                                      },
                                    };
                                  }),
                                }))
                              }
                              className="text-slate-400 hover:text-rose-600 p-0.5 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </li>
                        ))}
                      </ul>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={agrInputs[col.key]}
                          onChange={(e) =>
                            setAgrInputs((prev) => ({ ...prev, [col.key]: e.target.value }))
                          }
                          placeholder="បន្ថែមចំណុចថ្មី..."
                          className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = agrInputs[col.key].trim();
                            if (!val) return;
                            updateState((prev) => ({
                              ...prev,
                              classes: prev.classes.map((c) => {
                                if (c.id !== currentClass.id) return c;
                                return {
                                  ...c,
                                  agreement: {
                                    ...c.agreement,
                                    [col.key]: [...c.agreement[col.key], val],
                                  },
                                };
                              }),
                            }));
                            setAgrInputs((prev) => ({ ...prev, [col.key]: '' }));
                          }}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* MODULE 6: CHILD PROTECTION & STUDENT SELF-ASSESSMENT              */}
      {/* ================================================================= */}
      {activeModule === 'protection' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setProtectionTab('focal')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition ${
                protectionTab === 'focal'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              <span>ក. ប្រព័ន្ធរាយការណ៍ និងផ្ដល់សេវាដល់កុមារ (ឧបសម្ព័ន្ធទី៥)</span>
            </button>
            <button
              type="button"
              onClick={() => setProtectionTab('plans')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold transition ${
                protectionTab === 'plans'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              <span>ខ. ផែនការសកម្មភាពប្រចាំខែ និងស្វ័យវាយតម្លៃសិស្ស (ឧបសម្ព័ន្ធទី១-២)</span>
            </button>
          </div>

          {protectionTab === 'focal' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h4 className="font-bold text-sm sm:text-base text-slate-900">
                    តារាងយន្តការប្រព័ន្ធរាយការណ៍ និងផ្ដល់សេវាដល់កុមារជួបការលំបាក និងរងគ្រោះ
                  </h4>
                  <p className="text-xs text-slate-500">
                    ផ្សព្វផ្សាយដល់សិស្សរៀងរាល់ខែពេលគោរពទង់ជាតិ និងបិទផ្សាយនៅតាមថ្នាក់រៀន
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFocalId(null);
                      setFocalDraft({ name: '', councilRole: '', phone: '', localRole: '', note: '' });
                      setFocalModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>បន្ថែមជនបង្គោល</span>
                  </button>
                  <button
                    type="button"
                    onClick={printFocalPosterA4}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>បោះពុម្ពផ្ទាំងប្រកាស (A4 Poster)</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white">
                      <th className="p-2.5 text-center w-12">ល.រ</th>
                      <th className="p-2.5 text-left">ឈ្មោះ</th>
                      <th className="p-2.5 text-left">តួនាទីក្នុងប្រព័ន្ធរាយការណ៍</th>
                      <th className="p-2.5 text-left">លេខទូរស័ព្ទ</th>
                      <th className="p-2.5 text-left">តួនាទីក្នុងមូលដ្ឋាន</th>
                      <th className="p-2.5 text-left">ផ្សេងៗ</th>
                      <th className="p-2.5 text-center w-20">សកម្មភាព</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {state.focalPoints.map((fp, i) => (
                      <tr key={fp.id} className="hover:bg-slate-50">
                        <td className="p-2.5 text-center font-bold text-slate-600">{toKhmerNum(i + 1)}</td>
                        <td className="p-2.5 font-bold text-slate-900">{fp.name}</td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 font-bold border border-rose-200">
                            {fp.councilRole}
                          </span>
                        </td>
                        <td className="p-2.5 font-bold text-emerald-700 whitespace-nowrap">{fp.phone || '—'}</td>
                        <td className="p-2.5 text-slate-700">{fp.localRole}</td>
                        <td className="p-2.5 text-slate-500">{fp.note || '-'}</td>
                        <td className="p-2.5 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFocalId(fp.id);
                                setFocalDraft({
                                  name: fp.name,
                                  councilRole: fp.councilRole,
                                  phone: fp.phone,
                                  localRole: fp.localRole,
                                  note: fp.note,
                                });
                                setFocalModalOpen(true);
                              }}
                              className="p-1 text-blue-600 hover:bg-blue-50 rounded"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateState((prev) => ({
                                  ...prev,
                                  focalPoints: prev.focalPoints.filter((x) => x.id !== fp.id),
                                }))
                              }
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                <h4 className="font-bold text-sm text-slate-900 mb-1">
                  កត់ត្រាផែនការសកម្មភាពប្រចាំខែ និងស្វ័យវាយតម្លៃសិស្ស
                </h4>
                <p className="text-[11px] text-slate-500 mb-3">
                  យោងតាមឧបសម្ព័ន្ធទី១ និងទី២ (សិក្សា សុខភាព-អនាម័យ និងសុវត្ថិភាពផ្លូវកាយ-ចិត្ត)
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!planDraft.studentName.trim() || !planDraft.subject.trim()) return;
                    const rec: CouncilStudentPlan = {
                      id: `sp_${Date.now()}`,
                      ...planDraft,
                      className: planDraft.className || currentClass?.name || '',
                    };
                    updateState((prev) => ({
                      ...prev,
                      studentPlans: [rec, ...prev.studentPlans],
                    }));
                    setPlanDraft((prev) => ({
                      ...prev,
                      studentName: '',
                      subject: '',
                      prevScore: '',
                      targetScore: '',
                      activity: '',
                      helper: '',
                    }));
                    notify('បានរក្សាទុកផែនការសកម្មភាព និងស្វ័យវាយតម្លៃសិស្សជោគជ័យ!', 'success');
                  }}
                  className="space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ឈ្មោះសិស្ស *</label>
                      <input
                        type="text"
                        required
                        list="council-class-students-list"
                        value={planDraft.studentName}
                        onChange={(e) => setPlanDraft({ ...planDraft, studentName: e.target.value })}
                        placeholder="ឈ្មោះសិស្ស..."
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ថ្នាក់រៀន</label>
                      <select
                        value={planDraft.className || currentClass?.name || ''}
                        onChange={(e) => setPlanDraft({ ...planDraft, className: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                      >
                        {state.classes.map((c) => (
                          <option key={c.id} value={c.name}>
                            ថ្នាក់ទី {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ប្រចាំខែ</label>
                      <select
                        value={planDraft.month}
                        onChange={(e) => setPlanDraft({ ...planDraft, month: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white"
                      >
                        {MONTHS.map((m) => (
                          <option key={m} value={m}>
                            ខែ{m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">មុខវិជ្ជាគោលដៅ *</label>
                      <input
                        type="text"
                        required
                        value={planDraft.subject}
                        onChange={(e) => setPlanDraft({ ...planDraft, subject: e.target.value })}
                        placeholder="ឧ. គណិតវិទ្យា, ភាសាខ្មែរ"
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ពិន្ទុខែមុន</label>
                      <input
                        type="text"
                        value={planDraft.prevScore}
                        onChange={(e) => setPlanDraft({ ...planDraft, prevScore: e.target.value })}
                        placeholder="ឧ. ៧.០"
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">ពិន្ទុប្ដេជ្ញាខែនេះ</label>
                      <input
                        type="text"
                        value={planDraft.targetScore}
                        onChange={(e) => setPlanDraft({ ...planDraft, targetScore: e.target.value })}
                        placeholder="ឧ. ៨.៥"
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">សកម្មភាពប្ដេជ្ញាសិក្សា *</label>
                    <textarea
                      rows={2}
                      required
                      value={planDraft.activity}
                      onChange={(e) => setPlanDraft({ ...planDraft, activity: e.target.value })}
                      placeholder="សរសេរសកម្មភាពស្វ័យសិក្សា..."
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">អ្នកជំនួយ</label>
                    <input
                      type="text"
                      value={planDraft.helper}
                      onChange={(e) => setPlanDraft({ ...planDraft, helper: e.target.value })}
                      placeholder="ឧ. មិត្តរួមថ្នាក់ និងឪពុកម្ដាយ"
                      className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300"
                    />
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="font-bold text-slate-900">ស្វ័យវាយតម្លៃសុខភាព អនាម័យ និងផ្លូវកាយ-ចិត្ត៖</div>
                    {(
                      [
                        { key: 'hygieneClean', label: 'បានបោសសម្អាតថ្នាក់រៀន/ផ្ទះ និងបោះសំរាមក្នុងធុងត្រឹមត្រូវ' },
                        { key: 'hygieneHandwash', label: 'បានផឹកទឹកស្អាត ប្រើបង្គន់អនាម័យ និងលាងដៃនឹងសាប៊ូ' },
                        { key: 'safetyNoBullying', label: 'គ្មានការសំឡុត ជេរប្រមាថ ឬអំពើហិង្សាពីមិត្តភក្ដិ ឬមនុស្សធំ' },
                        { key: 'safetyTeacherSupport', label: 'គ្រូបានលើកទឹកចិត្តឱ្យសួរសំណួរ និងផ្ដល់ព័ត៌មានត្រឡប់' },
                      ] as const
                    ).map((chk) => (
                      <label key={chk.key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={planDraft[chk.key]}
                          onChange={(e) => setPlanDraft({ ...planDraft, [chk.key]: e.target.checked })}
                          className="accent-emerald-600"
                        />
                        <span>{chk.label}</span>
                      </label>
                    ))}
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    + រក្សាទុកផែនការ និងស្វ័យវាយតម្លៃ
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
                <h4 className="font-bold text-sm text-slate-900">
                  បញ្ជីផែនការសកម្មភាព និងស្វ័យវាយតម្លៃ ({toKhmerNum(state.studentPlans.length)})
                </h4>
                {state.studentPlans.length === 0 ? (
                  <div className="text-center py-10 text-slate-400">មិនទាន់មានកំណត់ត្រានៅឡើយទេ។</div>
                ) : (
                  <div className="space-y-3">
                    {state.studentPlans.map((p) => (
                      <div key={p.id} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-900 text-sm">{p.studentName}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-bold">
                              ថ្នាក់ទី {p.className}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              ខែ{p.month}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateState((prev) => ({
                                ...prev,
                                studentPlans: prev.studentPlans.filter((x) => x.id !== p.id),
                              }))
                            }
                            className="text-slate-400 hover:text-rose-600 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-slate-700">
                          <strong>មុខវិជ្ជា៖</strong> {p.subject} · <strong>ខែមុន៖</strong> {p.prevScore || '—'} →{' '}
                          <strong className="text-emerald-700">ប្ដេជ្ញា៖ {p.targetScore || '—'}</strong>
                        </div>
                        <div className="bg-white p-2.5 rounded-xl border border-slate-200 text-slate-600">
                          <strong>សកម្មភាព៖</strong> {p.activity}
                          {p.helper && <div className="mt-1 text-slate-500">អ្នកជំនួយ៖ {p.helper}</div>}
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                          <span className={`px-2 py-0.5 rounded-full ${p.hygieneClean ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                            {p.hygieneClean ? '✓' : '✗'} អនាម័យថ្នាក់/ផ្ទះ
                          </span>
                          <span className={`px-2 py-0.5 rounded-full ${p.hygieneHandwash ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                            {p.hygieneHandwash ? '✓' : '✗'} លាងដៃ/ទឹកស្អាត
                          </span>
                          <span className={`px-2 py-0.5 rounded-full ${p.safetyNoBullying ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                            {p.safetyNoBullying ? '✓' : '✗'} គ្មានអំពើហិង្សា
                          </span>
                          <span className={`px-2 py-0.5 rounded-full ${p.safetyTeacherSupport ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-700'}`}>
                            {p.safetyTeacherSupport ? '✓' : '✗'} គ្រូលើកទឹកចិត្ត
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ADD CLASS MODAL */}
      {addClassOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddClass}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h4 className="font-bold text-sm">បន្ថែមថ្នាក់រៀនថ្មី</h4>
              <button type="button" onClick={() => setAddClassOpen(false)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">កម្រិតថ្នាក់</label>
                  <select
                    value={newClassGrade}
                    onChange={(e) => setNewClassGrade(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-bold"
                  >
                    {[7, 8, 9, 10, 11, 12].map((g) => (
                      <option key={g} value={g}>
                        ថ្នាក់ទី {toKhmerNum(g)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ផ្នែក/អក្សរថ្នាក់</label>
                  <input
                    type="text"
                    value={newClassSection}
                    onChange={(e) => setNewClassSection(e.target.value)}
                    placeholder="ក, ខ, គ..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ឈ្មោះគ្រូបន្ទុកថ្នាក់</label>
                <input
                  type="text"
                  value={newClassTeacher}
                  onChange={(e) => setNewClassTeacher(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAddClassOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 font-bold"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                បន្ថែមថ្នាក់
              </button>
            </div>
          </form>
        </div>
      )}

      {/* FOCAL POINT MODAL */}
      {focalModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!focalDraft.name.trim()) return;
              if (editingFocalId) {
                updateState((prev) => ({
                  ...prev,
                  focalPoints: prev.focalPoints.map((f) =>
                    f.id === editingFocalId ? { id: editingFocalId, ...focalDraft } : f
                  ),
                }));
              } else {
                updateState((prev) => ({
                  ...prev,
                  focalPoints: [...prev.focalPoints, { id: `fp_${Date.now()}`, ...focalDraft }],
                }));
              }
              setFocalModalOpen(false);
              notify('បានរក្សាទុកជនបង្គោលជោគជ័យ!', 'success');
            }}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <h4 className="font-bold text-sm">
                {editingFocalId ? 'កែសម្រួលជនបង្គោល' : 'បន្ថែមជនបង្គោលប្រព័ន្ធរាយការណ៍'}
              </h4>
              <button type="button" onClick={() => setFocalModalOpen(false)} className="p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ឈ្មោះពេញ *</label>
                <input
                  type="text"
                  required
                  value={focalDraft.name}
                  onChange={(e) => setFocalDraft({ ...focalDraft, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">តួនាទីក្នុងប្រព័ន្ធរាយការណ៍</label>
                <input
                  type="text"
                  value={focalDraft.councilRole}
                  onChange={(e) => setFocalDraft({ ...focalDraft, councilRole: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">លេខទូរស័ព្ទទំនាក់ទំនង</label>
                <input
                  type="text"
                  value={focalDraft.phone}
                  onChange={(e) => setFocalDraft({ ...focalDraft, phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">តួនាទីក្នុងមូលដ្ឋាន</label>
                <input
                  type="text"
                  value={focalDraft.localRole}
                  onChange={(e) => setFocalDraft({ ...focalDraft, localRole: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">កំណត់សម្គាល់</label>
                <input
                  type="text"
                  value={focalDraft.note}
                  onChange={(e) => setFocalDraft({ ...focalDraft, note: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setFocalModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 font-bold"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Save className="w-3.5 h-3.5" />
                <span>រក្សាទុក</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
