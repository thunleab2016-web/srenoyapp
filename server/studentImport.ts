import fs from 'fs';
import path from 'path';
import type { DatabaseSchema, LinkFieldEntry, StudentRecord, StructuredAddress } from '../src/types.ts';
import { cleanKhmerText, normalizeName } from './masterImport.ts';
import {
  buildVillageAddressLookup,
  formatCambodiaAddress,
  hasAnyAddressPart,
  parseCambodiaAddress,
} from '../src/utils/cambodiaAddress.ts';
import { normalizeGenderValue } from '../src/utils/khmer.ts';

export { normalizeGenderValue };

const STUDENT_ATTACHMENT_PATH = path.resolve(
  process.cwd(),
  'public',
  'assets',
  'aistudio',
  'Paste_November_18__2026_-_10_30PM_11af3893'
);

const SEED_STUDENT_ID_RE = /^S2026-0(0[1-9]|1[0-2])$/;

function sanitizeCell(val: unknown): string {
  const s = cleanKhmerText(String(val ?? '')).trim();
  if (!s || s === '#N/A' || s === 'N/A') return '';
  return s;
}

function sanitizeOptional(val: unknown): string {
  const s = sanitizeCell(val);
  if (!s) return '';
  const low = s.toLowerCase();
  if (
    low === 'គ្មាន' ||
    low === 'មិនមាន' ||
    low === '0' ||
    low === '-' ||
    low === '--' ||
    low === 'none' ||
    low === 'n/a'
  ) {
    return '';
  }
  return s;
}

const CANONICAL_IMPORT_STUDENT_STATUSES = new Set([
  'សិស្សថ្មី',
  'សិស្សឡើងថ្នាក់',
  'សិស្សផ្ទេរចូល',
  'សិស្សផ្ទេរចេញ',
  'សិស្សចូលរៀនឡើងវិញ',
  'សិស្សត្រួតថ្នាក់',
  'សិស្សបោះបង់',
  'ឡើងថ្នាក់',
  'ផ្ទេរចូល',
  'ផ្ទេរចេញ',
  'ចូលរៀនឡើងវិញ',
  'ត្រួតថ្នាក់',
  'បោះបង់',
]);

function normalizeImportedStudentStatus(rawSt: string, rawDrop?: string): string | undefined {
  const s = sanitizeOptional(rawSt);
  const d = sanitizeOptional(rawDrop);
  const pick = (val: string): string | undefined => {
    if (!val) return undefined;
    const compact = val.replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
    if (compact.includes('បោះបង់') || compact.includes('ឈប់រៀន') || compact.includes('លាឈប់')) {
      return 'សិស្សបោះបង់';
    }
    if (compact.includes('ផ្ទេរចេញ') || compact.includes('ផ្លាស់ចេញ') || compact.includes('ដូរចេញ')) {
      return 'សិស្សផ្ទេរចេញ';
    }
    if (compact.includes('ផ្ទេរចូល') || compact.includes('ផ្លាស់ចូល') || compact.includes('ដូរចូល')) {
      return 'សិស្សផ្ទេរចូល';
    }
    if (
      compact.includes('ចូលរៀនឡើងវិញ') ||
      compact.includes('រៀនឡើងវិញ') ||
      compact.includes('ឡើងវិញ')
    ) {
      return 'សិស្សចូលរៀនឡើងវិញ';
    }
    if (compact.includes('ត្រួត')) {
      return 'សិស្សត្រួតថ្នាក់';
    }
    if (compact.includes('សិស្សថ្មី') || compact.includes('ចូលថ្មី') || compact === 'ថ្មី') {
      return 'សិស្សថ្មី';
    }
    if (compact.includes('ឡើងថ្នាក់')) {
      return 'សិស្សឡើងថ្នាក់';
    }
    return val;
  };
  if (d && d.replace(/[\s\u200B-\u200D\uFEFF]+/g, '').includes('បោះបង់')) {
    return 'សិស្សបោះបង់';
  }
  return pick(s);
}

function toAsciiDigits(val: string): string {
  const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  return val.replace(/[០-៩]/g, (ch) => {
    const idx = khDigits.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

export function normalizeStudentDob(rawDob: string, rawAge?: string): string {
  const cleaned = toAsciiDigits(sanitizeCell(rawDob)).replace(/\s+/g, '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return cleaned;
  }

  // Handle D-MMM-YYYY or DD-MMM-YYYY (e.g. "2-Apr-2008", "10-Feb-2010")
  const dmmmy = cleaned.match(/^(\d{1,2})[-/\s]+([A-Za-z]{3,9})[-/\s]+(\d{4})$/);
  if (dmmmy) {
    const month = MONTH_NAME_MAP[dmmmy[2].toLowerCase()];
    if (month) {
      const day = dmmmy[1].padStart(2, '0');
      const year = dmmmy[3];
      return `${year}-${month}-${day}`;
    }
  }

  // Handle DD/MM/YYYY, D/M/YYYY, DD/-MM/YYYY (e.g. "24/-08/2013"), DD.MM.YYYY
  const dmy = cleaned.match(/^(\d{1,2})[/.-]+-?(\d{1,2})[/.-]+(\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }

  // Fallback from age column (e.g. line 1507 has dob="08", age="18")
  const ageNum = parseInt(toAsciiDigits(sanitizeCell(rawAge)), 10);
  if (!Number.isNaN(ageNum) && ageNum >= 5 && ageNum <= 35) {
    const birthYear = new Date().getFullYear() - ageNum;
    return `${birthYear}-01-01`;
  }

  if (/^\d{2}$/.test(cleaned)) {
    return `20${cleaned}-01-01`;
  }

  return cleaned;
}

export interface ParsedStudentInput {
  rowOrder: number;
  studentId: string;
  studentName: string;
  gender: string;
  dob: string;
  className: string;
  parentPhone: string;
  address: string;
  values: string[];
  profile: {
    orphan: string;
    poverty: string;
    familyDiff: string;
    disability: string;
    health: string;
    healthProfile?: StudentRecord['profile']['healthProfile'];
    studentStatus?: string;
    classTrack?: string;
    scholarshipType?: string;
    note?: string;
    birthPlace?: StructuredAddress;
    currentAddress?: StructuredAddress;
    geipId?: string;
    nameLatin?: string;
    nationality?: string;
    ethnicity?: string;
    religion?: string;
    studentPhone?: string;
    fatherPhone?: string;
    motherPhone?: string;
    guardianName?: string;
    guardianJob?: string;
    guardianPhone?: string;
    guardianRelation?: string;
    poorCardNo?: string;
    previousSchool?: string;
    previousClass?: string;
    residenceType?: string;
    distanceToSchool?: string;
    shift?: string;
    enrollmentDate?: string;
    slowLearnerSupport?: string;
    pisaEligibleNote?: string;
    linkFields?: LinkFieldEntry[];
  };
}

/**
 * RFC-4180 compliant delimited parser supporting both Tab-separated (TSV)
 * and Comma-separated (CSV) files, including quoted multi-line fields and escaped quotes.
 */
export function parseDelimitedMatrix(rawText: string): string[][] {
  const input = String(rawText || '').replace(/^\uFEFF/, '');
  if (!input.trim()) return [];

  // Detect delimiter outside quotes from the first ~10 non-empty logical slices
  let tabCount = 0;
  let commaCount = 0;
  let inQ = false;
  let seenLines = 0;
  for (let i = 0; i < input.length && seenLines < 10; i++) {
    const ch = input[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (!inQ) {
      if (ch === '\t') tabCount++;
      else if (ch === ',') commaCount++;
      else if (ch === '\n') seenLines++;
    }
  }
  const delimiter = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => sanitizeCell(c) !== ''));
}

function normHeaderToken(raw: unknown): string {
  return sanitizeCell(raw)
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\([a-z0-9]+\)/gi, '')
    .replace(/\s+/g, '');
}

function normalizeClassToken(raw: unknown): string {
  const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
  return sanitizeCell(raw)
    .replace(/^ថ្នាក់ទី\s*/i, '')
    .replace(/^ថ្នាក់\s*/i, '')
    .replace(/[០-៩]/g, (ch) => {
      const idx = khDigits.indexOf(ch);
      return idx >= 0 ? String(idx) : ch;
    })
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function buildForwardFilledGroupHeaders(row: unknown[], width: number): string[] {
  const out: string[] = [];
  let last = '';
  for (let i = 0; i < width; i++) {
    const val = sanitizeCell(row?.[i]);
    if (val) {
      last = val;
      out.push(val);
    } else {
      out.push(last);
    }
  }
  return out;
}

export function parseStudentTsvText(rawText: string): ParsedStudentInput[] {
  const matrix = parseDelimitedMatrix(rawText);
  if (matrix.length === 0) return [];

  const results: ParsedStudentInput[] = [];
  let seq = 0;

  // Detect header row inside first 25 rows.
  // Note: Multi-row headers (like GEIP 3.0 R2 group header + R3 column headers) can match both;
  // prefer the row with explicit column headers (អត្តលេខ, នាមត្រកូល, ភេទ, ថ្នាក់ទី) and later row index.
  let headerRowIdx = -1;
  let headerTokens: string[] = [];
  let bestScore = -1;
  for (let r = 0; r < Math.min(matrix.length, 25); r++) {
    const tokens = matrix[r].map(normHeaderToken);
    const hasNameCol = tokens.some(
      (t) =>
        t.includes('គោត្តនាម') ||
        t.includes('នាមត្រកូល') ||
        t.includes('ឈ្មោះសិស្ស') ||
        t.includes('studentname') ||
        t.includes('fullname') ||
        t === 'ឈ្មោះ'
    );
    const hasClassOrId = tokens.some(
      (t) =>
        t.includes('ថ្នាក់') ||
        t.includes('class') ||
        t.includes('អត្តលេខ') ||
        t.includes('studentid')
    );
    if (hasNameCol && hasClassOrId) {
      let score = 0;
      if (tokens.some((t) => t.includes('អត្តលេខ') || t.includes('studentid'))) score += 3;
      if (tokens.some((t) => t === 'ភេទ' || t === 'gender' || t === 'sex')) score += 3;
      if (tokens.some((t) => t.includes('នាមត្រកូល')) && tokens.some((t) => t.includes('នាមខ្លួន'))) score += 3;
      if (tokens.some((t) => t === 'ថ្នាក់ទី' || t === 'ថ្នាក់' || t === 'class')) score += 2;
      if (tokens.filter(Boolean).length >= 5) score += 1;
      if (score >= bestScore) {
        bestScore = score;
        headerRowIdx = r;
        headerTokens = tokens;
      }
    }
  }

  const rawHeaderRow = headerRowIdx !== -1 ? matrix[headerRowIdx] : [];
  const rawGroupRow = headerRowIdx > 0 ? matrix[headerRowIdx - 1] : [];
  const maxWidth = Math.max(
    rawHeaderRow.length,
    rawGroupRow.length,
    ...matrix.slice(0, 30).map((r) => r.length)
  );
  const forwardRawGroup =
    headerRowIdx > 0 ? buildForwardFilledGroupHeaders(rawGroupRow, maxWidth) : new Array(maxWidth).fill('');
  const groupTokens: string[] = forwardRawGroup.map(normHeaderToken);

  const isExcluded = (t: string, excludePreds: string[]) =>
    excludePreds.some((ex) => t.includes(ex));

  // Always prioritize exact match -> prefix match -> substring match to prevent 'ប្រភេទ...' matching 'ភេទ'
  const findCol = (preds: string[], excludePreds: string[] = []): number => {
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t === p && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t.startsWith(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    for (const p of preds) {
      const idx = headerTokens.findIndex((t) => t && t.includes(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const findColWithGroupFallback = (preds: string[], excludePreds: string[] = []): number => {
    const direct = findCol(preds, excludePreds);
    if (direct !== -1) return direct;
    if (groupTokens.length === 0) return -1;
    for (const p of preds) {
      const idx = groupTokens.findIndex((t) => t && t.includes(p) && !isExcluded(t, excludePreds));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const findSplitAddrPart = (partPreds: string[], groupRegex: RegExp, directSuffixRegex?: RegExp): number => {
    for (let i = 0; i < headerTokens.length; i++) {
      const ht = headerTokens[i] || '';
      const gt = groupTokens[i] || '';
      if (!ht) continue;
      if (partPreds.some((p) => ht === p || ht.startsWith(p) || ht.includes(p))) {
        if (groupRegex.test(gt) || (directSuffixRegex && directSuffixRegex.test(ht))) {
          return i;
        }
      }
    }
    return -1;
  };

  // Whenever a header row exists, always use the header-driven mapper so shifted/extra GEIP columns never mis-index Gender (e.g. col 4)
  if (headerRowIdx !== -1) {
    const colId = findCol(['អត្តលេខសិស្ស', 'អត្តលេខ', 'studentid', 'studentcode', 'id'], ['geip']);
    const colGeipId = findCol(['geip-id', 'geipid', 'លេខកូដgeip', 'កូដgeip']);
    const colSurname = findCol(['នាមត្រកូល', 'គោត្តនាម', 'surname', 'lastname'], ['និងនាម', '-នាម', 'ឡាតាំង']);
    const colGiven = findCol(['នាមខ្លួន', 'givenname', 'firstname', 'ឈ្មោះ'], ['ឡាតាំង', 'សាលា', 'ឪពុក', 'ម្ដាយ', 'ម្តាយ', 'ជំងឺ', 'ថ្នាក់', 'អាណាព្យាបាល']);
    const colFullName = findCol(
      [
        'គោត្តនាមនិងនាម',
        'គោត្តនាម-នាម',
        'នាមត្រកូលនិងនាមខ្លួន',
        'ឈ្មោះសិស្ស',
        'studentname',
        'fullname',
        'namekh',
        'name',
      ],
      ['ឡាតាំង', 'latin', 'សាលា']
    );
    const colNameLatin = findCol(['អក្សរឡាតាំង', 'ឈ្មោះឡាតាំង', 'namelatin', 'latinname', 'englishname', 'latin']);
    const colHonorific = findCol(['នាមសព្ទ', 'ងារ', 'title', 'prefix']);
    const colGender = findCol(
      ['ភេទសិស្ស', 'ភេទ', 'gender', 'sex'],
      ['ប្រភេទ', 'ប្រភេទថ្នាក់', 'ប្រភេទសិស្ស', 'ប្រភេទក្រីក្រ', 'ប្រភេទពិការ', 'ប្រភេទប័ណ្ណ', 'ប្រភេទបណ្ណ', 'ប្រភេទអាហារូបករណ៍']
    );
    const colFemaleCheck = colGender < 0 ? findCol(['ស្រី', 'female']) : -1;
    const colDob = findCol(['ថ្ងៃខែឆ្នាំកំណើត', 'ថ្ងៃកំណើត', 'dd/mm/yyyy', 'dob', 'birthdate', 'birthday']);
    const colDobDay = findCol(['ថ្ងៃdd', 'ថ្ងៃ'], ['ប្រឡង', 'pisa', 'កំណើត', 'ចូល']);
    const colDobMonth = findCol(['ខែmm', 'ខែ'], ['ប្រឡង', 'pisa']);
    const colDobYear = findCol(['ឆ្នាំyyyy', 'ឆ្នាំ'], ['ប្រឡង', 'pisa', 'សិក្សា']);
    const colAge = findCol(['អាយុ', 'age']);
    const colClass = findCol(
      ['ឈ្មោះថ្នាក់', 'ថ្នាក់ទី', 'ថ្នាក់', 'classname', 'class', 'grade'],
      ['ប្រភេទថ្នាក់', 'កម្រិតថ្នាក់', 'ចំនួនថ្នាក់', 'ថ្នាក់ចាស់', 'បរិយាបន្ន']
    );
    const colHasDataValues = (colIdx: number): boolean => {
      if (colIdx < 0) return false;
      const limit = Math.min(matrix.length, headerRowIdx + 120);
      for (let rr = headerRowIdx + 1; rr < limit; rr++) {
        if (sanitizeOptional(matrix[rr]?.[colIdx])) return true;
      }
      return false;
    };

    const rawUpperHeaderRows: string[][] = [];
    for (let up = 1; up <= 2; up++) {
      if (headerRowIdx - up >= 0) {
        rawUpperHeaderRows.push((matrix[headerRowIdx - up] || []).map(normHeaderToken));
      }
    }

    const findStudentTypeCol = (): number => {
      const candidates: number[] = [];
      const addCandidate = (idx: number) => {
        if (idx >= 0 && !candidates.includes(idx)) candidates.push(idx);
      };
      const typeExclude = [
        'ថ្នាក់',
        'ក្រីក្រ',
        'ពិការ',
        'ប័ណ្ណ',
        'បណ្ណ',
        'អាហារូបករណ៍',
        'ជំងឺ',
        'រស់នៅ',
        'ស្នាក់នៅ',
        'លិខិត',
        'សៀវភៅ',
      ];
      // 1) Direct header row matches for ប្រភេទសិស្ស / studenttype
      const strictPreds = ['ប្រភេទសិស្ស', 'ប្រភេទនៃសិស្ស', 'ប្រភេទចុះឈ្មោះ', 'studenttype'];
      for (const p of strictPreds) {
        headerTokens.forEach((t, i) => {
          if (t && (t === p || t.startsWith(p) || t.includes(p)) && !isExcluded(t, typeExclude)) {
            addCandidate(i);
          }
        });
      }
      // 2) Vertically merged upper header rows where headerTokens[i] is blank
      for (const upTokens of rawUpperHeaderRows) {
        for (const p of strictPreds) {
          upTokens.forEach((t, i) => {
            if (t && !headerTokens[i] && (t === p || t.startsWith(p) || t.includes(p)) && !isExcluded(t, typeExclude)) {
              addCandidate(i);
            }
          });
        }
      }
      // 3) Standalone ប្រភេទ header (excluding ប្រភេទថ្នាក់, ប្រភេទក្រីក្រ, etc.)
      headerTokens.forEach((t, i) => {
        if (t && (t === 'ប្រភេទ' || t.startsWith('ប្រភេទ')) && !isExcluded(t, typeExclude)) {
          addCandidate(i);
        }
      });
      for (const upTokens of rawUpperHeaderRows) {
        upTokens.forEach((t, i) => {
          if (t && !headerTokens[i] && (t === 'ប្រភេទ' || t.startsWith('ប្រភេទ')) && !isExcluded(t, typeExclude)) {
            addCandidate(i);
          }
        });
      }

      const populatedHeaderMatch = candidates.find((c) => colHasDataValues(c));
      if (populatedHeaderMatch !== undefined) return populatedHeaderMatch;

      // 4) Data-driven fallback: scan columns whose cell values match Khmer student status/type keywords
      const statusValueRe =
        /^(?:សិស្ស)?(?:ថ្មី|ចូលថ្មី|ឡើងថ្នាក់|ផ្ទេរចូល|ផ្ទេរចេញ|ចូលរៀនឡើងវិញ|រៀនឡើងវិញ|ត្រួតថ្នាក់|បោះបង់)/;
      const excludedCols = new Set(
        [colId, colGeipId, colSurname, colGiven, colFullName, colNameLatin, colHonorific, colGender, colDob, colAge, colClass].filter(
          (c) => c >= 0
        )
      );
      let bestCol = -1;
      let bestHits = 0;
      const scanLimit = Math.min(matrix.length, headerRowIdx + 150);
      for (let c = 0; c < maxWidth; c++) {
        if (excludedCols.has(c)) continue;
        const ht = headerTokens[c] || '';
        if (ht.includes('ប្រភេទថ្នាក់') || ht.includes('ជម្រើសថ្នាក់')) continue;
        let hits = 0;
        for (let rr = headerRowIdx + 1; rr < scanLimit; rr++) {
          const compact = sanitizeOptional(matrix[rr]?.[c]).replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
          if (compact && statusValueRe.test(compact)) hits++;
        }
        if (hits > bestHits) {
          bestHits = hits;
          bestCol = c;
        }
      }
      if (bestCol >= 0 && bestHits > 0) return bestCol;

      return candidates[0] ?? -1;
    };

    const colStudentType = findStudentTypeCol();
    const colStatusFallback = findCol(
      ['ស្ថានភាពសិស្ស', 'ស្ថានភាព', 'status'],
      ['រស់នៅ', 'សុខភាព', 'អាហារូបត្ថម្ភ', 'កំព្រា', 'គ្រួសារ']
    );
    const colDropStatus = findCol(['ស្ថានភាពសិស្ស'], ['រស់នៅ']);
    const colTrack = findCol(['ប្រភេទថ្នាក់', 'ជម្រើសថ្នាក់', 'classtrack', 'track']);
    const colNationality = findCol(['សញ្ជាតិ', 'nationality']);
    const colEthnicity = findCol(['ជនជាតិ', 'ethnicity']);
    const colReligion = findCol(['សាសនា', 'religion']);
    const colBirthPlace = findColWithGroupFallback(['ទីកន្លែងកំណើត', 'birthplace', 'pob']);
    const colBpVillage = findSplitAddrPart(['ភូមិ', 'village'], /កំណើត|birth/, /កំណើត/);
    const colBpCommune = findSplitAddrPart(['ឃុំ', 'សង្កាត់', 'commune'], /កំណើត|birth/, /កំណើត/);
    const colBpDistrict = findSplitAddrPart(['ស្រុក', 'ក្រុង', 'ខណ្ឌ', 'district'], /កំណើត|birth/, /កំណើត/);
    const colBpProvince = findSplitAddrPart(['ខេត្ត', 'រាជធានី', 'province'], /កំណើត|birth/, /កំណើត/);

    const colStuPhone = findCol(
      [
        'លេខទូរស័ព្ទសិស្ស',
        'ទូរស័ព្ទសិស្ស',
        'ទូរសព្ទសិស្ស',
        'studentphone',
        'លេខទូរស័ព្ទផ្ទាល់',
        'លេខទូរសព្ទ',
        'លេខទូរស័ព្ទ',
        'ទូរស័ព្ទ',
        'ទូរសព្ទ',
        'លេខទូស័ព្ទ',
        'phone',
        'tel',
      ],
      ['ឪពុក', 'ម្ដាយ', 'ម្តាយ', 'អាណាព្យាបាល', 'guardian']
    );
    const colAddress = findCol(
      ['អាសយដ្ឋានបច្ចុប្បន្ន', 'ទីលំនៅបច្ចុប្បន្ន', 'អាសយដ្ឋាន', 'ភូមិ', 'address', 'village'],
      ['កំណើត']
    );
    const colAdVillage = findSplitAddrPart(['ភូមិ', 'village'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
    const colAdCommune = findSplitAddrPart(['ឃុំ', 'សង្កាត់', 'commune'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
    const colAdDistrict = findSplitAddrPart(['ស្រុក', 'ក្រុង', 'ខណ្ឌ', 'district'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);
    const colAdProvince = findSplitAddrPart(['ខេត្ត', 'រាជធានី', 'province'], /បច្ចុប្បន្ន|ទីលំនៅ|អាសយដ្ឋាន|current|address/, /បច្ចុប្បន្ន/);

    const colOrphan = findCol(['កំព្រា', 'orphan']);
    const colPoverty = findCol(['ប្រភេទក្រីក្រ', 'បណ្ណក្រីក្រ', 'ក្រីក្រ', 'poverty', 'poor'], ['លេខប័ណ្ណ', 'លេខបណ្ណ']);
    const colPoorCard = findCol(['លេខប័ណ្ណក្រីក្រ', 'លេខបណ្ណក្រីក្រ', 'លេខប័ណ្ណ', 'លេខបណ្ណ', 'cardno'], ['ធានារ៉ាបរង']);
    const colDisab = findCol(['ប្រភេទពិការភាព', 'ពិការភាព', 'ពិការ', 'disability']);
    const colDiseaseName = findCol(['ឈ្មោះជំងឺ']);
    const colHealth = findCol(['បញ្ហាសុខភាព', 'សុខភាព', 'ជំងឺ', 'health'], ['ជំងឺដែលអាច']);
    const colFamilyDiff = findCol(['គ្រួសារជួបការលំបាក', 'មកពីគ្រួសារ', 'គ្រួសារលំបាក', 'family']);
    const colWeight = findCol(['ទម្ងន់', 'weight']);
    const colHeight = findCol(['កម្ពស់', 'height']);
    const colNutrition = findCol(['លទ្ធផលវាយតម្លៃ', 'អាហារូបត្ថម្ភ']);
    const colFatherName = findCol(['ឈ្មោះឪពុក', 'ឪពុក', 'fathername'], ['មុខរបរ', 'ទូរស', 'ទូស']);
    let colFatherJob = findCol(['មុខរបរឪពុក', 'fatherjob']);
    let colFatherPhone = findCol(['ទូរសព្ទឪពុក', 'ទូរស័ព្ទឪពុក', 'លេខទូរស័ព្ទឪពុក', 'fatherphone']);
    if (colFatherName >= 0) {
      if (colFatherJob < 0 && headerTokens[colFatherName + 1]?.includes('មុខរបរ')) {
        colFatherJob = colFatherName + 1;
      }
      if (
        colFatherPhone < 0 &&
        /ទូរ?សព្ទ|ទូស័ព្ទ|phone/.test(headerTokens[colFatherName + 2] || '')
      ) {
        colFatherPhone = colFatherName + 2;
      }
    }
    const colMotherName = findCol(
      ['ឈ្មោះម្ដាយ', 'ឈ្មោះម្តាយ', 'ម្ដាយ', 'ម្តាយ', 'mothername'],
      ['មុខរបរ', 'ទូរស', 'ទូស']
    );
    let colMotherJob = findCol(['មុខរបរម្ដាយ', 'មុខរបរម្តាយ', 'motherjob']);
    let colMotherPhone = findCol(['ទូរសព្ទម្ដាយ', 'ទូរស័ព្ទម្តាយ', 'លេខទូរស័ព្ទម្ដាយ', 'លេខទូរស័ព្ទម្តាយ', 'motherphone']);
    if (colMotherName >= 0) {
      if (colMotherJob < 0 && headerTokens[colMotherName + 1]?.includes('មុខរបរ')) {
        colMotherJob = colMotherName + 1;
      }
      if (
        colMotherPhone < 0 &&
        /ទូរ?សព្ទ|ទូស័ព្ទ|phone/.test(headerTokens[colMotherName + 2] || '')
      ) {
        colMotherPhone = colMotherName + 2;
      }
    }
    const colGuardianName = findCol(
      ['ឈ្មោះអាណាព្យាបាល', 'អាណាព្យាបាល', 'guardianname'],
      ['មុខរបរ', 'ទូរស', 'ទូស', 'ត្រូវជា', 'ទំនាក់ទំនង']
    );
    let colGuardianJob = findCol(['មុខរបរអាណាព្យាបាល', 'guardianjob']);
    let colGuardianPhone = findCol(['ទូរសព្ទអាណាព្យាបាល', 'ទូរស័ព្ទអាណាព្យាបាល', 'លេខទូរស័ព្ទអាណាព្យាបាល', 'guardianphone']);
    if (colGuardianName >= 0) {
      if (colGuardianJob < 0 && headerTokens[colGuardianName + 1]?.includes('មុខរបរ')) {
        colGuardianJob = colGuardianName + 1;
      }
      if (
        colGuardianPhone < 0 &&
        /ទូរ?សព្ទ|ទូស័ព្ទ|phone/.test(headerTokens[colGuardianName + 2] || '')
      ) {
        colGuardianPhone = colGuardianName + 2;
      }
    }
    const colGuardianRelation = findCol(['ត្រូវជា', 'ទំនាក់ទំនងអាណាព្យាបាល', 'relation']);
    const colPrevSchool = findCol(['មកពីសាលា', 'សាលាចាស់', 'គ្រឹះស្ថានមុន', 'previousschool']);
    const colPrevClass = findCol(['ថ្នាក់ចាស់', 'previousclass']);
    const colResidenceType = findCol(['ស្ថានភាពរស់នៅ', 'ការស្នាក់នៅ', 'ទីកន្លែងស្នាក់នៅ', 'residencetype']);
    const colDistance = findCol(['ចម្ងាយពីសាលា', 'ចម្ងាយ', 'distance']);
    const colShift = findCol(['វេនសិក្សា', 'វេន', 'shift']);
    const colEnrollmentDate = findCol(['ថ្ងៃចូលរៀន', 'ថ្ងៃចុះឈ្មោះ', 'enrollmentdate']);
    const colSlowLearner = findCol(['យឺតយ៉ាវ', 'ការសិក្សាយឺត', 'បន្ថែមម៉ោង', 'slowlearner']);
    const colPisaNote = findCol(['pisa']);
    const colScholarship = findCol(['អាហារូបករណ៍', 'scholarship']);
    const colNote = findCol(['កំណត់សម្គាល់', 'ផ្សេងៗ', 'note', 'remark']);

    // Build clean column display labels for linkFields (combine group header + column header if distinct)
    const columnLabels: string[] = [];
    for (let c = 0; c < maxWidth; c++) {
      const ch = sanitizeCell(rawHeaderRow[c]);
      const gh = sanitizeCell(forwardRawGroup[c]);
      if (ch && gh && gh !== ch && !ch.includes(gh) && !gh.includes(ch)) {
        columnLabels.push(`${gh} — ${ch}`);
      } else {
        columnLabels.push(ch || gh || `ជួរឈរ ${c + 1}`);
      }
    }

    const normalizeImportedStatus = (rawType: string, rawFallbackSt: string, rawDrop?: string): string | undefined => {
      const explicitType = sanitizeOptional(rawType);
      if (explicitType) {
        return normalizeImportedStudentStatus(explicitType);
      }
      return normalizeImportedStudentStatus(rawFallbackSt, rawDrop);
    };

    const normalizeImportedTrack = (rawTr: string): string | undefined => {
      const t = sanitizeOptional(rawTr);
      if (!t) return undefined;
      if (t.includes('សង្គម')) return 'ថ្នាក់សង្គម';
      if (t.includes('វិទ្យាសាស្ត្រ') || t.includes('វិទ្យាសាស្ដ្រ')) return 'ថ្នាក់វិទ្យាសាស្ត្រ';
      if (t.includes('វិជ្ជាជីវៈ')) return 'ថ្នាក់វិជ្ជាជីវៈ';
      return undefined;
    };

    const normalizeImportedPoverty = (rawPov: string, rawCard: string): string => {
      let base = sanitizeOptional(rawPov);
      if (base) {
        if (/ក្រ\s*[១1](?!\d)/.test(base)) base = 'ក្រីក្រ១';
        else if (/ក្រ\s*[២2](?!\d)/.test(base)) base = 'ក្រីក្រ២';
        else if (/បណ្ណ?ហានិភ័យ/.test(base)) base = 'ងាយរងហានិភ័យ';
      }
      const card = sanitizeOptional(rawCard);
      return base
        ? card && !base.includes(card)
          ? `${base} (${card})`
          : base
        : card;
    };

    for (let r = headerRowIdx + 1; r < matrix.length; r++) {
      const cols = matrix[r];
      const surname = colSurname >= 0 ? sanitizeCell(cols[colSurname]) : '';
      const given =
        colGiven >= 0 && colGiven !== colSurname && colGiven !== colFullName
          ? sanitizeCell(cols[colGiven])
          : '';
      const fullRaw = colFullName >= 0 ? sanitizeCell(cols[colFullName]) : '';
      const studentName = (
        surname && given
          ? `${surname} ${given}`
          : fullRaw || `${surname} ${given}`
      )
        .replace(/\s+/g, ' ')
        .trim();
      const className = colClass >= 0 ? normalizeClassToken(cols[colClass]) : '';
      if (!studentName || !className || className.includes('ថ្នាក់ទី')) continue;

      seq++;
      const primaryId = colId >= 0 ? sanitizeCell(cols[colId]) : '';
      const geipId = colGeipId >= 0 ? sanitizeCell(cols[colGeipId]) : '';
      const studentId = primaryId || geipId || `S-${String(seq).padStart(4, '0')}`;
      const genderRaw = colGender >= 0 ? sanitizeCell(cols[colGender]) : '';
      const honorificRaw = colHonorific >= 0 ? sanitizeCell(cols[colHonorific]) : '';
      let gender: 'ស្រី' | 'ប្រុស' = normalizeGenderValue(genderRaw || honorificRaw);
      if (!genderRaw && colFemaleCheck >= 0) {
        const fMark = sanitizeCell(cols[colFemaleCheck]).toLowerCase();
        if (fMark && fMark !== '0' && fMark !== '-' && fMark !== 'គ្មាន') {
          gender = 'ស្រី';
        }
      }

      let dob = '';
      if (colDobYear >= 0 && colDobMonth >= 0 && colDobDay >= 0) {
        const y = parseInt(toAsciiDigits(sanitizeCell(cols[colDobYear])), 10);
        const m = parseInt(toAsciiDigits(sanitizeCell(cols[colDobMonth])), 10);
        const d = parseInt(toAsciiDigits(sanitizeCell(cols[colDobDay])), 10);
        if (y >= 1990 && y <= 2030 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
          dob = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
      }
      if (!dob) {
        dob = normalizeStudentDob(
          colDob >= 0 ? cols[colDob] || '' : '',
          colAge >= 0 ? cols[colAge] || '' : ''
        );
      }

      const stuPhone = colStuPhone >= 0 ? sanitizeOptional(cols[colStuPhone]) : '';
      const fatherPhone = colFatherPhone >= 0 ? sanitizeOptional(cols[colFatherPhone]) : '';
      const motherPhone = colMotherPhone >= 0 ? sanitizeOptional(cols[colMotherPhone]) : '';
      const guardianPhone = colGuardianPhone >= 0 ? sanitizeOptional(cols[colGuardianPhone]) : '';
      const parentPhone = [fatherPhone, motherPhone, guardianPhone, stuPhone].find(Boolean) || '';

      const bpFromSplit: StructuredAddress = {
        village: colBpVillage >= 0 ? sanitizeOptional(cols[colBpVillage]) : '',
        commune: colBpCommune >= 0 ? sanitizeOptional(cols[colBpCommune]) : '',
        district: colBpDistrict >= 0 ? sanitizeOptional(cols[colBpDistrict]) : '',
        province: colBpProvince >= 0 ? sanitizeOptional(cols[colBpProvince]) : '',
      };
      const birthPlaceRaw = colBirthPlace >= 0 ? sanitizeOptional(cols[colBirthPlace]) : '';
      const parsedBirthPlace = hasAnyAddressPart(bpFromSplit)
        ? bpFromSplit
        : parseCambodiaAddress(birthPlaceRaw);

      const adFromSplit: StructuredAddress = {
        village: colAdVillage >= 0 ? sanitizeOptional(cols[colAdVillage]) : '',
        commune: colAdCommune >= 0 ? sanitizeOptional(cols[colAdCommune]) : '',
        district: colAdDistrict >= 0 ? sanitizeOptional(cols[colAdDistrict]) : '',
        province: colAdProvince >= 0 ? sanitizeOptional(cols[colAdProvince]) : '',
      };
      const addrRaw = colAddress >= 0 ? sanitizeOptional(cols[colAddress]) : '';
      const parsedCurrentAddr = hasAnyAddressPart(adFromSplit)
        ? adFromSplit
        : parseCambodiaAddress(addrRaw || formatCambodiaAddress(parsedBirthPlace) || birthPlaceRaw);
      const formattedAddr =
        formatCambodiaAddress(parsedCurrentAddr) || addrRaw || birthPlaceRaw;

      const fatherName = colFatherName >= 0 ? sanitizeOptional(cols[colFatherName]) : '';
      const fatherJob = colFatherJob >= 0 ? sanitizeOptional(cols[colFatherJob]) : '';
      const motherName = colMotherName >= 0 ? sanitizeOptional(cols[colMotherName]) : '';
      const motherJob = colMotherJob >= 0 ? sanitizeOptional(cols[colMotherJob]) : '';
      const guardianName = colGuardianName >= 0 ? sanitizeOptional(cols[colGuardianName]) : '';
      const guardianJob = colGuardianJob >= 0 ? sanitizeOptional(cols[colGuardianJob]) : '';
      const guardianRelation = colGuardianRelation >= 0 ? sanitizeOptional(cols[colGuardianRelation]) : '';

      const orphan = colOrphan >= 0 ? sanitizeOptional(cols[colOrphan]) : '';
      const poorCardNo = colPoorCard >= 0 ? sanitizeOptional(cols[colPoorCard]) : '';
      let poverty = normalizeImportedPoverty(
        colPoverty >= 0 ? cols[colPoverty] || '' : '',
        poorCardNo
      );

      const rawDisab = colDisab >= 0 ? sanitizeOptional(cols[colDisab]) : '';
      const diseaseRaw = colDiseaseName >= 0 ? sanitizeOptional(cols[colDiseaseName]) : '';
      let explicitHealth = colHealth >= 0 ? sanitizeOptional(cols[colHealth]) : '';
      if (explicitHealth === 'សុខភាពល្អ' || explicitHealth === 'ធម្មតា') {
        explicitHealth = '';
      }
      if (explicitHealth === 'មាន') {
        explicitHealth = diseaseRaw || 'ជំងឺផ្សេងៗ';
      } else if (diseaseRaw && !explicitHealth) {
        explicitHealth = diseaseRaw;
      }

      let health = explicitHealth;
      let disability = '';
      if (rawDisab) {
        if (rawDisab.includes('ជំងឺប្រចាំកាយ') || rawDisab.startsWith('សុខភាព/')) {
          if (!health) health = 'ជំងឺផ្សេងៗ';
        } else if (rawDisab.includes('គ្រួសារក្រីក្រ')) {
          if (!poverty) poverty = 'ក្រីក្រជាក់ស្ដែង';
        } else {
          disability = rawDisab;
        }
      }

      const familyDiff = colFamilyDiff >= 0 ? sanitizeOptional(cols[colFamilyDiff]) : '';

      const weightRaw = colWeight >= 0 ? toAsciiDigits(sanitizeOptional(cols[colWeight])) : '';
      const heightRaw = colHeight >= 0 ? toAsciiDigits(sanitizeOptional(cols[colHeight])) : '';
      const nutritionRaw = colNutrition >= 0 ? sanitizeOptional(cols[colNutrition]) : '';
      const weightNum = parseFloat(weightRaw);
      let heightNum = parseFloat(heightRaw);
      if (!Number.isNaN(heightNum) && heightNum > 0 && heightNum < 3) {
        heightNum = Math.round(heightNum * 100);
      }
      const parsedHealthProfile: StudentRecord['profile']['healthProfile'] | undefined =
        (!Number.isNaN(weightNum) && weightNum > 0) ||
        (!Number.isNaN(heightNum) && heightNum > 0) ||
        nutritionRaw
          ? {
              ...(weightNum > 0 ? { weightKg: weightNum } : {}),
              ...(heightNum > 0 ? { heightCm: heightNum } : {}),
              ...(nutritionRaw ? { nutritionStatus: nutritionRaw } : {}),
            }
          : undefined;

      const linkFields: LinkFieldEntry[] = [];
      for (let c = 0; c < Math.max(columnLabels.length, cols.length); c++) {
        const val = sanitizeCell(cols[c]);
        if (!val) continue;
        const lbl = columnLabels[c] || `ជួរឈរ ${c + 1}`;
        if (lbl === 'ល.រ' || lbl === 'លេខរៀង' || lbl === '#') continue;
        linkFields.push({ label: lbl, value: val });
      }

      const values = new Array(16).fill('');
      values[0] = studentId;
      values[1] = studentName;
      values[2] = gender;
      values[3] = dob;
      values[4] = className;
      values[5] = parentPhone;
      values[6] = formattedAddr;
      values[7] = fatherName;
      values[8] = fatherJob;
      values[9] = motherName;
      values[10] = motherJob;
      values[11] = orphan;
      values[12] = poverty;
      values[13] = disability;
      values[14] = health;
      values[15] = familyDiff;

      results.push({
        rowOrder: seq,
        studentId,
        studentName,
        gender,
        dob,
        className,
        parentPhone,
        address: formattedAddr,
        values,
        profile: {
          orphan,
          poverty,
          familyDiff,
          disability,
          health,
          ...(parsedHealthProfile ? { healthProfile: parsedHealthProfile } : {}),
          studentStatus: normalizeImportedStatus(
            colStudentType >= 0 ? cols[colStudentType] || '' : '',
            colStatusFallback >= 0 ? cols[colStatusFallback] || '' : '',
            colDropStatus >= 0 ? cols[colDropStatus] || '' : ''
          ),
          classTrack: normalizeImportedTrack(colTrack >= 0 ? cols[colTrack] || '' : ''),
          scholarshipType: colScholarship >= 0 ? sanitizeOptional(cols[colScholarship]) || undefined : undefined,
          note: colNote >= 0 ? sanitizeOptional(cols[colNote]) || undefined : undefined,
          birthPlace: hasAnyAddressPart(parsedBirthPlace) ? parsedBirthPlace : undefined,
          currentAddress: hasAnyAddressPart(parsedCurrentAddr) ? parsedCurrentAddr : undefined,
          geipId: geipId || undefined,
          nameLatin: colNameLatin >= 0 ? sanitizeOptional(cols[colNameLatin]) || undefined : undefined,
          nationality: colNationality >= 0 ? sanitizeOptional(cols[colNationality]) || undefined : undefined,
          ethnicity: colEthnicity >= 0 ? sanitizeOptional(cols[colEthnicity]) || undefined : undefined,
          religion: colReligion >= 0 ? sanitizeOptional(cols[colReligion]) || undefined : undefined,
          studentPhone: stuPhone || undefined,
          fatherPhone: fatherPhone || undefined,
          motherPhone: motherPhone || undefined,
          guardianName: guardianName || undefined,
          guardianJob: guardianJob || undefined,
          guardianPhone: guardianPhone || undefined,
          guardianRelation: guardianRelation || undefined,
          poorCardNo: poorCardNo || undefined,
          previousSchool: colPrevSchool >= 0 ? sanitizeOptional(cols[colPrevSchool]) || undefined : undefined,
          previousClass: colPrevClass >= 0 ? sanitizeOptional(cols[colPrevClass]) || undefined : undefined,
          residenceType: colResidenceType >= 0 ? sanitizeOptional(cols[colResidenceType]) || undefined : undefined,
          distanceToSchool: colDistance >= 0 ? sanitizeOptional(cols[colDistance]) || undefined : undefined,
          shift: colShift >= 0 ? sanitizeOptional(cols[colShift]) || undefined : undefined,
          enrollmentDate: colEnrollmentDate >= 0 ? sanitizeOptional(cols[colEnrollmentDate]) || undefined : undefined,
          slowLearnerSupport: colSlowLearner >= 0 ? sanitizeOptional(cols[colSlowLearner]) || undefined : undefined,
          pisaEligibleNote: colPisaNote >= 0 ? sanitizeOptional(cols[colPisaNote]) || undefined : undefined,
          ...(linkFields.length > 0 ? { linkFields } : {}),
        },
      });
    }
    return results;
  }

  for (const cols of matrix) {
    const c0 = sanitizeCell(cols[0]);
    const c1 = sanitizeCell(cols[1]);
    const c2 = sanitizeCell(cols[2]);

    // Skip header row
    if (
      c1.includes('អត្តលេខ') ||
      c0.includes('អត្តលេខ') ||
      c2.includes('នាមត្រកូល') ||
      c1.includes('គោត្តនាម')
    ) {
      continue;
    }

    // Format A: 23-column MoEYS school roster export (col 0 = row #, col 1 = studentId, col 2 = surname, col 3 = givenName, col 7 = className)
    const is23ColFormat =
      cols.length >= 16 &&
      (/^\d+$/.test(c0) || c0 === '') &&
      c1.length >= 4 &&
      Boolean(sanitizeCell(cols[7]));

    if (is23ColFormat) {
      seq++;
      const studentId = c1;
      const surname = c2;
      const givenName = sanitizeCell(cols[3]);
      const studentName = `${surname} ${givenName}`.replace(/\s+/g, ' ').trim();
      if (!studentName) continue;

      const genderRaw = sanitizeCell(cols[4]);
      const gender = normalizeGenderValue(genderRaw);
      const dob = normalizeStudentDob(cols[5] || '', cols[6] || '');
      const className = normalizeClassToken(cols[7]);

      const stuStatusRaw = sanitizeOptional(cols[8]);
      const stuPhone = sanitizeOptional(cols[10]);
      const orphan = sanitizeOptional(cols[11]);
      const povertyType = sanitizeOptional(cols[12]);
      const povertyCard = sanitizeOptional(cols[13]);
      const poverty = povertyType
        ? povertyCard
          ? `${povertyType} (${povertyCard})`
          : povertyType
        : '';

      const rawDisab = sanitizeOptional(cols[14]);
      const health = rawDisab === 'មានជំងឺប្រចាំកាយ' ? rawDisab : '';
      const disability = rawDisab && rawDisab !== 'មានជំងឺប្រចាំកាយ' ? rawDisab : '';
      const familyDiff = sanitizeOptional(cols[15]);

      const villageRaw = sanitizeCell(cols[16]);
      const birthPlaceRaw = sanitizeCell(cols[9]);
      const parsedBirthPlace = parseCambodiaAddress(birthPlaceRaw);
      const parsedCurrentAddr = parseCambodiaAddress(villageRaw || birthPlaceRaw);
      const formattedAddr = formatCambodiaAddress(parsedCurrentAddr) || villageRaw || birthPlaceRaw;

      const fatherName = sanitizeOptional(cols[17]);
      const fatherJob = sanitizeOptional(cols[18]);
      const fatherPhone = sanitizeOptional(cols[19]);
      const motherName = sanitizeOptional(cols[20]);
      const motherJob = sanitizeOptional(cols[21]);
      const motherPhone = sanitizeOptional(cols[22]);

      const parentPhone = [fatherPhone, motherPhone, stuPhone].find(Boolean) || '';

      const values = new Array(16).fill('');
      values[0] = studentId;
      values[1] = studentName;
      values[2] = gender;
      values[3] = dob;
      values[4] = className;
      values[5] = parentPhone;
      values[6] = formattedAddr;
      values[7] = fatherName;
      values[8] = fatherJob;
      values[9] = motherName;
      values[10] = motherJob;
      values[11] = orphan;
      values[12] = poverty;
      values[13] = disability;
      values[14] = health;
      values[15] = familyDiff;

      results.push({
        rowOrder: seq,
        studentId,
        studentName,
        gender,
        dob,
        className,
        parentPhone,
        address: formattedAddr,
        values,
        profile: {
          orphan,
          poverty,
          familyDiff,
          disability,
          health,
          studentStatus: normalizeImportedStudentStatus(stuStatusRaw),
          birthPlace: hasAnyAddressPart(parsedBirthPlace) ? parsedBirthPlace : undefined,
          currentAddress: hasAnyAddressPart(parsedCurrentAddr) ? parsedCurrentAddr : undefined,
          studentPhone: stuPhone || undefined,
          fatherPhone: fatherPhone || undefined,
          motherPhone: motherPhone || undefined,
          poorCardNo: povertyCard || undefined,
        },
      });
      continue;
    }

    // Format B: 16-column internal STUDENT_HEADERS format
    const studentName = c1 || c2;
    const className = normalizeClassToken(cols[4]);
    if (!studentName || !className) continue;

    seq++;
    const studentId = c0 || `S-${String(seq).padStart(4, '0')}`;
    const gender = normalizeGenderValue(sanitizeCell(cols[2]));
    const dob = normalizeStudentDob(cols[3] || '');
    const parentPhone = sanitizeOptional(cols[5]);
    const rawAddr = sanitizeOptional(cols[6]);
    const parsedAddr = parseCambodiaAddress(rawAddr);
    const address = formatCambodiaAddress(parsedAddr) || rawAddr;
    const orphan = sanitizeOptional(cols[11]);
    const poverty = sanitizeOptional(cols[12]);
    const disability = sanitizeOptional(cols[13]);
    const health = sanitizeOptional(cols[14]);
    const familyDiff = sanitizeOptional(cols[15]);

    const values = new Array(16).fill('');
    values[0] = studentId;
    values[1] = studentName;
    values[2] = gender;
    values[3] = dob;
    values[4] = className;
    values[5] = parentPhone;
    values[6] = address;
    values[7] = sanitizeOptional(cols[7]);
    values[8] = sanitizeOptional(cols[8]);
    values[9] = sanitizeOptional(cols[9]);
    values[10] = sanitizeOptional(cols[10]);
    values[11] = orphan;
    values[12] = poverty;
    values[13] = disability;
    values[14] = health;
    values[15] = familyDiff;

    results.push({
      rowOrder: seq,
      studentId,
      studentName,
      gender,
      dob,
      className,
      parentPhone,
      address,
      values,
      profile: {
        orphan,
        poverty,
        familyDiff,
        disability,
        health,
        currentAddress: hasAnyAddressPart(parsedAddr) ? parsedAddr : undefined,
      },
    });
  }

  return results;
}

export function importStudentSheetRows(
  db: DatabaseSchema,
  parsedRows: ParsedStudentInput[],
  options: { mode?: 'replace' | 'merge' } = {}
): { importedCount: number; createdCount: number; updatedCount: number; classCount: number } {
  const { mode = 'replace' } = options;
  if (!Array.isArray(parsedRows) || parsedRows.length === 0) {
    return { importedCount: 0, createdCount: 0, updatedCount: 0, classCount: 0 };
  }

  // Always drop seed dummy students S2026-001..S2026-012 & their dummy monthly sample rows
  db.studentMonthly = (db.studentMonthly || []).filter(
    (m) => !SEED_STUDENT_ID_RE.test(String(m.studentId || ''))
  );

  // Build existing non-seed lookup to preserve photos, health checkups, and custom school metadata
  const existingPool = (db.studentsInfor || []).filter(
    (s) => !SEED_STUDENT_ID_RE.test(String(s.studentId || ''))
  );
  const existingById = new Map<string, StudentRecord>();
  const existingByNameClass = new Map<string, StudentRecord>();
  for (const s of existingPool) {
    const sid = String(s.studentId || '').trim();
    if (sid && !existingById.has(sid)) existingById.set(sid, s);
    const ncKey = `${normalizeName(s.studentName || '')}|${String(s.className || '').trim().toUpperCase()}`;
    if (ncKey && !existingByNameClass.has(ncKey)) existingByNameClass.set(ncKey, s);
  }

  const mergeWithExistingProfile = (
    p: ParsedStudentInput,
    prev?: StudentRecord
  ): StudentRecord['profile'] => {
    const prevProf = prev?.profile || {};
    const mergedHealthProfile =
      prevProf.healthProfile || p.profile.healthProfile
        ? {
            ...(p.profile.healthProfile || {}),
            ...(prevProf.healthProfile || {}),
            weightKg: prevProf.healthProfile?.weightKg ?? p.profile.healthProfile?.weightKg,
            heightCm: prevProf.healthProfile?.heightCm ?? p.profile.healthProfile?.heightCm,
            nutritionStatus:
              prevProf.healthProfile?.nutritionStatus || p.profile.healthProfile?.nutritionStatus,
          }
        : undefined;
    const sanitizedPrevStatus =
      prevProf.studentStatus && CANONICAL_IMPORT_STUDENT_STATUSES.has(prevProf.studentStatus)
        ? prevProf.studentStatus
        : undefined;
    return {
      ...prevProf,
      ...p.profile,
      studentStatus: p.profile.studentStatus || sanitizedPrevStatus,
      classTrack: p.profile.classTrack || prevProf.classTrack,
      scholarshipType: p.profile.scholarshipType || prevProf.scholarshipType,
      note: p.profile.note || prevProf.note,
      healthProfile: mergedHealthProfile,
      photo: prevProf.photo,
      birthPlace: p.profile.birthPlace || prevProf.birthPlace,
      currentAddress: p.profile.currentAddress || prevProf.currentAddress,
      geipId: p.profile.geipId || prevProf.geipId,
      nameLatin: p.profile.nameLatin || prevProf.nameLatin,
      nationality: p.profile.nationality || prevProf.nationality,
      ethnicity: p.profile.ethnicity || prevProf.ethnicity,
      religion: p.profile.religion || prevProf.religion,
      studentPhone: p.profile.studentPhone || prevProf.studentPhone,
      fatherPhone: p.profile.fatherPhone || prevProf.fatherPhone,
      motherPhone: p.profile.motherPhone || prevProf.motherPhone,
      guardianName: p.profile.guardianName || prevProf.guardianName,
      guardianJob: p.profile.guardianJob || prevProf.guardianJob,
      guardianPhone: p.profile.guardianPhone || prevProf.guardianPhone,
      guardianRelation: p.profile.guardianRelation || prevProf.guardianRelation,
      poorCardNo: p.profile.poorCardNo || prevProf.poorCardNo,
      previousSchool: p.profile.previousSchool || prevProf.previousSchool,
      previousClass: p.profile.previousClass || prevProf.previousClass,
      residenceType: p.profile.residenceType || prevProf.residenceType,
      distanceToSchool: p.profile.distanceToSchool || prevProf.distanceToSchool,
      shift: p.profile.shift || prevProf.shift,
      enrollmentDate: p.profile.enrollmentDate || prevProf.enrollmentDate,
      slowLearnerSupport: p.profile.slowLearnerSupport || prevProf.slowLearnerSupport,
      pisaEligibleNote: p.profile.pisaEligibleNote || prevProf.pisaEligibleNote,
      linkFields: p.profile.linkFields ?? prevProf.linkFields,
    };
  };

  if (mode === 'replace') {
    let createdCount = 0;
    let updatedCount = 0;
    const usedIds = new Set<string>();

    const newRecords: StudentRecord[] = parsedRows.map((p, idx) => {
      const ncKey = `${normalizeName(p.studentName)}|${String(p.className || '').trim().toUpperCase()}`;
      const prev =
        (p.studentId ? existingById.get(String(p.studentId).trim()) : undefined) ||
        existingByNameClass.get(ncKey);
      if (prev) updatedCount++;
      else createdCount++;

      let candidateId = prev?.id || `STU-${String(idx + 1).padStart(4, '0')}`;
      if (usedIds.has(candidateId)) {
        candidateId = `STU-${String(idx + 1).padStart(4, '0')}-${Math.random().toString(36).slice(2, 5)}`;
      }
      usedIds.add(candidateId);

      return {
        id: candidateId,
        studentId: p.studentId || prev?.studentId || '',
        studentName: p.studentName,
        gender: p.gender,
        dob: p.dob || prev?.dob || '',
        className: p.className,
        parentPhone: p.parentPhone || prev?.parentPhone || '',
        address: p.address || prev?.address || '',
        values: p.values,
        profile: mergeWithExistingProfile(p, prev),
      };
    });

    db.studentsInfor = newRecords;
    const validIds = new Set<string>();
    const validNameClass = new Set<string>();
    for (const stu of newRecords) {
      if (stu.id) validIds.add(stu.id);
      if (stu.studentId) validIds.add(stu.studentId);
      validNameClass.add(`${normalizeName(stu.studentName)}|${String(stu.className || '').trim().toUpperCase()}`);
    }
    db.studentMonthly = (db.studentMonthly || []).filter(
      (m) =>
        validIds.has(String(m.studentId || '')) ||
        validNameClass.has(`${normalizeName(m.studentName || '')}|${String(m.className || '').trim().toUpperCase()}`)
    );
    db.studentDailyAttendance = (db.studentDailyAttendance || []).filter(
      (d) =>
        validIds.has(String(d.studentId || '')) ||
        validNameClass.has(`${normalizeName(d.studentName || '')}|${String(d.className || '').trim().toUpperCase()}`)
    );
    const classSet = new Set(newRecords.map((r) => r.className).filter(Boolean));
    return {
      importedCount: newRecords.length,
      createdCount,
      updatedCount,
      classCount: classSet.size,
    };
  }

  // Merge mode: remove seed placeholders first, then upsert by (studentId + className + normalized studentName)
  db.studentsInfor = existingPool;

  let createdCount = 0;
  let updatedCount = 0;
  let nextNum = db.studentsInfor.length + 1;

  for (const p of parsedRows) {
    const normTarget = normalizeName(p.studentName);
    const existingIdx = db.studentsInfor.findIndex(
      (s) =>
        (p.studentId && s.studentId && String(s.studentId).trim() === String(p.studentId).trim()) ||
        (s.className.toUpperCase() === p.className.toUpperCase() &&
          normalizeName(s.studentName) === normTarget &&
          (!p.studentId || !s.studentId || s.studentId === p.studentId))
    );

    if (existingIdx !== -1) {
      const existing = db.studentsInfor[existingIdx];
      db.studentsInfor[existingIdx] = {
        ...existing,
        studentId: p.studentId || existing.studentId,
        studentName: p.studentName,
        gender: p.gender,
        dob: p.dob || existing.dob,
        className: p.className,
        parentPhone: p.parentPhone || existing.parentPhone,
        address: p.address || existing.address,
        values: p.values,
        profile: mergeWithExistingProfile(p, existing),
      };
      updatedCount++;
    } else {
      db.studentsInfor.push({
        id: `STU-${String(nextNum++).padStart(4, '0')}`,
        studentId: p.studentId,
        studentName: p.studentName,
        gender: p.gender,
        dob: p.dob,
        className: p.className,
        parentPhone: p.parentPhone,
        address: p.address,
        values: p.values,
        profile: p.profile,
      });
      createdCount++;
    }
  }

  const classSet = new Set(db.studentsInfor.map((r) => r.className).filter(Boolean));
  return {
    importedCount: parsedRows.length,
    createdCount,
    updatedCount,
    classCount: classSet.size,
  };
}

export function importStudentsFromAttachment(db: DatabaseSchema): {
  importedCount: number;
  createdCount: number;
  updatedCount: number;
  classCount: number;
} {
  if (!fs.existsSync(STUDENT_ATTACHMENT_PATH)) {
    return { importedCount: 0, createdCount: 0, updatedCount: 0, classCount: 0 };
  }
  const raw = fs.readFileSync(STUDENT_ATTACHMENT_PATH, 'utf-8');
  const parsed = parseStudentTsvText(raw);
  if (!parsed.length) {
    return { importedCount: 0, createdCount: 0, updatedCount: 0, classCount: 0 };
  }
  return importStudentSheetRows(db, parsed, { mode: 'replace' });
}

/**
 * One-time idempotent migration that converts existing raw student addresses (Column G)
 * into structured { village, commune, district, province } AND populates structured birthPlace
 * from the source 23-column roster (col 9) if available.
 */
export function migrateExistingStudentAddresses(db: DatabaseSchema): {
  migratedCount: number;
  birthPlaceCount: number;
} {
  const students = db.studentsInfor || [];
  if (students.length === 0) return { migratedCount: 0, birthPlaceCount: 0 };

  // Load original birthPlace map from source roster attachment (if available)
  const birthPlaceByIdAndClass = new Map<string, string>();
  const birthPlaceByNameAndClass = new Map<string, string>();
  const allRawStrings: string[] = [];

  for (const s of students) {
    const rawAddr = String(s.address || s.values?.[6] || '').trim();
    if (rawAddr) allRawStrings.push(rawAddr);
  }

  if (fs.existsSync(STUDENT_ATTACHMENT_PATH)) {
    try {
      const raw = fs.readFileSync(STUDENT_ATTACHMENT_PATH, 'utf-8');
      const lines = raw
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      for (const line of lines) {
        const cols = line.split('\t');
        if (cols.length < 10) continue;
        const sid = sanitizeCell(cols[1]);
        const surname = sanitizeCell(cols[2]);
        const given = sanitizeCell(cols[3]);
        const cls = sanitizeCell(cols[7]).toUpperCase();
        const bp = sanitizeCell(cols[9]);
        const ad = sanitizeCell(cols[16]);
        if (!cls || sid.includes('អត្តលេខ')) continue;
        if (bp) {
          allRawStrings.push(bp);
          const fullName = normalizeName(`${surname} ${given}`);
          if (sid) birthPlaceByIdAndClass.set(`${sid}|${cls}`, bp);
          if (fullName) birthPlaceByNameAndClass.set(`${fullName}|${cls}`, bp);
        }
        if (ad) allRawStrings.push(ad);
      }
    } catch {
      // Ignore attachment read failure
    }
  }

  const villageLookup = buildVillageAddressLookup(allRawStrings);
  let migratedCount = 0;
  let birthPlaceCount = 0;

  for (const stu of students) {
    const profile = stu.profile || {};
    const cls = String(stu.className || '').trim().toUpperCase();
    const rawAddr = String(stu.address || stu.values?.[6] || '').trim();

    if (!hasAnyAddressPart(profile.currentAddress)) {
      const parsedAddr = parseCambodiaAddress(rawAddr, villageLookup);
      if (hasAnyAddressPart(parsedAddr)) {
        profile.currentAddress = parsedAddr;
        const formatted = formatCambodiaAddress(parsedAddr);
        if (formatted) {
          stu.address = formatted;
          if (Array.isArray(stu.values)) {
            while (stu.values.length < 16) stu.values.push('');
            stu.values[6] = formatted;
          }
        }
        migratedCount++;
      }
    }

    if (!hasAnyAddressPart(profile.birthPlace)) {
      const bpRaw =
        birthPlaceByIdAndClass.get(`${String(stu.studentId || '').trim()}|${cls}`) ||
        birthPlaceByNameAndClass.get(`${normalizeName(stu.studentName || '')}|${cls}`) ||
        '';
      if (bpRaw) {
        const parsedBp = parseCambodiaAddress(bpRaw, villageLookup);
        if (hasAnyAddressPart(parsedBp)) {
          profile.birthPlace = parsedBp;
          birthPlaceCount++;
        }
      }
    }

    stu.profile = profile;
  }

  return { migratedCount, birthPlaceCount };
}
