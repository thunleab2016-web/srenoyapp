import fs from 'fs';
import os from 'os';
import path from 'path';
import { AsyncLocalStorage } from 'node:async_hooks';
import type {
  DatabaseSchema,
  Employee,
  InforRecord,
  UserSession,
  DailyAdminSummary,
  MonthlyPersonalSummary,
  StudentScopeStats,
} from '../src/types.ts';
import {
  ACADEMIC_YEARS,
  DEFAULT_ACADEMIC_YEAR,
  normalizeAcademicYear,
  type AcademicYear,
} from '../src/utils/academicYear.ts';
import { createSeedDatabase, INFOR_HEADERS, STUDENT_HEADERS } from './seed.ts';
import { cleanKhmerText, importAttachedV52Csv, normalizeName } from './masterImport.ts';
import { importInitial42InforStaff } from './inforImport.ts';
import { importStudentsFromAttachment, migrateExistingStudentAddresses } from './studentImport.ts';
import { normalizeRoleName, resolveAllowedTabsForRoles } from '../src/utils/rolePermissions.ts';

export { cleanKhmerText, normalizeName };

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');

function resolveWritableDataDir(): string {
  try {
    if (!fs.existsSync(BUNDLED_DATA_DIR)) {
      fs.mkdirSync(BUNDLED_DATA_DIR, { recursive: true });
    }
    const probe = path.join(BUNDLED_DATA_DIR, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return BUNDLED_DATA_DIR;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'sraenoy-data');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
      const bundledDb = path.join(BUNDLED_DATA_DIR, 'db.json');
      const tmpDb = path.join(tmpDir, 'db.json');
      if (fs.existsSync(bundledDb) && !fs.existsSync(tmpDb)) {
        fs.copyFileSync(bundledDb, tmpDb);
      }
    } catch {
      // Continue in-memory if /tmp is somehow restricted
    }
    return tmpDir;
  }
}

const DATA_DIR = resolveWritableDataDir();
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const MAX_ROLLING_BACKUPS = 1;

const academicYearStore = new AsyncLocalStorage<AcademicYear>();
const cachedDbByYear = new Map<AcademicYear, DatabaseSchema>();
const lastAutoBackupByYear = new Map<AcademicYear, number>();

export function getCurrentAcademicYear(): AcademicYear {
  return academicYearStore.getStore() || DEFAULT_ACADEMIC_YEAR;
}

export function runWithAcademicYear<T>(year: string | undefined | null, fn: () => T): T {
  return academicYearStore.run(normalizeAcademicYear(year), fn);
}

function getDbPathsForYear(year: AcademicYear): {
  dbFile: string;
  bakFile: string;
  tmpFile: string;
} {
  if (year === DEFAULT_ACADEMIC_YEAR) {
    return {
      dbFile: DB_FILE,
      bakFile: path.join(DATA_DIR, 'db.json.bak'),
      tmpFile: path.join(DATA_DIR, 'db.json.tmp'),
    };
  }
  const base = path.join(DATA_DIR, `db-${year}.json`);
  return {
    dbFile: base,
    bakFile: `${base}.bak`,
    tmpFile: `${base}.tmp`,
  };
}

const KH_TZ = 'Asia/Phnom_Penh';

function getCambodiaParts(date: Date = new Date()): {
  year: string;
  month: string;
  day: string;
  hour: string;
  minute: string;
  second: string;
  weekdayIndex: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: KH_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const wkMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const hr = map.hour === '24' ? '00' : map.hour || '00';
  return {
    year: map.year || String(date.getFullYear()),
    month: map.month || String(date.getMonth() + 1).padStart(2, '0'),
    day: map.day || String(date.getDate()).padStart(2, '0'),
    hour: hr,
    minute: map.minute || '00',
    second: map.second || '00',
    weekdayIndex: wkMap[map.weekday] ?? date.getDay(),
  };
}

export function getCambodiaDayOfWeek(date: Date = new Date()): number {
  return getCambodiaParts(date).weekdayIndex;
}

export function getTodayYMD(): string {
  const p = getCambodiaParts();
  return `${p.year}-${p.month}-${p.day}`;
}

export function getNowHHMMSS(): string {
  const p = getCambodiaParts();
  return `${p.hour}:${p.minute}:${p.second}`;
}

export function getNowDateTime(): string {
  const p = getCambodiaParts();
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function timeToMins(str: string): number {
  if (!str) return 0;
  const parts = str.split(':').map((n) => parseInt(n, 10));
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) return 0;
  return parts[0] * 60 + parts[1];
}

export function parseClassList(raw: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const KHMER_DIGITS_MAP: Record<string, string> = {
  '០': '0',
  '១': '1',
  '២': '2',
  '៣': '3',
  '៤': '4',
  '៥': '5',
  '៦': '6',
  '៧': '7',
  '៨': '8',
  '៩': '9',
};

export function normalizeHomeroomClassCode(raw: string): string {
  return String(raw || '')
    .replace(/[០-៩]/g, (d) => KHMER_DIGITS_MAP[d] || d)
    .replace(/ថ្នាក់ទី/g, '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

const NON_CLASS_TIMETABLE_TOKENS = new Set(['រដ្ឋបាល', 'ប្រចាំការ', 'គ្មាន', 'មិនមាន', '-']);

export function getTeacherTeachingClasses(db: DatabaseSchema, empName: string): string[] {
  const normActor = normalizeName(empName);
  if (!normActor) return [];

  const canonicalByKey = new Map<string, string>();
  for (const stu of db.studentsInfor || []) {
    const rawCls = String(stu.className || '').trim();
    const key = normalizeHomeroomClassCode(rawCls);
    if (key && !canonicalByKey.has(key)) {
      canonicalByKey.set(key, rawCls);
    }
  }

  const found = new Map<string, string>();
  for (const entry of db.timetable || []) {
    if (normalizeName(entry.employee) !== normActor) continue;
    for (const tok of parseClassList(entry.gradeClass || '')) {
      const cleaned = tok.replace(/^ថ្នាក់ទី\s*/i, '').trim();
      if (!cleaned || NON_CLASS_TIMETABLE_TOKENS.has(cleaned)) continue;
      const key = normalizeHomeroomClassCode(cleaned);
      if (!key) continue;
      if (!found.has(key)) {
        found.set(key, canonicalByKey.get(key) || cleaned);
      }
    }
  }

  return Array.from(found.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );
}

function parseDbFile(filePath: string): Partial<DatabaseSchema> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Partial<DatabaseSchema>;
  } catch {
    return null;
  }
}

function createFreshAcademicYearDb(baseDb: DatabaseSchema): DatabaseSchema {
  const seed = createSeedDatabase();
  return {
    ...seed,
    settings: JSON.parse(JSON.stringify(baseDb.settings || seed.settings)),
    employees: JSON.parse(JSON.stringify(baseDb.employees || [])),
    inforHeaders: [...(baseDb.inforHeaders?.length ? baseDb.inforHeaders : INFOR_HEADERS)],
    inforRecords: JSON.parse(JSON.stringify(baseDb.inforRecords || [])),
    holidays: [],
    timetable: [],
    attendance: [],
    leaveSettings: JSON.parse(JSON.stringify(baseDb.leaveSettings || seed.leaveSettings)),
    leaveHistory: [],
    missions: [],
    studentHeaders: [...(baseDb.studentHeaders?.length ? baseDb.studentHeaders : STUDENT_HEADERS)],
    studentsInfor: [],
    studentMonthly: [],
    homeroomExams: [],
    homeroomSemesterConfigs: [],
    homeroomInventories: {},
    homeroomTextbooks: {},
    homeroomClassTracks: {},
    homeroomReports: {},
    lessonProgressRecords: [],
    studentDailyAttendance: [],
    meetings: [],
    meetingMinutes: {},
    standaloneAttendanceDocs: [],
    standaloneMinutesDocs: [],
    directives: [],
    inspectionPlans: [],
    inspections: [],
    inspectionReports: [],
    managementSelfEvaluations: [],
    inspectionRequests: [],
    staffMonthlySelfInspections: [],
    resourceRequests: [],
    staffReports: [],
    suggestions: [],
    notifications: [],
    usageLogs: [],
    secSchoolForm: undefined,
    secSchoolUpdatedAt: undefined,
    scholarshipStudents: [],
    migrations: {
      v52CsvImported: true,
      infor42Imported: true,
      students1638Imported: true,
      strictAttendanceV2Applied: true,
      structuredAddressesMigrated: true,
    },
  };
}

const RUNTIME_STAMPS_DIR = path.join(os.tmpdir(), 'sraenoy-runtime-stamps');

function writeRuntimeStamp(targetYear: AcademicYear, savedAtMs: number): void {
  try {
    if (!fs.existsSync(RUNTIME_STAMPS_DIR)) {
      fs.mkdirSync(RUNTIME_STAMPS_DIR, { recursive: true });
    }
    const stampFile = path.join(RUNTIME_STAMPS_DIR, `${targetYear}.json`);
    fs.writeFileSync(
      stampFile,
      JSON.stringify({ lastRuntimeSaveMs: savedAtMs, pid: process.pid }),
      'utf-8'
    );
  } catch {
    // Non-fatal runtime stamp failure
  }
}

function hasLiveRuntimeWriteForYear(targetYear: AcademicYear, localMs: number): boolean {
  if (!localMs || localMs <= 0) return false;
  try {
    const stampFile = path.join(RUNTIME_STAMPS_DIR, `${targetYear}.json`);
    if (!fs.existsSync(stampFile)) return false;
    const raw = JSON.parse(fs.readFileSync(stampFile, 'utf-8'));
    const stampedMs = Number(raw?.lastRuntimeSaveMs || 0);
    return stampedMs > 0 && stampedMs >= localMs;
  } catch {
    return false;
  }
}

export function mergeParsedWithSeedDefaults(parsed: Partial<DatabaseSchema>): DatabaseSchema {
  const seed = createSeedDatabase();
  const normalizedFinance = parsed.schoolFinanceData
    ? {
        ...parsed.schoolFinanceData,
        cashScheduleRows: Array.isArray(parsed.schoolFinanceData.cashScheduleRows)
          ? parsed.schoolFinanceData.cashScheduleRows
          : [],
        budgetLines: Array.isArray(parsed.schoolFinanceData.budgetLines)
          ? parsed.schoolFinanceData.budgetLines
          : [],
        budgetNotices: Array.isArray(parsed.schoolFinanceData.budgetNotices)
          ? parsed.schoolFinanceData.budgetNotices
          : [],
        bankWithdrawals: Array.isArray(parsed.schoolFinanceData.bankWithdrawals)
          ? parsed.schoolFinanceData.bankWithdrawals
          : [],
        teacherRequests: Array.isArray(parsed.schoolFinanceData.teacherRequests)
          ? parsed.schoolFinanceData.teacherRequests
          : [],
        cashCounts: Array.isArray(parsed.schoolFinanceData.cashCounts)
          ? parsed.schoolFinanceData.cashCounts
          : [],
        procurementItems: Array.isArray(parsed.schoolFinanceData.procurementItems)
          ? parsed.schoolFinanceData.procurementItems
          : [],
        materialRequests: Array.isArray(parsed.schoolFinanceData.materialRequests)
          ? parsed.schoolFinanceData.materialRequests
          : [],
        materialDistributions: Array.isArray(parsed.schoolFinanceData.materialDistributions)
          ? parsed.schoolFinanceData.materialDistributions
          : [],
        ledgerEntries: Array.isArray(parsed.schoolFinanceData.ledgerEntries)
          ? parsed.schoolFinanceData.ledgerEntries
          : [],
        quotations: Array.isArray(parsed.schoolFinanceData.quotations)
          ? parsed.schoolFinanceData.quotations
          : [],
        committeeMinutes: Array.isArray(parsed.schoolFinanceData.committeeMinutes)
          ? parsed.schoolFinanceData.committeeMinutes
          : [],
      }
    : undefined;

  const normalizedYouthCouncil = parsed.youthCouncilData
    ? {
        ...parsed.youthCouncilData,
        members: Array.isArray(parsed.youthCouncilData.members) ? parsed.youthCouncilData.members : [],
        directives: Array.isArray(parsed.youthCouncilData.directives)
          ? parsed.youthCouncilData.directives
          : [],
        plans: Array.isArray(parsed.youthCouncilData.plans) ? parsed.youthCouncilData.plans : [],
      }
    : undefined;

  const normalizedPropBook = parsed.statePropertyBook
    ? {
        ...parsed.statePropertyBook,
        fields:
          parsed.statePropertyBook.fields && typeof parsed.statePropertyBook.fields === 'object'
            ? parsed.statePropertyBook.fields
            : {},
        buildingSheets: Array.isArray(parsed.statePropertyBook.buildingSheets)
          ? parsed.statePropertyBook.buildingSheets
          : [],
        tables: {
          ...(parsed.statePropertyBook.tables && typeof parsed.statePropertyBook.tables === 'object'
            ? parsed.statePropertyBook.tables
            : {}),
          s2: Array.isArray(parsed.statePropertyBook.tables?.s2)
            ? parsed.statePropertyBook.tables.s2
            : [],
          s3: Array.isArray(parsed.statePropertyBook.tables?.s3)
            ? parsed.statePropertyBook.tables.s3
            : [],
          s6: Array.isArray(parsed.statePropertyBook.tables?.s6)
            ? parsed.statePropertyBook.tables.s6
            : [],
          s7: Array.isArray(parsed.statePropertyBook.tables?.s7)
            ? parsed.statePropertyBook.tables.s7
            : [],
          s8: Array.isArray(parsed.statePropertyBook.tables?.s8)
            ? parsed.statePropertyBook.tables.s8
            : [],
        },
      }
    : undefined;

  return {
    ...seed,
    ...parsed,
    settings: {
      ...seed.settings,
      ...(parsed.settings || {}),
      globalDailySchedules: {
        ...(seed.settings.globalDailySchedules || {}),
        ...(parsed.settings?.globalDailySchedules || {}),
      },
      orgInfo: {
        ...seed.settings.orgInfo,
        ...(parsed.settings?.orgInfo || {}),
      },
    },
    leaveSettings: {
      ...seed.leaveSettings,
      ...(parsed.leaveSettings || {}),
    },
    inforHeaders: parsed.inforHeaders?.length ? parsed.inforHeaders : INFOR_HEADERS,
    studentHeaders: parsed.studentHeaders?.length ? parsed.studentHeaders : STUDENT_HEADERS,
    homeroomExams: parsed.homeroomExams || [],
    homeroomSemesterConfigs: parsed.homeroomSemesterConfigs || [],
    homeroomInventories:
      parsed.homeroomInventories &&
      typeof parsed.homeroomInventories === 'object' &&
      !Array.isArray(parsed.homeroomInventories)
        ? parsed.homeroomInventories
        : {},
    homeroomTextbooks:
      parsed.homeroomTextbooks &&
      typeof parsed.homeroomTextbooks === 'object' &&
      !Array.isArray(parsed.homeroomTextbooks)
        ? parsed.homeroomTextbooks
        : {},
    homeroomClassTracks:
      parsed.homeroomClassTracks &&
      typeof parsed.homeroomClassTracks === 'object' &&
      !Array.isArray(parsed.homeroomClassTracks)
        ? parsed.homeroomClassTracks
        : {},
    homeroomReports:
      parsed.homeroomReports &&
      typeof parsed.homeroomReports === 'object' &&
      !Array.isArray(parsed.homeroomReports)
        ? parsed.homeroomReports
        : {},
    lessonProgressRecords: Array.isArray(parsed.lessonProgressRecords)
      ? parsed.lessonProgressRecords
      : [],
    standaloneAttendanceDocs: Array.isArray(parsed.standaloneAttendanceDocs)
      ? parsed.standaloneAttendanceDocs
      : [],
    standaloneMinutesDocs: Array.isArray(parsed.standaloneMinutesDocs)
      ? parsed.standaloneMinutesDocs
      : [],
    studentDailyAttendance: parsed.studentDailyAttendance || [],
    inspectionReports: parsed.inspectionReports || [],
    managementSelfEvaluations: parsed.managementSelfEvaluations || [],
    inspectionRequests: Array.isArray(parsed.inspectionRequests) ? parsed.inspectionRequests : [],
    staffMonthlySelfInspections: Array.isArray(parsed.staffMonthlySelfInspections)
      ? parsed.staffMonthlySelfInspections
      : [],
    stateProperties: parsed.stateProperties || [],
    schoolFinanceData: normalizedFinance,
    youthCouncilData: normalizedYouthCouncil,
    statePropertyBook: normalizedPropBook,
    operationLogs: parsed.operationLogs || [],
    migrations: { ...(parsed.migrations || {}) },
  };
}

function mergeKeyedArrayNonDestructive<T>(
  primaryArr: T[] | undefined,
  secondaryArr: T[] | undefined,
  getKey: (item: T) => string
): T[] {
  const base = Array.isArray(primaryArr) ? [...primaryArr] : [];
  if (!Array.isArray(secondaryArr) || secondaryArr.length === 0) return base;
  const seen = new Set(base.map(getKey).filter(Boolean));
  for (const item of secondaryArr) {
    const k = getKey(item);
    if (k && !seen.has(k)) {
      seen.add(k);
      base.push(item);
    }
  }
  return base;
}

function preserveMissingModulesFromSecondary(
  primaryDb: DatabaseSchema,
  secondaryParsed: Partial<DatabaseSchema> | null
): DatabaseSchema {
  if (!secondaryParsed) return primaryDb;
  const sec = mergeParsedWithSeedDefaults(secondaryParsed);
  const next: DatabaseSchema = { ...primaryDb };

  if (!next.schoolFinanceData && sec.schoolFinanceData) {
    next.schoolFinanceData = sec.schoolFinanceData;
  }
  if (!next.youthCouncilData && sec.youthCouncilData) {
    next.youthCouncilData = sec.youthCouncilData;
  }
  if (!next.statePropertyBook && sec.statePropertyBook) {
    next.statePropertyBook = sec.statePropertyBook;
  }
  if (!next.secSchoolForm && sec.secSchoolForm) {
    next.secSchoolForm = sec.secSchoolForm;
    next.secSchoolUpdatedAt = sec.secSchoolUpdatedAt;
  }
  if (!next.studentCouncilData && sec.studentCouncilData) {
    next.studentCouncilData = sec.studentCouncilData;
  }
  if (sec.homeroomInventories && typeof sec.homeroomInventories === 'object') {
    const mergedInv = { ...(next.homeroomInventories || {}) };
    Object.entries(sec.homeroomInventories).forEach(([k, v]) => {
      if (!mergedInv[k] && v) {
        mergedInv[k] = v;
      }
    });
    next.homeroomInventories = mergedInv;
  }
  if (sec.homeroomClassTracks && typeof sec.homeroomClassTracks === 'object') {
    const mergedTracks = { ...(next.homeroomClassTracks || {}) };
    Object.entries(sec.homeroomClassTracks).forEach(([k, v]) => {
      if (!mergedTracks[k] && v) {
        mergedTracks[k] = v;
      }
    });
    next.homeroomClassTracks = mergedTracks;
  }
  if (sec.homeroomReports && typeof sec.homeroomReports === 'object') {
    const mergedReports = { ...(next.homeroomReports || {}) };
    Object.entries(sec.homeroomReports).forEach(([k, v]) => {
      if (!mergedReports[k] && v) {
        mergedReports[k] = v;
      }
    });
    next.homeroomReports = mergedReports;
  }

  next.stateProperties = mergeKeyedArrayNonDestructive(
    next.stateProperties,
    sec.stateProperties,
    (x) => String(x?.id || x?.assetTag || '')
  );
  next.inspections = mergeKeyedArrayNonDestructive(
    next.inspections,
    sec.inspections,
    (x) => String(x?.id || '')
  );
  next.inspectionPlans = mergeKeyedArrayNonDestructive(
    next.inspectionPlans,
    sec.inspectionPlans,
    (x) => String(x?.id || '')
  );
  next.inspectionReports = mergeKeyedArrayNonDestructive(
    next.inspectionReports,
    sec.inspectionReports,
    (x) => String(x?.id || `${x?.year}-${x?.month}`)
  );
  next.managementSelfEvaluations = mergeKeyedArrayNonDestructive(
    next.managementSelfEvaluations,
    sec.managementSelfEvaluations,
    (x) => String(x?.id || '')
  );
  next.inspectionRequests = mergeKeyedArrayNonDestructive(
    next.inspectionRequests,
    sec.inspectionRequests,
    (x) => String(x?.id || '')
  );
  next.staffMonthlySelfInspections = mergeKeyedArrayNonDestructive(
    next.staffMonthlySelfInspections,
    sec.staffMonthlySelfInspections,
    (x) => String(x?.id || `${x?.year}-${x?.month}-${x?.staffName || ''}`)
  );
  next.directives = mergeKeyedArrayNonDestructive(
    next.directives,
    sec.directives,
    (x) => String(x?.id || '')
  );
  next.scholarshipStudents = mergeKeyedArrayNonDestructive(
    next.scholarshipStudents,
    sec.scholarshipStudents,
    (x) => String(x?.id || x?.studentId || '')
  );
  next.lessonProgressRecords = mergeKeyedArrayNonDestructive(
    next.lessonProgressRecords,
    sec.lessonProgressRecords,
    (x) => String(x?.id || `${x?.academicYear || ''}|${x?.subject || ''}`)
  );

  return next;
}

type DiskWriteQueueState = {
  running: Promise<void> | null;
  scheduled: boolean;
  dirty: boolean;
  backupDue: boolean;
};

const diskWriteQueueByYear = new Map<AcademicYear, DiskWriteQueueState>();

function getOrCreateDiskQueue(year: AcademicYear): DiskWriteQueueState {
  let st = diskWriteQueueByYear.get(year);
  if (!st) {
    st = { running: null, scheduled: false, dirty: false, backupDue: false };
    diskWriteQueueByYear.set(year, st);
  }
  return st;
}

async function performDiskPersistForYear(targetYear: AcademicYear, withBackup: boolean): Promise<void> {
  const latestDb = cachedDbByYear.get(targetYear);
  if (!latestDb) return;
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const { dbFile, bakFile, tmpFile } = getDbPathsForYear(targetYear);
    const serialized = JSON.stringify(latestDb);
    await fs.promises.writeFile(tmpFile, serialized, 'utf-8');
    try {
      const stat = await fs.promises.stat(dbFile);
      if (stat.size > 0) {
        await fs.promises.copyFile(dbFile, bakFile);
      }
    } catch {
      // Non-fatal backup warning; atomic rename still proceeds
    }
    await fs.promises.rename(tmpFile, dbFile);
    if (latestDb.lastSavedAtMs) {
      writeRuntimeStamp(targetYear, latestDb.lastSavedAtMs);
    }
    if (withBackup) {
      try {
        await createRecoveryBackupAsync(latestDb, `auto-${targetYear}`);
      } catch {
        // Non-fatal recovery snapshot warning
      }
    }
  } catch (err) {
    console.warn(`[store] Async disk persist(${targetYear}) warning:`, err);
  }
}

function scheduleDiskWrite(targetYear: AcademicYear, triggerBackup = false): void {
  const st = getOrCreateDiskQueue(targetYear);
  st.dirty = true;
  if (triggerBackup) st.backupDue = true;
  if (st.running || st.scheduled) return;
  st.scheduled = true;

  setImmediate(() => {
    st.scheduled = false;
    if (!st.dirty) return;
    st.running = (async () => {
      try {
        while (st.dirty) {
          st.dirty = false;
          const runBackup = st.backupDue;
          st.backupDue = false;
          await performDiskPersistForYear(targetYear, runBackup);
        }
      } finally {
        st.running = null;
        if (st.dirty) {
          scheduleDiskWrite(targetYear);
        }
      }
    })();
  });
}

export async function flushLocalDiskWrites(timeoutMs = 5000): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const [year, st] of diskWriteQueueByYear.entries()) {
    if (st.running) {
      jobs.push(st.running);
    } else if (st.dirty) {
      st.dirty = false;
      const runBackup = st.backupDue;
      st.backupDue = false;
      const p = performDiskPersistForYear(year, runBackup);
      st.running = p.finally(() => {
        st.running = null;
      });
      jobs.push(st.running);
    }
  }
  if (jobs.length === 0) return;
  await Promise.race([
    Promise.allSettled(jobs),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

function writeLocalCacheSilent(targetYear: AcademicYear, db: DatabaseSchema): void {
  cachedDbByYear.set(targetYear, db);
  scheduleDiskWrite(targetYear, false);
}

export function hydrateYearFromCloudSnapshot(
  targetYear: AcademicYear,
  cloudPayload: Partial<DatabaseSchema>,
  cloudUpdatedAt?: Date
): { applied: boolean; localNewer: boolean; db: DatabaseSchema } {
  const { dbFile, bakFile } = getDbPathsForYear(targetYear);
  const localParsed = parseDbFile(dbFile) || parseDbFile(bakFile);
  const localMs = Number(localParsed?.lastSavedAtMs || 0);
  const cloudMs =
    Number(cloudPayload?.lastSavedAtMs || 0) ||
    (cloudUpdatedAt instanceof Date ? cloudUpdatedAt.getTime() : 0);

  const isDeployedRuntime =
    process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
  const hasRuntimeWrite = hasLiveRuntimeWriteForYear(targetYear, localMs);

  // Guard against bundled container data/db.json overwriting live Cloud SQL user data after an app update/redeploy.
  // In deployed production, local disk is only treated as newer if THIS live container runtime actually wrote it.
  const canLocalBeatCloud =
    Boolean(localParsed) &&
    localMs > 0 &&
    cloudMs > 0 &&
    localMs > cloudMs &&
    (!isDeployedRuntime || hasRuntimeWrite);

  if (canLocalBeatCloud && localParsed) {
    const localDb = loadDbForYear(targetYear);
    const safelyMerged = preserveMissingModulesFromSecondary(localDb, cloudPayload);
    writeLocalCacheSilent(targetYear, safelyMerged);
    return { applied: false, localNewer: true, db: safelyMerged };
  }

  if (
    localParsed &&
    localMs > 0 &&
    cloudMs > 0 &&
    localMs === cloudMs &&
    Array.isArray(localParsed.employees) &&
    localParsed.employees.length > 0
  ) {
    const localDb = loadDbForYear(targetYear);
    return { applied: false, localNewer: false, db: localDb };
  }

  // Create a local safety snapshot before applying Cloud SQL snapshot over an existing local file
  if (localParsed && Array.isArray(localParsed.employees) && localParsed.employees.length > 0) {
    try {
      createRecoveryBackup(mergeParsedWithSeedDefaults(localParsed), `pre-hydrate-${targetYear}`);
    } catch {
      // Non-fatal safety backup
    }
  }

  let hydrated = mergeParsedWithSeedDefaults(cloudPayload);
  // If this running container wrote unsynced modules locally before hydration, preserve them
  if (localParsed && (hasRuntimeWrite || !isDeployedRuntime)) {
    hydrated = preserveMissingModulesFromSecondary(hydrated, localParsed);
  }
  hydrated.lastSavedAtMs = cloudMs || hydrated.lastSavedAtMs || Date.now();
  writeLocalCacheSilent(targetYear, hydrated);
  return { applied: true, localNewer: false, db: hydrated };
}

export function getExistingLocalYears(): AcademicYear[] {
  const years = new Set<AcademicYear>([DEFAULT_ACADEMIC_YEAR]);
  for (const year of ACADEMIC_YEARS) {
    const { dbFile } = getDbPathsForYear(year);
    if (cachedDbByYear.has(year) || fs.existsSync(dbFile)) {
      years.add(year);
    }
  }
  return Array.from(years);
}

export function loadDbForYear(targetYear: AcademicYear): DatabaseSchema {
  const cached = cachedDbByYear.get(targetYear);
  if (cached) return cached;

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const { dbFile, bakFile } = getDbPathsForYear(targetYear);
  const parsedPrimary = parseDbFile(dbFile);
  const parsedBackup = parsedPrimary ? null : parseDbFile(bakFile);
  const parsed = parsedPrimary || parsedBackup;

  // For non-default academic years that don't have a file yet, bootstrap from default year's staff & settings
  if (!parsed && targetYear !== DEFAULT_ACADEMIC_YEAR) {
    const baseDb = loadDbForYear(DEFAULT_ACADEMIC_YEAR);
    const fresh = createFreshAcademicYearDb(baseDb);
    cachedDbByYear.set(targetYear, fresh);
    try {
      saveDbForYear(targetYear, fresh);
    } catch (err) {
      console.warn(`[store] Initial saveDbForYear(${targetYear}) failed:`, err);
    }
    return fresh;
  }

  let loaded: DatabaseSchema;
  if (!parsed) {
    loaded = createSeedDatabase();
  } else {
    if (!parsedPrimary && parsedBackup) {
      console.warn(`[store] Primary ${path.basename(dbFile)} was unreadable; recovered from backup`);
    }
    loaded = mergeParsedWithSeedDefaults(parsed);
  }

  let needsSave = !fs.existsSync(dbFile) || (!parsedPrimary && Boolean(parsedBackup));

  if (targetYear === DEFAULT_ACADEMIC_YEAR) {
    if (!loaded.migrations?.v52CsvImported) {
      // Only merge if DB doesn't already have real staff/attendance loaded
      if ((loaded.employees?.length || 0) <= 10 || (loaded.attendance?.length || 0) <= 10) {
        importAttachedV52Csv(loaded, 'merge');
      }
      loaded.migrations = {
        ...(loaded.migrations || {}),
        v52CsvImported: true,
        v52ImportedAt: getNowDateTime(),
      };
      needsSave = true;
    }

    if (!loaded.migrations?.infor42Imported) {
      if ((loaded.inforRecords?.length || 0) < 20) {
        importInitial42InforStaff(loaded);
      }
      loaded.migrations = {
        ...(loaded.migrations || {}),
        infor42Imported: true,
        infor42ImportedAt: getNowDateTime(),
      };
      needsSave = true;
    }

    if (!loaded.migrations?.students1638Imported) {
      // NEVER replace existing real students if the DB already has > 30 students entered
      if ((loaded.studentsInfor?.length || 0) <= 30) {
        importStudentsFromAttachment(loaded);
      }
      loaded.migrations = {
        ...(loaded.migrations || {}),
        students1638Imported: true,
        students1638ImportedAt: getNowDateTime(),
      };
      needsSave = true;
    }

    if (!loaded.migrations?.strictAttendanceV2Applied) {
      loaded.settings = {
        ...loaded.settings,
        requireQr: loaded.settings.requireQr ?? true,
        requireLiveGps: loaded.settings.requireLiveGps ?? true,
        preventDuplicateShift: loaded.settings.preventDuplicateShift ?? true,
        blockOnLeaveOrMission: loaded.settings.blockOnLeaveOrMission ?? true,
        enforceTimeWindow: loaded.settings.enforceTimeWindow ?? true,
        minShiftDurationMinutes: Number(loaded.settings.minShiftDurationMinutes ?? 30),
        maxLateCheckInMinutes: Number(loaded.settings.maxLateCheckInMinutes ?? 120),
        maxEarlyCheckOutMinutes: Number(loaded.settings.maxEarlyCheckOutMinutes ?? 15),
      };
      loaded.migrations = {
        ...(loaded.migrations || {}),
        strictAttendanceV2Applied: true,
        strictAttendanceV2At: getNowDateTime(),
      };
      needsSave = true;
    }

    if (!loaded.migrations?.structuredAddressesMigrated) {
      migrateExistingStudentAddresses(loaded);
      loaded.migrations = {
        ...(loaded.migrations || {}),
        structuredAddressesMigrated: true,
        structuredAddressesMigratedAt: getNowDateTime(),
      };
      needsSave = true;
    }
  }

  if (needsSave) {
    try {
      // Write migration/initial normalization locally without falsely bumping lastSavedAtMs ahead of Cloud SQL
      if (!loaded.lastSavedAtMs) {
        loaded.lastSavedAtMs = Date.now();
      }
      writeLocalCacheSilent(targetYear, loaded);
    } catch (err) {
      console.warn(`[store] Initial cache normalization(${targetYear}) failed; continuing with in-memory DB:`, err);
    }
  }

  cachedDbByYear.set(targetYear, loaded);
  return loaded;
}

export function loadDb(): DatabaseSchema {
  return loadDbForYear(getCurrentAcademicYear());
}

const onDbSavedListeners: Array<(db: DatabaseSchema, targetYear: AcademicYear) => void> = [];

export function registerOnDbSavedListener(
  listener: (db: DatabaseSchema, targetYear: AcademicYear) => void
): void {
  onDbSavedListeners.push(listener);
}

export function saveDbForYear(targetYear: AcademicYear, db: DatabaseSchema): void {
  db.lastSavedAtMs = Date.now();
  cachedDbByYear.set(targetYear, db);
  writeRuntimeStamp(targetYear, db.lastSavedAtMs);

  // Rolling point-in-time recovery snapshot at most once every 5 minutes (off the request critical path)
  const nowMs = Date.now();
  const lastBackup = lastAutoBackupByYear.get(targetYear) || 0;
  let triggerBackup = false;
  if (nowMs - lastBackup >= 300_000) {
    lastAutoBackupByYear.set(targetYear, nowMs);
    triggerBackup = true;
  }

  scheduleDiskWrite(targetYear, triggerBackup);

  for (const listener of onDbSavedListeners) {
    try {
      listener(db, targetYear);
    } catch {
      // Non-fatal post-save listener
    }
  }
}

export function saveDb(db: DatabaseSchema): void {
  saveDbForYear(getCurrentAcademicYear(), db);
}

export interface AcademicYearSummary {
  year: AcademicYear;
  initialized: boolean;
  isDefault: boolean;
  employeesCount: number;
  studentsCount: number;
  scholarshipCount: number;
  attendanceCount: number;
  timetableCount: number;
}

export function getAcademicYearSummaries(): AcademicYearSummary[] {
  return ACADEMIC_YEARS.map((year) => {
    const { dbFile } = getDbPathsForYear(year);
    const exists = fs.existsSync(dbFile) || cachedDbByYear.has(year);
    if (!exists) {
      return {
        year,
        initialized: false,
        isDefault: year === DEFAULT_ACADEMIC_YEAR,
        employeesCount: 0,
        studentsCount: 0,
        scholarshipCount: 0,
        attendanceCount: 0,
        timetableCount: 0,
      };
    }
    const db = loadDbForYear(year);
    return {
      year,
      initialized: true,
      isDefault: year === DEFAULT_ACADEMIC_YEAR,
      employeesCount: db.employees?.length || 0,
      studentsCount: db.studentsInfor?.length || 0,
      scholarshipCount: db.scholarshipStudents?.length || 0,
      attendanceCount: db.attendance?.length || 0,
      timetableCount: db.timetable?.length || 0,
    };
  });
}

function promoteClassName(className: string): { nextClass: string; graduated: boolean } {
  const clean = String(className || '').trim();
  const match = clean.match(/^(\d{1,2})(.*)$/);
  if (!match) return { nextClass: clean, graduated: false };
  const grade = parseInt(match[1], 10);
  const section = match[2] || '';
  if (grade >= 12) return { nextClass: clean, graduated: true };
  return { nextClass: `${grade + 1}${section}`, graduated: false };
}

export function copyDataBetweenAcademicYears(options: {
  sourceYear: string;
  targetYear: string;
  includeStaff?: boolean;
  includeStudents?: boolean;
  promoteGrades?: boolean;
  includeTimetable?: boolean;
  includeScholarship?: boolean;
}): {
  staffCopied: number;
  studentsCopied: number;
  studentsGraduated: number;
  timetableCopied: number;
  scholarshipCopied: number;
} {
  const srcYear = normalizeAcademicYear(options.sourceYear);
  const dstYear = normalizeAcademicYear(options.targetYear);
  if (srcYear === dstYear) {
    throw new Error('ឆ្នាំសិក្សាប្រភព និងឆ្នាំសិក្សាគោលដៅមិនអាចដូចគ្នាបានទេ!');
  }

  const srcDb = loadDbForYear(srcYear);
  const dstDb = loadDbForYear(dstYear);

  let staffCopied = 0;
  let studentsCopied = 0;
  let studentsGraduated = 0;
  let timetableCopied = 0;
  let scholarshipCopied = 0;

  if (options.includeStaff) {
    dstDb.employees = JSON.parse(JSON.stringify(srcDb.employees || []));
    dstDb.inforRecords = JSON.parse(JSON.stringify(srcDb.inforRecords || []));
    dstDb.settings = {
      ...dstDb.settings,
      ...JSON.parse(JSON.stringify(srcDb.settings || {})),
    };
    staffCopied = dstDb.employees.length;
  }

  if (options.includeStudents) {
    const nextStudents = [];
    for (const stu of srcDb.studentsInfor || []) {
      const cloned = JSON.parse(JSON.stringify(stu));
      if (options.promoteGrades) {
        const promo = promoteClassName(cloned.className || cloned.values?.[4] || '');
        if (promo.graduated) {
          studentsGraduated += 1;
          continue;
        }
        cloned.className = promo.nextClass;
        if (Array.isArray(cloned.values)) {
          while (cloned.values.length < 16) cloned.values.push('');
          cloned.values[4] = promo.nextClass;
        }
        cloned.profile = {
          ...(cloned.profile || {}),
          studentStatus: 'សិស្សឡើងថ្នាក់',
        };
      }
      nextStudents.push(cloned);
    }
    dstDb.studentsInfor = nextStudents;
    studentsCopied = nextStudents.length;
  }

  if (options.includeTimetable) {
    dstDb.timetable = JSON.parse(JSON.stringify(srcDb.timetable || []));
    timetableCopied = dstDb.timetable.length;
  }

  if (options.includeScholarship) {
    const nextSch = [];
    for (const sch of srcDb.scholarshipStudents || []) {
      const cloned = JSON.parse(JSON.stringify(sch));
      if (options.promoteGrades && cloned.className) {
        const promo = promoteClassName(cloned.className);
        if (promo.graduated) continue;
        cloned.className = promo.nextClass;
        const m = promo.nextClass.match(/^(\d{1,2})(.*)$/);
        if (m) {
          const khDigits = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];
          cloned.grade = m[1].replace(/\d/g, (d) => khDigits[Number(d)] ?? d);
          cloned.gradeSection = (m[2] || '').trim();
        }
      }
      cloned.mjjFundReceived = false;
      cloned.mjjFundAmount = '';
      cloned.mjjFundRound = '';
      cloned.mjjFundDate = '';
      nextSch.push(cloned);
    }
    dstDb.scholarshipStudents = nextSch;
    scholarshipCopied = nextSch.length;
  }

  saveDbForYear(dstYear, dstDb);
  return {
    staffCopied,
    studentsCopied,
    studentsGraduated,
    timetableCopied,
    scholarshipCopied,
  };
}

export interface RecoveryBackupMeta {
  id: string;
  label: string;
  createdAt: string;
  sizeBytes: number;
  counts: {
    employees: number;
    attendance: number;
    leaves: number;
    missions: number;
    students: number;
  };
}

function pruneOldBackups(keepCount = MAX_ROLLING_BACKUPS): void {
  if (!fs.existsSync(BACKUPS_DIR)) return;
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  for (const oldFile of files.slice(Math.max(0, keepCount))) {
    try {
      fs.unlinkSync(path.join(BACKUPS_DIR, oldFile));
    } catch {
      // ignore cleanup error
    }
  }
}

export function clearOldBackups(keepCount = 0): number {
  if (!fs.existsSync(BACKUPS_DIR)) return 0;
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  let removed = 0;
  for (const oldFile of files.slice(Math.max(0, keepCount))) {
    try {
      fs.unlinkSync(path.join(BACKUPS_DIR, oldFile));
      removed += 1;
    } catch {
      // ignore cleanup error
    }
  }
  return removed;
}

async function pruneOldBackupsAsync(keepCount = MAX_ROLLING_BACKUPS): Promise<void> {
  try {
    const entries = await fs.promises.readdir(BACKUPS_DIR);
    const files = entries.filter((f) => f.endsWith('.json')).sort().reverse();
    await Promise.allSettled(
      files.slice(Math.max(0, keepCount)).map((oldFile) =>
        fs.promises.unlink(path.join(BACKUPS_DIR, oldFile)).catch(() => {})
      )
    );
  } catch {
    // ignore cleanup error
  }
}

async function createRecoveryBackupAsync(db: DatabaseSchema, label = 'auto'): Promise<void> {
  await fs.promises.mkdir(BACKUPS_DIR, { recursive: true });
  const p = getCambodiaParts();
  const safeTag = label.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 20) || 'snap';
  const id = `bk-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}-${safeTag}`;
  const filePath = path.join(BACKUPS_DIR, `${id}.json`);
  const payload = {
    meta: {
      id,
      label,
      createdAt: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`,
      counts: {
        employees: db.employees.length,
        attendance: db.attendance.length,
        leaves: db.leaveHistory.length,
        missions: db.missions.length,
        students: db.studentsInfor.length,
      },
    },
    data: db,
  };
  await fs.promises.writeFile(filePath, JSON.stringify(payload), 'utf-8');
  await pruneOldBackupsAsync();
}

export function createRecoveryBackup(db: DatabaseSchema, label = 'manual'): RecoveryBackupMeta {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
  const p = getCambodiaParts();
  const safeTag = label.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 20) || 'snap';
  const id = `bk-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}-${safeTag}`;
  const filePath = path.join(BACKUPS_DIR, `${id}.json`);
  const payload = {
    meta: {
      id,
      label,
      createdAt: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`,
      counts: {
        employees: db.employees.length,
        attendance: db.attendance.length,
        leaves: db.leaveHistory.length,
        missions: db.missions.length,
        students: db.studentsInfor.length,
      },
    },
    data: db,
  };
  const serialized = JSON.stringify(payload);
  fs.writeFileSync(filePath, serialized, 'utf-8');
  pruneOldBackups();
  return {
    ...payload.meta,
    sizeBytes: Buffer.byteLength(serialized, 'utf-8'),
  };
}

export function listRecoveryBackups(): RecoveryBackupMeta[] {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  const out: RecoveryBackupMeta[] = [];
  for (const fname of files) {
    const fullPath = path.join(BACKUPS_DIR, fname);
    try {
      const stat = fs.statSync(fullPath);
      const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
      const dataObj: DatabaseSchema | undefined = raw?.data || (raw?.employees ? raw : undefined);
      const meta = raw?.meta;
      out.push({
        id: meta?.id || fname.replace(/\.json$/, ''),
        label: meta?.label || 'auto',
        createdAt: meta?.createdAt || stat.mtime.toISOString().slice(0, 19).replace('T', ' '),
        sizeBytes: stat.size,
        counts: meta?.counts || {
          employees: dataObj?.employees?.length || 0,
          attendance: dataObj?.attendance?.length || 0,
          leaves: dataObj?.leaveHistory?.length || 0,
          missions: dataObj?.missions?.length || 0,
          students: dataObj?.studentsInfor?.length || 0,
        },
      });
    } catch {
      // skip corrupt backup entry
    }
  }
  return out;
}

export function loadRecoveryBackupById(id: string): DatabaseSchema | null {
  const safeId = path.basename(String(id || '').replace(/\.json$/, ''));
  if (!safeId || !fs.existsSync(BACKUPS_DIR)) return null;
  const fullPath = path.join(BACKUPS_DIR, `${safeId}.json`);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(fullPath, 'utf-8'));
    const dataObj = raw?.data || raw;
    if (!dataObj || !Array.isArray(dataObj.employees)) return null;
    return dataObj as DatabaseSchema;
  } catch {
    return null;
  }
}

export function isThunLeabName(name?: string): boolean {
  const compact = normalizeName(name || '').replace(/\s+/g, '');
  return compact === 'ធន់លាប';
}

export function buildUserSession(db: DatabaseSchema, empName: string, isMasterAdminLogin = false): UserSession {
  const adminNames = (db.settings.adminNames || '')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const emp = db.employees.find((e) => normalizeName(e.nameKh) === normalizeName(empName));
  const isSuperAdmin = isMasterAdminLogin || normalizeName(empName) === 'admin';
  const isLeadershipDelegate = isThunLeabName(emp?.nameKh || empName);
  const isNamedAdmin =
    isLeadershipDelegate || adminNames.some((a) => normalizeName(a) === normalizeName(empName));
  const duty = emp?.duty || (isSuperAdmin ? 'អ្នកគ្រប់គ្រងប្រព័ន្ធ' : 'បុគ្គលិក');
  const isManagementRole = /នាយក|លេខា/.test(duty) || isLeadershipDelegate;
  const isAdmin = isSuperAdmin || isNamedAdmin || isManagementRole;

  const inforMatch = (db.inforRecords || []).find(
    (r) => (emp?.id && r.id === emp.id) || normalizeName(r.nameKh) === normalizeName(empName)
  );
  const rawAdditionalRoles = Array.isArray(inforMatch?.profile?.additionalRoles)
    ? inforMatch!.profile!.additionalRoles!.map((r) => normalizeRoleName(String(r || ''))).filter(Boolean)
    : [];
  const inferredDutyRoles: string[] = [];
  if (duty.includes('អនុប្រធានក្រុមបច្ចេកទេស')) {
    inferredDutyRoles.push('អនុប្រធានក្រុមបច្ចេកទេស');
  } else if (duty.includes('ប្រធានក្រុមបច្ចេកទេស')) {
    inferredDutyRoles.push('ប្រធានក្រុមបច្ចេកទេស');
  }
  const additionalRoles = Array.from(new Set([...rawAdditionalRoles, ...inferredDutyRoles]));
  const additionalRoleOther = inforMatch?.profile?.additionalRoleOther || '';
  const allowedTabs = resolveAllowedTabsForRoles(additionalRoles, db.settings, additionalRoleOther);
  const additionalRolesText = `${additionalRoles.join(' ')} ${additionalRoleOther}`.trim();

  const level = emp?.level || '';
  const dutyLevel = `${duty} ${level} ${additionalRolesText}`;

  const isApprover =
    isAdmin ||
    /នាយក|លេខា/.test(dutyLevel) ||
    [db.leaveSettings.approver1, db.leaveSettings.approver2, db.leaveSettings.approver3].some(
      (a) => normalizeName(a) === normalizeName(empName)
    );

  const isResourceApprover =
    isAdmin || /នាយក|លេខា|ហេរញ្ញិក|ហិរញ្ញិក/.test(dutyLevel) || allowedTabs.includes('finance');

  const inDirectives = db.directives.some((d) =>
    d.sections.some((sec) => sec.members.some((m) => normalizeName(m.name) === normalizeName(empName)))
  );

  const techRuleTokens = String(db.settings.techInspectRule || 'ADMIN, នាយក, ប្រធាន')
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const matchesTechRule = techRuleTokens.some((tok) => {
    if (tok.toUpperCase() === 'ADMIN') return isAdmin;
    return dutyLevel.includes(tok) || normalizeName(empName) === normalizeName(tok);
  });

  const canTechInspect =
    isAdmin ||
    matchesTechRule ||
    /នាយក|ប្រធានក្រុមបច្ចេកទេស|អនុប្រធានក្រុមបច្ចេកទេស/.test(dutyLevel) ||
    allowedTabs.includes('techinspect');
  const canInspect = isAdmin || canTechInspect || inDirectives || allowedTabs.includes('techinspect');
  const canMeetings =
    isAdmin ||
    /នាយក|លេខា|ប្រធានក្រុមបច្ចេកទេស|អនុប្រធានក្រុមបច្ចេកទេស/.test(dutyLevel) ||
    allowedTabs.includes('meetings');

  const homeroomClass = emp?.homeroomClass || '';
  const assignedClasses = parseClassList(homeroomClass);
  const teachingClasses = getTeacherTeachingClasses(db, emp?.nameKh || empName);

  return {
    nameKh: emp?.nameKh || (isAdmin ? 'Admin' : empName),
    id: emp?.id || (isAdmin ? 'ADMIN' : ''),
    duty,
    level,
    gender: emp?.gender || '',
    phone: emp?.phone || '',
    homeroomClass,
    assignedClasses,
    teachingClasses,
    additionalRoles,
    allowedTabs,
    signatureUrl: emp?.signatureUrl || '',
    photoUrl: emp?.photoUrl || '',
    isAdmin,
    isSuperAdmin,
    isApprover,
    isResourceApprover,
    canTechInspect,
    canInspect,
    canMeetings,
  };
}

export function syncInforRecordToEmployee(db: DatabaseSchema, record: InforRecord): void {
  const v = record.values || [];
  const id = (v[0] || record.id || '').trim();
  const nameKh = (v[1] || record.nameKh || '').trim();
  if (!nameKh) return;

  record.id = id;
  record.nameKh = nameKh;

  let emp = db.employees.find(
    (e) => (id && e.id === id) || normalizeName(e.nameKh) === normalizeName(nameKh)
  );
  if (!emp) {
    emp = {
      id: id || `EMP-${Date.now().toString().slice(-4)}`,
      nameKh,
      nameLatin: v[2] || '',
      gender: v[3] || 'ប្រុស',
      dob: v[4] || '',
      level: v[5] || '',
      subject: v[6] || '',
      duty: v[7] || 'គ្រូបង្រៀន',
      phone: v[8] || '',
      password: v[13] || '1234',
      homeroomClass: v[15] || '',
      signatureUrl: v[26] || '',
      photoUrl: record.photoUrl || '',
      morningIn: '07:00',
      morningOut: '11:30',
      afternoonIn: '13:30',
      afternoonOut: '17:00',
    };
    db.employees.push(emp);
  } else {
    emp.id = id || emp.id;
    emp.nameKh = nameKh;
    emp.nameLatin = v[2] ?? emp.nameLatin;
    emp.gender = v[3] ?? emp.gender;
    emp.dob = v[4] ?? emp.dob;
    emp.level = v[5] ?? emp.level;
    emp.subject = v[6] ?? emp.subject;
    emp.duty = v[7] ?? emp.duty;
    emp.phone = v[8] ?? emp.phone;
    if (v[13]) emp.password = v[13];
    emp.homeroomClass = v[15] ?? emp.homeroomClass;
    if (v[26] !== undefined) emp.signatureUrl = v[26];
    if (record.photoUrl !== undefined) {
      emp.photoUrl = record.photoUrl;
    } else if (emp.photoUrl) {
      record.photoUrl = emp.photoUrl;
    }
  }
}

export function computeMonthlyPersonalSummary(db: DatabaseSchema, empName: string): MonthlyPersonalSummary {
  const p = getCambodiaParts();
  const ym = `${p.year}-${p.month}`;
  const monthIdx = Math.max(0, Math.min(11, parseInt(p.month, 10) - 1));
  const khMonths = [
    'មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា',
    'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ',
  ];

  const myAtt = db.attendance.filter(
    (a) =>
      normalizeName(a.employee) === normalizeName(empName) &&
      a.date.startsWith(ym) &&
      a.type === 'ចូល' &&
      a.status !== 'សុំច្បាប់' &&
      a.status !== 'បេសកកម្ម'
  );
  const onTimeCount = myAtt.filter((a) => a.status.includes('ទាន់ពេល')).length;
  const lateCount = myAtt.filter((a) => a.status.includes('យឺត')).length;
  const meetingCount = myAtt.filter(
    (a) => a.session.includes('កម្មវិធី') || a.session.includes('ប្រជុំ') || a.status.includes('ចូលរួម')
  ).length;

  const leaveDays = db.leaveHistory
    .filter(
      (l) =>
        normalizeName(l.employee) === normalizeName(empName) &&
        l.status === 'APPROVED' &&
        (l.startDate.startsWith(ym) || l.returnDate.startsWith(ym))
    )
    .reduce((acc, l) => acc + (Number(l.days) || 1), 0);

  const missionDays = db.missions
    .filter(
      (m) =>
        normalizeName(m.employee) === normalizeName(empName) &&
        (m.fromDate.startsWith(ym) || m.toDate.startsWith(ym))
    )
    .reduce((acc, m) => acc + (Number(m.days) || 1), 0);

  return {
    monthLabel: `ខែ${khMonths[monthIdx]} ${p.year}`,
    totalCheckIns: myAtt.length,
    onTimeCount,
    lateCount,
    leaveDays,
    missionDays,
    meetingCount,
  };
}

export function computeDailyAdminSummary(db: DatabaseSchema): DailyAdminSummary {
  const today = getTodayYMD();
  const dowKey = String(getCambodiaDayOfWeek());
  const isHolidayToday = (db.holidays || []).some((h) => h.startsWith(today));
  const activeEmps = db.employees.filter((e) => !e.isDenied);
  const todayAtt = db.attendance.filter(
    (a) => a.date === today && a.status !== 'សុំច្បាប់' && a.status !== 'បេសកកម្ម'
  );
  const todayIn = todayAtt.filter((a) => a.type === 'ចូល');
  const presentSet = new Set(todayIn.map((a) => normalizeName(a.employee)));
  const lateSet = new Set(
    todayIn.filter((a) => a.status.includes('យឺត')).map((a) => normalizeName(a.employee))
  );
  const earlySet = new Set(
    todayAtt
      .filter((a) => a.type === 'ចេញ' && a.status.includes('ចេញមុន'))
      .map((a) => normalizeName(a.employee))
  );
  const onTimeSet = new Set(
    todayIn
      .filter((a) => !a.status.includes('យឺត'))
      .map((a) => normalizeName(a.employee))
  );

  const leaveSet = new Set(
    db.leaveHistory
      .filter((l) => {
        if (l.status !== 'APPROVED') return false;
        return l.returnDate && l.returnDate > l.startDate
          ? today >= l.startDate && today < l.returnDate
          : today === l.startDate;
      })
      .map((l) => normalizeName(l.employee))
  );

  const missionSet = new Set(
    db.missions
      .filter((m) => m.fromDate <= today && m.toDate >= today)
      .map((m) => normalizeName(m.employee))
  );

  const expectedStaffSet = new Set<string>();
  if (!isHolidayToday) {
    for (const emp of activeEmps) {
      const key = normalizeName(emp.nameKh);
      const dayRule = emp.dailySchedules?.[dowKey] || db.settings.globalDailySchedules?.[dowKey];
      const offDates = (emp.offDates || '').split(',').map((s) => s.trim());
      const isOff =
        Boolean(dayRule?.isOff) ||
        (Boolean(dayRule?.morningOff) && Boolean(dayRule?.afternoonOff)) ||
        offDates.includes(today);
      if (isOff) continue;
      if (leaveSet.has(key) || missionSet.has(key)) continue;
      expectedStaffSet.add(key);
    }
  }

  let absentOrPending = 0;
  for (const key of expectedStaffSet) {
    if (!presentSet.has(key)) absentOrPending++;
  }

  return {
    totalStaff: activeEmps.length,
    expectedToday: expectedStaffSet.size,
    presentToday: presentSet.size,
    onTimeToday: onTimeSet.size,
    lateToday: lateSet.size,
    earlyToday: earlySet.size,
    onLeaveToday: leaveSet.size,
    onMissionToday: missionSet.size,
    absentOrPending,
  };
}

export function computeStudentScopeStats(
  db: DatabaseSchema,
  isAdmin: boolean,
  assignedClasses: string[]
): StudentScopeStats {
  if (!isAdmin && assignedClasses.length === 0) {
    return {
      total: 0,
      female: 0,
      male: 0,
      classCount: 0,
      scopeLabel: 'គ្មានថ្នាក់បន្ទុក',
    };
  }
  const useScoped = !isAdmin && assignedClasses.length > 0;
  const scoped = useScoped
    ? db.studentsInfor.filter((s) =>
        assignedClasses.some((c) => c.toUpperCase() === (s.className || '').toUpperCase())
      )
    : db.studentsInfor;

  const total = scoped.length;
  const female = scoped.filter((s) => (s.gender || '').includes('ស្រី')).length;
  const classCount = new Set(scoped.map((s) => s.className).filter(Boolean)).size;

  return {
    total,
    female,
    male: Math.max(0, total - female),
    classCount,
    scopeLabel: useScoped ? `ថ្នាក់បន្ទុក (${assignedClasses.join(', ')})` : 'សរុបទូទាំងសាលា',
  };
}
