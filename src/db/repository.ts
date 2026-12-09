import { and, desc, eq } from 'drizzle-orm';
import { db, isSqlConfigured } from './index.ts';
import { appSnapshots, attendanceRecords, employees, savedReportRanges, users } from './schema.ts';
import { getOrCreateUser } from './users.ts';
import type { DatabaseSchema } from '../types.ts';
import {
  ACADEMIC_YEARS,
  DEFAULT_ACADEMIC_YEAR,
  type AcademicYear,
} from '../utils/academicYear.ts';

export interface SavedReportRangeItem {
  id: number;
  label: string;
  startDate: string;
  endDate: string;
  dutyFilter: string;
  employeeFilter: string;
  createdAt: Date;
}

export async function listSavedReportRangesByUid(uid: string): Promise<SavedReportRangeItem[]> {
  try {
    const rows = await db
      .select({
        id: savedReportRanges.id,
        label: savedReportRanges.label,
        startDate: savedReportRanges.startDate,
        endDate: savedReportRanges.endDate,
        dutyFilter: savedReportRanges.dutyFilter,
        employeeFilter: savedReportRanges.employeeFilter,
        createdAt: savedReportRanges.createdAt,
      })
      .from(savedReportRanges)
      .innerJoin(users, eq(savedReportRanges.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(savedReportRanges.createdAt));

    return rows;
  } catch (error) {
    console.error('Failed to list saved report ranges:', error);
    throw new Error('Unable to load saved report ranges. Please try again later.', {
      cause: error,
    });
  }
}

export async function createSavedReportRangeForUser(params: {
  uid: string;
  email: string;
  displayName?: string;
  label: string;
  startDate: string;
  endDate: string;
  dutyFilter?: string;
  employeeFilter?: string;
}): Promise<SavedReportRangeItem> {
  try {
    const userRow = await getOrCreateUser(params.uid, params.email, params.displayName);
    if (!userRow) {
      throw new Error('User record unavailable.');
    }
    const inserted = await db
      .insert(savedReportRanges)
      .values({
        userId: userRow.id,
        label: params.label.trim().slice(0, 80),
        startDate: params.startDate,
        endDate: params.endDate,
        dutyFilter: params.dutyFilter || 'ALL',
        employeeFilter: params.employeeFilter || 'ALL',
      })
      .returning({
        id: savedReportRanges.id,
        label: savedReportRanges.label,
        startDate: savedReportRanges.startDate,
        endDate: savedReportRanges.endDate,
        dutyFilter: savedReportRanges.dutyFilter,
        employeeFilter: savedReportRanges.employeeFilter,
        createdAt: savedReportRanges.createdAt,
      });

    return inserted[0];
  } catch (error) {
    console.error('Failed to save report range:', error);
    throw new Error('Unable to save report date range. Please try again later.', {
      cause: error,
    });
  }
}

export async function deleteSavedReportRangeByUid(uid: string, rangeId: number): Promise<boolean> {
  try {
    const owner = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (!owner[0]) return false;

    const deleted = await db
      .delete(savedReportRanges)
      .where(and(eq(savedReportRanges.id, rangeId), eq(savedReportRanges.userId, owner[0].id)))
      .returning({ id: savedReportRanges.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Failed to delete saved report range:', error);
    throw new Error('Unable to delete saved report range. Please try again later.', {
      cause: error,
    });
  }
}

export function getSnapshotKeyForYear(year: AcademicYear): string {
  return year === DEFAULT_ACADEMIC_YEAR ? 'primary' : `year:${year}`;
}

export function parseYearFromSnapshotKey(snapshotKey: string): AcademicYear | null {
  if (snapshotKey === 'primary') return DEFAULT_ACADEMIC_YEAR;
  if (snapshotKey.startsWith('year:')) {
    const candidate = snapshotKey.slice(5).trim() as AcademicYear;
    if ((ACADEMIC_YEARS as readonly string[]).includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

export async function persistYearSnapshotToSql(
  year: AcademicYear,
  snapshot: DatabaseSchema
): Promise<void> {
  if (!isSqlConfigured()) return;
  const snapshotKey = getSnapshotKeyForYear(year);
  const now = new Date();
  try {
    const safePayload = JSON.parse(
      JSON.stringify(snapshot).replace(/\\u0000/g, '')
    ) as Record<string, unknown>;

    await db
      .insert(appSnapshots)
      .values({
        snapshotKey,
        payload: safePayload,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSnapshots.snapshotKey,
        set: {
          payload: safePayload,
          updatedAt: now,
        },
      });
  } catch (error: any) {
    const pgErr = error?.cause || error;
    console.error(
      `[CloudSQL ERROR] (${snapshotKey}) code=${pgErr?.code || 'none'} msg=${pgErr?.message || String(error).slice(0, 300)} detail=${pgErr?.detail || ''}`
    );
    throw new Error(`Database persistence failed: ${pgErr?.code || ''} ${pgErr?.message || ''}`, {
      cause: error,
    });
  }
}
export async function persistSnapshotToSql(
  snapshot: DatabaseSchema,
  year: AcademicYear = DEFAULT_ACADEMIC_YEAR
): Promise<void> {
  if (!isSqlConfigured()) return;
  // Primary durable atomic write of full school state (fast single-query JSONB upsert)
  await persistYearSnapshotToSql(year, snapshot);

  // Best-effort relational mirror for default academic year (non-fatal if skipped)
  if (year !== DEFAULT_ACADEMIC_YEAR) return;
  try {
    const now = new Date();
    const validEmps = (snapshot.employees || []).filter((e) => Boolean(e?.id));
    if (validEmps.length > 0) {
      await db
        .insert(employees)
        .values(
          validEmps.map((emp) => ({
            id: emp.id,
            nameKh: emp.nameKh,
            nameLatin: emp.nameLatin || null,
            gender: emp.gender || null,
            duty: emp.duty || null,
            level: emp.level || null,
            subject: emp.subject || null,
            phone: emp.phone || null,
            homeroomClass: emp.homeroomClass || null,
            isDenied: Boolean(emp.isDenied),
            updatedAt: now,
          }))
        )
        .onConflictDoNothing();
    }

    const recentAtt = (snapshot.attendance || []).slice(0, 200).filter((a) => Boolean(a?.id));
    if (recentAtt.length > 0) {
      await db
        .insert(attendanceRecords)
        .values(
          recentAtt.map((att) => ({
            id: att.id,
            date: att.date,
            time: att.time,
            employeeName: att.employee,
            session: att.session,
            type: att.type,
            status: att.status,
            distance: att.distance || null,
            method: att.method || null,
            reason: att.reason || null,
          }))
        )
        .onConflictDoNothing();
    }
  } catch (error) {
    console.warn('Cloud SQL relational mirror warning (JSONB snapshot already persisted):', error);
  }
}

export async function loadYearSnapshotFromSql(
  year: AcademicYear = DEFAULT_ACADEMIC_YEAR
): Promise<{
  payload: DatabaseSchema;
  updatedAt: Date;
} | null> {
  if (!isSqlConfigured()) return null;
  const snapshotKey = getSnapshotKeyForYear(year);
  try {
    const rows = await db
      .select({
        payload: appSnapshots.payload,
        updatedAt: appSnapshots.updatedAt,
      })
      .from(appSnapshots)
      .where(eq(appSnapshots.snapshotKey, snapshotKey))
      .limit(1);

    if (!rows[0]?.payload) return null;
    return {
      payload: rows[0].payload as unknown as DatabaseSchema,
      updatedAt: rows[0].updatedAt,
    };
  } catch (error) {
    console.error(`Cloud SQL snapshot retrieval failed (${snapshotKey}):`, error);
    return null;
  }
}

export async function loadLatestSnapshotFromSql(
  year: AcademicYear = DEFAULT_ACADEMIC_YEAR
): Promise<{
  payload: DatabaseSchema;
  updatedAt: Date;
} | null> {
  return loadYearSnapshotFromSql(year);
}

export async function loadAllSnapshotsFromSql(): Promise<
  Array<{
    snapshotKey: string;
    year: AcademicYear;
    payload: DatabaseSchema;
    updatedAt: Date;
  }>
> {
  if (!isSqlConfigured()) return [];
  const rows = await db
    .select({
      snapshotKey: appSnapshots.snapshotKey,
      payload: appSnapshots.payload,
      updatedAt: appSnapshots.updatedAt,
    })
    .from(appSnapshots);

  const results: Array<{
    snapshotKey: string;
    year: AcademicYear;
    payload: DatabaseSchema;
    updatedAt: Date;
  }> = [];

  for (const row of rows) {
    const year = parseYearFromSnapshotKey(row.snapshotKey);
    if (!year || !row.payload || typeof row.payload !== 'object') continue;
    results.push({
      snapshotKey: row.snapshotKey,
      year,
      payload: row.payload as unknown as DatabaseSchema,
      updatedAt: row.updatedAt,
    });
  }
  return results;
}

const BIOMETRICS_SNAPSHOT_KEY = 'global:biometrics';

export async function loadBiometricsFromSql(): Promise<{
  payload: Record<string, unknown>;
  updatedAt: Date;
} | null> {
  if (!isSqlConfigured()) return null;
  try {
    const rows = await db
      .select({
        payload: appSnapshots.payload,
        updatedAt: appSnapshots.updatedAt,
      })
      .from(appSnapshots)
      .where(eq(appSnapshots.snapshotKey, BIOMETRICS_SNAPSHOT_KEY))
      .limit(1);
    if (!rows[0]?.payload || typeof rows[0].payload !== 'object') return null;
    return {
      payload: rows[0].payload as Record<string, unknown>,
      updatedAt: rows[0].updatedAt,
    };
  } catch (error) {
    console.error('Cloud SQL biometrics retrieval failed:', error);
    return null;
  }
}

export async function persistBiometricsToSql(payload: Record<string, unknown>): Promise<void> {
  if (!isSqlConfigured()) return;
  const now = new Date();
  try {
    await db
      .insert(appSnapshots)
      .values({
        snapshotKey: BIOMETRICS_SNAPSHOT_KEY,
        payload,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSnapshots.snapshotKey,
        set: {
          payload,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error('Cloud SQL biometrics persistence failed:', error);
  }
}
