import type {
  DatabaseSchema,
  ExamLiveSheetConfig,
  ExamLiveSheetTabMapping,
  HomeroomExamSheet,
  HomeroomStudentExamRow,
  HomeroomStudentStatus,
  HomeroomSubjectConfig,
  StudentRecord,
} from '../src/types.ts';
import {
  computeMaxPossibleAvg,
  computeRecommendedDivisor,
  getDefaultStudentStatus,
  getDefaultSubjectMaxScore,
  getPeriodLabel,
} from '../src/utils/homeroomGrading.ts';
import { KH_DIGITS, normalizeClassCode } from '../src/utils/khmer.ts';
import { getNowDateTime, normalizeName } from './store.ts';
import {
  buildCandidateCsvUrls,
  discoverTabsFromStudentLink,
  extractGidFromUrl,
  fetchUrlSafely,
  normalizeFetchedPayloadToDelimited,
  validateStudentSheetUrl,
  type DiscoveredSheetTab,
} from './studentSheetSync.ts';

export interface ParsedExamTabImportSummary {
  periodKey: string;
  periodLabel: string;
  gid: string;
  sheetName: string;
  success: boolean;
  message: string;
  classesUpdated: string[];
  matchedStudents: number;
  unmatchedRows: number;
  subjectCount: number;
}

export interface SyncExamLinkResult {
  success: boolean;
  message: string;
  config: ExamLiveSheetConfig;
  importedSheetsCount: number;
  importedScoresCount: number;
  periodSummaries: ParsedExamTabImportSummary[];
  updatedExams: HomeroomExamSheet[];
}

function toLatinNum(raw: string): string {
  return String(raw || '').replace(/[០-៩]/g, (ch) => {
    const idx = KH_DIGITS.indexOf(ch);
    return idx !== -1 ? String(idx) : ch;
  });
}

function normalizeTextForMatch(raw: string): string {
  return toLatinNum(String(raw || ''))
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function suggestPeriodKeyForTabName(tabName: string): string {
  const norm = normalizeTextForMatch(tabName);
  if (!norm) return '';

  // Skip obvious metadata / summary / lookup tabs in auto-suggestion
  if (
    /^(0-|1-geip|2-students|2\.1-|2\.2-|3-លទ្ធផលគ្រូ|4-តារាងកិត្តិយស|4\.1-|4\.2-|5-pbc|6-កាលបរិច្ឆេទ|7-ពិនិត្យ|7\.1-|data$|score data|score boy|key$|ទំព័រដើម|ទិន្នន័យធ្វើផែនការ)/.test(
      norm
    )
  ) {
    return '';
  }
  if (norm.includes('លទ្ធផលប្រឡងឆមាស១+២') || norm.includes('score data')) return '';

  // Diagnostic / Pre-test
  if (
    norm.includes('តេស្តដើមឆ្នាំ') ||
    norm.includes('តេស្ដដើមឆ្នាំ') ||
    norm.includes('វិនិច្ឆ័យ') ||
    norm.includes('diagnostic') ||
    norm.includes('pre-test') ||
    norm.includes('pretest')
  ) {
    return 'DIAGNOSTIC';
  }

  // Standard / Quarter test / G6->7 test entry
  if (
    norm.includes('តេស្តស្តង់ដា') ||
    norm.includes('តេស្ដស្តង់ដា') ||
    norm.includes('ត្រីមាស') ||
    norm.includes('បញ្ចូលពិន្ទុ') ||
    norm.includes('standard test') ||
    norm.includes('quarter')
  ) {
    return 'STANDARD_TEST';
  }

  // Semester Exams (check before months)
  if (
    (norm.includes('ឆមាស') && /(?:ទី|លើកទី)?\s*1\b/.test(norm)) ||
    norm.includes('ឆមាស១') ||
    norm.includes('sem1') ||
    norm.includes('semester 1')
  ) {
    return 'SEM1_EXAM';
  }
  if (
    (norm.includes('ឆមាស') && /(?:ទី|លើកទី)?\s*2\b/.test(norm)) ||
    norm.includes('ឆមាស២') ||
    norm.includes('sem2') ||
    norm.includes('semester 2')
  ) {
    return 'SEM2_EXAM';
  }

  // Annual Exam / Full Year
  if (
    norm.includes('ប្រចាំឆ្នាំ') ||
    norm.includes('ដំណាច់ឆ្នាំ') ||
    norm.includes('annual') ||
    norm.includes('yearly')
  ) {
    return 'ANNUAL_EXAM';
  }

  // Months (Khmer & English)
  const monthMatchers: Array<[string, RegExp]> = [
    ['M11', /វិច្ឆិកា|nov(?:ember)?|\bm11\b/],
    ['M12', /ធ្នូ|dec(?:ember)?|\bm12\b/],
    ['M1', /មករា|jan(?:uary)?|\bm0?1\b/],
    ['M2', /កុម្ភៈ|feb(?:ruary)?|\bm0?2\b/],
    ['M3', /មីនា|mar(?:ch)?|\bm0?3\b/],
    ['M4', /មេសា|apr(?:il)?|\bm0?4\b/],
    ['M5', /ឧសភា|may|\bm0?5\b/],
    ['M6', /មិថុនា|jun(?:e)?|\bm0?6\b/],
    ['M7', /កក្កដា|jul(?:y)?|\bm0?7\b/],
    ['M8', /សីហា|aug(?:ust)?|\bm0?8\b/],
    ['M9', /កញ្ញា|sep(?:tember)?|\bm0?9\b/],
    ['M10', /តុលា|oct(?:ober)?|\bm10\b/],
  ];
  for (const [key, re] of monthMatchers) {
    if (re.test(norm)) return key;
  }

  return '';
}

export function suggestPeriodMappingsForTabs(tabs: DiscoveredSheetTab[]): ExamLiveSheetTabMapping[] {
  const usedPeriods = new Set<string>();
  const mappings: ExamLiveSheetTabMapping[] = [];
  for (const tab of tabs) {
    const periodKey = suggestPeriodKeyForTabName(tab.name);
    if (periodKey && !usedPeriods.has(periodKey)) {
      usedPeriods.add(periodKey);
      mappings.push({
        periodKey,
        gid: tab.gid,
        sheetName: tab.name,
      });
    }
  }
  return mappings;
}

function parseDelimitedTextToMatrix(rawText: string): string[][] {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  // Detect whether payload is TSV (tabs without CSV quotes structure) vs CSV
  const firstLine = cleaned.split(/\r?\n/, 1)[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      row.push(cur);
      cur = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && cleaned[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

function parseNumericScoreCell(raw: unknown): number | null {
  const str = toLatinNum(String(raw ?? ''))
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/,/g, '')
    .trim();
  if (!str) return null;
  if (/^#(?:DIV\/0!|N\/A|REF!|VALUE!|NAME\?|NUM!|ERROR!?)$/i.test(str)) return null;
  if (/^(?:-|—|–|គ្មាន|អវត្តមាន|abs|absent|x|null|nan)$/i.test(str)) return null;
  const match = str.match(/^-?\d+(?:\.\d+)?$/);
  if (!match) return null;
  const num = Number(match[0]);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function isSummaryOrStopHeader(headerText: string): boolean {
  const h = normalizeTextForMatch(headerText);
  if (!h) return false;
  return (
    h === 'eng-25' ||
    h.startsWith('eng-') ||
    h.includes('ពិន្ទុសរុប') ||
    h.includes('ពិន្ទុប្រឡង') ||
    h.includes('ពិន្ទុប្រចាំ') ||
    h.includes('សរុបរួម') ||
    h.includes('សរុបទាំង') ||
    h.includes('មធ្យមភាគ') ||
    h.startsWith('ម.ប្រ') ||
    h.startsWith('ម.ខែ') ||
    h.includes('និទ្ទេស') ||
    h.includes('ចំ.ថ្នាក់') ||
    h.includes('ចំណាត់ថ្នាក់') ||
    h.includes('សន្ទស្សន៍') ||
    h.includes('លទ្ធផល') ||
    h.includes('លីងភស្តុតាង') ||
    h === '✓' ||
    h === 'key' ||
    h === 'status' ||
    h === 'average' ||
    h === 'avg' ||
    h === 'total' ||
    h === 'rank' ||
    h === 'grade'
  );
}

function isMetadataColumnHeader(headerText: string): boolean {
  const h = normalizeTextForMatch(headerText);
  if (!h) return true;
  return (
    h === 'ល.រ' ||
    h === 'no' ||
    h === 'no.' ||
    h === '#' ||
    h.includes('កម្រិតថ្នាក់') ||
    h.includes('អត្តលេខ') ||
    h.includes('កូដgeip') ||
    h.includes('student id') ||
    h === 'id' ||
    h.includes('នាមត្រកូល') ||
    h.includes('នាមខ្លួន') ||
    h.includes('គោត្តនាម') ||
    h.includes('ឈ្មោះសិស្ស') ||
    h === 'ឈ្មោះ' ||
    h === 'name' ||
    h === 'studentname' ||
    h.includes('ភេទ') ||
    h === 'gender' ||
    h === 'sex' ||
    h.includes('ថ្នាក់ទី') ||
    h === 'ថ្នាក់' ||
    h === 'class' ||
    h === 'classname' ||
    h === 'ថ្ងៃ' ||
    h === 'ខែ' ||
    h === 'ឆ្នាំ' ||
    h.includes('ថ្ងៃខែឆ្នាំកំណើត') ||
    h.includes('មកពីសាលា') ||
    h.includes('ប្រភេទ') ||
    h.includes('ស្ថានភាព')
  );
}

function parseMaxScoreFromCell(raw: unknown): number | null {
  const str = toLatinNum(String(raw ?? '')).trim();
  if (!str) return null;
  const direct = Number(str);
  if (Number.isFinite(direct) && direct >= 5 && direct <= 500) return direct;
  const labeled = str.match(/(?:ពិន្ទុ|max)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
  if (labeled?.[1]) {
    const val = Number(labeled[1]);
    if (Number.isFinite(val) && val >= 5 && val <= 500) return val;
  }
  return null;
}

interface DetectedExamTable {
  headerRowIdx: number;
  idCol: number;
  fullNameCol: number;
  firstNameCol: number;
  lastNameCol: number;
  genderCol: number;
  classCol: number;
  gradeLevelCol: number;
  statusCol: number;
  subjectCols: Array<{ colIdx: number; name: string; maxScore: number }>;
  classDivisorLookup: Map<string, number>;
  explicitDivisor: number | null;
}

function detectExamTableStructure(matrix: string[][]): DetectedExamTable | null {
  let bestHeaderIdx = -1;
  let bestScore = -1;

  const limit = Math.min(matrix.length, 45);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r] || [];
    const normCells = row.map((c) => normalizeTextForMatch(c));
    let score = 0;
    const hasName = normCells.some(
      (c) =>
        c.includes('នាមត្រកូល និងនាមខ្លួន') ||
        c.includes('គោត្តនាម') ||
        c.includes('ឈ្មោះសិស្ស') ||
        c === 'ឈ្មោះ' ||
        c === 'name' ||
        c === 'studentname' ||
        c === 'នាមត្រកូល'
    );
    if (!hasName) continue;
    score += 10;
    if (normCells.some((c) => c.includes('អត្តលេខ') || c === 'id' || c.includes('កូដgeip'))) score += 5;
    if (normCells.some((c) => c.includes('ភេទ') || c === 'gender' || c === 'sex')) score += 4;
    if (normCells.some((c) => c.includes('ថ្នាក់ទី') || c === 'ថ្នាក់' || c === 'class')) score += 4;
    if (normCells.some((c) => c.includes('ភាសាខ្មែរ') || c.includes('គណិតវិទ្យា') || c.includes('រូបវិទ្យា'))) {
      score += 8;
    }
    const nameIdx = normCells.findIndex(
      (c) =>
        c.includes('នាមត្រកូល និងនាមខ្លួន') ||
        c.includes('គោត្តនាម') ||
        c.includes('ឈ្មោះសិស្ស') ||
        c === 'ឈ្មោះ' ||
        c === 'name' ||
        c === 'studentname' ||
        c === 'នាមត្រកូល'
    );
    if (nameIdx >= 0 && nameIdx <= 8) score += 6;
    const nextRow = matrix[r + 1] || [];
    const nextName = String(nextRow[nameIdx] || '').trim();
    const nextHasStudentName =
      Boolean(nextName) &&
      !/^(?:គោត្តនាម|ឈ្មោះ|នាមត្រកូល|សរុប|មធ្យមភាគ|ពិន្ទុអតិបរមា|មានទិន្នន័យ|key|divisor)/i.test(
        nextName
      );
    const nextNumericScores = nextRow
      .slice(Math.max(0, nameIdx + 1))
      .filter((c) => parseNumericScoreCell(c) !== null).length;
    if (nextHasStudentName && nextNumericScores >= 2) {
      score += 12;
    }
    if (score >= bestScore) {
      bestScore = score;
      bestHeaderIdx = r;
    }
  }

  if (bestHeaderIdx === -1) return null;

  const headerRow = matrix[bestHeaderIdx] || [];
  let idCol = -1;
  let fullNameCol = -1;
  let lastNameCol = -1;
  let firstNameCol = -1;
  let genderCol = -1;
  let classCol = -1;
  let gradeLevelCol = -1;
  let statusCol = -1;

  headerRow.forEach((cell, idx) => {
    const h = normalizeTextForMatch(cell);
    if (!h) return;
    if (idCol === -1 && (h.includes('អត្តលេខ') || h.includes('កូដgeip') || h === 'studentid' || h === 'id')) {
      idCol = idx;
    } else if (
      fullNameCol === -1 &&
      (h.includes('នាមត្រកូល និងនាមខ្លួន') ||
        h.includes('គោត្តនាម') ||
        h.includes('ឈ្មោះសិស្ស') ||
        h === 'ឈ្មោះ' ||
        h === 'studentname' ||
        h === 'name')
    ) {
      fullNameCol = idx;
    } else if (lastNameCol === -1 && h === 'នាមត្រកូល') {
      lastNameCol = idx;
    } else if (firstNameCol === -1 && h === 'នាមខ្លួន') {
      firstNameCol = idx;
    } else if (genderCol === -1 && (h.includes('ភេទ') || h === 'gender' || h === 'sex')) {
      genderCol = idx;
    } else if (classCol === -1 && (h === 'ថ្នាក់ទី' || h === 'ថ្នាក់' || h === 'class' || h === 'classname')) {
      classCol = idx;
    } else if (gradeLevelCol === -1 && h.includes('កម្រិតថ្នាក់')) {
      gradeLevelCol = idx;
    } else if (statusCol === -1 && h.includes('ស្ថានភាព')) {
      statusCol = idx;
    }
  });

  if (fullNameCol === -1 && (lastNameCol === -1 || firstNameCol === -1)) {
    return null;
  }

  // Determine where subject columns start (immediately after metadata columns, ignoring header rows 0..bestHeaderIdx-1)
  const metaMaxIdx = Math.max(idCol, fullNameCol, firstNameCol, lastNameCol, genderCol, classCol);
  const scanStart = Math.max(0, metaMaxIdx + 1);

  const subjectCols: Array<{ colIdx: number; name: string; maxScore: number }> = [];
  const seenSubjectNames = new Set<string>();
  const upperRows = [matrix[bestHeaderIdx - 1] || [], matrix[bestHeaderIdx - 2] || []];

  // Also check explicit DIVISOR in row above header (e.g. GEIP 3.1.5 row 14)
  let explicitDivisor: number | null = null;
  for (const ur of upperRows) {
    const divIdx = ur.findIndex((c) => normalizeTextForMatch(c) === 'divisor');
    if (divIdx !== -1) {
      const candidate = Number(toLatinNum(String(ur[divIdx + 1] || '')).trim());
      if (Number.isFinite(candidate) && candidate >= 1 && candidate <= 35) {
        explicitDivisor = candidate;
      }
    }
  }

  // Check GEIP 3.1.5 grade-level divisor lookup table in rows 0..bestHeaderIdx-1
  const classDivisorLookup = new Map<string, number>();
  for (let r = 0; r < bestHeaderIdx; r++) {
    const row = matrix[r] || [];
    const gradeCell = String(row[4] || '').trim();
    if (/ថ្នាក់ទី/.test(gradeCell)) {
      const val = Number(toLatinNum(String(row[25] || row[14] || '')).trim());
      if (Number.isFinite(val) && val >= 1 && val <= 35) {
        classDivisorLookup.set(normalizeTextForMatch(gradeCell), val);
      }
    }
  }

  for (let colIdx = scanStart; colIdx < headerRow.length; colIdx++) {
    const rawTitle = String(headerRow[colIdx] || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
    if (!rawTitle) continue;
    if (isSummaryOrStopHeader(rawTitle)) break;
    if (isMetadataColumnHeader(rawTitle)) continue;

    // Avoid accidental duplicate subject columns in same row
    let cleanName = rawTitle;
    if (seenSubjectNames.has(cleanName)) {
      cleanName = `${cleanName} (${colIdx})`;
    }
    seenSubjectNames.add(cleanName);

    let maxScore: number | null = null;
    for (const ur of upperRows) {
      maxScore = parseMaxScoreFromCell(ur[colIdx]);
      if (maxScore !== null) break;
    }
    subjectCols.push({
      colIdx,
      name: cleanName,
      maxScore: maxScore ?? getDefaultSubjectMaxScore(cleanName),
    });
  }

  // Fallback: if no subjects found after metaMaxIdx, scan all columns for non-metadata headers before stop word
  if (subjectCols.length === 0) {
    for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
      const rawTitle = String(headerRow[colIdx] || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
      if (!rawTitle) continue;
      if (isSummaryOrStopHeader(rawTitle)) break;
      if (isMetadataColumnHeader(rawTitle)) continue;
      let maxScore: number | null = null;
      for (const ur of upperRows) {
        maxScore = parseMaxScoreFromCell(ur[colIdx]);
        if (maxScore !== null) break;
      }
      subjectCols.push({
        colIdx,
        name: rawTitle,
        maxScore: maxScore ?? getDefaultSubjectMaxScore(rawTitle),
      });
    }
  }

  if (subjectCols.length === 0) return null;

  return {
    headerRowIdx: bestHeaderIdx,
    idCol,
    fullNameCol,
    firstNameCol,
    lastNameCol,
    genderCol,
    classCol,
    gradeLevelCol,
    statusCol,
    subjectCols,
    classDivisorLookup,
    explicitDivisor,
  };
}

function normalizeIdToken(raw: unknown): string {
  return toLatinNum(String(raw ?? ''))
    .trim()
    .replace(/^0+(?=\d)/, '')
    .toLowerCase();
}

function findMatchingStudent(
  students: StudentRecord[],
  studentIdRaw: string,
  studentNameRaw: string,
  classNameNorm: string
): StudentRecord | undefined {
  const idNorm = normalizeIdToken(studentIdRaw);
  const nameNorm = normalizeName(studentNameRaw);

  if (idNorm) {
    const byIdInClass = classNameNorm
      ? students.find(
          (s) =>
            normalizeClassCode(s.className) === classNameNorm &&
            (normalizeIdToken(s.studentId) === idNorm ||
              normalizeIdToken(s.profile?.geipId) === idNorm)
        )
      : undefined;
    if (byIdInClass) return byIdInClass;

    const byIdGlobal = students.find(
      (s) =>
        normalizeIdToken(s.studentId) === idNorm || normalizeIdToken(s.profile?.geipId) === idNorm
    );
    if (byIdGlobal) return byIdGlobal;
  }

  if (nameNorm) {
    if (classNameNorm) {
      const byNameInClass = students.find(
        (s) =>
          normalizeClassCode(s.className) === classNameNorm &&
          normalizeName(s.studentName) === nameNorm
      );
      if (byNameInClass) return byNameInClass;
    }

    const byNameGlobal = students.find((s) => normalizeName(s.studentName) === nameNorm);
    if (byNameGlobal) return byNameGlobal;
  }

  return undefined;
}

function syncMonthlyGradeEntriesForSheet(
  db: DatabaseSchema,
  academicYear: string,
  sheet: HomeroomExamSheet
): void {
  const monthMatch = sheet.periodKey.match(/^M(\d{1,2})$/);
  if (!monthMatch) return;
  const monthCode = monthMatch[1].padStart(2, '0');
  const normCls = normalizeClassCode(sheet.className);
  const totalMax = sheet.subjects.reduce((acc, s) => acc + s.maxScore, 0);
  const maxAvg = totalMax > 0 ? totalMax / sheet.divisor : 50;

  for (const rowVal of Object.values(sheet.rows || {})) {
    const stuName = String(rowVal?.studentName || '').trim();
    const stuId = String(rowVal?.studentId || '').trim();
    if (!stuName) continue;

    let grade = '';
    if (rowVal?.studentStatus === 'បោះបង់') {
      grade = 'X';
    } else {
      let sum = 0;
      let count = 0;
      for (const sub of sheet.subjects) {
        const v = rowVal?.scores?.[sub.name];
        if (v !== '' && v !== undefined && v !== null && !Number.isNaN(Number(v))) {
          sum += Number(v);
          count += 1;
        }
      }
      if (count > 0) {
        const avg = sum / (sheet.divisor || 1);
        const pct = (avg / (maxAvg || 50)) * 100;
        grade =
          pct >= 90 ? 'A' : pct >= 80 ? 'B' : pct >= 70 ? 'C' : pct >= 60 ? 'D' : pct >= 50 ? 'E' : 'F';
      }
    }

    if (!grade) continue;
    const mIdx = db.studentMonthly.findIndex(
      (m) =>
        String(m.academicYear || '').trim() === academicYear &&
        String(m.month || '').trim() === monthCode &&
        normalizeClassCode(m.className) === normCls &&
        normalizeName(m.studentName || '') === normalizeName(stuName)
    );
    if (mIdx !== -1) {
      db.studentMonthly[mIdx].grade = grade;
    } else {
      db.studentMonthly.push({
        academicYear,
        month: monthCode,
        className: sheet.className,
        studentId: stuId,
        studentName: stuName,
        grade,
        absent: 0,
      });
    }
  }
}

export function importExamMatrixIntoDb(
  db: DatabaseSchema,
  matrix: string[][],
  options: {
    academicYear: string;
    periodKey: string;
    gid: string;
    sheetName: string;
    targetClass?: string;
    allowedClasses?: string[]; // when non-admin homeroom teacher syncs
    updatedBy?: string;
  }
): {
  summary: ParsedExamTabImportSummary;
  updatedExams: HomeroomExamSheet[];
} {
  const periodLabel = getPeriodLabel(options.periodKey);
  const detected = detectExamTableStructure(matrix);
  if (!detected) {
    return {
      summary: {
        periodKey: options.periodKey,
        periodLabel,
        gid: options.gid,
        sheetName: options.sheetName,
        success: false,
        message: `Tab «${options.sheetName || options.gid}» មិនមានក្បាលតារាងពិន្ទុសិស្ស (ឈ្មោះសិស្ស + មុខវិជ្ជា) ទេ!`,
        classesUpdated: [],
        matchedStudents: 0,
        unmatchedRows: 0,
        subjectCount: 0,
      },
      updatedExams: [],
    };
  }

  const targetClassNorm =
    options.targetClass && options.targetClass !== 'ALL'
      ? normalizeClassCode(options.targetClass)
      : '';
  const allowedClassSet = options.allowedClasses?.length
    ? new Set(options.allowedClasses.map((c) => normalizeClassCode(c)))
    : null;

  interface ClassBucket {
    displayClassName: string;
    gradeLevelRaw: string;
    rows: Array<{
      studentKey: string;
      studentId: string;
      studentName: string;
      studentStatus: HomeroomStudentStatus;
      scores: Record<string, number | ''>;
    }>;
    subjectHasValue: Set<string>;
    subjectHasPositiveValue: Set<string>;
  }

  const buckets = new Map<string, ClassBucket>();
  let matchedStudents = 0;
  let unmatchedRows = 0;

  for (let r = detected.headerRowIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rawFullName =
      detected.fullNameCol !== -1
        ? String(row[detected.fullNameCol] || '').trim()
        : `${String(row[detected.lastNameCol] || '').trim()} ${String(
            row[detected.firstNameCol] || ''
          ).trim()}`.trim();

    if (!rawFullName) continue;
    // Skip summary / instruction / formula-placeholder rows
    if (/^(?:សរុប|មធ្យមភាគ|ភាគរយ|គ្មានទិន្នន័យ|មានទិន្នន័យ|#)/.test(rawFullName)) continue;

    const rawId = detected.idCol !== -1 ? String(row[detected.idCol] || '').trim() : '';
    const rawClass =
      detected.classCol !== -1 ? String(row[detected.classCol] || '').trim() : '';
    const rawGradeLevel =
      detected.gradeLevelCol !== -1 ? String(row[detected.gradeLevelCol] || '').trim() : '';

    // Collect numeric scores for this student row
    const rowScores: Record<string, number | ''> = {};
    let numericCount = 0;
    for (const sub of detected.subjectCols) {
      const val = parseNumericScoreCell(row[sub.colIdx]);
      if (val !== null) {
        rowScores[sub.name] = val;
        numericCount++;
      } else {
        rowScores[sub.name] = '';
      }
    }
    if (numericCount === 0) continue;

    const classNormFromRow = rawClass ? normalizeClassCode(rawClass) : '';
    const matchedStu = findMatchingStudent(
      db.studentsInfor || [],
      rawId,
      rawFullName,
      classNormFromRow || targetClassNorm
    );

    const resolvedClassDisplay =
      matchedStu?.className ||
      rawClass ||
      (options.targetClass && options.targetClass !== 'ALL' ? options.targetClass : '');
    const resolvedClassNorm = normalizeClassCode(resolvedClassDisplay);
    if (!resolvedClassNorm) {
      unmatchedRows++;
      continue;
    }

    if (targetClassNorm && resolvedClassNorm !== targetClassNorm) continue;
    if (allowedClassSet && !allowedClassSet.has(resolvedClassNorm)) continue;

    if (matchedStu) matchedStudents++;
    else unmatchedRows++;

    const studentKey = matchedStu
      ? matchedStu.id || matchedStu.studentId || matchedStu.studentName
      : rawId || rawFullName;
    const studentId = matchedStu?.studentId || matchedStu?.id || rawId || studentKey;
    const studentName = matchedStu?.studentName || rawFullName;

    const statusText = detected.statusCol !== -1 ? String(row[detected.statusCol] || '').trim() : '';
    const studentStatus: HomeroomStudentStatus =
      statusText.includes('បោះបង់')
        ? 'បោះបង់'
        : matchedStu
        ? getDefaultStudentStatus(matchedStu)
        : 'រៀនជាក់ស្ដែង';

    let bucket = buckets.get(resolvedClassNorm);
    if (!bucket) {
      bucket = {
        displayClassName: resolvedClassDisplay,
        gradeLevelRaw: rawGradeLevel,
        rows: [],
        subjectHasValue: new Set<string>(),
        subjectHasPositiveValue: new Set<string>(),
      };
      buckets.set(resolvedClassNorm, bucket);
    }

    for (const sub of detected.subjectCols) {
      const v = rowScores[sub.name];
      if (v !== '' && v !== undefined) {
        bucket.subjectHasValue.add(sub.name);
        if (Number(v) > 0) bucket.subjectHasPositiveValue.add(sub.name);
      }
    }

    bucket.rows.push({
      studentKey,
      studentId,
      studentName,
      studentStatus,
      scores: rowScores,
    });
  }

  if (buckets.size === 0) {
    return {
      summary: {
        periodKey: options.periodKey,
        periodLabel,
        gid: options.gid,
        sheetName: options.sheetName,
        success: false,
        message: `Tab «${options.sheetName || options.gid}» មិនមានពិន្ទុសិស្សសម្រាប់ថ្នាក់ដែលបានជ្រើសទេ (ឬគ្រប់ប្រអប់ពិន្ទុទទេ)!`,
        classesUpdated: [],
        matchedStudents,
        unmatchedRows,
        subjectCount: 0,
      },
      updatedExams: [],
    };
  }

  if (!Array.isArray(db.homeroomExams)) db.homeroomExams = [];
  const updatedExams: HomeroomExamSheet[] = [];
  const classesUpdated: string[] = [];
  let maxSubjectCount = 0;
  const nowDt = getNowDateTime();

  for (const [normCls, bucket] of buckets.entries()) {
    // Keep subjects that actually have values in this class; prefer positive-score subjects if there are plenty,
    // while keeping zero-filled active subjects that exist in all rows if none were skipped.
    const activeSubjects: HomeroomSubjectConfig[] = detected.subjectCols
      .filter((s) => bucket.subjectHasPositiveValue.has(s.name) || bucket.subjectHasValue.has(s.name))
      .map((s) => ({ name: s.name, maxScore: s.maxScore }));

    if (activeSubjects.length === 0) continue;
    maxSubjectCount = Math.max(maxSubjectCount, activeSubjects.length);

    // Filter out zero-placeholder unused subjects when a class has a clear active subset + all-zero extra subjects
    // (Wait: in 3.1.5 Grade 7, optional Grade 11-12 subjects like សេដ្ឋកិច្ច/កសិកម្ម are filled with 0;
    // keep them ONLY if they have >0 anywhere in the class OR if fewer than 6 subjects have >0)
    const positiveSubjects = activeSubjects.filter((s) => bucket.subjectHasPositiveValue.has(s.name));
    const finalSubjects = positiveSubjects.length >= 3 ? positiveSubjects : activeSubjects;
    const finalSubjectNames = new Set(finalSubjects.map((s) => s.name));

    const lookupDiv = bucket.gradeLevelRaw
      ? detected.classDivisorLookup.get(normalizeTextForMatch(bucket.gradeLevelRaw))
      : undefined;
    const recDivisor = computeRecommendedDivisor(finalSubjects);
    const divisor =
      lookupDiv && lookupDiv >= 1 && lookupDiv <= 30
        ? lookupDiv
        : detected.explicitDivisor && detected.explicitDivisor >= 1 && detected.explicitDivisor <= 30
        ? detected.explicitDivisor
        : recDivisor;
    const maxAvg = computeMaxPossibleAvg(finalSubjects, divisor);
    const passThreshold = Math.round((maxAvg / 2) * 100) / 100;

    const existingIdx = db.homeroomExams.findIndex(
      (s) =>
        String(s.academicYear || '').trim() === options.academicYear &&
        normalizeClassCode(s.className) === normCls &&
        s.periodKey === options.periodKey
    );
    const existingSheet = existingIdx !== -1 ? db.homeroomExams[existingIdx] : undefined;

    const rowsMap: Record<string, HomeroomStudentExamRow> = {
      ...(existingSheet?.rows || {}),
    };
    for (const r of bucket.rows) {
      const filteredScores: Record<string, number | ''> = {};
      for (const sub of finalSubjects) {
        filteredScores[sub.name] = r.scores[sub.name] ?? '';
      }
      rowsMap[r.studentKey] = {
        studentId: r.studentId,
        studentName: r.studentName,
        scores: {
          ...(rowsMap[r.studentKey]?.scores || {}),
          ...filteredScores,
        },
        studentStatus: r.studentStatus,
        passOverride: rowsMap[r.studentKey]?.passOverride || '',
      };
    }

    // Merge subject list without losing existing manually added subjects if any
    const mergedSubjects = [...finalSubjects];
    for (const oldSub of existingSheet?.subjects || []) {
      if (!finalSubjectNames.has(oldSub.name)) {
        mergedSubjects.push(oldSub);
      }
    }

    const nextSheet: HomeroomExamSheet = {
      id: `${options.academicYear}__${normCls}__${options.periodKey}`,
      academicYear: options.academicYear,
      className: bucket.displayClassName,
      periodKey: options.periodKey,
      subjects: mergedSubjects,
      divisor,
      passThreshold,
      gradeScale: existingSheet?.gradeScale || 'BOTH',
      rows: rowsMap,
      updatedAt: nowDt,
      updatedBy: options.updatedBy || 'Google Sheet Sync',
    };

    if (existingIdx !== -1) {
      db.homeroomExams[existingIdx] = nextSheet;
    } else {
      db.homeroomExams.push(nextSheet);
    }

    syncMonthlyGradeEntriesForSheet(db, options.academicYear, nextSheet);
    updatedExams.push(nextSheet);
    classesUpdated.push(bucket.displayClassName);
  }

  const totalScoresImported = buckets.size
    ? Array.from(buckets.values()).reduce((sum, b) => sum + b.rows.length, 0)
    : 0;

  return {
    summary: {
      periodKey: options.periodKey,
      periodLabel,
      gid: options.gid,
      sheetName: options.sheetName,
      success: updatedExams.length > 0,
      message:
        updatedExams.length > 0
          ? `បានទាញ ${periodLabel} (${options.sheetName || `gid=${options.gid}`})៖ ${updatedExams.length} ថ្នាក់ • ${totalScoresImported} សិស្ស`
          : `មិនមានទិន្នន័យត្រូវបានបញ្ចូលពី Tab «${options.sheetName || options.gid}» ទេ!`,
      classesUpdated,
      matchedStudents,
      unmatchedRows,
      subjectCount: maxSubjectCount,
    },
    updatedExams,
  };
}

export async function syncExamTabsFromLink(
  db: DatabaseSchema,
  params: {
    url: string;
    academicYear: string;
    mappings: ExamLiveSheetTabMapping[];
    targetClass?: string;
    allowedClasses?: string[];
    updatedBy?: string;
    saveConfig?: boolean;
    discoveredTabs?: DiscoveredSheetTab[];
  }
): Promise<SyncExamLinkResult> {
  const cleanUrl = String(params.url || '').trim();
  const checked = validateStudentSheetUrl(cleanUrl);
  if (!checked.valid || !checked.url) {
    const errMsg = checked.reason || 'តំណ Link Google Sheet មិនត្រឹមត្រូវ!';
    const prev = db.settings.examLiveSheet;
    const cfg: ExamLiveSheetConfig = {
      url: cleanUrl,
      discoveredTabs: prev?.discoveredTabs || [],
      tabMappings: params.mappings || prev?.tabMappings || [],
      classScope: params.targetClass || prev?.classScope || 'ALL',
      lastSyncedAt: getNowDateTime(),
      lastStatus: 'error',
      lastMessage: errMsg,
    };
    return {
      success: false,
      message: errMsg,
      config: cfg,
      importedSheetsCount: 0,
      importedScoresCount: 0,
      periodSummaries: [],
      updatedExams: [],
    };
  }

  let discoveredTabs = params.discoveredTabs || [];
  if (discoveredTabs.length === 0) {
    const disc = await discoverTabsFromStudentLink(cleanUrl);
    if (disc.success && disc.tabs.length > 0) {
      discoveredTabs = disc.tabs;
    }
  }

  let mappings = (params.mappings || []).filter(
    (m) => m && m.periodKey && (m.gid || m.sheetName)
  );
  if (mappings.length === 0 && discoveredTabs.length > 0) {
    mappings = suggestPeriodMappingsForTabs(discoveredTabs);
  }
  if (mappings.length === 0) {
    const fallbackGid = extractGidFromUrl(cleanUrl);
    if (fallbackGid) {
      const tabObj = discoveredTabs.find((t) => t.gid === fallbackGid);
      const suggested = tabObj ? suggestPeriodKeyForTabName(tabObj.name) : '';
      mappings = [
        {
          periodKey: suggested || 'M11',
          gid: fallbackGid,
          sheetName: tabObj?.name || '',
        },
      ];
    }
  }

  if (mappings.length === 0) {
    const msg = 'សូមជ្រើសរើសយ៉ាងហោចណាស់ ១ Tab ដើម្បីទាញពិន្ទុ!';
    return {
      success: false,
      message: msg,
      config: {
        url: cleanUrl,
        discoveredTabs,
        tabMappings: [],
        classScope: params.targetClass || 'ALL',
        lastSyncedAt: getNowDateTime(),
        lastStatus: 'error',
        lastMessage: msg,
      },
      importedSheetsCount: 0,
      importedScoresCount: 0,
      periodSummaries: [],
      updatedExams: [],
    };
  }

  const periodSummaries: ParsedExamTabImportSummary[] = [];
  const allUpdatedExams: HomeroomExamSheet[] = [];
  let totalStudentScores = 0;

  for (const mapping of mappings) {
    const gidCandidates = mapping.gid
      ? buildCandidateCsvUrls(cleanUrl, '', mapping.gid)
      : [];
    const nameCandidates = mapping.sheetName
      ? buildCandidateCsvUrls(cleanUrl, mapping.sheetName, mapping.gid)
      : [];
    const candidateUrls = Array.from(
      new Set([
        ...gidCandidates,
        ...nameCandidates,
        ...buildCandidateCsvUrls(cleanUrl, mapping.sheetName, mapping.gid),
      ])
    );
    let fetchedText = '';
    let fetchErr = '';
    let sawHtml = false;

    for (const candidate of candidateUrls) {
      const res = await fetchUrlSafely(candidate);
      if (!res.ok) {
        fetchErr = res.error || `HTTP ${res.status}`;
        continue;
      }
      const normalized = normalizeFetchedPayloadToDelimited(res.text);
      if (normalized.isHtml) {
        sawHtml = true;
        fetchErr = 'Google Sheet មិនទាន់បើកសិទ្ធិ «Anyone with the link (Viewer)» ទេ!';
        continue;
      }
      if (!normalized.delimitedText.trim()) {
        fetchErr = 'Tab នេះទទេ គ្មានទិន្នន័យ!';
        continue;
      }
      fetchedText = normalized.delimitedText;
      break;
    }

    if (!fetchedText) {
      periodSummaries.push({
        periodKey: mapping.periodKey,
        periodLabel: getPeriodLabel(mapping.periodKey),
        gid: mapping.gid,
        sheetName: mapping.sheetName,
        success: false,
        message: sawHtml
          ? 'Google Sheet មិនទាន់បើកសិទ្ធិ Share -> Anyone with the link (Viewer) ទេ!'
          : fetchErr || 'មិនអាចទាញ Tab នេះបានទេ!',
        classesUpdated: [],
        matchedStudents: 0,
        unmatchedRows: 0,
        subjectCount: 0,
      });
      continue;
    }

    const matrix = parseDelimitedTextToMatrix(fetchedText);
    const { summary, updatedExams } = importExamMatrixIntoDb(db, matrix, {
      academicYear: params.academicYear,
      periodKey: mapping.periodKey,
      gid: mapping.gid,
      sheetName: mapping.sheetName,
      targetClass: params.targetClass,
      allowedClasses: params.allowedClasses,
      updatedBy: params.updatedBy,
    });
    periodSummaries.push(summary);
    if (summary.success) {
      allUpdatedExams.push(...updatedExams);
      totalStudentScores += updatedExams.reduce(
        (acc, sh) => acc + Object.keys(sh.rows || {}).length,
        0
      );
    }
  }

  const succeededTabs = periodSummaries.filter((p) => p.success);
  const nowDt = getNowDateTime();
  const overallSuccess = succeededTabs.length > 0;
  const summaryMsg = overallSuccess
    ? `បានទាញពិន្ទុ/តេស្តពី Link ជោគជ័យ៖ ${succeededTabs.length}/${periodSummaries.length} Tab (${allUpdatedExams.length} តារាងថ្នាក់ • ${totalStudentScores} កំណត់ត្រាសិស្ស)`
    : periodSummaries[0]?.message || 'មិនអាចទាញទិន្នន័យពិន្ទុពី Tab ដែលបានជ្រើសបានទេ!';

  const prevCfg = db.settings.examLiveSheet;
  const nextCfg: ExamLiveSheetConfig = {
    url: cleanUrl,
    discoveredTabs: discoveredTabs.length > 0 ? discoveredTabs : prevCfg?.discoveredTabs || [],
    tabMappings:
      params.saveConfig !== false ? mappings : prevCfg?.tabMappings || mappings,
    classScope: params.targetClass || prevCfg?.classScope || 'ALL',
    lastSyncedAt: nowDt,
    lastStatus: overallSuccess ? 'synced' : 'error',
    lastMessage: summaryMsg,
    lastImportedSheetsCount: allUpdatedExams.length,
    lastImportedScoresCount: totalStudentScores,
  };

  if (params.saveConfig !== false) {
    db.settings.examLiveSheet = nextCfg;
  }

  if (overallSuccess) {
    if (!Array.isArray(db.operationLogs)) db.operationLogs = [];
    db.operationLogs.unshift({
      id: `OP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowDt,
      module: 'គ្រូបន្ទុកថ្នាក់ (ពិន្ទុ និងតេស្ត)',
      method: 'POST',
      path: '/api/homeroom/exams/live-sheet/sync',
      actor: params.updatedBy || 'Google Sheet Sync',
      summary: summaryMsg,
    });
    if (db.operationLogs.length > 2000) {
      db.operationLogs = db.operationLogs.slice(0, 2000);
    }
  }

  return {
    success: overallSuccess,
    message: summaryMsg,
    config: nextCfg,
    importedSheetsCount: allUpdatedExams.length,
    importedScoresCount: totalStudentScores,
    periodSummaries,
    updatedExams: allUpdatedExams,
  };
}
