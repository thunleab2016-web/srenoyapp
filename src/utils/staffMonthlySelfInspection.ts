import type {
  StaffMonthlySelfInspection,
  StaffSelfInspectionCriterionScore,
  StaffSelfInspectionLevel,
} from '../types.ts';
import {
  TI_89_SECTIONS,
  TI_89_TOTAL_SCORE,
  getSectionCommentKey,
} from './inspectionTool89.ts';

export interface StaffSelfInspectionCriterion {
  index: number;
  khNo: string;
  category: string;
  title: string;
  description: string;
}

export interface TeacherSelfEval89Indicator {
  index: number; // 1..89
  section: number; // 1..9
  sectionTitle: string;
  sectionPointsLabel: string;
  stepNum?: number; // 1..5 for Section 7
  stepTitle?: string;
  itemNumInGroup: number; // 1-based within section or step
  label: string;
  commentKey: string;
}

export const TEACHER_SELF_EVAL_89_MAX_SCORE = TI_89_TOTAL_SCORE; // 89
export const TEACHER_SELF_EVAL_81_MAX_SCORE = 81;

export const TEACHER_SELF_EVAL_89_INDICATORS: TeacherSelfEval89Indicator[] = (() => {
  const list: TeacherSelfEval89Indicator[] = [];
  let flatIdx = 1;
  for (const sec of TI_89_SECTIONS) {
    if (sec.sec === 7 && sec.steps?.length) {
      for (const st of sec.steps) {
        st.items.forEach((lbl, idx) => {
          list.push({
            index: flatIdx++,
            section: sec.sec,
            sectionTitle: sec.title,
            sectionPointsLabel: sec.pointsLabel,
            stepNum: st.stepNum,
            stepTitle: st.title,
            itemNumInGroup: idx + 1,
            label: lbl,
            commentKey: getSectionCommentKey(sec.sec, st.stepNum),
          });
        });
      }
    } else {
      sec.items.forEach((lbl, idx) => {
        list.push({
          index: flatIdx++,
          section: sec.sec,
          sectionTitle: sec.title,
          sectionPointsLabel: sec.pointsLabel,
          itemNumInGroup: idx + 1,
          label: lbl,
          commentKey: getSectionCommentKey(sec.sec),
        });
      });
    }
  }
  return list;
})();

export function getTeacherSelfEval89Indicators(isHomeroom = true): TeacherSelfEval89Indicator[] {
  return isHomeroom
    ? TEACHER_SELF_EVAL_89_INDICATORS
    : TEACHER_SELF_EVAL_89_INDICATORS.filter((ind) => ind.section !== 1);
}

// Legacy 10-criteria definition preserved for reading/printing historical 20-point records
export const STAFF_MONTHLY_SELF_INSPECTION_CRITERIA: StaffSelfInspectionCriterion[] = [
  {
    index: 1,
    khNo: '១',
    category: 'វិន័យ & វត្តមាន',
    title: 'វត្តមាន និងការគោរពម៉ោងបំពេញការងារប្រចាំខែ',
    description: 'មកបំពេញការងារទៀងទាត់ គោរពម៉ោងចូល-ចេញ និងសុំច្បាប់ត្រឹមត្រូវតាមបទបញ្ជាផ្ទៃក្នុង។',
  },
  {
    index: 2,
    khNo: '២',
    category: 'ឯកសារ & រដ្ឋបាល',
    title: 'ការរៀបចំឯកសារបង្រៀន ឬឯកសាររដ្ឋបាលប្រចាំខែ',
    description: 'រៀបចំកិច្ចតែងការបង្រៀន សៀវភៅតាមដាន បញ្ជីហៅឈ្មោះ ឬផែនការការងាររដ្ឋបាលបានគ្រប់ជ្រុងជ្រោយ។',
  },
  {
    index: 3,
    khNo: '៣',
    category: 'បរិស្ថាន & សណ្ដាប់ធ្នាប់',
    title: 'ការគ្រប់គ្រងវិន័យ សណ្ដាប់ធ្នាប់ និងអនាម័យកន្លែងការងារ',
    description: 'ថែរក្សាសណ្ដាប់ធ្នាប់ អនាម័យថ្នាក់រៀន ឬការិយាល័យ និងសម្ភារៈសាធារណៈឱ្យបានល្អ។',
  },
  {
    index: 4,
    khNo: '៤',
    category: 'ការអនុវត្តភារកិច្ច',
    title: 'ការអនុវត្តកម្មវិធីសិក្សា ឬភារកិច្ចតាមផែនការប្រចាំខែ',
    description: 'បង្រៀនឬបំពេញភារកិច្ចប្រចាំខែតាមកាលវិភាគ និងសម្រេចលទ្ធផលតាមគោលដៅកំណត់។',
  },
  {
    index: 5,
    khNo: '៥',
    category: 'បច្ចេកទេស & ICT',
    title: 'ការប្រើប្រាស់សម្ភារៈឧបទេស ឬបច្ចេកវិទ្យា ICT ជំនួយការងារ',
    description: 'ប្រើប្រាស់ឧបករណ៍សិក្សា ឬប្រព័ន្ធឌីជីថលប្រកបដោយប្រសិទ្ធភាពក្នុងការងារប្រចាំថ្ងៃ។',
  },
  {
    index: 6,
    khNo: '៦',
    category: 'គុណភាពការងារ',
    title: 'ការតាមដាន វាយតម្លៃ និងកែលម្អលទ្ធផលសិក្សា/ការងារ',
    description: 'តាមដានវឌ្ឍនភាពសិស្ស ឬគុណភាពសេវាការងារ និងជួយគាំទ្រអ្នកដែលត្រូវការជំនួយបន្ថែម។',
  },
  {
    index: 7,
    khNo: '៧',
    category: 'ការចូលរួម',
    title: 'ការចូលរួមប្រជុំបច្ចេកទេស ប្រជុំអង្គភាព និងសកម្មភាពសាលា',
    description: 'ចូលរួមប្រជុំក្រុមបច្ចេកទេស កិច្ចប្រជុំប្រចាំខែ និងសកម្មភាពរួមរបស់សាលាបានសកម្ម។',
  },
  {
    index: 8,
    khNo: '៨',
    category: 'សហការ & ទំនាក់ទំនង',
    title: 'ស្មារតីសហការ និងទំនាក់ទំនងល្អក្នុងអង្គភាព',
    description: 'សហការល្អជាមួយសហការី គណៈគ្រប់គ្រង សិស្សានុសិស្ស និងមាតាបិតាសិស្ស។',
  },
  {
    index: 9,
    khNo: '៩',
    category: 'អភិវឌ្ឍខ្លួនឯង',
    title: 'ការស្រាវជ្រាវ រៀនសូត្រ និងអភិវឌ្ឍសមត្ថភាពវិជ្ជាជីវៈ',
    description: 'ស្វែងយល់ចំណេះដឹងថ្មីៗ ផ្លាស់ប្តូរបទពិសោធន៍ និងកែលម្អវិធីសាស្ត្រការងារជានិច្ច។',
  },
  {
    index: 10,
    khNo: '១០',
    category: 'ក្រមសីលធម៌',
    title: 'ការគោរពក្រមសីលធម៌វិជ្ជាជីវៈ និងតួនាទីភារកិច្ច',
    description: 'ប្រកាន់ខ្ជាប់ក្រមសីលធម៌វិជ្ជាជីវៈ ភាពស្មោះត្រង់ យុត្តិធម៌ និងការទទួលខុសត្រូវខ្ពស់។',
  },
];

export const STAFF_SELF_INSPECTION_MAX_SCORE = STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.length * 2; // 20

export function isTeacherSelfEval89Record(rec?: Partial<StaffMonthlySelfInspection> | null): boolean {
  if (!rec) return false;
  if (rec.evaluationMode === '89') return true;
  if (
    Number(rec.maxScore) === TEACHER_SELF_EVAL_89_MAX_SCORE ||
    Number(rec.maxScore) === TEACHER_SELF_EVAL_81_MAX_SCORE
  ) {
    return true;
  }
  return Array.isArray(rec.scores) && rec.scores.length >= TEACHER_SELF_EVAL_81_MAX_SCORE;
}

export function levelToScorePoints(level: StaffSelfInspectionLevel, is89Mode = true): number {
  if (is89Mode) {
    return level === 'GOOD' ? 1 : 0;
  }
  if (level === 'GOOD') return 2;
  if (level === 'FAIR') return 1;
  return 0;
}

export function levelToKhmerLabel(level: StaffSelfInspectionLevel, is89Mode = true): string {
  if (is89Mode) {
    return level === 'GOOD' ? 'ល្អ (១)' : 'ត្រូវកែលម្អ (០)';
  }
  if (level === 'GOOD') return 'ល្អ (២)';
  if (level === 'FAIR') return 'មធ្យម (១)';
  return 'ត្រូវកែលម្អ (០)';
}

export function computeTeacherSelf89Summary(
  scores: StaffSelfInspectionCriterionScore[],
  isHomeroom = true
): {
  totalScore: number;
  maxScore: number;
  pct: number;
  ratingLabel: string;
  goodCount: number;
  improveCount: number;
} {
  const activeIndicators = getTeacherSelfEval89Indicators(isHomeroom);
  const maxScore = activeIndicators.length; // 89 or 81
  const byIndex = new Map<number, 'GOOD' | 'IMPROVE'>();
  (scores || []).forEach((s) => {
    if (s && typeof s.index === 'number') {
      byIndex.set(s.index, s.level === 'IMPROVE' ? 'IMPROVE' : 'GOOD');
    }
  });
  let goodCount = 0;
  let improveCount = 0;
  for (const ind of activeIndicators) {
    const lv = byIndex.get(ind.index) || 'GOOD';
    if (lv === 'GOOD') goodCount++;
    else improveCount++;
  }
  const totalScore = goodCount;
  const pct = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
  let ratingLabel = 'ត្រូវកែលម្អ';
  if (pct >= 85) ratingLabel = 'ល្អប្រសើរ';
  else if (pct >= 70) ratingLabel = 'ល្អ';
  else if (pct >= 50) ratingLabel = 'មធ្យម';
  return { totalScore, maxScore, pct, ratingLabel, goodCount, improveCount };
}

export function createDefaultTeacherSelf89Scores(
  defaultLevel: 'GOOD' | 'IMPROVE' = 'GOOD',
  isHomeroom = true
): StaffSelfInspectionCriterionScore[] {
  return getTeacherSelfEval89Indicators(isHomeroom).map((ind) => ({
    index: ind.index,
    level: defaultLevel,
    note: '',
  }));
}

// Legacy summary helper preserved for viewing/printing legacy 10-item records
export function computeStaffSelfInspectionSummary(
  scores: StaffSelfInspectionCriterionScore[]
): { totalScore: number; maxScore: number; pct: number; ratingLabel: string } {
  const maxScore = STAFF_SELF_INSPECTION_MAX_SCORE;
  const byIndex = new Map<number, StaffSelfInspectionLevel>();
  (scores || []).forEach((s) => {
    if (s && typeof s.index === 'number') {
      const lv: StaffSelfInspectionLevel =
        s.level === 'GOOD' || s.level === 'FAIR' || s.level === 'IMPROVE' ? s.level : 'GOOD';
      byIndex.set(s.index, lv);
    }
  });
  let totalScore = 0;
  STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.forEach((c) => {
    totalScore += levelToScorePoints(byIndex.get(c.index) || 'GOOD', false);
  });
  const pct = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
  let ratingLabel = 'ត្រូវកែលម្អ';
  if (pct >= 85) ratingLabel = 'ល្អប្រសើរ';
  else if (pct >= 70) ratingLabel = 'ល្អ';
  else if (pct >= 50) ratingLabel = 'មធ្យម';
  return { totalScore, maxScore, pct, ratingLabel };
}

export function createDefaultStaffSelfScores(): StaffSelfInspectionCriterionScore[] {
  return STAFF_MONTHLY_SELF_INSPECTION_CRITERIA.map((c) => ({
    index: c.index,
    level: 'GOOD',
    note: '',
  }));
}

function normStaffEvalName(name?: string | null): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function parseYmdYearMonth(ymd?: string): { year: number; month: number } | null {
  const m = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-\d{2}/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return { year, month };
}

export function findMatching89SelfEvalForMonths(
  items: StaffMonthlySelfInspection[],
  staffName: string,
  allowedMonths: Array<{ year: number; month: number }>
): StaffMonthlySelfInspection | undefined {
  const staffKey = normStaffEvalName(staffName);
  if (!staffKey || !Array.isArray(items) || allowedMonths.length === 0) return undefined;
  return items.find(
    (it) =>
      normStaffEvalName(it.staffName) === staffKey &&
      isTeacherSelfEval89Record(it) &&
      allowedMonths.some(
        (m) => Number(it.year) === Number(m.year) && Number(it.month) === Number(m.month)
      )
  );
}
