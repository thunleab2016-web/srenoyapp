import fs from 'fs';
import path from 'path';
import type {
  AttendanceRecord,
  DatabaseSchema,
  Employee,
  InforRecord,
  LeaveRecord,
  MasterImportRowInput,
  MasterImportSummary,
  MissionRecord,
  SessionPeriod,
} from '../src/types.ts';

export const ATTACHED_V52_CSV_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/___________________________________________v5_2_7a65b006'
);

export function cleanKhmerText(s: string): string {
  return String(s ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeName(s: string): string {
  return cleanKhmerText(s).toLowerCase();
}

function padTimeHMS(raw: string): string {
  const t = cleanKhmerText(raw);
  if (!t) return '';
  const m = t.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!m) return t;
  const hh = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const ss = (m[3] || '00').padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function normalizeDateYMD(raw: string | number): string {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25569) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }
  }
  const s = cleanKhmerText(String(raw ?? ''));
  if (!s) return '';
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
}

function normalizeDistance(raw: string): string {
  const s = cleanKhmerText(raw);
  if (!s) return '-';
  const mMatch = s.match(/^(\d+(?:\.\d+)?)\s*m$/i);
  if (mMatch) return `${mMatch[1]} m`;
  return s;
}

function addDaysYMD(ymd: string, deltaDays: number): string {
  const d = new Date(`${ymd}T12:00:00`);
  if (Number.isNaN(d.getTime())) return ymd;
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function inclusiveDaysBetween(startYMD: string, endYMD: string): number {
  const d1 = new Date(`${startYMD}T12:00:00`);
  const d2 = new Date(`${endYMD}T12:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
  const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  return diff >= 0 ? diff + 1 : 1;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cleanKhmerText(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cleanKhmerText(cur));
  return cells;
}

export function parseCsvToMasterRows(csvText: string): MasterImportRowInput[] {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCells = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const looksLikeHeader =
    firstCells[0]?.includes('កាលបរិច្ឆេទ') ||
    firstCells[0]?.includes('date') ||
    firstCells[1]?.includes('ម៉ោង') ||
    firstCells[1]?.includes('time');

  let startIdx = 0;
  let colMap = {
    date: 0,
    time: 1,
    employee: 2,
    session: 3,
    type: 4,
    distance: 5,
    status: 6,
    method: 7,
    reason: 8,
  };

  if (looksLikeHeader) {
    startIdx = 1;
    const findCol = (preds: string[], fallback: number) => {
      const idx = firstCells.findIndex((h) => preds.some((p) => h.includes(p)));
      return idx !== -1 ? idx : fallback;
    };
    colMap = {
      date: findCol(['កាលបរិច្ឆេទ', 'date'], 0),
      time: findCol(['ម៉ោង', 'time'], 1),
      employee: findCol(['អត្តលេខ', 'ឈ្មោះ', 'employee', 'name'], 2),
      session: findCol(['វេន', 'session'], 3),
      type: findCol(['ប្រភេទ', 'type'], 4),
      distance: findCol(['ចម្ងាយ', 'distance'], 5),
      status: findCol(['ស្ថានភាព', 'status'], 6),
      method: findCol(['វិធីសាស្ត្រ', 'method'], 7),
      reason: findCol(['មូលហេតុ', 'reason', 'note'], 8),
    };
  }

  const rows: MasterImportRowInput[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const c = parseCsvLine(lines[i]);
    if (c.length < 3) continue;
    const date = normalizeDateYMD(c[colMap.date] || '');
    const employee = cleanKhmerText(c[colMap.employee] || '');
    if (!date || !employee) continue;

    rows.push({
      date,
      time: padTimeHMS(c[colMap.time] || ''),
      employee,
      session: cleanKhmerText(c[colMap.session] || 'ពេញមួយថ្ងៃ'),
      type: cleanKhmerText(c[colMap.type] || '-'),
      distance: normalizeDistance(c[colMap.distance] || '-'),
      status: cleanKhmerText(c[colMap.status] || ''),
      method: cleanKhmerText(c[colMap.method] || ''),
      reason: cleanKhmerText(c[colMap.reason] || ''),
    });
  }
  return rows;
}

function buildNewEmployeeFromImport(db: DatabaseSchema, nameKh: string, nextNumber: number): { emp: Employee; infor: InforRecord } {
  const id = `EMP-${String(nextNumber).padStart(3, '0')}`;
  const emp: Employee = {
    id,
    nameKh,
    nameLatin: '',
    gender: 'ប្រុស',
    dob: '',
    level: 'គ្រូបង្រៀន',
    subject: '',
    duty: 'គ្រូបង្រៀន',
    phone: '',
    password: '1234',
    homeroomClass: '',
    morningIn: '07:00',
    morningOut: '11:30',
    afternoonIn: '13:30',
    afternoonOut: '17:00',
    dailySchedules: db.settings.globalDailySchedules
      ? JSON.parse(JSON.stringify(db.settings.globalDailySchedules))
      : undefined,
  };

  const vals = new Array(27).fill('');
  vals[0] = id;
  vals[1] = nameKh;
  vals[3] = emp.gender;
  vals[5] = emp.level;
  vals[7] = emp.duty;
  vals[12] = 'ឃុំស្រែណូយ ស្រុកវ៉ារិន ខេត្តសៀមរាប';
  vals[13] = emp.password;
  vals[24] = 'កំពុងបម្រើការងារ';
  vals[25] = 'បន្ថែមស្វ័យប្រវត្តិពីទិន្នន័យ CSV';

  const maxRow = db.inforRecords.reduce((m, r) => Math.max(m, r.rowNum || 6), 6);
  const infor: InforRecord = {
    rowNum: maxRow + 1,
    id,
    nameKh,
    values: vals,
  };
  return { emp, infor };
}

function parseMissionDetails(reasonText: string): { missionName: string; refLetter: string } {
  let title = cleanKhmerText(reasonText).replace(/^បេសកកម្ម\s*[៖:]\s*/i, '').trim();
  let refLetter = '';
  const refMatch = title.match(/\((លិខិតលេខ\s*[^)]+)\)\s*$/);
  if (refMatch) {
    const rawRef = cleanKhmerText(refMatch[1]);
    if (!rawRef.includes('មិនមាន')) {
      refLetter = rawRef;
    }
    title = title.slice(0, refMatch.index).trim();
  }
  return {
    missionName: title || 'បេសកកម្មផ្លូវការ',
    refLetter,
  };
}

function parseLeaveDetails(reasonText: string): { leaveType: string; reason: string } {
  const cleaned = cleanKhmerText(reasonText);
  const m = cleaned.match(/^សុំច្បាប់\s*(?:\(([^)]+)\))?\s*[៖:]\s*(.*)$/);
  if (m) {
    return {
      leaveType: cleanKhmerText(m[1] || 'រយៈពេលខ្លី') || 'រយៈពេលខ្លី',
      reason: cleanKhmerText(m[2] || '') || cleaned,
    };
  }
  return {
    leaveType: 'រយៈពេលខ្លី',
    reason: cleaned || 'សុំច្បាប់ឈប់សម្រាក',
  };
}

function makeAttDedupKey(r: {
  date: string;
  time: string;
  employee: string;
  session: string;
  type: string;
  method: string;
}): string {
  return [
    normalizeDateYMD(r.date),
    padTimeHMS(r.time),
    normalizeName(r.employee),
    cleanKhmerText(r.session),
    cleanKhmerText(r.type),
    cleanKhmerText(r.method),
  ].join('|');
}

export function importMasterRows(
  db: DatabaseSchema,
  rawRows: MasterImportRowInput[],
  mode: 'merge' | 'replace' = 'replace'
): MasterImportSummary {
  const normalizedRows: MasterImportRowInput[] = rawRows
    .map((r) => ({
      date: normalizeDateYMD(r.date),
      time: padTimeHMS(r.time),
      employee: cleanKhmerText(r.employee),
      session: cleanKhmerText(r.session || 'ពេញមួយថ្ងៃ'),
      type: cleanKhmerText(r.type || '-'),
      distance: normalizeDistance(r.distance || '-'),
      status: cleanKhmerText(r.status || ''),
      method: cleanKhmerText(r.method || ''),
      reason: cleanKhmerText(r.reason || ''),
    }))
    .filter((r) => r.date && r.employee);

  const employeesCreated: string[] = [];
  let nextEmpNum =
    db.employees.reduce((max, e) => {
      const m = String(e.id || '').match(/EMP-(\d+)/i);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0) + 1;

  // Ensure every employee in the dataset exists in db.employees + db.inforRecords
  const canonicalNameByNorm = new Map<string, string>();
  db.employees.forEach((e) => {
    canonicalNameByNorm.set(normalizeName(e.nameKh), e.nameKh);
  });

  for (const row of normalizedRows) {
    const key = normalizeName(row.employee);
    if (!canonicalNameByNorm.has(key)) {
      const { emp, infor } = buildNewEmployeeFromImport(db, row.employee, nextEmpNum++);
      db.employees.push(emp);
      db.inforRecords.push(infor);
      canonicalNameByNorm.set(key, emp.nameKh);
      employeesCreated.push(emp.nameKh);
    }
    row.employee = canonicalNameByNorm.get(key) || row.employee;
  }

  if (mode === 'replace') {
    db.attendance = [];
    db.missions = (db.missions || []).filter(
      (m) => !String(m.id || '').startsWith('MS-IMP-') && m.note !== 'នាំចូលពីទិន្នន័យ v5.2'
    );
    db.leaveHistory = (db.leaveHistory || []).filter(
      (l) => !String(l.id || '').startsWith('LV-IMP-')
    );
  }

  const existingAttKeys = new Set(db.attendance.map((a) => makeAttDedupKey(a)));
  let attendanceAdded = 0;
  let attendanceSkipped = 0;
  const nowStamp = Date.now();

  const missionGroups = new Map<string, { employee: string; method: string; dates: string[]; session: string; reason: string }>();
  const leaveGroups = new Map<string, { employee: string; method: string; dates: string[]; session: string; reason: string }>();

  normalizedRows.forEach((row, idx) => {
    const dedupKey = makeAttDedupKey(row);
    if (!existingAttKeys.has(dedupKey)) {
      existingAttKeys.add(dedupKey);
      const attRec: AttendanceRecord = {
        id: `ATT-IMP-${nowStamp}-${idx}`,
        date: row.date,
        time: row.time,
        employee: row.employee,
        session: row.session,
        type: row.type,
        status: row.status,
        distance: row.distance,
        method: row.method,
        reason: row.reason || undefined,
      };
      db.attendance.push(attRec);
      attendanceAdded++;
    } else {
      attendanceSkipped++;
    }

    const isMission =
      row.method.startsWith('MIS-') ||
      row.time === 'បេសកកម្ម' ||
      row.status === 'បេសកកម្ម';
    const isLeave =
      row.method.startsWith('LV-') ||
      row.time === 'សុំច្បាប់' ||
      row.status === 'សុំច្បាប់';

    if (isMission) {
      const gKey = `${normalizeName(row.employee)}|${row.method || row.reason}`;
      const existing = missionGroups.get(gKey);
      if (existing) {
        if (!existing.dates.includes(row.date)) existing.dates.push(row.date);
        if (row.reason && !existing.reason) existing.reason = row.reason;
      } else {
        missionGroups.set(gKey, {
          employee: row.employee,
          method: row.method,
          dates: [row.date],
          session: row.session,
          reason: row.reason || '',
        });
      }
    } else if (isLeave) {
      const gKey = `${normalizeName(row.employee)}|${row.method || row.reason}`;
      const existing = leaveGroups.get(gKey);
      if (existing) {
        if (!existing.dates.includes(row.date)) existing.dates.push(row.date);
        if (row.reason && !existing.reason) existing.reason = row.reason;
      } else {
        leaveGroups.set(gKey, {
          employee: row.employee,
          method: row.method,
          dates: [row.date],
          session: row.session,
          reason: row.reason || '',
        });
      }
    }
  });

  // Sort attendance newest first by date + time
  db.attendance.sort((a, b) => {
    const dc = b.date.localeCompare(a.date);
    if (dc !== 0) return dc;
    return padTimeHMS(b.time).localeCompare(padTimeHMS(a.time));
  });

  // Derive MissionRecord entries
  let missionsSynced = 0;
  for (const [, grp] of missionGroups) {
    const sortedDates = [...grp.dates].sort();
    const fromDate = sortedDates[0];
    const toDate = sortedDates[sortedDates.length - 1];
    const days = inclusiveDaysBetween(fromDate, toDate);
    const { missionName, refLetter } = parseMissionDetails(grp.reason);
    const sessionPeriod: SessionPeriod =
      fromDate === toDate && (grp.session === 'ពេលព្រឹក' || grp.session === 'ពេលរសៀល' || grp.session === 'ពេញមួយថ្ងៃ')
        ? (grp.session as SessionPeriod)
        : '';

    const dup = db.missions.find(
      (m) =>
        (grp.method && m.id === grp.method) ||
        (normalizeName(m.employee) === normalizeName(grp.employee) &&
          m.fromDate === fromDate &&
          m.toDate === toDate &&
          cleanKhmerText(m.missionName) === cleanKhmerText(missionName))
    );
    if (!dup) {
      const rec: MissionRecord = {
        id: grp.method || `MS-IMP-${nowStamp}-${missionsSynced}`,
        createdAt: `${fromDate} 07:30`,
        employee: grp.employee,
        missionName,
        location: 'តាមលិខិតបញ្ជាបេសកកម្ម',
        refLetter,
        fromDate,
        toDate,
        sessionPeriod,
        days,
        assignedBy: 'Admin',
        note: 'នាំចូលពីទិន្នន័យ v5.2',
      };
      db.missions.unshift(rec);
      missionsSynced++;
    }
  }

  // Derive Approved LeaveRecord entries
  let leavesSynced = 0;
  for (const [, grp] of leaveGroups) {
    const sortedDates = [...grp.dates].sort();
    const firstDate = sortedDates[0];
    const lastDate = sortedDates[sortedDates.length - 1];
    const spanDays = inclusiveDaysBetween(firstDate, lastDate);
    const returnDate = spanDays === 1 ? firstDate : addDaysYMD(lastDate, 1);
    const { leaveType, reason } = parseLeaveDetails(grp.reason);
    const sessionPeriod: SessionPeriod =
      firstDate === returnDate && (grp.session === 'ពេលព្រឹក' || grp.session === 'ពេលរសៀល' || grp.session === 'ពេញមួយថ្ងៃ')
        ? (grp.session as SessionPeriod)
        : '';

    const dup = db.leaveHistory.find(
      (l) =>
        (grp.method && l.id === grp.method) ||
        (normalizeName(l.employee) === normalizeName(grp.employee) &&
          l.startDate === firstDate &&
          l.returnDate === returnDate)
    );
    if (!dup) {
      const rec: LeaveRecord = {
        id: grp.method || `LV-IMP-${nowStamp}-${leavesSynced}`,
        createdAt: `${firstDate} 07:00`,
        employee: grp.employee,
        leaveType,
        startDate: firstDate,
        returnDate,
        sessionPeriod,
        days: spanDays,
        reason,
        status: 'APPROVED',
        approver: 'Admin',
        actionTime: `${firstDate} 07:10`,
      };
      db.leaveHistory.unshift(rec);
      leavesSynced++;
    }
  }

  return {
    totalParsed: normalizedRows.length,
    attendanceAdded,
    attendanceSkipped,
    employeesCreated,
    missionsSynced,
    leavesSynced,
  };
}

export function getAttachedCsvInfo(): { available: boolean; rowCount: number } {
  if (!fs.existsSync(ATTACHED_V52_CSV_PATH)) {
    return { available: false, rowCount: 0 };
  }
  const txt = fs.readFileSync(ATTACHED_V52_CSV_PATH, 'utf-8');
  return {
    available: true,
    rowCount: parseCsvToMasterRows(txt).length,
  };
}

export function importAttachedV52Csv(db: DatabaseSchema, mode: 'merge' | 'replace' = 'replace'): MasterImportSummary {
  if (!fs.existsSync(ATTACHED_V52_CSV_PATH)) {
    return {
      totalParsed: 0,
      attendanceAdded: 0,
      attendanceSkipped: 0,
      employeesCreated: [],
      missionsSynced: 0,
      leavesSynced: 0,
    };
  }
  const csvText = fs.readFileSync(ATTACHED_V52_CSV_PATH, 'utf-8');
  const rows = parseCsvToMasterRows(csvText);
  return importMasterRows(db, rows, mode);
}
